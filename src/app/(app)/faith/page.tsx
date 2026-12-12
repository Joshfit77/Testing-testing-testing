import Link from "next/link";
import { BellRing, BookMarked, BookOpen, Brain, ChevronRight, Flame, GraduationCap, History, MessageCircleQuestion, NotebookPen, Route, Search, Sparkles, SlidersHorizontal } from "lucide-react";
import { MainHeader } from "@/components/shell/main-header";
import { EmptyState } from "@/components/common/states";
import { FaithChallenge } from "@/components/faith/faith-challenge";
import { JournalEntryCard } from "@/components/faith/journal-entry-card";
import { journalSharingAllowed } from "@/lib/domain/journal";
import { PracticesPanel } from "@/components/faith/practices-panel";
import { Badge } from "@/components/ui/badge";
import { FAITH_MOTIVATIONS, SCRIPTURES, THEME_LABELS, TRANSLATION, scriptureForDate, type FaithTheme } from "@/data/content";
import { challengeDayLabel, devotionalForDate } from "@/lib/domain/challenge";
import { verseExcerpt } from "@/lib/domain/scripture";
import { addDays, isoDateInTz, startOfWeek } from "@/lib/domain/dates";
import { describeFaithReminder, FAITH_REMINDER_INFO } from "@/lib/faith-reminders";
import { parseLayoutPrefs, type FaithSection } from "@/lib/layout-prefs";
import { cn } from "@/lib/utils";
import { getServerSupabase } from "@/lib/supabase/server";
import { requireOnboardedUser } from "@/server/auth";
import { getChallengeState } from "@/server/services/challenge";
import { JOURNAL_SELECT, loadFaithReminders, loadPractices, type JournalRow } from "@/server/services/faith";
import { ScriptureNotice } from "@/components/faith/scripture-notice";
import { TodayCard } from "@/components/faith/today-card";
import { chapterHref } from "@/lib/bible/books";
import { todayReadingLink } from "@/lib/faith/today-reading";
import { parseReference } from "@/lib/bible/reference";
import { SceneHero } from "@/components/common/scene-hero";
import { loadDailyGoals } from "@/server/services/daily-goals";
import { loadActiveJourney } from "@/server/services/journeys";
import { loadReadingState } from "@/server/services/bible";
import { scriptureParts } from "@/server/bible/text";
import { ScriptureText } from "@/components/bible/scripture-text";
import { DEVOTIONALS } from "@/data/devotionals";
import { hasRedLetter, type TextPart } from "@/lib/bible/red-letter";
import { BIBLICAL_AI_NAME, BIBLICAL_AI_SUBTITLE } from "@/lib/biblical-ai/config";
import { memberAiRelease } from "@/server/ai-release";

/** Red-letter parts of the 40 devotional verses that contain words of Jesus (the rest are shown plain). */
function devotionalRedLetter(): Record<number, TextPart[]> {
  const out: Record<number, TextPart[]> = {};
  for (const d of DEVOTIONALS) {
    const parts = scriptureParts(d.reference, d.scripture);
    if (hasRedLetter(parts)) out[d.day] = parts;
  }
  return out;
}

export const metadata = { title: "Faith" };

const card = "rounded-2xl border border-border bg-card";
const h2 = "t-section";
/** A folded section's title row: a full-width, 44 px tap target. */
const summary = "flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-4 text-lg font-semibold [&::-webkit-details-marker]:hidden";

