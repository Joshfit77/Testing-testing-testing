import type { AiRelease } from "@/lib/domain/membership";

/** A screen or setting a member might look for by name (the search covers the app, not only its content). */
export interface SearchDestination {
  name: string;
  href: string;
  hint: string;
}

export const MEAL_PHOTO_HREF = "/nutrition/photo";

/** Entries that lead to an AI assistant: listed only while that assistant is released to the member. */
const AI_HREFS: Readonly<Record<string, keyof AiRelease>> = { "/coach": "coach", "/faith/biblical-ai": "biblical" };

const SCREENS: readonly SearchDestination[] = [
  { name: "Notifications", href: "/profile/notifications", hint: "Reminders for Faith, workouts, food, water and recovery; quiet hours" },
  { name: "Plans & billing", href: "/profile/billing", hint: "Membership, subscription, cancel or change plan" },
  { name: "Goals & training preferences", href: "/profile/preferences", hint: "Goal, experience, schedule, equipment, diet" },
  { name: "Customize Home", href: "/profile/customize", hint: "Choose and order what Home and Faith show" },
  { name: "Account & units", href: "/profile#account", hint: "Name, units, height, time zone, password" },
  { name: "Display: text size, reduce motion", href: "/profile#display", hint: "Larger text, fewer animations" },
  { name: "Privacy & data, export, delete account", href: "/profile#privacy", hint: "Download your data, consents, delete" },
  { name: "My Progress", href: "/progress", hint: "Overview, body map, photos, badges, history" },
  { name: "Badges", href: "/progress/badges", hint: "Milestones earned and what's next" },
  { name: "Sleep & Recovery", href: "/progress/sleep", hint: "Nightly reports, sleep debt, schedule, energy" },
  { name: "Body Scan", href: "/progress/body-scan", hint: "Guided photos and measurements" },
  { name: "Strength & Body Map", href: "/progress/body-map", hint: "Muscle map and strength ranks" },
  { name: "Training calendar", href: "/calendar", hint: "Planned sessions, runs, walks, rest days" },
  { name: "Run & walk", href: "/run", hint: "GPS runs and walks, running plans, records" },
  { name: "Program builder", href: "/train/build", hint: "Build a program around your goals" },
  { name: "Workout history", href: "/train/history", hint: "Every completed workout" },
  { name: "My workouts (templates)", href: "/train/templates", hint: "Saved workouts to start again" },
  { name: "Recovery", href: "/train/recovery", hint: "Readiness and recovery check-ins" },
  { name: "Training review", href: "/train/review", hint: "How your training is going" },
  { name: "Barcode scanner / Nutrition Score", href: "/nutrition/scanner", hint: "Scan a packaged food" },
  { name: "Meal photo", href: MEAL_PHOTO_HREF, hint: "Log a meal from a photo" },
  { name: "Recipes", href: "/nutrition/recipes", hint: "Recipes with servings and macros" },
  { name: "Meal planner", href: "/nutrition/planner", hint: "Plan meals for the week" },
  { name: "Grocery list", href: "/nutrition/grocery", hint: "From your planned meals" },
  { name: "Supplements", href: "/nutrition/supplements", hint: "Evidence, doses and your stack" },
  { name: "Diets", href: "/nutrition/diets", hint: "Choose your eating style" },
  { name: "Nutrition insights", href: "/nutrition/insights", hint: "Weekly averages and trends" },
  { name: "Bible", href: "/faith/bible", hint: "Read, search, highlight, take notes" },
  { name: "Prayer journal", href: "/faith/journal", hint: "Prayers, praise and reflections" },
  { name: "Reading journey", href: "/faith/journey", hint: "Read through Scripture in 30 to 365 days" },
  { name: "Scripture memory", href: "/faith/memory", hint: "Memorize verses" },
  { name: "Bible studies", href: "/faith/studies", hint: "Guided studies" },
  { name: "Ask the Bible (Biblical AI)", href: "/faith/biblical-ai", hint: "Questions answered from Scripture" },
  { name: "40 Days Through the Narrow Gate", href: "/faith#todays-devotional", hint: "The daily devotional challenge" },
  { name: "AI Coach", href: "/coach", hint: "Ask about training, food, recovery" },
];

/**
 * The screens Search can list for this member (pure, unit-tested). The AI Coach is left out while the coach is not
 * released, and Biblical AI ("Ask the Bible") while Biblical AI is not (report 16, E-13a, AIOFF-R2-3): hidden, not
 * removed, so the list is unchanged when they are. "Ask the Bible" led to the older Bible helper until it was retired
 * (E-13b); it now leads to Biblical AI, where every Bible question is asked.
 */
export function searchDestinations(ai: AiRelease): SearchDestination[] {
  return SCREENS.filter((s) => {
    const assistant = AI_HREFS[s.href];
    return !assistant || Boolean(ai[assistant]);
  });
}
