// WeighIn's estimator: a two-compartment Kalman filter on dated scale weights and logged intake. Units: kg and kcal.
// State x = [S, F, E]: slow mass (kg), transient mass (kg), maintenance in the logged-calorie frame (kcal/day).
//   prediction  S_t = S_{t-1} + (L_{t-1} − E_{t-1}) / ρ,  F_t = 0.92 F_{t-1},  E_t = E_{t-1}
//   observation W_t = S_t + F_t + v_t
// Kalman (1960), doi:10.1115/1.3662552; the covariance update uses the Joseph form. Resting energy: Mifflin–St Jeor
// (PMID 2305711). A missing intake omits the control and widens the slow variance by an 800 kcal unknown intake.
import { addDays, daysBetween } from "../data/days";
import { fsum } from "../data/format";

export const RHO = 7700; // kcal/kg, a deliberately simple local conversion
export const FEEDBACK_WINDOW = 21;
export const MIN_TRACKED_DAYS = 14;
export const BALANCE_DAYS = 3;
export const BALANCE_KCAL_PER_KG = 5800; // display calibration of the Weighed balance
export const STEP_KCAL = 0.04;
// Asked of no one (the user, 8 December 2026: Settings asks only height, sex and goal weight): the age in the resting
// energy, the sedentary activity factor (steps and activities are logged on top of it) and the reporting-gap prior.
// The fine tune corrects what they get wrong from the logs and the scale.
export const AGE = 30;
export const ACTIVITY_FACTOR = 1.2;
export const REPORTING_GAP = 400; // kcal/day of unlogged intake assumed at the start

/** The settings, and weight_kg: the current weight (the latest weigh-in through the day), never stored. */
export type Profile = {
  weight_kg: number; height_cm: number; sex: string; goal_kg: number | null; surplus: number;
  feeding_mode: string; feeding_start: string; feeding_end: string; feeding_protocol: string;
  feeding_compliance: string; feeding_preset: string; show_delete: boolean; weight_streak_100_on: string | null;
};
export const DEFAULT_PROFILE: Profile = {
  weight_kg: 80, height_cm: 175, sex: "male", goal_kg: null, surplus: 0, feeding_mode: "fixed", feeding_start: "09:00", feeding_end: "17:00", feeding_protocol: "window",
  feeding_compliance: "strict", feeding_preset: "16:8", show_delete: true, weight_streak_100_on: null,
};

export const bmr = (p: Profile): number => 10 * p.weight_kg + 6.25 * p.height_cm - 5 * AGE + (p.sex === "female" ? -161 : 5);
export const tdee = (p: Profile): number => bmr(p) * ACTIVITY_FACTOR;
/** WeighIn's kcal/day bounds. */
export const boundTarget = (value: number): number => Math.min(7000, Math.max(1200, value));
/** The initial maintenance in the logged frame: TDEE less the reporting-gap prior. */
export const prior = (p: Profile): number => boundTarget(tdee(p) - REPORTING_GAP);

export type Observation = { weight: number | null; intake: number | null; complete: boolean; activity_burn: number };
export type Estimate = {
  day: string; slow: number; transient: number; maintenance: number; forecast: number; observed: number | null;
  tracked_days: number; weigh_ins: number; fine_tune: number | null; weighed_balance: number | null;
  mean_reported_balance: number | null; mean_implied_balance: number | null;
};

/** The daily baseline plus the available fine-tune correction. */
export const budgetBase = (p: Profile, e: Estimate | undefined): number => tdee(p) + (e?.fine_tune ?? 0);

/** The signed slow and transient kcal equivalents relative to the goal (rounded display factors). */
export const goalEnergyComponents = (slow: number, transient: number, goal: number): [number, number] =>
  [6500 * (slow - goal), 2700 * transient];

/** Phase from the transient state: ±0.1 kg band, two weigh-ins in seven days, High confidence with all seven. */
export function classifyPhase(divergence: number | null, recentWeights: number): [string, string] {
  if (divergence === null || recentWeights < 2) return ["Insufficient data", "Insufficient"];
  const confidence = recentWeights === 7 ? "High" : "Partial";
  if (divergence > 0.1) return ["Refeed", confidence];
  if (divergence < -0.1) return ["Deficit", confidence];
  return ["Maintenance", confidence];
}

type M3 = number[][];
/** A · C · Aᵀ, computed as (A · C) · Aᵀ, each sum taken in index order. */
function propagate(A: M3, C: M3): M3 {
  const left = [0, 1, 2].map((i) => [0, 1, 2].map((j) => { let s = 0; for (let k = 0; k < 3; k++) s += A[i][k] * C[k][j]; return s; }));
  return [0, 1, 2].map((i) => [0, 1, 2].map((j) => { let s = 0; for (let k = 0; k < 3; k++) s += left[i][k] * A[j][k]; return s; }));
}
function symmetrize(C: M3): void {
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) C[i][j] = C[j][i] = (C[i][j] + C[j][i]) / 2;
}

