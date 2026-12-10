import Link from "next/link";
import { FlaskConical } from "lucide-react";
import { resetDemoAction } from "@/server/actions/demo";
import { ActionButton } from "@/components/common/action-button";
import { DemoPlanSwitch } from "@/components/demo/demo-plan-switch";
import { PresenterPanel } from "@/components/demo/presenter-panel";
import { PreviewVersion } from "@/components/demo/preview-version";

/**
 * Shown on every screen of a demo deployment: what's sample data, the server-held Free/Pro switch, the presenter's
 * guided path (20 stops, skip and return), which build is running, and whether this account's AI replies are simulated
 * or live (live only for the founder's own account in the private preview, src/lib/demo/preview-live-ai.ts).
 */
export function DemoBar({ plan, canSwitch, canReset = false, aiSimulated, aiLive = false }: { plan: "free" | "pro" | "plus"; canSwitch: boolean; canReset?: boolean; aiSimulated: boolean; aiLive?: boolean }) {
  return (
    <div
      role="note"
      data-testid="demo-bar"
      className="mb-3 flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 rounded-xl border border-gold-muted/60 bg-gold/5 px-3 py-2 text-xs text-muted-foreground sm:mb-4"
    >
      <p className="flex items-center gap-1.5">
        <FlaskConical className="size-3.5 shrink-0 text-gold" aria-hidden />
        <span>
          {/* One line on a phone, so the preview's own bar leaves the screen to the app. */}
          <span className="font-semibold text-foreground">Demo</span> · sample data · <span className="sm:hidden">no charges</span>
          <span className="hidden sm:inline">purchases off, nothing is charged</span>
          {aiSimulated && (
            <>
              {" "}
              · <span className="sm:hidden">AI simulated</span>
              <span className="hidden sm:inline">AI replies simulated</span>
            </>
          )}
          {aiLive && (
            <>
              {" "}
              ·{" "}
              <span className="font-semibold text-emerald-400" data-testid="demo-ai-live">
                <span className="sm:hidden">AI live</span>
                <span className="hidden sm:inline">AI live for your account (real AI, paid)</span>
              </span>
            </>
          )}
        </span>
      </p>
      {canSwitch && <DemoPlanSwitch plan={plan} />}
      {canReset && (
        <ActionButton
          action={resetDemoAction}
          fields={{}}
          variant="ghost"
          size="sm"
          className="h-8 shrink-0 px-2 text-xs text-gold-highlight"
          data-testid="demo-reset"
          confirmMessage="Reset the demo? The sample account goes back to its starting state: anything logged in this session is removed and the sample history comes back. No other account is touched."
          confirmLabel="Reset demo"
        >
          Reset demo
        </ActionButton>
      )}
      <Link href="/preview-guide" className="inline-flex min-h-8 items-center rounded-full border border-gold-muted px-2.5 font-semibold text-gold-highlight hover:border-gold" data-testid="demo-guide-link">
        Test guide
      </Link>
      <PresenterPanel />
      {/* Which build is running. Last, so on a phone it sits on its own line under the bar's buttons. */}
      <PreviewVersion compact />
    </div>
  );
}
