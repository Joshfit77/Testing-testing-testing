/**
 * The demo's test guide: every area of the app with a link to each screen, and a plain label wherever something is
 * simulated, needs the iPhone app, is part of Pro All Access, or is built but not yet released (on in a private
 * preview only). Shown at /preview-guide on demo servers; a test opens every link in it.
 */
export type GuideTag = "simulated" | "iphone" | "pro" | "unreleased";

export const GUIDE_TAGS: Record<GuideTag, string> = {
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
      { label: "Home dashboard", href: "/home", note: "Today's workout, nutrition, Faith and recovery at a glance." },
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
      { label: "Train (start today's workout)", href: "/train", note: "Tap Start to open the live workout with rest timers, exercise demonstrations and Swap." },
      { label: "Exercise library with demonstrations", href: "/train/exercises" },
      { label: "Programs", href: "/train/programs" },
      { label: "Build my program", href: "/train/build", note: "The custom program builder." },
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
      { label: "Nutrition (food log, water)", href: "/nutrition" },
      { label: "Meal planner", href: "/nutrition/planner" },
      { label: "Prep plan", href: "/nutrition/planner/prep" },
      { label: "Recipes", href: "/nutrition/recipes" },
      { label: "New recipe", href: "/nutrition/recipes/new" },
      { label: "Grocery list", href: "/nutrition/grocery" },
      { label: "Saved meals", href: "/nutrition/saved-meals" },
      { label: "Barcode scanner", href: "/nutrition/scanner", note: "In a browser it uses the web camera and asks permission; the iPhone app uses the native scanner.", tags: ["iphone"] },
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
      { label: "Run", href: "/run", note: "The sample member has eight recorded runs." },
      { label: "Record a run", href: "/run/record", note: "Uses the browser's location while the page is open. Tracking with the screen locked, and Apple Health, need the iPhone app.", tags: ["iphone"] },
    ],
  },
  {
    title: "Faith",
    items: [
      { label: "Faith dashboard", href: "/faith", note: "Includes the member's day in the 40-day challenge." },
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
      { label: "Narrow Gate Biblical AI", href: "/faith/biblical-ai", note: "Ask anything; switch Free and Pro to see the limits and deep studies.", tags: ["simulated", "unreleased"] },
      { label: "Saved studies", href: "/faith/biblical-ai/saved", tags: ["unreleased"] },
      { label: "New personalized study", href: "/faith/biblical-ai/studies/new", tags: ["simulated", "pro", "unreleased"] },
    ],
  },
  {
    title: "Progress",
    items: [
      { label: "My Progress", href: "/progress" },
      { label: "Progress overview (measurements, personal records)", href: "/progress/overview" },
      { label: "Badges and ranks", href: "/progress/badges" },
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
