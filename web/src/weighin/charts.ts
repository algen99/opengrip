// WeighIn's charts as SVG text: the day's cumulative intake against the feeding window, the four trend charts,
// feeding-time history and macro shares. Units are named on every chart.
import { addDays, ordinal } from "../data/days";
import { fsum, withCommas, fixedText } from "../data/format";
import { strftime } from "../physical/pages";
import { escapeHtml as escape } from "../ui/html";
import { activityBurn, clockAt, minute, type DayTotal, type Food } from "./data";
import { goalEnergyComponents, type Estimate, type Profile } from "./model";

/** Lyons Blue, a deep Cameo Pink for contrast on the paper, violet and slate. */
export const COLORS = ["#005871", "#b34d72", "#6a58a8", "#6b7583"];
const MACROS = ["Protein", "Fat", "Other carbs", "Sugar", "Alcohol"];
const MACRO_COLORS = ["#005871", "#c08a3e", "#7fa9a0", "#b34d72", "#7465a1"];
const OUTSIDE = "#a96708";

const f = (x: number, d: number) => fixedText(x, d);
const pct = (x: number) => `${fixedText(x * 100, 0)}%`;
export const dayLabel = (day: string) => strftime(day, "%d %b");
const fromOrdinal = (n: number) => addDays("0001-01-01", n - 1);

type Series = [name: string, values: (number | null)[], color: string, markers: boolean];
type Options = {
  zero?: boolean; steps?: boolean; band?: [number, number][]; bandLabel?: string; extent?: [number, number];
  clockLabels?: boolean; aboveBelow?: boolean; eventEnergy?: Map<number, number>; currentTime?: number | null;
  clockSecond?: number; pointDates?: string[]; signedPoints?: boolean; outsideTimes?: Set<number>;
};

