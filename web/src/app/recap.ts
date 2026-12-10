// The Recap: the performance gauge of every device and hand, then for one device its current values and
// one card per plot. Each time plot has a two-handle date slider; moving it redraws only that plot (recapPlot).
import { addDays, daysBetween, trainingDay } from "../data/days";
import type { Fit } from "../data/curve";
import type { Fitter } from "../data/fitter";
import { localShort, measurementTrend, performance, burnInFitCount, type DayPoint, type DaySeries, type Trends } from "../data/performance";
import { withCommas, fixedText, shortText, roundTo, compensatedSum } from "../data/format";
import { eligible, LB_PER_KG, type Session } from "../data/session";
import { CAPACITY_START, deviceTotals, onboardingEnd as onboardingEndOf, onboardingFit, TRAINING_MINIMUM } from "../training/onboarding";
import { handLabel, title, ZONES } from "../training/zones";
import { calendarChart, forceHandsChart, handObservations, progressChart, ticks } from "../ui/charts";

type Query = Record<string, string | undefined>;
const ZONE_BOUNDS = [48, 82, 129, 180, Infinity];

/** Windowed plots: key → card id, title, history field. */
export const WINDOWED: Record<string, [card: string, title: string, field: string]> = {
  capacity: ["capacity-history", "Integrated performance", "total_auc"],
  cmf: ["cmf-history", "Sustained max force", "personal_record"],
  ceiling: ["ceiling-history", "Cruise endurance load", "lactate_threshold"],
  short: ["short-term", "Session form", ""],
  combined: ["combined", "Performance gauge", ""],
  session: ["session-trend", "Session trend", ""],
  season: ["season-trend", "Season trend", ""],
};
/** The muscles whose devices have the performance gauge and the trends, together. */
export const GAUGED = ["FDP", "FDS"];
export const INFO: Record<string, string> = {
  combined: "Are you recovered? Each training day is ranked against your own last 30 days (0 your worst, 100 your " +
    "best, every FDP and FDS device together). It is relative, so it cannot show long-term gains: Integrated " +
    "performance does that. High means you are fresh, a long dip means you are not recovering. Purple " +
    "moves day to day; orange is the smoothed trend.",
  "force-curve": "The model behind every number. This curve tells you how long you can hold any load, and everything " +
    "here comes from it: Integrated performance, Sustained max force, Cruise endurance load, even " +
    "your prescribed loads. Dots are your sessions, newest boldest; hollow dots do not count toward " +
    "the curve. Curve moving right means you got stronger.",
  cmf: "The heaviest load you can genuinely sustain, read from the top of your curve. It sits below a true one-rep " +
    "max and cannot be gamed by a single lucky pull. It reacts quickly, so look here to spot daily ups and " +
    "downs and fatigue. Trust the line, not single dots.",
  ceiling: "The load you can cruise on for 4 minutes: your endurance engine. It moves more slowly than Sustained " +
    "max force; a rising line means more staying power.",
  capacity: "The core metric. If it is rising, you are progressing. It is your whole force curve integrated over " +
    "hold time (load × seconds): power, strength and endurance in one number, and the name of the game " +
    "is to make it rise. It reacts to long-term fatigue: a sagging line can mean you are in a recovery hole.",
  session: "Daily read against your recent normal, every FDP and FDS device together. A day's read is how your first " +
    "holds went against what your curve expected, in percent (above zero you beat it). Dots are the days, green at or " +
    "above your recent normal, red below it; the line is the middle of the last 3 training days. Your recent normal is " +
    "the middle day of the 30 days up to the last date shown (the median, so one outstanding day does not move it); " +
    "the band holds the middle half of those days. A day beyond the scale is drawn hollow on its edge.",
  season: "The month against your 3-month normal, every FDP and FDS device together. The line is the middle daily read " +
    "of the 30 days up to each day, once a month of training is behind it; your 3-month normal is the middle of the 90 " +
    "days up to the last date shown (medians, so one outstanding day does not move them). Dots are the days, green at " +
    "or above it, red below it.",
  short: "How each session went against what your curve predicted. Above zero you beat it; below zero you fell " +
    "short. Several sessions below zero in a row can mean you are tired.",
};

export const sideName = (side: string) => (side === "both" ? "Both hands" : title(side));
const handLegend = (markers: boolean, sides: readonly string[]): [string, string, boolean][] => sides.map((s) => [sideName(s), s, markers]);

