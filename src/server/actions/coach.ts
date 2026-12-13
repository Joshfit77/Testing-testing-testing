"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getServerSupabase, getServiceSupabase } from "@/lib/supabase/server";
import { aiPlanStrictSchema, aiPlanToProgramSeed, validateAiPlan } from "@/lib/validation/ai";
import { NO_MEMBER, reviewAiPlan, type PlanCatalogEntry } from "@/lib/coach/plan-review";
import type { Equipment } from "@/lib/domain/types";
import { getUserPlan, requireUser } from "@/server/auth";
import { memberAiAvailability } from "@/server/ai-release";
import { aiNotOpenText } from "@/lib/ai/live-gate";
import { activateProgram, createPrivateProgram } from "@/server/services/programs";
import { getAiAllowance } from "@/server/services/ai-coach";
import { logError } from "@/server/log";
import { checkNutritionTargets, coachProposalSchema } from "@/lib/coach/tools";
import { addDays, isoDateInTz } from "@/lib/domain/dates";
import type { Sex } from "@/lib/domain/nutrition";
import { getActiveProgramRef } from "@/server/coach/snapshot";
import { loadBudgetContext } from "@/server/services/nutrition-targets";
import { approvedChangeMemory, findDuplicateMemory, MEMORY_LIMIT, memoryInputSchema } from "@/lib/coach/memory";
import { applyModification, trainingModifySchema } from "@/lib/domain/adaptive-training";
import type { Plan, UnitSystem } from "@/lib/domain/types";
import { canAccessTier } from "@/lib/domain/plans";
import { canUseHabitPrograms } from "@/lib/domain/habit-programs";
import { getHabitProgram } from "@/data/habit-programs";
import { applyTrainingChange, TrainingChangeError } from "@/server/services/adaptive-training";
import { programDays, programExercisesOnDays } from "@/server/services/training";
import type { CoachProposal } from "@/lib/coach/tools";
import type { SupabaseClient } from "@supabase/supabase-js";
import { memoryEncryptionReady, openMemories, sealMemory } from "@/server/crypto/memory-crypto";

type Result = { ok: true; message: string; programSlug?: string } | { ok: false; error: string };

/**
 * Suggestions and drafts the coach wrote are applied only while the coach is available to this member, by the rule the
 * coach screen uses (memberAiAvailability): with the AI switched off, or live AI not open to them, they stay as they
 * are. Checked first, so no Pro offer is made while the coach is unavailable.
 */
async function coachClosed(userId: string): Promise<Result | null> {
  return (await memberAiAvailability(userId)).coach ? null : { ok: false, error: aiNotOpenText("coach") };
}

/**
 * After a failed save, put the member's claimed proposal back to "proposed" so they can try again. Members can't move a
 * proposal back themselves (migration 089: only proposed -> applied/dismissed), so this one step runs on the server's
 * own connection, limited to this message of this member that is currently "applied".
 */
async function reopenProposal(messageId: string, userId: string): Promise<void> {
  const { error } = await getServiceSupabase()
    .from("ai_messages")
    .update({ proposal_status: "proposed" })
    .eq("id", messageId)
    .eq("user_id", userId)
    .eq("proposal_status", "applied");
  if (error) logError("coach.reopen_proposal", error);
}