export default async function FaithPage({ searchParams }: { searchParams: Promise<{ theme?: string }> }) {
  const sp = await searchParams;
  const { user, profile } = await requireOnboardedUser();

  const supabase = await getServerSupabase();
  const today = isoDateInTz(new Date(), profile.timezone);
  const verse = scriptureForDate(today);
  const motivation = FAITH_MOTIVATIONS[new Date(`${today}T00:00:00Z`).getUTCDate() % FAITH_MOTIVATIONS.length];
  const theme = sp.theme && sp.theme in THEME_LABELS ? (sp.theme as FaithTheme) : null;
  const scriptures = theme ? SCRIPTURES.filter((s) => s.themes.includes(theme)) : SCRIPTURES;
  // Sections the member chose to hide (You → Customize Home). The quick actions and Bible tools are always there.
  const hidden = new Set<FaithSection>(parseLayoutPrefs(profile.layout_prefs).faith?.hidden ?? []);
  const show = (s: FaithSection) => !hidden.has(s);

  const [journalRes, journalCountRes, practiceData, devotionalsRes, challenge, reminders, journey, goals, reading, aiRelease, lastConversation] = await Promise.all([
    supabase.from("faith_journal_entries").select(JOURNAL_SELECT).eq("user_id", user.id).order("entry_date", { ascending: false }).order("created_at", { ascending: false }).limit(3),
    supabase.from("faith_journal_entries").select("id", { count: "exact", head: true }).eq("user_id", user.id),
    loadPractices(supabase, user.id, startOfWeek(addDays(today, -6))),
    supabase.from("content_items").select("id, title, body, scripture_ref").eq("kind", "devotional").eq("is_published", true).order("published_at", { ascending: false }).limit(6),
    getChallengeState(supabase, user.id, profile.timezone),
    loadFaithReminders(supabase, user.id),
    loadActiveJourney(supabase, user.id, profile.timezone),
    loadDailyGoals(supabase, user.id, profile.timezone),
    loadReadingState(supabase, user.id),
    // The switches every AI request checks (the kill switch, the live-AI rule and the Biblical AI flag), read once per
    // request and shared with the layout: the Biblical AI card, its saved studies and the older "Ask" helper are linked
    // only while they let this member use them. Not knowing means not linked.
    memberAiRelease(user.id),
    supabase.from("biblical_ai_conversations").select("id").eq("user_id", user.id).order("updated_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const lastStudy = aiRelease.biblical ? (lastConversation.data?.id as string | undefined) : undefined;
  const journal = (journalRes.data ?? []) as unknown as JournalRow[];
  const journalCount = journalCountRes.count ?? journal.length;
  const remindersOn = reminders.filter((r) => r.enabled);
  // Today's journey passage first, then the last chapter opened, then John 1 for someone new (src/lib/faith/today-reading.ts).
  const read = todayReadingLink(journey, reading);
  // Only the member's own day in the 40-day challenge; the shared calendar rotation is nobody's progress.
  const devotionalDay = challengeDayLabel(challenge.active ? challenge.currentDay : null);
  const verseShown = verseExcerpt(verse.text);
  const verseRef = parseReference(verse.reference);
  const verseChapterHref = verseRef ? chapterHref(verseRef.bookId, verseRef.chapter, verseRef.verseStart) : "/faith/bible";
  const quickAction = `${card} flex min-h-14 flex-col items-center justify-center gap-1 px-2 py-2 text-center text-sm font-semibold leading-tight hover:border-gold-muted`;

  // Every part of Faith, one tap away, each with where the member stands. Asking a question is the Biblical AI card
  // above (shown once); its saved studies are here. When it is switched off the older "Ask" helper is here instead,
  // but only while AI is released to this member (report 16, E-13b): with AI off, nothing here links to an AI helper.
  const practiceCount = practiceData.practices.length;
  const destinations = [
    { href: "/faith/bible", label: "Bible", detail: reading ? `${reading.book.name} ${reading.chapter}` : "All 66 books", icon: BookOpen },
    { href: "/faith/journey", label: "Reading plan", detail: journey ? (journey.day ? `Day ${journey.day} of ${journey.durationDays}` : "Starts soon") : "Choose a plan", icon: Route },
    { href: "/faith/journal", label: "Prayer journal", detail: journalCount ? `${journalCount} ${journalCount === 1 ? "entry" : "entries"}` : "Private to you", icon: NotebookPen },
    { href: "/faith/practices", label: "Practice history", detail: practiceCount ? `${practiceCount} chosen` : "Daily disciplines", icon: Sparkles },
    { href: "/faith/bible/history", label: "Reading history", detail: "Chapters opened", icon: History },
    { href: "/faith/bible/saved", label: "My Bible", detail: "Bookmarks, notes", icon: BookMarked },
    { href: "/faith/bible/search", label: "Search", detail: "Find a verse", icon: Search },
    { href: "/faith/memory", label: "Memorize", detail: "Scripture memory", icon: Brain },
    { href: "/faith/studies", label: "Guided studies", detail: "At your own pace", icon: GraduationCap },
    aiRelease.biblical
      ? { href: "/faith/biblical-ai/saved", label: "Saved studies", detail: "From Biblical AI", icon: MessageCircleQuestion }
      : aiRelease.coach
        ? { href: "/faith/ask", label: "Ask", detail: "About a passage", icon: MessageCircleQuestion }
        : null,
  ].filter((d) => d !== null);
  return (
    <div className="space-y-4">
      <MainHeader title="Faith" />

      {/* Daily Scripture first, and only once: the verse, the chapter it comes from and, folded, a reflection on it. */}
      <SceneHero className="rounded-2xl border border-gold-muted/40" art="/illustrations/cross-dusk.svg" overlay="to-left" minHeight="min-h-[13rem]">
        <section className="flex min-h-[13rem] flex-col justify-end p-4 md:p-6" aria-labelledby="verse-title" data-testid="daily-scripture">
          <h2 id="verse-title" className="t-eyebrow text-champagne/90">
            Verse of the day
          </h2>
          <p className="mt-1 max-w-[20rem] font-serif text-[1.375rem] italic leading-snug text-white [text-shadow:0_1px_8px_rgba(0,0,0,0.6)] md:max-w-xl">
            <ScriptureText parts={scriptureParts(verse.reference, verseShown)} />
          </p>
          <p className="mt-1.5 text-sm text-white/85">
            {verse.reference} ({TRANSLATION.code})
          </p>
          <Link href={verseChapterHref} className="mt-3 inline-flex h-11 w-fit items-center gap-2 rounded-full bg-gold-gradient px-5 text-sm font-semibold text-black shadow-bronze hover:brightness-110" data-testid="read-chapter">
            <BookOpen className="size-4" aria-hidden /> Read chapter
          </Link>
          {show("reflection") && (
            <details className="mt-3 rounded-xl border border-white/15 bg-black/55 backdrop-blur-sm" data-testid="verse-reflection">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 text-sm font-semibold text-white [&::-webkit-details-marker]:hidden">
                <span className="flex items-center gap-2">
                  <Flame className="size-4 text-gold" aria-hidden /> Reflect on this verse
                </span>
                <ChevronRight className="size-4 shrink-0 text-gold transition-transform [details[open]_&]:rotate-90" aria-hidden />
              </summary>
              <div className="space-y-2 px-3 pb-3 text-sm text-white/90">
                {verseShown !== verse.text.trim() && (
                  <blockquote className="font-serif text-base leading-relaxed">
                    &ldquo;
                    <ScriptureText parts={scriptureParts(verse.reference, verse.text)} />
                    &rdquo;
                  </blockquote>
                )}
                <p>{verse.reflection}</p>
                <p className="text-white/70">{motivation}</p>
                <p className="text-xs text-white/60">
                  {TRANSLATION.name} ({TRANSLATION.license})
                </p>
              </div>
            </details>
          )}
        </section>
      </SceneHero>

      {/* The three things members open Faith for, on the first screen: read, today's devotional, pray. */}
      <nav aria-label="Faith quick actions" className="grid grid-cols-3 gap-2">
        <Link href={read.href} className={quickAction} data-testid="faith-read">
          <BookOpen className="size-6 text-gold" aria-hidden />
          <span>{read.title}</span>
          <span className="block max-w-full truncate text-sm font-normal text-muted-foreground">{read.kind === "start" ? "John 1" : read.detail}</span>
        </Link>
        {show("challenge") ? (
          <a href="#todays-devotional" className={quickAction}>
            <Sparkles className="size-6 text-gold" aria-hidden />
            <span>Today&apos;s devotional</span>
            {devotionalDay && <span className="block text-sm font-normal text-muted-foreground">{devotionalDay}</span>}
          </a>
        ) : (
          <Link href="/faith/studies" className={quickAction}>
            <GraduationCap className="size-6 text-gold" aria-hidden />
            <span>Studies</span>
          </Link>
        )}
        <Link href="/faith/journal/new?kind=daily" className={quickAction}>
          <NotebookPen className="size-6 text-gold" aria-hidden />
          <span>Write a prayer</span>
          <span className="block text-sm font-normal text-muted-foreground">Private</span>
        </Link>
      </nav>

      {aiRelease.biblical && (
        <section aria-labelledby="biblical-ai-title" className="rounded-2xl border border-gold-muted bg-[radial-gradient(120%_120%_at_100%_0%,rgba(212,175,55,0.2),transparent_60%)] bg-black p-4" data-testid="biblical-ai-card">
          <div className="flex items-start gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full border border-gold-muted bg-gold/10">
              <BookOpen className="size-5 text-gold" aria-hidden />
            </span>
            <div className="min-w-0">
              <h2 id="biblical-ai-title" className="t-card-title text-lg text-white">
                {BIBLICAL_AI_NAME}
              </h2>
              <p className="font-serif text-sm italic text-champagne">{BIBLICAL_AI_SUBTITLE}</p>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link href="/faith/biblical-ai" className="inline-flex h-11 items-center rounded-full bg-gold-gradient px-4 text-sm font-semibold text-black hover:brightness-110">
              Ask a Biblical Question
            </Link>
            {lastStudy ? (
              <Link href={`/faith/biblical-ai?c=${lastStudy}`} className="inline-flex h-11 items-center rounded-full border border-gold-muted px-4 text-sm font-semibold text-gold-highlight hover:bg-gold/10">
                Continue previous study
              </Link>
            ) : null}
          </div>
        </section>
      )}

      {/* Every part of Faith one tap away. The accessible name stays "Bible tools". */}
      <nav aria-label="Bible tools" className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-5" data-testid="faith-destinations">
        {destinations.map(({ href, label, detail, icon: Icon }) => (
          <Link key={href} href={href} className={`${card} flex min-h-14 items-center gap-2.5 px-3 py-2 hover:border-gold-muted`}>
            <Icon className="size-5 shrink-0 text-gold" aria-hidden />
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold">{label}</span>
              <span className="block truncate text-xs text-muted-foreground">{detail}</span>
            </span>
          </Link>
        ))}
      </nav>

      {show("today") && <TodayCard userId={user.id} journey={journey} goals={goals} />}

      {show("challenge") && (
        <FaithChallenge
          today={challenge.today}
          rotatingDay={devotionalForDate(challenge.today).day}
          enrollment={challenge.active ? { id: challenge.active.id, startedOn: challenge.active.startedOn } : null}
          currentDay={challenge.currentDay}
          checkins={challenge.checkins}
          workoutDates={challenge.workoutDates}
          lastCompletedAt={challenge.lastCompleted?.completedAt ?? null}
          devotionalParts={devotionalRedLetter()}
        />
      )}

      {show("practices") && (
        <details className={`min-w-0 ${card}`} data-testid="faith-practices">
          <summary className={summary}>
            <span className="flex items-center gap-2">
              <Sparkles className="size-5 text-gold" aria-hidden /> Daily practices
            </span>
            <span className="text-sm font-normal text-muted-foreground">{practiceData.practices.length ? `${practiceData.practices.length} chosen` : "Choose a few"}</span>
          </summary>
          {/* Home's "Habits today" links here; a browser opens the fold around a link's target. */}
          <section id="practices" className="scroll-mt-24 px-4 pb-4" aria-labelledby="practices-title">
            <h2 id="practices-title" className="sr-only">
              Daily practices
            </h2>
            <p className="mb-3 text-sm text-muted-foreground">Small, faithful habits. Check them off as you go; nothing here is graded.</p>
            <PracticesPanel practices={practiceData.practices} checkins={practiceData.checkins} today={today} />
          </section>
        </details>
      )}

      {show("journal") && journal.length > 0 && (
        <section aria-labelledby="entries-title">
          <div className="mb-1 flex items-center justify-between gap-2">
            <h2 id="entries-title" className={h2}>
              Recent prayers
            </h2>
            <Link href="/faith/journal" className="inline-flex min-h-11 shrink-0 items-center gap-1 px-1 text-sm font-semibold text-gold-highlight hover:underline">
              All entries{journalCount ? ` (${journalCount})` : ""} <ChevronRight className="size-4" aria-hidden />
            </Link>
          </div>
          {/* Two on a phone (All entries has the rest), three across on wider screens. */}
          <ul className="grid gap-2 md:grid-cols-3 [&>li:nth-child(3)]:hidden md:[&>li:nth-child(3)]:block">
            {journal.map((j) => (
              <li key={j.id} className="min-w-0">
                <JournalEntryCard entry={j} sharingOn={journalSharingAllowed(profile)} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <Link href="/profile/notifications#faith" className={`${card} flex min-h-14 items-center gap-3 px-4 py-3 hover:border-gold-muted`}>
        <BellRing className="size-5 shrink-0 text-gold" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Faith reminders</span>
          <span className="block truncate text-sm text-muted-foreground">
            {remindersOn.length ? remindersOn.map((r) => `${FAITH_REMINDER_INFO[r.kind].label}: ${describeFaithReminder(r)}`).join(" · ") : "Off. Optional devotional, prayer and practice reminders."}
          </span>
        </span>
        <ChevronRight className="size-5 shrink-0 text-gold" aria-hidden />
      </Link>

      {/* More to read, folded so the daily things above stay on the first screens. Each opens with one tap. */}
      {show("themes") && (
        <details className={card} open={Boolean(theme)}>
          <summary className={summary} id="scripture-title">
            <span className="flex items-center gap-2">
              <BookOpen className="size-5 text-gold" aria-hidden /> Scripture by theme
            </span>
            <ChevronRight className="size-4 shrink-0 text-gold transition-transform [details[open]_&]:rotate-90" aria-hidden />
          </summary>
          <section className="px-4 pb-4" aria-labelledby="scripture-title">
            {/* Every theme is a visible button; the row wraps rather than scrolling sideways. */}
            <nav aria-label="Themes" className="mb-4 flex flex-wrap gap-2">
              <Link href="/faith#scripture-title" aria-current={!theme ? "page" : undefined} className={cn("inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold", !theme ? "border-gold bg-gold/10 text-gold-highlight" : "border-border text-muted-foreground")}>
                All
              </Link>
              {(Object.keys(THEME_LABELS) as (FaithTheme | "other")[])
                .filter((t) => t !== "other")
                .map((t) => (
                  <Link
                    key={t}
                    href={`/faith?theme=${t}#scripture-title`}
                    aria-current={theme === t ? "page" : undefined}
                    className={cn("inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold", theme === t ? "border-gold bg-gold/10 text-gold-highlight" : "border-border text-muted-foreground")}
                  >
                    {THEME_LABELS[t]}
                  </Link>
                ))}
            </nav>
            <ul className="grid gap-3 md:grid-cols-2">
              {scriptures.map((s) => (
                <li key={s.reference} className="rounded-xl border border-border bg-elevated/40 p-4">
                  <p className="text-sm italic">
                    &ldquo;
                    <ScriptureText parts={scriptureParts(s.reference, s.text)} />
                    &rdquo;
                  </p>
                  <p className="mt-2 text-xs font-semibold text-gold">{s.reference} ({TRANSLATION.code})</p>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {s.themes.map((t) => (
                      <Badge key={t} variant="secondary">
                        {THEME_LABELS[t]}
                      </Badge>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </details>
      )}

      {show("devotionals") && (
        <details className={card}>
          <summary className={summary} id="devotionals-title">
            <span className="flex items-center gap-2">
              <GraduationCap className="size-5 text-gold" aria-hidden /> Devotionals
            </span>
            <ChevronRight className="size-4 shrink-0 text-gold transition-transform [details[open]_&]:rotate-90" aria-hidden />
          </summary>
          <section className="px-4 pb-4" aria-labelledby="devotionals-title">
            {(devotionalsRes.data ?? []).length ? (
              <ul className="grid gap-3 md:grid-cols-3">
                {(devotionalsRes.data ?? []).map((d) => (
                  <li key={d.id as string} className="rounded-xl border border-border bg-elevated/40 p-4">
                    <p className="text-lg font-semibold">{d.title as string}</p>
                    {d.scripture_ref && <p className="text-xs text-gold">{d.scripture_ref as string}</p>}
                    <p className="mt-2 text-sm text-muted-foreground">{d.body as string}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title="No devotionals published yet" />
            )}
          </section>
        </details>
      )}

      <Link href="/profile/customize" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-gold-highlight hover:underline">
        <SlidersHorizontal className="size-4" aria-hidden /> Customize this screen
      </Link>
      <ScriptureNotice />
    </div>
  );
}