/** A two-handle date slider over a card's days: offsets in days from the first. */
export type Rail = { key: string; first: string; span: number; lo: number; hi: number };
export type Plotted = { plot: string; rail: Rail | null; badge: string };

/** The card's chosen dates (<key>_from, <key>_to), within its data; by default from `start` (else the first day) to
 *  the newest. */
function timeWindow(query: Query, key: string, days: readonly string[], start: string | null = null): [string, string] {
  const first = days.reduce((a, b) => (b < a ? b : a)), last = days.reduce((a, b) => (b > a ? b : a));
  const clamp = (d: string) => (d > last ? last : d < first ? first : d);
  const read = (name: string, fallback: string) => {
    const text = query[`${key}_${name}`] ?? "";
    const valid = /^\d{4}-\d{2}-\d{2}$/.test(text) && addDays(text, 0) === text;
    return valid ? clamp(text) : fallback;
  };
  const from = read("from", clamp(start ?? first)), to = read("to", last);
  return from <= to ? [from, to] : [to, from];
}

function timeRail(key: string, days: readonly string[], window: [string, string]): Rail | null {
  const first = days.reduce((a, b) => (b < a ? b : a)), last = days.reduce((a, b) => (b > a ? b : a));
  const span = daysBetween(first, last);
  return span < 1 ? null : { key, first, span, lo: daysBetween(first, window[0]), hi: daysBetween(first, window[1]) };
}

const within = (points: readonly DayPoint[], [from, to]: [string, string]) => points.filter((p) => from <= p.day && p.day <= to);

/** The curve drawn every 2 s from 0 to 320 s, where its load is above zero. */
export function forceTrace(fit: Fit | null): [number, number][] {
  const out: [number, number][] = [];
  for (let t = 0; t <= 320; t += 2) {
    const w = fit ? fit.loadAt(t) : null;
    if (w !== null && w > 0) out.push([t, w]);
  }
  return out;
}

/** The trend's change between the window's ends, per hand and both together, in percent. */
function changeBadge(series: readonly DaySeries[], sides: readonly string[]): string {
  const trends = new Map(series.filter((l) => l.draw === "line").map((l) => [l.style, l.points]));
  const selections = sides.map((s) => [s]);
  if (sides.length > 1) selections.push([...sides]);
  const labels = selections.map((selected) => {
    let label = "—", tone = "";
    if (selected.every((s) => (trends.get(s)?.length ?? 0) >= 2)) {
      const start = compensatedSum(selected.map((s) => trends.get(s)![0].value));
      const end = compensatedSum(selected.map((s) => trends.get(s)![trends.get(s)!.length - 1].value));
      if (start > 0) {
        const change = roundTo(100 * (end - start) / start, 1);
        label = change ? `${change > 0 ? "+" : ""}${fixedText(change, 1)}%` : "0.0%";
        tone = change > 0 ? " over" : change < 0 ? " under" : "";
      }
    }
    return `<span class="change-${selected.join("-")}${tone}">${label}</span>`;
  });
  return '<output class="metric-change" aria-label="Change over selected dates">' + labels.join("") + "</output>";
}

export const fmtLoad = (load: number | null, unit: string): string =>
  load === null ? "—" : `${fixedText(load / (unit === "kg" ? LB_PER_KG : 1), 1)} ${unit}`;
/** Curve area stored in lb·s, in the page's unit, written with thousands commas. */
export const energy = (value: number | null, unit: string): string =>
  value === null ? "—" : withCommas(unit === "kg" ? value / LB_PER_KG : value, 0);

/** Sustained max force, cruise endurance load, integrated performance and the curve's trace (the two loads once the
 *  hand has finished its burn-in). */
export function currentValues(fit: Fit | null, group: readonly Session[], unit: string, hatched: boolean): [string, string, string, [number, number][]] {
  const capacity = fit && group.filter(eligible).length >= CAPACITY_START ? fit.capacity : null;
  return [fmtLoad(fit && hatched ? fit.cmf : null, unit), fmtLoad(fit && hatched ? fit.ceiling : null, unit), energy(capacity, unit), forceTrace(fit)];
}

/** The curve's load (lb) for a hold time, by linear interpolation of its trace. */
function loadAt(trace: readonly [number, number][], seconds: number): number | null {
  for (let i = 0; i + 1 < trace.length; i++) {
    const [t0, w0] = trace[i], [t1, w1] = trace[i + 1];
    if (t0 <= seconds && seconds <= t1) return w0 + (w1 - w0) * (seconds - t0) / (t1 - t0);
  }
  return null;
}

