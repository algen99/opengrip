// WeighIn's records: the profile, dated weigh-ins, food, activity, custom foods and densities with their package
// labels, and saved meals. Rows live in the Store's tables in memory; each change also queues its SQL
// (src/db/weighin.sql). Every write is bound to the chosen date.
import { addDays } from "../data/days";
import { parseNumber, roundEven } from "../data/format";
import type { Row, Store } from "../data/store";
import { FOODS, REFERENCE_DENSITIES, referenceRange } from "./catalog";
import { DEFAULT_PROFILE, STEP_KCAL, type Observation, type Profile } from "./model";

export const ACTIVITIES: Record<string, string> = { active: "Active time", climbing: "Climbing", misc: "Other activity" };
export const PRESETS: Record<string, number> = { "16:8": 480, "18:6": 360, "14:10": 600 };
export const LB_PER_KG = 2.2046226218487757;
export const MACRO_KEYS = ["protein", "carbs", "fat", "sugar", "alcohol"] as const;
const FOOD_KEYS = ["name", "grams", "density_position", "kcal", ...MACRO_KEYS] as const;
const TABLES = ["weighin_profile", "weighin_days", "weighin_food", "weighin_activity", "weighin_custom_food",
  "weighin_density_samples", "weighin_meals", "weighin_meal_items"];

export type Form = Record<string, string | undefined>;
/** A portion as stored: name, grams, density position, kcal and the five macros (grams; null when unknown). */
export type Portion = { name: string; grams: number | null; density_position: number | null; kcal: number;
  protein: number | null; carbs: number | null; fat: number | null; sugar: number | null; alcohol: number | null };
export type Food = Portion & { id: number; day: string; time: string };
export type Activity = { id: number; day: string; time: string; kind: string; kcal: number; duration_minutes: number | null };
export type Custom = Omit<Portion, "grams" | "density_position"> & { id: number; density: boolean };
export type Label = { id: number; density: number; grams: number; kcal: number; per100: number };
export type DayTotal = {
  day: string; weight: number | null; weight_recorded: string | null; estimate: number | null; fasted: boolean; steps: number;
  intake: number | null; protein: number | null; carbs: number | null; fat: number | null; sugar: number | null;
  alcohol: number | null; active: number; climbing: number; misc: number;
};
/** A catalogue choice: key, name, group, kcal/100 g, macros per 100 g, search aliases and the label range. */
export type Choice = { key: string; name: string; group: string; kcal: number; macros: (number | null)[]; aliases: string[];
  limits: [number, number] | null };

/** A form input the person can correct: shown above the page, nothing saved. */
export class InputError extends Error {}

const nul = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const label = (key: string) => key.replaceAll("_", " ");
/** 6 significant digits, trailing zeros dropped, for the limits these messages show (whole numbers, short decimals). */
const g = (x: number) => String(Number(x.toPrecision(6)));
/** SQLite's NOCASE order (ASCII letters folded). */
export const nocase = (a: string, b: string) => { const x = a.toLowerCase(), y = b.toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; };

export const value = (form: Form, key: string, fallback = ""): string => (form[key] ?? fallback).trim();

export function number(form: Form, key: string, minimum: number, maximum: number, optional = false): number | null {
  const raw = value(form, key);
  if (!raw && optional) return null;
  let parsed: number;
  try { parsed = parseNumber(raw); } catch { parsed = NaN; }
  if (!Number.isFinite(parsed) || !(minimum <= parsed && parsed <= maximum)) {
    throw new InputError(`Enter ${label(key)} between ${g(minimum)} and ${g(maximum)}.`);
  }
  return parsed;
}
const required = (form: Form, key: string, minimum: number, maximum: number) => number(form, key, minimum, maximum)!;

export function whole(form: Form, key: string, minimum: number, maximum: number): number {
  const parsed = required(form, key, minimum, maximum);
  if (!Number.isInteger(parsed)) throw new InputError(`Enter a whole number for ${label(key)}.`);
  return parsed;
}

