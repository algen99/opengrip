// Physical training ("Open Bodyweight"): the Launcher with today's workouts, the Recap, the
// program builder, a workout, a block and the training calendar, as HTML; and every form's action (save). The
// clocks and counters in these pages run in the browser (physical/behaviour.ts).
import { addDays, daysBetween, parseDay } from "../data/days";
import { withCommas, fixedText, parseNumber, shortText } from "../data/format";
import { progressChart } from "../ui/charts";
import { escapeHtml as escape, url } from "../ui/html";
import { STRETCHES } from "./stretches";
import { mobilityProgramming, mobilityRun, mobilityWork } from "./mobility";
import { PhysicalData, type Tap } from "./data";
import { volumeBlock, type Amount } from "./volume";
import { PREMADE, premadeMinutes, slotTargets, STEP_REST, BLOCK_REST, type Premade } from "./premade";
import { EXERCISE_NOTES, exerciseName, GROUPS, LIBRARY, MOBILITY, MOBILITY_ROTATION, LOADED, loadText, Plan, prescription, work as part, WorkoutRecord, rounded, RUNG_REST, SIDED, stall, type Setup, type Work } from "./programs";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const CATEGORIES = ["Push", "Pull", "Legs", "Supplemental", "Mobility"]; // Mobility: the user, 3 December 2026
type Q = Record_<string>;
type Record_<T> = { [key: string]: T | undefined };

const weekday = (day: string) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

/** strftime of the codes the pages use (%a %A %b %B %d %m %Y), in English. */
export function strftime(day: string, format: string): string {
  const [y, m, d] = day.split("-");
  return format.replace(/%([aAbBdmY])/g, (_, code: string) => ({
    a: DAYS[weekday(day)], A: DAY_NAMES[weekday(day)], b: MONTHS[Number(m) - 1].slice(0, 3), B: MONTHS[Number(m) - 1], d, m, Y: y,
  } as Record_<string>)[code]!);
}

const link = (label: string, query: Record_<string>) =>
  `<a class="button secondary rect" href="${escape(url("/physical", query as Record<string, string>))}">${escape(label)}</a>`;
const hidden = (name: string, value: unknown) => `<input type="hidden" name="${name}" value="${escape(String(value))}">`;
function form(action: string, fields: string, button: string, params: Record<string, unknown> = {}): string {
  return '<form class="pt-form" method="post" action="/physical">' + Object.entries({ action, ...params }).map(([k, v]) => hidden(k, v)).join("")
    + fields + `<button class="rect">${escape(button)}</button></form>`;
}
function number(label: string, name: string, value: unknown, minimum: number | string = 1, maximum: number | null = null, step = "1", compact = false): string {
  const cap = maximum !== null ? ` max="${maximum}"` : "";
  const wheel = compact ? ` data-compact-wheel data-wheel-min="${minimum}" data-wheel-max="${maximum}" data-wheel-label="${escape(label)}"` : "";
  return `<label>${label}<input type="number" name="${name}" value="${value}" min="${minimum}"${cap} step="${step}"${wheel} required></label>`;
}
const panel = (title: string, body: string, anchor = "") =>
  `<article class="panel settings section pt-panel"${anchor ? ` id="${anchor}"` : ""}><h2>${escape(title)}</h2>${body}</article>`;

/** A whole number within [low, high], else a plain message naming the field. */
function pos(value: unknown, low: number, high: number, label: string): number {
  const text = String(value ?? "").trim();
  if (!/^[+-]?\d+$/.test(text)) throw new Error(`${label} must be a whole number.`);
  const n = Number(text);
  if (!(low <= n && n <= high)) throw new Error(`${label} must be between ${low} and ${high}.`);
  return n;
}
/** The highest rep target or rep max: 100 for push, 50 for pulls; seconds and the others keep the general limit. */
const repCap = (group: string, method = "") => (["timed", "hang"].includes(method) ? 9999 : ({ Push: 100, Pull: 50 } as Record_<number>)[group] ?? 9999);
function loadValue(text: string): number {
  let x: number;
  try { x = parseNumber(text); } catch { throw new Error("Enter a load between 0 and 2000."); }
  if (!Number.isFinite(x) || !(0 <= x && x <= 2000)) throw new Error("Enter a load between 0 and 2000.");
  return x;
}
/** A block's details from a form: target, sets, loads, rest (a program's setup page, the builder, an Open week pick). */
function readSetup(key: string, g: string, data: Q): Setup {
  const s: Setup = { unit: data.load_unit ?? "kg", base: pos(data.base ?? 10, 1, repCap(g, key), "Target") };
  if (s.unit !== "kg" && s.unit !== "lb") throw new Error("Choose kg or lb.");
  if (key === "weighted" && !(8 <= s.base && s.base <= 12)) throw new Error("Choose a load allowing 8–12 clean reps.");
  if (["sets", "timed", "speed"].includes(key)) s.sets = pos(data.sets, key === "speed" ? 8 : 1, key === "speed" ? 10 : 50, "Set count");
  for (const field of key === "hybrid" ? ["Squat", "Press", "Deadlift"] : ["wave", "weighted", "speed"].includes(key) ? ["load"] : []) {
    let x: number;
    try { x = parseNumber(data[field] ?? ""); } catch { throw new Error("Enter a valid training load."); }
    if (!Number.isFinite(x) || !(0 <= x && x <= 2000) || (key === "hybrid" && !x)) throw new Error("Enter a valid training load.");
    s[field] = x;
  }
  if (!["wave", "weighted", "speed", "hybrid"].includes(key) && data.load) s.load = loadValue(data.load); // a chosen load, any daily mode
  if (["ladder", "pyramid"].includes(key) && data.sets !== undefined) s.sets = pos(data.sets, 1, 10, key === "ladder" ? "Ladders per workout" : "Pyramids per workout");
  // The rest between sets, run by the Launcher's set timer; for ladders and pyramids, said in the workout's description.
  // Ladders and pyramids (the user, 8 December 2026): 1–5 minutes between one ladder or pyramid and the next, and a
  // few seconds (0–30) after each rung or set before the next starts by itself.
  const climb = ["ladder", "pyramid"].includes(key);
  if (["sets", "ladder", "pyramid"].includes(key) && (data.rest_min !== undefined || data.rest_sec !== undefined)) {
    s.rest = pos(data.rest_min ?? 0, climb ? 1 : 0, climb ? 5 : 10, "Rest minutes") * 60 + (climb ? 0 : pos(data.rest_sec ?? 0, 0, 59, "Rest seconds"));
  }
  if (climb && data.rung !== undefined) s.rung = pos(data.rung, 0, 30, "Rest between reps");
  if (key === "hybrid") {
    for (const field of ["Push-up", "Pull-up"]) s[field] = pos(data[field], 1, repCap(field === "Push-up" ? "Push" : "Pull"), field + " max");
  }
  return s;
}

/** Weeks a block may run from a day before the last date, 9999-12-31. */
const weeksAllowed = (day: string) => Math.floor(daysBetween(day, "9999-12-31") / 7);

export function available(key: string): Record<string, string[]> {
  if (key === "hybrid") return { "Full body": ["Barbell & bodyweight"] };
  if (key === "hang") return { Supplemental: ["Dead hang"] };
  if (key === "rows") return { Pull: ["Ring row"] };
  return Object.fromEntries(LIBRARY[key].groups.map((g) => [g, GROUPS[g]]));
}

export function recordHint(plan: Plan, logs: WorkoutRecord[]): string {
  if (!logs.length) return "";
  const last = logs[logs.length - 1];
  // Two weekly comparisons without a gain (three complete weeks).
  if (plan.method === "wtb" && stall(plan, logs)) return "Two weekly comparisons in a row without a top-set gain. Take a few days off pulling, then retest.";
  if (plan.method === "rows" && Math.max(...logs.filter((_, i) => i % 3 === 0).at(-1)!.sets()) > 15) {
    return "Your row max passed 15. Lower the rings or elevate your feet and start a block at the new setup.";
  }
  if (plan.method === "weighted" && last.work[0].targets.length === 1) return "Retest saved. Use an 8–12 rep load for the next block.";
  if (plan.method === "emom") return last.met() ? "All ten rounds reached target. Next workout adds one rep to one round." : "Keep the same round targets next time.";
  if (plan.method === "redistribute" && !last.met()) return "Repeat this distribution next time. If it keeps stalling, rest and retest.";
  if (plan.method === "weighted" && last.work[0].targets.length > 1 && !last.met()) return "Repeat these five set targets before advancing.";
  return "";
}

/** Push, Pull, Legs, Supplemental or Mobility for an exercise of a plan. */
export function category(p: Plan, label: string): string {
  if (label === "Press") return "Push";
  if (p.group === "Mobility") return "Mobility";
  for (const [group, names] of Object.entries(GROUPS)) if (names.includes(label)) return group;
  for (const [group, config] of Object.entries((p.setup.companions ?? {}) as Setup)) {
    if ((config.moves as { name: string }[]).some((m) => m.name === label)) return group;
  }
  return p.group in GROUPS ? p.group : "Supplemental";
}

/** Training modes of a custom program. */
const DAILY_METHODS: Record<string, [string, string]> = {
  sets: [LIBRARY.sets.name, LIBRARY.sets.summary],
  emom: ["EMOM", "Start one set each minute and rest for the remainder of the minute."],
  pyramid: [LIBRARY.pyramid.name, LIBRARY.pyramid.summary],
  ladder: [LIBRARY.ladder.name, "Start at one rep and add one per rung. Restart at one when the next clean rung is out of reach."],
  distributed: ["Greasing the groove", "Spread easy reps through the day and tap to add them to your daily total."],
  max20: ["Three max-effort sets", "Do as many clean reps as you can in each of three sets. Rest 20 seconds between sets."],
  redistribute: [LIBRARY.redistribute.name, LIBRARY.redistribute.summary],
};
const styleName = (method: string) => (DAILY_METHODS[method] ?? [LIBRARY[method].name])[0];
function dailyModes(supplemental: string): Record<string, [string, string]> {
  if (!supplemental) return DAILY_METHODS;
  const keys = supplemental === "Dead hang" ? ["sets", "timed", "hang"] : ["sets", "timed"];
  return Object.fromEntries(keys.map((k) => [k, [LIBRARY[k].name, LIBRARY[k].instructions]]));
}

function weekdays(selected: readonly number[]): string {
  return '<fieldset class="pt-weekdays pt-day-buttons"><legend>Training days</legend>'
    + DAYS.map((name, i) => `<label><input aria-label="${name}" type="checkbox" name="d${i}" value="1"${selected.includes(i) ? " checked" : ""}><span>${name[0]}</span></label>`).join("")
    + `<label><input type="checkbox" name="dfree" data-freestyle value="1"${selected.length ? "" : " checked"}><span>Freestyle</span></label></fieldset>`;
}

/** Recommended frequency; a custom program's own sessions a week. */
function frequencyGuide(key: string, setup: Setup = {}): string {
  const frequency = setup.per_week ? String(setup.per_week) : key === "speed" ? "2–3" : String(LIBRARY[key].weekdays.length);
  return `<p>Recommended frequency · ${frequency} day${frequency === "1" ? "" : "s"} per week</p>`;
}

export type Done = { day: string; plan: number; category: string; exercise: string; sets: number[]; seconds: boolean; counted: boolean };
const total = (e: Done) => sum(e.sets);
const doneName = (e: Done) => (e.seconds ? e.exercise + " (seconds)" : e.exercise);

/** Workouts that run in their Launcher box: EMOM, and paused pull-ups with 2 minutes of rest between sets. */
const RUNS: Record<string, number[]> = { emom: [], paused: [120] };

export class PhysicalTraining {
  readonly data: PhysicalData;
  constructor(private store: import("../data/store").Store) { this.data = new PhysicalData(store); }

  /** Save a new block from a setup form (it starts on data.start). */
  private add(data: Q, extra: Setup = {}): string {
    const key = data.method ?? "";
    if (!(key in LIBRARY) || key === "mobility") throw new Error("Choose a program.");
    const groups = available(key);
    const [g, ...rest] = (data.movement ?? "").split("|");
    let name = exerciseName(rest.join("|"));
    if (!(g in groups) || ![...groups[g], "Custom"].includes(name)) throw new Error("Choose a movement.");
    if (name === "Custom") {
      name = (data.custom ?? "").trim();
      if (!name || name.length > 64 || ["rows", "hybrid", "hang"].includes(key)) throw new Error("Enter an exercise name of 1–64 characters.");
    }
    const start = parseDay(data.start ?? "");
    const weeks = pos(data.weeks, 1, weeksAllowed(start), "Weeks");
    let days = [0, 1, 2, 3, 4, 5, 6].filter((i) => data[`d${i}`] === "1");
    if (data.dfree === "1") days = [];
    else if (!days.length) throw new Error("Select at least one training day, or Freestyle.");
    const s = readSetup(key, g, data);
    Object.assign(s, extra);
    const id = this.data.addPlan(key, g, name, start, weeks, days, s);
    return url("/physical", { tab: "plan", added: id });
  }

  /** Greasing the groove saves itself once its day is over (the user, 2 December 2026): a past day with reps counted
   *  and no saved workout is saved with its totals, as Close day would have. Days before the block's latest saved
   *  workout are left alone, so no later workout's history changes. */
  closePast(today: string): void {
    if (this.closedBefore === today) return;
    for (const p of this.data.plans()) {
      const days = [...new Set(this.data.taps(p).map((t) => t.day))].filter((d) => d < today).sort();
      for (const day of days) {
        const logs = this.data.logs(p);
        const last = logs.at(-1);
        if (last && last.day >= day) continue;
        const work = prescription(p, logs);
        const totals = tapTotals(this.data.taps(p, day));
        if (!work.length || !work.every((w) => w.rep_step) || !work.some((w) => totals.get(w.label))) continue;
        this.data.saveRecord(p, day, work, work.map((w) => [[totals.get(w.label) ?? 0]]), "");
      }
    }
    this.closedBefore = today;
  }
  private closedBefore = "";

