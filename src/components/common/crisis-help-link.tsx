import Link from "next/link";
import { LifeBuoy } from "lucide-react";
import { cn } from "@/lib/utils";

/** The static page of emergency and crisis numbers (no AI, no sign-in needed). */
export const CRISIS_HELP_PATH = "/help/crisis";

/**
 * "Need help now?": a link to emergency and crisis numbers that is always on the assistant screens and in the shared
 * AI-unavailable state. It never depends on an assistant reading a message as a crisis, on the safety check answering,
 * or on the assistant being open at all.
 */
export function CrisisHelpLink({ className }: { className?: string }) {
  return (
    <Link
      href={CRISIS_HELP_PATH}
      data-testid="crisis-help-link"
      className={cn(
        "inline-flex min-h-11 w-fit items-center gap-1.5 rounded-full border border-border bg-card px-3 text-sm font-semibold text-gold-highlight underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-highlight focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        className,
      )}
    >
      <LifeBuoy className="size-4 shrink-0" aria-hidden />
      Need help now?{" "}
      <span className="sr-only">Emergency and crisis numbers</span>
    </Link>
  );
}