/** The Launcher's pop-down for one hand: its force curve with all its points and a strip per zone of the loads the
 *  curve predicts for the zone's holds; the stylesheet shows the picked slice's. */
export function zoneCurves(fitter: Fitter, sessions: readonly Session[], gripper: string, side: string, unit: string): string {
  const line = sessions.filter((s) => s.gripper === gripper && s.side === side);
  const trace = currentValues(fitter.fit(line) ?? onboardingFit(line), line, unit, false)[3];
  const bands: [number | null, number | null, string][] = [];
  let captions = "";
  ZONES.forEach(({ slug, title: name }, i) => {
    const low = i ? ZONE_BOUNDS[i - 1] : TRAINING_MINIMUM, high = ZONE_BOUNDS[i];
    const light = high === Infinity ? null : loadAt(trace, high), heavy = loadAt(trace, low);
    const holds = high !== Infinity ? `${shortText(low)}–${shortText(high)} s` : `${shortText(low)} s and longer`;
    if (heavy) bands.push([light, heavy, slug]);
    captions += `<span class="${slug}">${handLabel(side)} · ${name} <small>holds of ${holds}</small></span>`;
  });
  const chart = forceHandsChart(`${title(gripper)} ${handLabel(side).toLowerCase()} force curve`, unit,
                                { [side]: [trace, handObservations(line)] }, [], bands, true);
  return `<figure class="pick-curve" data-side="${side}"><figcaption>${captions}</figcaption>${chart}</figure>`;
}

let gauge: { sessions: readonly Session[]; fitter: Fitter; devices: string; trends: Trends } | null = null;

/** The median: the 0.5-quantile below. */
const median = (values: readonly number[]) => quantile([...values].sort((a, b) => a - b), 0.5);
/** The p-quantile by linear interpolation between order statistics (numpy's default, "type 7"). */
function quantile(sorted: readonly number[], p: number): number {
  const h = (sorted.length - 1) * p, lo = Math.floor(h);
  return lo + 1 < sorted.length ? sorted[lo] + (h - lo) * (sorted[lo + 1] - sorted[lo]) : sorted[lo];
}
/** The reads of the days from `days - 1` days before `end` through `end`. */
const lastDays = (reads: readonly [string, number][], end: string, days: number) =>
  reads.filter(([day]) => addDays(end, 1 - days) <= day && day <= end).map(([, v]) => v);

/** One device's Recap data, shared by the page and the plots its sliders redraw. */
export class Metrics {
  readonly every: Record<string, Session[]>;
  readonly burnIn: Record<string, number | null>;
  private trendsKept: Trends | null = null;

  /** `gauged`: the devices set to FDP or FDS (the gauge and the trends take them together). */
  constructor(private fitter: Fitter, private sessions: readonly Session[], private gripper: string, private unit: string,
              private query: Query, readonly sides: readonly string[], readonly gauged: ReadonlySet<string> = new Set()) {
    this.every = Object.fromEntries(sides.map((side) => [side, sessions.filter((s) => s.gripper === gripper && s.side === side)]));
    this.burnIn = Object.fromEntries(sides.map((side) => [side, burnInFitCount(this.every[side])]));
  }

  private get trends() {
    if (!this.trendsKept) {
      // Every device's gauge, kept while the sessions stay the same (the store gives the same list until a change).
      const devices = [...this.gauged].sort().join("\u0000");
      if (gauge?.sessions !== this.sessions || gauge.fitter !== this.fitter || gauge.devices !== devices) {
        gauge = { sessions: this.sessions, fitter: this.fitter, devices, trends: performance(this.sessions, this.fitter, this.gauged) };
      }
      this.trendsKept = gauge.trends;
    }
    return this.trendsKept;
  }

  /** Measurements (points) with their weighted trend (line): the fit's value after each session. */
  private historySeries(side: string, field: string, attr: "cmf" | "ceiling" | "capacity"): DaySeries[] {
    const scale = this.unit === "kg" ? LB_PER_KG : 1;
    const least = attr === "capacity" ? CAPACITY_START : this.burnIn[side];
    const raw: DayPoint[] = [];
    for (const { session, count, after } of this.fitter.history(this.every[side])) {
      const value = after ? after[attr] : null;
      if (after && least !== null && count >= least && value !== null) raw.push({ day: trainingDay(session.date_time), value: value / scale });
    }
    return [{ label: `${sideName(side)} local estimates`, style: side, points: raw, draw: "points" },
            { label: `${sideName(side)} trend`, style: side, points: measurementTrend(raw, field), draw: "line" }];
  }

