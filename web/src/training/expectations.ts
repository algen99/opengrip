// First-hold goals for a session, and Nuclear mode's own follow-up factors. Predictions come from
// the fit's full exponential (Fit.historyHold), not from the displayed curve.
// - Expected: the curve's prediction, adjusted for recent form (the mean relative difference between the last 5 first
//   holds and what the curve before each predicted, limited to ±0.3), and in Nuclear mode by its first-rep factor.
// - Capacity growth: one second more than the curve predicts.
// - New max force: the shortest hold at this load, longer than Capacity growth and at most 1.5 times it (and 240 s),
//   whose refit gives a higher Sustained max force at the displayed precision; absent without one.
// Nuclear mode's targets are the regular ones times one factor per rep, each learned from the recorded Nuclear
// sessions as a shrunk mean, (n·observed + 3·prior) / (n + 3), from the priors 0.85 (rep 1) and 1.25 (rep 2).
import type { Fit } from "../data/curve";
import type { Fitter } from "../data/fitter";
import { fmean, roundTo } from "../data/format";
import { duration, eligible, LB_PER_KG, type Session } from "../data/session";
import { WINDOW } from "../lib/fit";
import { sum } from "./targets";

export const FORM_SESSIONS = 5, FORM_LIMIT = 0.3;
export const HOLD_LIMIT = 240; // s: no goal or prescription asks for a longer first hold
const NEW_MAX_REACH = 1.5;
const NUCLEAR_PRIOR: Record<number, number> = { 1: 0.85, 2: 1.25 };
const PRIOR_WEIGHT = 3;

/** How much of the recent form the first hold follows. */
export const FORM_WEIGHT = 0.5;

export type Goals = { predicted: number; expected: number; growth: number; new_max: number | null };

/** Mean relative first-hold residual of the line's last 5 counted sessions, limited to ±0.3. */
export function recentForm(fitter: Fitter, series: readonly Session[]): number {
  const residuals: number[] = [];
  for (const { session, before } of fitter.history(series)) {
    const expected = before ? before.historyHold(session.weight) : null;
    if (before && expected && expected > 0) residuals.push((duration(session) - expected) / expected);
  }
  const recent = residuals.slice(-FORM_SESSIONS);
  return recent.length ? Math.max(-FORM_LIMIT, Math.min(FORM_LIMIT, fmean(recent))) : 0;
}

/** The shortest whole-second hold longer than `after` and up to `limit` at the load whose refit shows a higher
 *  Sustained max force, or null. The refit is not monotonic in the hold, so the search scans upward coarsely, then
 *  second by second after the first coarse hit. */
export function newMaxHold(fitter: Fitter, series: readonly Session[], fit: Fit, loadLb: number, zone: number, side: string,
                           gripper: string, unit: string, limit = HOLD_LIMIT, after = 0): number | null {
  const scale = unit === "kg" ? LB_PER_KG : 1;
  const best = roundTo(fit.cmf / scale, 1);
  const raises = (seconds: number): boolean => {
    const trial: Session = { session_number: zone, date_time: "", side, gripper, reps: 1, rest: 0, weight: loadLb,
                             max_hold: seconds, rep1: seconds, mode: "normal", rep_times: "", run_id: "" };
    const next = fitter.fit([...series, trial]);
    return !!(next && next.cmf && roundTo(next.cmf / scale, 1) > best);
  };
  const start = Math.max(1, Math.ceil(fit.hold(loadLb) || 1), after + 1);
  const stop = Math.min(limit, HOLD_LIMIT);
  const stride = Math.max(1, Math.floor(start / 25));
  let previous = start - 1;
  for (let seconds = start; seconds <= stop; seconds += stride) {
    if (raises(seconds)) {
      for (let t = previous + 1; t <= seconds; t++) if (raises(t)) return t;
    }
    previous = seconds;
  }
  return null;
}

export const expectedHold = (fit: Fit, loadLb: number, form: number, firstFactor = 1): number =>
  Math.max(1, Math.floor((fit.historyHold(loadLb) || 0) * (1 + form) * firstFactor + 0.5));

export function sessionGoals(fitter: Fitter, series: readonly Session[], fit: Fit, loadLb: number, zone: number, side: string,
                             gripper: string, unit: string, firstFactor = 1, form: number | null = null): Goals {
  const predicted = fit.historyHold(loadLb) || 0;
  const growth = Math.floor(predicted + 0.5) + 1;
  return {
    predicted,
    expected: expectedHold(fit, loadLb, form ?? recentForm(fitter, series), firstFactor),
    growth,
    new_max: newMaxHold(fitter, series, fit, loadLb, zone, side, gripper, unit,
                        Math.min(HOLD_LIMIT, Math.floor(NEW_MAX_REACH * growth)), growth),
  };
}

/** Nuclear mode's factor per rep (1..reps), from recorded Nuclear sessions with every rep's time. Rep 1: first hold /
 *  the curve's prediction from the sessions before it. Rep k ≥ 2: hold k / (first hold · regular fraction k). */
export function nuclearFactors(sessions: readonly Session[], fitter: Fitter, reps: number,
                               fractionsFor: (s: Session) => readonly number[]): number[] {
  const observed = new Map<number, number[]>();
  const see = (k: number, value: number) => observed.set(k, [...(observed.get(k) ?? []), value]);
  // The curve before each Nuclear session, from its line's earlier sessions (dates compared as texts).
  const lines = new Map<string, Session[]>();
  for (const s of sessions) {
    const key = `${s.gripper}\u0000${s.side}`;
    lines.set(key, [...(lines.get(key) ?? []), s]);
  }
  const befores = new Map<Session, Fit | null>();
  for (const unsorted of lines.values()) {
    const line = [...unsorted].sort((a, b) => (a.date_time < b.date_time ? -1 : a.date_time > b.date_time ? 1 : 0));
    let inputs: Session[] = [], taken = 0;
    for (const s of line) {
      while (line[taken].date_time < s.date_time) {
        if (eligible(line[taken]) || fitter.isProbe(line[taken])) inputs = [...inputs, line[taken]].slice(-WINDOW);
        taken++;
      }
      if (s.mode === "nuclear" && s.rep_times) befores.set(s, fitter.fit(inputs));
    }
  }
  for (const s of sessions) {
    if (s.mode !== "nuclear" || !s.rep_times) continue;
    const holds = s.rep_times.split(",").map(Number);
    const before = befores.get(s) ?? null;
    const predicted = before ? before.historyHold(s.weight) : null;
    if (predicted && predicted > 0) see(1, holds[0] / predicted);
    const fractions = fractionsFor(s);
    for (let k = 2; k <= Math.min(holds.length, fractions.length); k++) {
      if (holds[0] > 0 && fractions[k - 1] > 0) see(k, holds[k - 1] / (holds[0] * fractions[k - 1]));
    }
  }
  const factors: number[] = [];
  for (let k = 1; k <= reps; k++) {
    const prior = NUCLEAR_PRIOR[k] ?? 1, seen = observed.get(k) ?? [];
    factors.push((sum(seen) + PRIOR_WEIGHT * prior) / (seen.length + PRIOR_WEIGHT));
  }
  return factors;
}
