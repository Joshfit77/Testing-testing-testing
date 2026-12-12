import { cn } from "@/lib/utils";

interface ProgressRingProps {
  value: number; // 0–100
  size?: number;
  stroke?: number;
  label?: React.ReactNode;
  sublabel?: React.ReactNode;
  className?: string;
  ariaLabel: string;
  /** "section" (default): the colour of the section it sits in (gold where none is set). Or a fixed tone. */
  tone?: "section" | "gold" | "steel" | "forest";
}

const RING_STOPS = {
  section: ["var(--tone-hi)", "var(--tone-text)", "var(--tone-lo)"],
  gold: ["#F1DFA8", "#C9A45C", "#8C6A2F"],
  steel: ["#9DBBD8", "#7BA3C9", "#527FA8"],
  forest: ["#8FC4A6", "#6FAE8C", "#356B50"],
} as const;

/** Progress ring (SVG): a gold gradient, or a domain accent when `tone` is set. */
export function ProgressRing({ value, size = 112, stroke = 10, label, sublabel, className, ariaLabel, tone = "section" }: ProgressRingProps) {
  const clamped = Math.max(0, Math.min(100, value));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const offset = c - (clamped / 100) * c;
  const gradientId = `ring-${ariaLabel.replace(/\W+/g, "-").toLowerCase()}`;
  return (
    <div className={cn("relative inline-flex items-center justify-center", className)} style={{ width: size, height: size }}>
      <svg width={size} height={size} data-tone={tone} role="img" aria-label={`${ariaLabel}: ${Math.round(clamped)}%`} className="-rotate-90">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" style={{ stopColor: RING_STOPS[tone][0] }} />
            <stop offset="60%" style={{ stopColor: RING_STOPS[tone][1] }} />
            <stop offset="100%" style={{ stopColor: RING_STOPS[tone][2] }} />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} stroke="#262626" strokeWidth={stroke} fill="none" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={`url(#${gradientId})`}
          strokeWidth={stroke}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={c}
          strokeDashoffset={offset}
          style={{ transition: "stroke-dashoffset 0.8s ease" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        {label != null && <span className="font-display text-xl font-semibold leading-none">{label}</span>}
        {sublabel != null && <span className="mt-1 text-xs text-muted-foreground">{sublabel}</span>}
      </div>
    </div>
  );
}