/** Save an AI proposal as a private program — only after the user explicitly approves it. */
export async function applyProposalAction(messageId: string, activate: boolean): Promise<Result> {
  const user = await requireUser();
  const id = z.string().uuid().safeParse(messageId);
  if (!id.success) return { ok: false, error: "Invalid proposal." };
  const closed = await coachClosed(user.id);
  if (closed) return closed;
  if ((await getAiAllowance(user.id, await getUserPlan(user.id))).planLimit <= 0) return { ok: false, error: "Saving AI plans requires Pro." };
  const supabase = await getServerSupabase();
  // Only the coach's own replies carry plans a member can apply.
  const { data: msg } = await supabase.from("ai_messages").select("id, proposal, proposal_status").eq("id", id.data).eq("user_id", user.id).eq("role", "assistant").maybeSingle();
  if (!msg?.proposal) return { ok: false, error: "Proposal not found." };
  if (msg.proposal_status !== "proposed") return { ok: false, error: "This proposal was already handled." };

  // Re-validate before saving: never trust stored JSON blindly.
  const { data: exRows } = await supabase.from("exercises").select("slug, name, equipment").eq("is_published", true);
  const validation = validateAiPlan(msg.proposal, new Set((exRows ?? []).map((e) => e.slug as string)));
  if (!validation.ok) return { ok: false, error: "This plan no longer passes validation and can't be saved." };
  // The blocking checks again (session length, weekly sets), on the plan as it will be saved. Warnings were shown on
  // the card and don't stop a save.
  const catalog = new Map<string, PlanCatalogEntry>((exRows ?? []).map((e) => [e.slug as string, { name: e.name as string, equipment: e.equipment as Equipment[] }]));
  const reviewed = reviewAiPlan(validation.plan, catalog, NO_MEMBER);
  if (reviewed.review.checks.some((c) => c.level === "block")) return { ok: false, error: "This plan no longer passes our checks and can't be saved." };
  const { data: answers } = await supabase.from("onboarding_answers").select("primary_goal").eq("user_id", user.id).maybeSingle();

  // Claim the proposal first, so a second tap (or another tab) can't save the same plan twice.
  const { data: claimed, error: claimErr } = await supabase
    .from("ai_messages")
    .update({ proposal_status: "applied" })
    .eq("id", msg.id)
    .eq("user_id", user.id)
    .eq("proposal_status", "proposed")
    .select("id");
  if (claimErr) {
    logError("coach.apply_claim", claimErr);
    return { ok: false, error: "Couldn't save the plan. Please try again." };
  }
  if (!claimed?.length) return { ok: false, error: "This proposal was already handled." };

  try {
    const names = new Map([...catalog].map(([slug, e]) => [slug, e.name]));
    const seed = aiPlanToProgramSeed(aiPlanStrictSchema.parse(reviewed.plan), answers?.primary_goal ? [answers.primary_goal as string] : [], names);
    const programId = await createPrivateProgram(supabase, user.id, seed, "ai");
    if (activate) await activateProgram(supabase, user.id, programId);
    else {
      const { error: saveErr } = await supabase.from("user_programs").insert({ user_id: user.id, program_id: programId, status: "saved" });
      if (saveErr) throw saveErr;
    }
    const { data: p } = await supabase.from("training_programs").select("slug").eq("id", programId).single();
    revalidatePath("/", "layout");
    return { ok: true, message: activate ? "Plan saved and activated." : "Plan saved to My programs.", programSlug: p?.slug as string };
  } catch (err) {
    logError("coach.apply", err);
    // Let them try again.
    await reopenProposal(msg.id as string, user.id);
    return { ok: false, error: "Couldn't save the plan. Please try again." };
  }
}

export async function dismissProposalAction(messageId: string): Promise<Result> {
  const user = await requireUser();
  const id = z.string().uuid().safeParse(messageId);
  if (!id.success) return { ok: false, error: "Invalid proposal." };
  const supabase = await getServerSupabase();
  const { error } = await supabase.from("ai_messages").update({ proposal_status: "dismissed" }).eq("id", id.data).eq("user_id", user.id).eq("proposal_status", "proposed");
  if (error) {
    logError("coach.dismiss", error);
    return { ok: false, error: "Couldn't dismiss that suggestion. Please try again." };
  }
  return { ok: true, message: "Dismissed." };
}

export async function deleteConversationAction(conversationId: string): Promise<Result> {
  const user = await requireUser();
  const id = z.string().uuid().safeParse(conversationId);
  if (!id.success) return { ok: false, error: "Invalid conversation." };
  const supabase = await getServerSupabase();
  const { error, count } = await supabase.from("ai_conversations").delete({ count: "exact" }).eq("id", id.data).eq("user_id", user.id);
  if (error) {
    logError("coach.delete_conversation", error);
    return { ok: false, error: "Couldn't delete the conversation. Please try again." };
  }
  if (!count) return { ok: false, error: "Conversation not found." };
  revalidatePath("/coach");
  return { ok: true, message: "Conversation deleted." };
}