  /** The custom block builder's actions (the user, 7 December 2026): a day of the week planned, and the blocks saved,
   *  one per exercise and mode, on its days of the week for every week of the block, from Monday (today's, or the next). */
  private build(action: string, data: Q, today: string): string {
    const group = data.group ?? "";
    if (!(group in GROUPS)) throw new Error("Choose push, pull, legs or supplemental.");
    const weeks = blockWeeks(data);
    let slots = readWeek(data.cal ?? "", group);
    if (action === "calendar_day") {
      const day = pos(data.day, 0, 6, "Day");
      const chosen: Slot[] = [];
      for (let n = 0; n < DAY_SESSIONS; n++) {
        if (!data[`e${n}`] || data.remove === String(n)) continue; // Remove this session drops it
        const exercise = pos(data[`e${n}`], 0, GROUPS[group].length - 1, "Exercise");
        const method = data[`m${n}`] ?? "";
        const name = GROUPS[group][exercise];
        if (!(method in modesOf(group, name))) throw new Error(`${name} cannot be trained as ${styleName(method in DAILY_METHODS || method in LIBRARY ? method : "sets")}.`);
        if (chosen.some((c) => c.exercise === exercise && c.method === method)) throw new Error("A day holds each exercise and mode once.");
        chosen.push({ day, exercise, method });
      }
      slots = [...slots.filter((x) => x.day !== day), ...chosen];
      return url("/physical", { tab: "programming", group, step: "calendar", weeks: String(weeks), cal: writeWeek(slots) });
    }
    const items = weekItems(slots, group);
    if (!items.length) throw new Error("Place at least one session.");
    const monday = addDays(today, (7 - weekdayOf(today)) % 7); // the block's weeks run from Monday: today's, or the next
    const first = (day: number) => addDays(monday, day);
    let route = "";
    items.forEach(([name, method], k) => {
      const fields: Q = { method, movement: `${group}|${name}`, start: today, weeks: String(weeks), dfree: "1", base: data[`s${k}base`] ?? "1",
                          sets: data[`s${k}sets`] ?? (method === "ladder" || method === "pyramid" ? undefined : "3"), load: data[`s${k}load`] ?? "", rest_min: data[`s${k}restmin`], rest_sec: data[`s${k}restsec`],
                          rung: data[`s${k}rung`] };
      const dates = slots.filter((x) => GROUPS[group][x.exercise] === name && x.method === method)
        .flatMap((x) => Array.from({ length: weeks }, (_, w) => addDays(first(x.day), 7 * w))).sort();
      route = this.add(fields, { dates, total: dates.length });
    });
    return route;
  }

  /** The day's taps of each counted exercise into its logged workout. */
  private syncTaps(p: Plan, day: string): void {
    const record = this.data.logs(p).find((r) => r.day === day);
    if (!record) return;
    const totals = tapTotals(this.data.taps(p, day));
    this.data.setActual(p, day, record.work.map((w, i) => (w.rep_step ? [[totals.get(w.label) ?? 0]] : record.actual[i])));
  }

  /** A form's action (PhysicalTraining.save); `now` is the local time, "YYYY-MM-DDTHH:MM:SS". A refused action
   *  changes nothing. */
  save(data: Q, today: string, now: string): string {
    const saved = this.store.checkpoint();
    try {
      return this.apply(data, today, now);
    } catch (error) {
      this.store.rollback(saved);
      throw error;
    }
  }

  private apply(data: Q, today: string, now: string): string {
    const action = data.action;
    if (action === "calendar_day" || action === "schedule_calendar") return this.build(action, data, today);
    if (action === "week_plan") { // Open week: this week's workouts per category, 0–7 each
      const values = CATEGORIES.map((c) => pos(data[c.toLowerCase()], 0, 7, `${c} workouts`));
      this.store.setPreference(WEEK_KEY + addDays(today, -weekday(today)), values.reduce((packed, v) => 10 * packed + v, 0));
      return "/physical?tab=plan";
    }
    if (action === "open_pick") return this.openPick(data, today);
    if (action === "open_drop") {
      this.dropPick(this.data.plan(data.id ?? 0), today);
      return "/physical?tab=plan";
    }
    if (action === "log_premade") return this.logPremade(data, today);
    if (action === "add") return this.add({ ...data, start: today });
    if (action === "add_mobility") { // a fixed block: four weeks of three workouts
      const focus = data.focus ?? "";
      if (focus !== "rotation" && !(focus in MOBILITY)) throw new Error("Choose a mobility focus.");
      const days = data.dfree === "1" ? [] : [0, 1, 2, 3, 4, 5, 6].filter((i) => data[`d${i}`] === "1");
      if (data.dfree !== "1" && days.length !== 3) throw new Error("Choose three training days, or Freestyle.");
      this.data.addPlan("mobility", "Mobility", focus === "rotation" ? MOBILITY_ROTATION : focus, today, LIBRARY.mobility.weeks, days, { focus });
      return "/physical?tab=plan";
    }
    const p = this.data.plan(data.id ?? 0);
    const logs = this.data.logs(p);
    const last = logs.at(-1);
    if (action === "discard") {
      if (data.confirm !== "discard") throw new Error("Tick the box to confirm that the program and its workouts are deleted.");
      this.data.deletePlan(p);
      return url("/physical", { tab: "plan", discarded: p.exercise });
    }
    if (action === "end") {
      p.setup.ended = last && last.day > today ? last.day : today;
      this.data.updatePlan(p);
      return url("/physical", { tab: "block", id: p.id });
    }
    if (action === "manage" && p.setup.dates) { // a planned block keeps its dates: it is paused or included, its load changed
      if (p.method === "sets" && (data.load ?? "") !== "") p.setup.load = loadValue(data.load!);
      this.data.updatePlan(p, { weeks: p.weeks, enabled: data.enabled === "1", days: p.days });
      return "/physical?tab=plan";
    }
    if (action === "manage") {
      if (data.weeks === undefined) throw new Error("'weeks'");
      const weeks = pos(data.weeks, 1, weeksAllowed(p.start), "Weeks");
      if (logs.length > p.parts * weeks) throw new Error("The block must include all its logged workouts.");
      let days = [0, 1, 2, 3, 4, 5, 6].filter((i) => data[`d${i}`] === "1");
      const on = data.enabled === "1";
      if (data.dfree === "1") days = [];
      else if (!days.length && on) throw new Error("Select the training days to use when this block is active, or Freestyle.");
      else if (!days.length) days = p.days;
      if (p.method === "sets" && (data.load ?? "") !== "") p.setup.load = loadValue(data.load!);
      if (JSON.stringify(days) !== JSON.stringify(p.days) || on !== p.enabled) {
        let effective = p.start > today ? p.start : today;
        if (last && last.day === today) effective = addDays(today, 1);
        p.setup.schedule = [...p.scheduleVersions().filter((v) => v[0] < effective), [effective, days, on]];
      }
      this.data.updatePlan(p, { weeks, enabled: on, days });
      return "/physical?tab=plan";
    }
    if (action === "reopen") { // today's closed counter back to counting; its reps stay
      const day = parseDay(data.day ?? "");
      const record = logs.find((r) => r.day === day);
      if (day !== today || !record || !record.work.every((w) => w.rep_step)) throw new Error("Only today's closed day can be reopened.");
      if (last && last.day > day) throw new Error("A later workout already uses this history.");
      this.data.deleteRecord(p, day);
      return url("/physical", { tab: "work", id: p.id, day });
    }
    if (action === "tap" || action === "untap" || action === "close") {
      const day = parseDay(data.day ?? "");
      if (day !== today || !(p.start <= today && today <= p.end)) throw new Error("Reps are counted on the day, while the block runs.");
      const record = logs.find((r) => r.day === day);
      const work = record ? record.work : prescription(p, logs.filter((r) => r.day < day));
      if (record && work.every((w) => w.rep_step)) throw new Error("This day is closed and its workout saved.");
      if (action === "close") {
        if (!work.every((w) => w.rep_step)) throw new Error("Log this workout with its form.");
        const totals = tapTotals(this.data.taps(p, day));
        if (!work.some((w) => totals.get(w.label))) throw new Error("Save some reps before closing the day.");
        this.data.saveRecord(p, day, work, work.map((w) => [[totals.get(w.label) ?? 0]]), "");
        return url("/physical", { tab: "work", id: p.id, day, saved: 1 });
      }
      const label = data.label ?? "";
      if (!work.some((w) => w.rep_step && w.label === label)) throw new Error("Choose an exercise counted in this workout.");
      if (action === "tap") {
        const reps = pos(data.reps, 1, 9999, "Reps");
        const size = pos(data.size ?? reps, 1, 999, "Reps per press");
        this.data.tap(p, day, label, now, reps, size);
      } else {
        this.data.untap(p, day, label);
      }
      this.syncTaps(p, day);
      return url("/physical", { tab: "work", id: p.id, day });
    }
    if (action === "log_part") { // one side of a one-sided exercise, saved when its sets are done
      const day = parseDay(data.day ?? "");
      if (day !== today || !(p.start <= today && today <= p.end) || (last && last.day > day)) throw new Error("Sides are logged on the day, while the block runs.");
      const record = logs.find((r) => r.day === day);
      const work = record ? record.work : prescription(p, logs);
      const i = pos(data.part, 0, work.length - 1, "Part");
      // The values trimmed, a side logged once, at least one rep.
      if (record?.actual[i]?.length) throw new Error("This side is already logged.");
      const values = work[i].targets.map((_, j) => (data[`r${i}_${j}`] ?? "").trim());
      if (!values.every((v) => /^[0-9]{1,5}$/.test(v))) throw new Error("Enter a whole number for each set. Use 0 for a missed set.");
      if (!values.some((v) => Number(v))) throw new Error("Log at least one completed rep or second.");
      const actual = record ? record.actual : work.map(() => []);
      actual[i] = values.map((v) => [Number(v)]);
      this.data.saveRecord(p, day, work, actual, record?.note ?? "");
      return url("/physical", { tab: "work", id: p.id, day, saved: 1 });
    }
    if (action === "log_mobility") { // the time held today, in seconds, added to the day's total (one per exercise)
      const day = parseDay(data.day ?? "");
      if (p.method !== "mobility" || day !== today || !(p.start <= today && today <= p.end) || (last && last.day > day)) throw new Error("Mobility holds are timed on the day, while the block runs.");
      const record = logs.find((r) => r.day === day);
      const work = record ? record.work : prescription(p, logs);
      const added = work.map((_, i) => {
        const holds = (data[`h${i}`] ?? "").trim().split(/\s+/).filter((v) => v);
        if (!holds.every((v) => /^[0-9]{1,5}$/.test(v))) throw new Error("Each hold is a whole number of seconds.");
        return sum(holds.map(Number));
      });
      if (!added.some((seconds) => seconds)) throw new Error("Hold at least once before ending the workout.");
      // One total a workout (the user, 8 December 2026); a workout saved before as several holds is added up.
      const actual = added.map((seconds, i) => {
        const total = seconds + sum((record?.actual[i] ?? []).flat());
        return total ? [[total]] : [];
      });
      this.data.saveRecord(p, day, work, actual, record?.note ?? "");
      return url("/physical", { tab: "work", id: p.id, day, saved: 1 });
    }
    if (action !== "log") throw new Error("Unknown workout action.");
    const day = parseDay(data.day ?? "");
    const old = logs.find((r) => r.day === day);
    if (day > today || !(old || (p.start <= day && day <= p.end && (p.scheduled(day) || p.freestyleOn(day) || day === today)))) {
      throw new Error("Choose a workout dated today or a scheduled day before it.");
    }
    if (last && last.day > day) throw new Error("A later workout already uses this history. Only the latest entry can be corrected.");
    if (old && data.edit !== "1") return url("/physical", { tab: "work", id: p.id, day });
    const work = old ? old.work : prescription(p, logs);
    if (!work[0].targets.length) throw new Error(work[0].cue);
    const totals = tapTotals(this.data.taps(p, day));
    const actual: number[][][] = [];
    work.forEach((group, i) => {
      if (group.rep_step) { actual.push([[totals.get(group.label) ?? 0]]); return; }
      const fields: number[][] = [];
      const bulk = group.targets.length > 15 ? (data[`series${i}`] ?? "").split(/\s+/).filter((v) => v) : null;
      if (bulk !== null && bulk.length !== group.targets.length) throw new Error(`Enter ${group.targets.length} set results.`);
      for (let j = 0; j < group.targets.length; j++) {
        const raw = bulk !== null ? bulk[j] : (data[`r${i}_${j}`] ?? "").trim();
        if (!raw && group.optional && j >= group.targets.length - group.optional) { fields.push([]); continue; }
        const values = group.ladders ? raw.split(/[, /]+/) : [raw];
        if (values.length > 200 || !values.every((v) => /^[0-9]{1,5}$/.test(v))) throw new Error("Enter a whole number for each set. Use 0 for a missed set.");
        fields.push(values.map(Number));
      }
      actual.push(fields);
    });
    if (["wtb", "rows", "pull", "weighted"].includes(p.method) && !actual[0].some((field) => sum(field))) throw new Error("Enter the completed working reps.");
    if (p.method === "wtb" && !actual[0][1][0]) throw new Error("Enter your actual top set.");
    if (!actual.some((group) => group.some((field) => field.some((n) => n)))) throw new Error("Log at least one completed rep or second.");
    this.data.saveRecord(p, day, work, actual, (data.note ?? "").trim().slice(0, 2000));
    return url("/physical", { tab: "work", id: p.id, day, saved: 1 });
  }

  /** The page for a query: its title and body. */
  page(q: Q, today: string, cues: string): { title: string; body: string } {
    let tab = q.tab ?? "plan";
    if (tab === "library") tab = "programming";
    const tabs: [string, string][] = [["plan", "Launcher"], ["progress", "Recap"], ["programming", "Programming"]];
    const titles: Record_<string> = { ...Object.fromEntries(tabs), work: "Workout", setup: "New program", calendar: "Training calendar", block: "Training block", details: "Workout details" };
    const open = this.openWeek;
    let nav = "";
    if (tabs.some(([k]) => k === tab)) {
      nav = '<nav class="training-switch" data-auto-hide aria-label="Physical training view">' + tabs.map(([key, name]) =>
        `<a data-swap href="/physical?tab=${key}"${tab === key ? ' aria-current="page"' : ""}><span class="visually-hidden">${name}</span></a>`).join("") + "</nav>";
    }
    let body: string;
    // Open week has no programs to make: Programming keeps the guidelines and the exercise library.
    if (tab === "programming") body = open ? programmingReference() : programmingPage(q);
    else if (tab === "details") body = this.details(q);
    else if (tab === "setup") body = setupPage(q.method ?? "", today, q.unit ?? "kg", q.movement ?? "");
    else if (tab === "work") {
      const p = this.data.plan(q.id ?? 0);
      const day = q.day ? parseDay(q.day) : today;
      body = workPage(p, day, this.data.logs(p), today, q.edit === "1", this.data.taps(p, day), cues, (l, d) => this.data.tapSize(l, d));
      if (q.saved === "1") body = '<p class="notice saved" role="status">Workout saved.</p>' + body;
    } else if (tab === "progress") body = this.recap(today);
    else if (tab === "calendar") body = this.calendar(q, today);
    else if (tab === "block") body = this.block(this.data.plan(q.id ?? 0), today);
    else if (tab === "plan") {
      body = (open ? this.openWeekPanel(today, cues) : this.schedule(today, cues)) + this.premadePanel(today, cues, q.premade ?? ""); // Quick log removed; Daily stretching moved to the Launcher's habits (the user, 3 December 2026)
      if (q.saved === "1") body = '<p class="notice saved" role="status">Session saved.</p>' + body;
      if (q.discarded) body = `<p class="notice saved" role="status">${escape(q.discarded)} discarded.</p>` + body;
    } else throw new Error("Choose a Physical training view.");
    const title = titles[tab] ?? "Physical training";
    return { title, body: `<div class="page-head"><h1>${title}</h1></div>` + body + nav };
  }

