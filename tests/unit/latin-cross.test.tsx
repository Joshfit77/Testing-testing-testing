import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LatinCross } from "@/components/icons/latin-cross";
import { MAIN_TABS } from "@/components/shell/nav-config";

/**
 * The Faith icon is a traditional Latin cross (founder decision, Phase 2). The icon library's own "cross" has four
 * equal arms and read as a medical plus sign in the tab bar.
 */
describe("the Faith icon", () => {
  it("is what the Faith tab uses, on the phone tab bar and the desktop sidebar (both read MAIN_TABS)", () => {
    expect(MAIN_TABS.find((t) => t.href === "/faith")?.icon).toBe(LatinCross);
  });

  it("is a Latin cross: a crossbar above the middle and a stem that is longer below it than above", () => {
    const { container } = render(<LatinCross />);
    const svg = container.querySelector("svg")!;
    expect(svg.getAttribute("viewBox")).toBe("0 0 24 24");
    // Drawn like the other icons, so the tab's active and inactive colours and stroke weights apply to it.
    expect(svg.getAttribute("stroke")).toBe("currentColor");
    expect(svg.getAttribute("fill")).toBe("none");
    const d = container.querySelector("path")!.getAttribute("d")!;
    // Walk the outline (only M, h, v, H, V and z are used) and collect its corners.
    const points: [number, number][] = [];
    let x = 0;
    let y = 0;
    for (const [, cmd, num] of d.matchAll(/([MmHhVv])\s*(-?[\d.]+(?:\s+-?[\d.]+)?)/g)) {
      const n = num!.trim().split(/\s+/).map(Number);
      if (cmd === "M") [x, y] = [n[0]!, n[1]!];
      else if (cmd === "h") x += n[0]!;
      else if (cmd === "H") x = n[0]!;
      else if (cmd === "v") y += n[0]!;
      else if (cmd === "V") y = n[0]!;
      points.push([x, y]);
    }
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    const [top, bottom, left, right] = [Math.min(...ys), Math.max(...ys), Math.min(...xs), Math.max(...xs)];
    // The crossbar is the part that reaches the left and right edges.
    const barYs = points.filter((p) => p[0] === left || p[0] === right).map((p) => p[1]);
    const [barTop, barBottom] = [Math.min(...barYs), Math.max(...barYs)];
    const barMiddle = (barTop + barBottom) / 2;
    expect(barMiddle).toBeLessThan((top + bottom) / 2); // above the midpoint
    expect(bottom - barBottom).toBeGreaterThanOrEqual(2 * (barTop - top)); // an elongated stem below the crossbar
    expect(bottom - top).toBeGreaterThan(right - left); // taller than wide
    expect((left + right) / 2).toBe(12); // centred
  });

  it("has replaced the library's plus-shaped cross everywhere in the app", () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const file = path.join(dir, name);
        if (statSync(file).isDirectory()) walk(file);
        else if (/\.tsx?$/.test(name)) {
          const src = readFileSync(file, "utf8");
          for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*"lucide-react"/g)) {
            if (m[1]!.split(",").some((n) => /^(Cross|CrossIcon|LucideCross)(\s+as\s+\w+)?$/.test(n.trim()))) offenders.push(file);
          }
        }
      }
    };
    walk(path.resolve("src"));
    expect(offenders).toEqual([]);
  });
});
