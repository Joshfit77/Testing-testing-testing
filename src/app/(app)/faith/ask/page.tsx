import Link from "next/link";
import { redirect } from "next/navigation";
import { Info, MessageCircleQuestion } from "lucide-react";
import { PageHeader } from "@/components/common/page-header";
import { BackLink } from "@/components/platform/back-link";
import { AiUnavailable } from "@/components/common/ai-unavailable";
import { CrisisHelpLink } from "@/components/common/crisis-help-link";
import { BibleHelperHistory, type HistoryThread } from "@/components/faith/bible-helper-history";
import { Button } from "@/components/ui/button";
import { formatReference, parseReference } from "@/lib/bible/reference";
import { askHref } from "@/lib/biblical-ai/links";
import { getServerSupabase } from "@/lib/supabase/server";
import { requireOnboardedUser } from "@/server/auth";
import { passageText } from "@/server/bible/text";
import { biblicalAiPagesOpen } from "@/server/biblical-ai-access";
import { HELPER_HISTORY_LIMIT, loadBibleHelperHistory } from "@/server/services/bible-helper-history";

export const metadata = { title: "Bible helper history" };

type Search = { q?: string | string[]; passage?: string | string[] };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * The older Bible study helper's address. The helper was retired (DECISIONS.md, E-13b): it answers nothing any more, and
 * every Bible question goes to Narrow Gate Biblical AI, which checks every quotation against the BSB and applies the
 * crisis protections, consent, live-AI rule and spending limits to each one. What stays here is the member's own
 * history with the helper, read-only (no question box; nothing is sent to any AI).
 *
 * - A question or passage in the link (`?q=`, `?passage=`), or no history to show: straight on to Biblical AI with the
 *   same question or passage, while its pages are open to this member.
 * - Otherwise this page: the history, and a way on to Biblical AI (or, while it is closed, the shared unavailable state).
 */
export default async function AskPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const { user, profile } = await requireOnboardedUser();
  const supabase = await getServerSupabase();
  const [history, open] = await Promise.all([loadBibleHelperHistory(supabase, user.id), biblicalAiPagesOpen(user.id)]);

  const q = one(sp.q)?.trim().slice(0, 600) || undefined;
  const passageRef = parseReference(one(sp.passage) ?? "");
  const passage = passageRef && passageText(passageRef) ? formatReference(passageRef) : undefined;
  const ask = askHref({ q, passage });
  if (open && (q || passage || history.threads.length === 0)) redirect(ask);

  const dateLabel = (iso: string) => new Date(iso).toLocaleDateString("en-US", { dateStyle: "medium", timeZone: profile.timezone || "UTC" });
  const threads: HistoryThread[] = history.threads.map((t) => ({ id: t.id, label: dateLabel(t.startedAt), messages: t.messages.map(({ role, content, citations }) => ({ role, content, citations })) }));

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <BackLink href="/faith">Faith</BackLink>
      <PageHeader title="Bible helper history" description="Your conversations with the older Bible study helper, kept so you can read them. It no longer answers questions." className="mb-2" />
      {/* Always shown, whatever else this page can do: it never depends on a message being read as a crisis. */}
      <CrisisHelpLink />
      {open ? (
        <div className="space-y-3 rounded-xl border border-gold-muted bg-card p-4 text-sm" data-testid="bible-helper-moved">
          <p>Bible questions are now answered by Narrow Gate Biblical AI, which checks every quotation against the Berean Standard Bible.</p>
          <Button asChild>
            <Link href={ask}>
              <MessageCircleQuestion aria-hidden /> Ask Biblical AI
            </Link>
          </Button>
        </div>
      ) : (
        <div className="space-y-3" data-testid="bible-helper-unavailable">
          <AiUnavailable assistant="biblical" className="rounded-xl p-4" helpLink={false} />
          <Button asChild variant="secondary">
            <Link href="/faith/bible">Read the Bible (free)</Link>
          </Button>
        </div>
      )}
      {threads.length > 0 ? (
        <>
          <p className="flex items-start gap-2 rounded-xl border border-border bg-elevated/50 p-3 text-sm text-muted-foreground">
            <Info className="mt-0.5 size-4 shrink-0 text-gold" aria-hidden />
            <span>
              These answers were written by an AI, not a pastor, and could be wrong: read the passages for yourself.{" "}
              {history.truncated ? `Only your latest ${HELPER_HISTORY_LIMIT} messages are shown here; ` : ""}
              {history.truncated ? "all" : "All"} of them are included when you download your data in{" "}
              <Link href="/profile#privacy" className="text-gold-highlight underline-offset-4 hover:underline">
                Profile &amp; Settings → Privacy &amp; data
              </Link>
              .
            </span>
          </p>
          <BibleHelperHistory threads={threads} />
        </>
      ) : (
        <p className="text-sm text-muted-foreground" data-testid="bible-helper-empty">
          You have no earlier Bible helper conversations.
        </p>
      )}
    </div>
  );
}