  private listing(): [Plan, WorkoutRecord[]][] { return this.data.plans().map((p) => [p, this.data.logs(p)]); }

  /** One box per category: each running program's parts today with their tool, then its place and button. */
  private todayPanel(listing: [Plan, WorkoutRecord[]][], today: string, cues: string): string {
    const sections: Record<string, string[]> = Object.fromEntries(CATEGORIES.map((c) => [c, []]));
    listing = listing.filter(([p]) => p.enabled && p.start <= today && today <= p.end);
    const resting = new Set(rotationRest(listing, today).map((p) => p.id));
    for (const [p, logs] of listing) {
      if (resting.has(p.id)) continue;
      for (const [c, html] of this.planItems(p, logs, today, cues)) sections[c].push(html);
    }
    const intro = Object.values(sections).some((s) => s.length) ? "" : "<p>No program currently running, scroll right to Programming to get started.</p>";
    const columns = Object.entries(sections).map(([c, items]) => `<fieldset class="pt-ppl-part ${c.toLowerCase()}" id="today-${c.toLowerCase()}"><legend>${c}</legend>`
      + (items.join("") || '<p class="pt-rest">No program</p>') + "</fieldset>").join("");
    return panel("Today", `${intro}<div class="pt-ppl">${columns}</div>`);
  }

  /** A plan's items on the Launcher today, each with its category: its parts with their tools, then its place and
   *  button unless the parts run themselves. */
  private planItems(p: Plan, logs: WorkoutRecord[], today: string, cues: string): [string, string][] {
    const out: [string, string][] = [];
    const record = logs.find((r) => r.day === today);
    const work = record ? record.work : prescription(p, logs.filter((r) => r.day < today));
    const openToday = escape(url("/physical", { tab: "work", id: p.id, day: today }));
    const onDay = p.scheduled(today) || p.freestyleOn(today);
    const taps = this.data.taps(p, today);
    const sided = p.method === "sets" && SIDED.has(p.exercise) && work.length === 2;
    const timed = p.method === "sets" && !sided && work.length === 1 && Number(p.setup.rest) > 0; // straight sets with a rest chosen
    const climbs = work.length === 1 && ["ladder", "pyramid"].includes(work[0].method || p.method); // run by the clock too (the user, 7 December 2026)
    // Mobility's hold timer runs in its box too, also on a day off (the user, 8 December 2026).
    if (p.method === "mobility" && !logs.some((r) => r.day > today)) {
      out.push(["Mobility", `<div class="pt-item"><p class="pt-item-head"><span>${escape(work[0].label)}</span><span>${escape(styleName(p.method))}${record ? " ✓" : ""}</span></p>`
        + mobilityRun(p, work, record ?? null, cues, today) + "</div>"]);
      return out;
    }
    const runsItself = (work.length === 1 && ((work[0].method || p.method) in RUNS || timed || climbs) && !!work[0].targets.length) || work.every((w) => w.rep_step) || sided;
    if (sided) {
      out.push([category(p, p.exercise), `<div class="pt-item"><p class="pt-item-head"><span>${escape(p.exercise).replaceAll("-", "‑")}</span>`
        + `<span>${escape(styleName(p.method))}${record && record.actual.every((a) => a.length) ? " ✓" : ""}</span></p>`
        + sidesRun(p, work, record ?? null, cues, today) + "</div>"]);
      return out;
    }
    const closed = !!record && work.every((w) => w.rep_step);
    work.forEach((w, i) => {
      const method = w.method || p.method;
      let tool: string;
      if (w.rep_step) tool = counter(p, w, today, taps, this.data.tapSize(w.label, w.rep_step), true, closed);
      else if (record && runsItself && climbs) tool = climbRecap(record.actual[i] ?? [], method);
      else if (record && runsItself) tool = runRecap(w, record.sets(i), method === "emom" ? "rounds" : "sets");
      else if (record) tool = "<p>" + record.sets(i).join(", ") + "</p>";
      else if (runsItself && method === "emom") tool = emom(p, i, w, cues, today);
      else if (runsItself && climbs) tool = climbRun(p, i, w, method, cues, today, Number(p.setup.rest ?? (method === "ladder" ? 30 : 0)), Number(p.setup.rung ?? RUNG_REST));
      else if (runsItself) tool = method in RUNS ? setsRun(p, i, w, cues, today, RUNS[method][0]) : setsRun(p, i, w, cues, today, Number(p.setup.rest), false);
      else {
        const unit = ["timed", "hang"].includes(method) ? "s" : "reps";
        tool = w.targets.length && new Set(w.targets).size === 1 && w.targets[0] ? `<p>${w.targets.length} × ${w.targets[0]} ${unit}</p>` : `<p>${escape(w.cue)}</p>`;
      }
      out.push([category(p, w.label), `<div class="pt-item"><p class="pt-item-head"><span>${escape(w.label).replaceAll("-", "‑")}</span>`
        + `<span>${escape(styleName(method))}${record ? " ✓" : ""}</span></p>${tool}</div>`]);
    });
    if (runsItself) return out;
    // An Open week workout has no block, so no place in one.
    const doneCount = logs.length - (record ? 1 : 0);
    let where = p.setup.open ? "" : `Week ${Math.floor(doneCount / p.parts) + 1} of ${p.weeks} · part ${doneCount % p.parts + 1} of ${p.parts}`;
    let action: string;
    if (record) action = `<a class="button secondary rect" data-swap href="${openToday}">Logged ✓ · open</a>`;
    else if (onDay) action = `<a class="button rect pt-start" data-swap href="${openToday}">Start workout</a>`;
    else {
      const upcoming = Array.from({ length: 14 }, (_, d) => addDays(today, d + 1)).find((d) => p.scheduled(d));
      where += upcoming ? ` · next ${strftime(upcoming, "%a %d %b")}` : "";
      action = `<a class="button secondary rect" data-swap href="${openToday}">Train today anyway</a>`;
    }
    out.push([category(p, p.exercise), `<div class="pt-plan-line">${where ? `<small>${where}</small>` : ""}${action}</div>`]);
    return out;
  }

  schedule(today: string, cues: string): string {
    return this.todayPanel(this.listing().filter(([p]) => today <= p.end && !p.setup.open), today, cues);
  }

  // ---- Open week (the user, 8 December 2026): no blocks. Each week has a target number of workouts per category,
  // and each day the workout is chosen on the Launcher. A chosen exercise and mode is an open plan (setup.open), kept
  // for the next time it is chosen so its progression and settings carry over; setup.on is the day it is chosen for.

  /** Settings → Programming: Open week rather than the daily program. */
  get openWeek(): boolean { return Number(this.store.preference(OPEN_WEEK)) === 1; }

  /** The week's targets per category (CATEGORIES' order), 0–7 each; a week not set yet keeps the latest earlier one's.
   *  Saved as one preference per week, a digit per category ("open_week_<Monday>" = 32104: Push 3 … Mobility 4). */
  weekTargets(monday: string): number[] {
    let value = this.store.preference(WEEK_KEY + monday);
    if (value === undefined) {
      const earlier = [...this.store.preferences.keys()].filter((k) => k.startsWith(WEEK_KEY) && k.slice(WEEK_KEY.length) < monday).sort().at(-1);
      value = earlier ? this.store.preference(earlier) : 0;
    }
    return CATEGORIES.map((_, i) => Math.floor(Number(value) / 10 ** (CATEGORIES.length - 1 - i)) % 10);
  }

  /** Workouts done in the week from `monday`, per category: one per plan and day, Mobility by its time under tension
   *  (mobilityCredits). */
  weekDone(monday: string): Record<string, number> {
    const end = addDays(monday, 7), entries = this.entries();
    const done: Record<string, number> = Object.fromEntries(CATEGORIES.map((c) => [c, 0]));
    const counted = new Set<string>();
    for (const e of entries) {
      if (e.day < monday || e.day >= end || e.category === "Mobility") continue;
      const key = `${e.category}\u0000${e.plan}\u0000${e.day}`;
      if (!counted.has(key)) done[e.category]++;
      counted.add(key);
    }
    const holds = entries.filter((e) => e.category === "Mobility").map((e) => ({ day: e.day, label: e.exercise, seconds: total(e) }));
    mobilityCredits(holds).forEach((credit, i) => { if (holds[i].day >= monday && holds[i].day < end) done.Mobility += credit; });
    done.Mobility = Math.round(done.Mobility * 10) / 10;
    return done;
  }

  /** The exercises trained in the week from `monday` (a one-sided exercise by its name). */
  private trainedIn(monday: string): Set<string> {
    const end = addDays(monday, 7);
    return new Set(this.entries().filter((e) => e.day >= monday && e.day < end).map((e) => e.exercise.replace(/ · (left|right)$/, "")));
  }

  /** A category's five exercises with the most Open week workouts (all modes together), the latest first on a tie. */
  private frequent(group: string): string[] {
    const tally = new Map<string, { count: number; last: string }>();
    for (const [p, logs] of this.listing()) {
      if (!p.setup.open || !logs.length || p.group !== group) continue;
      const seen = tally.get(p.exercise) ?? { count: 0, last: "" };
      tally.set(p.exercise, { count: seen.count + logs.length, last: [seen.last, logs.at(-1)!.day].sort()[1] });
    }
    return [...tally].sort(([, a], [, b]) => b.count - a.count || (a.last < b.last ? 1 : a.last > b.last ? -1 : 0)).slice(0, 5).map(([name]) => name);
  }

  private openPlan(group: string, name: string, mode: string): Plan | undefined {
    return this.data.plans().find((p) => p.setup.open && p.group === group && p.exercise === name && p.method === mode);
  }

  /** A chosen workout taken off today, while nothing of it is logged; a plan never trained is deleted. */
  private dropPick(p: Plan, today: string): void {
    if (!p.setup.open || p.setup.on !== today) throw new Error("Choose one of today's workouts.");
    if (this.data.logs(p).some((r) => r.day === today) || this.data.taps(p, today).length) throw new Error("This workout is under way today, so it stays.");
    if (!this.data.logs(p).length && !this.data.taps(p).length) return this.data.deletePlan(p);
    delete p.setup.on;
    this.data.updatePlan(p);
  }

  /** Choose a workout for today: an exercise and its mode (a category's window), with the mode's details when given
   *  (Details), else those of the last time or the usual ones; `replace` names a choice it replaces. */
  private openPick(data: Q, today: string): string {
    const [group, name] = openExercise(data.exercise ?? "");
    const modes = openModes(group, name), mode = data.mode ?? "";
    if (!(mode in modes)) throw new Error(`Choose a training mode for ${name}.`);
    const before = this.openPlan(group, name, mode)?.setup;
    const setup: Setup = group === "Mobility" ? { focus: Object.keys(MOBILITY).find((goal) => MOBILITY[goal].includes(name)) }
      : data.s0base === undefined && data.s0load === undefined ? before ? { ...before } : usualSetup(name, mode)
      : readSetup(mode, group, { base: data.s0base ?? "1", sets: data.s0sets ?? (mode === "ladder" || mode === "pyramid" ? undefined : "3"),
                                 load: data.s0load ?? "", rest_min: data.s0restmin, rest_sec: data.s0restsec, rung: data.s0rung });
    if (data.replace) this.dropPick(this.data.plan(data.replace), today);
    const p = this.openPlan(group, name, mode);
    if (p && this.data.logs(p).some((r) => r.day === today)) throw new Error(`${name} · ${modes[mode][0]} is already done today.`);
    Object.assign(setup, { open: true, on: today });
    if (p) {
      p.setup = setup;
      this.data.updatePlan(p);
    } else this.data.addPlan(mode, group, name, today, 1, [], setup);
    return "/physical?tab=plan";
  }

  /** The Launcher in Open week: the week's target button and window at the top right, and a box per category with
   *  the week's bar. Tapping a box opens its window, the exercise and the mode (the user, 8 December 2026); once
   *  chosen, the box shows the workout with Start workout for the rest of the day. */
  private openWeekPanel(today: string, cues: string): string {
    const monday = addDays(today, -weekday(today));
    const targets = this.weekTargets(monday), done = this.weekDone(monday), trained = this.trainedIn(monday);
    const sections: Record<string, string[]> = Object.fromEntries(CATEGORIES.map((c) => [c, []]));
    const picks: Record<string, Plan | null> = Object.fromEntries(CATEGORIES.map((c) => [c, null]));
    for (const [p, logs] of this.listing()) {
      if (!p.setup.open || p.setup.premade || !(p.setup.on === today || logs.some((r) => r.day === today))) continue;
      for (const [c, html] of this.planItems(p, logs, today, cues)) sections[c].push(html);
      if (logs.some((r) => r.day === today) || this.data.taps(p, today).length) continue;
      // Not started yet: it can still be changed, taken off (in the window) or given other details.
      const c = category(p, p.exercise);
      picks[c] = p;
      sections[c].push(`<div class="pt-open-edit"><button type="button" class="rect secondary" popovertarget="pt-pick-${c.toLowerCase()}">Change</button>`
        + (p.method === "mobility" ? "" : link("Details", { tab: "details", exercise: `${p.group}|${p.exercise}`, mode: p.method })) + "</div>");
    }
    const columns = CATEGORIES.map((c, i) => {
      const bar = weekBar(done[c], targets[i]);
      const body = sections[c].length ? bar + sections[c].join("")
        : `<button type="button" class="pt-box-open" popovertarget="pt-pick-${c.toLowerCase()}">${bar}<span class="pt-box-hint">Tap to choose today's workout</span></button>`;
      const window = sections[c].length && !picks[c] ? "" : pickWindow(c, trained, this.frequent(c), picks[c]);
      return `<fieldset class="pt-ppl-part ${c.toLowerCase()}" id="today-${c.toLowerCase()}"><legend>${c}</legend>${body}${window}</fieldset>`;
    }).join("");
    const most = Math.max(...targets);
    const button = `<button type="button" class="pt-week-target" popovertarget="pt-week-plan" aria-label="Workouts planned this week">`
      + `<strong>${most}</strong><small>a week</small></button>`;
    const head = `<div class="card-head"><h2>Current week</h2>${button}</div>`;
    return `<article class="panel settings section pt-panel">${head}<div class="pt-ppl">${columns}</div></article>` + weekWindow(targets);
  }