  /** One hand's comparator: its fitted curve through each of two chosen dates. */
  comparisonHand(side: string): Plotted {
    const group = this.every[side].filter((s) => eligible(s) || this.fitter.isProbe(s));
    const days = [...new Set(group.map((s) => trainingDay(s.date_time)))].sort();
    const traceOn = (day: string) => {
      const history = group.filter((s) => trainingDay(s.date_time) <= day);
      return forceTrace(this.fitter.fit(history) ?? onboardingFit(history));
    };
    const first = days.find((day) => traceOn(day).length);
    if (first === undefined) return { plot: '<p class="empty">No force curves yet.</p>', rail: null, badge: "" };
    const bounds = [first, days[days.length - 1]];
    const key = `comparison_${side}`;
    const windowKey = this.query[`${key}_from`] !== undefined || this.query[`${key}_to`] !== undefined ? key : "comparison";
    const window = timeWindow(this.query, windowKey, bounds);
    const curves: Record<string, [[number, number][], []]> = {};
    const legend: [string, string, boolean][] = [];
    (["start", "end"] as const).forEach((role, i) => {
      const trace = traceOn(window[i]);
      if (trace.length) {
        curves[role] = [trace, []];
        const [y, m, d] = window[i].split("-");
        legend.push([`${title(role)} ${d}/${m}/${y.slice(2)}`, role, false]);
      }
    });
    return { plot: forceHandsChart(`${sideName(side)} force curves`, this.unit, curves, legend, [], true), rail: timeRail(key, bounds, window), badge: "" };
  }

  /** The plot, date slider and change badge of a windowed card. */
  plot(key: string): Plotted {
    const [, cardTitle, field] = WINDOWED[key];
    const name = title(this.gripper);
    let series: DaySeries[], empty: string;
    if (key === "session" || key === "season") return this.trendPlot(key);
    if (key === "combined") {
      series = [{ label: "Daily", style: "rank", points: this.trends.ranked.map(([day, value]) => ({ day, value })), draw: "line" },
                { label: "Smoothed", style: "moving", points: this.trends.smoothed.map(([day, value]) => ({ day, value })), draw: "line" }];
      empty = "The performance gauge appears after burn-in.";
    } else if (key === "short") {
      series = this.sides.map((side) => ({ label: handLabel(side), style: side, points: localShort(this.fitter, this.every[side]), draw: "line" as const }));
      empty = "No session form on this device yet.";
    } else {
      series = this.sides.flatMap((side) => this.historySeries(side, field, key as "cmf" | "ceiling" | "capacity"));
      empty = "No measurements on this device yet.";
    }
    const days = series.flatMap((line) => line.points.map((p) => p.day));
    if (!days.length) return { plot: `<p class="empty">${empty}</p>`, rail: null, badge: field ? changeBadge([], this.sides) : "" };
    // Every plot opens on its whole range, except the gauge, which opens after the burn-in.
    let start: string | null = null;
    if (key === "combined") {
      const lines = new Map<string, Session[]>();
      for (const s of this.sessions) {
        if (this.gauged.has(s.gripper)) lines.set(`${s.gripper}\u0000${s.side}`, [...(lines.get(`${s.gripper}\u0000${s.side}`) ?? []), s]);
      }
      const starts = [...lines.values()].flatMap((line) => {
        const end = onboardingEndOf(line);
        return end !== null && end < line.length ? [trainingDay(line[end].date_time)] : [];
      });
      start = starts.length ? starts.sort()[0] : null;
    }
    const window = timeWindow(this.query, key, days, start);
    const shown = series.map((line) => ({ ...line, points: within(line.points, window) }));
    let plot: string, badge = "";
    if (key === "combined") {
      plot = calendarChart(cardTitle, "", shown, window[0], window[1], [0, 20, 40, 60, 80, 100],
                           shown.filter((s) => s.points.length).map((s) => [s.label, s.style, false] as [string, string, boolean]), "", 50);
    } else if (key === "short") {
      // The scale fits the holds shown, with zero.
      const values = shown.flatMap((l) => l.points).map((p) => p.value);
      // The scale ends a twentieth past the holds (and zero), not at the next whole step.
      const [lo, hi] = [Math.min(0, ...values), Math.max(0, ...values)];
      const pad = Math.max(1, (hi - lo) * 0.05);
      const span: [number, number] = [lo - pad, hi + pad];
      const levels = rangeLevels(lo, hi);
      plot = calendarChart(`${name} session form`, "Hold difference (s)", shown, window[0], window[1], levels, handLegend(false, this.sides), "s",
                           null, null, span);
    } else {
      badge = changeBadge(shown, this.sides);
      const unit = key === "capacity" ? `${this.unit}·s` : this.unit;
      plot = progressChart(`${name} ${cardTitle}`, unit, shown, handLegend(series.some((l) => l.draw === "points"), this.sides), unit);
    }
    return { plot, rail: timeRail(key, days, window), badge };
  }

