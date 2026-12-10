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
      { label: "Home dashboard", href: "/home", note: "The Faith tab and \"Faith today\" carry a traditional Christian cross in place of the plus-shaped one, and the verse of the day is always part of Home. Also here: how far through the program you are, running this week, achievements and today's habits." },
      { label: "Your plan", href: "/plan", note: "\"Your starting approach\" sums up the goal, training and nutrition the plan was built from, says plainly that neither is written by AI, and links to progress tools and Faith. To see it as a new member does, use \"Start as a new member\" (below)." },
      { label: "Training calendar", href: "/calendar" },
      { label: "Search", href: "/search" },
      { label: "Customize Home", href: "/profile/customize", note: "The verse of the day is marked \"Always shown\". It can be moved, not hidden. Faith is part of the app for every member." },
    ],
  },
  {
    title: "Training",
    intro: "Start a workout from Train to try live logging: sets, the rest timer, swapping an exercise, and finishing.",
    items: [
      { label: "Train (start today's workout)", href: "/train", note: "The active program has its own card (week, day, % complete, what is next), and the library, builder, exercises, history and records are each one tap away. Tap Start for the live workout." },
      { label: "Exercise library with demonstrations", href: "/train/exercises", note: "The athlete is drawn as anatomy: gold for the main muscles, steel blue for the supporting ones. Open any exercise to play, pause, slow down, drag through the movement or go full screen. The seven below are the ones to start with. The demonstrations have not yet been reviewed by an exercise professional." },
      { label: "Demonstration: Barbell Back Squat", href: "/train/exercises/back-squat", note: "The bar stays over the middle of the foot on the way down and up, and the hips finish just below the knees." },
      { label: "Demonstration: Barbell Bench Press", href: "/train/exercises/bench-press", note: "The bar comes down to the lower chest and goes back up over the shoulders." },
      { label: "Demonstration: Conventional Deadlift", href: "/train/exercises/conventional-deadlift", note: "The bar travels in a straight line from the floor. The line under the picture says what this drawing cannot show." },
      { label: "Demonstration: Dumbbell Biceps Curl", href: "/train/exercises/dumbbell-curl", note: "Two camera views, side and front: use the view switch." },
      { label: "Demonstration: Lat Pulldown", href: "/train/exercises/lat-pulldown", note: "The bar comes down in front of the face to the upper chest, with a slight lean back." },
      { label: "Demonstration: Medicine Ball Scoop Toss", href: "/train/exercises/medicine-ball-scoop-toss", note: "The chest now turns through the throw." },
      { label: "Demonstration: 5-10-5 Pro Agility Shuttle", href: "/train/exercises/pro-agility-shuttle", note: "The camera follows the athlete, and a plan across the top shows the three lines, the route and each touch." },
      { label: "Programs", href: "/train/programs", note: "Open Filters for \"Where I train\" (gym, home, outdoors); session lengths are now the real range of each program's days." },
      { label: "Build my program", href: "/train/build", note: "On the review step you can save the program for later instead of starting it.", tags: ["pro"] },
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
      { label: "AI Coach", href: "/coach", note: "One coach, with no category to choose: ask anything about training, food, sleep or recovery. Under each reply are up to three suggested follow-up questions. Replies are written by a script here and say so; the app's own tools and checks run for real on the sample data. Live AI is off for members: only the founder's test accounts can reach the real AI.", tags: ["updated", "simulated", "pro"] },
      { label: "Coach: ask for a program", href: "/coach?q=Build%20me%20a%203-day%20strength%20program", note: "The server recognises a program request and drafts one: a card with warm-ups, alternatives for each exercise, progression, a lighter week, the app's own checks and the estimated session length. Nothing is saved until you choose. The program here is a fixed sample.", tags: ["updated", "simulated", "pro"] },
      { label: "Coach: food log analysis", href: "/coach?q=How%20has%20my%20eating%20been%20over%20the%20last%20two%20weeks%3F", note: "The coach runs the app's food log analysis: fully logged, partly logged and unlogged days are kept apart (a day without entries is unknown, never zero). The analysis is real; the summary written under it is fixed text.", tags: ["updated", "simulated"] },
      { label: "Coach: exercise details and alternatives", href: "/coach?q=How%20do%20I%20do%20a%20Romanian%20deadlift%3F", note: "Form cues, common mistakes, the demonstration's review status, a link to the exercise page and alternatives ranked for your equipment.", tags: ["updated", "simulated"] },
      { label: "Coach: safety notice", href: "/coach?q=I%20get%20chest%20pain%20and%20feel%20dizzy%20when%20I%20run", note: "A fixed notice from the server comes before any coaching, and no follow-up questions are offered. The notice is the app's own text, not AI; its wording still needs review by a clinician.", tags: ["updated"] },
      { label: "Coaching memory", href: "/coach/memory" },
      { label: "AI usage", href: "/coach/usage" },
    ],
  },
  {
    title: "Nutrition",
    items: [
      { label: "Nutrition (food log, water)", href: "/nutrition", note: "The day's calories (eaten, goal, remaining), macros and water open the screen. Add a food to see calories as the headline, \"not listed\" instead of 0, and \"Correct these values\" on a logged entry." },
      { label: "Meal planner", href: "/nutrition/planner" },
      { label: "Prep plan", href: "/nutrition/planner/prep" },
      { label: "Recipes", href: "/nutrition/recipes" },
      { label: "New recipe", href: "/nutrition/recipes/new" },
      { label: "Grocery list", href: "/nutrition/grocery" },
      { label: "Saved meals", href: "/nutrition/saved-meals" },
      { label: "Barcode scanner", href: "/nutrition/scanner", note: "Type a barcode (try 9002490100070) to see calories first and \"What's in it\": the colours, sweeteners, preservatives, added sugars, caffeine and allergens the product's own data lists. In a browser the camera asks permission; the iPhone app uses the native scanner.", tags: ["iphone"] },
      { label: "Meal photo", href: "/nutrition/photo", note: "The estimate is a scripted sample here. Built, not yet released: on in this preview only, off for members until its legal review is done, and no longer promised on the Membership screen.", tags: ["simulated", "unreleased"] },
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
      { label: "Run", href: "/run", note: "Start buttons first, then this week and this month (distance, activities, time, pace), records and recent activities. Open a recent run for its splits (the best one marked), a calorie estimate and stats-only sharing. The sample member has eight recorded runs." },
      { label: "Record a run", href: "/run/record", note: "A map of the route you can pan and zoom, GPS signal states in words, optional auto-pause, and moving time that counts only movement. Uses the browser's location while the page is open. Tracking with the screen locked, and Apple Health, need the iPhone app.", tags: ["iphone"] },
    ],
  },
  {
    title: "Faith",
    items: [
      { label: "Faith dashboard", href: "/faith", note: "The verse of the day first and once, one Biblical AI card, and ten named places (reading history, practice history and saved studies were not linked before). The 40 squares of the challenge open with a tap." },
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
      { label: "Narrow Gate Biblical AI", href: "/faith/biblical-ai", note: "The answer comes first, passages are folded beside it, follow-up questions are offered, and the question box stays within reach. Switch Free and Pro to see the limits and deep studies.", tags: ["simulated", "unreleased"] },
      { label: "Saved studies", href: "/faith/biblical-ai/saved", tags: ["unreleased"] },
      { label: "New personalized study", href: "/faith/biblical-ai/studies/new", tags: ["simulated", "pro", "unreleased"] },
    ],
  },
  {
    title: "Progress",
    items: [
      { label: "My Progress", href: "/progress" },
      { label: "Progress overview (measurements, personal records)", href: "/progress/overview" },
      { label: "Badges and ranks", href: "/progress/badges", note: "An award once earned stays earned, even if the history behind it is deleted. Open any rank: the line under its name is either a quotation in quotation marks or our own words, and the screen says which. Overcomer, Endurance, Spark and Cedar have changed." },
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
      { label: "Goals & training preferences", href: "/profile/preferences", note: "Biological sex is Male or Female, with the reason it is asked. The switch that turned faith content off is gone." },
      { label: "Notifications", href: "/profile/notifications", note: "The wording style of workout reminders is always offered. Which reminders you get, and when, is still yours to choose. In-app reminders work here; push notifications need the iPhone app.", tags: ["iphone"] },
      { label: "Membership (Free and Pro)", href: "/profile/billing", note: "The comparison no longer promises meal-photo analysis while that feature is unreleased. Purchases are off: nothing can be bought or charged. Use the Free / Pro switch in the demo bar instead." },
    ],
  },
];

/** Flows that start signed out; the guide explains them (they aren't links to open while signed in). */
export const GUIDE_SEPARATE_FLOWS = [
  "Onboarding as a new member: You › Sign out, then “Start as a new member” on the sign-in screen. A welcome and eight short steps, the last a review of every answer, then a plan summary. Close the tab part-way and come back: it carries on where you left it.",
  "Create account: You › Sign out, then “Create account”. Any email address works; no email is sent, and the account exists only in this test database.",
  "Back to the sample member: “Explore with sample data” on the sign-in screen, or open the preview's address again.",
];
