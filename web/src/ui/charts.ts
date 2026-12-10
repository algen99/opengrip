// The charts, drawn as SVG text (numbers as src/data/format.ts writes them), without hover titles.
import { escapeHtml } from "./html";
import { addDays, dayText, daysBetween } from "../data/days";
import { RECENCY } from "../data/fitter";
import type { DayPoint, DaySeries } from "../data/performance";
import { floatText, fixedText, shortText, roundEven } from "../data/format";
import { duration, eligible, LB_PER_KG, type Session } from "../data/session";
import { WINDOW } from "../lib/fit";

/** A figure's coordinates: the viewBox, the plot rectangle in it, the text scale relative to the wide figure, a name
 *  that keeps a second drawing's element ids apart, and units as marks instead of axis titles. Integer fields are
 *  written as integers, float ones (`floats`) as floatText writes them ("0.63", "80.0"). */
export type Box = { width: number; height: number; left: number; right: number; top: number; bottom: number;
                    text: number; name: string; marks: boolean; frameTop?: number };
/** The top of the frame: above the plotted area when the y numbers stand inside it (room for the top number). */
const frameTop = (b: Box) => b.frameTop ?? b.top;

const box = (width: number, height: number, left: number, right: number, top: number, bottom: number,
             extra: Partial<Box> = {}): Box => ({ width, height, left, right, top, bottom, text: 1, name: "", marks: false, ...extra });

export const WIDE = box(900, 390, 80, 877, 18, 330);
export const WIDE_MARKS = box(900, 390, 80, 885, 30, 356, { marks: true });
export const PHONE = box(360, 250, 30, 355, 18, 231, { text: 0.63, name: "phone", marks: true });
export const PHONE_BARE = box(360, 245, 27, 355, 7, 226, { text: 0.63, name: "phone", marks: true });
const CLEARANCE = 0.035;

/** A whole number as written (box edges, tick counts): "80". */
const int = (n: number) => String(n);
/** A float as written, always with a decimal: "80.0", "0.63". */
const flt = (x: number) => floatText(x);

export const inset = (fraction: number) => CLEARANCE + (1 - 2 * CLEARANCE) * fraction;

export function ticks(upper: number, count = 7, factors: readonly number[] = [1, 2, 2.5, 5, 10]): number[] {
  const raw = upper / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = factors.map((f) => f * magnitude).find((s) => s >= raw)!;
  return Array.from({ length: Math.ceil(upper / step) + 1 }, (_, i) => step * i);
}

/** The y numbers as written, and the power of ten factored out of them (0 below 1000). */
export function yLabels(values: readonly number[]): [string[], number] {
  const top = Math.max(0, ...values.map(Math.abs));
  const exponent = top >= 1000 ? Math.floor(Math.log10(top)) : 0;
  const scale = 10 ** exponent;
  const steps = values.slice(1).map((b, i) => Math.abs(b - values[i])).filter((_, i) => values[i + 1] !== values[i]);
  const step = (steps.length ? Math.min(...steps) : 1) / scale;
  let decimals = 6;
  for (let d = 0; d < 6; d++) {
    if (Math.abs(step * 10 ** d - Math.round(step * 10 ** d)) < 1e-6) { decimals = d; break; }
  }
  return [values.map((v) => fixedText(v / scale, decimals)), exponent];
}

/** A figure with marks writes its y numbers inside the plot, smaller, each standing on its tick at the left edge, so the
 *  plot reaches nearly to the figure's left edge. */
const numbersInside = (b: Box) => b.marks;

/** A figure with marks keeps on the left just the room its y numbers need (none when they stand inside the plot). */
export function fitLeft(b: Box, values: readonly number[]): Box {
  if (!b.marks) return b;
  if (numbersInside(b)) return { ...b, left: Math.max(3, Math.round(5 * b.text)), frameTop: b.top, top: b.top + Math.round(20 * b.text) };
  const widest = Math.max(1, ...yLabels(values)[0].map((t) => t.length));
  return { ...b, left: Math.round(4 + (widest * 11.6 + 11) * b.text) };
}

