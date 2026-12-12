import Link from "next/link";
import { notFound } from "next/navigation";
import { Archive, Bot, CheckCircle2, Lock, Pencil, Trash2, Undo2 } from "lucide-react";
import { ActionButton } from "@/components/common/action-button";
import { PageHeader } from "@/components/common/page-header";
import { AnsweredForm, EditJournalEntry } from "@/components/faith/faith-forms";
import { formatJournalDate } from "@/components/faith/journal-entry-card";
import { BackLink } from "@/components/platform/back-link";
import { Button } from "@/components/ui/button";
import { THEME_LABELS, type FaithTheme } from "@/data/content";
import { isoDateInTz } from "@/lib/domain/dates";
import { isAnswerable, JOURNAL_KIND_LABELS, journalSharingAllowed } from "@/lib/domain/journal";
import { getServerSupabase } from "@/lib/supabase/server";
import { requireOnboardedUser } from "@/server/auth";
import { clearPrayerAnsweredAction, deleteJournalEntryAction, setJournalArchivedAction, setJournalShareAction } from "@/server/actions/faith";
import { JOURNAL_SELECT, type JournalRow } from "@/server/services/faith";
import { askHref } from "@/lib/biblical-ai/links";
import { memberAiAvailability } from "@/server/ai-release";

export const metadata = { title: "Journal entry" };

