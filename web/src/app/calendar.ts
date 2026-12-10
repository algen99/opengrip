// The training calendar: what was trained, day by day, as HTML. The Recap opens with this
// week; the calendar page shows a year at a time, month by month. Days are training days (03:00 turn); a Curve
// convolution run counts once.
import { addDays, trainingDay } from "../data/days";
import type { Session } from "../data/session";
import { deviceTotals } from "../training/onboarding";
import { title } from "../training/zones";
import { escapeHtml, info, url } from "../ui/html";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** Special sessions take the Launcher's themes. */
const THEMES: Record<string, string> = { sick_day: "sick", nuclear: "nuclear", curve_fresh: "curve", curve_tired: "curve", probe: "damage" };
const SYMBOLS: [string, string][] = [["damage", "🩸"], ["nuclear", "☢"], ["sick", "☣"], ["curve", "∿"]];
const TILE_COLOURS = ["#6f52cc", "#c48a1a", "#c2507a", "#2a9d8f", "#3f7fc4", "#d9772b", "#9b4fb8", "#7a9a2a", "#b8433a", "#2a8fb8", "#4b4fb8", "#b5762a"];
/** Habit colours by slot (habits.COLORS). */
export const HABIT_COLOURS = [...TILE_COLOURS.slice(4), ...TILE_COLOURS.slice(0, 4)].slice(0, 10);

export type Days = Map<string, Map<string, string>>; // training day → "gripper\0side" → theme
export type CalendarInput = { sessions: readonly Session[]; grippers: readonly string[]; sidesOf: (g: string) => string[];
                              today: string; activity: Map<string, Set<string>>; habits: Map<string, [number, string][]> };

/** For each training day, the lines trained and their theme ("" for a regular session; a special one wins). */
function trainedDays(sessions: readonly Session[]): Days {
  const days: Days = new Map();
  for (const s of sessions) {
    const day = trainingDay(s.date_time);
    if (!days.has(day)) days.set(day, new Map());
    const line = days.get(day)!, key = `${s.gripper}\u0000${s.side}`, theme = THEMES[s.mode] ?? "";
    if (theme || !line.has(key)) line.set(key, theme);
  }
  return days;
}

const weekday = (day: string) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday 0

function dayTheme(lines: Map<string, string> | undefined): [string, string] {
  const themes = SYMBOLS.filter(([t]) => [...(lines?.values() ?? [])].includes(t));
  return [themes.map(([t]) => ` theme-${t}`).join(""), themes.map(([, s]) => s).join("")];
}

const modeSlots = (symbols: string) => SYMBOLS.map(([key, symbol]) => `<span class="mode-${key}">${symbols.includes(symbol) ? symbol : ""}</span>`).join("");

export const habitSquare = (slot: number, name: string) =>
  `<span class="habit-square" style="--habit:${HABIT_COLOURS[slot]}" role="img" aria-label="${escapeHtml(name)}"></span>`;

const habitMarks = (habits: Map<string, [number, string][]>, day: string) =>
  habits.size ? `<span class="habit-marks">${(habits.get(day) ?? []).map(([slot, name]) => habitSquare(slot, name)).join("")}</span>` : "";

/** The climbing and supplemental slots, filled for the recorded activities. */
function activityMarks(kinds: Set<string> | undefined, compact = false): string {
  const letters: Record<string, string> = { C: "M7.9 2.4a3.5 3.5 0 1 0 0 5.2", S: "M7.3 2.1C4.4 .1 1.1 2.1 2.7 4.1C3.8 5.5 6.2 4.5 7.3 5.9C8.9 7.9 5.6 9.9 2.7 7.9" };
  const mark = (letter: string) => (compact ? `<svg viewBox="0 0 10 10" aria-hidden="true"><path d="${letters[letter]}"/></svg>` : letter);
  const marks = [["climb", "C", "Climbing"], ["supplement", "S", "Supplemental training"]].map(([k, letter, label]) =>
    kinds?.has(k) ? `<span class="act ${k}" aria-label="${label}">${mark(letter)}</span>` : '<span class="act empty" aria-hidden="true"></span>').join("");
  return `<span class="acts">${marks}</span>`;
}