export function frame(label: string, grid: string, data: string, horizontal: string, vertical: string, b: Box = WIDE,
                      units: [string, string] = ["", ""], css = "chart"): string {
  const clip = escapeHtml((b.name ? `${b.name}-` : "") + "clip-" + label.replaceAll(" ", "-"));
  const titles = b.marks
    ? `<text class="axis-unit" x="${int(b.left + 2)}" y="${fixedText(frameTop(b) - 6 * b.text, 1)}">${escapeHtml(units[1])}</text>`
    : `<text class="axis-title" text-anchor="middle" x="${flt((b.left + b.right) / 2)}" y="383">${escapeHtml(horizontal)}</text>` +
      `<text class="axis-title" text-anchor="middle" transform="translate(17 ${flt((b.top + b.bottom) / 2)}) rotate(-90)">` +
      `${escapeHtml(vertical)}</text>`;
  return `<svg class="${css}" role="img" aria-label="${escapeHtml(label)}" viewBox="0 0 ${int(b.width)} ${int(b.height)}">\n        \n        <defs><clipPath id="${clip}">
        <rect x="${int(b.left - 5)}" y="${int(frameTop(b) - 5)}" width="${int(b.right - b.left + 10)}" height="${int(b.bottom - frameTop(b) + 10)}"/>
        </clipPath></defs>
        ${grid}<rect class="plot-frame" x="${int(b.left)}" y="${int(frameTop(b))}" width="${int(b.right - b.left)}" height="${int(b.bottom - frameTop(b))}"/>
        <g clip-path="url(#${clip})">${data}</g>
        ${titles}
        </svg>`;
}

export function yGrid(values: readonly number[], y: (v: number) => number, b: Box = WIDE): string {
  const [labels, exponent] = yLabels(values);
  const k = b.text;
  // Inside the plot: each number stands just above its tick (a tick as long as the x ticks).
  let grid = numbersInside(b) ? values.map((v, i) =>
    `<path class="tick-mark" d="M${int(b.left)} ${fixedText(y(v), 2)}h${shortText(8 * k)}M${int(b.right)} ${fixedText(y(v), 2)}h${shortText(-8 * k)}"/>` +
    `<text class="tick y-inside" x="${fixedText(b.left + 3 * k, 2)}" y="${fixedText(y(v) - 4 * k, 2)}">${labels[i]}</text>`).join("") : values.map((v, i) =>
    `<path class="tick-mark" d="M${int(b.left)} ${fixedText(y(v), 2)}h${shortText(8 * k)}M${int(b.right)} ${fixedText(y(v), 2)}h${shortText(-8 * k)}"/>` +
    `<text class="tick" x="${shortText(b.left - 11 * k)}" y="${fixedText(y(v) + 6 * k, 2)}" text-anchor="end">${labels[i]}</text>`).join("");
  if (exponent) {
    const [x, anchor] = b.marks ? [b.right, "end"] : [b.left, "start"];
    grid += `<text class="tick axis-factor" x="${int(x)}" y="${fixedText(frameTop(b) - 6 * k, 1)}" text-anchor="${anchor}">×10` +
            `<tspan dy="${fixedText(-8 * k, 1)}" font-size="75%">${exponent}</tspan></text>`;
  }
  return grid;
}

