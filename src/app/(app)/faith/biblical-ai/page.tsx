import Link from "next/link";
import { notFound } from "next/navigation";
import { BookOpen, Info } from "lucide-react";
import { BackLink } from "@/components/platform/back-link";
import { AiUnavailable } from "@/components/common/ai-unavailable";
import { CrisisHelpLink } from "@/components/common/crisis-help-link";
import { AiConsentCard } from "@/components/coach/ai-consent-card";
import { BiblicalAiChat, type ChatMessage } from "@/components/biblical-ai/biblical-ai-chat";
import { ReadOnlyConversation } from "@/components/biblical-ai/read-only-conversation";
import type { CreatedStudy } from "@/components/biblical-ai/study-request-card";
import type { ValidatedAnswer } from "@/lib/biblical-ai/answer";
import type { DeferredStudy } from "@/lib/biblical-ai/study-request";
import { BIBLICAL_AI_DISCLAIMER, BIBLICAL_AI_NAME, BIBLICAL_AI_SUBTITLE, PASSAGE_ACTIONS, SUGGESTED_QUESTIONS, type Depth } from "@/lib/biblical-ai/config";
import { formatReference, parseReference } from "@/lib/bible/reference";
import { readerHref } from "@/lib/biblical-ai/links";
import { journalSharingAllowed } from "@/lib/domain/journal";
import { getServerSupabase } from "@/lib/supabase/server";
import { getProfile } from "@/server/auth";
import { passageText } from "@/server/bible/text";
import { loadBiblicalAiAccess } from "@/server/biblical-ai-access";
import { citedPassage } from "@/server/services/biblical-ai";

export const metadata = { title: "Narrow Gate Biblical AI" };
/** Personalized studies are created from this chat; the longest take up to two minutes. */
export const maxDuration = 180;

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Search = { c?: string; q?: string; passage?: string; depth?: string; action?: string; share?: string };

/**
 * Narrow Gate Biblical AI: one conversational assistant. There are no categories to choose: each question is routed
 * on the server to every knowledge area it touches (Scripture, doctrine, apologetics, Hebrew, Aramaic and Greek,
 * history and archaeology, personal study). The page opens a new conversation (optionally on a passage from the
 * reader, a starting question, or a journal entry the member chose to share) or an existing one (?c=…), which only
 * its owner can open. History, saved studies and personalized studies are reached from the chat itself.
 */
