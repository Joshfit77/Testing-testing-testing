import { appendFileSync } from "node:fs";
import { setFlagsFromString } from "node:v8";
import { expect } from "vitest";

/**
 * Speed checks that hold on a slow shared runner and still catch the regressions they were written for.
 *
 * The timed tests exist to catch code whose cost grows faster than the text (a quadratic or backtracking reading took
 * 0.6 s to 26 s on their inputs before each fix). A single reading against an absolute limit could not tell that from
 * a slow machine: GitHub's runners differ by about 1.6x across the whole unit suite from one run to the next (sum of the
 * per-file times 428 s on a green run, 672 s and 685 s on two slow ones; median file 1.5x, p90 1.8x), and taking the
 * fastest of three readings only absorbs short spikes. So every timed check here makes two assertions:
 *
 * 1. Shape. The same operation is timed at n/4 and at n on fresh input (a number no earlier reading used, so no memo
 *    is reused), the sizes alternating, the fastest of three readings at each, a macrotask between readings (so caches
 *    scoped to one task empty, as between two requests), and each reading repeated until it lasts at least
 *    MIN_READING_MS (readings under about 2 ms swung from a ratio of 3.7 to 8.7 under load). Then t(n) / t(n/4) must be
 *    under RATIO_MAX. Linear code gives about 4 and code whose cost is the square of the length about 16. What this
 *    catches is limited: with t(n) = a·n + b·n², the ratio passes 10 only once the square term is more than about four
 *    times the linear one at n, so a regression that adds a smaller square term (one that roughly doubles the time at
 *    n) passes the shape check and is left to the budget below. Nor is the ratio the same on every machine or under
 *    every load: under CPU contention clean checks here read up to about 9 (crisisKind 'kms' 3.9 → 9.0), so RATIO_MAX
 *    is not tightened per test.
 * 2. Budget. Each test keeps its own limit, unchanged in number, for the fastest reading at n (and its first reading
 *    at n fails the check at once when it is over the limit × FACTOR_MAX, so a quadratic regression costs one slow
 *    call, not seven). The limit is multiplied by a machine factor, clamp(ref / REF_MS, 1, FACTOR_MAX), where `ref` is
 *    the fastest reading of a fixed workload below (scans of a prebuilt text: regular expressions and a character loop,
 *    nothing from `src/`): the lower of the fastest of REF_READINGS readings taken when this module is loaded, before
 *    the file's tests run, and one reading taken between the check's own. The factor only ever loosens a limit, by at
 *    most 2.5x (a slow runner is 1.5x at the median and 1.8x at p90), and it is 1 on a machine at least as fast as the
 *    reference. This keeps each product requirement ("well under a second at the field caps") and catches a slowdown
 *    that stays linear but grows by a large constant factor, or a square term too small for the shape check.
 *
 * REF_MS is that same statistic on the development machine the limits were checked on, quiet (December 2026: 3.6 to
 * 4.2 ms in fresh processes and in the checks of the ten timed files; the readings taken while all ten files start at
 * once read up to 7.7 ms, which the lower of the two leaves out), so the factor is 1 there. It has not yet been read on
 * a GitHub runner: each test file prints its load-time readings once ("[timing] reference at load ..."), and REF_MS
 * should be reset from that line on a green CI run. Taking the lower reading measures the machine's speed, not how busy
 * it is at that moment: with two busy loops on a four-core machine besides the ten files, the factor read 1.11 while
 * "200 names of God" took 391 ms against its 300, so other work on the same machine can fail a budget (it is not
 * loosened for).
 *
 * Why readings differ with the order of the tests: V8 compiles a regular expression when it is first used, and once the
 * process has generated a large amount of regular-expression code it compiles new ones without its optimisations
 * (the timings match `--no-regexp-optimization` to the millisecond). Code that is linear only with those
 * optimisations becomes quadratic in that state, whichever test happened to compile it first: in December 2026
 * SCRIPTURE_NAMED in src/lib/biblical-ai/answer.ts read a run of 5,500 spaces in 0.03 ms when compiled first and in
 * 370 ms after any other test had run (a negative lookbehind ending in `\s+` tried at every position of the run). These
 * checks fail on such code; the fix belongs in `src/`.
 *
 * So that they do every time, and not only when the order of the tests happens to put them in that state, a test file
 * calls compileRegExpsUnoptimised() straight after its imports: every regular expression first used after that is
 * compiled the way V8 compiles them in that state (`--no-regexp-optimization`, set on the running process, which is the
 * test file's own: the unit project runs each file in a fresh process). A long-running server reaches the same state,
 * so this is the state the product's limits must hold in. The reference workload's expressions are compiled, and the
 * load-time readings taken, before any file can call it, so the machine factor is the same either way. With
 * TIMING_REGEXPS=unoptimised every file that imports this module is put in that state when it loads (to see which
 * timed checks hold in it); with TIMING_REGEXPS=optimised compileRegExpsUnoptimised() does nothing (to compare).
 *
 * With TIMING_LOG set to a file path, every measurement is also appended to that file as one JSON line.
 */