/** A legend on the plot background, in the corner covering the fewest data points (top right, top left, …). */
export function legendBox(entries: readonly [label: string, css: string, marker: boolean][],
                          occupied: readonly [number, number][], b: Box = WIDE): string {
  if (!entries.length) return "";
  const k = b.text;
  const row = 27 * k, pad = 10 * k, sample = 34 * k;
  const width = pad + sample + 9 * k + 10.5 * k * Math.max(...entries.map(([label]) => label.length)) + pad;
  const height = pad + row * entries.length + pad - 6 * k;
  const corners: [number, number][] = [[b.right - 10 * k - width, b.top + 10 * k], [b.left + 10 * k, b.top + 10 * k],
    [b.right - 10 * k - width, b.bottom - 10 * k - height], [b.left + 10 * k, b.bottom - 10 * k - height]];
  const covered = ([x0, y0]: [number, number]) =>
    occupied.filter(([x, y]) => x0 - 8 <= x && x <= x0 + width + 8 && y0 - 8 <= y && y <= y0 + height + 8).length;
  let [x0, y0] = corners[0];
  for (const corner of corners) if (covered(corner) < covered([x0, y0])) [x0, y0] = corner;
  let body = "";
  entries.forEach(([label, css, marker], i) => {
    const cy = y0 + pad + row * i + 9 * k;
    const dot = marker ? `<circle class="legend-dot" cx="${fixedText(x0 + pad + sample / 2, 1)}" cy="${fixedText(cy, 1)}" r="${shortText(5 * k)}"/>` : "";
    body += `<g class="legend-entry ${css}"><path class="legend-sample" d="M${fixedText(x0 + pad, 1)} ${fixedText(cy, 1)}h${shortText(sample)}"/>${dot}` +
            `<text class="legend-text" x="${fixedText(x0 + pad + sample + 9 * k, 1)}" y="${fixedText(cy + 6 * k, 1)}">${escapeHtml(label)}</text></g>`;
  });
  return `<g class="plot-legend">${body}</g>`;
}

/** A label at the right edge ends there; a phone figure also keeps long labels inside both edges. */
function tickAnchor(x: number, label: string, b: Box): string {
  if (x > b.right - 5) return "end";
  if (b.name) {
    const half = label.length * 11.5 * b.text / 2;
    if (x + half > b.width - 2) return "end";
    if (x - half < 2) return "start";
  }
  return "middle";
}

export function xTick(x: number, label: string, b: Box = WIDE, unit = ""): string {
  label = unit ? `${label} ${unit}` : label;
  const k = b.text;
  return `<path class="tick-mark" d="M${fixedText(x, 2)} ${int(b.bottom)}v${shortText(-8 * k)}M${fixedText(x, 2)} ${int(frameTop(b))}v${shortText(8 * k)}"/>` +
         `<text class="tick" x="${fixedText(x, 2)}" y="${fixedText(b.bottom + 26 * k, 2)}" text-anchor="${tickAnchor(x, label, b)}">` +
         `${escapeHtml(label)}</text>`;
}

/** The monotone Hermite interpolation Chart.js uses (helpers.curve.ts, splineCurveMonotone): no artificial peak
 *  between observations. */
export function monotonePath(points: readonly [number, number][]): string {
  if (!points.length) return "";
  const path = [`M${fixedText(points[0][0], 2)},${fixedText(points[0][1], 2)}`];
  if (points.length === 1) return path[0];
  const spans = points.slice(1).map(([x2, y2], i) => [x2 - points[i][0], y2 - points[i][1]] as const);
  const slopes = spans.map(([dx, dy]) => (dx ? dy / dx : 0));
  const tangent = [slopes[0], ...slopes.slice(1).map((b, i) => (slopes[i] * b > 0 ? (slopes[i] + b) / 2 : 0)), slopes[slopes.length - 1]];
  slopes.forEach((slope, i) => {
    if (!slope) {
      tangent[i] = tangent[i + 1] = 0;
    } else {
      const norm = Math.hypot(tangent[i] / slope, tangent[i + 1] / slope);
      if (norm > 3) {
        tangent[i] *= 3 / norm;
        tangent[i + 1] *= 3 / norm;
      }
    }
  });
  for (let i = 0; i < points.length - 1; i++) {
    const [x, y] = points[i], [x2, y2] = points[i + 1];
    const dx = spans[i][0] / 3;
    path.push(`C${fixedText(x + dx, 2)},${fixedText(y + dx * tangent[i], 2)} ${fixedText(x2 - dx, 2)},${fixedText(y2 - dx * tangent[i + 1], 2)} ` +
              `${fixedText(x2, 2)},${fixedText(y2, 2)}`);
  }
  return path.join(" ");
}

export type Goal = [label: string, seconds: number, css: string];

