import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, isoDateInTz } from "@/lib/domain/dates";
import { clockMinutesInTz, DEFAULT_SLEEP_GOAL_MINUTES, formatClock, formatDuration, HRV_METHOD_LABEL, summarizeNights, type NightSummary } from "@/lib/domain/sleep";
import { stageShares } from "@/lib/domain/sleep-import";
import { associations, clockToMinutes, describeAssociation } from "@/lib/domain/sleep-checkins";
import { sleepDebt } from "@/lib/domain/sleep-debt";
import { averageScore, nightlyScore } from "@/lib/domain/sleep-score";
import { sleepWindows } from "@/lib/domain/sleep-schedule";
import { averageAsleepMinutes, scheduleStats } from "@/lib/domain/sleep-stats";
import { HEALTH_SHARING_OFF_NOTE, healthAiSharingAllowed, healthPlatformNightsLeftOut, nightsFromHealthPlatform, withoutHealthPlatformData } from "@/lib/domain/health-ai-sharing";
import { listSleepCheckins, listSleepSessions, listSleepStages } from "@/server/services/sleep";

/**
 * The deterministic sleep summary the AI coach reads (Stage C4). Every number comes from the same domain code the
 * Sleep & Recovery pages use; the model explains and interprets, it never produces a figure of its own.
 */
