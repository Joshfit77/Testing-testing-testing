import Link from "next/link";
import { ArrowLeft, Phone } from "lucide-react";
import { CRISIS_RESOURCES, HELPLINE_DIRECTORY, NOT_AN_EMERGENCY_SERVICE, telHref } from "@/lib/safety/crisis-resources";

export const metadata = { title: "Need help now?" };

const callLink =
  "inline-flex min-h-11 items-center gap-1.5 rounded-xl px-2 font-display text-lg font-bold text-gold-highlight underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-highlight focus-visible:ring-offset-2 focus-visible:ring-offset-background";

function Call({ number }: { number: string }) {
  return (
    <a href={telHref(number)} className={callLink}>
      {number}
    </a>
  );
}

/**
 * Emergency and crisis numbers, linked from every assistant screen ("Need help now?"). Static on purpose: no AI, no
 * database and no sign-in, so it still works while both assistants are off, during an outage, and for someone signed
 * out. It is outside the signed-in area (PROTECTED_PREFIXES in the middleware) and the opening never covers it.
 */
export default function CrisisHelpPage() {
  return (
    <main className="safe-top mx-auto w-full max-w-2xl px-4 pb-16 pt-4 md:px-8" aria-labelledby="crisis-help-title">
      <Link href="/home" className="-ml-1 inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Back to the app
      </Link>
      <h1 id="crisis-help-title" className="mt-2 font-display text-[1.75rem] font-bold leading-tight tracking-tight">
        Need help now?
      </h1>
      <p className="mt-2 text-body text-foreground/90">
        If you or someone else is in danger or hurt right now, call your emergency number. If you&apos;re thinking about suicide or harming yourself, or
        you&apos;re struggling to cope, a crisis line can talk with you. You don&apos;t have to go through this alone.
      </p>

      <section aria-labelledby="crisis-numbers-title" className="mt-6">
        <h2 id="crisis-numbers-title" className="text-lg font-semibold">
          Emergency and crisis numbers
        </h2>
        <ul className="mt-3 grid gap-3 sm:grid-cols-2">
          {CRISIS_RESOURCES.map((r) => (
            <li key={r.place} className="rounded-2xl border border-border bg-card p-4">
              <h3 className="font-semibold">{r.place}</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                <Phone className="mr-1 inline size-4 align-[-0.125em] text-gold" aria-hidden />
                Emergency:{" "}
                {r.emergency.map((n, i) => (
                  <span key={n}>
                    {i > 0 && " or "}
                    <Call number={n} />
                  </span>
                ))}
              </p>
              {r.crisis && (
                <p className="mt-1 text-sm text-muted-foreground">
                  {r.crisis.name}: {r.crisis.text ? "call or text" : "call"} <Call number={r.crisis.number} />
                </p>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="crisis-elsewhere-title" className="mt-6">
        <h2 id="crisis-elsewhere-title" className="text-lg font-semibold">
          Somewhere else
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Call your local emergency number. To find a crisis line in your country, visit {HELPLINE_DIRECTORY}.
        </p>
      </section>

      <p role="note" className="mt-6 rounded-2xl border border-gold/40 bg-gold/10 p-4 text-sm" data-testid="not-an-emergency-service">
        {NOT_AN_EMERGENCY_SERVICE} If you need help, please call one of the numbers above or reach out to someone you trust: a friend, a doctor, a
        counsellor or your pastor.
      </p>
    </main>
  );
}
