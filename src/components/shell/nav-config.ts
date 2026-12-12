import { BicepsFlexed, Bot, Footprints, House, LineChart, Shield, UserRound, Utensils, type LucideIcon } from "lucide-react";
import { LatinCross } from "@/components/icons/latin-cross";

/** A section's colour identity (src/app/globals.css "Section tones"). Black and gold remain the brand. */
export type SectionTone = "faith" | "premium" | "nutrition" | "progress" | "train" | "hydration" | "sleep" | "energy" | "streak";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Extra path prefixes that belong to this tab (e.g. Run lives under Train, My Progress under You). */
  alsoMatches?: string[];
  requiresAdmin?: boolean;
  /** The tab's colour when it is selected (none: gold). */
  tone?: SectionTone;
  /** Shown only while the AI Coach is released to this member (AiRelease.coach, src/lib/domain/membership.ts). */
  requiresAiCoach?: boolean;
}

/**
 * The five main tabs, in this exact order, on every screen size: Home, Train, Nutrition, Faith, You.
 * Running and walking belong to Train (they are training); My Progress, the AI Coach's screen, Friends and settings belong
 * to You. The calendar and the plan screen belong to Home (they are about the member's week). Search belongs to no
 * tab: it is opened from every header, so lighting up Home there was wrong.
 */
export const MAIN_TABS: NavItem[] = [
  { href: "/home", label: "Home", icon: House, alsoMatches: ["/calendar", "/plan"] },
  { href: "/train", label: "Train", icon: BicepsFlexed, alsoMatches: ["/run"], tone: "train" },
  { href: "/nutrition", label: "Nutrition", icon: Utensils, tone: "nutrition" },
  { href: "/faith", label: "Faith", icon: LatinCross, tone: "faith" },
  { href: "/profile", label: "You", icon: UserRound, alsoMatches: ["/progress", "/coach", "/friends"] },
];

/** Secondary destinations shown only in the desktop sidebar (phones reach them from the tabs and headers). */
export const SECONDARY_LINKS: NavItem[] = [
  { href: "/coach", label: "AI Coach", icon: Bot, requiresAiCoach: true },
  { href: "/run", label: "Run", icon: Footprints, tone: "train" },
  { href: "/progress", label: "My Progress", icon: LineChart, tone: "progress" },
  { href: "/admin", label: "Admin", icon: Shield, requiresAdmin: true },
];

/**
 * The secondary links this member sees. `aiCoach` is whether the AI Coach is released to them (the server decides,
 * from the same switches every AI request checks); until a caller says so, the AI Coach link is not shown, so the
 * navigation never offers a feature that is switched off.
 */
export function visibleSecondary(opts: { isAdmin: boolean; aiCoach?: boolean }): NavItem[] {
  return SECONDARY_LINKS.filter((i) => (!i.requiresAdmin || opts.isAdmin) && (!i.requiresAiCoach || opts.aiCoach === true));
}

function matches(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** True when the main tab owns the current path. Every path maps to at most one tab. */
export function isTabActive(pathname: string, tab: Pick<NavItem, "href" | "alsoMatches">): boolean {
  return matches(pathname, tab.href) || (tab.alsoMatches ?? []).some((p) => matches(pathname, p));
}

/** Sidebar secondary links light up only on an exact section match. */
export function isActive(pathname: string, href: string): boolean {
  return matches(pathname, href);
}

/**
 * The desktop sidebar shows the five tabs and, under them, direct links to AI Coach, Run and My Progress. A path lights
 * exactly one item there: its own direct link when it has one, otherwise the tab that owns it. (Run is part of Train,
 * and My Progress and the AI Coach part of You, so both items used to light up at once.)
 */
export function isSidebarTabActive(pathname: string, tab: Pick<NavItem, "href" | "alsoMatches">, secondary: readonly Pick<NavItem, "href">[]): boolean {
  return isTabActive(pathname, tab) && !secondary.some((s) => isActive(pathname, s.href));
}

/** The main tab that owns a path, or null (Admin belongs to no tab). */
export function activeTab(pathname: string): NavItem | null {
  return MAIN_TABS.find((t) => isTabActive(pathname, t)) ?? null;
}

/**
 * The colour identity of the screen at `pathname`, most specific first: sleep and recovery purple, membership premium
 * gold, accountability amber, training and GPS steel blue, nutrition forest green, progress and badges emerald, Faith
 * champagne gold. Home, the calendar, the plan, friends and settings keep the black-and-gold brand (no tone).
 */
const TONE_ROUTES: [string, SectionTone][] = [
  ["/progress/sleep", "sleep"],
  ["/train/recovery", "sleep"],
  ["/profile/billing", "premium"],
  ["/profile/accountability", "streak"],
  ["/train/habits", "nutrition"],
  ["/train", "train"],
  ["/run", "train"],
  ["/activity", "train"],
  ["/plan", "train"],
  ["/calendar", "train"],
  ["/nutrition", "nutrition"],
  ["/progress", "progress"],
  ["/faith", "faith"],
];

export function sectionTone(pathname: string): SectionTone | undefined {
  return TONE_ROUTES.find(([p]) => matches(pathname, p))?.[1];
}