/** Forecast (and actual) hold per rep. `goals` are first-hold goals drawn at rep 1; `fromFirst`:
 *  the follow-up forecasts start at the actual first hold; `phone`: drawn twice, wide and for a phone. */
export function repChart(reps: number, targets: readonly number[], holds: readonly number[], label = "Repetition times",
                         options: { zone?: number; legend?: boolean; goals?: readonly Goal[]; fromFirst?: boolean; phone?: boolean } = {}): string {
  const { zone = 3, legend = false, goals = [], fromFirst = false, phone = false } = options;
  const upper = Math.max(0, 0, ...targets, ...holds, ...goals.map(([, s]) => s));
  if (!upper) return "";
  const yValues = ticks(upper * (goals.length ? 1.06 : 1), 10);

  const draw = (start: Box, css: string): string => {
    const b = fitLeft(start, yValues);
    const x = (rep: number) => {
      const fraction = reps > 1 ? (rep - 1) / (reps - 1) : 0.5;
      return b.left + (b.right - b.left) * (goals.length ? inset(fraction) : fraction);
    };
    const y = (seconds: number) => b.bottom - (b.bottom - b.top) * seconds / yValues[yValues.length - 1];
    let grid = yGrid(yValues, y, b);
    for (let i = 1; i <= reps; i++) if (reps <= 12 || i === 1 || i === reps || i % 5 === 0) grid += xTick(x(i), String(i), b);
    const actual = holds.map((s, i) => [x(i + 1), y(s)] as [number, number]);
    const forecast = targets.map((t, i) => [x(i + 1), y(t)] as [number, number]);
    const follow = fromFirst && actual.length && forecast.length > 1 ? [actual[0], ...forecast.slice(1)] : forecast;
    let marks = `<g class="rep-series zone-${zone}">`;
    for (const [kind, points] of [["forecast", follow], ["actual", actual]] as const) {
      if (points.length >= 2) {
        const path = monotonePath(points);
        const key = escapeHtml((b.name ? `${b.name}-` : "") + label.replaceAll(" ", "-")) + "-" + kind;
        marks += `<defs><linearGradient id="${key}" x2="0" y2="1"><stop offset="0" stop-opacity=".4"/>` +
                 `<stop offset="1" stop-opacity=".06"/></linearGradient></defs>` +
                 `<path class="${kind}-area" fill="url(#${key})" d="${path} L${fixedText(points[points.length - 1][0], 2)},${int(b.bottom)} ` +
                 `L${fixedText(points[0][0], 2)},${int(b.bottom)}Z"/><path class="${kind}-line" d="${path}"/>`;
      }
    }
    for (const [px, py] of forecast) marks += `<circle class="forecast-point" cx="${fixedText(px, 2)}" cy="${fixedText(py, 2)}" r="4"></circle>`;
    for (const [px, py] of actual) marks += `<circle class="actual-point" cx="${fixedText(px, 2)}" cy="${fixedText(py, 2)}" r="5"></circle>`;
    for (const [, seconds, kind] of goals) {
      marks += `<circle class="goal-point ${kind}" cx="${fixedText(x(1), 2)}" cy="${fixedText(y(seconds), 2)}" r="4"></circle>`;
    }
    if (legend || goals.length) {
      const entries: [string, string, boolean][] = [["Forecast", "forecast", true], ...(holds.length ? [["Actual", "actual", true] as [string, string, boolean]] : []),
        ...goals.map(([name, , kind]) => [name, kind, true] as [string, string, boolean])];
      marks += legendBox(entries, [...forecast, ...actual, ...goals.map(([, s]) => [x(1), y(s)] as [number, number])], b);
    }
    return frame(label, grid, marks + "</g>", "Rep number", "Hold duration (s)", b, ["", ""], css);
  };
  return phone ? draw(WIDE_MARKS, "chart has-phone") + draw(PHONE_BARE, "chart phone") : draw(WIDE, "chart");
}

/** Evenly spaced date ticks whose first and last are the range ends; the interval count divides the span in days
 *  when it can (4, 5, 3 or 6). Rounding half to even places the inner ticks. */