/**
 * Apply a coach-suggested change (exercise swap, nutrition targets, bodyweight entry) — only ever called
 * from the explicit Confirm button on the suggestion card. Everything is re-validated here against the
 * user's current data; the model never writes anything itself.
 */
export async function applyCoachProposalAction(messageId: string, edited?: Record<string, unknown>): Promise<Result> {
  const user = await requireUser();
  const id = z.string().uuid().safeParse(messageId);
  if (!id.success) return { ok: false, error: "Invalid suggestion." };
  const closed = await coachClosed(user.id);
  if (closed) return closed;
  if ((await getAiAllowance(user.id, await getUserPlan(user.id))).chatLimit <= 0) return { ok: false, error: "Coach suggestions are included with Pro." };
  const supabase = await getServerSupabase();
  const { data: msg } = await supabase.from("ai_messages").select("id, conversation_id, proposal, proposal_status").eq("id", id.data).eq("user_id", user.id).eq("role", "assistant").maybeSingle();
  if (!msg?.proposal) return { ok: false, error: "Suggestion not found." };
  if (msg.proposal_status !== "proposed") return { ok: false, error: "This suggestion was already handled." };
  const parsed = coachProposalSchema.safeParse(msg.proposal);
  if (!parsed.success) return { ok: false, error: "This suggestion can't be applied." };
  const p = parsed.data;

  // Claim the suggestion first, so a second tap (or another tab) can't apply it twice.
  const { data: claimed, error: claimErr } = await supabase
    .from("ai_messages")
    .update({ proposal_status: "applied" })
    .eq("id", msg.id)
    .eq("user_id", user.id)
    .eq("proposal_status", "proposed")
    .select("id");
  if (claimErr) {
    logError("coach.apply_suggestion_claim", claimErr);
    return { ok: false, error: "Couldn't apply that change. Please try again." };
  }
  if (!claimed?.length) return { ok: false, error: "This suggestion was already handled." };
  const outcome = await (async (): Promise<Result> => {
    try {
      let message: string;
      if (p.kind === "exercise_swap") {
        const ref = await getActiveProgramRef(supabase, user.id);
        if (!ref) return { ok: false, error: "You don't have an active program anymore." };
        if (!ref.editable || ref.name !== p.programName) return { ok: false, error: "This program can't be edited here. Use Swap in the workout logger instead." };
        const { data: exRows } = await supabase.from("exercises").select("id, slug").in("slug", [p.from.slug, p.to.slug]);
        const fromId = exRows?.find((e) => e.slug === p.from.slug)?.id as string | undefined;
        const toId = exRows?.find((e) => e.slug === p.to.slug)?.id as string | undefined;
        if (!fromId || !toId) return { ok: false, error: "One of those exercises is no longer available." };
        const rows = await programExercisesOnDays<{ id: string }>(supabase, await programDays(supabase, ref.programId, { fromWeek: ref.currentWeek }), "id", { exerciseId: fromId });
        const candidates = rows
          .map((r) => ({ id: r.id, week: r.day.weekNumber, day: r.day.dayNumber }))
          .filter((r) => r.week > ref.currentWeek || r.day >= ref.currentDay || p.scope === "rest_of_program")
          .sort((a, b) => a.week - b.week || a.day - b.day);
        if (!candidates.length) return { ok: false, error: `${p.from.name} isn't in the rest of your program.` };
        const first = candidates[0]!;
        const target = p.scope === "next_workout" ? candidates.filter((c) => c.week === first.week && c.day === first.day) : candidates;
        const { data: updated, error } = await supabase.from("program_exercises").update({ exercise_id: toId }).in("id", target.map((t) => t.id)).select("id");
        if (error) throw error;
        if (!updated?.length) return { ok: false, error: "Couldn't change this program. Use Swap in the workout logger instead." };
        message = p.scope === "next_workout" ? `Swapped ${p.from.name} for ${p.to.name} in your next session.` : `Swapped ${p.from.name} for ${p.to.name} for the rest of the program.`;
      } else if (p.kind === "nutrition_targets") {
        const [{ data: prof }, { data: w }, { data: current }, budgetCtx] = await Promise.all([
          supabase.from("profiles").select("sex").eq("id", user.id).maybeSingle(),
          supabase.from("weight_entries").select("weight_kg").eq("user_id", user.id).order("recorded_on", { ascending: false }).limit(1).maybeSingle(),
          supabase.from("nutrition_goals").select("water_ml").eq("user_id", user.id).maybeSingle(),
          loadBudgetContext(supabase, user.id).catch(() => null),
        ]);
        const errors = checkNutritionTargets(p, { sex: (prof?.sex as Sex | null) ?? null, weightKg: w ? Number(w.weight_kg) : null, maintenance: budgetCtx?.budget?.maintenance ?? null });
        if (errors.length) return { ok: false, error: errors[0]! };
        const { error } = await supabase.from("nutrition_goals").upsert({
          user_id: user.id,
          calories: p.calories,
          protein_g: p.protein_g,
          carbs_g: p.carbs_g,
          fat_g: p.fat_g,
          water_ml: (current?.water_ml as number | undefined) ?? 2500,
          is_estimate: false,
        });
        if (error) throw error;
        message = `Targets updated: ${p.calories} kcal, ${p.protein_g} g protein.`;
      } else if (p.kind === "training_change") {
        // The member may adjust the suggestion first (load, reps, share of sets, effort cap, sets to add).
        const mod = trainingModifySchema.safeParse(edited ?? {});
        if (!mod.success) return { ok: false, error: mod.error.issues[0]?.message ?? "Invalid change." };
        const { data: prof } = await supabase.from("profiles").select("unit_system").eq("id", user.id).maybeSingle();
        const units = ((prof?.unit_system as UnitSystem) ?? "imperial") as UnitSystem;
        try {
          const r = await applyTrainingChange(supabase, user.id, applyModification(p.change, mod.data, units), { source: "coach", reason: p.reason, messageId: msg.id as string, units });
          message = `${r.summary} You can undo it in Train → Training review.`;
        } catch (err) {
          if (err instanceof TrainingChangeError) return { ok: false, error: err.message };
          throw err;
        }
      } else if (p.kind === "memory") {
        // The member may edit the note before saving it; whatever is saved is validated again here.
        const input = memoryInputSchema.safeParse(edited && "content" in edited ? edited : { category: p.category, content: p.content });
        if (!input.success) return { ok: false, error: input.error.issues[0]?.message ?? "Invalid memory." };
        const { data: prof } = await supabase.from("profiles").select("coach_memory_enabled").eq("id", user.id).maybeSingle();
        if (!prof?.coach_memory_enabled) return { ok: false, error: "Memory is switched off. Turn it on in AI Coach → Memory first." };
        if (!memoryEncryptionReady()) return { ok: false, error: "Coaching memory isn't available yet. Please try again later." };
        const { data: existing } = await supabase.from("coach_memories").select("content").eq("user_id", user.id);
        const dup = findDuplicateMemory(input.data.content, openMemories(existing ?? [], user.id));
        if (dup) return { ok: false, error: `Already remembered: "${dup.content}"` };
        const { error } = await supabase
          .from("coach_memories")
          .insert({ user_id: user.id, category: input.data.category, content: sealMemory(input.data.content, user.id), source: "coach", source_message_id: msg.id });
        if (error) {
          if (error.message.includes("coach_memory_limit")) return { ok: false, error: `You can keep up to ${MEMORY_LIMIT} memories. Delete some in AI Coach → Memory first.` };
          throw error;
        }
        message = "Saved to your coaching memory.";
      } else if (p.kind === "memory_forget") {
        const { error, count } = await supabase.from("coach_memories").delete({ count: "exact" }).eq("id", p.memoryId).eq("user_id", user.id);
        if (error) throw error;
        message = count ? "Forgotten." : "That memory was already deleted.";
      } else if (p.kind === "program_start") {
        // Same access rules as the program pages: structured programs are Pro, except one the member started before.
        const plan = await getUserPlan(user.id);
        if (p.programType === "training") {
          const { data: program } = await supabase.from("training_programs").select("id, tier, owner_id").eq("slug", p.slug).is("owner_id", null).maybeSingle();
          if (!program) return { ok: false, error: "That program is no longer available." };
          const { data: earlier } = await supabase.from("user_programs").select("id").eq("user_id", user.id).eq("program_id", program.id).limit(1).maybeSingle();
          if (!canAccessTier(plan, program.tier as Plan) && !earlier) return { ok: false, error: "Structured programs are included with Pro." };
          // Pauses the current program (its workouts and progress stay) and resumes this one if it was started before.
          await activateProgram(supabase, user.id, program.id as string);
          message = p.replaces ? `Started ${p.name}. ${p.replaces} is paused with all its history; you can switch back any time in Train → Programs.` : `Started ${p.name}.`;
        } else {
          if (!canUseHabitPrograms(plan)) return { ok: false, error: "Structured programs are included with Pro." };
          const program = getHabitProgram(p.slug);
          if (!program) return { ok: false, error: "That program is no longer available." };
          const { data: prof } = await supabase.from("profiles").select("timezone").eq("id", user.id).maybeSingle();
          const goals = Object.fromEntries(program.goalFields.map((g) => [g.key, g.default]));
          const { error } = await supabase.from("habit_program_enrollments").insert({ user_id: user.id, program_slug: p.slug, started_on: isoDateInTz(new Date(), (prof?.timezone as string) || "UTC"), goals });
          if (error) {
            if (error.code === "23505") return { ok: false, error: "You're already doing this program." };
            throw error;
          }
          message = `Started ${p.name}. Find it in Train → Habit programs.`;
        }
    } else {
        const { data: prof } = await supabase.from("profiles").select("timezone").eq("id", user.id).maybeSingle();
        const today = isoDateInTz(new Date(), (prof?.timezone as string) || "UTC");
        if (p.date > today || p.date < addDays(today, -365)) return { ok: false, error: "That date can't be logged." };
        const { error } = await supabase.from("weight_entries").upsert({ user_id: user.id, recorded_on: p.date, weight_kg: p.weightKg }, { onConflict: "user_id,recorded_on" });
        if (error) throw error;
        message = `Logged ${p.display} for ${p.date}.`;
      }
      if (p.kind === "exercise_swap" || p.kind === "nutrition_targets") await rememberApprovedChange(supabase, user.id, msg.conversation_id as string, p);
      revalidatePath("/", "layout");
      return { ok: true, message };
    } catch (err) {
      logError("coach.apply_suggestion", err);
      return { ok: false, error: "Couldn't apply that change. Please try again." };
    }
  })();
  // Nothing was applied: let the member try again.
  if (!outcome.ok) await reopenProposal(msg.id as string, user.id);
  return outcome;
}

