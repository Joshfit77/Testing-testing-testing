import { describe, expect, it } from "vitest";
import { MAIN_TABS, SECONDARY_LINKS, activeTab, isActive, isSidebarTabActive, isTabActive, visibleSecondary } from "@/components/shell/nav-config";

describe("bottom navigation", () => {
  it("has exactly five tabs in the specified order", () => {
    expect(MAIN_TABS.map((i) => i.label)).toEqual(["Home", "Train", "Nutrition", "Faith", "You"]);
    expect(MAIN_TABS.map((i) => i.href)).toEqual(["/home", "/train", "/nutrition", "/faith", "/profile"]);
  });
  it("lights up the owning tab for nested routes", () => {
    expect(activeTab("/train/exercises/back-squat")?.label).toBe("Train");
    expect(activeTab("/train/programs/foo")?.label).toBe("Train");
    expect(activeTab("/train/workout")?.label).toBe("Train");
    expect(activeTab("/nutrition/supplements")?.label).toBe("Nutrition");
    expect(activeTab("/faith")?.label).toBe("Faith");
  });
  it("keeps running under Train, and My Progress, the AI Coach and settings under You", () => {
    expect(activeTab("/run")?.label).toBe("Train");
    expect(activeTab("/run/record")?.label).toBe("Train");
    expect(activeTab("/progress")?.label).toBe("You");
    expect(activeTab("/progress/badges")?.label).toBe("You");
    expect(activeTab("/profile/billing")?.label).toBe("You");
    expect(activeTab("/coach")?.label).toBe("You");
  });
  it("keeps the calendar and the plan under Home, search under no tab, and avoids prefix collisions", () => {
    expect(activeTab("/calendar")?.label).toBe("Home");
    expect(activeTab("/plan")?.label).toBe("Home");
    expect(activeTab("/search")).toBeNull();
    expect(MAIN_TABS.some((t) => isTabActive("/search", t))).toBe(false);
    expect(activeTab("/admin")).toBeNull();
    expect(isTabActive("/training", MAIN_TABS[1]!)).toBe(false);
    expect(isTabActive("/home", MAIN_TABS[1]!)).toBe(false);
  });
});

describe("desktop sidebar: one highlighted item for every path", () => {
  // With the AI Coach released, so its direct link is in the sidebar (report 16, NEW-NAV: hidden while AI is off).
  const secondary = visibleSecondary({ isAdmin: false, aiCoach: true });
  const lit = (path: string) => [
    ...MAIN_TABS.filter((t) => isSidebarTabActive(path, t, secondary)).map((t) => t.label),
    ...secondary.filter((s) => isActive(path, s.href)).map((s) => s.label),
  ];

  it("lights the direct link, not also its parent tab, for Run, AI Coach and My Progress", () => {
    expect(lit("/run")).toEqual(["Run"]);
    expect(lit("/run/record")).toEqual(["Run"]);
    expect(lit("/coach")).toEqual(["AI Coach"]);
    expect(lit("/progress")).toEqual(["My Progress"]);
    expect(lit("/progress/badges")).toEqual(["My Progress"]);
  });

  it("still lights the tab for everything else it owns", () => {
    expect(lit("/train")).toEqual(["Train"]);
    expect(lit("/train/programs")).toEqual(["Train"]);
    expect(lit("/profile")).toEqual(["You"]);
    expect(lit("/friends")).toEqual(["You"]);
    expect(lit("/calendar")).toEqual(["Home"]);
    expect(lit("/faith/bible")).toEqual(["Faith"]);
    expect(lit("/nutrition")).toEqual(["Nutrition"]);
  });

  it("never lights two items, and the phone's bottom tabs are unchanged", () => {
    const paths = ["/home", "/train", "/train/history", "/run", "/run/123", "/nutrition/scanner", "/faith", "/profile/billing", "/progress/sleep", "/coach", "/friends", "/calendar", "/plan", "/search", "/admin"];
    for (const path of paths) expect(lit(path).length, path).toBeLessThanOrEqual(1);
    // On a phone there are only the five tabs, so Run still lights Train and My Progress lights You.
    expect(activeTab("/run")?.label).toBe("Train");
    expect(activeTab("/progress")?.label).toBe("You");
    expect(SECONDARY_LINKS.map((s) => s.href)).toEqual(expect.arrayContaining(["/coach", "/run", "/progress"]));
    expect(isTabActive("/run", MAIN_TABS[1]!)).toBe(true);
  });
});
