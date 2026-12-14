import { readFileSync } from "node:fs";
import {
  decideOpening,
  NATIVE_APP_UA_TOKEN,
  OPENING_ART_WAIT_MS,
  OPENING_AWAY_MS,
  OPENING_DOOR_MS,
  OPENING_ENTER_MS,
  OPENING_HOLD_MS,
  OPENING_IMAGES,
  OPENING_LAUNCH_COOKIE,
  OPENING_LEAVE_MS,
  OPENING_SCRIPT,
  OPENING_TEST_FLAG,
  type OpeningEnv,
} from "@/lib/opening";

type Listener = (e: { key?: string; animationName?: string; target?: unknown }) => void;

/** A fake element for the gate's door, light and haze: records what the script asks it to animate. */
function fakeEl(computed: Record<string, string>) {
  const animated: { keyframes: Record<string, unknown>[]; duration: number }[] = [];
  return {
    style: {} as Record<string, string>,
    computed,
    animated,
    animate: (keyframes: Record<string, unknown>[], opts: { duration: number }) => animated.push({ keyframes, duration: opts.duration }),
    querySelector: (_sel: string): unknown => null,
  };
}

/** Runs the real inline head script against a fake page and returns its state machine. */
function runScript(env: OpeningEnv, opts: { cookie?: string; door?: ReturnType<typeof fakeEl>; light?: ReturnType<typeof fakeEl>; motion?: string; prefersReduced?: boolean } = {}) {
  const keys = Object.keys(env.storage);
  const listeners: Record<string, Listener[]> = {};
  const timers: { fn: () => void; ms: number }[] = [];
  const documentElement = { dataset: (opts.motion ? { motion: opts.motion } : {}) as Record<string, string> };
  const images: { src: string; onload?: () => void; onerror?: () => void }[] = [];
  class FakeImage {
    src = "";
    onload?: () => void;
    onerror?: () => void;
    constructor() {
      images.push(this);
    }
  }
  const overlay = fakeEl({});
  overlay.querySelector = (sel: string) => (sel === ".ngs-door" ? opts.door : sel === ".ngs-light" ? opts.light : null) ?? null;
  let cookie = opts.cookie ?? "";
  const cookieWrites: string[] = [];
  const document = {
    documentElement,
    visibilityState: env.hidden ? "hidden" : "visible",
    addEventListener: (type: string, fn: Listener) => (listeners[type] ??= []).push(fn),
    querySelector: (sel: string) => (sel === ".ngo" && (opts.door || opts.light) ? overlay : null),
    get cookie() {
      return cookie;
    },
    set cookie(v: string) {
      cookieWrites.push(v);
      if (/Max-Age=0/.test(v)) cookie = cookie.replace(new RegExp(`(^|;\\s*)${v.split("=")[0]}=[^;]*`), "");
    },
  };
  const window = {
    localStorage: { length: keys.length, key: (i: number) => keys[i] ?? null, getItem: (k: string) => env.storage[k] ?? null },
    Image: FakeImage,
    matchMedia: (q: string) => ({ matches: q === "(prefers-reduced-motion: reduce)" && !!opts.prefersReduced }),
  };
  const getComputedStyle = (el: ReturnType<typeof fakeEl>) => el.computed;
  const realNow = Date.now;
  Date.now = () => env.now;
  try {
    const navigator = { userAgent: env.native ? `Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 ${NATIVE_APP_UA_TOKEN}` : "Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Safari/604.1" };
    new Function("location", "document", "window", "setTimeout", "navigator", "getComputedStyle", OPENING_SCRIPT)(
      { pathname: env.path },
      document,
      window,
      (fn: () => void, ms: number) => timers.push({ fn, ms }),
      navigator,
      getComputedStyle,
    );
  } finally {
    Date.now = realNow;
  }
  const fire = (type: string, e: Parameters<Listener>[0]) => listeners[type]?.forEach((fn) => fn(e));
  return {
    state: () => documentElement.dataset.intro,
    door: () => documentElement.dataset.introDoor,
    art: () => documentElement.dataset.introArt,
    fire,
    timers,
    listeners,
    images,
    cookieWrites,
    setVisibility: (v: "hidden" | "visible") => {
      document.visibilityState = v;
      fire("visibilitychange", {});
    },
    loadAll: () => images.forEach((im) => im.onload?.()),
  };
}

