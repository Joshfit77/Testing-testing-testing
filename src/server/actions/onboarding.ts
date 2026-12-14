"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getServerSupabase } from "@/lib/supabase/server";
import { actionError, actionInvalid, type ActionState } from "@/lib/action-state";
import { fieldErrors } from "@/lib/validation/schemas";
import { isValidTimeZone, isoDateInTz } from "@/lib/domain/dates";
import { onboardingPlanSchema, onboardingSchema, type OnboardingInput, type OnboardingPlanInput } from "@/lib/validation/schemas";
import { requireUser } from "@/server/auth";
import { logError } from "@/server/log";
import { rateLimit } from "@/server/rate-limit";
import { buildAndActivateCustomProgram } from "@/server/services/custom-programs";
import { estimateAndSaveTargets, waterTargetMl } from "@/server/services/nutrition-targets";
import { calorieBudget, rateTowardGoal, type WeeklyRateKg } from "@/lib/domain/calorie-budget";
import { starterProgramInput } from "@/lib/domain/starter-program";
import { onboardingDraftSchema } from "@/lib/domain/onboarding";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * The member's profile couldn't be read (a network error, a 5xx, or no answer in time). Nothing is saved then: without
 * the profile, an account that finished onboarding long ago would look new, and its answers, program and completion
 * date would be replaced.
 */
const PROFILE_UNREADABLE = "We couldn't load your account just now (you're still signed in). Nothing was changed. Please try again in a moment.";

export async function saveOnboardingAction(input: OnboardingInput & { rebuildProgram?: boolean }): Promise<ActionState> {
  const user = await requireUser();
  const parsed = onboardingSchema.safeParse(input);
  if (!parsed.success) return actionInvalid(parsed.error);
  const v = parsed.data;
  const supabase = await getServerSupabase();

  const { data: existing, error: readError } = await supabase.from("profiles").select("onboarding_completed_at, timezone, wellness_consent_at").eq("id", user.id).single();
  if (readError) {
    logError("onboarding.save_read", readError);
    return actionError(PROFILE_UNREADABLE);
  }
  const firstTime = !existing?.onboarding_completed_at;
  const today = isoDateInTz(new Date(), existing?.timezone ?? "UTC");
  const rebuild = firstTime || Boolean(input.rebuildProgram);
  // Each rebuild saves a new private program, so it shares the schedule change's hourly limit (one counter for both).
  // Checked before anything is saved, so a refusal leaves the answers as they were.
  if (rebuild && !(await rateLimit(`schedule-rebuild:${user.id}`, 10, 60 * 60_000)).ok) {
    return actionError("You've rebuilt your program several times in the last hour. Please try again later.");
  }

  let finishedElsewhere = false;
  try {
    const consentAt = v.wellnessConsent ? (existing?.wellness_consent_at ?? new Date().toISOString()) : null;
    const update = supabase
      .from("profiles")
      .update({
        display_name: v.displayName,
        unit_system: v.unitSystem,
        birth_year: new Date().getUTCFullYear() - v.age,
        height_cm: v.heightCm,
        // Only when the member chose one: an older account without an answer keeps what it has.
        ...(v.sex ? { sex: v.sex } : {}),
        ...(v.textSize ? { text_size: v.textSize } : {}),
        ...(v.reduceMotion !== undefined ? { reduce_motion: v.reduceMotion } : {}),
        wellness_consent_at: consentAt,
        onboarding_completed_at: existing?.onboarding_completed_at ?? new Date().toISOString(),
      })
      .eq("id", user.id);
    if (firstTime) {
      // A first-time save only applies to an account that still hasn't finished onboarding, checked by the database in
      // the same write: if another submission finished it after the read above, nothing here is saved or rebuilt.
      const { data: updated, error: pErr } = await update.is("onboarding_completed_at", null).select("id");
      if (pErr) throw pErr;
      finishedElsewhere = (updated?.length ?? 0) === 0;
    } else {
      const { error: pErr } = await update;
      if (pErr) throw pErr;
    }
  } catch (err) {
    logError("onboarding.save", err);
    return actionError("We couldn't save your answers. Please try again.");
  }
  if (finishedElsewhere) {
    // Finished already: keep everything as it is, and go Home as a finished first-time save does (without the welcome).
    revalidatePath("/", "layout");
    redirect("/home");
  }

  try {
    const { error: aErr } = await supabase.from("onboarding_answers").upsert({
      user_id: user.id,
      primary_goal: v.primaryGoal,
      experience: v.experience,
      days_per_week: v.daysPerWeek,
      session_minutes: v.sessionMinutes,
      equipment: v.equipment,
      preferred_types: v.preferredTypes,
      limitations: v.wellnessConsent && v.limitations ? v.limitations : null,
      dietary_preferences: v.dietaryPreferences,
      diet_type: v.dietType,
      ...(v.secondaryGoal !== undefined ? { secondary_goal: v.secondaryGoal } : {}),
    });
    if (aErr) throw aErr;

    const { error: wErr } = await supabase
      .from("weight_entries")
      .upsert({ user_id: user.id, recorded_on: today, weight_kg: v.weightKg }, { onConflict: "user_id,recorded_on" });
    if (wErr) throw wErr;

    // Unreadable is not "no goals": the member's own goals would be replaced by an estimate.
    const { data: goals, error: goalsErr } = await supabase.from("nutrition_goals").select("user_id, is_estimate").eq("user_id", user.id).maybeSingle();
    if (goalsErr) throw goalsErr;
    if (!goals || goals.is_estimate) await estimateAndSaveTargets(supabase, user.id);

    if (rebuild) {
      // The same generator as sign-up and the schedule preview, so a rebuild gives the program the preview shows.
      await buildAndActivateCustomProgram(
        supabase,
        user.id,
        starterProgramInput({
          goal: v.primaryGoal,
          experience: v.experience,
          daysPerWeek: v.daysPerWeek,
          sessionMinutes: v.sessionMinutes,
          age: v.age,
          heightCm: v.heightCm,
          bodyweightKg: v.weightKg,
          equipment: [...new Set(v.equipment)],
          units: v.unitSystem,
          secondaryGoal: v.secondaryGoal ?? null,
          lowImpact: v.preferredTypes.includes("low_impact"),
        }),
        "starter",
      );
    }
  } catch (err) {
    logError("onboarding.save", err);
    return actionError("We couldn't save your answers. Please try again.");
  }

  revalidatePath("/", "layout");
  if (firstTime) redirect("/home?welcome=1");
  return { ok: true, message: input.rebuildProgram ? "Saved. Your starter program has been rebuilt and activated." : "Your training preferences were saved.", at: Date.now() };
}

