// Session prescriptions: the load for a zone, the reps and rest, and the rep targets, the first
// from the force curve and the follow-ups from the first hold through the follow-up model.
import type { Fit } from "../data/curve";
import { LB_PER_KG, type Session } from "../data/session";
import { parseNumber, roundTo, compensatedSum } from "../data/format";
import { ZONES, ZONE_REPS, zoneOf } from "./zones";

export type Anchors = readonly [power: number, anaerobic: number, aerobic: number];
export type Bounds = Record<"power" | "anaerobic" | "aerobic", readonly [number, number]>;

export const PREPARATION = 20; // s before the first hold
export const FINE_LOAD_STEP: Record<string, number> = { kg: 0.1, lb: 0.2 };
export const REST_MIN = 20, REST_MAX = 60, REST_FLOOR = 10; // s of rest between reps (the session page allows 10)

/** Each zone's starting coefficients (power: rep 2, anaerobic: rep 4, aerobic: the level later reps settle at), Power
 *  to Endurance: fitted by least squares to 20 Grip Gains session screens (four hands, five zones, 20 s rest), then
 *  raised 3% so the targets err a little high (the user, 1 December 2026: at most 2–5%). */
export const ZONE_ANCHORS: readonly Anchors[] = [
  [0.337, 0.227, 0.186], [0.284, 0.187, 0.139], [0.274, 0.167, 0.121], [0.233, 0.144, 0.139], [0.154, 0.131, 0.130],
];
/** The starting coefficients of a zone (slug). */
export const zoneAnchors = (zone: string): Anchors => ZONE_ANCHORS[Math.max(0, zoneOf(zone))];

/** The settling model: rep k+1 (k ≥ 1) holds A + (B − A)·e^(−c·(k − 1)) of the first hold, B the rep-2 fraction (power),
 *  A the level the reps settle at (aerobic), c set by the rep-4 fraction (anaerobic): c = −ln((rep4 − A)/(B − A))/2.
 *  Each anchor is clamped: aerobic to 0.05–0.30, anaerobic to aerobic–0.60, power to anaerobic–0.80; a rep 4 at the
 *  settling level settles from rep 3. */
function settlingBounds([power, anaerobic, aerobic]: Anchors): { anchors: Anchors; bounds: Bounds; rates: [number, number, number] } {
  aerobic = Math.min(0.3, Math.max(0.05, aerobic));
  anaerobic = Math.min(0.6, Math.max(aerobic, anaerobic));
  power = Math.min(0.8, Math.max(anaerobic, power));
  const rate = anaerobic > aerobic && power > aerobic ? -Math.log((anaerobic - aerobic) / (power - aerobic)) / 2 : Infinity;
  return { anchors: [power, anaerobic, aerobic], bounds: { aerobic: [0.05, 0.3], anaerobic: [aerobic, 0.6], power: [anaerobic, 0.8] },
           rates: [rate, 0, 0] };
}

export const anchorBounds = settlingBounds;

/** Each rep's target as a fraction of the first hold. */
export function repFractions(anchors: Anchors, reps: number): number[] {
  const { anchors: [power, , aerobic], rates: [rate] } = settlingBounds(anchors);
  return Array.from({ length: reps }, (_, k) => (k === 0 ? 1 : aerobic + (power - aerobic) * (k === 1 ? 1 : Math.exp(-rate * (k - 1)))));
}

export type Fields = Record<string, string | undefined>;

/** A number within [lo, hi] (whole with `integer`), else "Invalid plan field {name}." (numeric). */
function numeric(value: string | undefined, field: string, lo: number, hi: number, integer = false): number {
  const error = new Error(`Invalid plan field ${field}.`);
  if (value === undefined) throw error;
  let v: number;
  try { v = parseNumber(value); } catch { throw error; }
  if (!Number.isFinite(v) || !(lo <= v && v <= hi) || (integer && !Number.isInteger(v))) throw error;
  return v;
}

/** Coefficients chosen on the session page (power, anaerobic, aerobic), or null when not all three are given. */
export function manualAnchors(fields: Fields): Anchors | null {
  const keys = ["power", "anaerobic", "aerobic"] as const;
  if (!keys.every((k) => fields[k])) return null;
  return keys.map((k) => numeric(fields[k], k, 0.001, 1)) as unknown as Anchors;
}

/** The load, reps and rest typed on the session page. */
export function manualValues(fields: Fields, restMin = REST_MIN): [load: number, reps: number, rest: number] {
  const load = numeric(fields.load, "load", 0.001, 1000);
  const reps = numeric(fields.reps, "reps", 1, 30, true);
  let rest: number;
  try {
    rest = numeric(fields.rest, "rest", restMin, REST_MAX, true);
  } catch {
    throw new Error(`Choose ${restMin} to ${REST_MAX} seconds of rest.`);
  }
  return [load, reps, rest];
}

/** A learned coefficient starts at its prior with the weight of this many sessions; the newest LEARNING_WINDOW
 *  sessions of the zone are used. */