export function dateTicks(start: string, end: string): string[] {
  const span = daysBetween(start, end);
  const count = span <= 6 ? Math.max(span, 1) : [4, 5, 3, 6].find((n) => span % n === 0) ?? 4;
  return [...new Set(Array.from({ length: count + 1 }, (_, i) => addDays(start, roundEven(span * i / count))))].sort();
}

export function trace(points: readonly [number, number][], css: string): string {
  return `<polyline class="${css}" points="${points.map(([x, y]) => `${fixedText(x, 2)},${fixedText(y, 2)}`).join(" ")}"/>`;
}

/** A session as a point on a force curve: load (lb), hold (s), and whether the fit left it out (drawn hollow). */
export type Observation = { weight: number; seconds: number; outside: boolean };

/** The last 60 shown holds of one hand (Curve convolution's later holds and extra sessions left out), each at its
 *  first hold, as the fit takes it, and hollow when it is not among the fit's inputs. */
export function handObservations(sessions: readonly Session[]): Observation[] {
  const inputs = new Set(sessions.filter(eligible).slice(-WINDOW));
  return sessions.filter((s) => s.mode !== "curve_tired" && s.mode !== "extra").slice(-WINDOW)
    .map((s) => ({ weight: s.weight, seconds: duration(s), outside: !inputs.has(s) }));
}

const CEILING = 240;

/** Both hands on one force-curve axis: each hand's curve (seconds, load in lb) and its
 *  observations in a hand-<side> group, so the page can hide either hand; `bands` = (from, to, zone) shade a zone's
 *  loads (lb) as a vertical strip, null running to the frame. */
export function forceHandsChart(label: string, unit: string, hands: Record<string, [curve: [number, number][], points: Observation[]]>,
                                legend: readonly [string, string, boolean][] = [],
                                bands: readonly [number | null, number | null, string][] = [], phone = false,
                                plan: readonly [loadLb: number, seconds: number][] = []): string {
  const observations = Object.values(hands).flatMap(([, points]) => points);
  const loads = [...Object.values(hands).flatMap(([line]) => line.map(([, w]) => w)), ...observations.map((o) => o.weight), ...plan.map(([w]) => w)];
  if (!loads.length) return '<p class="empty">No sessions on this gripper yet.</p>';
  const scale = unit === "kg" ? 1 / LB_PER_KG : 1;
  const longest = Math.max(0, ...observations.map((o) => o.seconds));
  const yValues = longest <= 320 ? [0, 80, 160, 240, 320] : ticks(longest, 5);
  const lo = Math.min(...loads) * scale, hi = Math.max(...loads) * scale;
  const step = ticks(Math.max(hi - lo, 1e-9), 5)[1];
  const xmin = step * Math.floor(lo / step), xmax = step * Math.ceil(hi / step);
  const xValues = Array.from({ length: roundEven((xmax - xmin) / step) + 1 }, (_, i) => xmin + step * i);
  let decimals = 3;
  for (let d = 0; d < 4; d++) if (Math.abs(step * 10 ** d - roundEven(step * 10 ** d)) < 1e-9) { decimals = d; break; }

  const draw = (start: Box, css: string): string => {
    const b = fitLeft(start, yValues);
    const dot = b.name ? 0.75 : 1; // the phone plot is narrower, so its points are smaller
    const x = (loadLb: number) => b.left + (b.right - b.left) * inset((loadLb * scale - xmin) / (xmax - xmin));
    const y = (seconds: number) => b.bottom - (b.bottom - b.top) * inset(seconds / yValues[yValues.length - 1]);
    const top = yValues[yValues.length - 1];
    let grid = yGrid(yValues, y, b);
    xValues.forEach((value, i) => { grid += xTick(x(value / scale), fixedText(value, decimals), b, b.marks && i === 0 ? unit : ""); });
    let data = `<path class="ceiling-guide" d="M${b.left} ${fixedText(y(CEILING), 2)}H${b.right}"/>`;
    for (const [low, high, zone] of bands) {
      const left = low === null ? b.left : Math.max(b.left, x(low));
      const right = high === null ? b.right : Math.min(b.right, x(high));
      data = `<rect class="zone-band ${zone}" x="${fixedText(left, 2)}" y="${frameTop(b)}" width="${fixedText(right - left, 2)}" height="${b.bottom - frameTop(b)}"/>` + data;
    }
    const occupied: [number, number][] = [
      ...Object.values(hands).flatMap(([line]) => line.filter(([t]) => t <= top).map(([t, w]) => [x(w), y(t)] as [number, number])),
      ...observations.map((o) => [x(o.weight), y(o.seconds)] as [number, number])];
    for (const [side, [line, points]] of Object.entries(hands)) {
      data += `<g class="hand-${side}">` + trace(line.filter(([t]) => t <= top).map(([t, w]) => [x(w), y(t)]), "hand-curve");
      points.forEach((point, index) => {
        // Older observations fade with a ten-observation half-life.
        const opacity = 0.25 + 0.7 * Math.max(0.02, RECENCY[points.length - 1 - index]);
        data += `<circle class="hand-point${point.outside ? " excluded" : ""}" style="opacity:${fixedText(opacity, 3)}" ` +
                `cx="${fixedText(x(point.weight), 2)}" cy="${fixedText(y(point.seconds), 2)}" r="${shortText(5.5 * dot)}"></circle>`;
      });
      data += "</g>";
    }
    // A Curve convolution plan: where its holds are expected to land, in order, joined by a line.
    if (plan.length) {
      data += `<g class="curve-plan">${trace(plan.map(([w, t]) => [x(w), y(Math.min(t, top))]), "plan-line")}` +
        plan.map(([w, t]) => `<circle class="plan-point" cx="${fixedText(x(w), 2)}" cy="${fixedText(y(Math.min(t, top)), 2)}" r="${shortText(6 * dot)}"></circle>`).join("") + "</g>";
    }
    return frame(label, grid, data + legendBox(legend, occupied, b), `Load (${unit})`, "Hold time (s)", b, [unit, "s"], css);
  };
  return phone ? draw(WIDE_MARKS, "chart has-phone") + draw(PHONE, "chart phone") : draw(WIDE, "chart");
}