/** Scaled series, leaving gaps at missing values. */
export function lineChart(title: string, unit: string, x: number[], labels: string[], series: Series[], o: Options = {}): string {
  const points = series.flatMap(([, values]) => values.filter((v): v is number => v !== null));
  const label = escape(title);
  if (!points.length) return "";
  const [left, right, top, bottom] = [57, 691, 14, 159];
  let ymin = o.zero ? Math.min(0, ...points) : Math.min(...points);
  let ymax = o.zero ? Math.max(0, ...points) : Math.max(...points);
  let padding = Math.max((ymax - ymin) * 0.06, 0.001);
  if (ymin === ymax) padding = Math.max(Math.abs(ymin) * 0.02, 0.25);
  ymin -= padding;
  ymax += padding;
  if (o.clockLabels) ymin = 0;
  const [xmin, xmax] = o.extent ?? [x[0], x[x.length - 1]];
  const sx = (v: number) => (xmax === xmin ? (left + right) / 2 : left + (right - left) * (v - xmin) / (xmax - xmin));
  const sy = (v: number) => bottom - (bottom - top) * (v - ymin) / (ymax - ymin);
  const band = o.band ?? [];
  const elements: string[] = [];
  const strip = !!o.clockLabels && (band.length > 0 || (o.eventEnergy?.size ?? 0) > 0);
  if (strip) {
    elements.push(`<rect x="${left}" y="-24" width="${right - left}" height="16" rx="4" class="feeding-track"/>`);
    for (const [start, end] of band) {
      elements.push(`<rect x="${f(sx(start), 2)}" y="-24" width="${f(sx(end) - sx(start), 2)}" height="16" rx="4" class="feeding-period">`
        + `<title>Eating window · ${clockAt(start)}–${end < 1440 ? clockAt(end) : "24:00"}</title></rect>`);
    }
    if (band.length && o.bandLabel) {
      const [ls, le] = band.reduce((a, b) => (b[1] - b[0] > a[1] - a[0] ? b : a));
      if (sx(le) - sx(ls) >= 150) {
        elements.push(`<text x="${f(sx((ls + le) / 2), 2)}" y="-12" text-anchor="middle" class="feeding-period-label">${escape(o.bandLabel)}</text>`);
      }
    }
    if (o.eventEnergy?.size) {
      const moments = [...o.eventEnergy.keys()];
      const first = Math.min(...moments), last = Math.max(...moments);
      const markers: [number, string][] = first !== last ? [[first, "First bite"], [last, "Last bite"]] : [[first, "First and last bite"]];
      for (const [moment, name] of markers) {
        elements.push(`<circle cx="${f(sx(moment), 2)}" cy="-28" r="4.5" class="feeding-bite"><title>${name} · ${clockAt(moment)}</title></circle>`);
      }
    }
  }
  for (const [start, end] of band) {
    elements.push(`<rect x="${f(sx(start), 2)}" y="${top}" width="${f(sx(end) - sx(start), 2)}" height="${bottom - top}" class="chart-band"/>`);
  }
  for (let tick = 0; tick < 5; tick++) {
    const v = ymin + (ymax - ymin) * tick / 4;
    const y = sy(v);
    elements.push(`<path d="M ${left} ${f(y, 2)} H ${right}" class="grid"/>`
      + `<text x="${left - 8}" y="${f(y + 4, 2)}" text-anchor="end">${withCommas(v, unit === "kg" || unit === "lb" ? 1 : 0)}</text>`);
  }
  if (o.zero) elements.push(`<path d="M ${left} ${f(sy(0), 2)} H ${right}" class="baseline"/>`);
  const now = o.currentTime ?? null;
  const second = o.clockSecond ?? 0;
  let remaining = 0, clockX = 0;
  if (now !== null) {
    // The marker glides to the day's end in real time, so it stays right while the page is open.
    remaining = (1440 - now) * 60 - second;
    clockX = sx(now + second / 60);
    elements.push(`<path d="M ${f(sx(now), 2)} ${strip ? -24 : top} V ${bottom}" class="clock-now"><title>Current time</title>`
      + `<animateTransform attributeName="transform" type="translate" from="${f(clockX - sx(now), 2)} 0" to="${f(right - sx(now), 2)} 0" `
      + `dur="${remaining}s" fill="freeze"/></path>`);
  }
  let ticks: [number, string][];
  if (o.clockLabels) ticks = [0, 360, 720, 1080, 1440].map((m) => [m, m < 1440 ? clockAt(m) : "24:00"]);
  else if (o.pointDates) {
    const days = [...new Set([0, 1, 2, 3, 4].map((i) => Math.round(xmin + i * (xmax - xmin) / 4)))].sort((a, b) => a - b);
    ticks = days.map((d) => [d, dayLabel(fromOrdinal(d))]);
  } else {
    ticks = [...new Set([0, 1, 2, 3, 4].map((i) => Math.round(i * (x.length - 1) / 4)))].sort((a, b) => a - b).map((i) => [x[i], labels[i]]);
  }
  for (const [position, text] of ticks) elements.push(`<text x="${f(sx(position), 2)}" y="181" text-anchor="middle">${escape(text)}</text>`);

  const legend: string[] = [];
  if (o.aboveBelow) {
    const level = 100 * (sy(0) - top) / (bottom - top);
    elements.push(`<defs><linearGradient id="goal-sign" x1="0" x2="0" y1="${top}" y2="${bottom}" gradientUnits="userSpaceOnUse">`
      + `<stop offset="${f(level, 4)}%" stop-color="${COLORS[1]}"/><stop offset="${f(level, 4)}%" stop-color="${COLORS[0]}"/></linearGradient></defs>`);
    legend.push(`<span><i style="--swatch:${COLORS[1]}"></i>Above goal</span>`, `<span><i style="--swatch:${COLORS[0]}"></i>Below goal</span>`);
  }
  series.forEach(([name, values, color, markers], index) => {
    const stroke = o.aboveBelow ? "url(#goal-sign)" : color;
    if (!o.aboveBelow) legend.push(`<span><i style="--swatch:${color}"></i>${escape(name)}</span>`);
    const path: string[] = [];
    const dots: string[] = [];
    let previous = false;
    values.forEach((v, i) => {
      if (v === null) { previous = false; return; }
      const xp = sx(x[i]), yp = sy(v);
      if (!markers) path.push(o.steps && previous ? `H ${f(xp, 2)} V ${f(yp, 2)}` : `${previous ? "L" : "M"} ${f(xp, 2)} ${f(yp, 2)}`);
      const meal = index === 0 && o.eventEnergy ? o.eventEnergy.get(x[i]) : undefined;
      // A single value between missing ones has no line segment: it gets a dot.
      const isolated = !previous && (i + 1 === values.length || values[i + 1] === null);
      const visible = markers || !!o.signedPoints || isolated || meal !== undefined;
      if (visible || o.pointDates) {
        const stamp = o.pointDates ? o.pointDates[i] : labels[i];
        let tip = meal !== undefined ? `${stamp} · ${withCommas(meal, 1)} kcal logged · ${withCommas(v, 1)} kcal cumulative`
          : `${stamp} · ${name} · ${withCommas(v, 2)} ${unit}`;
        let ink = o.signedPoints ? (v < 0 ? COLORS[1] : COLORS[0]) : color;
        if (meal !== undefined && o.outsideTimes?.has(x[i])) {
          ink = OUTSIDE;
          tip += " · Outside eating window";
        }
        dots.push(`<circle cx="${f(xp, 2)}" cy="${f(yp, 2)}" r="${visible ? 3 : 5}" fill="${visible ? ink : "transparent"}"><title>${escape(tip)}</title></circle>`);
      }
      if (meal !== undefined) {
        dots.push(`<text x="${f(xp, 2)}" y="${f(Math.max(top + 10, yp - 7), 2)}" text-anchor="${xp > right - 45 ? "end" : "start"}" class="meal-kcal">${withCommas(meal, 0)}</text>`);
      }
      previous = true;
    });
    if (path.length) elements.push(`<path d="${path.join(" ")}" fill="none" stroke="${stroke}" class="series"/>`);
    if (now !== null && index === 0) {
      // The last step follows the clock to the end of the day.
      const last = values.reduce<number>((at, v, i) => (v !== null ? i : at), 0);
      const startX = sx(x[last]);
      const y = sy(values[last]!);
      const delay = Math.max(0, (x[last] - now) * 60 - second);
      const currentX = Math.max(startX, clockX);
      elements.push(`<line x1="${f(startX, 2)}" x2="${f(currentX, 2)}" y1="${f(y, 2)}" y2="${f(y, 2)}" stroke="${stroke}" class="series">`
        + `<animate attributeName="x2" from="${f(currentX, 2)}" to="${right}" begin="${delay}s" dur="${remaining - delay}s" fill="freeze"/></line>`);
    }
    elements.push(...dots);
  });
  return `<figure class="wi-figure"><figcaption>${label} <small>${escape(unit)}</small></figcaption><div class="wi-legend">${legend.join("")}</div>`
    + `<div class="chart wi-chart"><svg viewBox="0 ${strip ? -36 : 0} 710 ${strip ? 224 : 188}" role="img" aria-label="${label}, ${escape(unit)}">`
    + `${elements.join("")}</svg></div></figure>`;
}