/** A calendar date from 1900 through today. */
export function readDay(raw: string, today: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!match || addDays(raw, 0) !== raw) throw new InputError("Choose a valid date.");
  if (!("1900-01-01" <= raw && raw <= today)) throw new InputError("Choose a date between 1900 and today.");
  return raw;
}

/** A local clock as HH:MM (seconds are dropped). */
export function clock(raw: string): string {
  const match = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/.exec(raw);
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59 || Number(match[3] ?? 0) > 59) throw new InputError("Choose a valid time.");
  return `${match[1]}:${match[2]}`;
}
export const minute = (raw: string): number => Number(raw.slice(0, 2)) * 60 + Number(raw.slice(3, 5));
export function clockAt(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

function nameFrom(form: Form): string {
  const name = value(form, "name");
  if (!(1 <= name.length && name.length <= 80)) throw new InputError("Enter a name with 1 to 80 characters.");
  return name;
}
function choice(form: Form, key: string, choices: readonly string[]): string {
  const selected = value(form, key);
  if (!choices.includes(selected)) throw new InputError(`Choose a valid ${label(key)}.`);
  return selected;
}
const ID_MAX = 2 ** 53 - 1;

/** Interpolate the label range, or the catalogue's ±8 % estimate range, at a density position in [0, 1]. */
export function densityPortion(name: string, grams: number, position: number, kcal: number, macros: (number | null)[],
                               limits: [number, number] | null = null): Portion {
  const spread = Math.max(2, Math.floor(kcal * 0.08 + 0.5));
  const [lower, upper] = limits ?? [Math.max(0, kcal - spread), kcal + spread];
  const chosen = lower + position * (upper - lower);
  const [protein, carbs, fat, sugar, alcohol] = macros.map((mass) => (mass === null ? null : mass * grams / 100));
  return { name, grams, density_position: position, kcal: chosen * grams / 100, protein, carbs, fat, sugar, alcohol };
}

/** Saved on s ≤ min(asOf, day + 1): a weigh-in counts once saved by the view date, at most one day late. */
export function timely(day: string, row: { weight: number | null; weight_recorded: string | null }, asOf: string): boolean {
  const limit = addDays(day, 1) < asOf ? addDays(day, 1) : asOf;
  return row.weight !== null && (row.weight_recorded === null || row.weight_recorded <= limit);
}

export class WeighInData {
  constructor(private store: Store) {
    for (const name of TABLES) store.tables[name] ??= [];
  }

  private rows(name: string): Row[] { return this.store.tables[name]; }
  private nextId(name: string): number { return Math.max(0, ...this.rows(name).map((r) => Number(r.id ?? 0))) + 1; }

  // ---- reading ---------------------------------------------------------------------------------------------------

  /** The saved settings over the defaults (nothing to set up first); weight_kg is a placeholder until a weigh-in. */
  profile(): Profile {
    const row = this.rows("weighin_profile")[0];
    const settings = (row ? JSON.parse(String(row.settings)) : {}) as Partial<Profile>;
    if (settings.feeding_mode === "loose") Object.assign(settings, { feeding_mode: "fixed", feeding_compliance: "loose" });
    return { ...DEFAULT_PROFILE, ...settings };
  }

  /** The current weight on a day: its weigh-in, else the latest before it; null before the first. */
  currentWeight(day: string): number | null {
    let found: Row | undefined;
    for (const r of this.rows("weighin_days")) {
      if (r.weight !== null && r.weight !== undefined && String(r.day) <= day && (!found || String(r.day) > String(found.day))) found = r;
    }
    return found ? Number(found.weight) : null;
  }

  /** The first weigh-in's date, or null. */
  firstWeighIn(): string | null {
    const days = this.rows("weighin_days").filter((r) => r.weight !== null && r.weight !== undefined).map((r) => String(r.day));
    return days.length ? days.reduce((a, b) => (a < b ? a : b)) : null;
  }

  saveProfile(profile: Profile): void {
    const { weight_kg: _, ...kept } = profile; // the current weight comes from the weigh-ins
    const settings = JSON.stringify(kept);
    this.store.tables.weighin_profile = [{ id: 1, settings }];
    this.store.queue("INSERT OR REPLACE INTO weighin_profile VALUES (1, ?)", [settings]);
  }

  private dayRow(day: string): Row | undefined { return this.rows("weighin_days").find((r) => r.day === day); }

  food(day: string | null = null): Food[] {
    return this.rows("weighin_food").filter((r) => day === null || r.day === day).map((r) => ({
      id: Number(r.id), day: String(r.day), time: String(r.time), name: String(r.name), grams: nul(r.grams),
      density_position: nul(r.density_position), kcal: Number(r.kcal), protein: nul(r.protein), carbs: nul(r.carbs),
      fat: nul(r.fat), sugar: nul(r.sugar), alcohol: nul(r.alcohol),
    })).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.time < b.time ? -1 : a.time > b.time ? 1 : a.id - b.id));
  }

  activity(day: string): Activity[] {
    return this.rows("weighin_activity").filter((r) => r.day === day).map((r) => ({
      id: Number(r.id), day: String(r.day), time: String(r.time), kind: String(r.kind), kcal: Number(r.kcal),
      duration_minutes: nul(r.duration_minutes),
    })).sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : a.id - b.id));
  }

  /** Custom foods (density false) then densities, each by name. */
  customs(): Custom[] {
    return this.rows("weighin_custom_food").map((r) => ({
      id: Number(r.id), name: String(r.name), density: !!Number(r.density), kcal: Number(r.kcal), protein: nul(r.protein),
      carbs: nul(r.carbs), fat: nul(r.fat), sugar: nul(r.sugar), alcohol: nul(r.alcohol),
    })).sort((a, b) => Number(a.density) - Number(b.density) || nocase(a.name, b.name));
  }

  /** Each density's package labels, oldest first, with their kcal per 100 g. */
  labels(): Map<number, Label[]> {
    const out = new Map<number, Label[]>();
    for (const r of [...this.rows("weighin_density_samples")].sort((a, b) => Number(a.id) - Number(b.id))) {
      const sample = { id: Number(r.id), density: Number(r.density), grams: Number(r.grams), kcal: Number(r.kcal),
                       per100: 100 * Number(r.kcal) / Number(r.grams) };
      out.set(sample.density, [...(out.get(sample.density) ?? []), sample]);
    }
    return out;
  }

  meals(): { id: number; name: string; items: (Portion & { id: number })[] }[] {
    const items = [...this.rows("weighin_meal_items")].sort((a, b) => Number(a.id) - Number(b.id));
    return this.rows("weighin_meals").map((m) => ({
      id: Number(m.id), name: String(m.name),
      items: items.filter((i) => Number(i.meal) === Number(m.id)).map((i) => ({ id: Number(i.id), ...portionOf(i) })),
    })).sort((a, b) => nocase(a.name, b.name));
  }

  /** Recorded days through `until` with their intake (zero for a fast, an estimate in place of food, null when
   *  unlogged) and activity: only days holding a record. */
  totals(until: string): Map<string, DayTotal> {
    const food = new Map<string, Row[]>();
    for (const r of this.rows("weighin_food")) if (String(r.day) <= until) food.set(String(r.day), [...(food.get(String(r.day)) ?? []), r]);
    const burns = new Map<string, Row[]>();
    for (const r of this.rows("weighin_activity")) if (String(r.day) <= until) burns.set(String(r.day), [...(burns.get(String(r.day)) ?? []), r]);
    // SQL sum(): null without a value, the values' sum otherwise.
    const sum = (rows: Row[], key: string) => rows.reduce<number | null>((t, r) => (r[key] === null || r[key] === undefined ? t : (t ?? 0) + Number(r[key])), null);
    const out = new Map<string, DayTotal>();
    for (const r of [...this.rows("weighin_days")].sort((a, b) => (String(a.day) < String(b.day) ? -1 : 1))) {
      const day = String(r.day);
      if (day > until) continue;
      const meals = food.get(day) ?? [];
      const kinds = burns.get(day) ?? [];
      const burn = (kind: string) => kinds.filter((a) => a.kind === kind).reduce((t, a) => t + Number(a.kcal), 0);
      const logged = sum(meals, "kcal");
      const fasted = !!Number(r.fasted), estimate = nul(r.estimate), weight = nul(r.weight), steps = Number(r.steps ?? 0);
      if (!(weight !== null || estimate !== null || fasted || steps > 0 || logged !== null || kinds.length)) continue;
      out.set(day, {
        day, weight, weight_recorded: r.weight_recorded === null || r.weight_recorded === undefined ? null : String(r.weight_recorded),
        estimate, fasted, steps, intake: fasted ? 0 : estimate ?? logged, protein: sum(meals, "protein"), carbs: sum(meals, "carbs"),
        fat: sum(meals, "fat"), sugar: sum(meals, "sugar"), alcohol: sum(meals, "alcohol"),
        active: burn("active"), climbing: burn("climbing"), misc: burn("misc"),
      });
    }
    return out;
  }

  /** Every catalogue choice: generic foods, the reference categories and custom densities. */
  available(): Choice[] {
    const result: Choice[] = [];
    const generic = new Set<string>();
    FOODS.forEach(([name, group, kcal, protein, carbs, fat, sugar, alcohol, aliases], index) => {
      generic.add(name);
      const limits = REFERENCE_DENSITIES[name] ? referenceRange(REFERENCE_DENSITIES[name]) : null;
      result.push({ key: String(index), name, group, kcal: limits ? (limits[0] + limits[1]) / 2 : kcal,
                    macros: [protein, carbs, fat, sugar, alcohol], aliases, limits });
    });
    for (const [name, anchors] of Object.entries(REFERENCE_DENSITIES)) {
      if (generic.has(name)) continue;
      const limits = referenceRange(anchors);
      result.push({ key: `ref-${name}`, name, group: "Reference categories", kcal: (limits[0] + limits[1]) / 2,
                    macros: [null, null, null, null, null], aliases: [], limits });
    }
    const samples = this.labels();
    for (const row of this.customs().filter((c) => c.density)) {
      const per100 = (samples.get(row.id) ?? []).map((l) => l.per100);
      const limits: [number, number] | null = per100.length ? [Math.min(...per100), Math.max(...per100)] : null;
      const kcal = limits ? (limits[0] + limits[1]) / 2 : row.kcal;
      if (!kcal) continue;
      result.push({ key: `c${row.id}`, name: row.name, group: "custom", kcal, macros: MACRO_KEYS.map((k) => row[k]), aliases: [], limits });
    }
    return result;
  }

  /** The portion a catalogue form describes. */
  chosen(form: Form): Portion {
    const selected = value(form, "food");
    const grams = required(form, "grams", 0.1, 10000);
    const position = required(form, "density", 0, 1);
    const found = this.available().find((c) => c.key === selected);
    if (!found) throw new InputError("Choose a food from the catalogue.");
    return densityPortion(found.name, grams, position, found.kcal, found.macros, found.limits);
  }

  /** The model's inputs: each recorded day's weight, intake (complete when known) and activity energy. */
  observations(totals: Map<string, DayTotal>): Map<string, Observation> {
    return new Map([...totals].map(([day, t]) => [day, { weight: t.weight, intake: t.intake, complete: t.intake !== null, activity_burn: activityBurn(t) }]));
  }

  // ---- writing ---------------------------------------------------------------------------------------------------

  /** The day's row, made when missing. */
  private ensureDay(day: string): Row {
    let row = this.dayRow(day);
    if (!row) {
      row = { day, weight: null, weight_recorded: null, estimate: null, fasted: 0, steps: 0 };
      this.rows("weighin_days").push(row);
    }
    return row;
  }

  private writeDay(row: Row): void {
    this.store.queue("INSERT OR REPLACE INTO weighin_days VALUES (?, ?, ?, ?, ?, ?)",
                     [row.day, row.weight, row.weight_recorded, row.estimate, row.fasted, row.steps]);
  }

  /** A portion, clearing the day's fast or full-day estimate. */
  addFood(day: string, time: string, item: Portion): void {
    const row = this.ensureDay(day);
    Object.assign(row, { fasted: 0, estimate: null });
    this.writeDay(row);
    const id = this.nextId("weighin_food");
    this.rows("weighin_food").push({ id, day, time, ...item });
    this.store.queue("INSERT INTO weighin_food VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                     [id, day, time, ...FOOD_KEYS.map((k) => item[k])]);
  }

  /** Keep the date the 100-day weigh-in streak was first reached. */
  recordMilestone(profile: Profile, today: string): void {
    if (profile.weight_streak_100_on !== null) return;
    let previous: string | null = null, streak = 0;
    for (const t of this.totals(today).values()) {
      if (t.weight === null || !timely(t.day, t, today)) continue;
      streak = previous === addDays(t.day, -1) ? streak + 1 : 1;
      if (streak === 100) {
        // Earlier timely entries were saved by this date; the 100th may have been entered the following day.
        const earned = t.weight_recorded !== null && t.weight_recorded > t.day ? t.weight_recorded : t.day;
        this.saveProfile({ ...profile, weight_streak_100_on: earned });
        return;
      }
      previous = t.day;
    }
  }

  private remove(table: string, keep: (r: Row) => boolean, sql: string, params: unknown[]): void {
    this.store.tables[table] = this.rows(table).filter(keep);
    this.store.queue(sql, params);
  }

  private saveCustomCheck(name: string, density: boolean, except: number | null): void {
    const clash = this.customs().some((c) => c.density === density && c.id !== except && nocase(c.name, name) === 0);
    if (clash) throw new InputError("That name or record already exists.");
  }

  /** Settings → WeighIn: height, sex and the optional goal weight, in the app's units (kg and cm, or lb and in). */
  private saveSettings(old: Profile, form: Form, units: string): void {
    const factor = units === "lb" ? LB_PER_KG : 1;
    const heightFactor = units === "lb" ? 2.54 : 1;
    const goal = number(form, "goal_weight", 30 * factor, 500 * factor, true);
    const height = required(form, "height", 90 / heightFactor, 260 / heightFactor) * heightFactor;
    this.saveProfile({ ...old, goal_kg: goal === null ? null : goal / factor, height_cm: height, sex: choice(form, "sex", ["female", "male"]) });
  }

  /** One form's change on its date; returns the panel to show next. `units`: the app's. */
  apply(day: string, form: Form, today: string, now: string, units: string): string {
    const action = value(form, "action");
    const profile = this.profile();
    if (action === "profile") {
      this.saveSettings(profile, form, units);
      return "settings";
    }
    const when = clock(value(form, "time") || now);
    const id = () => whole(form, "id", 1, ID_MAX);
    switch (action) {
      case "weight": case "delete_weight": {
        const factor = units === "lb" ? LB_PER_KG : 1;
        const weight = action === "weight" ? required(form, "weight", 30 * factor, 500 * factor) / factor : null;
        const row = this.ensureDay(day);
        row.weight_recorded = weight === null ? null : row.weight === null || row.weight === undefined ? today : row.weight_recorded;
        row.weight = weight;
        this.writeDay(row);
        if (weight !== null) this.recordMilestone(profile, today);
        return action === "delete_weight" && value(form, "section") === "history" ? "history" : "budget";
      }
      case "surplus":
        this.saveProfile({ ...profile, surplus: whole(form, "surplus", -3000, 500) });
        return "budget";
      case "feeding": {
        const protocol = form.protocol !== undefined ? choice(form, "protocol", ["window", "freestyle"]) : "window";
        if (protocol === "freestyle") {
          this.saveProfile({ ...profile, feeding_protocol: protocol });
          return "feeding";
        }
        const mode = choice(form, "mode", ["fixed", "first_bite", "loose"]);
        const compliance = form.compliance !== undefined ? choice(form, "compliance", ["strict", "loose"])
          : mode === "loose" ? "loose" : profile.feeding_compliance;
        const start = mode !== "first_bite" ? clock(value(form, "start")) : profile.feeding_start;
        const preset = choice(form, "preset", [...Object.keys(PRESETS), "custom", "20:4", "OMAD"]);
        let end: string;
        if (preset === "custom") {
          end = mode === "first_bite" && form.duration !== undefined ? clockAt(minute(start) + whole(form, "duration", 1, 1439))
            : clock(value(form, "end"));
        } else {
          end = clockAt(minute(start) + ({ ...PRESETS, "20:4": 240, OMAD: 60 } as Record<string, number>)[preset]);
        }
        if (start === end) throw new InputError("Choose different start and end times.");
        this.saveProfile({ ...profile, feeding_mode: mode === "loose" ? "fixed" : mode, feeding_start: start, feeding_end: end,
                           feeding_protocol: protocol, feeding_compliance: compliance, feeding_preset: preset in PRESETS ? preset : "custom" });
        return "feeding";
      }
      case "settings":
        this.saveProfile({ ...profile, show_delete: value(form, "show_delete") === "yes" });
        return "settings";
      case "steps": case "step_adjust": {
        const row = this.ensureDay(day);
        if (action === "steps") row.steps = roundEven(required(form, "steps", 0, 200) * 1000);
        else row.steps = Math.max(0, Math.min(200000, Number(row.steps) + whole(form, "step_adjust", -1000, 1000)));
        this.writeDay(row);
        return "activity";
      }
      case "activity": case "activity_time": {
        let kind: string, kcal: number, duration: number | null = null;
        if (action === "activity") {
          kind = choice(form, "kind", Object.keys(ACTIVITIES));
          kcal = required(form, "burned_kcal", 0, 20000);
        } else {
          kind = choice(form, "kind", ["active", "climbing"]);
          duration = required(form, "minutes", 1, 1440);
          // The current weight on this date; incremental kcal per kg per hour (local coefficients).
          const weight = this.currentWeight(day);
          if (weight === null) throw new InputError("Enter a weight first.");
          kcal = (kind === "climbing" ? 3.5 : 1.0) * weight * duration / 60;
        }
        this.writeDay(this.ensureDay(day));
        const rowId = this.nextId("weighin_activity");
        this.rows("weighin_activity").push({ id: rowId, day, time: when, kind, kcal, duration_minutes: duration });
        this.store.queue("INSERT INTO weighin_activity VALUES (?, ?, ?, ?, ?, ?)", [rowId, day, when, kind, kcal, duration]);
        return "activity";
      }
      case "delete_food": case "delete_activity": {
        const table = action === "delete_food" ? "weighin_food" : "weighin_activity";
        const target = id();
        this.remove(table, (r) => !(Number(r.id) === target && r.day === day), `DELETE FROM ${table} WHERE id = ? AND day = ?`, [target, day]);
        return "history";
      }
      case "retime_food": case "retime_activity": {
        const table = action === "retime_food" ? "weighin_food" : "weighin_activity";
        const target = id();
        const row = this.rows(table).find((r) => Number(r.id) === target && r.day === day);
        if (row) row.time = when;
        this.store.queue(`UPDATE ${table} SET time = ? WHERE id = ? AND day = ?`, [when, target, day]);
        return "history";
      }
      case "quick": case "estimate_meal": {
        const [low, high] = action === "estimate_meal" ? [500, 2000] : [1, 20000];
        const kcal = required(form, "kcal", low, high);
        this.addFood(day, when, { name: action === "estimate_meal" ? "Estimated meal" : "Quick intake", grams: null,
                                  density_position: null, kcal, protein: null, carbs: null, fat: null, sugar: null, alcohol: null });
        return "food";
      }
      case "estimate_day": case "fasted": case "clear_estimate": {
        if (action === "fasted" && this.food(day).length) throw new InputError("Only mark a day as fasted when it has no logged food.");
        const kcal = action === "estimate_day" ? required(form, "kcal", 1, 20000) : null;
        const row = this.ensureDay(day);
        Object.assign(row, { estimate: kcal, fasted: Number(action === "fasted") });
        this.writeDay(row);
        return "food";
      }
      case "density":
        this.addFood(day, when, this.chosen(form));
        return "food";
      case "repeat_food": {
        const row = this.food().find((f) => f.id === id());
        if (!row) throw new InputError("That food is no longer in the log.");
        let item: Portion = portionOf(row as unknown as Row);
        if (row.grams !== null) {
          const grams = required(form, "grams", 0.1, 10000);
          const position = required(form, "density", 0, 1);
          if (position === row.density_position) {
            const scale = grams / row.grams;
            const scaled = (v: number | null) => (v === null ? null : v * scale);
            item = { ...item, grams, density_position: position, kcal: row.kcal * scale, protein: scaled(row.protein),
                     carbs: scaled(row.carbs), fat: scaled(row.fat), sugar: scaled(row.sugar), alcohol: scaled(row.alcohol) };
          } else {
            const source = this.available().find((c) => c.name === row.name);
            if (!source) throw new InputError("This density is no longer in the catalogue. Use its saved density to repeat the portion.");
            item = densityPortion(row.name, grams, position, source.kcal, source.macros, source.limits);
          }
        }
        this.addFood(day, when, item);
        return "food";
      }
      case "custom": case "custom_density": case "custom_edit": case "custom_macros": {
        const editing = action === "custom_edit" || action === "custom_macros";
        const target = editing ? id() : null;
        const existing = target === null ? undefined : this.customs().find((c) => c.id === target);
        if (editing && !existing) throw new InputError("Choose a saved food.");
        const density = existing ? existing.density : action === "custom_density";
        if (density && !existing && this.customs().filter((c) => c.density).length >= 25) {
          throw new InputError("Remove a custom density before adding another.");
        }
        const macros = MACRO_KEYS.map((k) => number(form, k, 0, density ? 100 : 10000, true));
        const named = Object.fromEntries(MACRO_KEYS.map((k, i) => [k, macros[i]]));
        if (action === "custom_macros") {
          Object.assign(this.rows("weighin_custom_food").find((r) => Number(r.id) === target)!, named);
          this.store.queue("UPDATE weighin_custom_food SET protein=?, carbs=?, fat=?, sugar=?, alcohol=? WHERE id=?", [...macros, target]);
          return "macros";
        }
        const kcal = number(form, "kcal", 0.1, density ? 1000 : 20000, density) || 0;
        const name = nameFrom(form);
        this.saveCustomCheck(name, density, target);
        if (existing) {
          Object.assign(this.rows("weighin_custom_food").find((r) => Number(r.id) === target)!, { name, kcal, ...named });
          this.store.queue("UPDATE weighin_custom_food SET name=?, kcal=?, protein=?, carbs=?, fat=?, sugar=?, alcohol=? WHERE id=?",
                           [name, kcal, ...macros, target]);
        } else {
          const rowId = this.nextId("weighin_custom_food");
          this.rows("weighin_custom_food").push({ id: rowId, name, density: Number(density), kcal, ...named });
          this.store.queue("INSERT INTO weighin_custom_food VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", [rowId, name, Number(density), kcal, ...macros]);
        }
        return "food";
      }
      case "label_add": case "label_remove": {
        const target = id();
        if (action === "label_remove") {
          this.remove("weighin_density_samples", (r) => Number(r.id) !== target, "DELETE FROM weighin_density_samples WHERE id = ?", [target]);
          return "food";
        }
        if (!this.customs().some((c) => c.id === target && c.density)) throw new InputError("Choose a custom density.");
        const grams = required(form, "grams", 0.1, 10000);
        const kcal = required(form, "kcal", 0.1, 20000);
        if (100 * kcal / grams > 1000) throw new InputError("Check the label. The density exceeds 1,000 kcal per 100 g.");
        const rowId = this.nextId("weighin_density_samples");
        this.rows("weighin_density_samples").push({ id: rowId, density: target, grams, kcal });
        this.store.queue("INSERT INTO weighin_density_samples VALUES (?, ?, ?, ?)", [rowId, target, grams, kcal]);
        return "food";
      }
      case "custom_log": case "custom_delete": {
        const target = id();
        if (action === "custom_delete") {
          this.remove("weighin_density_samples", (r) => Number(r.density) !== target, "DELETE FROM weighin_density_samples WHERE density = ?", [target]);
          this.remove("weighin_custom_food", (r) => Number(r.id) !== target, "DELETE FROM weighin_custom_food WHERE id = ?", [target]);
          return "food";
        }
        const row = this.customs().find((c) => c.id === target && !c.density);
        if (!row) throw new InputError("Choose a saved food.");
        this.addFood(day, when, { name: row.name, grams: null, density_position: null, kcal: row.kcal, protein: row.protein,
                                  carbs: row.carbs, fat: row.fat, sugar: row.sugar, alcohol: row.alcohol });
        return "food";
      }
      case "meal_create": case "meal_add": case "meal_log": case "meal_delete": case "meal_remove": {
        let meal: number;
        if (action === "meal_create") {
          const name = nameFrom(form);
          if (this.meals().some((m) => nocase(m.name, name) === 0)) throw new InputError("That name or record already exists.");
          meal = this.nextId("weighin_meals");
          this.rows("weighin_meals").push({ id: meal, name });
          this.store.queue("INSERT INTO weighin_meals VALUES (?, ?)", [meal, name]);
        } else {
          meal = whole(form, "meal", 1, ID_MAX);
        }
        if (action === "meal_create" || action === "meal_add") {
          // Each ticked portion is a field item_<id>: only portions of this date are copied.
          const ids = Object.keys(form).filter((k) => k.startsWith("item_")).map((k) => whole({ id: form[k] }, "id", 1, ID_MAX));
          for (const foodId of [...new Set(ids)]) {
            const food = this.food(day).find((f) => f.id === foodId);
            if (!food) continue;
            const rowId = this.nextId("weighin_meal_items");
            const item = portionOf(food as unknown as Row);
            this.rows("weighin_meal_items").push({ id: rowId, meal, ...item });
            this.store.queue("INSERT INTO weighin_meal_items VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", [rowId, meal, ...FOOD_KEYS.map((k) => item[k])]);
          }
        } else if (action === "meal_log") {
          const items = this.meals().find((m) => m.id === meal)?.items ?? [];
          if (!items.length) throw new InputError("Add a food to this meal first.");
          for (const item of items) this.addFood(day, when, portionOf(item as unknown as Row));
        } else if (action === "meal_remove") {
          const item = id();
          this.remove("weighin_meal_items", (r) => !(Number(r.meal) === meal && Number(r.id) === item),
                      "DELETE FROM weighin_meal_items WHERE meal = ? AND id = ?", [meal, item]);
        } else {
          this.remove("weighin_meal_items", (r) => Number(r.meal) !== meal, "DELETE FROM weighin_meal_items WHERE meal = ?", [meal]);
          this.remove("weighin_meals", (r) => Number(r.id) !== meal, "DELETE FROM weighin_meals WHERE id = ?", [meal]);
        }
        return "food";
      }
      default:
        throw new InputError("Unknown form action.");
    }
  }
}

function portionOf(r: Row): Portion {
  return { name: String(r.name), grams: nul(r.grams), density_position: nul(r.density_position), kcal: Number(r.kcal),
           protein: nul(r.protein), carbs: nul(r.carbs), fat: nul(r.fat), sugar: nul(r.sugar), alcohol: nul(r.alcohol) };
}

/** Activity energy above the daily baseline: steps and every logged activity. */
export const activityBurn = (t: { steps: number; active: number; climbing: number; misc: number }): number =>
  t.steps * STEP_KCAL + t.active + t.climbing + t.misc;
