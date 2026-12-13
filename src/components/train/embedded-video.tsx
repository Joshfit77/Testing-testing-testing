import { ExternalLink, Play } from "lucide-react";
import { videoWatchUrl } from "@/lib/media";

/**
 * A YouTube or Vimeo video on an exercise page. In a web browser the provider's player is drawn in a frame. In the
 * iPhone and Android apps it never is: a page from another site inside the app's web view could reach the app
 * shell's native features, so the apps show a link that opens the video in the phone's own browser instead (links
 * that leave the app's own site always open there). This is the only place the app draws a frame.
 */
export function EmbeddedVideo({ embedUrl, label, native }: { embedUrl: string; label: string; native: boolean }) {
  if (!native) {
    return (
      <iframe
        src={embedUrl}
        title={label}
        className="aspect-video w-full rounded-xl"
        loading="lazy"
        allow="encrypted-media; picture-in-picture; fullscreen"
        referrerPolicy="strict-origin-when-cross-origin"
        allowFullScreen
      />
    );
  }
  const watch = videoWatchUrl(embedUrl);
  const provider = watch?.startsWith("https://vimeo.com/") ? "Vimeo" : "YouTube";
  return (
    <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-xl border border-border bg-elevated p-4 text-center" data-testid="embedded-video-link">
      <Play className="size-8 text-tone-text" aria-hidden />
      {watch ? (
        <a href={watch} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-tone-text underline-offset-4 hover:underline">
          Watch on {provider}
          <span className="sr-only">: {label}</span>
          <ExternalLink className="size-3.5" aria-hidden />
        </a>
      ) : (
        <p className="text-sm text-muted-foreground">This video plays on the website.</p>
      )}
      {watch && <p className="text-xs text-muted-foreground">Opens in your phone&apos;s browser.</p>}
    </div>
  );
}