export async function buildSleepSummary(supabase: SupabaseClient, userId: string, timeZone: string, days: number) {
  const { data: profile } = await supabase.from("profiles").select("wellness_consent_at, sleep_goal_minutes, sleep_target_wake, ai_data_consent_at, health_ai_share_consent_at").eq("id", userId).maybeSingle();
  if (!profile?.wellness_consent_at) {
    return { available: false, note: "The athlete hasn't allowed sleep logging (optional wellness information), so there is no sleep data. Don't guess; they can turn it on under My Progress > Sleep & Recovery." };
  }
  const today = isoDateInTz(new Date(), timeZone);
  const start = addDays(today, -(days - 1));
  const goal = (profile.sleep_goal_minutes as number | null) ?? DEFAULT_SLEEP_GOAL_MINUTES;
  const [allSessions, checkins] = await Promise.all([listSleepSessions(supabase, userId, { fromNight: addDays(start, -14), toNight: today }), listSleepCheckins(supabase, userId, start, today)]);
  // Nights a health platform or wearable supplied are left out unless the member has allowed sharing them with the AI
  // provider (migration 079). The coach is told how many were left out so it doesn't guess, and never that the nights it
  // can't see had no sleep logged (Phase 5, QC-3).
  const shareHealth = healthAiSharingAllowed(profile);
  const sessions = withoutHealthPlatformData(allSessions, shareHealth);
  const withheld = healthPlatformNightsLeftOut(allSessions, shareHealth, start, today);
  const all = summarizeNights(sessions);
  const nights = all.filter((n) => n.nightOf >= start);
  const fortnight = all.filter((n) => n.nightOf >= addDays(today, -13));
  if (!nights.length && withheld) {
    return {
      available: true,
      nights_shared_with_coach: 0,
      goal: formatDuration(goal),
      note: `No night you can see in the last ${days} days: ${nightsFromHealthPlatform(withheld)}, and no other night was logged. Say you can't see their sleep, not that none was logged, and don't estimate it.`,
      health_platform_nights_not_shared: withheld,
      health_platform_note: HEALTH_SHARING_OFF_NOTE,
    };
  }
  if (!nights.length) {
    return {
      available: true,
      nights_logged: 0,
      goal: formatDuration(goal),
      note: `No nights logged in the last ${days} days. Say so plainly and suggest the sleep timer or entering a night by hand; don't estimate their sleep.`,
    };
  }
  const pattern = scheduleStats(fortnight);
  const windows = sleepWindows(fortnight, goal, clockToMinutes((profile.sleep_target_wake as string | null) ?? null));
  const debt = sleepDebt(fortnight, goal, today);
  const scores = nights.map((n) => nightlyScore(n, goal, scheduleStats(all.filter((e) => e.nightOf < n.nightOf && e.nightOf >= addDays(n.nightOf, -14)))));
  // Partial nights (time in bed only) would score high on thin data, so the average leaves them out, as every sleep screen does.
  const scoreAverage = averageScore(scores);
  const avg = averageAsleepMinutes(nights);
  const last = nights[0]!;
  const gaps: string[] = [];
  const inBedOnly = nights.filter((n) => n.asleepEstimated).length;
  if (inBedOnly === nights.length) gaps.push("No night has when-fell-asleep or awake-time detail, so 'asleep' means time in bed throughout.");
  else if (inBedOnly) gaps.push(`${inBedOnly} of ${nights.length} nights have no when-fell-asleep or awake-time detail, so their 'asleep' is time in bed; the averages, shortest and longest mix the two.`);
  if (pattern.typicalBed === null) gaps.push("Fewer than three nights in the last two weeks, so there is no typical bedtime or wake time yet.");
  if (!checkins.length) gaps.push("No check-ins, so there are no habit patterns and no reported energy.");
  const recordedNights = nights.filter((n) => n.recorded);
  // Wearable nights left out are not "no night recorded by a wearable": say what they are instead.
  if (withheld) gaps.push(`In this window ${nightsFromHealthPlatform(withheld)}, so these figures cover only nights entered in the app.`);
  else if (!recordedNights.length) gaps.push("No night in this window was recorded by a wearable, so there are no sleep stages and no overnight heart rate, HRV or breathing (the app never infers them).");
  const recorded = recordedNights.length ? await describeRecorded(supabase, userId, recordedNights) : null;
  return {
    available: true,
    window_days: days,
    nights_logged: nights.length,
    goal: formatDuration(goal),
    average_asleep: formatDuration(avg),
    nights_at_goal: nights.filter((n) => n.asleepMinutes >= goal).length,
    shortest: formatDuration(Math.min(...nights.map((n) => n.asleepMinutes))),
    longest: formatDuration(Math.max(...nights.map((n) => n.asleepMinutes))),
    last_night: { date: last.nightOf, asleep: formatDuration(last.asleepMinutes), in_bed_only: last.asleepEstimated, bed: formatClock(clockMinutesInTz(last.bedAt, last.timezone)), source: last.sources.join(", "), recorded_by_wearable: last.recorded },
    recorded,
    typical_times: pattern.typicalBed === null ? null : { bedtime: formatClock(pattern.typicalBed), wake: formatClock(pattern.typicalWake!), bedtime_moves_minutes: pattern.bedSpread, wake_moves_minutes: pattern.wakeSpread, steadiness: pattern.steadiness },
    average_nightly_score: scoreAverage.average === null ? null : Math.round(scoreAverage.average),
    partial_nights_left_out_of_score: scoreAverage.partial,
    estimated_sleep_debt: debt.nightsWithData ? { minutes_behind: debt.debtMinutes, band: debt.band, trend: debt.trend, how: "Rolling 14 nights: a short night adds its whole shortfall; a long night repays half of the extra, only against what's owed; unlogged nights change nothing. An estimate from entries, not a measurement." } : null,
    suggested_windows: windows.bedWindow ? { bedtime: `${formatClock(windows.bedWindow.start)}–${formatClock(windows.bedWindow.end)}`, wake: `${formatClock(windows.wakeWindow!.start)}–${formatClock(windows.wakeWindow!.end)}`, based_on: windows.anchorSource === "target" ? "the wake time they chose" : "their typical wake time", gradual_plan: windows.adjustment ? `${windows.adjustment.minutesPerNight} min ${windows.adjustment.direction} a night for about ${windows.adjustment.nights} nights` : null } : null,
    checkin_patterns: associations(nights, checkins).map(describeAssociation),
    checkins_logged: checkins.length,
    data_gaps: gaps,
    ...(withheld ? { health_platform_nights_not_shared: withheld, health_platform_note: HEALTH_SHARING_OFF_NOTE } : {}),
    rules: "Use these figures as they are. They describe logged sleep; they are not medical measurements. Stages and overnight heart rate, HRV and breathing, where present, are the wearable's own readings shared through the health platform: quote them as the device's, compare HRV and heart rate only with the athlete's own earlier nights (never with population norms), and never call any of them a recovery score or a sign of illness. Don't diagnose insomnia, apnoea or any disorder; for persistent problems suggest a doctor or sleep specialist. Any training change you suggest goes through a proposal card the athlete must accept.",
  };
}

