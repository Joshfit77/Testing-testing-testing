import Link from "next/link";
import { notFound } from "next/navigation";
import { PreviewVersion } from "@/components/demo/preview-version";
import { GUIDE, GUIDE_SEPARATE_FLOWS, GUIDE_TAGS, type GuideTag } from "@/lib/demo/guide";
import { demoAdminAccount, isDemoMode } from "@/server/demo";

export const metadata = { title: "Test guide" };

const TAG_STYLE: Record<GuideTag, string> = {
  updated: "border-gold bg-gold text-black",
  simulated: "border-gold-muted text-gold-highlight",
  iphone: "border-border text-foreground",
  pro: "border-gold bg-gold/10 text-gold-highlight",
  unreleased: "border-border text-muted-foreground",
};

/** Demo servers only: every area of the app with a link to each screen, and what is simulated or needs the iPhone app. */
export default function PreviewGuidePage() {
  if (!isDemoMode()) notFound();
  return (
    <div className="space-y-6" data-testid="preview-guide">
      <header className="space-y-2">
        <h1 className="font-display text-3xl font-bold uppercase">Test guide</h1>
        <p className="text-sm text-muted-foreground">
          Every area of the app, with a link to each screen. Everything you log is saved to this preview&apos;s own test database. Use{" "}
          <span className="font-semibold text-foreground">Free / Pro</span> in the demo bar to switch membership, and{" "}
          <span className="font-semibold text-foreground">Reset demo</span> to put the sample member back. The small chip in the bar (phase and commit)
          says which build is running; the details are at the foot of this page.
        </p>
        <ul className="flex flex-wrap gap-2 text-xs" aria-label="What the labels mean">
          {(Object.keys(GUIDE_TAGS) as GuideTag[]).map((t) => (
            <li key={t} className={`rounded-full border px-2.5 py-1 font-semibold ${TAG_STYLE[t]}`}>
              {GUIDE_TAGS[t]}
            </li>
          ))}
        </ul>
      </header>
      {/* What changed most recently, gathered from the items marked as changed, so it is the first thing a tester sees. */}
      <section aria-labelledby="guide-updated" className="space-y-2 rounded-2xl border border-gold-muted bg-gold/5 p-4" data-testid="guide-updated">
        <h2 id="guide-updated" className="font-display text-lg font-bold uppercase text-gold">
          New in this update
        </h2>
        <ul className="divide-y divide-border/60">
          {GUIDE.flatMap((section) => section.items)
            .filter((item) => item.tags?.includes("updated"))
            .map((item) => (
              <li key={item.href} className="py-2.5">
                <Link href={item.href} className="inline-flex min-h-11 items-center font-semibold text-gold-highlight underline-offset-4 hover:underline">
                  {item.label}
                </Link>
                {item.note && <p className="text-sm text-muted-foreground">{item.note}</p>}
              </li>
            ))}
        </ul>
      </section>
      {GUIDE.map((section) => (
        <section key={section.title} aria-labelledby={`guide-${section.title}`} className="space-y-2 rounded-2xl border border-border bg-card p-4">
          <h2 id={`guide-${section.title}`} className="font-display text-lg font-bold uppercase text-gold">
            {section.title}
          </h2>
          {section.intro && <p className="text-sm text-muted-foreground">{section.intro}</p>}
          <ul className="divide-y divide-border/60">
            {section.items.map((item) => (
              <li key={item.href} className="py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={item.href} className="min-h-11 content-center font-semibold text-gold-highlight underline-offset-4 hover:underline" data-testid="guide-link">
                    {item.label}
                  </Link>
                  {(item.tags ?? []).map((t) => (
                    <span key={t} className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${TAG_STYLE[t]}`}>
                      {GUIDE_TAGS[t]}
                    </span>
                  ))}
                </div>
                {item.note && <p className="text-sm text-muted-foreground">{item.note}</p>}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {demoAdminAccount() && (
        <section aria-labelledby="guide-admin" className="space-y-2 rounded-2xl border border-border bg-card p-4" data-testid="guide-admin">
          <h2 id="guide-admin" className="font-display text-lg font-bold uppercase text-gold">
            Administrator (separate demo account)
          </h2>
          <p className="text-sm text-muted-foreground">
            Signs you out of the sample member and into a separate demo administrator. Admin tools first ask for a code from an
            authenticator app (Apple Passwords, Google Authenticator): the first time, scan the code shown there; after that,
            enter the 6-digit code each time. Opening the preview&apos;s address again returns to the sample member.
          </p>
          {/* A plain link (a full page load): the address signs in on the server and is never prefetched. */}
          <a href="/demo/enter-admin" className="inline-flex min-h-11 items-center font-semibold text-gold-highlight underline-offset-4 hover:underline" data-testid="guide-admin-link">
            Open the admin dashboards as the demo administrator
          </a>
        </section>
      )}
      <section aria-labelledby="guide-flows" className="space-y-2 rounded-2xl border border-border bg-card p-4">
        <h2 id="guide-flows" className="font-display text-lg font-bold uppercase text-gold">
          Onboarding and account creation
        </h2>
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
          {GUIDE_SEPARATE_FLOWS.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      </section>
      {/* The build that is answering (phase, branch, commit, build time), written into it when it was built. */}
      <PreviewVersion />
      {/* Set by the preview's start-up when it could not look for a newer version (scripts/preview/start.sh). */}
      {/could not check/.test(process.env.PREVIEW_VERSION ?? "") && (
        <p className="text-center text-xs text-muted-foreground" data-testid="preview-update-problem">
          This codespace could not check for a newer version when it started, so it may be behind the branch.
        </p>
      )}
    </div>
  );
}