/** One day: intake and weight are NaN when missing. Returns the pre-update forecast S + F. */
export function step(state: number[], covariance: M3, intake: number, weight: number, rho: number): number {
  const complete = Number.isFinite(intake);
  const A = [[1, 0, complete ? -1 / rho : 0], [0, 0.92, 0], [0, 0, 1]];
  const R = 0.15 * 0.15;
  const missing = 800 / rho;
  if (complete) state[0] += (intake - state[2]) / rho;
  state[1] *= A[1][1];
  const P = propagate(A, covariance);
  P[0][0] += 0.02 * 0.02 + (complete ? 0 : missing * missing);
  P[1][1] += 0.30 * 0.30;
  P[2][2] += 20 * 20;
  symmetrize(P);
  const forecast = state[0] + state[1];
  if (Number.isFinite(weight)) {
    const variance = P[0][0] + 2 * P[0][1] + P[1][1] + R;
    const gain = [0, 0, 0];
    const residual = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (let i = 0; i < 3; i++) {
      gain[i] = (P[i][0] + P[i][1]) / variance;
      state[i] += gain[i] * (weight - forecast);
      residual[i][i] = 1;
      residual[i][0] -= gain[i];
      residual[i][1] -= gain[i];
    }
    // Joseph form: (I − KH) P (I − KH)ᵀ + K R Kᵀ keeps the covariance positive semidefinite under roundoff.
    const next = propagate(residual, P);
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) next[i][j] += (R * gain[i]) * gain[j];
      next[i][i] = Math.max(next[i][i], 1e-6);
    }
    symmetrize(next);
    for (let i = 0; i < 3; i++) covariance[i] = next[i];
  } else {
    for (let i = 0; i < 3; i++) covariance[i] = P[i];
  }
  return forecast;
}

/** Daily states from the first recorded day through `until`, each driven by the preceding day's complete intake
 *  less its activity. The fine tune compares the reported balance with the slow-mass change over the last 21 dates,
 *  once 14 tracked days and two weigh-ins are in the window. `profile.weight_kg` sets the start; `tdeeOn(day)` is a
 *  day's burn (the page's uses that day's current weight; by default the profile's). */
export function history(observations: Map<string, Observation>, profile: Profile, until: string,
                        tdeeOn: (day: string) => number = () => tdee(profile)): Estimate[] {
  const days = [...observations].filter(([day, o]) => day <= until && (o.weight !== null || (o.complete && o.intake !== null))).map(([d]) => d);
  if (!days.length) return [];
  const start = days.reduce((a, b) => (a < b ? a : b));
  const initial = observations.get(start)!.weight;
  const state = [initial ?? profile.weight_kg, 0, prior(profile)];
  const covariance = [[0.5 ** 2, 0, 0], [0, 0.75 ** 2, 0], [0, 0, 700 ** 2]];
  const results: Estimate[] = [];
  const feedback: [[number, number] | null, boolean][] = [];
  const empty: Observation = { weight: null, intake: null, complete: false, activity_burn: 0 };
  let previous = empty;
  let firstWeight: number | null = null;
  const total = daysBetween(start, until);
  for (let offset = 0; offset <= total; offset++) {
    const day = addDays(start, offset);
    const current = observations.get(day) ?? empty;
    const intake = previous.complete ? previous.intake : null;
    const forecast = step(state, covariance, intake === null ? NaN : intake - previous.activity_burn,
                          current.weight === null ? NaN : current.weight, RHO);
    if (results.length) {
      let balances: [number, number] | null = null;
      if (intake !== null) {
        // Reported minus scale-implied balance for the same complete day.
        const reported = intake - tdeeOn(addDays(day, -1)) - previous.activity_burn;
        const implied = RHO * (state[0] - results[results.length - 1].slow);
        balances = [reported, implied];
      }
      feedback.push([balances, previous.weight !== null]);
      if (feedback.length > FEEDBACK_WINDOW) feedback.shift();
    }
    const pairs = feedback.map(([pair]) => pair).filter((p): p is [number, number] => p !== null);
    const weighIns = feedback.filter(([, seen]) => seen).length;
    let meanReported: number | null = null, meanImplied: number | null = null, fineTune: number | null = null;
    if (pairs.length >= MIN_TRACKED_DAYS && weighIns + Number(current.weight !== null) >= 2) {
      meanReported = fsum(pairs.map(([r]) => r)) / pairs.length;
      meanImplied = fsum(pairs.map(([, i]) => i)) / pairs.length;
      fineTune = fsum(pairs.map(([r, i]) => r - i)) / pairs.length;
    }
    let weighed: number | null = null;
    if (current.weight !== null) {
      firstWeight ??= offset;
      if (offset - firstWeight >= BALANCE_DAYS) {
        const earlier = results[results.length - BALANCE_DAYS];
        const fastChange = (state[0] - earlier.slow) + (state[1] - earlier.transient);
        weighed = fastChange * BALANCE_KCAL_PER_KG / BALANCE_DAYS;
      }
    }
    results.push({ day, slow: state[0], transient: state[1], maintenance: state[2], forecast, observed: current.weight,
                   tracked_days: pairs.length, weigh_ins: weighIns, fine_tune: fineTune, weighed_balance: weighed,
                   mean_reported_balance: meanReported, mean_implied_balance: meanImplied });
    previous = current;
  }
  return results;
}
