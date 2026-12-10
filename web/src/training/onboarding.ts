// The burn-in of a new device line, one device and one hand:
// 1. First session: one hold to failure at a chosen load; the curve through that point is w = a·e^(−b·t), d = 0.
// 2. Curve building: the Launcher prescribes the least-covered zone; a least-squares curve of the same form bridges
//    the sessions until the regular fit succeeds (about five sessions).
// 3. Training starts after a window of 30 qualifying sessions with at least two in each zone.
// During the burn-in a first hold outside 20–240 s does not count: rest 15 minutes and retry at an adjusted load. In
// training, a first hold under 20 s is invalid and the session is aborted.
import { Fit } from "../data/curve";
import { trainingDay } from "../data/days";
import { duration, eligible, type Session } from "../data/session";
import { ZONES } from "./zones";
import { sum } from "./targets";
import { WINDOW } from "../lib/fit";

export const ONBOARDING_SESSIONS = 30, PER_ZONE = 2;
export const BALANCE_MESSAGE = "Choose an available zone in the Launcher to keep at least two sessions per zone.";
export const HOLD_WINDOW = [20, 240] as const;
export const TRAINING_MINIMUM = 20;
/** Integrated performance is shown from this many counted sessions. */
export const CAPACITY_START = 15;
export const RETRY_REST = 15 * 60;
/** Lower bound on b (1/s) of the burn-in curve. */
const B_FLOOR = 0.005;

export const qualifies = (s: Session): boolean => eligible(s) && 1 <= s.session_number && s.session_number <= ZONES.length;

/** Index just after the first qualifying window of 30 with two per zone, or null during the burn-in. */
export function onboardingEnd(line: readonly Session[]): number | null {
  const recent: number[] = [];
  const counts = ZONES.map(() => 0);
  for (let i = 1; i <= line.length; i++) {
    const session = line[i - 1];
    if (!qualifies(session)) continue;
    if (recent.length === ONBOARDING_SESSIONS) counts[recent.shift()! - 1] -= 1;
    recent.push(session.session_number);
    counts[session.session_number - 1] += 1;
    if (recent.length === ONBOARDING_SESSIONS && Math.min(...counts) >= PER_ZONE) return i;
  }
  return null;
}

/** Qualifying sessions and whether this hand has completed its burn-in. */
export const progress = (line: readonly Session[]) => ({ sessions: line.filter(qualifies).length, done: onboardingEnd(line) !== null });

/** Counts per zone and the allowed zones over the last 30 qualifying sessions. */
export function zoneChoices(line: readonly Session[]): { counts: number[]; allowed: string[] } {
  const recent = line.filter(qualifies).map((s) => s.session_number).slice(-ONBOARDING_SESSIONS);
  const counts = ZONES.map((_, i) => recent.filter((n) => n === i + 1).length);
  const needed = ZONES.filter((_, i) => counts[i] < PER_ZONE).map((z) => z.slug);
  if (needed.length) return { counts, allowed: needed };
  // When the oldest session would take its zone below the minimum, keep that zone in the window.
  if (recent.length === ONBOARDING_SESSIONS && counts[recent[0] - 1] === PER_ZONE) return { counts, allowed: [ZONES[recent[0] - 1].slug] };
  return { counts, allowed: ZONES.map((z) => z.slug) };
}

export function recommendedZone(counts: readonly number[], allowed: readonly string[]): string {
  if (Math.min(...counts) === Math.max(...counts)) return "strength";
  let best: [string, number] | null = null;
  ZONES.forEach((z, i) => { if (allowed.includes(z.slug) && (best === null || counts[i] < best[1])) best = [z.slug, counts[i]]; });
  return best![0];
}

export const DEVICE_UNLOCKS = { probe: 30, curve: 60 } as const;
export const MODE_NAMES: Record<string, string> = { sick: "Sick Day", nuclear: "Nuclear mode", probe: "Damage probe", curve: "Curve convolution" };

/** Post-burn-in totals of a device: every hand needs more than 30 sessions (Curve
 *  convolution's later holds not counted); the day of the last hand's 31st session, and each hand's count past 30. */
export function deviceTotals(sessions: readonly Session[], gripper: string, sides: readonly string[]): { since: string | null; counts: Record<string, number> } {
  const counts: Record<string, number> = Object.fromEntries(sides.map((s) => [s, 0]));
  const milestones: string[] = [];
  for (const side of sides) {
    const recorded = sessions.filter((s) => s.gripper === gripper && s.side === side && s.mode !== "curve_tired");
    if (recorded.length <= ONBOARDING_SESSIONS) return { since: null, counts: Object.fromEntries(sides.map((s) => [s, 0])) };
    counts[side] = recorded.length - ONBOARDING_SESSIONS;
    milestones.push(trainingDay(recorded[ONBOARDING_SESSIONS].date_time));
  }
  return { since: milestones.reduce((a, b) => (b > a ? b : a)), counts };
}

