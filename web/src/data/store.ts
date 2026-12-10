// Every table in memory, read once at start; each change updates the memory at once and returns the SQL that the
// database worker writes in one transaction. Nothing is read again from the database while the app runs.
import { writeCsv } from "./csv";
import { ordinal, trainingDay } from "./days";
import { fromIsoformat, instantOf } from "./isodate";
import { floatText, round6 } from "./format";
import { EXTRA_FIELDS, FIELDS, firstHold, parseSessions, type Record_, type Session } from "./session";

export const MAX_DEVICES = 12; // Launcher devices, at most six tiles per row
export const DEVICE_NAME_MAX = 10; // characters: a name stays on one line in a phone's Launcher tile
const NUCLEAR_RPE = 6, NUCLEAR_AFTER_CLIMB_MS = 90 * 60_000; // a hard climb: Nuclear mode by default for 90 minutes
export const CUES = ["sound", "vibrate", "wake"] as const;
const CHANGED_IN_PLACE = new Set(["curve_settings", "curve_timer", "climbs", "supplements", "habits", "habit_days", "session_edits",
  "physical_plans", "physical_records", "physical_taps", "physical_tap_size",
  // WeighIn's tables, which Production does not have (WeighIn is previews only for now).
  ...(__VARIANT__ === "production" ? [] : ["weighin_profile", "weighin_days", "weighin_food", "weighin_activity", "weighin_custom_food",
                                           "weighin_density_samples", "weighin_meals", "weighin_meal_items"])]);
const randomToken = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
  .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export type Row = Record<string, unknown>;
export type Statement = [sql: string, params: unknown[]];
export type Device = { name: string; added: number; bilateral: boolean; muscle: string };
/** The muscles a device can be set to train (the user, 1 December 2026): flexor digitorum profundus and superficialis,
 *  flexor pollicis longus, the interossei, adductors, abductors, or another. "" until chosen. */
export const MUSCLES = ["FDP", "FDS", "FPL", "INT", "ADD", "ABD", "Other"] as const;

const COLUMNS = [...FIELDS, ...EXTRA_FIELDS];
const RUN_ERROR = "The Curve convolution run identifiers disagree with the recorded hands, devices or hold order";

function sessionOf(row: Row): Session {
  return {
    session_number: Number(row.session_number), date_time: String(row.date_time), side: String(row.side),
    gripper: String(row.gripper), reps: Number(row.reps), rest: Number(row.rest), weight: Number(row.weight),
    max_hold: Number(row.max_hold), rep1: row.rep1 === null || row.rep1 === undefined ? null : Number(row.rep1),
    mode: String(row.mode ?? ""), rep_times: String(row.rep_times ?? ""), run_id: String(row.run_id ?? ""),
  };
}

/** Records in the order every page uses: ORDER BY date_time, id (date texts compare as SQLite's BINARY collation). */
function byTime(a: Record_, b: Record_): number {
  return a.session.date_time < b.session.date_time ? -1 : a.session.date_time > b.session.date_time ? 1 : a.id - b.id;
}

export type Workout = { id: number; holds: Record_[] };
/** A Launcher mode switch and the distinct training days it applied to this calendar year. */
export type ModeDays = { active: boolean; used: number };
/** A rejected burn-in hold: when (s since the epoch), the load (lb) and the hold (s). */
export type Attempt = [at: number, weight: number, hold: number];

/** Store.workouts(): records grouped by run_id (a Curve convolution run), else one per record, in record order. A run
 *  must be at most 6 one-rep holds of one hand, the first "curve_fresh" and the rest "curve_tired". */
export function workoutsOf(records: Record_[]): Workout[] {
  const groups = new Map<string | number, Record_[]>();
  for (const record of records) {
    const key = record.session.run_id || record.id;
    groups.set(key, [...(groups.get(key) ?? []), record]);
  }
  return [...groups.values()].map((holds) => {
    const opener = holds[0].session;
    if (opener.run_id) {
      const roles = holds.map((h) => h.session.mode);
      const valid = roles.length <= 6 && roles.every((m, i) => m === (i === 0 ? "curve_fresh" : "curve_tired"))
        && holds.every((h) => h.session.gripper === opener.gripper && h.session.side === opener.side && h.session.reps === 1);
      if (!valid) throw new Error(RUN_ERROR);
    }
    return { id: holds[0].id, holds };
  });
}

