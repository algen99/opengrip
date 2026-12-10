// Performance series from the sessions: each first hold against the hold the curve expected (the
// session form), its daily rank (the performance gauge), and the smoothed trends of the measurements.
import { localDay } from "./days";
import type { Fitter } from "./fitter";
import { instantOf } from "./isodate";
import { fmean, fmeanWeighted, fixedText, shortText } from "./format";
import { duration, eligible, type Session } from "./session";
import { onboardingEnd } from "../training/onboarding";

/** A value on a day ("YYYY-MM-DD"); `instant` (seconds since the epoch) places it within the day. */
export type DayPoint = { day: string; value: number; detail?: string; instant?: number; css?: string };
export type DaySeries = { label: string; style: string; points: DayPoint[]; draw: "points" | "line" | "both" | "step" };

/** The fit's observation count at the end of the burn-in, or null during it. */
export function burnInFitCount(line: readonly Session[]): number | null {
  const end = onboardingEnd(line);
  return end === null ? null : line.slice(0, end).filter(eligible).length;
}

/** The percentage of the window's earlier values at or below this one (0 for a new low). */
export function dayRank(window: readonly number[], value: number): number {
  if (value === Math.min(...window)) return 0;
  return 100 * (window.filter((past) => past <= value).length - 1) / (window.length - 1);
}

const keep = <T>(list: T[], value: T, size: number) => { list.push(value); if (list.length > size) list.shift(); };

export type Trends = { ranked: [string, number][]; smoothed: [string, number][]; reads: [string, number][] };

/** The performance gauge: each training day's session scores averaged per hand, then per device; each device's score
 *  ranked within its last 30 days; the ranks averaged over the devices. The line is the three-day mean, rounded, and
 *  its companion the ten-day mean of the rounded values, rounded. Every device line past its burn-in, from its 10th
 *  counted session; days are local calendar days (the score's own rule). `devices`: only these (the devices set to
 *  FDP or FDS). `reads`: each day's score itself, in percent, averaged over the devices (the daily read of the session
 *  and season trends). */
export function performance(sessions: readonly Session[], fitter: Fitter, devices: ReadonlySet<string> | null = null): Trends {
  const groups = new Map<string, Session[]>();
  for (const s of sessions) {
    if (devices && !devices.has(s.gripper)) continue;
    const key = `${s.gripper}\u0000${s.side}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(s);
  }
  const daily = new Map<string, Map<string, Map<string, number[]>>>();
  for (const [key, group] of groups) {
    if (burnInFitCount(group) === null) continue;
    const [grip, side] = key.split("\u0000");
    for (const { session, count, before } of fitter.history(group)) {
      const expected = before ? before.hold(session.weight) : null;
      if (expected === null || expected <= 0 || count < 10) continue;
      const day = localDay(session.date_time);
      if (!daily.has(day)) daily.set(day, new Map());
      const grips = daily.get(day)!;
      if (!grips.has(grip)) grips.set(grip, new Map());
      const hands = grips.get(grip)!;
      if (!hands.has(side)) hands.set(side, []);
      hands.get(side)!.push((duration(session) - expected) / expected);
    }
  }
  return rankedTrend(daily);
}

/** The daily ranks of the devices' scores: day → device → hand → relative differences. */
export function rankedTrend(daily: Map<string, Map<string, Map<string, number[]>>>): Trends {
  const windows = new Map<string, number[]>();
  const recent: number[] = [], moving: number[] = [];
  const ranked: [string, number][] = [], smoothed: [string, number][] = [], reads: [string, number][] = [];
  for (const day of [...daily.keys()].sort()) {
    const ranks: number[] = [], scores: number[] = [];
    for (const [grip, hands] of daily.get(day)!) {
      const score = fmean([...hands.values()].map(fmean));
      scores.push(score);
      if (!windows.has(grip)) windows.set(grip, []);
      const window = windows.get(grip)!;
      keep(window, score, 30);
      ranks.push(dayRank(window, score));
    }
    keep(recent, fmean(ranks), 3);
    const value = Math.floor(fmean(recent) + 0.5);
    keep(moving, value, 10);
    ranked.push([day, value]);
    smoothed.push([day, Math.floor(fmean(moving) + 0.5)]);
    reads.push([day, 100 * fmean(scores)]);
  }
  return { ranked, smoothed, reads };
}

/** One line's session form: each first hold minus the hold the fit before it predicted, once the line has finished
 *  its burn-in. Placed at the session's local time. */
export function localShort(fitter: Fitter, group: readonly Session[]): DayPoint[] {
  const ready = burnInFitCount(group);
  if (ready === null) return [];
  const points: DayPoint[] = [];
  for (const { session, count, before } of fitter.history(group)) {
    const expected = before ? before.hold(session.weight) : null;
    if (expected === null || expected <= 0 || count < ready) continue;
    points.push({ day: localDay(session.date_time), value: duration(session) - expected, instant: instantOf(session.date_time) / 1e6,
                  detail: `Held ${shortText(duration(session))} s · expected ${fixedText(expected, 1)} s` });
  }
  return points;
}

/** decay^age as the C library's pow gives them (0.97 for 7 points, 0.98 for 15); JavaScript's ** may differ in the
 *  last bit. */
const DECAY: Record<string, readonly number[]> = {
  "0.97": [1.0, 0.97, 0.9409, 0.912673, 0.8852928099999999, 0.8587340256999999, 0.8329720049289998],
  "0.98": [1.0, 0.98, 0.9603999999999999, 0.9411919999999999, 0.9223681599999999, 0.9039207967999999, 0.8858423808639999, 0.8681255332467199, 0.8507630225817855, 0.8337477621301498, 0.8170728068875467, 0.8007313507497958, 0.7847167237347998, 0.7690223892601038, 0.7536419414749017],
};

/** The newest point weighs 1, each earlier one `decay` times the next, over the last `window` points. */
function weightedTrend(rows: readonly [string, number][], window: number, decay: number): [string, number][] {
  const recent: number[] = [];
  return rows.map(([stamp, value]) => {
    keep(recent, value, window);
    return [stamp, fmeanWeighted([...recent].reverse(), DECAY[String(decay)].slice(0, recent.length))];
  });
}

/** The trend of a measurement series: sustained max force per session, the ceiling and the capacity as daily means;
 *  7 points with decay 0.97, 15 points with decay 0.98 for the capacity. */
export function measurementTrend(raw: readonly DayPoint[], field: string): DayPoint[] {
  let observations: [string, number][];
  if (field === "personal_record") {
    observations = raw.map((p) => [p.day, p.value]);
  } else {
    const daily = new Map<string, number[]>();
    for (const p of raw) daily.set(p.day, [...(daily.get(p.day) ?? []), p.value]);
    observations = [...daily.keys()].sort().map((d) => [d, fmean(daily.get(d)!)]);
  }
  const [size, decay] = field === "total_auc" ? [15, 0.98] : [7, 0.97];
  return weightedTrend(observations, size, decay).map(([day, value]) => ({ day, value }));
}