/** One bar per device, its halves filled for the hands trained (a two-handed device's bar is one segment). */
function bars(lines: Map<string, string> | undefined, grippers: readonly string[], sidesOf: (g: string) => string[]): string {
  return grippers.map((grip) => {
    const sides = sidesOf(grip);
    const halves = sides.map((side) => {
      const key = `${grip}\u0000${side}`;
      if (!lines?.has(key)) return `<i class="${side}"></i>`;
      const theme = lines.get(key)!;
      return `<i class="${side} on${theme ? " " + theme : ""}"></i>`;
    }).join("");
    return `<span class="cal-bar${sides.length === 1 ? " single" : ""}">${halves}<b>${escapeHtml(title(grip))}</b><b class="short">${escapeHtml(grip.slice(0, 1).toUpperCase())}</b></span>`;
  }).join("");
}

/** The Recap's "This week" card (Monday to Sunday); the whole card opens the calendar page, keeping the device. */
export function weekCard(input: CalendarInput, gripper: string): string {
  const days = trainedDays(input.sessions);
  const start = addDays(input.today, -weekday(input.today));
  let cells = "";
  for (let i = 0; i < 7; i++) {
    const day = addDays(start, i);
    const [theme, symbols] = dayTheme(days.get(day));
    cells += `<div class="cal-day${day === input.today ? " today" : ""}${day > input.today ? " future" : ""}${theme}">` +
             `<small><span class="weekday"><span>${WEEKDAYS[i][0]}</span></span><span>${Number(day.slice(8))}</span></small>` +
             `<span><span class="cal-modes" aria-hidden="true">${modeSlots(symbols)}</span>${habitMarks(input.habits, day)}</span>` +
             `${activityMarks(input.activity.get(day))}<div class="week-devices">${bars(days.get(day), input.grippers, input.sidesOf)}</div></div>`;
  }
  return `<a class="panel week-card" href="${escapeHtml(url("/calendar", gripper ? { gripper } : {}))}"><div class="card-head"><h2>This week</h2>` +
         `<span class="open">Calendar ›</span></div><div class="cal-week">${cells}</div></a>`;
}

function monthGrid(year: number, month: number, days: Days, input: CalendarInput): string {
  const first = `${year}-${String(month).padStart(2, "0")}-01`;
  const following = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
  let cells = '<span class="cal-cell blank"></span>'.repeat(weekday(first));
  for (let day = first; day < following; day = addDays(day, 1)) {
    const [theme, symbols] = dayTheme(days.get(day));
    cells += `<span class="cal-cell${day === input.today ? " today" : ""}${day > input.today ? " future" : ""}${days.has(day) ? " trained" : ""}${theme}">` +
             `<small>${Number(day.slice(8))}<span class="cal-modes" aria-hidden="true">${modeSlots(symbols)}</span></small>` +
             `${habitMarks(input.habits, day)}${activityMarks(input.activity.get(day), true)}<span class="month-devices">${bars(days.get(day), input.grippers, input.sidesOf)}</span></span>`;
  }
  const heads = WEEKDAYS.map((d) => `<span>${d[0]}</span>`).join("");
  return `<section class="cal-month"><h3>${MONTHS[month - 1]}</h3><div class="cal-grid"><div class="cal-heads">${heads}</div>${cells}</div></section>`;
}

/** The calendar page's body: the total sessions per line (the Recap's rule), then one year,
 *  month by month, with a tab for every year with training. */