/**
 * With coaching memory on (and not switched off for that chat), a change the member confirmed is noted, so the coach
 * knows later what was changed and why. Best effort: the change itself has already been applied.
 */
async function rememberApprovedChange(
  supabase: SupabaseClient,
  userId: string,
  conversationId: string,
  p: Extract<CoachProposal, { kind: "exercise_swap" | "nutrition_targets" }>,
) {
  try {
    const [{ data: prof }, { data: conv }] = await Promise.all([
      supabase.from("profiles").select("coach_memory_enabled, timezone").eq("id", userId).maybeSingle(),
      supabase.from("ai_conversations").select("memory_off").eq("id", conversationId).eq("user_id", userId).maybeSingle(),
    ]);
    if (!prof?.coach_memory_enabled || conv?.memory_off) return;
    const date = isoDateInTz(new Date(), (prof.timezone as string) || "UTC");
    const note = approvedChangeMemory(
      p.kind === "exercise_swap"
        ? { kind: "exercise_swap", from: p.from.name, to: p.to.name, scope: p.scope, reason: p.reason }
        : { kind: "nutrition_targets", calories: p.calories, protein_g: p.protein_g, reason: p.reason },
      date,
    );
    if (!memoryEncryptionReady()) return;
    const { error } = await supabase.from("coach_memories").insert({ user_id: userId, category: note.category, content: sealMemory(note.content, userId), source: "approved_change" });
    if (error && !error.message.includes("coach_memory_limit")) logError("coach.remember_change", error);
  } catch (err) {
    logError("coach.remember_change", err);
  }
}