/** Local midnight of a day, in seconds since the epoch. */
const midnight = (day: string) => { const [y, m, d] = day.split("-").map(Number); return new Date(y, m - 1, d).getTime() / 1000; };
/** The last microsecond of a local day, in seconds since the epoch. */
const lastMoment = (day: string) => { const [y, m, d] = day.split("-").map(Number); return new Date(y, m - 1, d, 23, 59, 59).getTime() / 1000 + 0.999999; };

/** Several series on a common calendar and value scale. `phone`: also drawn for a phone with
 *  three date labels and that unit mark; `guide`: a thin dashed line at that value. */
export function calendarChart(title: string, unit: string, series: readonly DaySeries[], start: string, end: string,
                              levels: readonly number[], legend: readonly [string, string, boolean][] = [],
                              phone: string | null = null, guide: number | null = null,
                              reference: { label: string; band?: [number, number] } | null = null,
                              scale: [number, number] | null = null): string {
  const inRange = (p: DayPoint) => start <= p.day && p.day <= end;
  if (!series.some((line) => line.points.some(inRange))) return '<p class="empty">No eligible observations in this date range.</p>';
  const span = daysBetween(start, end);
  const timed = series.some((line) => line.points.some((p) => p.instant !== undefined));
  const beginning = timed ? midnight(start) : 0, finish = timed ? lastMoment(end) : 0;

  const draw = (startBox: Box, css: string): string => {
    // `scale`: its ends when they are not ticks (the ticks are then the levels inside it).
    const [low, high] = scale ?? [levels[0], levels[levels.length - 1]];
    const ticked = scale ? levels.filter((v) => low <= v && v <= high) : levels;
    let b = fitLeft(startBox, ticked);
    // The room above the plot for the top number only when that number would otherwise cross the frame.
    if (scale && b.frameTop !== undefined) {
      const full = { ...b, top: b.frameTop };
      const topTick = full.bottom - (full.bottom - full.top) * inset((ticked[ticked.length - 1] - low) / (high - low));
      if (topTick - 20 * b.text >= full.top) b = full;
    }
    const dot = b.name ? 0.75 : 1;
    const x = (day: string, instant?: number) => {
      const fraction = timed ? ((instant ?? midnight(day)) - beginning) / (finish - beginning) : span ? daysBetween(start, day) / span : 0.5;
      return b.left + (b.right - b.left) * inset(fraction);
    };
    const y = (value: number) => b.bottom - (b.bottom - b.top) * inset((value - low) / (high - low));
    const days = b.name ? [...new Set([start, addDays(start, Math.floor(span / 2)), end])].sort() : dateTicks(start, end);
    const grid = yGrid(ticked, y, b) + days.map((day) => xTick(x(day), dayText(day), b)).join("");
    const body: string[] = [];
    if (low < 0 && 0 < high) body.push(`<path class="axis" d="M${b.left} ${fixedText(y(0), 2)}H${b.right}"/>`);
    // A reference level (the trend cards): its shaded band, then the dashed line with its name at the right.
    if (guide !== null && reference?.band) {
      const [lo, hi] = reference.band;
      body.push(`<rect class="normal-band" x="${b.left}" y="${fixedText(y(hi), 2)}" width="${b.right - b.left}" height="${fixedText(y(lo) - y(hi), 2)}"/>`);
    }
    if (guide !== null) body.push(`<path class="guide-line" d="M${b.left} ${fixedText(y(guide), 2)}H${b.right}"/>`);
    if (guide !== null && reference) {
      body.push(`<text class="guide-label" x="${shortText(b.right - 8 * b.text)}" y="${fixedText(y(guide) - 7 * b.text, 2)}" text-anchor="end">${escapeHtml(reference.label)}</text>`);
    }
    for (const line of series) {
      const points = line.points.filter(inRange);
      if (!points.length) continue;
      body.push(`<g class="daily-series ${line.style}">`);
      const xy = points.map((p): [number, number] => [x(p.day, p.instant), y(p.value)]);
      // A step line holds each value until the next one.
      if (line.draw === "step") body.push(`<path class="daily-line" d="M${xy.map(([px, py], i) => (i ? `H${fixedText(px, 2)}V${fixedText(py, 2)}` : `${fixedText(px, 2)} ${fixedText(py, 2)}`)).join("")}"/>`);
      else if (line.draw !== "points") body.push(`<path class="daily-line" d="${monotonePath(xy)}"/>`);
      if (line.draw !== "line" && line.draw !== "step") {
        for (const p of points) body.push(`<circle class="daily-point${p.css ? ` ${p.css}` : ""}" cx="${fixedText(x(p.day, p.instant), 2)}" cy="${fixedText(y(p.value), 2)}" r="${shortText(4.5 * dot)}"></circle>`);
      }
      body.push("</g>");
    }
    const occupied = series.flatMap((line) => line.points.filter(inRange).map((p) => [x(p.day, p.instant), y(p.value)] as [number, number]));
    return frame(title, grid, body.join("") + legendBox(legend, occupied, b), "Training date", unit, b, ["", phone ?? ""], css);
  };
  return phone === null ? draw(WIDE, "chart") : draw(WIDE_MARKS, "chart has-phone") + draw(PHONE, "chart phone");
}

