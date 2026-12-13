import Link from "next/link";
import { cookies } from "next/headers";
import { Lock, Plus, Search } from "lucide-react";
import { BackLink } from "@/components/platform/back-link";
import { PageHeader } from "@/components/common/page-header";
import { formatJournalDate, JournalEntryCard } from "@/components/faith/journal-entry-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ANSWERABLE_KINDS, JOURNAL_FILTER_LABELS, JOURNAL_FILTERS, JOURNAL_SEARCH_COOKIE, journalSearchPattern, journalSharingAllowed, parseJournalFilter, readJournalSearch } from "@/lib/domain/journal";
import { cn } from "@/lib/utils";
import { getServerSupabase } from "@/lib/supabase/server";
import { requireOnboardedUser } from "@/server/auth";
import { JOURNAL_SELECT, type JournalRow } from "@/server/services/faith";
import { memberAiAvailability } from "@/server/ai-release";
import { searchJournalAction } from "@/server/actions/faith";

export const metadata = { title: "Prayer journal" };

const PAGE = 50;

export default async function JournalPage({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  const sp = await searchParams;
  const { user, profile } = await requireOnboardedUser();
  const sharingOn = journalSharingAllowed(profile);
  // Sharing with the AI Coach is mentioned (header line, "Shared with coach" filter) only while the coach is released to
  // this member: hidden, not removed, so it comes back unchanged.
  const aiRelease = await memberAiAvailability(user.id);
  const supabase = await getServerSupabase();
  const filter = parseJournalFilter(sp.filter);
  // The search words come from searchJournalAction's cookie, never from the address (?q= is ignored): an address is kept
  // in browser history and in the host's request logs.
  const q = readJournalSearch((await cookies()).get(JOURNAL_SEARCH_COOKIE)?.value, user.id);
  const pattern = journalSearchPattern(q);

  let query = supabase.from("faith_journal_entries").select(JOURNAL_SELECT).eq("user_id", user.id);
  // Archived entries are kept but only shown under Archived.
  query = filter === "archived" ? query.not("archived_at", "is", null) : query.is("archived_at", null);
  if (filter === "daily" || filter === "request" || filter === "intercession" || filter === "praise" || filter === "confession" || filter === "reflection") query = query.eq("kind", filter);
  if (filter === "open") query = query.in("kind", [...ANSWERABLE_KINDS]).is("answered_on", null);
  if (filter === "answered") query = query.in("kind", [...ANSWERABLE_KINDS]).not("answered_on", "is", null);
  if (filter === "shared") query = query.eq("share_with_coach", true);
  if (pattern) query = query.or(`title.ilike.${pattern},body.ilike.${pattern},scripture_ref.ilike.${pattern},answered_note.ilike.${pattern}`);
  // Answered prayers read as a timeline, newest answer first.
  if (filter === "answered") query = query.order("answered_on", { ascending: false });
  const { data, error } = await query.order("entry_date", { ascending: false }).order("created_at", { ascending: false }).limit(PAGE + 1);
  const rows = (data ?? []) as unknown as JournalRow[];
  const entries = rows.slice(0, PAGE);
  // A journal with nothing in it at all (archived included) shows just the way to start, not search and filters.
  const unfiltered = filter === "all" && !q;
  const empty = !error && unfiltered && entries.length === 0 && ((await supabase.from("faith_journal_entries").select("id", { count: "exact", head: true }).eq("user_id", user.id)).count ?? 0) === 0;

  const href = (f: string) => {
    const p = new URLSearchParams();
    if (f !== "all") p.set("filter", f);
    const s = p.toString();
    return `/faith/journal${s ? `?${s}` : ""}`;
  };

  return (
    <div className="space-y-4">
      <BackLink href="/faith">Faith</BackLink>
      <PageHeader
        title="Prayer journal"
        description={
          <span className="flex items-center gap-1.5">
            <Lock className="size-4 shrink-0" aria-hidden /> {aiRelease.coach ? "Private to you. Shared with the AI coach only when you tick it on an entry." : "Private to you."}
          </span>
        }
        className="mb-2"
        actions={
          <Button asChild size="sm">
            <Link href="/faith/journal/new">
              <Plus aria-hidden /> New entry
            </Link>
          </Button>
        }
      />

      {!empty && (
        <>
          {/* Keyed by the search: the box is uncontrolled, and both forms send the member back to this page, which re-renders
              in place. A fresh box per search shows the words in use, so after Clear search it is empty again rather than
              keeping what was typed. */}
          <form key={q} role="search" action={searchJournalAction} className="flex gap-2">
            {filter !== "all" && <input type="hidden" name="filter" value={filter} />}
            <label htmlFor="journal-q" className="sr-only">
              Search your journal
            </label>
            <Input id="journal-q" name="q" type="search" defaultValue={q} placeholder="Search titles, prayers, Scripture" maxLength={80} className="flex-1" />
            <Button type="submit" variant="secondary" aria-label="Search">
              <Search aria-hidden />
            </Button>
          </form>
          {q && (
            <form action={searchJournalAction}>
              {filter !== "all" && <input type="hidden" name="filter" value={filter} />}
              <Button type="submit" variant="ghost" size="sm">
                Clear search
              </Button>
            </form>
          )}

          <nav aria-label="Filter entries" className="flex flex-wrap gap-2">
            {JOURNAL_FILTERS.filter((f) => f !== "shared" || aiRelease.coach || filter === "shared").map((f) => (
              <Link
                key={f}
                href={href(f)}
                aria-current={filter === f ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold",
                  filter === f ? "border-gold bg-gold/10 text-gold-highlight" : "border-border text-muted-foreground",
                )}
              >
                {JOURNAL_FILTER_LABELS[f]}
              </Link>
            ))}
          </nav>
        </>
      )}

      {error ? (
        <p role="alert" className="rounded-2xl border border-destructive/40 bg-destructive/5 p-4 text-sm">
          Couldn&apos;t load your journal. Please try again.
        </p>
      ) : entries.length ? (
        <>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {q ? `${entries.length}${rows.length > PAGE ? "+" : ""} matching “${q}”` : `${entries.length}${rows.length > PAGE ? "+" : ""} entr${entries.length === 1 ? "y" : "ies"}`}
          </p>
          {filter === "answered" ? (
            <ol className="relative space-y-3 border-l border-gold-muted pl-4" aria-label="Answered prayers, newest first">
              {entries.map((e) => (
                <li key={e.id} className="relative">
                  <span aria-hidden className="absolute -left-[1.4rem] top-5 size-3 rounded-full border-2 border-gold bg-background" />
                  <p className="mb-1 text-xs font-semibold text-gold">Answered {e.answered_on ? formatJournalDate(e.answered_on) : ""}</p>
                  <JournalEntryCard entry={e} sharingOn={sharingOn} />
                </li>
              ))}
            </ol>
          ) : (
            <ul className="grid gap-2 md:grid-cols-2">
              {entries.map((e) => (
                <li key={e.id} className="min-w-0">
                  <JournalEntryCard entry={e} sharingOn={sharingOn} />
                </li>
              ))}
            </ul>
          )}
          {rows.length > PAGE && <p className="text-sm text-muted-foreground">Showing the newest {PAGE}. Search to find older entries.</p>}
        </>
      ) : (
        <p className="rounded-2xl border border-border bg-card p-4 text-sm text-muted-foreground">
          {q || filter !== "all" ? "No entries match. Try another word or filter." : "Nothing here yet. Tap New entry to write your first prayer."}
        </p>
      )}
    </div>
  );
}
