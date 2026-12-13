import { APPROVED_MAP_PROVIDER } from "@/lib/domain/map-style";

export const metadata = { title: "Privacy Policy (Draft)" };

/**
 * Draft for counsel. The facts below are taken from the code (docs/LEGAL_REQUIREMENTS.md and
 * docs/launch-audit/SECURITY_PRIVACY.md list where each one comes from); the bracketed parts are for counsel to
 * complete. Keep this page in step with docs/legal/PRIVACY_POLICY_DRAFT.md, ios/App/App/PrivacyInfo.xcprivacy and the
 * App Store privacy answers; tests/unit/privacy-notice-facts.test.tsx checks the facts most likely to drift.
 */
export default function PrivacyPage() {
  return (
    <>
      <h1>Privacy Policy</h1>
      <p>Draft last updated: [DATE — to be completed by counsel]</p>
      <p>[DRAFT FOR COUNSEL REVIEW — not in force. Counsel to confirm every statement below before publication.]</p>
      <h2>What we collect</h2>
      <ul>
        <li>Account data: email address, display name, optional avatar.</li>
        <li>
          Training profile: age (to confirm adult eligibility and estimate calories), sex (male or female, used for calorie and nutrition estimates and,
          if you allow AI, given to the AI Coach; an account created before this choice was narrowed may still hold &ldquo;not specified&rdquo;), height,
          weight, goals, experience, equipment, diet style and preferences.
        </li>
        <li>Activity data you log: workouts, sets, personal records, bodyweight, optional body measurements, nutrition and water.</li>
        <li>
          Runs and walks you record with GPS: your location is read only during a recording you started (including while your phone is locked, if you
          allow it) and is used to work out distance, pace and your route. The simplified route is saved to your account on our database provider
          (Supabase), where only you can see it; it is never used for advertising and is never sent to our AI provider. Location is not read at any other
          time.
        </li>
        <li>
          Map background (only if we switch it on): the run map can show a street-map background from {APPROVED_MAP_PROVIDER.name}. When it is on, your
          device asks {APPROVED_MAP_PROVIDER.name} for the map pictures (tiles) of the area on your screen, so {APPROVED_MAP_PROVIDER.name} receives your
          IP address and the map area you are looking at, which can show roughly where you ran. It is not sent your route or your account details: your
          route is drawn by the app on top of the map.
          When the background is off, no map service is contacted. [Counsel and owner to confirm before it is switched on for members.]
        </li>
        <li>
          Apple Health / Health Connect data, only if you connect it and only the types you allow: daily steps, sleep records (time in bed, time asleep,
          sleep stages where your watch or ring recorded them) and overnight heart rate, heart-rate variability and respiratory rate. We only read; we
          never write to Apple Health or Health Connect. This data is never used for advertising or marketing and is never sold. It is sent to our AI
          provider only if you have allowed AI and have also turned on the separate setting &ldquo;Share Apple Health / Health Connect data with the AI
          Coach&rdquo;, which is off until you turn it on.
        </li>
        <li>
          Optional sensitive wellness information (physical limitation notes, recovery check-ins, sleep entries and sleep check-ins) — stored only after
          you give wellness consent; our database refuses to store them without it. You can withdraw it at any time.
        </li>
        <li>
          Photos you choose to take or upload: progress photos and Body Scan photos (with optional tape measurements) are stored in private storage at
          our storage provider and are visible only to you; no AI analyses them. A meal photo or food-label photo you choose to send for an estimate is
          sent to our AI provider for that request, after a separate food-photo permission, and is not stored by us.
        </li>
        <li>
          Faith content: faith features are part of every account. What we hold is what you choose to write or do there — prayer-journal entries, Bible
          reading history, highlights, bookmarks and notes, memory verses, study and devotional progress, and faith goals and reminders. Journal entries are
          stored on our database provider and readable only by you (our administrators have no access path to them). An entry is sent to the AI Coach only
          if you first turn on the separate journal permission in Profile (off by default) and then mark that entry &ldquo;Share with AI Coach&rdquo;.
        </li>
        <li>
          AI features, each only after you allow AI data sharing: AI Coach conversations, coaching memories you choose to keep (only while memory is on),
          Biblical AI and Bible questions, AI meal-plan requests, meal-photo and food-label checks, &ldquo;Ask AI about this food&rdquo; questions, and a
          weekly progress report written from your week&apos;s figures. Each sends our AI provider your request together with the parts of your account the
          feature needs (shown to you before you first allow it; you can withdraw this in Profile → Privacy &amp; data). Biblical AI questions can reveal
          your religious beliefs or health matters. If you report a Biblical AI answer as inaccurate, a copy of that question and answer is kept for our
          team to check.
        </li>
        <li>Barcode scans and food searches: the barcode or search text is sent to Open Food Facts and USDA FoodData Central to look the food up.</li>
        <li>Billing status from our payment processors: Stripe for purchases on the website, and Apple or Google (through RevenueCat) for purchases in the app. We do not store card numbers.</li>
        <li>
          Workout events and logs: for each workout we record our own events (workout started, first set completed, completed or abandoned) with the
          time, and use them in totals for our team. Our servers keep error logs and request records (for example time, IP address and a redacted error
          message; some lines carry your account ID). We use no third-party analytics, crash-reporting or advertising software.
        </li>
      </ul>
      <h2>How we use it</h2>
      <p>
        To provide and personalize the service, process payments, keep the service secure, count overall use of the service from our own workout events,
        and comply with law. We do not use your data for advertising and do not track you across other companies&apos; apps or websites. [Counsel to
        complete.]
      </p>
      <h2>Processing by our providers is not selling or sharing for advertising</h2>
      <p>
        Everything above is held and processed by the service providers listed below so that the app can work: our database and storage provider
        holds your account and logs, our AI provider receives the data a feature needs only when you use that feature and after you allow it, and our
        payment processors handle subscriptions. They act on our instructions to provide the service. We do not sell personal data and do not share it
        with anyone for advertising or for their own purposes. [Counsel to confirm the wording and any applicable &ldquo;sale&rdquo; or
        &ldquo;sharing&rdquo; definitions under state law.]
      </p>
      <h2>Processors</h2>
      <p>
        Supabase (database, authentication, storage), Stripe (web payments), RevenueCat with Apple and Google (in-app purchases), Anthropic (AI
        responses), Open Food Facts and USDA FoodData Central (food look-ups), {APPROVED_MAP_PROVIDER.name} (map background, only if switched on), Vercel (hosting).
        [Counsel to verify and list data processing agreements.]
      </p>
      <h2>How long we keep it</h2>
      <p>
        Your data stays in your account until you delete it or delete your account; nothing is deleted on a schedule today. Some records are kept after
        account deletion: our authentication provider&apos;s sign-in records (with your account ID and email), our team&apos;s audit entries about your
        account, server logs at our hosting provider, and database backups until they expire. [Owner to decide retention periods; counsel to review.]
      </p>
      <h2>Your rights</h2>
      <p>
        You can export your data and permanently delete your account from Profile → Privacy &amp; data. The export includes the records we hold about your
        account outside your own entries, such as our team&apos;s audit entries about you and, where our authentication provider makes it available to us, your recent
        sign-in history. Deleting your account removes your
        data, photos and routes from our database and storage; our providers delete their copies under their own retention terms [counsel to confirm with
        each provider&apos;s agreement]. Deleting a single run or walk removes its route immediately.
      </p>
      <h2>Not medical advice</h2>
      <p>Narrow Gate Fitness provides general fitness information and is not a medical service.</p>
      <h2>Contact</h2>
      <p>[Contact details to be added.]</p>
    </>
  );
}