/** The drafts table is newer than the code that may run against it during a rollout: its absence is not an error. */
const draftsMissing = (error: { code?: string } | null | undefined) => error?.code === "42P01" || error?.code === "PGRST205";
/** How long a "Build my plan" in flight keeps others out before it is taken to have died. */
const COMPLETING_STALE_MS = 2 * 60_000;

/**
 * Keep the unfinished questionnaire on the account, so it can be picked up after the app is closed, on another device
 * or after signing in again. Called as the member moves between steps. It never marks onboarding complete, and a
 * failure never blocks the questionnaire (the browser tab keeps its own copy).
 */
export async function saveOnboardingDraftAction(input: unknown): Promise<ActionState> {
  const user = await requireUser();
  const parsed = onboardingDraftSchema.safeParse(input);
  if (!parsed.success) return actionError("Couldn't save your progress.");
  const supabase = await getServerSupabase();
  const { data: profile, error: readError } = await supabase.from("profiles").select("onboarding_completed_at").eq("id", user.id).maybeSingle();
  // Unreadable: whether the plan is already built isn't known, so nothing is kept (the tab keeps its own copy).
  if (readError) return actionError("Couldn't save your progress.");
  // Nothing to keep once the plan is built (a slow request from an old tab must not bring a draft back).
  if (profile?.onboarding_completed_at) return { ok: true, at: Date.now() };
  const { error } = await supabase.from("onboarding_drafts").upsert({ user_id: user.id, answers: parsed.data }, { onConflict: "user_id" });
  if (error && !draftsMissing(error)) {
    logError("onboarding.draft", error);
    return actionError("Couldn't save your progress.");
  }
  return { ok: true, at: Date.now() };
}