export function calendarBody(input: CalendarInput, unit: string, gripper: string, chosen: number | null): string {
  const days = trainedDays(input.sessions);
  const counts = new Map(input.grippers.map((grip) => [grip, deviceTotals(input.sessions, grip, input.sidesOf(grip)).counts]));
  const total = [...counts.values()].reduce((sum, c) => sum + Object.values(c).reduce((a, b) => a + b, 0), 0);
  const perLine = input.grippers.map((grip) => `<div class="metric pair-metric"><span>${escapeHtml(title(grip))}</span><div class="lr">` +
    input.sidesOf(grip).map((side) => `<div class="${side}"><strong>${counts.get(grip)![side]}</strong><small>${side === "both" ? "Both" : title(side)}</small></div>`).join("") +
    "</div></div>").join("");
  const thisYear = Number(input.today.slice(0, 4));
  const earliest = Math.min(thisYear, ...[...days.keys(), ...input.activity.keys(), ...input.habits.keys()].map((d) => Number(d.slice(0, 4))));
  const years = Array.from({ length: thisYear - earliest + 1 }, (_, i) => thisYear - i);
  const year = chosen !== null && years.includes(chosen) ? chosen : thisYear;
  const yearAbout = `Each day shows one bar per gripper, top to bottom, then across: ${input.grippers.map(title).join(", ")}. ` +
    "The left half is your left hand and the right half your right hand; a half fills once that hand " +
    "trained that day, in purple and gold, or in the colour of a Nuclear mode, Sick Day or Curve " +
    "convolution session. The teal and rose rectangles mark climbing and supplemental training. " +
    "Days turn at 03:00, so a late session counts for the day before.";
  const key = `<p class="cal-key"><span class="cal-bar sample"><i class="left on"></i><i class="right"></i></span> left hand,
         <span class="cal-bar sample"><i class="left"></i><i class="right on"></i></span> right hand,
         <span class="cal-bar sample"><i class="left on nuclear"></i><i class="right on nuclear"></i></span> ☢ Nuclear mode,
         <span class="cal-bar sample"><i class="left on sick"></i><i class="right on sick"></i></span> ☣ Sick Day,
         <span class="cal-bar sample"><i class="left on curve"></i><i class="right on curve"></i></span> ∿ Curve convolution,
         <span class="cal-bar sample"><i class="left on damage"></i><i class="right"></i></span> 🩸 damage probe,
         <span class="act climb"></span> climbing, <span class="act supplement"></span> supplemental training.</p>`;
  const keep: Record<string, string> = gripper ? { gripper } : {};
  const tabs = years.map((y) => `<a data-swap href="${escapeHtml(url("/calendar", { unit, ...keep, year: String(y) }))}#year"${y === year ? ' aria-current="true"' : ""}>${y}</a>`).join("");
  const habitColumns = Math.max(1, ...[...input.habits].filter(([day]) => Number(day.slice(0, 4)) === year).map(([, marks]) => marks.length));
  const shown = `<article class="panel section cal-year" id="year"><div class="cal-year-head"><div class="card-title">` +
    `<h2>${year}</h2>${info(yearAbout)}</div><nav class="year-tabs" aria-label="Year">${tabs}</nav></div>${key}` +
    `<div class="cal-months" style="--habit-columns:${habitColumns}">` + Array.from({ length: 12 }, (_, m) => monthGrid(year, m + 1, days, input)).join("") + "</div></article>";
  const about = "Every session counts here once every hand of its device has passed 30 recorded sessions, as on the Recap. " +
    "A Curve convolution run counts as one session.";
  return `<div class="page-head"><h1>Calendar</h1>
         <a class="button secondary rect" href="${escapeHtml(url("/metrics", { unit, ...keep }))}">Back to Recap</a></div>
       <article class="panel cal-totals"><div class="card-title"><h2>Total sessions</h2>${info(about)}</div>
         <p class="cal-total"><strong>${total}</strong> sessions</p><div class="metrics totals">${perLine}</div></article>
       ${shown}`;
}