const NOW = Date.UTC(2026, 9, 24, 12);
const env = (path: string, storage: Record<string, string> = {}, hidden = false, native = false, launch = false): OpeningEnv => ({ path, storage, hidden, native, launch, now: NOW });
const LAUNCH = `${OPENING_LAUNCH_COOKIE}=1`;
const recording = (status: string, ageMs: number) => JSON.stringify({ track: { version: 2, status, startedAt: NOW - ageMs }, guidedDayId: null });

describe("opening: when it plays", () => {
  const cases: [string, OpeningEnv, "play" | "off"][] = [
    ["the welcome page", env("/"), "play"],
    ["Home", env("/home"), "play"],
    ["Home opened from the home-screen icon", env("/home"), "play"],
    ["a deep screen (exercise library)", env("/train/exercises"), "play"],
    ["Faith", env("/faith"), "play"],
    ["Profile and billing", env("/profile/billing"), "play"],
    ["sign-in", env("/login"), "off"],
    ["sign-up", env("/signup"), "off"],
    ["password reset", env("/reset-password"), "off"],
    ["the email link landing", env("/auth/confirm"), "off"],
    ["legal pages", env("/legal/privacy"), "off"],
    ["onboarding", env("/onboarding"), "off"],
    ["the workout logger", env("/train/workout"), "off"],
    ["the GPS recorder", env("/run/record"), "off"],
    ["the body-scan camera", env("/progress/body-scan/new"), "off"],
    ["the barcode scanner", env("/nutrition/scanner"), "off"],
    ["the smart alarm", env("/progress/sleep/alarm"), "off"],
    ["a background tab", env("/home", {}, true), "off"],
    ["the iPhone app starting up (the web view still reports hidden)", env("/", {}, true, true), "play"],
    ["the iPhone app, in front", env("/home", {}, false, true), "play"],
    ["the iPhone app on the sign-in page", env("/login", {}, true, true), "off"],
    ["the iPhone app with a workout in progress", env("/home", { "ngf.workout.draft.user-1": "{\"name\":\"Day A\"}" }, true, true), "off"],
    ["the browser-test flag", env("/home", { [OPENING_TEST_FLAG]: "1" }), "off"],
    ["a workout in progress (any page)", env("/home", { "ngf.workout.draft.user-1": "{\"name\":\"Day A\"}" }), "off"],
    ["a GPS recording in progress", env("/faith", { "run.recording.user-1": recording("recording", 20 * 60_000) }), "off"],
    ["a paused GPS recording", env("/home", { "run.recording.user-1": recording("paused", 60 * 60_000) }), "off"],
    ["a finished GPS recording left behind", env("/home", { "run.recording.user-1": recording("finished", 60_000) }), "play"],
    ["a recording too old to resume", env("/home", { "run.recording.user-1": recording("recording", 13 * 3600_000) }), "play"],
    ["an unreadable recording", env("/home", { "run.recording.user-1": "{oops" }), "play"],
    ["unrelated storage", env("/home", { "ngf.textSize": "large", "ngf.scroll./home": "120" }), "play"],
    ["a path that only starts like an excluded one", env("/loginhelp"), "play"],
    // A launch (the app opened at "/") plays over wherever the server sent it, sign-in and onboarding included.
    ["a launch that ends on sign-in (signed out on a device used before)", env("/login", {}, false, true, true), "play"],
    ["a launch that ends on onboarding (unfinished)", env("/onboarding", {}, false, true, true), "play"],
    ["a launch that ends on Home", env("/home", {}, false, true, true), "play"],
    ["a launch still stays off a live activity", env("/train/workout", {}, false, true, true), "off"],
    // The crisis numbers page is never held up by the opening, not even when the app was just opened at it.
    ["the crisis numbers page", env("/help/crisis"), "off"],
    ["the crisis numbers page in the iPhone app", env("/help/crisis", {}, true, true), "off"],
    ["a launch that ends on the crisis numbers page", env("/help/crisis", {}, false, true, true), "off"],
    ["a launch with a workout in progress", env("/home", { "ngf.workout.draft.user-1": "{\"name\":\"Day A\"}" }, false, true, true), "off"],
    ["a launch with the browser-test flag", env("/login", { [OPENING_TEST_FLAG]: "1" }, false, false, true), "off"],
  ];
  it.each(cases)("%s", (_name, e, expected) => {
    expect(decideOpening(e)).toBe(expected);
    // The shipped inline script agrees with the documented rule.
    expect(runScript(e, { cookie: e.launch ? `theme=dark; ${LAUNCH}` : "theme=dark" }).state()).toBe(expected);
  });

  it("uses the launch mark once: it is removed, so a reload of the same page doesn't replay the opening", () => {
    const first = runScript(env("/login"), { cookie: LAUNCH });
    expect(first.state()).toBe("play");
    expect(first.cookieWrites).toEqual([`${OPENING_LAUNCH_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`]);
    expect(runScript(env("/login"), { cookie: "" }).state()).toBe("off");
    // Another cookie with a similar name is not the mark.
    expect(runScript(env("/login"), { cookie: `x${OPENING_LAUNCH_COOKIE}=1` }).state()).toBe("off");
  });

  it("leaves the intro off if storage is unavailable", () => {
    const listeners: string[] = [];
    const documentElement = { dataset: {} as Record<string, string> };
    const document = { documentElement, visibilityState: "visible", addEventListener: (t: string) => listeners.push(t) };
    const window = {
      get localStorage(): never {
        throw new Error("blocked");
      },
    };
    new Function("location", "document", "window", "setTimeout", "navigator", OPENING_SCRIPT)({ pathname: "/home" }, { ...document, cookie: "" }, window, () => 0, { userAgent: "" });
    expect(documentElement.dataset.intro).toBe("off");
    expect(listeners).toEqual([]);
  });
});