export class Store {
  records: Record_[];
  devices: Device[];
  preferences: Map<string, unknown>;
  /** Every table as read at start, for the parts of the app that keep their own rows (kept as they are). */
  tables: Record<string, Row[]>;
  /** Changes not yet handed to the database worker (take()). */
  private pending: Statement[] = [];
  private lastId: number;
  private attempts: { gripper: string; side: string; at: number; weight: number; hold: number }[];
  private sickStarts: Map<number, string>;
  private cached: { sessions?: Session[]; bilateral?: Set<string> } = {};

  constructor(tables: Record<string, Row[]>, sequence: number) {
    this.tables = tables;
    this.records = (tables.sessions ?? []).map((row) => ({ id: Number(row.id), session: sessionOf(row) })).sort(byTime);
    this.devices = (tables.devices ?? []).map((row) => ({ name: String(row.name), added: Number(row.added), bilateral: !!row.bilateral,
                                                          muscle: String(row.muscle ?? "") }))
      .sort((a, b) => a.added - b.added);
    this.preferences = new Map((tables.preferences ?? []).map((row) => [String(row.key), row.value]));
    this.attempts = (tables.onboarding_attempts ?? []).map((row) => ({ gripper: String(row.gripper), side: String(row.side),
      at: Number(row.at), weight: Number(row.weight), hold: Number(row.hold) }));
    this.sickStarts = new Map((tables.sick_day_starts ?? []).map((row) => [Number(row.session_id), String(row.day)]));
    this.lastId = Math.max(sequence, ...this.records.map((r) => r.id), 0);
  }

  /** The state before an action, so a refused action leaves nothing behind (each action is one database
   *  transaction). Only the tables whose rows the app changes in place are copied; sessions live in
   *  `records`, and the other tables are only read. */
  checkpoint() {
    return {
      tables: Object.fromEntries(Object.entries(this.tables).map(([name, rows]) => [name, CHANGED_IN_PLACE.has(name) ? structuredClone(rows) : rows])),
      records: this.records, devices: this.devices.map((d) => ({ ...d })), preferences: new Map(this.preferences), pending: this.pending.length,
      lastId: this.lastId, attempts: [...this.attempts], sickStarts: new Map(this.sickStarts),
    };
  }

  rollback(saved: ReturnType<Store["checkpoint"]>): void {
    Object.assign(this, { tables: saved.tables, records: saved.records, devices: saved.devices, preferences: saved.preferences,
                          lastId: saved.lastId, attempts: saved.attempts, sickStarts: saved.sickStarts });
    this.pending.length = saved.pending;
    this.changed();
  }

  /** The statements of every change since the last call, for one transaction. */
  take(): Statement[] {
    const out = this.pending;
    this.pending = [];
    return out;
  }

  private write(sql: string, params: unknown[] = []): void {
    this.pending.push([sql, params]);
  }

  /** A change made by a part of the app that keeps its own rows in `tables` (Curve convolution's run). */
  queue(sql: string, params: unknown[] = []): void {
    this.write(sql, params);
  }

  /** Sessions or devices changed: derived lists are made again when next asked for. */
  private changed(): void {
    this.cached = {};
  }

  /** Every session ordered by date_time, id. The same objects until something changes, so results kept by them
   *  (Fitter.history) stay valid. */
  sessions(): Session[] {
    return (this.cached.sessions ??= this.records.map((r) => r.session));
  }

  deviceNames(): string[] {
    return this.devices.map((d) => d.name);
  }

  /** Devices held with both hands together: added that way, or with sessions recorded for both hands. */
  bilateral(): Set<string> {
    return (this.cached.bilateral ??= new Set([...this.devices.filter((d) => d.bilateral).map((d) => d.name),
      ...this.records.filter((r) => r.session.side === "both").map((r) => r.session.gripper)]));
  }

  /** A device's lines: ["both"] for a two-handed device, else left and right. */
  sidesOf(gripper: string): string[] {
    return this.bilateral().has(gripper) ? ["both"] : ["left", "right"];
  }

  preference(key: string): unknown {
    return this.preferences.get(key);
  }

