import { GitCommitHorizontal } from "lucide-react";
import { formatBuiltAt, previewBuildInfo, type PreviewBuildInfo } from "@/lib/demo/build-info";
import { cn } from "@/lib/utils";

/**
 * Which build of the preview is running: development phase, Git branch, exact commit, and when it was built.
 *
 * Preview only. Every place that renders this is inside an `isDemoMode()` check, and the values exist only in a demo
 * build (next.config.ts), so a production build has neither the check passing nor anything to show. They come from
 * the build itself, so this is the running build, not the newest commit on GitHub.
 *
 * `compact` is a small chip that opens the four lines (the demo bar); otherwise the four lines are shown as they are.
 */
export function PreviewVersion({ compact = false, className, info = previewBuildInfo() }: { compact?: boolean; className?: string; info?: PreviewBuildInfo | null }) {
  if (!info) return null;
  const lines = (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-left text-xs" data-testid="preview-version-details">
      <dt className="text-muted-foreground">Phase</dt>
      <dd className="text-foreground" data-testid="preview-version-phase">
        {info.phase}
      </dd>
      <dt className="text-muted-foreground">Branch</dt>
      <dd className="break-all text-foreground" data-testid="preview-version-branch">
        {info.branch}
      </dd>
      <dt className="text-muted-foreground">Commit</dt>
      <dd className="break-all font-mono text-[0.7rem] text-foreground" data-testid="preview-version-commit">
        {info.commit}
        {info.modified ? <span className="font-sans text-muted-foreground"> (with changes made in this copy)</span> : null}
      </dd>
      <dt className="text-muted-foreground">Built</dt>
      <dd className="text-foreground" data-testid="preview-version-built">
        <time dateTime={info.builtAt}>{formatBuiltAt(info.builtAt)}</time>
      </dd>
    </dl>
  );
  if (!compact) {
    return (
      <section aria-label="Preview version" data-testid="preview-version" data-commit={info.commit} className={cn("rounded-xl border border-gold-muted/40 bg-card px-4 py-3", className)}>
        <p className="mb-2 flex items-center gap-1.5 t-eyebrow text-gold">
          <GitCommitHorizontal className="size-3.5" aria-hidden /> This preview build
        </p>
        {lines}
      </section>
    );
  }
  return (
    <details data-testid="preview-version" data-commit={info.commit} className={cn("text-xs", className)}>
      {/* The spoken name is the visible text with two words in front of it, so what is said contains what is shown. */}
      <summary className="inline-flex min-h-8 cursor-pointer list-none items-center gap-1.5 rounded-full border border-gold-muted/60 px-2.5 text-muted-foreground hover:border-gold [&::-webkit-details-marker]:hidden">
        <GitCommitHorizontal className="size-3.5 shrink-0 text-gold" aria-hidden />
        <span>
          <span className="sr-only">Preview version: </span>
          Phase {info.phase.match(/^Phase (\d+)/)?.[1]} · <span className="font-mono text-[0.7rem] text-foreground">{info.shortCommit}</span>
        </span>
      </summary>
      <div className="mt-2 rounded-xl border border-gold-muted/40 bg-background px-3 py-2.5">{lines}</div>
    </details>
  );
}