  /** Details: a chosen exercise and mode's sets, reps, rest and load, from the last time. */
  private details(q: Q): string {
    const [group, name] = openExercise(q.exercise ?? "");
    const modes = openModes(group, name), mode = q.mode ?? "";
    if (!(mode in modes) || group === "Mobility") throw new Error(`Choose a training mode for ${name}.`);
    const fields = specificFields(0, group, name, mode, this.openPlan(group, name, mode)?.setup);
    return panel(`${name} · ${modes[mode][0]}`, form("open_pick", fields, "Save details", { exercise: q.exercise, mode }))
      + `<div class="actions">${link("Back to Launcher", { tab: "plan" })}</div>`;
  }

  // ---- Premade workouts (the user, 8 December 2026; premade.ts): each one's plan (`setup.premade`, open-ended) keeps
  // its workouts; the exercises are chosen each time, the last ones first.

  private premadePlan(key: string): Plan | undefined { return this.data.plans().find((p) => p.setup.premade === key); }

  /** A premade workout saved: its exercises and how many steps were done (End workout saves the steps so far). */
  private logPremade(data: Q, today: string): string {
    const key = data.workout ?? "", w = PREMADE[key];
    if (!w) throw new Error("Choose a premade workout.");
    const moves = w.slots.map((slot, i) => {
      const name = data[`m${i}`] ?? "";
      if (!slot.choices.includes(name)) throw new Error(`Choose a ${slot.group.toLowerCase()} exercise.`);
      return name;
    });
    const steps = pos(data.steps, 1, w.blocks.flat().length, "Steps done");
    let p = this.premadePlan(key);
    if (p && this.data.logs(p).some((r) => r.day === today)) throw new Error(`${w.name} is already done today.`);
    p ??= this.data.plan(this.data.addPlan("premade", "Full body", w.name, today, 1, [], { open: true, premade: key }));
    const work = moves.map((name, i) => part(name, premadeShape(w), slotTargets(w, i), { method: "premade" }));
    this.data.saveRecord(p, today, work, work.map((x) => x.targets.slice(0, steps).map((t) => [t])), "");
    return url("/physical", { tab: "plan", saved: "1", premade: key }) + "#premade";
  }

  /** Under the Launcher: the premade workouts in a drop-down, each with its time, volume and intensity; opened, what
   *  it is, its exercises to choose and its runner, or what was done today. `shown` opens one (just saved). */
  private premadePanel(today: string, cues: string, shown: string): string {
    const items = Object.entries(PREMADE).map(([key, w]) => {
      const p = this.premadePlan(key), logs = p ? this.data.logs(p) : [];
      const record = logs.find((r) => r.day === today);
      const last = logs.at(-1)?.work.map((x) => x.label) ?? [];
      const head = `<summary><span class="pt-premade-name">${escape(w.name)}${record ? " ✓" : ""}</span><span class="pt-premade-meta">`
        + `<span class="pt-premade-time">${premadeMinutes(w)} min</span>${score("Volume", w.volume)}${score("Intensity", w.intensity)}</span></summary>`;
      const body = `<p>${escape(w.about)}</p><p class="pt-premade-shape">${escape(premadeShape(w))}</p>`
        + (record ? premadeRecap(record) : premadeRun(key, w, w.slots.map((s, i) => (s.choices.includes(last[i]) ? last[i] : s.choices[0])), cues));
      return `<details class="pt-premade-item"${key === shown ? " open" : ""}>${head}${body}</details>`;
    }).join("");
    return `<details class="panel settings section pt-panel pt-premade" id="premade"${shown in PREMADE ? " open" : ""}><summary><h2>Premade workouts</h2></summary>`
      + `<p class="pt-premade-key">Time · volume · intensity</p>${items}</details>`;
  }

  /** Each running block: its place and progress, hints, the inspector and block management. */
  blocks(today: string): string {
    const running = this.listing().filter(([p]) => today <= p.end && !p.setup.open)
      .sort((a, b) => CATEGORIES.indexOf(category(a[0], a[0].exercise)) - CATEGORIES.indexOf(category(b[0], b[0].exercise)));
    const cards = running.map(([p, logs]): [string, string] => {
      const hint = recordHint(p, logs);
      const state = !p.enabled ? "Paused" : p.setup.dates ? "Planned" : p.days.length ? "Scheduled" : "Freestyle";
      const at = Math.min(logs.length, p.totalParts - 1);
      const fields = (p.setup.dates ? "" : number("Block length in weeks", "weeks", p.weeks, 1, weeksAllowed(p.start), "1", true) + frequencyGuide(p.method, p.setup) + weekdays(p.days))
        + `<label class="pt-check"><input type="checkbox" name="enabled" value="1"${p.enabled ? " checked" : ""}> Include in workouts</label>`
        + (p.method === "sets" ? number(`Load (${p.setup.unit})`, "load", shortText(p.setup.load ?? 0), 0, 2000, "0.5") : "");
      const ending = form("end", "<p>The block stops today; its workouts stay in the training calendar.</p>", "End block now", { id: p.id });
      const discard = form("discard", '<p>Deletes the program and every workout logged in it.</p><label class="pt-check">'
        + '<input type="checkbox" name="confirm" value="discard" required> Delete it for good</label>', "Discard program", { id: p.id })
        .replace('<button class="rect">', '<button class="rect danger">');
      return [category(p, p.exercise), `<article class="pt-block-card"><h3>${escape(p.exercise)}</h3><p class="pt-part-kind">${escape(LIBRARY[p.method].name)}</p>`
        + `<p>${state} · week ${Math.floor(at / p.parts) + 1} of ${p.weeks}, part ${at % p.parts + 1} of ${p.parts}` + (p.days.length ? " · " + p.days.map((i) => DAYS[i]).join(", ") : "") + "</p>"
        + `<p>${logs.length} / ${p.totalParts} workouts logged</p><progress value="${logs.length}" max="${Math.max(p.totalParts, 1)}"></progress>`
        + (hint ? `<p class="notice">${hint}</p>` : "")
        + `<div class="actions">${link("Inspect block", { tab: "block", id: String(p.id) })}</div>`
        + `<details><summary>Manage block</summary>${form("manage", fields, "Save block", { id: p.id })}${ending}${discard}</details></article>`];
    });
    // Current active blocks (the user, 3 December 2026): one box holding a panel per category, its blocks side by side,
    // one a swipe, the neighbours showing at the edges.
    return '<article class="panel pt-panel pt-blocks"><h2>Current active blocks</h2>' + CATEGORIES.map((c) => {
      const mine = cards.filter(([group]) => group === c).map(([, card]) => card);
      const body = mine.length ? `<div class="pt-block-row">${mine.join("")}</div>`
        : `<p class="pt-rest">No active block. ${link("Program one", { tab: "programming", group: c })}</p>`;
      return `<section class="pt-macro" aria-label="${c} blocks"><h3><span class="pt-dot ${c.toLowerCase()}"></span>${c}`
        + `${mine.length > 1 ? `<small>${mine.length} blocks</small>` : ""}</h3>${body}</section>`;
    }).join("") + "</article>";
  }

  calendar(q: Q, today: string): string {
    const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(q.month ?? "") ? `${q.month}-01` : today.slice(0, 8) + "01";
    const listing = this.listing();
    const byDay = new Map<string, Plan[]>();
    for (const [p, logs] of listing) for (const r of logs) byDay.set(r.day, [...(byDay.get(r.day) ?? []), p]);
    let grid = '<div class="pt-month"><div class="pt-month-head">' + DAYS.map((d) => `<span>${d[0]}</span>`).join("") + "</div>";
    grid += '<span class="pt-cell blank"></span>'.repeat(weekday(month));
    for (let d = month; d.slice(0, 7) === month.slice(0, 7); d = addDays(d, 1)) {
      const done = byDay.get(d) ?? [];
      const marks = done.flatMap((p) => (p.setup.premade ? this.data.logs(p).find((r) => r.day === d)!.work.map((w) => category(p, w.label)) : [category(p, p.exercise)])
        .map((c) => [p, c] as const)).map(([p, c]) => `<a class="pt-dot ${c.toLowerCase()}" data-swap href="${escape(url("/physical", { tab: "work", id: p.id, day: d }))}" aria-label="${escape(p.exercise)}"></a>`).join("");
      grid += `<span class="pt-cell${d === today ? " today" : ""}${done.length ? " trained" : ""}"><small>${Number(d.slice(8))}</small><span class="pt-dots">${marks}</span></span>`;
    }
    grid += "</div>";
    const previous = addDays(month, -1).slice(0, 7), following = addDays(month, 32).slice(0, 7);
    const nav = link("‹", { tab: "calendar", month: previous }) + `<strong>${strftime(month, "%B %Y")}</strong>` + link("›", { tab: "calendar", month: following });
    const key = '<p class="pt-key">' + CATEGORIES.map((c) => `<span><span class="pt-dot ${c.toLowerCase()}"></span> ${c}</span>`).join("") + "</p><p>Tap a mark to open that workout.</p>";
    // The blocks are on the Recap, under Current active blocks (the user, 3 December 2026).
    const html = panel("Logged workouts", `<div class="pt-month-nav">${nav}</div>${grid}${key}`);
    return html + `<div class="actions">${link("Back to Launcher", { tab: "plan" })}</div>`;
  }

  block(p: Plan, today: string): string {
    const logs = this.data.logs(p);
    const done = this.entries([p]).filter((e) => e.plan === p.id);
    const state = p.finished ? "Completed" : p.setup.ended && today >= p.end ? "Ended" : "Running";
    const span = logs.length ? `${strftime(logs[0].day, "%d %b %Y")} – ${strftime(logs.at(-1)!.day, "%d %b %Y")}` : `started ${strftime(p.start, "%d %b %Y")}`;
    const tiles: [string, string][] = [[p.setup.open ? String(logs.length) : `${logs.length} / ${p.totalParts}`, "Workouts"], [withCommas(sum(done.filter((e) => !e.seconds).map(total)), 0), "Reps"],
                                       [String(new Set(done.map((e) => e.day)).size), "Training days"]];
    let html = panel(p.exercise, `<p>${escape(LIBRARY[p.method].name)} · ${state} · ${span}</p><div class="metrics count-tiles">`
      + tiles.map(([v, k]) => `<div class="metric count-tile"><strong>${v}</strong><span>${k}</span></div>`).join("") + "</div>"
      + `<h3>How the block is organised</h3>${organisation(p, logs, today)}`);
    for (const name of new Set(done.map(doneName))) html += exerciseCard(name, done.filter((e) => doneName(e) === name));
    const rows = [...logs].reverse().map((r) => `<li>${link(strftime(r.day, "%a %d %b %Y"), { tab: "work", id: String(p.id), day: r.day })} `
      + r.work.map((w, i) => `${escape(w.label)} ${sum(r.sets(i))}`).join(" · ") + "</li>").join("");
    html += panel("Workouts", rows ? `<ul class="pt-history">${rows}</ul>` : "<p>No workouts logged yet.</p>");
    return html + `<div class="actions">${link("Training calendar", { tab: "calendar" })}${link("Launcher", { tab: "plan" })}</div>`;
  }

  /** Every exercise result: one per logged exercise and day, counted exercises from their taps. */
  entries(plans: Plan[] | null = null): Done[] {
    const out: Done[] = [];
    for (const p of plans ?? this.data.plans()) {
      const taps = new Map<string, number>();
      for (const t of this.data.taps(p)) taps.set(`${t.day}\u0000${t.label}`, (taps.get(`${t.day}\u0000${t.label}`) ?? 0) + t.reps);
      const seen = new Set<string>();
      for (const r of this.data.logs(p)) {
        r.work.forEach((w, i) => {
          const seconds = ["timed", "hang", "mobility"].includes(w.method || p.method);
          let sets: number[];
          if (w.rep_step) {
            seen.add(`${r.day}\u0000${w.label}`);
            sets = [taps.get(`${r.day}\u0000${w.label}`) ?? sum(r.sets(i))];
          } else {
            sets = r.sets(i);
            if (!sets.length) return; // a side not logged yet
          }
          out.push({ day: r.day, plan: p.id, category: category(p, w.label), exercise: w.label, sets, seconds, counted: !!w.rep_step });
        });
      }
      for (const [key, count] of taps) {
        if (seen.has(key)) continue;
        const [day, label] = key.split("\u0000");
        out.push({ day, plan: p.id, category: category(p, label), exercise: label, sets: [count], seconds: false, counted: true });
      }
    }
    return out.map((e, i) => [e, i] as const).sort((a, b) => (a[0].day < b[0].day ? -1 : a[0].day > b[0].day ? 1 : a[1] - b[1])).map(([e]) => e);
  }

  /** This week (Monday to Sunday): scheduled and logged workouts. */
  week(today: string): string {
    const start = addDays(today, -weekday(today));
    const listing = this.listing();
    let body = '<div class="pt-week">';
    for (let i = 0; i < Math.min(7, daysBetween(start, "9999-12-31") + 1); i++) {
      const d = addDays(start, i);
      // A past day shows what was trained, else Rest; today and the days ahead also what is planned, and Open while a
      // freestyle block runs (the user, 3 December 2026).
      const ahead = d >= today;
      const items = listing.filter(([p, logs]) => logs.some((r) => r.day === d) || (ahead && p.enabled && p.scheduled(d))).map(([p, logs]) =>
        `<a data-swap href="${escape(url("/physical", { tab: "work", id: p.id, day: d }))}"><small>${p.group}</small> ${escape(p.exercise)}` + (logs.some((r) => r.day === d) ? " ✓" : "") + "</a>");
      if (ahead && listing.some(([p]) => !p.setup.open && p.freestyleOn(d))) items.push('<span class="pt-open">Open</span>');
      body += `<div class="pt-day${d === today ? " pt-today" : ""}"><strong>${strftime(d, "%a %d")}</strong><div>` + (items.join("") || '<span class="pt-rest-day">Rest</span>') + "</div></div>";
    }
    body += "</div>";
    const head = `<div class="card-head"><h2>This week</h2><a class="pt-calendar-link" data-swap href="/physical?tab=calendar">Calendar ›</a></div>`;
    return `<article class="panel settings section pt-panel">${head}${body}</article>`;
  }

  recap(today: string): string {
    const everything = this.entries();
    const open = this.openWeek;
    const week = this.week(today) + (open ? "" : this.blocks(today)); // Open week has no blocks
    if (!everything.length) {
      return week + panel("Recap", "<p>Your reps, weekly volume and records appear here as you log workouts.</p>"
        + (open ? link("Choose a workout", { tab: "plan" }) : link("Choose a program", { tab: "programming" })));
    }
    // The Reps table gave way to Yearly volume (the user, 3 December 2026).
    let html = week + yearlyVolume(everything, today);
    // Weekly reps, the per-exercise panels and Mobility's own panel gave way to Yearly volume (the user, 3 and
    // 8 December 2026).
    return html;
  }
}

