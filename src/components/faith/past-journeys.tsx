import { formatLongDate } from "@/lib/faith/dates";
import type { PastJourney } from "@/server/services/journeys";

/** Finished and ended journeys, newest first (the journey page's last section). */
export function PastJourneys({ past }: { past: PastJourney[] }) {
  if (!past.length) return null;
  return (
    <section aria-labelledby="past-title">
      <h2 id="past-title" className="mb-2 font-semibold">
        Past journeys
      </h2>
      <ul className="space-y-2">
        {past.map((p) => (
          <li key={p.id} className="rounded-xl border border-border bg-card px-3 py-2.5 text-sm">
            <span className="font-semibold">{p.title}</span> · {p.durationDays} days · {p.status === "completed" ? "completed" : "ended"}
            {p.endedOn ? ` ${formatLongDate(p.endedOn)}` : ""}
            {p.attempts > 1 ? ` · ${p.attempts} attempts` : ""}
          </li>
        ))}
      </ul>
    </section>
  );
}