  /** INSERT OR REPLACE INTO preferences, only when the value changes. */
  setPreference(key: string, value: unknown): void {
    if (this.preferences.has(key) && this.preferences.get(key) === value) return;
    this.preferences.set(key, value);
    this.write("INSERT OR REPLACE INTO preferences VALUES (?, ?)", [key, value]);
  }

  /** Session cues (sound, vibrate, wake), each on until switched off in Settings. */
  cues(): Record<(typeof CUES)[number], boolean> {
    return Object.fromEntries(CUES.map((cue) => [cue, Boolean(this.preferences.get(`cue_${cue}`) ?? 1)])) as never;
  }

  /** Sick Day: on until switched off; the days it applied to this year (its start day, else the session's day). */
  sickDays(today: string): ModeDays {
    const days = new Set<string>();
    for (const { id, session } of this.records) {
      if (session.mode !== "sick_day") continue;
      const day = this.sickStarts.get(id) ?? trainingDay(session.date_time);
      if (day.slice(0, 4) === today.slice(0, 4) && day <= today) days.add(day);
    }
    return { active: Boolean(this.preferences.get("sick_day")), used: days.size };
  }

  setSickDay(enabled: boolean): void {
    this.setPreference("sick_day", Number(enabled));
  }

  /** The latest climb at RPE 6 or more logged in the last 90 minutes: its rowid and when its 90 minutes end (ms). */
  hardClimb(nowMs: number): { rowid: number; end: number } | null {
    let latest: Row | null = null;
    for (const row of this.tables.climbs ?? []) {
      if (Number(row.rpe) >= NUCLEAR_RPE && row.logged !== "" && (latest === null || String(row.logged) > String(latest.logged))) latest = row;
    }
    if (!latest) return null;
    const end = fromIsoformat(String(latest.logged)).micros / 1000 + NUCLEAR_AFTER_CLIMB_MS;
    return nowMs < end ? { rowid: Number(latest._rowid), end } : null;
  }

  /** When a hard climb's Nuclear default ends (ms), unless it was switched off; null without one. */
  nuclearDefault(nowMs: number): number | null {
    const climb = this.hardClimb(nowMs);
    return climb && Number(this.preferences.get("nuclear_dismissed")) !== climb.rowid ? climb.end : null;
  }

  /** Nuclear mode applies to the training day it was switched on, and for 90 minutes after a hard climb (until
   *  switched off); the days it applied to this year. */
  nuclear(today: string, nowMs: number): ModeDays {
    const days = new Set(this.records.filter((r) => r.session.mode === "nuclear").map((r) => trainingDay(r.session.date_time)));
    return { active: Number(this.preferences.get("nuclear_day")) === ordinal(today) || this.nuclearDefault(nowMs) !== null,
             used: [...days].filter((day) => day.slice(0, 4) === today.slice(0, 4) && day <= today).length };
  }

  /** Switching Nuclear mode off also dismisses a hard climb's default. */
  setNuclear(enabled: boolean, today: string, nowMs: number): void {
    const climb = this.hardClimb(nowMs);
    this.setPreference("nuclear_day", enabled ? ordinal(today) : 0);
    this.setPreference("nuclear_dismissed", climb && !enabled ? climb.rowid : 0);
  }

  /** Opening another device in the Launcher switches Sick Day and Nuclear mode off. Returns whether the device
   *  changed (and one was opened before), so the caller resets Curve convolution too. A device named like a number
   *  ("123") comes back from the database as one: it still counts as the same device. */
  resetModes(gripper: string): boolean {
    const stored = this.preferences.get("launcher_device");
    const same = stored !== undefined && (String(stored) === gripper || (typeof stored === "number" && Number(gripper) === stored));
    if (same) return false;
    this.setPreference("launcher_device", gripper);
    if (stored === undefined) return false;
    for (const key of ["sick_day", "nuclear_day", "nuclear_dismissed"]) this.setPreference(key, 0);
    return true;
  }

