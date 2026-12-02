"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useSafeTransition } from "@/lib/use-safe-transition";
import { cn } from "@/lib/utils";
import { setDemoPlanAction } from "@/server/actions/demo";

/**
 * The demo's Free / Pro switch. The server changes the plan, then this asks the screen to refresh (the app's usual
 * pattern for a one-tap change; IMPLEMENTATION_STATUS.md, limitation 2). The buttons are active once the page's
 * scripts have attached, so a tap in the first instant after the page arrives is not lost.
 */
export function DemoPlanSwitch({ plan }: { plan: "free" | "pro" | "plus" }) {
  const router = useRouter();
  const [pending, startTransition] = useSafeTransition();
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const choose = (p: "free" | "pro") =>
    startTransition(async () => {
      const data = new FormData();
      data.set("plan", p);
      await setDemoPlanAction(data);
      router.refresh();
    });
  return (
    <div role="group" aria-label="Demo membership" className="flex items-center gap-1" aria-busy={pending}>
      <span className="mr-1 hidden sm:inline">View as</span>
      {(["free", "pro"] as const).map((p) => (
        <button
          key={p}
          type="button"
          onClick={() => choose(p)}
          disabled={!ready || pending}
          aria-pressed={plan === p}
          data-testid={`demo-plan-${p}`}
          className={cn(
            "min-h-8 rounded-full border px-3 font-semibold transition-colors disabled:opacity-70",
            plan === p ? "border-gold bg-gold text-black" : "border-border text-foreground hover:border-gold-muted",
          )}
        >
          {p === "free" ? "Free" : "Pro"}
        </button>
      ))}
    </div>
  );
}
