import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, ChevronRight, Route, Search } from "lucide-react";
import { BackLink } from "@/components/platform/back-link";
import { ChapterReader } from "@/components/bible/chapter-reader";
import { safeBack } from "@/lib/biblical-ai/links";
import { memberAiAvailability } from "@/server/ai-release";
import { JourneyCheckIn } from "@/components/faith/journey-checkin";
import { bookBySlug, chapterHref, chapterLabel, nextChapter, previousChapter } from "@/lib/bible/books";
import { refsIncludeChapter } from "@/lib/faith/today-reading";
import { getServerSupabase } from "@/lib/supabase/server";
import { requireOnboardedUser } from "@/server/auth";
import { bibleMeta, chapterWordsOfJesus, getChapter, lastVerse, versesWithoutText } from "@/server/bible/text";
import { loadChapterAnnotations, loadReadingState } from "@/server/services/bible";
import { loadActiveJourney } from "@/server/services/journeys";

export async function generateMetadata({ params }: { params: Promise<{ book: string; chapter: string }> }) {
  const { book: slug, chapter } = await params;
  const book = bookBySlug(slug);
  return { title: book ? `${chapterLabel(book, Number(chapter))} (BSB)` : "Bible" };
}

export default async function ChapterPage({ params, searchParams }: { params: Promise<{ book: string; chapter: string }>; searchParams: Promise<{ v?: string; from?: string; back?: string }> }) {
  const [{ book: slug, chapter: ch }, sp] = await Promise.all([params, searchParams]);
  const book = bookBySlug(slug);
  const chapter = /^\d{1,3}$/.test(ch) ? Number(ch) : NaN;
  const verses = book ? getChapter(book.id, chapter) : null;
  if (!book || !verses) notFound();
  const { user, profile } = await requireOnboardedUser();
  const supabase = await getServerSupabase();
  const [notes, state, journey, aiRelease] = await Promise.all([
    loadChapterAnnotations(supabase, user.id, book.id, chapter),
    loadReadingState(supabase, user.id),
    loadActiveJourney(supabase, user.id, profile.timezone ?? "UTC"),
    // The "Study … with Biblical AI" actions follow the full Biblical AI release (flag, kill switch and live-AI rule), not
    // the flag alone, so they never lead to a refusal (report 16, AIOFF-R2-6).
    memberAiAvailability(user.id),
  ]);
  // Opened from Biblical AI: a peek that doesn't move the reading position, with the way back to the study.
  const peek = aiRelease.biblical && sp.from === "ai";
  const back = peek ? safeBack(sp.back) : null;
  // This chapter is part of today's journey reading: offer the same check-in as the journey, at the end of the chapter.
  const today = journey?.day && journey.todayPlan && refsIncludeChapter(journey.todayPlan.refs, book.id, chapter) ? { journey, day: journey.day, plan: journey.todayPlan } : null;
  const v = Number(sp.v);
  const focusVerse = Number.isInteger(v) && v >= 1 && v <= lastVerse(book.id, chapter) ? v : null;
  const prev = previousChapter(book.id, chapter);
  const next = nextChapter(book.id, chapter);
  const label = chapterLabel(book, chapter);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        {peek ? <BackLink href={back ?? "/faith/biblical-ai"}>Back to your study</BackLink> : <BackLink href="/faith/bible">Bible</BackLink>}
        <Link href="/faith/bible/search" className="inline-flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground" aria-label="Search the Bible">
          <Search className="size-5" aria-hidden />
        </Link>
      </div>
      <header className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="t-eyebrow text-gold">Berean Standard Bible</p>
          <h1 className="font-display text-[1.75rem] font-bold leading-tight">{label}</h1>
        </div>
        <Link href={`/faith/bible/${book.slug}`} className="inline-flex min-h-11 shrink-0 items-center rounded-full border border-border px-4 text-sm font-semibold text-gold-highlight hover:border-gold-muted">
          Chapters
        </Link>
      </header>

      {/* Chapter turns at the top as well as the bottom: visible buttons, never a swipe. */}
      <nav aria-label="Chapter navigation" className="mx-auto flex max-w-[38rem] items-center justify-between gap-2 pb-1">
        {prev ? (
          <Link href={chapterHref(prev.book, prev.chapter)} aria-label={`Previous chapter, ${chapterLabel(prev.book, prev.chapter)}`} className="inline-flex min-h-11 items-center gap-1 rounded-full border border-border px-3 text-sm font-semibold text-foreground hover:border-gold-muted">
            <ChevronLeft className="size-4 text-gold" aria-hidden /> {chapterLabel(prev.book, prev.chapter)}
          </Link>
        ) : (
          <span />
        )}
        {next ? (
          <Link href={chapterHref(next.book, next.chapter)} aria-label={`Next chapter, ${chapterLabel(next.book, next.chapter)}`} className="inline-flex min-h-11 items-center gap-1 rounded-full border border-border px-3 text-sm font-semibold text-foreground hover:border-gold-muted">
            {chapterLabel(next.book, next.chapter)} <ChevronRight className="size-4 text-gold" aria-hidden />
          </Link>
        ) : (
          <span />
        )}
      </nav>

      <ChapterReader
        key={`${book.id}.${chapter}`}
        bookId={book.id}
        chapter={chapter}
        verses={verses}
        jesus={chapterWordsOfJesus(book.id, chapter)}
        redLetters={profile.bible_red_letters ?? true}
        pageTheme={profile.bible_page_theme ?? "dark"}
        withoutText={versesWithoutText(book.id, chapter)}
        highlights={notes.highlights}
        bookmarks={notes.bookmarks}
        chapterBookmarked={notes.chapterBookmarked}
        notes={notes.notes}
        fontScale={state?.fontScale ?? 1}
        focusVerse={focusVerse}
        peek={peek}
        studyActions={aiRelease.biblical}
      />

      {today && (
        <section className="mx-auto max-w-[38rem] space-y-3 rounded-2xl border border-gold-muted bg-card p-4" aria-labelledby="reader-today-title" data-testid="reader-today">
          <div>
            <h2 id="reader-today-title" className="font-semibold">
              Today &middot; Day {today.day} of {today.journey.durationDays}
            </h2>
            <p className="text-sm text-muted-foreground">Today&rsquo;s reading: {today.plan.label}</p>
          </div>
          <JourneyCheckIn
            userId={user.id}
            journeyId={today.journey.id}
            day={today.day}
            reading={today.journey.reading}
            prayer={today.journey.prayer}
            minutes={today.plan.minutes}
            readingHref={null}
            only="reading"
          />
          <Link href="/faith/journey" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-gold-highlight hover:underline">
            <Route className="size-4" aria-hidden /> Back to today
          </Link>
        </section>
      )}

      <nav aria-label="Chapters" className="mx-auto grid max-w-[38rem] grid-cols-2 gap-2 pt-6">
        {prev ? (
          <Link href={chapterHref(prev.book, prev.chapter)} className="flex min-h-14 items-center gap-2 rounded-2xl border border-border bg-card px-3 hover:border-gold-muted">
            <ChevronLeft className="size-5 shrink-0 text-gold" aria-hidden />
            <span className="min-w-0">
              <span className="block text-xs text-muted-foreground">Previous</span>
              <span className="block truncate font-semibold">{chapterLabel(prev.book, prev.chapter)}</span>
            </span>
          </Link>
        ) : (
          <span />
        )}
        {next ? (
          <Link href={chapterHref(next.book, next.chapter)} className="flex min-h-14 items-center justify-end gap-2 rounded-2xl border border-border bg-card px-3 text-right hover:border-gold-muted">
            <span className="min-w-0">
              <span className="block text-xs text-muted-foreground">Next</span>
              <span className="block truncate font-semibold">{chapterLabel(next.book, next.chapter)}</span>
            </span>
            <ChevronRight className="size-5 shrink-0 text-gold" aria-hidden />
          </Link>
        ) : (
          <span />
        )}
      </nav>
      <p className="mx-auto max-w-[38rem] pt-4 text-xs text-muted-foreground">{bibleMeta().attribution} Tap a verse to highlight, bookmark, add a note, copy or share it.</p>
    </div>
  );
}
