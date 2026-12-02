/**
 * The demo's test guide: every area of the app with a link to each screen, and a plain label wherever something is
 * simulated, needs the iPhone app, is part of Pro All Access, or is built but not yet released (on in a private
 * preview only). Shown at /preview-guide on demo servers; a test opens every link in it.
 */
export type GuideTag = "updated" | "simulated" | "iphone" | "pro" | "unreleased";

export const GUIDE_TAGS: Record<GuideTag, string> = {
  updated: "Changed in this update",
  simulated: "Simulated here",
  iphone: "Needs the iPhone app",
  pro: "Pro All Access",
  unreleased: "Not released yet",
};

export interface GuideItem {
  label: string;
  href: string;
  /** What to try, or what is different in a browser preview. */
  note?: string;
  tags?: GuideTag[];
}

export interface GuideSection {
  title: string;
  intro?: string;
  items: GuideItem[];
}

export const GUIDE: GuideSection[] = [
  {
    title: "Home and your plan",
    items: [
      { label: "Home dashboard", href: "/home", note: "New: how far through the program you are, and compact rows for running this week, achievements (latest and next) and today's habits.", tags: ["updated"] },
      { label: "Your plan", href: "/plan" },
      { label: "Training calendar", href: "/calendar" },
      { label: "Search", href: "/search" },
      { label: "Customize Home", href: "/profile/customize" },
    ],
  },
  {
    title: "Training",
    intro: "Start a workout from Train to try live logging: sets, the rest timer, swapping an exercise, and finishing.",
    items: [
      { label: "Train (start today's workout)", href: "/train", note: "New: the active program has its own card (week, day, % complete, what is next), and the library, builder, exercises, history and records are each one tap away. Tap Start for the live workout.", tags: ["updated"] },
      { label: "Exercise library with demonstrations", href: "/train/exercises" },
      { label: "Programs", href: "/train/programs", note: "New: open Filters for \"Where I train\" (gym, home, outdoors); session lengths are now the real range of each program's days.", tags: ["updated"] },
      { label: "Build my program", href: "/train/build", note: "New: on the review step you can save the program for later instead of starting it.", tags: ["updated", "pro"] },
      { label: "My workouts (templates)", href: "/train/templates" },
      { label: "New workout", href: "/train/templates/new" },
      { label: "Workout history", href: "/train/history" },
      { label: "Training review", href: "/train/review" },
      { label: "Recovery & mobility", href: "/train/recovery" },
      { label: "Habit programs", href: "/train/habits" },
    ],
  },
  {
    title: "AI Coach",
    items: [
      { label: "AI Coach", href: "/coach", note: "Replies are written by a script here and say so; the real coach needs the AI provider.", tags: ["simulated"] },
      { label: "Coaching memory", href: "/coach/memory" },
      { label: "AI usage", href: "/coach/usage" },
    ],
  },
  {
    title: "Nutrition",
    items: [
      { label: "Nutrition (food log, water)", href: "/nutrition", note: "New: the day's calories (eaten, goal, remaining), macros and water open the screen. Add a food to see calories as the headline, \"not listed\" instead of 0, and \"Correct these values\" on a logged entry.", tags: ["updated"] },
      { label: "Meal planner", href: "/nutrition/planner" },
      { label: "Prep plan", href: "/nutrition/planner/prep" },
      { label: "Recipes", href: "/nutrition/recipes" },
      { label: "New recipe", href: "/nutrition/recipes/new" },
      { label: "Grocery list", href: "/nutrition/grocery" },
      { label: "Saved meals", href: "/nutrition/saved-meals" },
      { label: "Barcode scanner", href: "/nutrition/scanner", note: "New: type a barcode (try 9002490100070) to see calories first and \"What's in it\": the colours, sweeteners, preservatives, added sugars, caffeine and allergens the product's own data lists. In a browser the camera asks permission; the iPhone app uses the native scanner.", tags: ["updated", "iphone"] },
      { label: "Meal photo", href: "/nutrition/photo", note: "The estimate is a scripted sample here. Built, not yet released: on in this preview only.", tags: ["simulated", "unreleased"] },
      { label: "Check a label", href: "/nutrition/label", note: "The label reading is a scripted sample here.", tags: ["simulated"] },
      { label: "Compare products", href: "/nutrition/compare" },
      { label: "Diets", href: "/nutrition/diets" },
      { label: "Nutrition insights", href: "/nutrition/insights" },
      { label: "Supplements", href: "/nutrition/supplements" },
    ],
  },
  {
    title: "Running and cardio",
    items: [
      { label: "Run", href: "/run", note: "New: start buttons first, then this week and this month (distance, activities, time, pace), records and recent activities. Open a recent run for its splits (the best one marked), a calorie estimate and stats-only sharing. The sample member has eight recorded runs.", tags: ["updated"] },
      { label: "Record a run", href: "/run/record", note: "New: a map of the route you can pan and zoom, GPS signal states in words, optional auto-pause, and moving time that counts only movement. Uses the browser's location while the page is open. Tracking with the screen locked, and Apple Health, need the iPhone app.", tags: ["updated", "iphone"] },
    ],
  },
  {
    title: "Faith",
    items: [
      { label: "Faith dashboard", href: "/faith", note: "New: the verse of the day first and once, one Biblical AI card, and ten named places (reading history, practice history and saved studies were not linked before). The 40 squares of the challenge open with a tap.", tags: ["updated"] },
      { label: "Bible reader", href: "/faith/bible" },
      { label: "John 3 in the reader", href: "/faith/bible/john/3" },
      { label: "Search the Bible", href: "/faith/bible/search" },
      { label: "My Bible (highlights, notes)", href: "/faith/bible/saved" },
      { label: "Reading history", href: "/faith/bible/history" },
      { label: "Reading journey (reading plans)", href: "/faith/journey" },
      { label: "Choose a journey", href: "/faith/journey/new" },
      { label: "Guided studies", href: "/faith/studies" },
      { label: "Scripture memory", href: "/faith/memory" },
      { label: "Prayer journal", href: "/faith/journal" },
      { label: "New prayer", href: "/faith/journal/new" },
      { label: "Practice history (prayer and reading tracker)", href: "/faith/practices" },
    ],
  },
  {
    title: "Biblical AI",
    intro: "The search of the Berean Standard Bible, the limits and the screens are real. The wording of each answer is a fixed sample, and a notice on every answer says so.",
    items: [
      { label: "Narrow Gate Biblical AI", href: "/faith/biblical-ai", note: "New: the answer comes first, passages are folded beside it, follow-up questions are offered, and the question box stays within reach. Switch Free and Pro to see the limits and deep studies.", tags: ["updated", "simulated", "unreleased"] },
      { label: "Saved studies", href: "/faith/biblical-ai/saved", tags: ["unreleased"] },
      { label: "New personalized study", href: "/faith/biblical-ai/studies/new", tags: ["simulated", "pro", "unreleased"] },
    ],
  },
  {
    title: "Progress",
    items: [
      { label: "My Progress", href: "/progress" },
      { label: "Progress overview (measurements, personal records)", href: "/progress/overview" },
      { label: "Badges and ranks", href: "/progress/badges", note: "New: one collection. Recently earned and next up at the top, each rank ladder as a grid, and a detail view for every badge.", tags: ["updated"] },
      { label: "Strength & Body Map", href: "/progress/body-map" },
      { label: "Body Scan", href: "/progress/body-scan" },
      { label: "Weekly reports", href: "/progress/reports" },
      { label: "Sleep & Recovery", href: "/progress/sleep", note: "Nights marked as from a watch are sample data; real ones come from Apple Health in the iPhone app.", tags: ["iphone"] },
      { label: "Log sleep", href: "/progress/sleep/log" },
      { label: "Sleep history", href: "/progress/sleep/history" },
      { label: "Sleep debt", href: "/progress/sleep/debt" },
      { label: "Daily energy", href: "/progress/sleep/energy" },
      { label: "Sleep schedule", href: "/progress/sleep/schedule" },
      { label: "Wake-up alarm", href: "/progress/sleep/alarm", note: "Reminders show inside the app here; notifications on the lock screen need the iPhone app.", tags: ["iphone"] },
    ],
  },
  {
    title: "Friends and accountability",
    intro: "Built, not yet released, and on in this preview only. The sample member has no friends yet, and there is no leaderboard screen: only the privacy setting for one exists.",
    items: [
      { label: "Friends", href: "/friends", tags: ["unreleased"] },
      { label: "Friends privacy", href: "/friends/privacy", tags: ["unreleased"] },
      { label: "Accountability partners", href: "/profile/accountability", tags: ["unreleased"] },
    ],
  },
  {
    title: "Profile and settings",
    items: [
      { label: "You (profile, sign out, delete account)", href: "/profile" },
      { label: "Training preferences", href: "/profile/preferences" },
      { label: "Notifications", href: "/profile/notifications", note: "In-app reminders work here; push notifications need the iPhone app.", tags: ["iphone"] },
      { label: "Membership (Free and Pro)", href: "/profile/billing", note: "Purchases are off: nothing can be bought or charged. Use the Free / Pro switch in the demo bar instead." },
    ],
  },
];

/** Flows that start signed out; the guide explains them (they aren't links to open while signed in). */
export const GUIDE_SEPARATE_FLOWS = [
  "Onboarding as a new member: You › Sign out, then “Start as a new member” on the sign-in screen.",
  "Create account: You › Sign out, then “Create account”. Any email address works; no email is sent, and the account exists only in this test database.",
  "Back to the sample member: “Explore with sample data” on the sign-in screen, or open the preview's address again.",
];