/** A measurement history: its range with some padding, widened to round ticks. */
export function progressChart(title: string, unit: string, series: readonly DaySeries[], legend: readonly [string, string, boolean][] = [],
                              phone: string | null = null): string {
  const points = series.flatMap((line) => line.points);
  if (!points.length) return '<p class="empty">No measurements are available for this history.</p>';
  const values = points.map((p) => p.value);
  const lo = Math.min(...values), hi = Math.max(...values);
  // A constant series gets a fixed band; a nearly flat one about ±1% of the value.
  const flat = hi - lo <= 1e-9 * Math.max(1, Math.abs(hi));
  const margin = flat ? Math.max(Math.abs(hi) * 0.05, 1) : Math.max((hi - lo) * 0.04, Math.abs(hi) * 0.01);
  const bottom = Math.max(0, lo - margin), top = hi + margin;
  const step = ticks(top - bottom, 6, top >= 1000 ? [1, 2, 5, 10] : [1, 2, 2.5, 5, 10])[1];
  const levels: number[] = [];
  for (let i = Math.floor(bottom / step); i <= Math.ceil(top / step); i++) levels.push(i * step);
  const days = points.map((p) => p.day).sort();
  return calendarChart(title, unit, series, days[0], days[days.length - 1], levels, legend, phone);
}