export const LEARNING_WEIGHT = 3, LEARNING_WINDOW = 10;

/** The zone's follow-up coefficients learned from the line's regular sessions recorded with every rep's time,
 *  starting from `prior`. power and anaerobic are the shrunk means of the observed rep-2 and rep-4 fractions,
 *  (n·observed + 3·prior) / (n + 3); aerobic is the value on a 0.005 grid that best fits every observed rep (least
 *  squares, the first minimum), shrunk the same way. */
export function localAnchors(line: readonly Session[], zone: string, prior: Anchors): Anchors {
  const number = zoneOf(zone) + 1;
  const observed: number[][] = [];
  for (const s of line) {
    if (s.session_number !== number || !["normal", "early_stop"].includes(s.mode)) continue;
    const holds = s.rep_times.split(",").filter((t) => t).map(Number);
    if (holds.length >= 2 && holds[0] > 0) observed.push(holds);
  }
  const recent = observed.slice(-LEARNING_WINDOW);
  if (!recent.length) return prior;
  const shrunk = (values: number[], start: number) => (sum(values) + LEARNING_WEIGHT * start) / (values.length + LEARNING_WEIGHT);
  const power = shrunk(recent.map((h) => h[1] / h[0]), prior[0]);
  const anaerobic = shrunk(recent.filter((h) => h.length >= 4).map((h) => h[3] / h[0]), prior[1]);
  const ratios: [number, number][] = recent.flatMap((h) => h.slice(1).map((t, i) => [i + 1, t / h[0]] as [number, number]));
  const reps = Math.max(...ratios.map(([k]) => k)) + 1;
  const misfit = (aerobic: number) => {
    const fractions = repFractions([power, anaerobic, aerobic], reps);
    return sum(ratios.map(([k, ratio]) => (fractions[k] - ratio) ** 2));
  };
  let best = 0.05, least = Infinity;
  for (let step = 50; step <= 300; step += 5) {
    const value = misfit(step / 1000);
    if (value < least) { least = value; best = step / 1000; }
  }
  return [power, anaerobic, shrunk(recent.map(() => best), prior[2])];
}

/** The compensated sum of floats. */
export const sum = compensatedSum;

/** The follow-up targets from the first hold: each rep's fraction of it, rounded up, at least 1 s. */
export const followUp = (first: number, fractions: readonly number[]): number[] =>
  fractions.slice(1).map((f) => Math.max(1, Math.ceil(first * f)));

/** Finer loads when sustained max force and cruise endurance load span less than 7.5 kg. */
export function narrowLoadRange(fit: Fit | null): boolean {
  const cruise = fit ? fit.ceiling : null;
  return cruise !== null && 0 <= fit!.cmf - cruise && fit!.cmf - cruise < 7.5 * LB_PER_KG;
}

/** The zone's load in the display unit: the fine step for a narrow curve, else 0.5 kg or whole pounds. */
export function plannedLoad(fit: Fit | null, zone: number, unit: string): number | null {
  const weight = fit ? fit.loadAt(ZONES[zone].seconds) : null;
  if (!weight) return null;
  const [step, scale] = unit === "kg" ? [0.5, LB_PER_KG] : [1, 1];
  if (narrowLoadRange(fit)) {
    const fine = FINE_LOAD_STEP[unit];
    return roundTo(Math.max(1, Math.floor(weight / scale / fine + 0.5)) * fine, 2);
  }
  return roundTo(Math.floor(Math.floor(weight + 0.5) / scale / step + 0.5) * step, 2);
}

export type TimerSetup = {
  load: number | null; // display unit
  reps: number;
  rest: number;
  targets: number[];
  fractions: number[];
  anchors: Anchors; // the coefficients behind `fractions`, clamped
  fineLoads: boolean;
};

/** A session's setup: the fit's load for the zone (or the chosen one), the zone's reps, the rest, and the rep
 *  targets: the first from the fit (40 s without one), the follow-ups from the coefficients (chosen on the session
 *  page, else the learned ones, else the defaults). */
export function forSession(fit: Fit | null, zone: string, unit: string, options: {
  load?: number | null; reps?: number | null; rest?: number | null; learned?: Anchors | null; anchors?: Anchors | null;
} = {}): TimerSetup {
  const i = zoneOf(zone);
  const load = options.load ?? plannedLoad(fit, i, unit);
  const count = options.reps ?? ZONE_REPS[i];
  const pause = options.rest ?? REST_MIN;
  const chosen = options.anchors ?? options.learned ?? zoneAnchors(zone);
  const fractions = repFractions(chosen, count);
  const lb = (load ?? 0) * (unit === "kg" ? LB_PER_KG : 1);
  const predicted = fit && lb ? fit.hold(lb) : null;
  const first = predicted !== null ? Math.min(600, Math.max(5, Math.floor(predicted + 0.5))) : 40;
  return { load, reps: count, rest: pause, targets: [first, ...followUp(first, fractions)], fractions,
           anchors: anchorBounds(chosen).anchors, fineLoads: narrowLoadRange(fit) };
}