it("recognises the app by the same user-agent token the native shells add", () => {
  expect(readFileSync("capacitor.config.ts", "utf8")).toContain(`appendUserAgent: "${NATIVE_APP_UA_TOKEN}"`);
});

describe("opening: it waits at the shut door, and the door is the way in", () => {
  const dismiss = { closest: (sel: string) => (sel === "[data-intro-dismiss]" ? {} : null) };
  const enter = { closest: (sel: string) => (sel === "[data-intro-enter]" ? {} : null) };
  const door = { closest: (sel: string) => (sel === "[data-intro-open]" ? {} : null) };
  const elsewhere = { closest: () => null };
  const matrix = (deg: number) => {
    const r = (deg * Math.PI) / 180;
    return `matrix3d(${Math.cos(r)}, 0, ${-Math.sin(r)}, 0, 0, 1, 0, 0, ${Math.sin(r)}, 0, ${Math.cos(r)}, 0, 0, 0, 0, 1)`;
  };

  it("loads the gate's pictures only when it is going to play, waits for them, and then waits for a tap: no timer ends it", () => {
    const s = runScript(env("/home"));
    expect(s.images.map((im) => im.src)).toEqual(OPENING_IMAGES);
    expect(s.art()).toBe("loading");
    s.loadAll();
    expect(s.art()).toBe("ready");
    expect(s.state()).toBe("play");
    // Every timer scheduled before a tap is the art wait, and running them all leaves it waiting at the shut door.
    expect(s.timers.length).toBeGreaterThan(0);
    expect(s.timers.every((t) => t.ms === OPENING_ART_WAIT_MS)).toBe(true);
    s.timers.forEach((t) => t.fn());
    expect(s.state()).toBe("play");
    expect(s.door()).toBeUndefined();
    expect(runScript(env("/login")).images).toEqual([]);
    expect(runScript(env("/home", { [OPENING_TEST_FLAG]: "1" })).images).toEqual([]);
  });

  it("doesn't wait for slow pictures for long, and draws its own gate if one fails; still no timer that ends it", () => {
    const slow = runScript(env("/home"));
    const wait = slow.timers.find((t) => t.ms === OPENING_ART_WAIT_MS)!;
    expect(wait).toBeDefined();
    wait.fn();
    expect(slow.art()).toBe("ready");
    slow.loadAll();
    expect(slow.art()).toBe("ready");
    expect(slow.timers.every((t) => t.ms === OPENING_ART_WAIT_MS)).toBe(true);
    expect(slow.state()).toBe("play");

    const broken = runScript(env("/home"));
    broken.images[1]!.onerror?.();
    expect(broken.art()).toBe("missing");
    expect(broken.state()).toBe("play");
    broken.images[0]!.onload?.();
    broken.images[2]!.onload?.();
    expect(broken.art()).toBe("missing");
    expect(broken.timers.every((t) => t.ms === OPENING_ART_WAIT_MS)).toBe(true);
    broken.timers.forEach((t) => t.fn());
    expect(broken.state()).toBe("play");
    // The drawn door opens the same way when tapped.
    broken.fire("click", { target: door });
    expect(broken.state()).toBe("opening");
  });

  it.each([
    ["the door", door],
    ["Enter Narrow Gate", enter],
  ])("a tap on %s opens the door; the open doorway holds, then it finishes the door and light from where they are and moves into the light", (_name, target) => {
    const doorEl = fakeEl({ transform: matrix(55) });
    const light = fakeEl({ opacity: "0.6" });
    const s = runScript(env("/home"), { door: doorEl, light });
    s.loadAll();
    s.fire("click", { target });
    expect(s.state()).toBe("opening");
    expect(s.door()).toBe("open");
    // Nothing is forced while the door swings by itself (the CSS plays ngs-open).
    expect(doorEl.animated).toHaveLength(0);
    s.fire("animationend", { animationName: "ngs-shade" });
    expect(s.state()).toBe("opening");
    // The swing ends: the open, lit doorway holds (the approved automatic opening's pause), still "opening".
    s.fire("animationend", { animationName: "ngs-open" });
    expect(s.state()).toBe("opening");
    expect(doorEl.animated).toHaveLength(0);
    const hold = s.timers.filter((t) => t.ms === OPENING_HOLD_MS);
    expect(hold).toHaveLength(1);
    // A second end of the swing (it is never restarted, but if it were) arms no second hold.
    s.fire("animationend", { animationName: "ngs-open" });
    expect(s.timers.filter((t) => t.ms === OPENING_HOLD_MS)).toHaveLength(1);
    hold[0]!.fn();
    expect(s.state()).toBe("entering");
    expect(doorEl.style.animation).toBe("none");
    expect(doorEl.animated).toHaveLength(1);
    expect(doorEl.animated[0]!.keyframes).toEqual([{ transform: "rotateY(55.00deg)" }, { transform: "rotateY(80deg)" }]);
    expect(doorEl.animated[0]!.duration).toBeLessThan(400);
    expect(light.animated[0]!.keyframes).toEqual([{ opacity: 0.6 }, { opacity: 1 }]);
    s.fire("animationend", { animationName: "ngo-enter-out" });
    expect(s.state()).toBe("done");

    // A door already open is left as it is.
    const open = fakeEl({ transform: matrix(79.99) });
    const t = runScript(env("/home"), { door: open, light: fakeEl({ opacity: "1" }) });
    t.loadAll();
    t.fire("click", { target });
    t.fire("animationend", { animationName: "ngs-open" });
    t.timers.find((x) => x.ms === OPENING_HOLD_MS)!.fn();
    expect(t.state()).toBe("entering");
    expect(open.animated).toHaveLength(0);
  });

  it("moves on if the end of the swing is never observed, with a timer started by the tap", () => {
    const s = runScript(env("/home"));
    s.loadAll();
    s.fire("click", { target: door });
    expect(s.state()).toBe("opening");
    // The swing, the hold on the open doorway, and a margin.
    const doorTimer = s.timers.filter((t) => t.ms === OPENING_DOOR_MS + OPENING_HOLD_MS + 250);
    expect(doorTimer).toHaveLength(1);
    doorTimer[0]!.fn();
    expect(s.state()).toBe("entering");
    const enterTimer = s.timers.filter((t) => t.ms === OPENING_ENTER_MS + 300);
    expect(enterTimer).toHaveLength(1);
    enterTimer[0]!.fn();
    expect(s.state()).toBe("done");
  });

  it("a tap during the art wait starts the art and opens the door", () => {
    const s = runScript(env("/home"));
    expect(s.art()).toBe("loading");
    s.fire("click", { target: door });
    expect(s.art()).toBe("ready");
    expect(s.state()).toBe("opening");
  });

  it.each([
    ["the in-app setting", { motion: "reduce" }],
    ["the device setting", { prefersReduced: true }],
  ])("reduced motion (%s): a tap shows the door open (still, by the CSS) and goes straight to the fade, with no swing and no Web Animation", (_name, opts) => {
    const doorEl = fakeEl({ transform: "none" });
    const light = fakeEl({ opacity: "0" });
    const s = runScript(env("/home"), { door: doorEl, light, ...opts });
    s.loadAll();
    expect(s.state()).toBe("play");
    s.fire("click", { target: door });
    expect(s.state()).toBe("entering");
    // The door is marked open, so the reduced-motion CSS shows it open with its light on, with no animation.
    expect(s.door()).toBe("open");
    expect(doorEl.animated).toHaveLength(0);
    expect(light.animated).toHaveLength(0);
    expect(doorEl.style.animation).toBeUndefined();
    // No swing to wait for: no door timer and no hold, only the fade's own fallback.
    expect(s.timers.filter((t) => t.ms !== OPENING_ART_WAIT_MS).map((t) => t.ms)).toEqual([OPENING_ENTER_MS + 300]);
    // Enter behaves the same.
    const t = runScript(env("/home"), { door: fakeEl({ transform: "none" }), light: fakeEl({ opacity: "0" }), ...opts });
    t.fire("click", { target: enter });
    expect(t.state()).toBe("entering");
    expect(t.door()).toBe("open");
  });

  it("coming back from the background while it waits keeps the wait; while the door opens, it fades out instead of resuming; the app starting up doesn't", () => {
    const realNow = Date.now;
    try {
      let now = NOW;
      Date.now = () => now;
      // Away while the gate waits, for a second or an hour: it is still waiting at the shut door on return.
      const s = runScript(env("/home"));
      s.loadAll();
      for (const away of [OPENING_AWAY_MS + 500, 3600_000]) {
        s.setVisibility("hidden");
        now += away;
        s.setVisibility("visible");
        expect(s.state()).toBe("play");
        expect(s.door()).toBeUndefined();
      }
      expect(s.timers.every((t) => t.ms === OPENING_ART_WAIT_MS)).toBe(true);
      // ... and the door still leads in.
      s.fire("click", { target: door });
      expect(s.state()).toBe("opening");

      // Away while the door is opening: it fades out, and the door's timer firing afterwards changes nothing.
      now = NOW;
      const o = runScript(env("/home"));
      o.loadAll();
      o.fire("click", { target: door });
      expect(o.state()).toBe("opening");
      o.setVisibility("hidden");
      now += OPENING_AWAY_MS + 500;
      o.setVisibility("visible");
      expect(o.state()).toBe("leaving");
      o.timers.find((t) => t.ms === OPENING_DOOR_MS + OPENING_HOLD_MS + 250)!.fn();
      expect(o.state()).toBe("leaving");
      o.fire("animationend", { animationName: "ngs-open" });
      expect(o.state()).toBe("leaving");
      o.timers.filter((t) => t.ms === OPENING_HOLD_MS).forEach((t) => t.fn());
      expect(o.state()).toBe("leaving");

      // Away during the hold on the open doorway: the same.
      now = NOW;
      const h = runScript(env("/home"));
      h.loadAll();
      h.fire("click", { target: door });
      h.fire("animationend", { animationName: "ngs-open" });
      expect(h.state()).toBe("opening");
      h.setVisibility("hidden");
      now += OPENING_AWAY_MS + 500;
      h.setVisibility("visible");
      expect(h.state()).toBe("leaving");
      h.timers.find((t) => t.ms === OPENING_HOLD_MS)!.fn();
      expect(h.state()).toBe("leaving");

      // A short glance away (under a second) carries on.
      now = NOW;
      const brief = runScript(env("/home"));
      brief.setVisibility("hidden");
      now += 300;
      brief.setVisibility("visible");
      expect(brief.state()).toBe("play");

      // The iPhone app's web view reports "hidden" while it starts, then "visible": that is the start, not a return.
      now = NOW;
      const native = runScript(env("/", {}, true, true));
      now += 3000;
      native.setVisibility("visible");
      expect(native.state()).toBe("play");
    } finally {
      Date.now = realNow;
    }
  });

  it("only the door or Enter opens it; further taps are ignored once the door has started to open", () => {
    const s = runScript(env("/home"));
    expect(s.state()).toBe("play");
    s.fire("click", { target: elsewhere });
    expect(s.state()).toBe("play");
    s.fire("click", { target: enter });
    expect(s.state()).toBe("opening");
    s.fire("click", { target: enter });
    s.fire("click", { target: door });
    expect(s.state()).toBe("opening");
    // Exactly one door timer: the second and later taps armed nothing.
    expect(s.timers.filter((t) => t.ms === OPENING_DOOR_MS + OPENING_HOLD_MS + 250)).toHaveLength(1);
    s.fire("animationend", { animationName: "ngs-open" });
    // A tap during the hold on the open doorway changes nothing either.
    s.fire("click", { target: door });
    s.fire("click", { target: enter });
    expect(s.state()).toBe("opening");
    expect(s.timers.filter((t) => t.ms === OPENING_HOLD_MS)).toHaveLength(1);
    s.timers.find((t) => t.ms === OPENING_HOLD_MS)!.fn();
    expect(s.state()).toBe("entering");
    // The fallback firing afterwards starts no second entrance.
    s.timers.find((t) => t.ms === OPENING_DOOR_MS + OPENING_HOLD_MS + 250)!.fn();
    expect(s.state()).toBe("entering");
    // A further press, Skip or Escape while moving into the light changes nothing.
    s.fire("click", { target: door });
    s.fire("click", { target: dismiss });
    s.fire("keydown", { key: "Escape" });
    expect(s.state()).toBe("entering");
    expect(s.timers.filter((t) => t.ms === OPENING_ENTER_MS + 300)).toHaveLength(1);
    s.fire("animationend", { animationName: "ngo-enter-out" });
    expect(s.state()).toBe("done");
  });

  it("Skip intro fades it out, while waiting or while the door opens", () => {
    const s = runScript(env("/home"));
    s.fire("click", { target: dismiss });
    expect(s.state()).toBe("leaving");
    expect(s.timers.filter((t) => t.ms === OPENING_LEAVE_MS + 150)).toHaveLength(1);
    s.fire("animationend", { animationName: "ngo-leave" });
    expect(s.state()).toBe("done");

    const o = runScript(env("/home"));
    o.fire("click", { target: door });
    o.fire("click", { target: dismiss });
    expect(o.state()).toBe("leaving");
    // The swing ending afterwards doesn't take it into the light.
    o.fire("animationend", { animationName: "ngs-open" });
    expect(o.state()).toBe("leaving");
  });

  it("Escape leaves too; Enter pressed elsewhere does nothing", () => {
    const s = runScript(env("/"));
    s.fire("keydown", { key: "Enter" });
    s.fire("keydown", { key: " " });
    expect(s.state()).toBe("play");
    s.fire("keydown", { key: "Escape" });
    expect(s.state()).toBe("leaving");
  });

  it("never ends by itself: only a choice ends it", () => {
    const s = runScript(env("/home"));
    s.loadAll();
    for (const name of ["ngo-rise", "ngo-rise-in", "ngs-drift", "ngo-fade", "ngo-exit", "ngs-mote-in"]) s.fire("animationend", { animationName: name });
    s.timers.forEach((t) => t.fn());
    expect(s.state()).toBe("play");
    s.fire("click", { target: dismiss });
    expect(s.state()).toBe("leaving");
    s.timers.filter((t) => t.ms === OPENING_LEAVE_MS + 150).forEach((t) => t.fn());
    expect(s.state()).toBe("done");
    // Nothing can bring it back once done.
    s.fire("click", { target: dismiss });
    s.fire("click", { target: door });
    expect(s.state()).toBe("done");
  });

  it("registers nothing when it doesn't play", () => {
    const s = runScript(env("/login"));
    expect(Object.keys(s.listeners)).toEqual([]);
    expect(s.timers).toEqual([]);
  });
});
