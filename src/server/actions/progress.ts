"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getServerSupabase } from "@/lib/supabase/server";
import { actionError, actionInvalid, actionOk, type ActionState } from "@/lib/action-state";
import { isoDateInTz } from "@/lib/domain/dates";
import { kgToLb, toCm, toKg } from "@/lib/domain/units";
import { goalSchema, measurementSchema, weightEntrySchema } from "@/lib/validation/schemas";
import { getProfile, requireUser } from "@/server/auth";
import { logError } from "@/server/log";

async function ctx() {
  const user = await requireUser();
  const profile = await getProfile(user.id);
  const supabase = await getServerSupabase();
  // The member's today, so entries can't be dated in the future (the date inputs stop at today too).
  const today = isoDateInTz(new Date(), profile?.timezone || "UTC");
  return { user, units: profile?.unit_system ?? "imperial", today, supabase };
}

export async function logWeightAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user, units, today, supabase } = await ctx();
  const parsed = weightEntrySchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return actionInvalid(parsed.error);
  if (parsed.data.recordedOn > today) return actionError("You can't log a weight for a future day.", { recordedOn: "Pick today or an earlier day" });
  const kg = toKg(parsed.data.weight, units);
  if (kg < 25 || kg > 400) return actionError("That weight looks out of range.", { weight: "Out of range" });
  const { error } = await supabase
    .from("weight_entries")
    .upsert({ user_id: user.id, recorded_on: parsed.data.recordedOn, weight_kg: kg }, { onConflict: "user_id,recorded_on" });
  if (error) {
    logError("progress.weight", error);
    return actionError("Couldn't save your weight.");
  }
  revalidatePath("/progress", "layout");
  revalidatePath("/home");
  return actionOk("Bodyweight saved.");
}

/** What a one-tap action (ActionButton) reports back, so a failure is shown instead of looking like success. */
export interface TapResult {
  ok: boolean;
  error?: string;
}

export async function deleteWeightAction(formData: FormData): Promise<TapResult> {
  const { user, supabase } = await ctx();
  const id = z.string().uuid().safeParse(formData.get("id"));
  if (!id.success) return { ok: false, error: "That entry couldn't be found." };
  const { error } = await supabase.from("weight_entries").delete().eq("id", id.data).eq("user_id", user.id);
  if (error) {
    logError("progress.weight.delete", error);
    return { ok: false, error: "Couldn't delete that weight entry. Please try again." };
  }
  revalidatePath("/progress", "layout");
  revalidatePath("/home");
  return { ok: true };
}

/** Remove one body-measurement entry (the member's own only), so a mistaken entry can be logged again correctly. */
export async function deleteMeasurementAction(formData: FormData): Promise<TapResult> {
  const { user, supabase } = await ctx();
  const id = z.string().uuid().safeParse(formData.get("id"));
  if (!id.success) return { ok: false, error: "That entry couldn't be found." };
  const { error } = await supabase.from("measurement_entries").delete().eq("id", id.data).eq("user_id", user.id);
  if (error) {
    logError("progress.measurement.delete", error);
    return { ok: false, error: "Couldn't delete those measurements. Please try again." };
  }
  revalidatePath("/progress", "layout");
  return { ok: true };
}

export async function logMeasurementAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user, units, today, supabase } = await ctx();
  const parsed = measurementSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return actionInvalid(parsed.error);
  const v = parsed.data;
  if (v.recordedOn > today) return actionError("You can't log measurements for a future day.", { recordedOn: "Pick today or an earlier day" });
  const c = (n: number | null) => (n == null ? null : toCm(n, units));
  if ([v.waist, v.chest, v.hips, v.arm, v.thigh, v.bodyFatPct].every((x) => x == null)) return actionError("Enter at least one measurement.");
  const { error } = await supabase.from("measurement_entries").insert({
    user_id: user.id,
    recorded_on: v.recordedOn,
    waist_cm: c(v.waist),
    chest_cm: c(v.chest),
    hips_cm: c(v.hips),
    arm_cm: c(v.arm),
    thigh_cm: c(v.thigh),
    body_fat_pct: v.bodyFatPct,
    notes: v.notes || null,
  });
  if (error) {
    logError("progress.measurement", error);
    return actionError(error.code === "23514" ? "One of the measurements is out of range." : "Couldn't save measurements.");
  }
  revalidatePath("/progress", "layout");
  return actionOk("Measurements saved.");
}

export async function createGoalAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user, supabase } = await ctx();
  const parsed = goalSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return actionInvalid(parsed.error);
  const v = parsed.data;
  const exerciseId = z.string().uuid().safeParse(formData.get("exerciseId"));
  // Capture the starting point server-side so progress is measured from where the user began.
  let startValue: number | null = null;
  const inLb = v.unit === "lb";
  if (v.goalType === "bodyweight") {
    const { data } = await supabase.from("weight_entries").select("weight_kg").eq("user_id", user.id).order("recorded_on", { ascending: false }).limit(1).maybeSingle();
    if (data) startValue = Math.round((inLb ? kgToLb(Number(data.weight_kg)) : Number(data.weight_kg)) * 10) / 10;
  } else if (v.goalType === "strength" && exerciseId.success) {
    const { data } = await supabase
      .from("personal_records")
      .select("value")
      .eq("user_id", user.id)
      .eq("exercise_id", exerciseId.data)
      .eq("record_type", "estimated_1rm")
      .order("value", { ascending: false })
      .limit(1)
      .maybeSingle();
    startValue = data ? Math.round((inLb ? kgToLb(Number(data.value)) : Number(data.value)) * 10) / 10 : 0;
  }
  const { error } = await supabase.from("fitness_goals").insert({
    user_id: user.id,
    title: v.title,
    goal_type: v.goalType,
    target_value: v.targetValue,
    start_value: startValue,
    unit: v.unit || null,
    exercise_id: v.goalType === "strength" && exerciseId.success ? exerciseId.data : null,
    target_date: v.targetDate || null,
  });
  if (error) {
    logError("progress.goal", error);
    return actionError("Couldn't create the goal.");
  }
  revalidatePath("/progress", "layout");
  return actionOk("Goal added.");
}

export async function setGoalStatusAction(formData: FormData): Promise<ActionState> {
  const { user, supabase } = await ctx();
  const id = z.string().uuid().safeParse(formData.get("id"));
  const status = z.enum(["active", "completed", "archived"]).safeParse(formData.get("status"));
  if (!id.success || !status.success) return actionError("That goal couldn't be found.");
  const { data, error } = await supabase
    .from("fitness_goals")
    .update({ status: status.data, completed_at: status.data === "completed" ? new Date().toISOString() : null })
    .eq("id", id.data)
    .eq("user_id", user.id)
    .select("id");
  if (error) {
    logError("progress.goal.status", error);
    return actionError("Couldn't update the goal. Please try again.");
  }
  if (!data?.length) return actionError("That goal couldn't be found. Refresh and try again.");
  revalidatePath("/progress", "layout");
  return actionOk();
}