/** How a block is organised (the user, 3 December 2026): its category and mode, its length and schedule, its dates,
 *  its progress and its settings; on the block's page and on each of its workouts. */
export function organisation(p: Plan, logs: readonly WorkoutRecord[], today: string): string {
  const state = p.finished ? `completed ${strftime(p.finished, "%d %b %Y")}` : p.setup.ended && today >= p.end ? `ended ${strftime(p.end, "%d %b %Y")}` : "running";
  const schedule = p.setup.dates ? `planned calendar · ${p.setup.dates.length} sessions on their dates`
    : !p.enabled ? "paused" : p.days.length ? p.days.map((i) => DAYS[i]).join(", ") : "freestyle · any day";
  const settings: string[] = [];
  if (p.method === "mobility" && !p.setup.open) settings.push(p.setup.focus === "rotation" ? "the three goals in turn" : `${p.setup.focus} every workout`);
  if (["sets", "timed"].includes(p.method) && p.setup.sets) settings.push(`${p.setup.sets} sets × ${p.setup.base} ${p.method === "timed" ? "s" : "reps"}`);
  if (["ladder", "pyramid"].includes(p.method) && p.setup.sets) settings.push(`${p.setup.sets} ${p.method === "ladder" ? "ladder" : "pyramid"}${p.setup.sets === 1 ? "" : "s"}`);
  if (["ladder", "pyramid"].includes(p.method)) settings.push(`${p.setup.rung ?? RUNG_REST} s between ${p.method === "ladder" ? "rungs" : "sets"}`);
  if (p.setup.load) settings.push(loadText(p.exercise, p.setup.load, p.setup.unit ?? "kg"));
  if (Number(p.setup.rest) > 0) settings.push(`rest ${Number(p.setup.rest)} s`);
  if (p.setup.base && !["sets", "timed", "mobility"].includes(p.method)) settings.push(`starting from ${p.setup.base}`);
  const about = (DAILY_METHODS[p.method] ?? [LIBRARY[p.method].name, LIBRARY[p.method].summary])[1];
  const rows: [string, string][] = p.setup.open // an Open week plan: no length, days or end
    ? [["Category", category(p, p.exercise)], ["Mode", styleName(p.method)], ["Done", `${logs.length} workout${logs.length === 1 ? "" : "s"} since ${strftime(p.start, "%d %b %Y")}`]]
    : [["Category", category(p, p.exercise)], ["Mode", styleName(p.method)],
       ["Length", `${p.weeks} week${p.weeks === 1 ? "" : "s"} · ${p.parts} workout${p.parts === 1 ? "" : "s"} a week · ${p.totalParts} in all`],
       ["Days", schedule], ["Dates", `from ${strftime(p.start, "%d %b %Y")}, ${state}`], ["Done", `${logs.length} of ${p.totalParts} workouts`]];
  if (settings.length) rows.push(["Settings", settings.join(" · ")]);
  return '<dl class="pt-organisation">' + rows.map(([k, v]) => `<dt>${k}</dt><dd>${escape(v)}</dd>`).join("") + `</dl><p>${escape(about)}</p>`;
}

/** Yearly volume (the user, 3 December 2026): push, pull, legs and mobility this calendar year, each with its days
 *  trained, its total and its average a week (from the Monday of its first day this year to this week), and a chart of
 *  the running total (left scale) and the average a week so far (right scale). Mobility counts its holds' seconds. */
function yearlyVolume(entries: Done[], today: string): string {
  const year = today.slice(0, 4);
  const parts = ["Push", "Pull", "Legs", "Mobility"].map((group) => {
    const seconds = group === "Mobility";
    const mine = entries.filter((e) => e.category === group && e.seconds === seconds && e.day.slice(0, 4) === year && e.day <= today);
    const head = `<h3><span class="pt-dot ${group.toLowerCase()}"></span>${group}</h3>`;
    if (!mine.length) return `<section class="pt-macro pt-year">${head}<p class="pt-rest">Nothing logged in ${year} yet.</p></section>`;
    if (seconds) return `<section class="pt-macro pt-year">${mobilityHead(head)}${mobilityHolds(mine, year, today)}</section>`; // a slide per hold
    return `<section class="pt-macro pt-year">${head}${volumeBlock(`${group} · ${year} volume`, group.toLowerCase(), byDay(mine), today, false)}</section>`;
  });
  return `<article class="panel pt-panel pt-blocks" id="yearly-volume"><h2>Yearly volume · ${year}</h2>${parts.join("")}</article>`;
}

/** Entries added up by day, in day order. */
function byDay(entries: Done[]): Amount[] {
  const days = new Map<string, number>();
  for (const e of entries) days.set(e.day, (days.get(e.day) ?? 0) + total(e));
  return [...days].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([day, amount]) => ({ day, amount }));
}

/** Mobility's heading in Yearly volume: the exercise of the graph shown at its top right (physical/behaviour.ts). */
const mobilityHead = (head: string) => head.replace("</h3>", `<small data-carousel-name>${escape(Object.values(MOBILITY).flat()[0])}</small></h3>`);

/** Mobility in Yearly volume (the user, 8 December 2026): a slide per exercise, one swipe each (snapping back unless
 *  the swipe goes far enough), with dots below; each with its own tiles and graph (volumeBlock) and a date slider that
 *  redraws them for the dates chosen (physical/behaviour.ts). */
function mobilityHolds(mine: Done[], year: string, today: string): string {
  const names = Object.values(MOBILITY).flat();
  const slides = names.map((name) => {
    const held = byDay(mine.filter((e) => e.exercise === name));
    const body = held.length ? volumeBlock(`${name} · volume`, "mobility", held, today, true) : `<p class="pt-rest">No ${name.toLowerCase()} in ${year} yet.</p>`;
    return `<div class="pt-slide" data-name="${escape(name)}" role="group" aria-label="${escape(name)}">${body}</div>`;
  }).join("");
  const dots = names.map((name, i) => `<button type="button" data-carousel-dot="${i}" aria-label="${escape(name)}"${i ? "" : ' aria-current="true"'}></button>`).join("");
  return `<div class="pt-carousel" data-carousel>${slides}</div><div class="pt-carousel-dots">${dots}</div>`;
}

// ---- Open week's parts (the user, 8 December 2026).
const OPEN_WEEK = "physical_open_week", WEEK_KEY = "open_week_";
/** The exercises of a category, Mobility's included. */
const openNames = (group: string): string[] => (group === "Mobility" ? Object.values(MOBILITY).flat() : GROUPS[group] ?? []);
/** "Group|Name" checked against the lists. */
function openExercise(value: string): [string, string] {
  const [group, ...rest] = value.split("|");
  const name = rest.join("|");
  if (!CATEGORIES.includes(group) || !openNames(group).includes(name)) throw new Error("Choose an exercise from the list.");
  return [group, name];
}
const openModes = (group: string, name: string): Record<string, [string, string]> =>
  (group === "Mobility" ? { mobility: [LIBRARY.mobility.name, "One timed hold, paused for a rest as often as you like; its total is saved."] } : modesOf(group, name));

/** Mobility's workouts counted by time under tension (the user, 8 December 2026): each against the average of the
 *  same exercise's workouts in the 28 days before its day, in tenths, at least 0.1 (10 minutes against an average of
 *  5 counts 2, 4 minutes 0.8). While the exercise has fewer than MOBILITY_HISTORY workouts in those days, it counts 1.
 *  `workouts` is in day order; the credits come back in the same order. */
export const MOBILITY_HISTORY = 2;
export function mobilityCredits(workouts: readonly { day: string; label: string; seconds: number }[]): number[] {
  return workouts.map((w) => {
    const from = addDays(w.day, -28);
    const before = workouts.filter((o) => o.label === w.label && from <= o.day && o.day < w.day).map((o) => o.seconds);
    if (before.length < MOBILITY_HISTORY) return 1;
    const average = sum(before) / before.length;
    return average > 0 ? Math.max(1, Math.round(10 * w.seconds / average)) / 10 : 1;
  });
}

/** A category's week: what is done against the target, and a bar of one cell per planned workout, filling up (spans
 *  only: it also sits inside the box's button). */
function weekBar(done: number, target: number): string {
  const text = target ? `${done} of ${target} this week` : done ? `${done} this week` : "None planned this week";
  const cells = Array.from({ length: target }, (_, k) => `<span style="--fill:${Math.round(Math.min(1, Math.max(0, done - k)) * 100)}%"></span>`).join("");
  return `<span class="pt-week-count"><span class="pt-week-text">${text}</span>${target ? `<span class="pt-week-bar" role="img" aria-label="${text}">${cells}</span>` : ""}</span>`;
}

/** A new choice's details: the usual ones of the details form (specificFields' first values). */
function usualSetup(exercise: string, mode: string): Setup {
  const s: Setup = { unit: "kg", base: ["timed", "hang"].includes(mode) ? 30 : ["sets", "emom", "redistribute"].includes(mode) ? 10 : 1 };
  if (["sets", "timed", "ladder"].includes(mode)) s.sets = 3;
  if (mode === "pyramid") s.sets = 1;
  if (["sets", "ladder", "pyramid"].includes(mode)) s.rest = mode === "sets" ? 120 : 60;
  if (mode === "ladder" || mode === "pyramid") s.rung = RUNG_REST;
  s.load = LOADED[exercise] ?? 0;
  return s;
}

/** A category's window (the user, 8 December 2026): its exercises, Frequent (its five trained most) first, those
 *  trained this week greyed with a tick and a word when chosen (physical/behaviour.ts), then the training mode.
 *  Changing today's choice (`pick`), it is selected, and Remove takes it off. */
function pickWindow(c: string, trained: Set<string>, frequent: string[], pick: Plan | null): string {
  const id = `pt-pick-${c.toLowerCase()}`;
  const exercise = (name: string) => {
    const done = trained.has(name);
    return `<li${done ? ' class="pt-trained"' : ""}><label class="pt-exercise-choice"><input type="radio" name="exercise" value="${escape(`${c}|${name}`)}" required`
      + `${done ? " data-trained" : ""}${pick?.exercise === name ? " checked" : ""}><span>${escape(name)}</span>`
      + (done ? '<span class="pt-tick" title="Trained this week">✓</span>' : "") + "</label></li>";
  };
  const list = (label: string, names: string[]) => `<ul class="pt-exercise-list pt-pick-list" aria-label="${label}">${names.map(exercise).join("")}</ul>`;
  const chosen = pick?.method ?? "sets";
  const modes = c === "Mobility" ? hidden("mode", "mobility")
    : `<h4>Training mode</h4><ul class="pt-exercise-list pt-pick-list" aria-label="Training modes">` + Object.entries(groupModes(c)).map(([key, [name]]) =>
      `<li><label class="pt-exercise-choice"><input type="radio" name="mode" value="${key}" required${key === chosen ? " checked" : ""}`
      + `${key === "hang" ? ' data-only="Supplemental|Dead hang" disabled' : ""}><span>${escape(name)}</span></label></li>`).join("") + "</ul>";
  const remove = pick ? form("open_drop", "", "Remove", { id: pick.id }).replace('<button class="rect">', '<button class="rect danger">') : "";
  return `<div popover id="${id}" class="pt-day-pop pt-pick-pop"><form class="pt-day-form pt-pick-form" method="post" action="/physical">${hidden("action", "open_pick")}`
    + (pick ? hidden("replace", pick.id) : "") + `<h3>${c} · today</h3>`
    + (frequent.length ? "<h4>Frequent</h4>" + list("Frequent exercises", frequent) : "")
    + `<h4>Exercise</h4>${list(`${c} exercises`, openNames(c))}`
    + `<p class="notice" data-trained-note${pick && trained.has(pick.exercise) ? "" : " hidden"}>You trained this exercise already this week. The same exercise twice in a week leaves it less time to recover: pick a different one if you can.</p>`
    + modes + `<div class="actions"><button class="rect" data-pick-go>Choose</button>`
    + `<button type="button" class="rect secondary" popovertarget="${id}" popovertargetaction="hide">Cancel</button></div></form>${remove}</div>`;
}

/** A slider of whole workouts, 0–7, its value shown at the right as it moves. */
function weekSlider(label: string, name: string, value: number, extra: string): string {
  return `<label class="pt-slider${name ? " " + name : ""}"><span class="pt-slider-head">${label}<output>${value}</output></span>`
    + `<input type="range" min="0" max="7" step="1" value="${value}"${name ? ` name="${name}"` : ""} ${extra}></label>`;
}

/** The week's window: one slider for every category, and under Advanced one per category; the first always shows
 *  the highest of them (physical/behaviour.ts keeps them in step). */
function weekWindow(targets: number[]): string {
  const most = Math.max(...targets);
  const own = CATEGORIES.map((c, i) => weekSlider(c, c.toLowerCase(), targets[i], "data-week-one")).join("");
  return `<div popover id="pt-week-plan" class="pt-day-pop"><form class="pt-day-form pt-week-form" method="post" action="/physical">${hidden("action", "week_plan")}`
    + `<h3>Workouts this week</h3>${weekSlider("Every category", "", most, "data-week-all")}`
    + `<details class="pt-week-advanced"${new Set(targets).size > 1 ? " open" : ""}><summary>Advanced</summary>${own}</details>`
    + '<div class="actions"><button class="rect">Save</button><button type="button" class="rect secondary" popovertarget="pt-week-plan" popovertargetaction="hide">Cancel</button></div></form></div>';
}

const tapTotals = (taps: Tap[]) => { const totals = new Map<string, number>(); for (const t of taps) totals.set(t.label, (totals.get(t.label) ?? 0) + t.reps); return totals; };

/** The variations of a rotating program that are not up today, so the Launcher offers one variation per program. */
function rotationRest(listing: [Plan, WorkoutRecord[]][], today: string): Plan[] {
  const sets = new Map<string, [Plan, WorkoutRecord[]][]>();
  for (const [p, logs] of listing) {
    if (!("rotation" in p.setup)) continue;
    const key = p.setup.cycle ?? JSON.stringify([p.group, p.method, p.start, p.weeks, p.setup.rotation_length ?? 3]);
    sets.set(key, [...(sets.get(key) ?? []), [p, logs]]);
  }
  const rest: Plan[] = [];
  for (const members of sets.values()) {
    if (members.length < 2) continue;
    const done = sum(members.map(([, logs]) => logs.filter((r) => r.day < today).length));
    const up = members.find(([, logs]) => logs.some((r) => r.day === today))?.[0] ?? members.find(([p]) => p.scheduled(today))?.[0]
      ?? [...members].map(([p]) => p).sort((a, b) => a.setup.rotation - b.setup.rotation)[done % members.length];
    rest.push(...members.map(([p]) => p).filter((p) => p !== up));
  }
  return rest;
}