export const deviceUnlockCount = (sessions: readonly Session[], gripper: string, sides: readonly string[]): number =>
  sum(Object.values(deviceTotals(sessions, gripper, sides).counts));

/** The modes still closed, with what they wait for ("burn-in", "5/30"). */
export function closedModes(handReady: boolean, deviceCount: number): [mode: string, text: string][] {
  const closed: [string, string][] = handReady ? [] : [["sick", "burn-in"], ["nuclear", "burn-in"]];
  for (const [mode, threshold] of Object.entries(DEVICE_UNLOCKS)) {
    if (deviceCount < threshold) closed.push([mode, `${deviceCount}/${threshold}`]);
  }
  return closed;
}

/** w = a·e^(−b·t) + d as a Fit: no straight branch (join 0), tail 1/b. */
const exponential = (a: number, b: number, d: number): Fit => new Fit({ cmf: a + d, slope: -a * b, r_squared: 0, join: 0, tail: 1 / b });

/** The burn-in curve, until the regular fit has enough sessions: w = a·e^(−b·t) + d with b = 0.005. One hold: d = 0
 *  through it. Two or more: a and d by least squares on x = e^(−b·t); without a decreasing, non-negative solution the
 *  one-hold rule applies to the newest hold. null without a counted hold. */
export function onboardingFit(line: readonly Session[]): Fit | null {
  const points = line.filter(eligible).slice(-WINDOW);
  if (!points.length) return null;
  const b = B_FLOOR;
  const w1 = points[points.length - 1].weight, t1 = duration(points[points.length - 1]);
  const xs = points.map((p) => Math.exp(-b * duration(p)));
  const meanX = sum(xs) / xs.length, meanW = sum(points.map((p) => p.weight)) / points.length;
  const spread = sum(xs.map((x) => (x - meanX) ** 2));
  if (points.length >= 2 && spread > 1e-12) {
    const a = sum(xs.map((x, i) => (x - meanX) * (points[i].weight - meanW))) / spread;
    const d = meanW - a * meanX;
    if (a > 0 && d >= 0) return exponential(a, b, d);
  }
  return exponential(w1 * Math.exp(b * t1), b, 0);
}

/** The load–hold exponent's starting value and its weight in holds. */
export const RETRY_EXPONENT = 0.37, RETRY_PRIOR = 10;

/** The athlete's load–hold exponent: the least-squares slope of ln(load) on ln(hold) over their counted holds of
 *  20–240 s, within each line and pooled over lines, shrunk toward 0.37 by (n·estimate + 10·0.37) / (n + 10). */
export function retryExponent(sessions: readonly Session[]): number {
  const lines = new Map<string, [number, number][]>();
  for (const s of sessions) {
    if (eligible(s) && HOLD_WINDOW[0] <= duration(s) && duration(s) <= HOLD_WINDOW[1]) {
      const key = `${s.gripper}\u0000${s.side}`;
      lines.set(key, [...(lines.get(key) ?? []), [Math.log(duration(s)), Math.log(s.weight)]]);
    }
  }
  let covariance = 0, variance = 0, used = 0;
  for (const points of lines.values()) {
    if (points.length < 2) continue;
    const meanX = sum(points.map(([x]) => x)) / points.length;
    const meanY = sum(points.map(([, y]) => y)) / points.length;
    covariance += sum(points.map(([x, y]) => (x - meanX) * (y - meanY)));
    variance += sum(points.map(([x]) => (x - meanX) ** 2));
    used += points.length;
  }
  if (!(variance > 0)) return RETRY_EXPONENT;
  return (used * -covariance / variance + RETRY_PRIOR * RETRY_EXPONENT) / (used + RETRY_PRIOR);
}

/** The retry load in pounds after a rejected first hold: aim for 45 s after a hold under 20 s, 150 s after one over
 *  240 s, scaling the load by (hold / target)^exponent, at most halved or doubled. */
export function retryLoad(weight: number, hold: number, exponent = RETRY_EXPONENT): number {
  const target = hold < HOLD_WINDOW[0] ? 45 : 150;
  return weight * Math.min(2, Math.max(0.5, (Math.max(hold, 1) / target) ** exponent));
}
