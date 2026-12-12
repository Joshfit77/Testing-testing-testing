"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Bookmark, BookmarkCheck, Brain, Copy, Languages, Minus, NotebookPen, Plus, Settings2, Share2, Sparkles, Trash2, X } from "lucide-react";
import { PASSAGE_ACTIONS } from "@/lib/biblical-ai/config";
import { askHref } from "@/lib/biblical-ai/links";
import { bookById } from "@/lib/bible/books";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScriptureText } from "@/components/bible/scripture-text";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toaster";
import { selectionReference, shareableText, verseRange, verseRuns } from "@/lib/bible/format";
import type { RedLetterSpan } from "@/lib/bible/red-letter";
import { applyBibleDisplay, readingVars, type BiblePageTheme } from "@/lib/bible/reading-display";
import { updateUiPrefsAction } from "@/server/actions/ui-prefs";
import { cn } from "@/lib/utils";
import {
  addMemoryVerseAction,
  deleteBibleNoteAction,
  recordChapterViewAction,
  saveBibleNoteAction,
  setFontScaleAction,
  setHighlightAction,
  toggleBookmarkAction,
  type HighlightColor,
} from "@/server/actions/bible";
import { useSafeTransition } from "@/lib/use-safe-transition";
import { useDraft } from "@/lib/use-draft";
import { DraftRestoredNotice } from "@/components/drafts/draft-notice";

export interface ReaderNote {
  id: string;
  verseStart: number;
  verseEnd: number;
  body: string;
  updatedAt: string;
}

const COLORS: { id: HighlightColor; label: string; swatch: string; mark: string }[] = [
  { id: "gold", label: "Gold", swatch: "bg-gold", mark: "bg-gold/25" },
  { id: "sage", label: "Sage", swatch: "bg-[#7FA37A]", mark: "bg-[#7FA37A]/25" },
  { id: "sky", label: "Sky", swatch: "bg-[#6E9CC4]", mark: "bg-[#6E9CC4]/25" },
  { id: "rose", label: "Rose", swatch: "bg-[#C47A86]", mark: "bg-[#C47A86]/25" },
];
const MARK = Object.fromEntries(COLORS.map((c) => [c.id, c.mark])) as Record<HighlightColor, string>;

const FONT_STEPS = [0.85, 0.95, 1, 1.1, 1.2, 1.35, 1.5, 1.65, 1.8];
const FONT_KEY = "ngf.bible.fontScale";

/**
 * One chapter of the BSB, verse by verse. Tap verses to select them, then highlight, bookmark, add a note, copy,
 * share or save them to memory. Text is shown exactly as stored; nothing here changes a word. The words of Jesus are
 * shown in red, at the offsets the publisher's red-letter edition gives (see src/lib/bible/red-letter.ts).
 */