function exerciseList(group: string, names: readonly string[], field: string, selected = "", limit = 0): string {
  const multiple = limit > 0;
  const rows = names.map((name, i) => {
    const value = field === "movement" ? `${group}|${name}` : name;
    const key = multiple ? `${field}${i}` : field;
    const choice = `<label class="pt-exercise-choice"><input type="${multiple ? "checkbox" : "radio"}" name="${key}" value="${escape(value)}"${value === selected ? " checked" : ""}>${escape(name)}</label>`;
    const note = EXERCISE_NOTES[name] ?? (name === "Custom" ? "Enter your exercise name below." : LIBRARY.hybrid.summary);
    return `<li>${choice}<details class="info pt-exercise-help" name="exercise-help"><summary aria-label="About ${escape(name)}">?</summary><p>${escape(note)}</p></details></li>`;
  });
  return `<ul class="pt-exercise-list" aria-label="${group} exercises"${multiple ? ` data-variation-limit="${limit}"` : ""}>` + rows.join("") + "</ul>";
}

const PULL_PROGRAMS = ["rows", "pull", "wtb", "weighted", "paused", "speed"];

/** The Exercise library's legend of the custom builder's training modes (the user, 7 December 2026). */
export const MODE_NOTES: [string, string][] = [
  ["Straight sets", "Choose the sets, the reps per set and the rest. On the Launcher the set timer runs each set and the rest between them."],
  ["EMOM", "Ten rounds, one starting every minute: rest for what is left of the minute. Enter your clean rep max; each round starts at about 30% of it, and every workout with all rounds at target adds one rep to one round."],
  ["Pyramids", "Add one rep per set up to a clean peak, then one fewer per set back to one, with a few seconds' rest between sets. Choose how many pyramids, the seconds between sets and the minutes between pyramids."],
  ["Ascending ladders", "Start at one rep and add one per rung, with a few seconds' rest between rungs. End the ladder when the next rung is out of reach. Choose how many ladders, the seconds between rungs and the minutes between ladders."],
  ["Greasing the groove", "Spread easy reps through the day and tap to add them to your daily total."],
  ["Three max-effort sets", "As many clean reps as you can in each of three sets, with 20 seconds between them."],
  ["Fixed-total reps", "Twice your clean max spread over five sets. After a workout at target, one rep moves from the last set to an earlier one, so the same total takes fewer sets."],
  ["Timed holds & carries", "Supplemental exercises: choose the seconds per set and the sets. Start the clock once you are in position."],
  ["Submaximal hangs", "Dead hang only: enter your longest clean hang, and each workout gives three holds at about 75% of it."],
];

function programmingReference(): string {
  const guides: [string, string][] = [
    ["Weekly volume", "Start with a weekly amount you can recover from. When increasing frequency, first spread those sets across more days. Four sets on each of three days and two on each of six days both give twelve sets."],
    ["Effort and technique", "Choose a clean-rep standard before testing a max. Hard sets end close to that standard. Easy practice leaves several reps available. Count what you finished and use notes for changes in range, assistance or equipment."],
    ["Rest and density", "For repeated high-quality sets, allow enough rest to reproduce your effort. A one-minute EMOM starts a set every minute. A strict 60-second rest starts after you finish the set."],
    ["Base and peak", "Use base work for repeatable volume and technique. A peak concentrates on a specific performance. Check the exercise program’s test and stopping rules before scheduling another block."],
  ];
  const readingList = (label: string, entries: [string, string][]) => `<ul class="pt-exercise-list pt-program-list pt-reading-list" aria-label="${label}" tabindex="0">`
    + entries.map(([name, note]) => `<li><strong>${escape(name)}</strong><p>${escape(note)}</p></li>`).join("") + "</ul>";
  const modes = "<h3>Training modes</h3>" + readingList("Training modes", MODE_NOTES);
  const library = modes + Object.entries(GROUPS).map(([group, names]) => `<h3>${group}</h3>` + readingList(group + " exercises", names.map((n) => [n, EXERCISE_NOTES[n]]))).join("");
  const mobility = "<h3>Mobility</h3>" + readingList("Mobility exercises", Object.values(MOBILITY).flat().map((n) => [n, EXERCISE_NOTES[n]]));
  const stretches = Object.entries(STRETCHES).map(([list, notes]) => `<h3>Stretches · ${list.toLowerCase()}</h3>` + readingList(`${list} stretches`, Object.entries(notes))).join("");
  return panel("Guidelines", readingList("Guidelines", guides)) + panel("Exercise library", library + mobility + stretches);
}

export function programmingPage(q: Q): string {
  let stage = q.step ?? "";
  const group = q.group ?? "";
  if (!stage && !group) {
    const cards = Object.keys(GROUPS).map((g) => `<a class="pt-method pt-builder-card pt-category-card ${g.toLowerCase()}" href="`
      + `${escape(url("/physical", { tab: "programming", group: g }))}">`
      + `<strong><span class="pt-dot ${g.toLowerCase()}"></span>${g}</strong></a>`).join("");
    const mobility = `<a class="pt-method pt-builder-card pt-category-card mobility" href="${escape(url("/physical", { tab: "programming", group: "Mobility" }))}">`
      + '<strong><span class="pt-dot mobility"></span>Mobility</strong></a>';
    return panel("Make your own program", "<p>Push, pull, legs, supplemental work and mobility train different things: program and track each on its own.</p>"
      + `<div class="pt-categories">${cards}${mobility}</div>`) + programmingReference();
  }
  if (group === "Mobility") return mobilityProgramming(weekdays([0, 2, 4]));
  if (group && !(group in GROUPS)) throw new Error("Choose push, pull, legs or supplemental.");
  if (!stage && group === "Pull") {
    const custom = `<a class="pt-method pt-builder-card" href="${escape(url("/physical", { tab: "programming", group, step: "custom" }))}">`
      + "<strong>Custom</strong><small>Choose your exercises, training style and workout days.</small></a>";
    const rows = PULL_PROGRAMS.map((key) => {
      const pg = LIBRARY[key];
      return `<li><a class="pt-exercise-choice" href="${escape(url("/physical", { tab: "setup", method: key }))}"><span><strong>${escape(pg.name)}</strong><small>${escape(pg.summary)}</small></span></a>`
        + `<details class="info pt-exercise-help" name="program-help"><summary aria-label="About ${escape(pg.name)}">?</summary><p>${escape(pg.instructions)}</p></details></li>`;
    }).join("");
    return panel(group, custom + `<h3 id="guided">Guided programs</h3><ul class="pt-exercise-list pt-program-list" aria-labelledby="guided">${rows}</ul>`);
  }
  if (!(group in GROUPS)) throw new Error("Choose push, pull, legs or supplemental.");
  const weeks = blockWeeks(q);
  const keep = { tab: "programming", group, weeks: String(weeks) };
  const keepFields = Object.entries(keep).map(([k, v]) => hidden(k, v)).join("");
  if (!stage || stage === "custom") {
    // The block's length, then one week planned day by day, repeated for every week (the user, 7 December 2026).
    const wheel = `<div class="pt-wheel-row">${number("Block length in weeks", "weeks", weeks, 1, BUILD_WEEKS, "1", true)}</div>`;
    return panel(`Schedule ${group} block`, `<form class="pt-form" action="/physical">${hidden("tab", "programming")}${hidden("group", group)}${hidden("step", "calendar")}`
      + `<p>Plan one week: on each day, its exercises and their training modes. The block repeats that week for every week it lasts.</p>`
      + `${wheel}<button class="rect">Plan the week</button></form>`);
  }
  if (stage === "calendar") return weekPage(group, weeks, readWeek(q.cal ?? "", group), keep);
  if (stage === "specifics") {
    const items = weekItems(readWeek(q.cal ?? "", group), group);
    if (!items.length) throw new Error("Place at least one session.");
    const fields = items.map(([name, method], k) => `<fieldset class="pt-slot"><legend class="pt-slot-split"><span>${escape(name)}</span><i aria-hidden="true"></i>`
      + `<span>${escape(styleName(method))}</span></legend>` + specificFields(k, group, name, method) + "</fieldset>").join("");
    return panel(`Schedule ${group} block`, form("schedule_calendar", keepFields.replace(hidden("tab", "programming"), "") + hidden("cal", q.cal) + fields, "Schedule workouts"));
  }
  throw new Error("Choose a programming step.");
}

// ---- The custom block builder (the user, 7 December 2026): its length in weeks, then one week planned day by day
// (each session an exercise and a mode), repeated for every week; then each exercise's details.
const BUILD_WEEKS = 12, DAY_SESSIONS = 2;
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const weekdayOf = (day: string) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
type Slot = { day: number; exercise: number; method: string };

const blockWeeks = (q: Q): number => pos(q.weeks ?? 4, 1, BUILD_WEEKS, "Block length in weeks");

/** The training modes a group's exercise can take (a supplemental exercise has its own). */
const modesOf = (group: string, exercise: string) => dailyModes(group === "Supplemental" ? exercise : "");
/** Every mode offered in a group's day popup (validated per exercise when saved). */
const groupModes = (group: string) => (group === "Supplemental" ? { ...dailyModes("Bear crawl"), ...dailyModes("Dead hang") } : DAILY_METHODS);

/** The planned week, kept in the address: "day.exercise.mode" entries, comma-separated (day 0–6 from Monday, the
 *  exercise by its place in the group's list). */
function readWeek(text: string, group: string): Slot[] {
  const slots = text.split(",").filter((x) => x).map((entry) => {
    const [day, exercise, method] = entry.split(".");
    const slot = { day: Number(day), exercise: Number(exercise), method };
    const name = GROUPS[group][slot.exercise];
    if (!(Number.isInteger(slot.day) && slot.day >= 0 && slot.day <= 6) || !name || !(method in modesOf(group, name))) throw new Error("The planned week is not valid.");
    return slot;
  });
  return slots.sort((a, b) => a.day - b.day);
}
const writeWeek = (slots: Slot[]) => [...slots].sort((a, b) => a.day - b.day).map((s) => `${s.day}.${s.exercise}.${s.method}`).join(",");

/** Each exercise and mode the week uses, in the order they first appear. */
function weekItems(slots: Slot[], group: string): [string, string][] {
  const seen = new Map<string, [string, string]>();
  for (const s of slots) seen.set(`${s.exercise}.${s.method}`, seen.get(`${s.exercise}.${s.method}`) ?? [GROUPS[group][s.exercise], s.method]);
  return [...seen.values()];
}


/** One exercise's details for its mode: the target and the sets side by side, the rest between straight sets. */
function specificFields(k: number, group: string, exercise: string, method: string, setup: Setup = {}): string {
  const target = ({ sets: "reps per set", timed: "seconds per set", hang: "longest clean hang (seconds)", emom: "clean rep max", redistribute: "clean rep max" } as Record_<string>)[method];
  let html = "";
  if (target) {
    const wheel = number(target[0].toUpperCase() + target.slice(1), `s${k}base`, setup.base ?? (["timed", "hang"].includes(method) ? 30 : 10), 1, repCap(group, method), "1", true);
    const sets = number("Sets per workout", `s${k}sets`, setup.sets ?? 3, 1, 50, "1", true);
    // Straight sets: the sets on the left, the reps per set on the right (the user, 2 December 2026).
    html += method === "sets" ? `<div class="pt-wheel-row pt-pair">${sets}${wheel}</div>`
      : method === "timed" ? `<div class="pt-wheel-row pt-pair">${wheel}${sets}</div>` : `<div class="pt-wheel-row">${wheel}</div>`;
  }
  // Ladders and pyramids: how many, and the rest between rungs or sets (the user, 7 December 2026).
  if (method === "ladder" || method === "pyramid") {
    html += `<div class="pt-wheel-row">${number(method === "ladder" ? "Ladders per workout" : "Pyramids per workout", `s${k}sets`, setup.sets ?? (method === "ladder" ? 3 : 1), 1, 10, "1", true)}</div>`;
  }
  if (method === "sets") {
    const rest = setup.rest !== undefined ? Number(setup.rest) : 120;
    html += `<div class="pt-wheel-row pt-pair"><p>Rest time</p>${number("Minutes", `s${k}restmin`, Math.floor(rest / 60), 0, 10, "1", true)}`
      + `${number("Seconds", `s${k}restsec`, rest % 60, 0, 55, "5", true)}</div>`;
  }
  if (method === "ladder" || method === "pyramid") {
    // A few seconds after each rung or set, then 1–5 minutes between ladders or pyramids (the user, 8 December 2026).
    const minutes = Math.min(5, Math.max(1, Math.round(Number(setup.rest ?? 60) / 60)));
    html += `<div class="pt-wheel-row pt-pair">${number(method === "ladder" ? "Rest between rungs (s)" : "Rest between sets (s)", `s${k}rung`, setup.rung ?? RUNG_REST, 0, 30, "1", true)}`
      + `${number(method === "ladder" ? "Rest between ladders (min)" : "Rest between pyramids (min)", `s${k}restmin`, minutes, 1, 5, "1", true)}</div>`;
  }
  // The load as a wheel (the user, 2 December 2026): bodyweight, then +1 to +500 kg; an implement from its usual load, 1–500 kg.
  const loaded = exercise in LOADED, first = setup.load ?? LOADED[exercise] ?? 0; // a saved load first (Open week)
  const loads = Array.from({ length: 500 }, (_, i) => i + 1).map((kg) => `<option value="${kg}"${kg === first ? " selected" : ""}>${loaded ? "" : "+"}${kg} kg</option>`).join("");
  html += `<div class="pt-wheel-row"><label>Load<select class="pt-load" name="s${k}load">${loaded ? "" : `<option value="0"${first ? "" : " selected"}>Bodyweight</option>`}${loads}</select></label></div>`;
  return html;
}

/** The week planner: a long box per day of the week; tapping a day opens its sessions (at most two), each an
 *  exercise and a mode. */