/**
 * Take the one "building" slot for this account. A second tap, or the same account in another tab, finds it taken and
 * is told so instead of building a second program. The check and the claim are one UPDATE, so two requests arriving
 * together cannot both win. A slot left behind by a request that died is taken over after two minutes.
 */
async function claimCompletion(supabase: SupabaseClient, userId: string): Promise<boolean> {
  const seeded = await supabase.from("onboarding_drafts").upsert({ user_id: userId }, { onConflict: "user_id", ignoreDuplicates: true });
  if (draftsMissing(seeded.error)) return true;
  if (seeded.error) throw seeded.error;
  const now = new Date();
  const stale = new Date(now.getTime() - COMPLETING_STALE_MS).toISOString();
  const { data, error } = await supabase
    .from("onboarding_drafts")
    .update({ completing_at: now.toISOString() })
    .eq("user_id", userId)
    .or(`completing_at.is.null,completing_at.lt.${stale}`)
    .select("user_id");
  if (error) throw error;
  return (data?.length ?? 0) > 0;
}

/**
 * Finish the guided sign-up questionnaire: save the answers and a bodyweight entry, set a calorie budget
 * (an estimate), build the starter program through the custom-program path and make it active, then
 * show the plan summary. Onboarding is only marked complete once everything above has been saved, so a
 * failure leaves the user on the questionnaire to try again.
 */