/** The window's start and end (minutes from midnight; the end may pass 1440), or null (freestyle, or first bite
 *  without food yet). */
export function timeWindow(p: Profile, food: Food[]): [number, number] | null {
  if (p.feeding_protocol === "freestyle" || (p.feeding_mode === "first_bite" && !food.length)) return null;
  let start = minute(p.feeding_start);
  const duration = (((minute(p.feeding_end) - start) % 1440) + 1440) % 1440;
  if (p.feeding_mode === "first_bite") start = minute(food[0].time);
  return [start, start + duration];
}

/** Windows meeting the day, yesterday's included when it runs past midnight. */
export function dayWindows(p: Profile, food: Food[], previous: Food[]): [number, number][] {
  const windows: [number, number][] = [];
  const prior = timeWindow(p, previous);
  if (prior && prior[1] > 1440) windows.push([prior[0] - 1440, prior[1] - 1440]);
  const current = timeWindow(p, food);
  if (current) windows.push(current);
  return windows;
}

/** The minute of the last bite judged: the last one (Strict), the one reaching 90 % of the day's calories (Loose). */
export function complianceClose(food: Food[], p: Profile): number | null {
  if (!food.length || p.feeding_protocol === "freestyle") return null;
  if (p.feeding_compliance === "loose") {
    const target = 0.9 * fsum(food.map((r) => r.kcal));
    let running = 0;
    for (const r of food) {
      running += r.kcal;
      if (running + 1e-9 >= target) return minute(r.time);
    }
  }
  return minute(food[food.length - 1].time);
}