function weekPage(group: string, weeks: number, slots: Slot[], keep: Record<string, string>): string {
  const cal = writeWeek(slots);
  const carried = Object.entries({ ...keep, cal }).filter(([k]) => k !== "tab").map(([k, v]) => hidden(k, v)).join("");
  const options = (selected: string, entries: [string, string][]) => entries.map(([value, label]) => `<option value="${escape(value)}"${value === selected ? " selected" : ""}>${escape(label)}</option>`).join("");
  const exercises: [string, string][] = [["", "None"], ...GROUPS[group].map((n, i) => [String(i), n] as [string, string])];
  const modes = Object.entries(groupModes(group)).map(([key, [name]]) => [key, name] as [string, string]);
  const every = `every week for ${weeks} week${weeks === 1 ? "" : "s"}`;
  const days = WEEKDAYS.map((weekday, d) => {
    const mine = slots.filter((s) => s.day === d);
    const listed = mine.map((s) => `<span>${escape(GROUPS[group][s.exercise])} · ${escape(styleName(s.method))}</span>`).join("") || "<span>Rest day</span>";
    const sessions = Array.from({ length: DAY_SESSIONS }, (_, n) => {
      const s = mine[n];
      const head = s ? `<summary>Session ${n + 1} · ${escape(GROUPS[group][s.exercise])} · ${escape(styleName(s.method))}</summary>` : `<summary>+ Session ${n + 1}</summary>`;
      return `<details class="pt-add-session${s ? " placed" : ""}"${s ? " open" : ""}>${head}`
        + `<label>Exercise<select name="e${n}">${options(s ? String(s.exercise) : "", exercises)}</select></label>`
        + `<label>Training mode<select name="m${n}">${options(s?.method ?? "sets", modes)}</select></label>`
        + (s ? `<button class="rect danger" name="remove" value="${n}">Remove this session</button>` : "") + "</details>";
    }).join("");
    return `<button type="button" class="pt-day-card${mine.length ? " busy" : ""}" popovertarget="pt-day-${d}"><strong>${weekday}</strong>${listed}</button>`
      + `<div popover id="pt-day-${d}" class="pt-day-pop"><form class="pt-day-form" method="post" action="/physical">${hidden("action", "calendar_day")}${carried}${hidden("day", d)}`
      + `<h3>${weekday} · ${every}</h3>${sessions}<div class="actions"><button class="rect">Save day</button>`
      + `<button type="button" class="rect secondary" popovertarget="pt-day-${d}" popovertargetaction="hide">Cancel</button></div></form></div>`;
  }).join("");
  const save = slots.length ? `<form action="/physical">${Object.entries({ ...keep, step: "specifics", cal }).map(([k, v]) => hidden(k, v)).join("")}<button class="rect">Save week</button></form>`
    : '<p class="notice">Place at least one session to save.</p>';
  return panel(`Plan your ${group} week`, `<p class="pt-week-head"><strong>${slots.length} session${slots.length === 1 ? "" : "s"} a week</strong> · repeated ${every}, from Monday</p>`
    + `<div class="pt-day-cards">${days}</div><div class="actions">${save}</div>`);
}

export function setupPage(key: string, today: string, unit: string, movement = ""): string {
  if (!(key in LIBRARY) || key === "mobility") throw new Error("Choose a program from the library.");
  const pg = LIBRARY[key];
  if (!movement && key === "timed") movement = "Supplemental|Horse stance";
  let fields = "";
  const groups = available(key);
  const first = Object.keys(groups)[0];
  if (!Object.entries(groups).some(([g, names]) => names.some((n) => `${g}|${n}` === movement))) movement = `${first}|${groups[first][0]}`;
  for (const [group, names] of Object.entries(groups)) {
    const allow = ["hybrid", "rows", "hang"].includes(key) ? names : [...names, "Custom"];
    fields += `<fieldset class="pt-slot"><legend>${group}</legend>` + exerciseList(group, allow, "movement", movement) + "</fieldset>";
  }
  if (!["hybrid", "rows", "hang"].includes(key)) {
    fields += '<details><summary>Custom exercise name</summary><label>Choose Custom in the exercise list, then enter a name<input name="custom" maxlength="64"></label></details>';
  }
  fields += number("Block length in weeks", "weeks", pg.weeks, 1, weeksAllowed(today), "1", true) + frequencyGuide(key) + weekdays(pg.weekdays);
  if (!["hybrid", "speed", "ladder", "pyramid", "wave", "distributed"].includes(key)) {
    const label = ({ sets: "Reps per set", timed: "Seconds per bout", hang: "Longest clean hang in seconds" } as Record_<string>)[key] ?? "Current clean rep max";
    fields += number(label, "base", key === "timed" ? 30 : 10, key === "weighted" ? 8 : 1,
                     key === "weighted" ? 12 : Object.keys(groups).length === 1 ? repCap(first, key) : 9999, "1", label === "Current clean rep max");
  }
  if (["sets", "timed", "speed"].includes(key)) fields += number("Sets per workout", "sets", key === "speed" ? 8 : 3, key === "speed" ? 8 : 1, key === "speed" ? 10 : 50);
  if (["wave", "weighted", "speed", "hybrid"].includes(key)) {
    fields += `<label>Load unit<select name="load_unit">${["kg", "lb"].map((u) => `<option value="${u}"${u === unit ? " selected" : ""}>${u}</option>`).join("")}</select></label>`;
    if (key === "hybrid") {
      for (const lift of ["Squat", "Press", "Deadlift"]) fields += number(lift + " 10RM load", lift, "", 0.01, 2000, "any");
      for (const move of ["Push-up", "Pull-up"]) fields += number(exerciseName(move) + " rep max", move, 10, 1, repCap(move === "Push-up" ? "Push" : "Pull"), "1", true);
    } else {
      fields += number("Added load", "load", key === "speed" ? 0 : "", 0, 2000, "any");
    }
  }
  return panel(pg.name, `<p>${pg.instructions}</p>` + form("add", fields, "Add to Launcher", { method: key }));
}

/** An exercise's statistics and charts: daily totals, and each day's best set for exercises logged in sets. */
function exerciseCard(name: string, entries: Done[], bare = false): string {
  const unit = entries.at(-1)!.seconds ? "s" : "reps";
  const days = new Map<string, number>(), best = new Map<string, number>();
  for (const e of entries) {
    days.set(e.day, (days.get(e.day) ?? 0) + total(e));
    if (!e.counted && e.sets.length) best.set(e.day, Math.max(best.get(e.day) ?? 0, ...e.sets));
  }
  const sets = entries.filter((e) => !e.counted).flatMap((e) => e.sets.filter((n) => n));
  const sorted = [...days.keys()].sort();
  const topDay = [...days].reduce((a, b) => (b[1] > a[1] || (b[1] === a[1] && b[0] > a[0]) ? b : a))[0];
  const spanWeeks = Math.floor(daysBetween(sorted[0], sorted.at(-1)!) / 7) + 1;
  const all = sum([...days.values()]);
  const tiles: [string, string][] = [[String(days.size), "Days trained"], [withCommas(all, 0), `Total ${unit}`],
    [withCommas(days.get(topDay)!, 0), `Best day · ${strftime(topDay, "%d %b")}`], [fixedText(all / spanWeeks, 0), `Average ${unit} a week`]];
  if (sets.length) tiles.splice(2, 0, [String(Math.max(...sets)), "Best set"], [fixedText(sum(sets) / sets.length, 1), "Average set"]);
  let charts = `<p><strong>Total ${unit} a day</strong></p>` + progressChart(`${name} · total ${unit} a day`, unit,
    [{ label: "Daily total", style: "rank", points: sorted.map((d) => ({ day: d, value: days.get(d)! })), draw: "both" }], [], unit);
  if (best.size) {
    charts += "<p><strong>Best set of the day</strong></p>" + progressChart(`${name} · best set`, unit,
      [{ label: "Best set", style: "moving", points: [...best.keys()].sort().map((d) => ({ day: d, value: best.get(d)! })), draw: "both" }], [], unit);
  }
  const recent = [...sorted].reverse().slice(0, 8);
  const body = '<div class="metrics count-tiles">' + tiles.map(([v, k]) => `<div class="metric count-tile"><strong>${v}</strong><span>${k}</span></div>`).join("")
    + "</div>" + charts + '<ul class="pt-history">' + recent.map((d) => `<li>${strftime(d, "%a %d %b %Y")} · ${withCommas(days.get(d)!, 0)} ${unit}</li>`).join("") + "</ul>";
  return bare ? `<h3>${escape(name)}</h3>${body}` : panel(name, body);
}

/** Greasing the groove: the day's total, +N and Save reps, Undo last, and Close day. */
function counter(p: Plan, w: Work, day: string, taps: Tap[], size: number, live: boolean, closed: boolean): string {
  const mine = taps.filter((t) => t.label === w.label).map((t) => t.reps);
  const logged = closed ? `<a class="button secondary rect" data-swap href="${escape(url("/physical", { tab: "work", id: p.id, day }))}">Logged ✓</a>` : "";
  const reopen = closed && live ? `<form class="pt-tap minor" method="post" action="/physical" data-swap="part">${hidden("action", "reopen")}${hidden("id", p.id)}${hidden("day", day)}`
    + '<button class="secondary rect">Reopen day</button></form>' : "";
  let html = `<div class="pt-count-row"><p class="pt-count"><strong>${withCommas(sum(mine), 0)}</strong> reps${live ? " today" : ""}</p>${logged}</div>`;
  if (!live || closed) return html + reopen;
  const common = hidden("id", p.id) + hidden("day", day);
  html += `<form class="pt-tap" method="post" action="/physical" data-swap="part">${hidden("action", "tap")}${common}${hidden("label", w.label)}`
    + `<input type="hidden" name="reps" value="0" data-tap-reps><input type="hidden" name="size" value="${size}" data-tap-size><div class="pt-tap-pair">`
    + `<button type="button" class="pt-tap-add" data-tap-add>+${size}</button><button class="pt-tap-save" data-tap-save disabled><small>Save reps</small><b>0</b></button></div></form>`;
  if (mine.length) {
    html += `<form class="pt-tap minor" method="post" action="/physical" data-swap="part">${hidden("action", "untap")}${common}${hidden("label", w.label)}`
      + `<button class="secondary rect">Undo last +${mine.at(-1)}</button></form>`;
  }
  return html + '<details class="more"><summary>More actions</summary><div class="more-items">'
    + `<form method="post" action="/physical" data-swap>${hidden("action", "close")}${common}<button>Close day and save workout</button></form></div></details>`;
}

/** The rounds in two rows of five: reps done against each target ("–" until saved). */
function roundsGrid(targets: number[], done: number[], row = "", prefix = ""): string {
  const cells = targets.map((target, k) => {
    const state = k < done.length ? (done[k] >= target ? "done reached" : "done short") : "";
    return `<span class="rep-cell ${state}"><b>${prefix}${k + 1}</b><span><i>${k < done.length ? done[k] : "–"}</i> / ${target}</span></span>`;
  }).join("");
  return `<div class="rep-grid pt-rounds"${row ? ` data-grid-row="${row}"` : ""}>${cells}</div>`;
}

/** A one-sided exercise in straight sets: Start left and Start right, and both sides' sets below. */
function sidesRun(p: Plan, work: Work[], record: WorkoutRecord | null, cues: string, day: string): string {
  const done = work.map((_, i) => (record ? record.sets(i) : []));
  const w = work[0];
  const load = w.load ? `<small>${loadText(p.exercise, w.load, p.setup.unit)}</small>` : "";
  let html = `<p class="pt-run-summary">${w.targets.length} × ${w.targets[0]} reps${load}</p>`;
  if (done.every((d) => d.length)) html = `<p class="pt-recap-line">Done · ${sum(done.map(sum))} of ${sum(work.map((x) => x.targets.length * x.targets[0]))} reps</p>`;
  const starts = work.map((x, i) => (done[i].length ? "" : setsRun(p, i, x, cues, day, Number(p.setup.rest ?? 0), false, `Start ${["left", "right"][i]}`, `p${p.id}-${i}`, "log_part", ["left", "right"][i]))).join("");
  const rows = work.map((x, i) => roundsGrid(x.targets, done[i], `p${p.id}-${i}`, "LR"[i])).join("");
  return html + (starts ? `<div class="pt-sides">${starts}</div>` : "") + `<div class="pt-side-rows">${rows}</div>`;
}

/** An EMOM workout (physical/behaviour.ts runs it). */
function emom(p: Plan, i: number, w: Work, cues: string, day: string): string {
  return `<div class="pt-emom" data-targets="${w.targets.join(" ")}" data-cues="${escape(cues)}" data-plan="${p.id}" data-day="${day}" data-part="${i}">`
    + `<p class="run-phase">Ready · ${w.targets.length} rounds, one each minute</p><p class="timer-clock"><span data-emom-clock>60</span><span> s</span></p>`
    + `<p class="run-detail" data-emom-detail>Round 1 · target ${w.targets[0]} reps</p>`
    + '<div class="run-buttons" data-emom-idle><button type="button" class="start" data-emom="start">Start</button></div>'
    + '<div class="pt-emom-live" data-emom-live hidden><div class="pt-emom-count"><button type="button" class="secondary" data-emom="minus" aria-label="One rep fewer">−1</button>'
    + `<button type="button" class="pt-emom-save" data-emom="save"><small>Completed reps</small><b data-emom-count>${w.targets[0]}</b></button>`
    + '<button type="button" class="secondary" data-emom="plus" aria-label="One rep more">+1</button></div>'
    + '<details class="more"><summary>More actions</summary><div class="more-items"><button type="button" class="end" data-emom="end">End workout</button></div></details></div>'
    + roundsGrid(w.targets, []) + "</div>";
}

function runRecap(w: Work, done: number[], noun: string): string {
  const met = done.filter((d, i) => i < w.targets.length && d >= w.targets[i]).length;
  return `<p class="pt-recap-line">Done · ${sum(done)} of ${sum(w.targets)} reps · ${met} of ${w.targets.length} ${noun} at target</p>` + roundsGrid(w.targets, done);
}

/** Ladders or pyramids run by the clock (physical/behaviour.ts; the user, 7 and 8 December 2026): ten seconds to get
 *  ready, each rung or set ended with Done, a few seconds' rest (`rung`) before the next starts by itself, a pyramid
 *  turned around at its peak, End ladder or End pyramid when the next one is out of reach, and the longer rest
 *  between ladders or pyramids. */
function climbRun(p: Plan, i: number, w: Work, method: string, cues: string, day: string, rest: number, rung: number): string {
  const n = w.targets.length, noun = method === "ladder" ? "ladder" : "pyramid";
  const between = n === 1 ? "" : rest ? ` · ${rest >= 60 ? `${Math.floor(rest / 60)}:${String(rest % 60).padStart(2, "0")}` : `${rest} s`} between ${noun}s` : ` · no rest between ${noun}s`;
  const pause = `${rung} s between ${method === "ladder" ? "rungs" : "sets"}${between}`;
  return `<div class="pt-run pt-climb" data-kind="${method}" data-count="${n}" data-rest="${rest}" data-rung="${rung}" data-cues="${escape(cues)}" data-plan="${p.id}" data-day="${day}" data-part="${i}">`
    + `<p class="pt-run-summary" data-climb-idle>${n} ${noun}${n === 1 ? "" : "s"}<small>${pause}</small></p>`
    + '<div class="pt-run-live" data-climb-live hidden><p class="run-phase" data-climb-phase></p><p class="timer-clock"><span data-climb-clock></span></p><p class="run-detail" data-climb-detail></p></div>'
    + '<div class="run-buttons" data-climb-idle><button type="button" class="start" data-climb="start">Start workout</button></div>'
    + '<div class="run-buttons" data-climb-stage="set" hidden><button type="button" class="start" data-climb="done">Done</button>'
    + (method === "pyramid" ? '<button type="button" class="secondary rect" data-climb="turn">Done · go down</button>' : "")
    + `<button type="button" class="secondary rect" data-climb="stop">End ${noun}</button></div>`
    + `<div class="run-buttons" data-climb-stage="rung" hidden><button type="button" class="secondary rect" data-climb="go">Go now</button>`
    + `<button type="button" class="secondary rect" data-climb="stop">End ${noun}</button></div>`
    + `<div class="run-buttons" data-climb-stage="rest" hidden><button type="button" class="start" data-climb="next">Next ${noun}</button></div>`
    + '<p class="session-notes" data-climb-log></p>'
    + '<details class="more" data-climb-more hidden><summary>More actions</summary><div class="more-items"><button type="button" class="end" data-climb="end">End workout</button></div></details></div>';
}

