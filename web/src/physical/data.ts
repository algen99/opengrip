// Physical training's saved blocks, workouts and counted reps (PhysicalTraining's tables), kept in the Store's tables
// in memory; each change also queues its SQL for the database worker. Rows keep their SQLite rowid, so a later change
// names the same row in memory and in the database.
import { jsonText } from "../data/format";
import type { Row, Store } from "../data/store";
import { exerciseName, Plan, WorkoutRecord, type Setup, type Work } from "./programs";

/** Keys whose numbers are stored as floats in a block's setup (JSON): "20.0", not "20". */
const FLOATS = new Set(["load", "Squat", "Press", "Deadlift"]);
export const setupJson = (setup: Setup) => jsonText(setup, FLOATS);
export const workJson = (work: Work[]) => jsonText(work, FLOATS);
export type Tap = { day: string; label: string; at: string; reps: number };

export class PhysicalData {
  constructor(private store: Store) {
    for (const name of ["physical_plans", "physical_records", "physical_taps", "physical_tap_size"]) store.tables[name] ??= [];
  }

  private rows(name: string): Row[] { return this.store.tables[name]; }
  private nextRowid(name: string): number { return Math.max(0, ...this.rows(name).map((r) => Number(r._rowid ?? r.id ?? 0))) + 1; }

  plans(): Plan[] {
    return [...this.rows("physical_plans")].sort((a, b) => Number(a.id) - Number(b.id)).map((row) => {
      const id = Number(row.id);
      const logged = this.recordRows(id).map((r) => String(r.day));
      const plan = new Plan(id, String(row.method), String(row.movement_group), exerciseName(String(row.exercise)), String(row.start),
                            Number(row.weeks), JSON.parse(String(row.weekdays)), JSON.parse(String(row.setup)), !!Number(row.enabled ?? 1));
      plan.done = logged.length;
      if (plan.parts && logged.length >= plan.totalParts) plan.finished = logged[plan.totalParts - 1];
      return plan;
    });
  }

  plan(id: string | number): Plan {
    const found = this.plans().find((p) => p.id === Number(id));
    if (!found) throw new Error("Choose a saved plan.");
    return found;
  }

  private recordRows(plan: number): Row[] {
    return this.rows("physical_records").filter((r) => Number(r.plan) === plan).sort((a, b) => (String(a.day) < String(b.day) ? -1 : 1));
  }

  logs(p: Plan): WorkoutRecord[] {
    return this.recordRows(p.id).map((r) => new WorkoutRecord(String(r.day),
      (JSON.parse(String(r.work)) as Work[]).map((w) => ({ ...w, label: exerciseName(w.label) })), JSON.parse(String(r.actual)), String(r.note ?? "")));
  }

  addPlan(method: string, group: string, exercise: string, start: string, weeks: number, days: number[], setup: Setup): number {
    const id = this.nextRowid("physical_plans");
    const row = { _rowid: id, id, method, movement_group: group, exercise, start, weeks, weekdays: jsonText(days), setup: setupJson(setup), enabled: 1 };
    this.rows("physical_plans").push(row);
    this.store.queue("INSERT INTO physical_plans(id,method,movement_group,exercise,start,weeks,weekdays,setup) VALUES(?,?,?,?,?,?,?,?)",
                     [id, method, group, exercise, start, weeks, row.weekdays, row.setup]);
    return id;
  }

  updatePlan(p: Plan, fields: { weeks?: number; enabled?: boolean; days?: number[] } = {}): void {
    const row = this.rows("physical_plans").find((r) => Number(r.id) === p.id)!;
    row.setup = setupJson(p.setup);
    if (fields.weeks === undefined) {
      this.store.queue("UPDATE physical_plans SET setup=? WHERE id=?", [row.setup, p.id]);
      return;
    }
    Object.assign(row, { weeks: fields.weeks, enabled: Number(fields.enabled), weekdays: jsonText(fields.days) });
    this.store.queue("UPDATE physical_plans SET weeks=?,enabled=?,weekdays=?,setup=? WHERE id=?", [row.weeks, row.enabled, row.weekdays, row.setup, p.id]);
  }