  /** Session trend (the daily read against your recent normal) and season trend (the month against the 3-month
   *  average), from the gauge's daily reads. */
  private trendPlot(key: "session" | "season"): Plotted {
    const reads = this.trends.reads;
    if (!reads.length) return { plot: '<p class="empty">The trends appear after burn-in.</p>', rail: null, badge: "" };
    const days = reads.map(([day]) => day);
    const window = timeWindow(this.query, key, days);
    const { line, reference, band, dots } = trendLines(reads, key, window[1]);
    // The scale holds the middle 90% of the days shown, the line and the reference; a day beyond it is drawn hollow on
    // its edge (a hold several times the expected one would otherwise flatten every other day).
    const days90 = within(dots, window).map((p) => p.value).sort((a, b) => a - b);
    const kept = [...(days90.length ? [quantile(days90, 0.05), quantile(days90, 0.95)] : []), reference, ...(band ?? []), ...within(line, window).map((p) => p.value)];
    const levels = rangeLevels(Math.min(0, ...kept), Math.max(0, ...kept));
    const [bottom, top] = [levels[0], levels[levels.length - 1]];
    const edged = within(dots, window).map((p) => (p.value > top ? { ...p, value: top, css: `${p.css} beyond` }
      : p.value < bottom ? { ...p, value: bottom, css: `${p.css} beyond` } : p));
    const shown: DaySeries[] = [{ label: "Days", style: "reads", points: edged, draw: "points" },
                                { label: key === "session" ? "Last 3 days" : "Month", style: `trend-${key}`, points: within(line, window), draw: key === "session" ? "step" : "line" }];
    const name = key === "session" ? "Session trend: daily read against your recent normal" : "Season trend: month against your 3-month normal";
    const legend: [string, string, boolean][] = [[key === "session" ? "Last 3 days" : "Month", `trend-${key}`, false],
                                                 ["At or above", "above", true], ["Below", "below", true]];
    const plot = calendarChart(name, "Daily read (%)", shown, window[0], window[1], levels, legend, "%", reference,
                               { label: key === "session" ? "your recent normal" : "your 3-month normal", band });
    return { plot, rail: timeRail(key, days, window), badge: "" };
  }
}


/** Round levels from below `lo` to above `hi`, about six steps, padded by a twentieth of the span. */
function rangeLevels(lo: number, hi: number): number[] {
  const pad = Math.max(1, (hi - lo) * 0.05);
  const [bottom, top] = [lo - pad, hi + pad];
  const step = ticks(top - bottom, 6)[1];
  const levels: number[] = [];
  for (let i = Math.floor(bottom / step); i <= Math.ceil(top / step); i++) levels.push(i * step);
  return levels;
}

/** The trend cards' numbers from the daily reads (day, percent), as of the last date shown (`end`). Medians, so one
 *  outstanding day (a hold several times the expected one) does not move them:
 *  - session: the line is the median of the last 3 training days' reads; the reference ("your recent normal") the
 *    median of the reads of the 30 days up to `end`, with the band from their first to their third quartile;
 *  - season: the line is the median of the reads of the 30 days up to each day, from the day 30 days after the first;
 *    the reference ("your 3-month normal") the median of the reads of the 90 days up to `end`.
 *  Each day's dot is "above" (at or above the reference) or "below". */