  /** Add a device by display name; stored as a lower-case key. Returns the key. */
  addDevice(name: string, bilateral: boolean): string {
    const key = name.split(/\s+/).filter((w) => w).join(" ").toLowerCase();
    if (!new RegExp(`^[a-z0-9][a-z0-9 -]{0,${DEVICE_NAME_MAX - 1}}$`).test(key)) {
      throw new Error(`Name the device with up to ${DEVICE_NAME_MAX} letters, digits, spaces or hyphens.`);
    }
    if (this.deviceNames().includes(key)) throw new Error("That device is already listed.");
    if (this.devices.length >= MAX_DEVICES) throw new Error(`The Launcher holds up to ${MAX_DEVICES} devices.`);
    const added = Math.max(0, ...this.devices.map((d) => d.added)) + 1;
    this.devices.push({ name: key, added, bilateral, muscle: "" });
    this.write("INSERT INTO devices (name, added, bilateral) VALUES (?, ?, ?)", [key, added, Number(bilateral)]);
    this.changed();
    return key;
  }

  /** The muscle a device trains ("" until chosen). */
  muscle(key: string): string {
    return this.devices.find((d) => d.name === key)?.muscle ?? "";
  }

  /** Choose the muscle a device trains: one of MUSCLES, or "" for none. */
  setMuscle(key: string, muscle: string): void {
    const device = this.devices.find((d) => d.name === key);
    if (!device) throw new Error("Choose a listed device.");
    if (muscle !== "" && !(MUSCLES as readonly string[]).includes(muscle)) throw new Error("Choose the muscle the device trains.");
    if (device.muscle === muscle) return;
    device.muscle = muscle;
    this.write("UPDATE devices SET muscle = ? WHERE name = ?", [muscle, key]);
  }

  /** Remove an added device that has no recorded sessions. */
  removeDevice(key: string): void {
    if (this.records.some((r) => r.session.gripper === key)) throw new Error("This device has recorded sessions and stays listed.");
    if (!this.devices.some((d) => d.name === key)) return;
    this.devices = this.devices.filter((d) => d.name !== key);
    this.write("DELETE FROM devices WHERE name = ?", [key]);
    this.changed();
  }

  /** Delete a device and everything recorded on it: its sessions (and their Sick Day starts and edit records), its
   *  retry attempts and its entry. Returns the number of sessions deleted. */
  deleteDevice(key: string): number {
    const ids = this.records.filter((r) => r.session.gripper === key).map((r) => r.id);
    const gone = new Set(ids);
    for (const id of ids) {
      this.sickStarts.delete(id);
      this.write("DELETE FROM sick_day_starts WHERE session_id = ?", [id]);
    }
    for (const id of ids) this.write("DELETE FROM session_edits WHERE session_id = ?", [id]);
    if (this.tables.session_edits) this.tables.session_edits = this.tables.session_edits.filter((r) => !gone.has(Number(r.session_id)));
    this.records = this.records.filter((r) => !gone.has(r.id));
    this.write("DELETE FROM sessions WHERE gripper = ?", [key]);
    this.attempts = this.attempts.filter((a) => a.gripper !== key);
    this.write("DELETE FROM onboarding_attempts WHERE gripper = ?", [key]);
    this.devices = this.devices.filter((d) => d.name !== key);
    this.write("DELETE FROM devices WHERE name = ?", [key]);
    this.changed();
    return ids.length;
  }

  /** A burn-in hold outside 20–240 s: kept for the retry advice, not as a session. */
  saveAttempt(gripper: string, side: string, at: number, weight: number, hold: number): void {
    this.attempts.push({ gripper, side, at, weight, hold });
    this.write("INSERT INTO onboarding_attempts VALUES (?, ?, ?, ?, ?)", [gripper, side, at, weight, hold]);
  }

  /** The newest rejected attempt of a line (time, load in lb, hold) if no session of the line came after it. */
  pendingAttempt(gripper: string, side: string, line: readonly Session[]): Attempt | null {
    let newest: (typeof this.attempts)[number] | null = null;
    for (const a of this.attempts) if (a.gripper === gripper && a.side === side && (newest === null || a.at > newest.at)) newest = a;
    const latest = Math.max(0, ...line.map((s) => instantOf(s.date_time) / 1e6));
    return newest && newest.at > latest ? [newest.at, newest.weight, newest.hold] : null;
  }

  /** Store a session (with the day its Sick Day started); returns its record id. */
  save(session: Session, sickDay: string | null = null): number {
    const id = ++this.lastId;
    this.records = [...this.records, { id, session }].sort(byTime);
    this.write(`INSERT INTO sessions (id, ${COLUMNS.join(", ")}) VALUES (${["?", ...COLUMNS.map(() => "?")].join(", ")})`,
               [id, ...COLUMNS.map((c) => session[c])]);
    if (sickDay !== null) {
      this.sickStarts.set(id, sickDay);
      this.write("INSERT INTO sick_day_starts VALUES (?, ?)", [id, sickDay]);
    }
    this.changed();
    return id;
  }