const inside = (moment: number, start: number, end: number) => (((moment - start) % 1440) + 1440) % 1440 <= end - start;
/** A nonnegative duration as "Hh MMm". */
export function hhmm(minutes: number): string {
  const m = Math.round(minutes);
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

/** The window's state or the time since the last bite on a date; `now` null for another date. */
export function feedingClock(part: "window" | "since", p: Profile, food: Food[], now: number | null, previous: Food[] = [],
                             olderBite: number | null = null): string {
  const window = timeWindow(p, food);
  const active = [...dayWindows(p, food, previous)].reverse().find((w) => now !== null && w[0] <= now && now < w[1]) ?? null;
  if (part === "since") {
    if (now === null) return "—";
    const previousBite = previous.length ? minute(previous[previous.length - 1].time) - 1440 : olderBite;
    const eaten = food.map((r) => minute(r.time)).filter((t) => t <= now);
    const last = eaten.length ? Math.max(...eaten) : previousBite;
    if (last === null) return "—";
    const elapsed = now - last;
    const basis = active ?? window;
    return hhmm(elapsed) + (basis ? ` · ${pct(elapsed / (basis[1] - basis[0]))} of window` : "");
  }
  const shown = active ?? window;
  if (!shown) return p.feeding_protocol === "freestyle" ? "Freestyle" : "Waiting for the first bite";
  const [start, end] = shown;
  let status = `${clockAt(start)}–${clockAt(end)} · ${p.feeding_compliance}`;
  if (now !== null) {
    const elapsed = now - start, duration = end - start;
    if (active) status += ` · ${pct(elapsed / duration)} elapsed · ${hhmm(duration - elapsed)} left`;
    else if (p.feeding_mode === "first_bite") return now < start ? "Waiting for the first bite" : `${status} · closed until the next day's first bite`;
    else status += ` · opens in ${hhmm((((start - now) % 1440) + 1440) % 1440)}`;
  }
  return status;
}

/** Cumulative timed intake, the window and the overnight fast. `nowMinute` null for a past day;
 *  `since` the live "since last bite" element for today. */
export function feedingPlot(p: Profile, food: Food[], previous: Food[], target: number, nowMinute: number | null,
                            since: string, clockSecond = 0): string {
  const window = timeWindow(p, food);
  const ranges: [number, number][] = [];
  for (const [opening, closing] of dayWindows(p, food, previous)) {
    const begin = Math.max(0, opening), finish = Math.min(1440, closing);
    if (ranges.length && begin <= ranges[ranges.length - 1][1]) ranges[ranges.length - 1] = [ranges[ranges.length - 1][0], Math.max(finish, ranges[ranges.length - 1][1])];
    else ranges.push([begin, finish]);
  }
  const close = complianceClose(food, p);
  const outside = new Set<number>();
  let total = 0, inWindow = 0;
  const cumulative = new Map<number, number>([[0, 0]]);
  const energy = new Map<number, number>();
  for (const r of food) {
    const m = minute(r.time);
    energy.set(m, (energy.get(m) ?? 0) + r.kcal);
    total += r.kcal;
    cumulative.set(m, total);
    if (window && inside(m, ...window)) inWindow += r.kcal;
    else if (close !== null && m <= close) outside.add(m);
  }
  const horizon = nowMinute === null ? 1440 : Math.max(nowMinute, ...cumulative.keys());
  const times = [...new Set([...cumulative.keys(), 360, 720, 1080, 1440, horizon])].sort((a, b) => a - b);
  let rolling = 0;
  const values = times.map((m) => { rolling = cumulative.get(m) ?? rolling; return m <= horizon ? rolling : null; });
  const graphic = lineChart("Cumulative intake", "kcal", times, times.map(clockAt), [
    ["Intake", values, COLORS[0], false], ["Target", times.map(() => target), COLORS[2], false],
  ], { zero: true, steps: true, band: ranges, extent: [0, 1440], clockLabels: true, eventEnergy: energy, currentTime: nowMinute,
       outsideTimes: outside, clockSecond,
       bandLabel: `Eating · ${hhmm((((minute(p.feeding_end) - minute(p.feeding_start)) % 1440) + 1440) % 1440)}` });
  const first = food.length ? food[0].time : "—";
  const last = food.length ? food[food.length - 1].time : "—";
  const overnight = food.length && previous.length ? hhmm(1440 + minute(first) - minute(previous[previous.length - 1].time)) : "—";
  let timing = p.feeding_protocol === "freestyle" ? "Freestyle" : "Waiting for the first bite";
  if (!window && ranges.length) timing = `Yesterday's eating window continues to ${clockAt(ranges[0][1])} · Waiting for today's first bite`;
  let compliance = "";
  if (window) {
    const [start, end] = window;
    timing = `Window ${clockAt(start)}–${clockAt(end)} · ${hhmm(end - start)} · ${p.feeding_compliance}`;
    compliance = metric("Intake in window", total ? pct(inWindow / total) : "—");
    if (close !== null) compliance += metric(p.feeding_compliance === "loose" ? "90% of intake reached" : "Last bite judged", clockAt(close));
  }
  return `<p>${timing} · First bite ${first} · Last bite ${last}</p>${graphic}`
    + `<div class="metrics wi-metrics">${metric("Since last bite", since)}${compliance}${metric("Overnight fast", overnight)}</div>`;
}

/** A labelled value in the app's metric boxes; `value` is HTML. */
export const metric = (label: string, value: string) => `<div class="metric"><span>${escape(label)}</span><strong>${value}</strong></div>`;

/** The four dated trend charts. */
export function trendPlots(estimates: Estimate[], totals: Map<string, DayTotal>, p: Profile, factor: number, unit: string,
                           tdeeOn: (day: string) => number): string {
  const days = estimates.map((r) => r.day);
  const x = days.map(ordinal);
  const labels = days.map(dayLabel);
  const goal = estimates.map((r) => (p.goal_kg !== null ? goalEnergyComponents(r.slow, r.transient, p.goal_kg).reduce((a, b) => a + b, 0) : null));
  const reported = estimates.map((r) => {
    const t = totals.get(r.day);
    return t && t.intake !== null ? t.intake - tdeeOn(r.day) - activityBurn(t) : null;
  });
  return [
    lineChart("Calories to goal", "kcal", x, labels, [["Distance", goal, COLORS[0], false]], { zero: true, aboveBelow: true, pointDates: days }),
    lineChart("Weight trend", unit, x, labels, [
      ["Fast", estimates.map((r) => (r.slow + r.transient) * factor), COLORS[1], false],
      ["Slow", estimates.map((r) => r.slow * factor), COLORS[2], false],
      ["Scale", estimates.map((r) => (r.observed !== null ? r.observed * factor : null)), COLORS[3], true],
    ], { pointDates: days }),
    lineChart("Short-term energy balance", "kcal/day", x, labels, [
      ["Weighed", estimates.map((r) => r.weighed_balance), COLORS[0], false], ["Reported", reported, COLORS[1], false],
    ], { zero: true, pointDates: days }),
    lineChart("Daily fine tune", "kcal/day", x, labels, [["Maintenance correction", estimates.map((r) => r.fine_tune), COLORS[2], false]],
              { zero: true, pointDates: days, signedPoints: true }),
  ].join("");
}

const mean = (values: number[]) => fsum(values) / values.length;

/** Timed intake over the last 7 and 28 days. */
export function feedingHistory(food: Map<string, Food[]>, p: Profile, end: string): string {
  type Sample = [offset: number, first: number, last: number, gap: number | null, midpoint: number, clean: boolean | null];
  const samples: Sample[] = [];
  for (let offset = 27; offset >= 0; offset--) {
    const day = addDays(end, -offset);
    const meals = food.get(day) ?? [];
    if (!meals.length) continue;
    const window = timeWindow(p, meals);
    const first = minute(meals[0].time), last = minute(meals[meals.length - 1].time);
    const prior = food.get(addDays(day, -1)) ?? [];
    const gap = prior.length ? 1440 + first - minute(prior[prior.length - 1].time) : null;
    const half = meals.reduce((t, r) => t + r.kcal, 0) / 2;
    let eaten = 0, midpoint = first;
    for (const r of meals) {
      eaten += r.kcal;
      if (eaten >= half) { midpoint = minute(r.time); break; }
    }
    const close = complianceClose(meals, p);
    const clean = window && close !== null ? meals.map((r) => minute(r.time)).filter((t) => t <= close).every((t) => inside(t, ...window)) : null;
    samples.push([offset, first, last, gap, midpoint, clean]);
  }
  if (!samples.length) return "";
  const clockOf = (v: number) => clockAt(Math.round(v));
  const columns: [string, (s: Sample) => number | null, (v: number) => string][] = [
    ["Eating span", (s) => s[2] - s[1], hhmm], ["Overnight fast", (s) => s[3], hhmm], ["First bite", (s) => s[1], clockOf],
    ["Last bite", (s) => s[2], clockOf], ["Intake midpoint", (s) => s[4], clockOf],
  ];
  if (p.feeding_protocol === "window") columns.push(["Days in window", (s) => (s[5] === null ? null : Number(s[5])), (v) => `${fixedText(v * 100, 0)}%`]);
  const table = columns.map(([name, measure, format]) => {
    const cells = [7, 28].map((maximum) => {
      const values = samples.filter((s) => s[0] < maximum).map(measure).filter((v): v is number => v !== null);
      return values.length ? format(mean(values)) : "—";
    });
    return `<tr><th scope="row">${name}</th><td>${cells[0]}</td><td>${cells[1]}</td></tr>`;
  });
  const series = (index: 1 | 2 | 4) => {
    const out: (number | null)[] = Array(28).fill(null);
    for (const s of samples) out[27 - s[0]] = s[index] / 60;
    return out;
  };
  const plot = lineChart("Feeding times", "hour", [...Array(28).keys()], [...Array(28).keys()].map((i) => dayLabel(addDays(end, i - 27))), [
    ["First bite", series(1), COLORS[0], true], ["Last bite", series(2), COLORS[1], true], ["Intake midpoint", series(4), COLORS[2], true],
  ]);
  return `${plot}<div class="table-wrap"><table class="wi-table"><thead><tr><th scope="col">Measure</th><th scope="col">7 days</th>`
    + `<th scope="col">28 days</th></tr></thead><tbody>${table.join("")}</tbody></table></div>`;
}

/** Daily shares of macro energy over 28 days with an exponentially weighted protein share. */
export function macroPlot(totals: Map<string, DayTotal>, food: Map<string, Food[]>, end: string): string {
  const width = 700, height = 132, dayWidth = width / 28;
  const bars: string[] = [];
  const proteinPath: string[] = [];
  const totals7 = [0, 0, 0, 0, 0], totals28 = [0, 0, 0, 0, 0];
  let ewProtein: number | null = null;
  let coverage = "";
  for (let offset = 27; offset >= 0; offset--) {
    const day = addDays(end, -offset);
    let meals = food.get(day) ?? [];
    const row = totals.get(day);
    if (!row || row.intake === null) continue;
    if (row.fasted || row.estimate !== null) meals = [];
    const energy = [0, 0, 0, 0, 0];
    let covered = 0;
    for (const item of meals) {
      if ([item.protein, item.carbs, item.fat, item.sugar, item.alcohol].every((v) => v === null)) continue;
      covered += item.kcal;
      const sugar = item.sugar ?? 0;
      energy[0] += 4 * (item.protein ?? 0);
      energy[1] += 9 * (item.fat ?? 0);
      energy[2] += 4 * Math.max(0, (item.carbs ?? 0) - sugar);
      energy[3] += 4 * sugar;
      energy[4] += 7 * (item.alcohol ?? 0);
    }
    if (day === end) {
      const protein = meals.length ? row.protein : null;
      coverage = `<div class="metrics wi-metrics">${metric("Protein logged", protein === null ? "—" : `${withCommas(protein, 1)} g`)}`
        + `${metric("Foods with macro data", `${withCommas(covered, 0)} kcal`)}${metric("Intake without macro data", `${withCommas(row.intake - covered, 0)} kcal`)}</div>`;
    }
    const amount = energy.reduce((a, b) => a + b, 0);
    if (!amount) continue;
    const opacity = Math.min(1, covered / (row.intake || 1));
    const x = (27 - offset) * dayWidth;
    let baseline = height;
    energy.forEach((part, i) => {
      const share = part / amount;
      const segment = height * share;
      baseline -= segment;
      bars.push(`<rect x="${f(x, 2)}" y="${f(baseline, 2)}" width="${f(dayWidth - 4, 2)}" height="${f(segment, 2)}" fill="${MACRO_COLORS[i]}" `
        + `opacity="${f(opacity, 2)}"><title>${dayLabel(day)} · ${MACROS[i]} ${pct(share)}</title></rect>`);
      totals28[i] += part;
      if (offset < 7) totals7[i] += part;
    });
    if (row.protein !== null) {
      const share: number = energy[0] / amount;
      ewProtein = ewProtein === null ? share : 0.25 * share + 0.75 * ewProtein;
      proteinPath.push(`${f(x + (dayWidth - 4) / 2, 2)},${f(height * (1 - ewProtein), 2)}`);
    }
  }
  if (!bars.length) return coverage;
  const sum7 = totals7.reduce((a, b) => a + b, 0), sum28 = totals28.reduce((a, b) => a + b, 0);
  const shares = MACROS.map((name, i) => `<tr><th scope="row">${name}</th><td>${sum7 ? pct(totals7[i] / sum7) : "—"}</td><td>${pct(totals28[i] / sum28)}</td></tr>`);
  const legend = MACROS.map((name, i) => `<span><i style="--swatch:${MACRO_COLORS[i]}"></i>${name}</span>`).join("");
  return `${coverage}<div class="wi-legend">${legend}<span><i style="--swatch:#132b36"></i>EW protein</span></div>`
    + `<div class="chart wi-chart"><svg viewBox="0 0 ${width} ${height}" role="img" aria-label="28 days of macro energy shares">${bars.join("")}`
    + `<polyline points="${proteinPath.join(" ")}" fill="none" stroke="#132b36" class="series"/></svg></div>`
    + `<div class="table-wrap"><table class="wi-table"><thead><tr><th scope="col">Share of macro energy</th><th scope="col">7 days</th>`
    + `<th scope="col">28 days</th></tr></thead><tbody>${shares.join("")}</tbody></table></div>`;
}