export function trendLines(reads: readonly [string, number][], key: "session" | "season", end: string):
    { line: DayPoint[]; reference: number; band?: [number, number]; dots: DayPoint[] } {
  let line: DayPoint[], reference: number, band: [number, number] | undefined;
  if (key === "session") {
    line = reads.map(([day], i) => ({ day, value: median(reads.slice(Math.max(0, i - 2), i + 1).map(([, v]) => v)) }));
    const recent = [...lastDays(reads, end, 30)].sort((a, b) => a - b);
    reference = median(recent.length ? recent : reads.map(([, v]) => v));
    band = recent.length ? [quantile(recent, 0.25), quantile(recent, 0.75)] : undefined;
  } else {
    const from = addDays(reads[0][0], 29);
    line = reads.filter(([day]) => day >= from).map(([day]) => ({ day, value: median(lastDays(reads, day, 30)) }));
    const quarter = lastDays(reads, end, 90);
    reference = median(quarter.length ? quarter : reads.map(([, v]) => v));
  }
  const dots = reads.map(([day, value]): DayPoint => ({ day, value, css: value >= reference ? "above" : "below" }));
  return { line, reference, band, dots };
}

export type HandCard = { id: string; title: string; about: string; plot: string; rail: Rail | null; badge: string };
export type RecapPage = {
  kind: "recap"; gripper: string; unit: string; sides: string[];
  combined: Plotted | null; trends: HandCard[]; totals: { first: string; counts: Record<string, number>; values: { name: string; units: string; values: Record<string, string> }[] };
  cards: HandCard[]; comparison: (Plotted & { side: string })[];
};

/** The Recap of a device. */
export function recapPage(fitter: Fitter, sessions: readonly Session[], gripper: string, unit: string, query: Query,
                          sides: readonly string[], gauged: ReadonlySet<string> = new Set(), trends = true): Omit<RecapPage, "kind"> {
  const metrics = new Metrics(fitter, sessions, gripper, unit, query, sides, gauged);
  const withGauge = gauged.has(gripper); // a device set to FDP or FDS
  const values = Object.fromEntries(sides.map((side) =>
    [side, currentValues(fitter.fit(metrics.every[side]), metrics.every[side], unit, metrics.burnIn[side] !== null)]));
  const { since, counts } = deviceTotals(sessions, gripper, sides);
  const pair = (name: string, units: string, index: 0 | 1 | 2) =>
    ({ name, units, values: Object.fromEntries(sides.map((side) => [side, values[side][index].replace(new RegExp(` ${unit}$`), "")])) });
  const windowed = (key: string): HandCard => ({ id: WINDOWED[key][0], title: WINDOWED[key][1], about: INFO[key], ...metrics.plot(key) });
  const hands = Object.fromEntries(sides.map((side) => [side, [values[side][3], handObservations(metrics.every[side])]])) as never;
  const force: HandCard = { id: "force-curve", title: "Force curve", about: INFO["force-curve"], rail: null, badge: "",
    plot: forceHandsChart(`${title(gripper)} force curve`, unit, hands, handLegend(true, sides), [], true) };
  return {
    gripper, unit, sides: [...sides], combined: withGauge ? metrics.plot("combined") : null,
    trends: withGauge && trends ? [windowed("session"), windowed("season")] : [],
    totals: { first: since ? `${since.slice(8, 10)}/${since.slice(5, 7)}/${since.slice(0, 4)}` : "—", counts,
              values: [pair(WINDOWED.capacity[1], `${unit}·s`, 2), pair(WINDOWED.cmf[1], unit, 0), pair(WINDOWED.ceiling[1], unit, 1)] },
    cards: [windowed("capacity"), force, windowed("cmf"), windowed("ceiling"), windowed("short")],
    comparison: sides.map((side) => ({ side, ...metrics.comparisonHand(side) })),
  };
}

/** The /metrics/plot fragment: one card's plot for the window in the query. */
export function recapPlot(fitter: Fitter, sessions: readonly Session[], gripper: string, unit: string, query: Query,
                          sides: readonly string[], gauged: ReadonlySet<string> = new Set()): Plotted {
  const key = query.card ?? "";
  const metrics = new Metrics(fitter, sessions, gripper, unit, query, sides, gauged);
  if (key.startsWith("comparison_") && sides.includes(key.slice("comparison_".length))) return metrics.comparisonHand(key.slice("comparison_".length));
  if (key in WINDOWED) return metrics.plot(key);
  throw new Error("Choose a Metrics plot.");
}