  workouts(): Workout[] {
    return workoutsOf(this.records);
  }

  /** The workout (a session, or a Curve convolution run) holding a record id. */
  workout(id: number): Workout {
    const found = this.workouts().find((w) => w.holds.some((h) => h.id === id));
    if (!found) throw new Error("This session is no longer available");
    return found;
  }

  /** The date a session had before its first edit (session_edits), else `fallback`. */
  originalTimestamp(id: number, fallback: string): string {
    const rows = (this.tables.session_edits ?? []).filter((r) => Number(r.session_id) === id).sort((a, b) => (String(a.week) < String(b.week) ? -1 : 1));
    return rows.length ? String(rows[0].original_date_time) : fallback;
  }

  /** Save an edited workout: one edit per training week (`week`, its Monday), recording the original date. */
  editWorkout(workout: Workout, revised: Session[], week: string, original: string): void {
    const changes = workout.holds.map((h, i) => ({ id: h.id, before: h.session, after: revised[i] }))
      .filter((c) => JSON.stringify(c.before) !== JSON.stringify(c.after));
    if (!changes.length) return;
    this.tables.session_edits ??= [];
    if (this.tables.session_edits.some((r) => String(r.week) === week)) throw new Error("A session has already been edited this week");
    const byId = new Map(changes.map((c) => [c.id, c.after]));
    this.records = this.records.map((r) => (byId.has(r.id) ? { id: r.id, session: byId.get(r.id)! } : r)).sort(byTime);
    for (const { id, after } of changes) {
      this.write(`UPDATE sessions SET ${COLUMNS.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`, [...COLUMNS.map((c) => after[c]), id]);
    }
    this.tables.session_edits.push({ week, session_id: workout.id, original_date_time: original });
    this.write("INSERT INTO session_edits VALUES (?, ?, ?)", [week, workout.id, original]);
    this.changed();
  }

  /** Delete a workout's sessions with their Sick Day start and force traces. */
  deleteWorkout(workout: Workout): void {
    const ids = new Set(workout.holds.map((h) => h.id));
    this.records = this.records.filter((r) => !ids.has(r.id));
    for (const id of ids) {
      this.sickStarts.delete(id);
      this.write("DELETE FROM sick_day_starts WHERE session_id = ?", [id]);
      this.write("DELETE FROM sessions WHERE id = ?", [id]);
    }
    this.changed();
  }

  /** Each day's habits ticked, as (colour slot, name), by slot. */
  habitDays(): Map<string, [number, string][]> {
    const habits = new Map((this.tables.habits ?? []).map((h) => [Number(h.id), [Number(h.slot), String(h.name)] as [number, string]]));
    const days = new Map<string, [number, string][]>();
    for (const row of this.tables.habit_days ?? []) {
      const habit = habits.get(Number(row.habit));
      if (!habit) continue;
      const day = String(row.day);
      days.set(day, [...(days.get(day) ?? []), habit]);
    }
    for (const marks of days.values()) marks.sort((a, b) => a[0] - b[0]);
    return new Map([...days].sort(([a], [b]) => (a < b ? -1 : 1)));
  }

  /** Each day with climbing ("climb") or supplemental training ("supplement"). */
  activityDays(): Map<string, Set<string>> {
    const days = new Map<string, Set<string>>();
    for (const [table, kind] of [["climbs", "climb"], ["supplements", "supplement"]] as const) {
      for (const row of this.tables[table] ?? []) {
        const day = String(row.day);
        if (!days.has(day)) days.set(day, new Set());
        days.get(day)!.add(kind);
      }
    }
    return days;
  }

  /** Climbs (the activity log), as stored. */
  climbs(): Row[] {
    return this.tables.climbs ?? [];
  }

  /** Curve convolution switched on (curve_settings.enabled). */
  curveEnabled(): boolean {
    return Boolean(this.tables.curve_settings?.[0]?.enabled);
  }