  deletePlan(p: Plan): void {
    for (const [table, column] of [["physical_records", "plan"], ["physical_taps", "plan"], ["physical_plans", "id"]] as const) {
      this.store.tables[table] = this.rows(table).filter((r) => Number(r[column]) !== p.id);
      this.store.queue(`DELETE FROM ${table} WHERE ${column}=?`, [p.id]);
    }
  }

  /** INSERT OR REPLACE a workout (the plan and day are its key). */
  saveRecord(p: Plan, day: string, work: Work[], actual: number[][][], note: string): void {
    const rows = this.rows("physical_records").filter((r) => !(Number(r.plan) === p.id && r.day === day));
    const row = { plan: p.id, day, work: workJson(work), actual: jsonText(actual), note };
    this.store.tables.physical_records = [...rows, row];
    this.store.queue("INSERT OR REPLACE INTO physical_records VALUES(?,?,?,?,?)", [p.id, day, row.work, row.actual, note]);
  }

  deleteRecord(p: Plan, day: string): void {
    this.store.tables.physical_records = this.rows("physical_records").filter((r) => !(Number(r.plan) === p.id && r.day === day));
    this.store.queue("DELETE FROM physical_records WHERE plan=? AND day=?", [p.id, day]);
  }

  setActual(p: Plan, day: string, actual: number[][][]): void {
    const row = this.rows("physical_records").find((r) => Number(r.plan) === p.id && r.day === day);
    if (!row) return;
    row.actual = jsonText(actual);
    this.store.queue("UPDATE physical_records SET actual=? WHERE plan=? AND day=?", [row.actual, p.id, day]);
  }

  /** The plan's taps, oldest first (by time, then rowid); one day's with `day`. */
  taps(p: Plan, day: string | null = null): Tap[] {
    return this.rows("physical_taps").filter((r) => Number(r.plan) === p.id && (day === null || r.day === day))
      .sort((a, b) => (String(a.at) < String(b.at) ? -1 : String(a.at) > String(b.at) ? 1 : Number(a._rowid) - Number(b._rowid)))
      .map((r) => ({ day: String(r.day), label: String(r.label), at: String(r.at), reps: Number(r.reps) }));
  }

  tapSize(label: string, fallback: number): number {
    const row = this.rows("physical_tap_size").find((r) => r.label === label);
    return row ? Number(row.reps) : fallback;
  }

  tap(p: Plan, day: string, label: string, at: string, reps: number, size: number): void {
    const rowid = this.nextRowid("physical_taps");
    this.rows("physical_taps").push({ _rowid: rowid, plan: p.id, day, label, at, reps });
    this.store.queue("INSERT INTO physical_taps(rowid,plan,day,label,at,reps) VALUES(?,?,?,?,?,?)", [rowid, p.id, day, label, at, reps]);
    this.store.tables.physical_tap_size = [...this.rows("physical_tap_size").filter((r) => r.label !== label), { label, reps: size }];
    this.store.queue("INSERT OR REPLACE INTO physical_tap_size VALUES(?,?)", [label, size]);
  }

  /** Take the day's last tap of an exercise back. */
  untap(p: Plan, day: string, label: string): void {
    const mine = this.rows("physical_taps").filter((r) => Number(r.plan) === p.id && r.day === day && r.label === label)
      .sort((a, b) => (String(a.at) < String(b.at) ? 1 : String(a.at) > String(b.at) ? -1 : Number(b._rowid) - Number(a._rowid)));
    if (!mine.length) return;
    this.store.tables.physical_taps = this.rows("physical_taps").filter((r) => r !== mine[0]);
    this.store.queue("DELETE FROM physical_taps WHERE rowid=?", [Number(mine[0]._rowid)]);
  }
}