/** A premade workout's steps and rests in words. */
function premadeShape(w: Premade): string {
  const steps = w.blocks.flat().length;
  if (w.emom) return `${steps} rounds, one every minute.`;
  const blocks = w.blocks.length > 1 ? ` · ${w.blocks.length} ${w.noun.toLowerCase()}s, ${BLOCK_REST / 60} minutes between them` : "";
  return `${steps} steps · ${STEP_REST} seconds' rest after each step${blocks}.`;
}

/** A small bar of three for a premade workout's volume or intensity. */
const score = (what: string, value: number) => `<span class="pt-score" role="img" aria-label="${what} ${value} of 3">`
  + [1, 2, 3].map((k) => `<i${k <= value ? ' class="on"' : ""}></i>`).join("") + "</span>";

/** A premade workout as saved: each exercise's reps, and where it ended if it ended early. */
function premadeRecap(record: WorkoutRecord): string {
  const done = record.actual[0].length, steps = record.work[0].targets.length;
  return `<p class="pt-recap-line">Done ✓${done < steps ? ` · ended after step ${done} of ${steps}` : ""}</p><ul class="pt-premade-done">`
    + record.work.map((w, i) => `<li><b>${sum(record.sets(i))}</b> ${escape(w.label)}</li>`).join("") + "</ul>";
}

/** A premade workout's runner (physical/behaviour.ts): its exercises to choose, then ten seconds to get ready, each
 *  step ended with Done, the rest counted down before the next starts by itself (in an EMOM, the rest of the minute),
 *  and the workout saved after the last step or with End workout. */
function premadeRun(key: string, w: Premade, chosen: string[], cues: string): string {
  const picks = w.slots.map((slot, i) => `<label><span>${slot.group} · +${slot.step} a step</span><select name="m${i}">`
    + slot.choices.map((name) => `<option${name === chosen[i] ? " selected" : ""}${SIDED.has(name) ? " data-each" : ""}>${escape(name)}</option>`).join("") + "</select></label>").join("");
  return `<div class="pt-run pt-combo" data-workout="${key}" data-blocks="${w.blocks.map((b) => b.join(" ")).join("|")}" data-steps="${w.slots.map((s) => s.step).join(" ")}" `
    + `data-rest="${STEP_REST}" data-macro="${BLOCK_REST}" data-minute="${Number(w.emom)}" data-noun="${w.noun}" data-cues="${escape(cues)}">`
    + `<div class="pt-combo-picks" data-combo-idle>${picks}</div>`
    + '<div class="pt-run-live" data-combo-live hidden><p class="run-phase" data-combo-phase></p><p class="timer-clock"><span data-combo-clock></span></p><ul class="pt-combo-reps" data-combo-reps></ul></div>'
    + '<div class="run-buttons" data-combo-idle><button type="button" class="start" data-combo="start">Start workout</button></div>'
    + '<div class="run-buttons" data-combo-stage="set" hidden><button type="button" class="start" data-combo="done">Done</button></div>'
    + '<div class="run-buttons" data-combo-stage="rest" hidden><button type="button" class="secondary rect" data-combo="go">Go now</button></div>'
    + '<details class="more" data-combo-more hidden><summary>More actions</summary><div class="more-items"><button type="button" class="end" data-combo="end">End workout</button></div></details></div>';
}

/** A ladder or pyramid workout once saved: its total and each ladder's or pyramid's sets. */
function climbRecap(done: number[][], method: string): string {
  const noun = method === "ladder" ? "Ladder" : "Pyramid";
  return `<p class="pt-recap-line">Done · ${sum(done.map(sum))} reps</p>`
    + done.map((sets, k) => `<p class="session-notes">${noun} ${k + 1} · ${sets.join(", ") || "–"}</p>`).join("");
}

/** A set workout (physical/behaviour.ts runs it): ready, the set with its metronome, Log reps, the rest. */
function setsRun(p: Plan, i: number, w: Work, cues: string, day: string, rest: number, metronome = true, start = "Start workout", grid = "", action = "log", side = ""): string {
  const reps = w.targets[0];
  const summary = new Set(w.targets).size === 1 ? `${w.targets.length} × ${reps} reps` : w.targets.join(" · ") + " reps";
  return `<div class="pt-run" data-targets="${w.targets.join(" ")}" data-rest="${rest}" data-metronome="${Number(metronome)}" data-grid="${grid}" data-action="${action}" data-side="${side}" `
    + `data-cues="${escape(cues)}" data-plan="${p.id}" data-day="${day}" data-part="${i}">`
    + (grid ? "" : `<p class="pt-run-summary" data-run-idle>${summary}</p>`)
    + '<div class="pt-run-live" data-run-live hidden><p class="run-phase" data-run-phase></p><p class="timer-clock"><span data-run-clock></span></p><p class="run-detail" data-run-detail></p></div>'
    + `<div class="run-buttons" data-run-idle><button type="button" class="start" data-run="start">${start}</button></div>`
    + '<div class="pt-emom-count" data-run-set hidden><button type="button" class="secondary" data-run="minus" aria-label="One rep fewer">−1</button>'
    + `<button type="button" class="pt-emom-save" data-run="log"><small>Log reps</small><b data-run-count>${reps}</b></button>`
    + '<button type="button" class="secondary" data-run="plus" aria-label="One rep more">+1</button></div>'
    + '<div class="run-buttons" data-run-rest hidden><button type="button" class="start" data-run="next">Next set</button></div>'
    + '<details class="more" data-run-more hidden><summary>More actions</summary><div class="more-items"><button type="button" class="end" data-run="end">End workout</button></div></details>'
    + (grid ? "" : roundsGrid(w.targets, [])) + "</div>";
}

/** The sets of one part: an input per set while it can be logged, else the targets or the logged results. */
function setFields(p: Plan, i: number, w: Work, record: WorkoutRecord | null, editable: boolean): string {
  const method = w.method || p.method;
  const unit = ["timed", "hang"].includes(method) ? "s" : "reps";
  if (w.targets.length > 15 && !editable) {
    let html = `<p>${w.targets.length} sets of ${w.targets[0]} ${unit}.</p>`;
    if (record) html += '<p class="session-notes">Logged · ' + record.sets(i).join(", ") + "</p>";
    return html;
  }
  if (w.targets.length > 15) {
    return `<label>${w.targets.length} sets · target ${w.targets[0]} ${unit} each. Enter actual results separated by spaces.<textarea required name="series${i}" form="pt-log">${record ? record.sets(i).join(" ") : ""}</textarea></label>`;
  }
  let html = editable && w.targets.length > 3 && w.targets.some((t) => t) ? '<button type="button" class="secondary rect" data-physical-targets>Fill empty sets with targets</button>' : "";
  html += '<div class="pt-sets">';
  w.targets.forEach((t, j) => {
    let title = method === "wtb" ? ["Warm-up", "Top set", "Back-off"][j] : method === "emom" ? `Round ${j + 1}` : `${w.ladders ? "Ladder" : "Set"} ${j + 1}`;
    let target = t ? `${t} ${unit}` : "Clean max";
    if (method === "pyramid") { title = w.targets.length > 1 ? `Pyramid ${j + 1}` : "Pyramid"; target = "Reps on the way up and down"; } else if (w.ladders) target = "Reps per rung";
    if (method === "wtb" && j === 2) target = "70% of top set";
    const optional = !!w.optional && j >= w.targets.length - w.optional;
    if (optional) target += " · optional";
    const actual = record && j < (record.actual[i]?.length ?? 0) ? record.actual[i][j].join(",") : "";
    if (editable) {
      let attr = w.ladders ? 'type="text" placeholder="1,2,3"' : 'type="number" inputmode="numeric" min="0" max="99999"';
      if (method === "pyramid") attr = 'type="text" placeholder="1,2,3,2,1"';
      const hint = method === "wtb" && j === 2 ? " data-backoff-hint" : "";
      if (method === "wtb" && j === 1) attr += " data-top-set";
      if (t && !optional) attr += ` data-set-target="${t}"`;
      html += `<label>${title}<small${hint}>${target}</small><input ${attr} name="r${i}_${j}" value="${actual}" form="pt-log"` + (optional ? "" : " required") + "></label>";
    } else {
      const result = record ? actual || "Skipped" : target;
      html += `<div><small>${title}</small><strong>${result}</strong>` + (record ? `<small>${target}</small>` : "") + "</div>";
    }
  });
  return html + "</div>";
}

/** One workout: a card per part with its tool, then Save. */
export function workPage(p: Plan, day: string, logs: WorkoutRecord[], today: string, edit: boolean, taps: Tap[], cues: string, tapSize: (label: string, fallback: number) => number): string {
  const record = logs.find((r) => r.day === day) ?? null;
  if (p.setup.premade) {
    if (!record) throw new Error("This premade workout was not done that day.");
    return panel(p.exercise, `<p>Premade workout</p><p>${strftime(day, "%A, %d %B %Y")}</p>` + premadeRecap(record)
      + `<div class="actions">${link("Back to Launcher", { tab: "plan" })}</div>`);
  }
  const inBlock = p.start <= day && day <= p.end;
  if (!record && !(inBlock && (p.scheduled(day) || p.freestyleOn(day) || day === today))) throw new Error("This exercise is not scheduled for that date.");
  const before = logs.filter((r) => r.day < day);
  const latest = !logs.length || logs.at(-1)!.day <= day;
  // A future day previews the parts in between; load and rep changes still wait for actual results.
  let ahead = day > today ? p.occurrences(p.start > today ? p.start : today, day) : 0;
  if (logs.length && logs.at(-1)!.day === today && day > today) ahead -= 1;
  const work = record ? record.work : prescription(p, before, Math.max(0, ahead));
  const editable = !!work[0].targets.length && day <= today && latest && (!record || edit);
  const live = day === today && inBlock && latest;
  const position = before.length + Math.max(0, ahead);
  let body = (p.setup.open ? `<p>${escape(styleName(p.method))} · Open week</p>`
    : `<p>${escape(LIBRARY[p.method].name)} · week ${Math.floor(position / p.parts) + 1} of ${p.weeks} · part ${position % p.parts + 1} of ${p.parts}</p>`)
    + `<p>${strftime(day, "%A, %d %B %Y")}</p>`;
  if (day > today) body += '<p class="notice">Preview. Targets update as you log the workouts before it.</p>';
  // The block this workout belongs to, and how it is organised (the user, 3 December 2026).
  const ofBlock = p.setup.open ? "" : `<details class="pt-block-of" open><summary>Training block · ${escape(p.exercise)} · ${escape(styleName(p.method))}</summary>`
    + organisation(p, logs, today) + link("Open the block", { tab: "block", id: String(p.id) }) + "</details>";
  if (p.method === "mobility") {
    body += mobilityWork(p, day, work, record, before, live, cues) + ofBlock + `<div class="actions">${link("Back to Launcher", { tab: "plan" })}</div>`;
    return panel(p.exercise, body);
  }
  const hint = recordHint(p, logs.filter((r) => r.day <= day));
  if (hint) body += `<p class="notice">${hint}</p>`;
  work.forEach((w, i) => {
    const method = w.method || p.method;
    let head = `<p class="pt-part-kind"><span class="pt-dot ${category(p, w.label).toLowerCase()}"></span>${category(p, w.label)} · ${escape(styleName(method))}</p>`
      + `<h3>${escape(w.label)}</h3><p>${escape(w.cue)}</p>`;
    if (method === "wtb" && record) head += `<p>Back-off target from this top set: ${rounded(record.sets()[1] * 0.7)} reps.</p>`;
    let tool: string;
    if (w.rep_step) {
      const mine = taps.some((t) => t.label === w.label) || !record ? taps : [];
      tool = counter(p, w, day, mine, tapSize(w.label, w.rep_step), live, !!record && work.every((x) => x.rep_step));
      if (record && !mine.length) tool = `<p class="pt-count"><strong>${withCommas(sum(record.sets(i)), 0)}</strong> reps</p>` + tool;
    } else {
      tool = (method === "emom" && editable && work.length === 1 ? emom(p, i, w, cues, day) : "") + setFields(p, i, w, record, editable);
    }
    body += `<section class="pt-part" id="part${i}">${head}${tool}</section>`;
  });
  if (editable && !work.every((w) => w.rep_step)) {
    const notes = `<label>Notes<textarea name="note" rows="2" maxlength="2000">${record ? escape(record.note) : ""}</textarea></label>`;
    body += '<form class="pt-form" id="pt-log" method="post" action="/physical">'
      + Object.entries({ action: "log", id: p.id, day, edit: Number(!!record) }).map(([k, v]) => hidden(k, v)).join("")
      + notes + `<button class="rect pt-save">${record ? "Save changes" : "Save workout"}</button></form>`;
  } else if (record) {
    body += '<p class="pt-done">Logged ✓</p>' + (record.note ? `<p class="session-notes">${escape(record.note)}</p>` : "");
    if (before.length && !["hybrid", "distributed"].includes(p.method)) {
      // The first part's best set; a one-sided workout whose first side is not logged yet uses the other.
      const best = (r: WorkoutRecord) => {
        if (p.method === "wtb") return r.sets()[1];
        const sets = r.sets().length ? r.sets() : r.actual.flat(2);
        return sets.length ? Math.max(...sets) : -Infinity;
      };
      const previous = Math.max(...before.map(best));
      if (Number.isFinite(best(record)) && best(record) > previous) body += `<p class="notice">New block best · ${best(record)} reps in one set (+${best(record) - previous}).</p>`;
    }
    if (latest && !record.work.every((w) => w.rep_step)) body += link("Correct entry", { tab: "work", id: String(p.id), day, edit: "1" });
  } else if (day <= today && !latest) {
    body += "<p>A later workout has already been logged in this block.</p>";
  }
  if (p.exercise in EXERCISE_NOTES) body += `<details><summary>Exercise technique</summary><p>${EXERCISE_NOTES[p.exercise]}</p></details>`;
  body += ofBlock + `<div class="actions">${link("Back to Launcher", { tab: "plan" })}</div>`;
  return panel(p.exercise, body);
}