/** A tick number kept short: 950, 1.2k, 12k. */
const shortNumber = (v: number) => (v >= 1000 ? `${shortText(Math.round(v / 100) / 10)}k` : shortText(Math.round(v * 10) / 10));

/** Two series over the same dates, each on its own scale: the left one's numbers inside the left edge, the right
 *  one's inside the right edge, both from zero, drawn as the other charts are (a wide and a phone figure) (the Recap's
 *  yearly volume, the user, 3 December 2026: a running total would otherwise flatten the weekly average beside it). */
export function twinChart(title: string, left: DaySeries, right: DaySeries, units: [string, string]): string {
  const days = [...left.points, ...right.points].map((p) => p.day).sort();
  if (!days.length) return '<p class="empty">No measurements are available for this history.</p>';
  const start = days[0], end = days[days.length - 1], span = daysBetween(start, end);
  const draw = (wide: Box, css: string): string => {
    const b = fitLeft(wide, [0]), k = b.text, dot = b.name ? 0.75 : 1;
    const x = (day: string) => b.left + (b.right - b.left) * inset(span ? daysBetween(start, day) / span : 0.5);
    const occupied: [number, number][] = [];
    let grid = "", body = "";
    for (const [line, side] of [[left, "left"], [right, "right"]] as const) {
      const levels = ticks(1.12 * Math.max(1, ...line.points.map((p) => p.value)), b.name ? 4 : 6); // headroom above the top point
      const top = levels[levels.length - 1];
      const y = (v: number) => b.bottom - (b.bottom - b.top) * inset(v / top);
      const [edge, step, at, anchor] = side === "left" ? [b.left, 8 * k, b.left + 3 * k, "start"] : [b.right, -8 * k, b.right - 3 * k, "end"];
      grid += levels.map((v) => `<path class="tick-mark" d="M${int(edge)} ${fixedText(y(v), 2)}h${shortText(step)}"/>`
        + `<text class="tick y-inside ${line.style}" x="${fixedText(at, 2)}" y="${fixedText(y(v) - 4 * k, 2)}" text-anchor="${anchor}">${shortNumber(v)}</text>`).join("");
      const xy = line.points.map((p): [number, number] => [x(p.day), y(p.value)]);
      occupied.push(...xy);
      body += `<g class="daily-series ${line.style}"><path class="daily-line" d="${monotonePath(xy)}"/>`
        + xy.map(([px, py]) => `<circle class="daily-point" cx="${fixedText(px, 2)}" cy="${fixedText(py, 2)}" r="${shortText(4.5 * dot)}"></circle>`).join("") + "</g>";
    }
    const dates = b.name ? [...new Set([start, addDays(start, Math.floor(span / 2)), end])] : dateTicks(start, end);
    grid += dates.map((day) => xTick(x(day), dayText(day), b)).join("");
    grid += `<text class="axis-unit" x="${int(b.right - 2)}" y="${fixedText(frameTop(b) - 6 * k, 1)}" text-anchor="end">${escapeHtml(units[1])}</text>`;
    const legend = legendBox([[left.label, left.style, true], [right.label, right.style, true]], occupied, b);
    return frame(title, grid, body + legend, "Training date", units[0], b, ["", units[0]], `${css} twin-chart`);
  };
  return draw(WIDE_MARKS, "chart has-phone") + draw(PHONE, "chart phone");
}