export function ChapterReader(props: {
  bookId: string;
  chapter: number;
  verses: [number, string][];
  /** The words of Jesus: verse number → [start, end) offsets into its text. */
  jesus?: Record<number, readonly RedLetterSpan[]>;
  /** The member's Red Letters setting (default on) and reading page. */
  redLetters?: boolean;
  pageTheme?: BiblePageTheme;
  withoutText: number[];
  highlights: Record<number, HighlightColor>;
  bookmarks: number[];
  chapterBookmarked: boolean;
  notes: ReaderNote[];
  fontScale: number;
  focusVerse: number | null;
  /** Opened from Biblical AI: not recorded as the reading position (the member returns to their study). */
  peek?: boolean;
  /** Biblical AI is on: the selection toolbar offers "Study" (passage actions and the original words). */
  studyActions?: boolean;
}) {
  const { bookId, chapter, verses } = props;
  const router = useRouter();
  const [selected, setSelected] = useState<number[]>([]);
  const [highlights, setHighlights] = useState(props.highlights);
  const [bookmarks, setBookmarks] = useState(() => new Set(props.bookmarks));
  const [chapterBookmarked, setChapterBookmarked] = useState(props.chapterBookmarked);
  const [scale, setScale] = useState(props.fontScale);
  const [noteOpen, setNoteOpen] = useState<{ id: string | null; start: number; end: number; body: string } | null>(null);
  const [viewNotes, setViewNotes] = useState<number | null>(null);
  const [pending, start] = useSafeTransition();
  const [redLetters, setRedLetters] = useState(props.redLetters ?? true);
  const [pageTheme, setPageTheme] = useState<BiblePageTheme>(props.pageTheme ?? "dark");
  const [displayOpen, setDisplayOpen] = useState(false);
  const fontTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const text = useMemo(() => new Map(verses), [verses]);
  const ref = selectionReference(bookId, chapter, selected);
  // Biblical AI studies one passage: for a selection with gaps ("John 3:16, 18") its first run ("John 3:16").
  const studyRef = ref.split(",")[0]!.trim();

  // Remember the chapter (Continue Reading + history) once it has been open a second, not on a rapid tap-through.
  // A peek from Biblical AI leaves the member's reading position where it was.
  const peek = Boolean(props.peek);
  useEffect(() => {
    if (peek) return;
    const t = setTimeout(() => void recordChapterViewAction(bookId, chapter, props.focusVerse), 1000);
    return () => clearTimeout(t);
  }, [bookId, chapter, props.focusVerse, peek]);
  const [studyOpen, setStudyOpen] = useState(false);

  // The member's text size on this device applies at once; the saved one follows them to other devices.
  useEffect(() => {
    try {
      const local = Number(localStorage.getItem(FONT_KEY));
      if (local >= 0.8 && local <= 1.8 && local !== props.fontScale) setScale(local);
    } catch {
      /* storage unavailable */
    }
  }, [props.fontScale]);

  useEffect(() => {
    if (!props.focusVerse) return;
    document.getElementById(`v${props.focusVerse}`)?.scrollIntoView({ block: "center" });
  }, [props.focusVerse]);

  useEffect(() => {
    if (!selected.length) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setSelected([]);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected.length]);

  function changeFont(dir: 1 | -1) {
    const i = FONT_STEPS.findIndex((s) => s >= scale - 0.001);
    const next = FONT_STEPS[Math.min(FONT_STEPS.length - 1, Math.max(0, (i < 0 ? 2 : i) + dir))]!;
    setScale(next);
    try {
      localStorage.setItem(FONT_KEY, String(next));
    } catch {
      /* storage unavailable */
    }
    if (fontTimer.current) clearTimeout(fontTimer.current);
    fontTimer.current = setTimeout(() => void setFontScaleAction(next, bookId, chapter), 800);
  }

  // Red Letters and the reading page: shown at once, saved to the account (and this device, for the offline reader).
  function saveDisplay(next: { redLetters?: boolean; biblePageTheme?: BiblePageTheme }) {
    const on = next.redLetters ?? redLetters;
    const theme = next.biblePageTheme ?? pageTheme;
    setRedLetters(on);
    setPageTheme(theme);
    applyBibleDisplay(on, theme);
    void updateUiPrefsAction(next).then((r) => {
      if (!r.ok) toast.error("Couldn't save that setting. Please try again.");
    });
  }

  const toggle = (v: number) => setSelected((s) => (s.includes(v) ? s.filter((x) => x !== v) : [...s, v].sort((a, b) => a - b)));

  function highlight(color: HighlightColor | null) {
    const vs = selected;
    const before = highlights;
    setHighlights((h) => {
      const next = { ...h };
      for (const v of vs) {
        if (color) next[v] = color;
        else delete next[v];
      }
      return next;
    });
    setSelected([]);
    start(async () => {
      const r = await setHighlightAction(bookId, chapter, vs, color);
      if (!r.ok) {
        setHighlights(before);
        toast.error(r.error);
      }
    });
  }

  function bookmark() {
    const v = selected.length ? selected[0]! : null;
    start(async () => {
      const r = await toggleBookmarkAction(bookId, chapter, v);
      if (!r.ok) return toast.error(r.error);
      if (v === null) setChapterBookmarked(Boolean(r.bookmarked));
      else
        setBookmarks((b) => {
          const n = new Set(b);
          if (r.bookmarked) n.add(v);
          else n.delete(v);
          return n;
        });
      toast.success(r.bookmarked ? `Bookmarked ${v === null ? selectionReference(bookId, chapter, []) : selectionReference(bookId, chapter, [v])}` : "Bookmark removed");
      setSelected([]);
    });
  }

  async function copy() {
    const t = shareableText(bookId, chapter, selected.map((v) => [v, text.get(v) ?? ""]));
    try {
      await navigator.clipboard.writeText(t);
      toast.success(`Copied ${ref}`);
      setSelected([]);
    } catch {
      toast.error("Couldn't copy on this device. Press and hold the verse text to copy it instead.");
    }
  }

  async function share() {
    const t = shareableText(bookId, chapter, selected.map((v) => [v, text.get(v) ?? ""]));
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ text: t });
        setSelected([]);
        return;
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
      }
    }
    await copy();
  }

  function memorize() {
    const runs = verseRuns(selected);
    if (runs.length !== 1) return toast.info("Choose verses next to each other to memorize them together.");
    const [a, b] = runs[0]!;
    if (b - a >= 30) return toast.info("Choose up to 30 verses to memorize at once.");
    start(async () => {
      const r = await addMemoryVerseAction(bookId, chapter, a, b);
      if (!r.ok) return toast.error(r.error);
      toast.success(`${ref} saved to Scripture memory`);
      setSelected([]);
    });
  }

  function openNote() {
    const runs = verseRuns(selected);
    const s = runs[0]?.[0] ?? 1;
    const e = runs.at(-1)?.[1] ?? s;
    setNoteOpen({ id: null, start: s, end: e, body: "" });
  }

  const notesByVerse = useMemo(() => {
    const m = new Map<number, ReaderNote[]>();
    for (const n of props.notes) {
      const list = m.get(n.verseEnd) ?? [];
      list.push(n);
      m.set(n.verseEnd, list);
    }
    return m;
  }, [props.notes]);

  // Verses the BSB keeps without text sit in their place, marked as such, so the numbering reads truthfully.
  const rows: ({ kind: "verse"; v: number; t: string } | { kind: "gap"; v: number })[] = [
    ...verses.map(([v, t]) => ({ kind: "verse" as const, v, t })),
    ...props.withoutText.map((v) => ({ kind: "gap" as const, v })),
  ].sort((a, b) => a.v - b.v);

  return (
    <div>
      <div className="mb-3 flex items-center justify-end gap-1">
        <div className="flex items-center gap-1" role="group" aria-label="Text size">
          <Button type="button" variant="ghost" size="icon" onClick={() => changeFont(-1)} disabled={scale <= FONT_STEPS[0]!} aria-label="Smaller text">
            <Minus aria-hidden />
          </Button>
          <span className="w-12 text-center text-sm tabular-nums text-muted-foreground" aria-live="polite">
            {Math.round(scale * 100)}%
          </span>
          <Button type="button" variant="ghost" size="icon" onClick={() => changeFont(1)} disabled={scale >= FONT_STEPS.at(-1)!} aria-label="Larger text">
            <Plus aria-hidden />
          </Button>
        </div>
        <Button type="button" variant="ghost" size="icon" aria-label="Reading display" aria-expanded={displayOpen} aria-controls="reading-display" onClick={() => setDisplayOpen((o) => !o)}>
          <Settings2 aria-hidden />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-pressed={chapterBookmarked}
          aria-label={chapterBookmarked ? "Remove chapter bookmark" : "Bookmark this chapter"}
          onClick={() => {
            setSelected([]);
            start(async () => {
              const r = await toggleBookmarkAction(bookId, chapter, null);
              if (!r.ok) return toast.error(r.error);
              setChapterBookmarked(Boolean(r.bookmarked));
              toast.success(r.bookmarked ? "Chapter bookmarked" : "Bookmark removed");
            });
          }}
        >
          {chapterBookmarked ? <BookmarkCheck className="text-gold" aria-hidden /> : <Bookmark aria-hidden />}
        </Button>
      </div>

      {displayOpen && (
        <section id="reading-display" aria-label="Reading display" className="mx-auto mb-4 max-w-[38rem] space-y-4 rounded-2xl border border-border bg-card p-4">
          <div className="flex items-center justify-between gap-4">
            <label htmlFor="red-letters" className="min-w-0">
              <span className="block font-semibold">Red letters</span>
              <span className="block text-sm text-muted-foreground">The words of Jesus in red. The text itself never changes.</span>
            </label>
            <Switch id="red-letters" checked={redLetters} onCheckedChange={(on) => saveDisplay({ redLetters: on })} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span id="reading-page-label" className="font-semibold">
              Page
            </span>
            <div role="group" aria-labelledby="reading-page-label" className="flex gap-1 rounded-full border border-border p-1">
              {(["dark", "light"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={pageTheme === t}
                  onClick={() => saveDisplay({ biblePageTheme: t })}
                  className={cn("min-h-10 rounded-full px-4 text-sm font-semibold", pageTheme === t ? "bg-gold/15 text-gold-highlight" : "text-muted-foreground")}
                >
                  {t === "dark" ? "Dark" : "Light"}
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {redLetters && props.jesus && Object.keys(props.jesus).length > 0 && (
        <p className="mx-auto mb-3 flex max-w-[38rem] items-center gap-2 text-xs text-muted-foreground" data-testid="red-letter-key">
          <span aria-hidden className="h-3.5 w-1 rounded-full bg-[var(--red-letter)]" />
          <span>
            <span className="font-semibold text-red-letter">Words of Jesus</span> are shown in red. Turn this off in Reading display.
          </span>
        </p>
      )}

      <div
        className={cn("mx-auto max-w-[38rem] space-y-1 font-serif leading-[1.8]", pageTheme === "light" && "rounded-2xl bg-[var(--reader-page)] px-4 py-3 text-[var(--reader-text)]")}
        style={{ fontSize: `calc(1.125rem * ${scale})`, ...readingVars(pageTheme, redLetters) }}
        data-testid="bible-text"
        data-page-theme={pageTheme}
        data-red-letters={redLetters ? "on" : "off"}
      >
        {rows.map((r) =>
          r.kind === "gap" ? (
            <p key={`g${r.v}`} id={`v${r.v}`} className="my-1 rounded-lg border border-dashed border-[var(--reader-border)] px-3 py-1.5 font-sans text-sm text-[var(--reader-muted)]">
              <sup className="mr-1 font-semibold text-[var(--reader-verse)]">{r.v}</sup>
              Verse {r.v} is not in the Berean Standard Bible&rsquo;s main text; the translation gives it in a footnote, which this app does not show.
            </p>
          ) : (
            <p key={r.v} id={`v${r.v}`} className="scroll-mt-24">
              <button
                type="button"
                onClick={() => toggle(r.v)}
                aria-pressed={selected.includes(r.v)}
                className={cn(
                  "-mx-1.5 w-[calc(100%+0.75rem)] rounded-md px-1.5 py-0.5 text-left transition-colors",
                  highlights[r.v] && MARK[highlights[r.v]!],
                  selected.includes(r.v) && "underline decoration-gold decoration-2 underline-offset-4 ring-1 ring-gold/60",
                  props.focusVerse === r.v && !selected.length && "animate-[verse-focus_2.4s_ease-out]",
                )}
              >
                <sup className="mr-1 select-none font-sans text-[0.7em] font-semibold text-[var(--reader-verse)]" aria-label={`Verse ${r.v}`}>
                  {r.v}
                </sup>
                <ScriptureText text={r.t} jesus={props.jesus?.[r.v]} />
                {bookmarks.has(r.v) && <Bookmark className="ml-1 inline size-[0.8em] fill-[var(--reader-verse)] text-[var(--reader-verse)]" aria-label="Bookmarked" />}
              </button>
              {notesByVerse.has(r.v) && (
                <button type="button" onClick={() => setViewNotes(r.v)} className={cn("ml-1 inline-flex min-h-8 items-center gap-1 rounded-full border px-2 align-middle font-sans text-xs font-semibold text-[var(--reader-accent)]", pageTheme === "light" ? "border-[var(--reader-accent)]" : "border-gold-muted")}>
                  <NotebookPen className="size-3.5" aria-hidden /> Note{notesByVerse.get(r.v)!.length > 1 ? `s (${notesByVerse.get(r.v)!.length})` : ""}
                </button>
              )}
            </p>
          ),
        )}
        {verses.length === 0 && <p className="text-[var(--reader-muted)]">This chapter could not be loaded.</p>}
      </div>

      {/* Rendered into <body>: page containers keep an entrance-animation transform, which would otherwise pin this
          "fixed" bar to the bottom of the chapter instead of the screen. */}
      {selected.length > 0 &&
        createPortal(
          <div
          role="toolbar"
          aria-label={`Actions for ${ref}`}
          className="fixed inset-x-2 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-40 mx-auto max-w-xl rounded-2xl border border-gold-muted bg-card p-3 shadow-[0_10px_40px_-10px_rgba(0,0,0,0.8)] md:bottom-6"
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="min-w-0 truncate text-sm font-semibold text-gold-highlight">{ref}</p>
            <Button type="button" variant="ghost" size="icon-sm" onClick={() => setSelected([])} aria-label="Clear selection">
              <X aria-hidden />
            </Button>
          </div>
          <div className="mb-2 flex items-center gap-2" role="group" aria-label="Highlight colour">
            {COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                disabled={pending}
                onClick={() => highlight(c.id)}
                aria-label={`Highlight ${c.label.toLowerCase()}`}
                className={cn("relative size-9 rounded-full border-2 border-transparent after:absolute after:-inset-1 after:content-[''] focus-visible:border-white", c.swatch, selected.every((v) => highlights[v] === c.id) && "border-white")}
              />
            ))}
            {selected.some((v) => highlights[v]) && (
              <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => highlight(null)}>
                <Trash2 aria-hidden /> Remove
              </Button>
            )}
          </div>
          <div className={cn("grid gap-1", props.studyActions ? "grid-cols-3 sm:grid-cols-6" : "grid-cols-5")}>
            {props.studyActions && <ToolButton onClick={() => setStudyOpen(true)} label="Study" icon={<Sparkles aria-hidden />} />}
            <ToolButton onClick={bookmark} disabled={pending} label={selected.length === 1 && bookmarks.has(selected[0]!) ? "Unmark" : "Bookmark"} icon={<Bookmark aria-hidden />} />
            <ToolButton onClick={openNote} disabled={pending} label="Note" icon={<NotebookPen aria-hidden />} />
            <ToolButton onClick={() => void copy()} label="Copy" icon={<Copy aria-hidden />} />
            <ToolButton onClick={() => void share()} label="Share" icon={<Share2 aria-hidden />} />
            <ToolButton onClick={memorize} disabled={pending} label="Memorize" icon={<Brain aria-hidden />} />
          </div>
          </div>,
          document.body,
        )}

      {props.studyActions && (
        <Dialog open={studyOpen} onOpenChange={setStudyOpen}>
          <DialogContent side="bottom">
            <DialogHeader>
              <DialogTitle>Study {studyRef} with Biblical AI</DialogTitle>
              <DialogDescription>Opens Biblical AI with your question ready; nothing is sent until you choose Ask.</DialogDescription>
            </DialogHeader>
            <ul className="mt-2 grid gap-1 sm:grid-cols-2" data-testid="study-actions">
              {PASSAGE_ACTIONS.map((a) => (
                <li key={a.id}>
                  <Link href={askHref({ passage: studyRef, depth: a.depth, action: a.id })} className="flex min-h-11 items-center rounded-lg border border-border px-3 text-sm hover:border-gold-muted" onClick={() => setStudyOpen(false)}>
                    {a.label}
                  </Link>
                </li>
              ))}
              {selected.length > 0 && bookById(bookId) && (
                <li>
                  <Link href={`/faith/bible/words/${bookById(bookId)!.slug}/${chapter}/${selected[0]}`} className="flex min-h-11 items-center gap-2 rounded-lg border border-gold-muted px-3 text-sm font-semibold text-gold-highlight" onClick={() => setStudyOpen(false)}>
                    <Languages className="size-4" aria-hidden /> Original words of verse {selected[0]}
                  </Link>
                </li>
              )}
            </ul>
          </DialogContent>
        </Dialog>
      )}

      <Dialog open={noteOpen !== null} onOpenChange={(o) => !o && setNoteOpen(null)}>
        <DialogContent side="bottom">
          {noteOpen && (
            <NoteForm
              key={`${noteOpen.id ?? "new"}:${noteOpen.start}-${noteOpen.end}`}
              note={noteOpen}
              reference={selectionReference(bookId, chapter, verseRange(noteOpen.start, noteOpen.end))}
              draftKey={`bible.note.${bookId}.${chapter}.${noteOpen.start}-${noteOpen.end}.${noteOpen.id ?? "new"}`}
              pending={pending}
              onCancel={() => setNoteOpen(null)}
              onSave={(body, done) =>
                start(async () => {
                  const r = await saveBibleNoteAction({ id: noteOpen.id, bookId, chapter, verseStart: noteOpen.start, verseEnd: noteOpen.end, body });
                  if (!r.ok) return toast.error(r.error);
                  done();
                  toast.success("Note saved. Only you can see it.");
                  setNoteOpen(null);
                  setSelected([]);
                  router.refresh();
                })
              }
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={viewNotes !== null} onOpenChange={(o) => !o && setViewNotes(null)}>
        <DialogContent side="bottom">
          <DialogHeader>
            <DialogTitle>Your notes</DialogTitle>
            <DialogDescription>Private to you.</DialogDescription>
          </DialogHeader>
          <ul className="space-y-3">
            {(viewNotes ? (notesByVerse.get(viewNotes) ?? []) : []).map((n) => (
              <li key={n.id} className="rounded-xl bg-elevated p-3">
                <p className="text-xs font-semibold text-gold">{selectionReference(bookId, chapter, verseRange(n.verseStart, n.verseEnd))}</p>
                <p className="mt-1 whitespace-pre-wrap text-body">{n.body}</p>
                <div className="mt-2 flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setViewNotes(null);
                      setNoteOpen({ id: n.id, start: n.verseStart, end: n.verseEnd, body: n.body });
                    }}
                  >
                    Edit
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={pending}
                    onClick={() =>
                      start(async () => {
                        const r = await deleteBibleNoteAction(n.id);
                        if (!r.ok) return toast.error(r.error);
                        toast.success("Note deleted");
                        setViewNotes(null);
                        router.refresh();
                      })
                    }
                  >
                    <Trash2 aria-hidden /> Delete
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ToolButton({ onClick, label, icon, disabled }: { onClick: () => void; label: string; icon: React.ReactNode; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl text-xs font-semibold text-foreground hover:bg-elevated disabled:opacity-50 [&_svg]:size-5 [&_svg]:text-gold">
      {icon}
      {label}
    </button>
  );
}

/**
 * The note editor. What is typed is kept on this device (per member) until it is saved, so a failed save, a lost
 * connection or an accidental swipe that closes the sheet never loses it: reopening the same verses brings it back.
 */
function NoteForm(props: {
  note: { id: string | null; body: string };
  reference: string;
  draftKey: string;
  pending: boolean;
  onCancel: () => void;
  onSave: (body: string, done: () => void) => void;
}) {
  const draft = useDraft(props.draftKey, props.note.body);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        props.onSave(draft.value, draft.clear);
      }}
    >
      <DialogHeader>
        <DialogTitle>Note on {props.reference}</DialogTitle>
        <DialogDescription>Private to you. Notes are never shared or given to the AI.</DialogDescription>
      </DialogHeader>
      {draft.restored && <DraftRestoredNotice label="Unsaved note restored" onDiscard={draft.clear} onDismiss={draft.dismissRestored} />}
      <label htmlFor="bible-note" className="sr-only">
        Note
      </label>
      <textarea
        id="bible-note"
        name="body"
        value={draft.value}
        onChange={(e) => draft.setValue(e.target.value)}
        required
        maxLength={10000}
        rows={6}
        autoFocus
        className="w-full rounded-xl border border-border bg-elevated p-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-highlight"
      />
      <div className="mt-3 flex justify-end gap-2">
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            draft.clear(); // Cancel is a deliberate discard; closing the sheet any other way keeps the draft
            props.onCancel();
          }}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={props.pending}>
          Save note
        </Button>
      </div>
    </form>
  );
}