export async function completeOnboardingAction(input: OnboardingPlanInput): Promise<ActionState> {
  const user = await requireUser();
  const parsed = onboardingPlanSchema.safeParse(input);
  if (!parsed.success) {
    const errors = fieldErrors(parsed.error);
    return actionError(Object.values(errors)[0] ?? "Please check your answers.", errors);
  }
  const v = parsed.data;
  const supabase = await getServerSupabase();

  // One build at a time for an account: a double tap or a second tab waits here instead of building a second program.
  let claimed = false;
  try {
    claimed = await claimCompletion(supabase, user.id);
  } catch (err) {
    logError("onboarding.claim", err);
    return actionError("We couldn't finish setting up your plan. Please try again.");
  }
  // Read after the claim: a submission that finished a moment ago is seen here, not built again.
  const { data: existing, error: readError } = await supabase.from("profiles").select("onboarding_completed_at, timezone").eq("id", user.id).single();
  if (readError) {
    logError("onboarding.complete_read", readError);
    if (claimed) await supabase.from("onboarding_drafts").update({ completing_at: null }).eq("user_id", user.id);
    return actionError(PROFILE_UNREADABLE);
  }
  if (existing?.onboarding_completed_at) {
    if (claimed) await supabase.from("onboarding_drafts").delete().eq("user_id", user.id);
    redirect("/plan");
  }
  if (!claimed) return actionError("Your plan is already being set up. Give it a moment, then refresh this page.");
  const today = isoDateInTz(new Date(), existing?.timezone ?? "UTC");
  const weeklyChangeKg = rateTowardGoal(v.weightKg, v.goalWeightKg, v.weeklyChangeKg as WeeklyRateKg);

  let alreadyDone = false;
  try {
    // Only an account that hasn't finished onboarding: checked by the database in the same write, so even a read that
    // was wrong (or a second device finishing a moment earlier) can't overwrite a finished member's profile. Nothing
    // below runs when it matches no row.
    const { data: updated, error: pErr } = await supabase
      .from("profiles")
      .update({
        display_name: v.displayName,
        unit_system: v.unitSystem,
        birth_year: new Date().getUTCFullYear() - v.age,
        height_cm: v.heightCm,
        sex: v.sex,
        // Optional accessibility step; skipped = keep the defaults.
        ...(v.textSize ? { text_size: v.textSize } : {}),
        ...(v.reduceMotion !== undefined ? { reduce_motion: v.reduceMotion } : {}),
        // Dates (today's workout, the food diary, the calendar) follow the member's clock, not the server's.
        ...(isValidTimeZone(v.timeZone) ? { timezone: v.timeZone } : {}),
      })
      .eq("id", user.id)
      .is("onboarding_completed_at", null)
      .select("id");
    if (pErr) throw pErr;
    alreadyDone = (updated?.length ?? 0) === 0;
    if (alreadyDone) {
      // Finished already: keep everything as it is, and go to the plan as a finished submission does.
      await supabase.from("onboarding_drafts").delete().eq("user_id", user.id);
    }
  } catch (err) {
    logError("onboarding.complete", err);
    await supabase.from("onboarding_drafts").update({ completing_at: null }).eq("user_id", user.id);
    return actionError("We couldn't finish setting up your plan. Please try again.");
  }
  if (alreadyDone) redirect("/plan");

  try {
    const { error: aErr } = await supabase.from("onboarding_answers").upsert({
      user_id: user.id,
      primary_goal: v.primaryGoal,
      secondary_goal: v.secondaryGoal ?? null,
      experience: v.experience,
      days_per_week: v.daysPerWeek,
      session_minutes: v.sessionMinutes,
      equipment: [...new Set(v.equipment)],
      preferred_types: [],
      dietary_preferences: v.dietaryPreferences?.length ? [...new Set(v.dietaryPreferences)] : ["no_preference"],
      diet_type: v.dietType,
      goal_weight_kg: v.goalWeightKg,
      weekly_change_kg: weeklyChangeKg,
      activity_level: v.activityLevel,
    });
    if (aErr) throw aErr;

    const { error: wErr } = await supabase
      .from("weight_entries")
      .upsert({ user_id: user.id, recorded_on: today, weight_kg: v.weightKg }, { onConflict: "user_id,recorded_on" });
    if (wErr) throw wErr;

    // Unreadable is not "no goals": the member's own goals would be replaced by an estimate.
    const { data: goals, error: goalsErr } = await supabase.from("nutrition_goals").select("is_estimate").eq("user_id", user.id).maybeSingle();
    if (goalsErr) throw goalsErr;
    if (!goals || goals.is_estimate) {
      const b = calorieBudget({
        sex: v.sex,
        age: v.age,
        heightCm: v.heightCm,
        weightKg: v.weightKg,
        activity: v.activityLevel,
        weeklyChangeKg,
        goal: v.primaryGoal,
        diet: v.dietType,
      });
      const { error: gErr } = await supabase.from("nutrition_goals").upsert({
        user_id: user.id,
        calories: b.calories,
        protein_g: b.protein_g,
        carbs_g: b.carbs_g,
        fat_g: b.fat_g,
        water_ml: waterTargetMl(v.weightKg, { daysPerWeek: v.daysPerWeek, goal: v.primaryGoal }),
        is_estimate: true,
      });
      if (gErr) throw gErr;
    }

    await buildAndActivateCustomProgram(
      supabase,
      user.id,
      starterProgramInput({
        goal: v.primaryGoal,
        experience: v.experience,
        daysPerWeek: v.daysPerWeek,
        sessionMinutes: v.sessionMinutes,
        age: v.age,
        heightCm: v.heightCm,
        bodyweightKg: v.weightKg,
        equipment: [...new Set(v.equipment)],
        units: v.unitSystem,
        secondaryGoal: v.secondaryGoal ?? null,
      }),
      "starter",
    );

    const { error: doneErr } = await supabase.from("profiles").update({ onboarding_completed_at: new Date().toISOString() }).eq("id", user.id).is("onboarding_completed_at", null);
    if (doneErr) throw doneErr;
    // The unfinished copy has done its job (and held the lock): gone with the plan built.
    const cleared = await supabase.from("onboarding_drafts").delete().eq("user_id", user.id);
    if (cleared.error && !draftsMissing(cleared.error)) logError("onboarding.draft_clear", cleared.error);
  } catch (err) {
    logError("onboarding.complete", err);
    // Let the member try again straight away; their saved answers stay.
    await supabase.from("onboarding_drafts").update({ completing_at: null }).eq("user_id", user.id);
    return actionError("We couldn't finish setting up your plan. Please try again.");
  }

  revalidatePath("/", "layout");
  redirect("/plan?new=1");
}