const avgOf = (xs: number[], decimals: number) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10 ** decimals) / 10 ** decimals : null);

/**
 * What the wearable recorded, as data: stage shares of the latest recorded night, average stage shares over the
 * recorded nights, and overnight measurements for the latest night and the window. Every figure is the device's
 * reading or an average of them; a series the device never recorded is null.
 */
async function describeRecorded(supabase: SupabaseClient, userId: string, recordedNights: NightSummary[]) {
  const latest = recordedNights[0]!;
  const sample = recordedNights.slice(0, 30);
  const stages = await listSleepStages(supabase, userId, sample.flatMap((n) => n.sessions.map((s) => s.id)));
  // A stage the device never recorded is null, never "0m": a phone's bare asleep record says nothing about deep or REM.
  const shares = (rows: typeof stages) => {
    const t = stageShares(rows.map((r) => ({ stage: r.stage, startedAt: r.started_at, endedAt: r.ended_at })));
    if (!t) return null;
    const part = (p: { minutes: number; pct: number } | null) => (p ? { minutes: formatDuration(p.minutes), pct: p.pct } : null);
    return {
      asleep_by_stage: formatDuration(t.asleepMinutes),
      stage_detail: t.staged ? "light, deep and REM recorded" : "the device recorded sleep without stages: deep, REM and light are unknown, not zero",
      deep: part(t.deep),
      rem: part(t.rem),
      light: part(t.light),
      awake: t.awakeMinutes ? formatDuration(t.awakeMinutes) : null,
      unlabelled_asleep: part(t.unlabelled),
    };
  };
  const latestIds = new Set(latest.sessions.map((s) => s.id));
  const hr = (n: NightSummary) => n.vitals?.heartRate?.avg ?? null;
  const hrv = (n: NightSummary) => n.vitals?.hrv?.avgMs ?? null;
  const rr = (n: NightSummary) => n.vitals?.respiratoryRate?.avg ?? null;
  const nums = (f: (n: NightSummary) => number | null) => sample.map(f).filter((v): v is number => v !== null);
  const method = sample.find((n) => n.vitals?.hrv)?.vitals?.hrv?.method;
  return {
    nights_recorded: recordedNights.length,
    latest_night: {
      date: latest.nightOf,
      in_bed: formatDuration(latest.inBedMinutes),
      stages: shares(stages.filter((s) => latestIds.has(s.session_id))),
      overnight_heart_rate_bpm: latest.vitals?.heartRate ? { avg: latest.vitals.heartRate.avg, min: latest.vitals.heartRate.min, max: latest.vitals.heartRate.max } : null,
      hrv_ms: latest.vitals?.hrv ? { avg: latest.vitals.hrv.avgMs, method: HRV_METHOD_LABEL[latest.vitals.hrv.method], readings: latest.vitals.hrv.samples } : null,
      breathing_per_min: latest.vitals?.respiratoryRate ? { avg: latest.vitals.respiratoryRate.avg, min: latest.vitals.respiratoryRate.min, max: latest.vitals.respiratoryRate.max } : null,
    },
    window: {
      nights: sample.length,
      stage_shares_average: shares(stages),
      overnight_heart_rate_bpm_avg: avgOf(nums(hr), 0),
      hrv_ms_avg: avgOf(nums(hrv), 1),
      hrv_method: method ? HRV_METHOD_LABEL[method] : null,
      breathing_per_min_avg: avgOf(nums(rr), 1),
      nights_with_heart_rate: nums(hr).length,
      nights_with_hrv: nums(hrv).length,
    },
    how: "Stages and measurements are the wearable's, shared through Apple Health or Health Connect; the app only totals and averages them. The nightly score does not use them. Compare a night only with this athlete's own earlier nights.",
  };
}