export const RATIO_MAX = 10;
export const MIN_READING_MS = 20;
export const FACTOR_MAX = 2.5;
export const REF_MS = 3.8;
/** Readings of the reference workload taken when this module is loaded, each repeated until it lasts REF_MIN_MS. */
export const REF_READINGS = 5;
export const REF_MIN_MS = 50;

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

let lastNonce = Math.floor(Math.random() * 1e6);
/** A number no earlier call returned in this process: put it in generated text so that every reading reads new text. */
export const fresh = (): number => ++lastNonce;

/** Letters only (a to z) for a number, for text whose words must not contain digits. */
export const letters = (k: number): string => {
  let s = "";
  let n = Math.floor(Math.abs(k));
  do {
    s = String.fromCharCode(97 + (n % 26)) + s;
    n = Math.floor(n / 26);
  } while (n > 0);
  return s;
};

// The reference workload: linear scans of one prebuilt text (about 344,000 characters), built and first read when this
// module is loaded, so that its regular expressions are compiled before any test runs. It allocates nothing (`test`,
// not `exec`): a version that built strings and match arrays read 1.7 times slower with 400 MB of other objects alive
// in the process, so what a test file left behind changed its own budget; this one reads the same with or without.
const REF_TEXT = Array.from({ length: 12000 }, (_, i) => `word${i % 97} "q${i % 13}" (John ${i % 21}:${i % 9}), and `).join("");
const REF_PATTERNS = [/\b\w+\b/g, /"[^"]*"/g, /\(\w+ \d+:\d+\)/g, /[,.;]/g];
function referenceWorkload(): number {
  let count = 0;
  for (const re of REF_PATTERNS) {
    re.lastIndex = 0;
    while (re.test(REF_TEXT)) count++;
  }
  let h = 0;
  for (let i = 0; i < REF_TEXT.length; i++) h = (h * 31 + REF_TEXT.charCodeAt(i)) | 0;
  return count + (h & 1);
}

/** One reading: time `next()()` on fresh input, again and again until at least `minMs`; milliseconds per call. */
function reading(next: () => () => unknown, minMs = MIN_READING_MS, stopAboveMs = Infinity): number {
  let total = 0;
  let calls = 0;
  do {
    const run = next();
    const started = performance.now();
    run();
    total += performance.now() - started;
    calls++;
    if (total > stopAboveMs) break;
  } while (total < minMs);
  return total / calls;
}
const referenceReading = () => reading(() => referenceWorkload, REF_MIN_MS);

for (let i = 0; i < 3; i++) referenceWorkload();
/** The reference readings taken when this module was loaded, before any test of the file ran. */
const loadTime = Array.from({ length: REF_READINGS }, referenceReading).sort((a, b) => a - b);
const LOAD_REF = loadTime[0]!;
console.log(
  `[timing] reference at load: fastest ${LOAD_REF.toFixed(2)} ms, median ${loadTime[Math.floor(REF_READINGS / 2)]!.toFixed(2)}, slowest ${loadTime[REF_READINGS - 1]!.toFixed(2)} (spread ${(loadTime[REF_READINGS - 1]! / LOAD_REF).toFixed(2)}); REF_MS ${REF_MS}, machine factor at most ${Math.min(FACTOR_MAX, Math.max(1, LOAD_REF / REF_MS)).toFixed(2)}`,
);

/** Whether regular expressions first used from now on are compiled without V8's optimisations (see above). */
let unoptimised = false;
/**
 * Compiles every regular expression first used from now on without V8's regular-expression optimisations, as V8 does
 * once a process has generated a large amount of regular-expression code (see above). Call it at the top level of a test
 * file, straight after its imports. Expressions already compiled (by imports that run them when loaded) keep their code.
 */
export function compileRegExpsUnoptimised(): void {
  if (unoptimised || process.env.TIMING_REGEXPS === "optimised") return;
  setFlagsFromString("--no-regexp-optimization");
  unoptimised = true;
  console.log("[timing] regular expressions first used from here on are compiled unoptimised (--no-regexp-optimization)");
}
if (process.env.TIMING_REGEXPS === "unoptimised") compileRegExpsUnoptimised();

/** The machine factor for a check: from the lower of the load-time reference and the check's own reading. */
function machineFactor(checkRef: number): { ref: number; factor: number } {
  const ref = Math.min(LOAD_REF, checkRef);
  return { ref, factor: Math.min(FACTOR_MAX, Math.max(1, ref / REF_MS)) };
}

function record<T extends object>(m: T): T {
  if (process.env.TIMING_LOG) appendFileSync(process.env.TIMING_LOG, `${JSON.stringify({ file: expect.getState().testPath?.split("/").pop(), test: expect.getState().currentTestName, loadRef: LOAD_REF, regExps: unoptimised ? "unoptimised" : "default", ...m })}\n`);
  return m;
}