export default async function BiblicalAiPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const access = await loadBiblicalAiAccess();
  const supabase = await getServerSupabase();

  let conversation: { id: string; title: string; passage: string | null } | null = null;
  let messages: ChatMessage[] = [];
  if (sp.c) {
    if (!uuid.test(sp.c)) notFound();
    // RLS: only the member's own conversation is readable.
    const { data } = await supabase.from("biblical_ai_conversations").select("id, title, passage").eq("id", sp.c).maybeSingle();
    if (!data) notFound();
    conversation = { id: data.id as string, title: data.title as string, passage: (data.passage as string | null) ?? null };
    const { data: rows } = await supabase.from("biblical_ai_messages").select("id, role, content, answer").eq("conversation_id", sp.c).order("created_at", { ascending: false }).limit(60);
    const ids = (rows ?? []).filter((r) => r.role === "assistant").map((r) => r.id as string);
    const { data: savedRows } = ids.length ? await supabase.from("biblical_ai_saved_studies").select("message_id").in("message_id", ids) : { data: [] };
    const savedIds = new Set((savedRows ?? []).map((s) => s.message_id as string));
    // The newest 60, shown oldest first.
    messages = [...(rows ?? [])].reverse().map((r) => {
      // A personalized study created in this conversation is stored as { kind: "study", study }; a study request set
      // aside for crisis guidance as { kind: "study_deferred", deferred } (the guidance only).
      const stored = (r.answer as (ValidatedAnswer & { kind?: undefined }) | { kind: "study"; study: CreatedStudy } | { kind: "study_deferred"; deferred: DeferredStudy } | null) ?? null;
      if (stored?.kind === "study") return { id: r.id as string, role: "assistant" as const, content: r.content as string, study: stored.study };
      if (stored?.kind === "study_deferred") return { id: r.id as string, role: "assistant" as const, content: r.content as string, deferred: stored.deferred };
      const answer = stored as ValidatedAnswer | null;
      return {
        id: r.id as string,
        role: r.role as "user" | "assistant",
        content: r.content as string,
        answer,
        saved: savedIds.has(r.id as string),
        passages: answer ? answer.scripture.map((s) => citedPassage(s.reference)).filter((p): p is NonNullable<typeof p> => Boolean(p)) : [],
      };
    });
  }

  const passageRef = sp.passage ? parseReference(sp.passage) : null;
  const passage = conversation?.passage ?? (passageRef && passageText(passageRef) ? formatReference(passageRef) : null);
  const action = PASSAGE_ACTIONS.find((a) => a.id === sp.action);
  const initialQuestion = (action && passage ? action.prompt.replace("{ref}", passage) : sp.q)?.slice(0, 600);
  const depth = (action?.depth ?? (["quick", "standard", "deep"].includes(sp.depth ?? "") ? sp.depth : "standard")) as Depth;

  // A journal entry the member chose to share ("share=journal:<id>"): read through RLS, shown before anything is
  // sent, and only with the separate journal permission (the same one the AI Coach needs).
  let shared: { label: string; text: string } | null = null;
  let journalBlocked = false;
  const journalId = sp.share?.startsWith("journal:") ? sp.share.slice(8) : null;
  if (journalId && uuid.test(journalId)) {
    if (!journalSharingAllowed(await getProfile(access.user.id))) journalBlocked = true;
    else {
      const { data: entry } = await supabase.from("faith_journal_entries").select("title, body, entry_date").eq("id", journalId).maybeSingle();
      if (entry) shared = { label: (entry.title as string | null) || `Journal entry, ${entry.entry_date as string}`, text: String(entry.body).slice(0, 2000) };
    }
  }

  const passageHref = passageRef ? readerHref(passageRef, null) : null;

  return (
    <div className="mx-auto max-w-2xl space-y-3">
      <BackLink href="/faith">Faith</BackLink>
      <header data-testid="biblical-ai-header">
        <h1 className="font-display text-2xl font-bold leading-tight">{BIBLICAL_AI_NAME}</h1>
        <p className="font-serif text-base italic text-champagne">{BIBLICAL_AI_SUBTITLE}</p>
        {conversation && <p className="mt-1 truncate text-sm font-semibold text-gold-highlight" data-testid="biblical-ai-conversation-title">{conversation.title}</p>}
        {passage && (
          <p className="mt-1 text-sm text-muted-foreground">
            Studying{" "}
            {passageHref ? (
              <Link href={passageHref} className="inline-flex min-h-11 items-center gap-1 font-semibold text-gold-highlight hover:underline">
                <BookOpen className="size-3.5" aria-hidden /> {passage}
              </Link>
            ) : (
              passage
            )}
          </p>
        )}
      </header>
      {/* Always shown, whatever Biblical AI can do right now: it never depends on a message being read as a crisis. */}
      <CrisisHelpLink />

      {journalBlocked && (
        <p role="status" className="rounded-xl border border-border bg-card p-4 text-sm" data-testid="biblical-ai-journal-consent">
          Your journal entry wasn&apos;t attached. Sharing journal entries with AI is off; turn on &ldquo;Share prayer journal entries with the AI Coach&rdquo; in{" "}
          <Link href="/profile" className="font-semibold text-gold-highlight underline">
            Profile
          </Link>{" "}
          first. You can still ask without it.
        </p>
      )}

      {!access.canAsk ? (
        <div className="space-y-4">
          <AiUnavailable assistant="biblical" testId="biblical-ai-unavailable" className="rounded-xl p-4" helpLink={false}>
            The Bible, word studies, your past conversations and your{" "}
            <Link href="/faith/biblical-ai/saved" className="font-semibold text-gold-highlight underline">
              saved studies
            </Link>{" "}
            are still here.
          </AiUnavailable>
          <ReadOnlyConversation conversationId={conversation?.id ?? null} messages={messages} />
        </div>
      ) : !access.consented ? (
        <div className="space-y-3" data-testid="biblical-ai-consent">
          <p className="rounded-xl border border-border bg-card p-4 text-sm">
            <span className="font-semibold">Allow AI data sharing to ask a question.</span> Biblical AI sends your question and the Bible passages it looks up to our AI provider, so it waits for your permission. It is the same setting the AI Coach uses; you can turn it off any time in Profile &amp; Settings → Privacy &amp; data.
          </p>
          <AiConsentCard />
          {/* Past conversations stay readable (and deletable from History) without the permission: nothing is sent. */}
          <ReadOnlyConversation conversationId={conversation?.id ?? null} messages={messages} />
        </div>
      ) : (
        <BiblicalAiChat
          conversationId={conversation?.id ?? null}
          initialMessages={messages}
          depth={depth}
          allowedDepths={access.limits.depths}
          initialQuestion={initialQuestion}
          passage={passage}
          shared={shared}
          remainingToday={access.remainingToday}
          monthUsedUp={access.monthUsedUp}
          renewsOn={access.renewsOn}
          canPlan={access.limits.studyPlans}
          suggestions={SUGGESTED_QUESTIONS}
          freePlan={access.limits.tier === "free"}
        />
      )}

      <p className="flex items-start gap-2 pt-1 text-xs text-muted-foreground">
        <Info className="mt-0.5 size-3.5 shrink-0 text-gold" aria-hidden />
        <span>
          {BIBLICAL_AI_DISCLAIMER} Your questions are sent to our AI provider to be answered; your prayer journal and notes are never sent unless you choose to share a specific entry.
        </span>
      </p>
    </div>
  );
}
