// Yearly volume's views (the user, 8 December 2026): for push, pull, legs and each mobility hold, the days trained,
// the total and the amount a week over the last four weeks, a graph of the total so far and of that rolling average,
// and a date slider that draws them again for the dates chosen (physical/behaviour.ts). Reps, or seconds shown in
// minutes for mobility.
import { addDays, daysBetween } from "../data/days";
import { withCommas, fixedText } from "../data/format";
import { twinChart } from "../ui/charts";
import { escapeHtml as escape } from "../ui/html";

/** A day's reps, or seconds held. */
export type Amount = { day: string; amount: number };
const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);
const weekday = (day: string) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
const date = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

/** The tiles and graph for the dates from `from` to `to`: the total counts from `from`; the amount a week at a day is
 *  the four weeks up to it, divided by four; the graph has a point at each week's end (Sunday) and at both dates. */
export function volumeView(title: string, style: string, amounts: readonly Amount[], from: string, to: string, seconds: boolean): string {
  const within = (start: string, end: string) => sum(amounts.filter((a) => start <= a.day && a.day <= end).map((a) => a.amount));
  const lastFour = (end: string) => within(addDays(end, -27), end) / 4;
  const ends = [from];
  for (let d = addDays(from, (6 - weekday(from) + 7) % 7); d < to; d = addDays(d, 7)) if (d > from) ends.push(d);
  if (to > from) ends.push(to);
  // Mobility in minutes, a decimal while under ten; reps whole.
  const tile = (v: number) => (seconds ? (v < 600 ? fixedText(v / 60, 1) : withCommas(v / 60, 0)) : withCommas(v, 0));
  const value = (v: number) => (seconds ? Math.round(v / 6) / 10 : Math.round(v * 10) / 10);
  const tiles: [string, string][] = [[String(new Set(amounts.filter((a) => from <= a.day && a.day <= to).map((a) => a.day)).size), "Days trained"],
    [tile(within(from, to)), seconds ? "Minutes under tension" : "Total reps"],
    [tile(lastFour(to)), seconds ? "Minutes a week · last 4 weeks" : "Reps a week · last 4 weeks"]];
  const chart = twinChart(title,
    { label: "Total so far", style, draw: "both", points: ends.map((day) => ({ day, value: value(within(from, day)) })) },
    { label: "A week · last 4 weeks", style: "weekly-average", draw: "both", points: ends.map((day) => ({ day, value: value(lastFour(day)) })) },
    seconds ? ["min in all", "min a week"] : ["reps in all", "reps a week"]);
  return '<div class="metrics count-tiles">' + tiles.map(([v, k]) => `<div class="metric count-tile"><strong>${v}</strong><span>${k}</span></div>`).join("")
    + `</div>${chart}`;
}

/** A view with its data and date slider, from the first day with an amount to today. */
export function volumeBlock(title: string, style: string, amounts: readonly Amount[], today: string, seconds: boolean): string {
  const first = amounts[0].day, span = daysBetween(first, today);
  return `<div class="pt-volume" data-title="${escape(title)}" data-style="${style}" data-seconds="${Number(seconds)}" data-amounts="${escape(JSON.stringify(amounts))}">`
    + `<div data-volume-view>${volumeView(title, style, amounts, first, today, seconds)}</div>`
    + `<div class="time-rail" data-volume-rail data-first="${first}"><p class="time-labels"><b class="time-range">${date(first)} – ${date(today)}</b></p>`
    + `<div class="time-slider" style="--from:0.0000;--to:1.0000"><input type="range" min="0" max="${span}" step="1" value="0" aria-label="Start date" data-volume="lo">`
    + `<input type="range" min="0" max="${span}" step="1" value="${span}" aria-label="End date" data-volume="hi"></div></div></div>`;
}

/** The slider moved: the dates follow the handles at once (which never cross); the caller draws the view again. */
export function railMoved(rail: HTMLElement, input: HTMLInputElement): [string, string] {
  const [lo, hi] = [...rail.querySelectorAll<HTMLInputElement>("[data-volume]")];
  if (input === lo && Number(lo.value) > Number(hi.value)) hi.value = lo.value;
  if (input === hi && Number(hi.value) < Number(lo.value)) lo.value = hi.value;
  const span = Math.max(1, Number(lo.max)), first = rail.dataset.first!;
  const from = addDays(first, Number(lo.value)), to = addDays(first, Number(hi.value));
  rail.querySelector(".time-range")!.textContent = `${date(from)} – ${date(to)}`;
  const slider = rail.querySelector<HTMLElement>(".time-slider")!;
  slider.style.setProperty("--from", (Number(lo.value) / span).toFixed(4));
  slider.style.setProperty("--to", (Number(hi.value) / span).toFixed(4));
  return [from, to];
}