export default async function JournalEntryPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { user, profile } = await requireOnboardedUser();
  const supabase = await getServerSupabase();
  const { data } = await supabase.from("faith_journal_entries").select(JOURNAL_SELECT).eq("id", id).eq("user_id", user.id).maybeSingle();
  if (!data) notFound();
  const e = data as unknown as JournalRow;
  const today = isoDateInTz(new Date(), profile.timezone);
  const editing = sp.edit === "1";
  // "Share with AI Coach" is offered only while the coach is released to this member (hidden, not removed); an entry
  // already shared keeps "Stop sharing", so sharing can always be turned off. "Ask Biblical AI" follows the full Biblical
  // AI release (flag, kill switch and live-AI rule), not the flag alone, so it never leads to a refusal.
  const aiRelease = await memberAiAvailability(user.id);
  // The separate journal permission (migration 080): without it no entry reaches the AI Coach, whatever its mark says.
  const canShare = journalSharingAllowed(profile);
  const shared = canShare && e.share_with_coach;

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <BackLink href="/faith/journal">Prayer journal</BackLink>
      <PageHeader
        eyebrow={`${JOURNAL_KIND_LABELS[e.kind] ?? "Reflection"} · ${formatJournalDate(e.entry_date)}`}
        title={e.title || (JOURNAL_KIND_LABELS[e.kind] ?? "Reflection")}
        className="mb-2"
      />

      {editing ? (
        <section className="rounded-2xl border border-border bg-card p-4" aria-label="Edit entry">
          <EditJournalEntry
            canShare={canShare}
            aiCoach={aiRelease.coach}
            today={today}
            entry={{ id: e.id, entry_date: e.entry_date, kind: e.kind, theme: e.theme, scripture_ref: e.scripture_ref, title: e.title, body: e.body, share_with_coach: e.share_with_coach }}
          />
          <Link href={`/faith/journal/${e.id}`} className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-gold-highlight hover:underline">
            Cancel editing
          </Link>
        </section>
      ) : (
        <>
          <article className="rounded-2xl border border-border bg-card p-4">
            <p className="whitespace-pre-wrap text-body leading-relaxed">{e.body}</p>
            {(e.scripture_ref || e.theme) && (
              <p className="mt-3 text-sm text-muted-foreground">
                {[e.scripture_ref, e.theme ? THEME_LABELS[e.theme as FaithTheme] : null].filter(Boolean).join(" · ")}
              </p>
            )}
          </article>

          {isAnswerable(e.kind) &&
            (e.answered_on ? (
              <section className="rounded-2xl border border-success-foreground/40 bg-success-foreground/5 p-4" aria-labelledby="answered-title">
                <h2 id="answered-title" className="flex items-center gap-2 font-semibold text-success-foreground">
                  <CheckCircle2 className="size-5" aria-hidden /> Answered on {formatJournalDate(e.answered_on)}
                </h2>
                {e.answered_note && <p className="mt-2 whitespace-pre-wrap text-sm">{e.answered_note}</p>}
                <ActionButton action={clearPrayerAnsweredAction} fields={{ id: e.id }} variant="ghost" size="sm" className="mt-2" confirmMessage="Mark this prayer as not answered yet?" confirmDetail="The answered date and note will be removed.">
                  <Undo2 aria-hidden /> Not answered yet
                </ActionButton>
              </section>
            ) : (
              <section className="rounded-2xl border border-border bg-card p-4" aria-labelledby="answer-title">
                <h2 id="answer-title" className="mb-2 font-semibold">
                  Has God answered this prayer?
                </h2>
                <AnsweredForm id={e.id} today={today} />
              </section>
            ))}

          <section className="rounded-2xl border border-border bg-card p-4" aria-labelledby="share-title">
            <h2 id="share-title" className="flex items-center gap-2 font-semibold">
              {shared ? <Bot className="size-5 text-gold" aria-hidden /> : <Lock className="size-5 text-gold" aria-hidden />}
              {shared ? "Shared with AI Coach" : "Private"}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {shared
                ? "The AI coach can read a short excerpt of this entry. The app gives administrators no way to view it."
                : "This entry is private to your account. It isn't sent to the AI coach, and the app gives administrators no way to view it."}
            </p>
            {canShare && (aiRelease.coach || e.share_with_coach) ? (
              <ActionButton action={setJournalShareAction} fields={{ id: e.id, share: e.share_with_coach ? "false" : "true" }} variant="secondary" size="sm" className="mt-3">
                {e.share_with_coach ? "Stop sharing with AI Coach" : "Share with AI Coach"}
              </ActionButton>
            ) : !canShare ? (
              <p className="mt-2 text-xs text-muted-foreground" data-testid="journal-share-off">
                Sharing journal entries with the AI Coach is off.
                {aiRelease.coach && (
                  <>
                    {" "}
                    <Link href="/profile" className="text-gold-highlight underline-offset-4 hover:underline">
                      Change in Profile
                    </Link>
                  </>
                )}
              </p>
            ) : null}
          </section>

          {aiRelease.biblical && (
            <section className="rounded-2xl border border-gold-muted/60 bg-card p-4" aria-labelledby="biblical-ai-share-title">
              <h2 id="biblical-ai-share-title" className="font-semibold">Find Scripture for this entry</h2>
              <p className="mt-1 text-sm text-muted-foreground">Opens Biblical AI with this entry attached. You see it before anything is sent, can remove it, and nothing leaves the app until you choose Ask.</p>
              <Link href={askHref({ share: `journal:${e.id}`, q: e.kind !== "reflection" ? "Which passages of Scripture speak to this prayer, and how can I pray them?" : "What does Scripture say that can help me with what I wrote?" })} className="mt-3 inline-flex min-h-11 items-center rounded-full border border-gold-muted px-4 text-sm font-semibold text-gold-highlight hover:bg-gold/10" data-testid="journal-biblical-ai">
                Ask Biblical AI
              </Link>
            </section>
          )}

          {e.archived_at && <p className="rounded-xl border border-border bg-elevated/50 p-3 text-sm text-muted-foreground">Archived. It&rsquo;s hidden from your journal but kept; restore it any time.</p>}
          <div className="grid grid-cols-3 gap-2">
            <ActionButton action={setJournalArchivedAction} fields={{ id: e.id, archived: e.archived_at ? "false" : "true" }} variant="ghost">
              <Archive aria-hidden /> {e.archived_at ? "Restore" : "Archive"}
            </ActionButton>
            <Button asChild variant="secondary">
              <Link href={`/faith/journal/${e.id}?edit=1`}>
                <Pencil aria-hidden /> Edit
              </Link>
            </Button>
            <ActionButton
              action={deleteJournalEntryAction}
              fields={{ id: e.id }}
              variant="ghost"
              navigateTo="/faith/journal"
              confirmMessage="Delete this journal entry?"
              confirmDetail="It can't be recovered."
              confirmLabel="Delete"
            >
              <Trash2 aria-hidden /> Delete
            </ActionButton>
          </div>
        </>
      )}
    </div>
  );
}