export interface ScalingOptions {
  /** Limit for the fastest reading at n / divisor, before the machine factor. */
  smallLimitMs?: number;
  /** In place of RATIO_MAX. */
  maxRatio?: number;
  /** The smaller size is n / divisor (default 4). */
  divisor?: number;
}

export interface Scaling {
  label: string;
  n: number;
  divisor: number;
  /** Fastest reading at n / divisor and at n, in ms per call. */
  small: number;
  big: number;
  ratio: number;
  /** The reference used for the factor (ms), and the factor. */
  ref: number;
  factor: number;
  /** Set when a reading was so slow (over limit × FACTOR_MAX) that no more were taken. */
  stoppedEarly: boolean;
}

/**
 * Times `make(size)()` at n / divisor and at n, as described above, and asserts the shape (ratio under RATIO_MAX or
 * `maxRatio`) and the budget (fastest reading at n under limitMs × factor; at n / divisor under smallLimitMs × factor
 * when given). `make` must build new input on every call (use `fresh()`); only the call it returns is timed. The
 * assertions are soft: a test that checks several inputs in a loop measures and reports every one of them.
 */
export async function expectScaling(label: string, n: number, make: (size: number) => () => unknown, limitMs: number, o: ScalingOptions = {}): Promise<Scaling> {
  const divisor = o.divisor ?? 4;
  const smallN = Math.max(1, Math.round(n / divisor));
  // Past this, the check has failed whatever the machine: take no more readings.
  const stopAt = limitMs * FACTOR_MAX;
  make(Math.max(1, Math.round(n / (divisor * divisor))))();
  const small: number[] = [];
  const big: number[] = [];
  let checkRef = Infinity;
  let stoppedEarly = false;
  for (let k = 0; k < 3 && !stoppedEarly; k++) {
    if (k === 1) {
      await tick();
      checkRef = referenceReading();
    }
    for (const [size, out] of k % 2 === 0 ? ([[smallN, small], [n, big]] as const) : ([[n, big], [smallN, small]] as const)) {
      await tick();
      out.push(reading(() => make(size), MIN_READING_MS, stopAt));
      if (out[out.length - 1]! > stopAt) {
        stoppedEarly = true;
        break;
      }
    }
    await tick();
  }
  const s = Math.min(...small);
  // Stopped at the smaller size, nothing was read at n: its time is at least that reading's, which is already over the
  // limit × FACTOR_MAX, so the budget below fails, and there is no ratio to check.
  const b = big.length ? Math.min(...big) : Math.max(...small);
  const m = record({ label, n, divisor, small: s, big: b, ratio: big.length ? b / s : NaN, ...machineFactor(checkRef), stoppedEarly });
  const atN = big.length ? `${m.big.toFixed(2)} ms at ${n} (ratio ${m.ratio.toFixed(2)})` : `not read at ${n}`;
  const what = `${label}: ${m.small.toFixed(2)} ms at ${smallN}, ${atN}; reference ${m.ref.toFixed(2)} ms, machine factor ${m.factor.toFixed(2)}${unoptimised ? ", regular expressions unoptimised" : ""}${stoppedEarly ? `; stopped after a reading over the limit × FACTOR_MAX (${stopAt} ms)` : ""}`;
  if (big.length) expect.soft(m.ratio, `${what}: time grew faster than the input`).toBeLessThan(o.maxRatio ?? RATIO_MAX);
  expect.soft(m.big, `${what}: over ${limitMs} ms × ${m.factor.toFixed(2)}${big.length ? "" : ` (at least ${m.big.toFixed(2)} ms at ${n})`}`).toBeLessThan(limitMs * m.factor);
  if (o.smallLimitMs !== undefined) expect.soft(m.small, `${what}: over ${o.smallLimitMs} ms × ${m.factor.toFixed(2)} at the smaller size`).toBeLessThan(o.smallLimitMs * m.factor);
  return m;
}

/**
 * Times `make()()` (fresh input each call), the fastest of three batched readings, and asserts it (divided by `per`,
 * for a batch of `per` operations) is under limitMs × the machine factor.
 */
export async function expectLatency(label: string, make: () => () => unknown, limitMs: number, per = 1): Promise<{ label: string; ms: number; ref: number; factor: number }> {
  make()();
  const ms: number[] = [];
  let checkRef = Infinity;
  for (let k = 0; k < 3; k++) {
    await tick();
    if (k === 1) checkRef = referenceReading();
    await tick();
    ms.push(reading(make) / per);
  }
  const m = record({ label, ms: Math.min(...ms), ...machineFactor(checkRef) });
  expect.soft(m.ms, `${label}: ${m.ms.toFixed(3)} ms, over ${limitMs} ms × ${m.factor.toFixed(2)} (reference ${m.ref.toFixed(2)} ms${unoptimised ? ", regular expressions unoptimised" : ""})`).toBeLessThan(limitMs * m.factor);
  return m;
}