  /** Curve convolution's settings: a new version for a page without a run, and the switch. */
  configureCurve(fields: Record<string, string | undefined>): void {
    const timer = this.tables.curve_timer?.[0];
    if (timer && timer.run === null) {
      timer.version = randomToken();
      this.write("UPDATE curve_timer SET version=? WHERE run IS NULL", [timer.version]);
    }
    if ("enabled" in fields) {
      if (fields.enabled !== "0" && fields.enabled !== "1") throw new Error("Choose On or Off for Curve convolution.");
      const settings = this.tables.curve_settings?.[0];
      const enabled = Number(fields.enabled === "1");
      if (settings) settings.enabled = enabled;
      this.write("UPDATE curve_settings SET enabled=?", [enabled]);
    }
  }

  /** A device for every gripper with sessions but none listed, after the others, in the order of their first session.
   *  They are added with the sessions, so viewing a page never writes. */
  private listNewDevices(): Statement[] {
    const listed = new Set(this.deviceNames());
    const first = new Map<string, string>();
    for (const { session } of this.records) {
      const seen = first.get(session.gripper);
      if (seen === undefined || session.date_time < seen) first.set(session.gripper, session.date_time);
    }
    const missing = [...first].filter(([name]) => !listed.has(name)).sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0)).map(([n]) => n);
    const last = Math.max(0, ...this.devices.map((d) => d.added));
    return missing.map((name, i) => {
      this.devices.push({ name, added: last + 1 + i, bilateral: false, muscle: "" });
      return ["INSERT INTO devices (name, added) VALUES (?, ?)", [name, last + 1 + i]] as Statement;
    });
  }

  /** A Curve convolution run under way (curve_timer.run), or null. */
  curveRun(): { gripper: string; run_id: string } | null {
    const raw = this.tables.curve_timer?.[0]?.run;
    return raw ? JSON.parse(String(raw)) : null;
  }

  /** POST /sessions/import: read and check the whole file, refuse a date after today (+1 h), skip duplicates (same
   *  device, hand, instant and load to 6 decimals, against stored sessions and earlier rows), add the rest in file
   *  order, then check the Curve convolution runs; any error leaves everything as it was. */
  importCsv(text: string, now: Date): { added: number; skipped: number } {
    const sessions = parseSessions(text, "The CSV file");
    const limit = now.getTime() * 1000 + 3600e6;
    const late = sessions.find((s) => instantOf(s.date_time) > limit);
    if (late) throw new Error(`The CSV file has a session dated after today (${late.date_time.slice(0, 10)}): check date_time.`);
    const key = (s: Session) => `${s.gripper}\u0000${s.side}\u0000${instantOf(s.date_time)}\u0000${round6(s.weight)}`;
    const existing = new Set(this.records.map((r) => key(r.session)));
    const fresh: Record_[] = [];
    let skipped = 0, id = this.lastId;
    for (const s of sessions) {
      if (existing.has(key(s))) { skipped++; continue; }
      existing.add(key(s));
      fresh.push({ id: ++id, session: s });
    }
    const records = [...this.records, ...fresh].sort(byTime);
    workoutsOf(records); // throws on inconsistent run ids, before anything changes
    this.records = records;
    this.lastId = id;
    this.changed();
    for (const { id, session } of fresh) {
      this.write(`INSERT INTO sessions (id, ${COLUMNS.join(", ")}) VALUES (${["?", ...COLUMNS.map(() => "?")].join(", ")})`,
                 [id, ...COLUMNS.map((c) => session[c])]);
    }
    for (const statement of this.listNewDevices()) this.pending.push(statement);
    return { added: fresh.length, skipped };
  }

  /** GET /sessions.csv: every session, newest first; rep1 as the first hold; numbers as floatText writes them. */
  exportCsv(): string {
    const cell = (value: unknown, real: boolean) =>
      value === null || value === undefined ? "" : real ? floatText(Number(value)) : String(value);
    const rows = [...this.records].reverse().map(({ session: s }) => [
      cell(s.session_number, false), s.date_time, s.side, s.gripper, cell(s.reps, false), cell(s.rest, false),
      cell(s.weight, true), cell(s.max_hold, true), cell(firstHold(s), true), s.mode, s.rep_times, s.run_id,
    ]);
    return writeCsv([[...COLUMNS], ...rows]);
  }
}
