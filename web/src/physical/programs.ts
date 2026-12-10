// Exercise programs for Physical training: the library, a saved block (Plan) and its
// workouts (WorkoutRecord), and each workout's prescription. Targets use clean reps or whole seconds. Days are "YYYY-MM-DD".
import { addDays, ordinal } from "../data/days";
import { shortText } from "../data/format";
import { LB_PER_KG } from "../data/session";

export type Program = { name: string; groups: string[]; weeks: number; weekdays: number[]; summary: string; instructions: string };

/** Older saved exercise names, shown under their equivalent grip. */
export const exerciseName = (name: string): string =>
  ({ "Pull-up": "Shoulder-width pull-up", "Chin-up": "Shoulder-width chin-up", "Shoulder rotation": "Shoulder external rotation" } as Record<string, string>)[name] ?? name;

export const GROUPS: Record<string, string[]> = {
  Push: ["Push-up", "Parallette push-up", "Ring push-up", "Feet-elevated push-up", "Diamond push-up", "Deficit push-up", "Pike push-up", "Dip", "Straight bar dip", "Overhead press", "Bench press", "Kettlebell press", "Kettlebell floor press"],
  Pull: ["Shoulder-width pull-up", "Close-grip pull-up", "Wide-grip pull-up", "Ring pull-up", "Shoulder-width chin-up", "Close-grip chin-up", "Wide-grip chin-up", "Ring row", "Kettlebell row", "Kettlebell high pull"],
  Legs: ["Squat", "Hindu squat", "Horse stance squat", "Constant-tension squat", "Split squat", "Walking lunge", "Reverse lunge", "Front-foot-elevated lunge", "Step-up", "Deadlift", "Goblet squat", "Kettlebell swing", "Kettlebell deadlift", "Kettlebell front squat"],
  Supplemental: ["Horse stance", "Shoulder external rotation", "Bear crawl", "Dead hang", "Calf raise", "Turkish get-up", "Farmer carry", "Jefferson curl", "Trap 3 raise", "Weighted butterfly", "Hip abduction", "Seated pike lift"],
};
const ALL = Object.keys(GROUPS);
/** Mobility (the user, 3 December 2026): three goals, each trained with timed holds. A block is fixed: four weeks of
 *  three workouts, either one goal every workout or the three goals in turn (daily undulating periodization); each
 *  workout trains one exercise. */
export const MOBILITY: Record<string, string[]> = {
  "Side split": ["Side split hold", "Pancake"],
  "Front split": ["Front split hold"],
  "Back bridge": ["Back bridge hold"],
};
export const MOBILITY_ROTATION = "Mobility rotation";
/** Seconds to get into position before the first hold of each exercise. */
export const MOBILITY_POSITION = 10; // 10 seconds, at the start and at each Resume (the user, 8 December 2026)
const THREE = [0, 2, 4], TWO = [1, 4];
const program = (name: string, groups: string[], weeks: number, weekdays: number[], summary: string, instructions: string): Program =>
  ({ name, groups, weeks, weekdays, summary, instructions });
export const LIBRARY: Record<string, Program> = {
  max20: program("Three max-effort sets", ALL, 4, THREE, "Three maximum-effort sets with short rests.",
    "Do as many clean reps as you can in each of three sets. Rest 20 seconds between sets."),
  sets: program("Straight sets", ALL, 6, THREE, "Repeat a chosen set and rep target.",
    "Pick a repeatable variation and leave enough rest to preserve your range of motion. Enter one result per set. Compare your best set and total reps over the block."),
  timed: program("Timed holds & carries", ALL, 4, TWO, "Accumulate seconds across timed bouts.",
    "Set a duration you can repeat with control. Use this for a horse stance, bear crawl or static hold. Start the clock when you reach the intended position. Record seconds for each bout."),
  emom: program("EMOM · Every minute on the minute", ALL, 6, THREE, "Build density in ten one-minute rounds.",
    "Start each set on the minute and rest for the remainder. Start around 30% of your clean maximum per round. Complete every round at target to add one rep to a single round next time. A short round keeps the targets in place."),
  wtb: program("WTB · Warm-up, top set, back-off", ["Pull"], 6, [0, 1, 2, 3, 4], "Peak your rep count using one top set per workout.",
    "Choose one familiar pull and perform it first. The original schedule uses five days per week. Warm up with about half your projected top set, rest 3–5 minutes, then do one clean top set. Rest 3–5 minutes and aim for 70% of today's actual top set. Avoid additional pulling during this block. Compare complete training weeks. After two consecutive comparisons without an increase, rest a few days and retest."),
  rows: program("First pull-up", ["Pull"], 8, THREE, "Build pulling volume with adjustable ring rows.",
    "Choose a ring height allowing 8–15 clean rows. Rotate three nonconsecutive sessions: three max sets with 5+ minutes rest, five sets at 70% of the latest max with 3 minutes rest, then three ascending ladders with 30 seconds between rungs. Above 15 clean reps, lower the rings 8–12 inches and recalibrate. Near horizontal, try a pull-up once or twice weekly. At five clean pull-ups consider the repetition block."),
  pull: program("Pull-up repetition block", ["Pull"], 8, THREE, "Alternate max sets, volume work and ladders.",
    "Start with 5–12 clean pull-ups and aim for three nonconsecutive days per week. Start with three technical-max sets, resting at least five minutes. On volume day, do ten sets at half the first max, rounded up, with exactly 60 seconds rest. Add one rep per set only after all ten reach target. On ladder day, do five ascending ladders with 30 seconds rest, restarting at one when the next rung is out of reach. For a test, taper volume about halfway in the final week and leave 48 hours before testing."),
  weighted: program("Fixed-load pull-up block", ["Pull"], 5, THREE, "Build five-set volume at one added load, then retest.",
    "For trainees with at least eight clean pull-ups with 10 lb added. Choose an 8–12 rep load. Use the same grip and load throughout. Start three reps below your max for each of five sets and rest 3–5 minutes. Complete the prescribed sets to advance through fourteen sessions. After 48–72 hours retest. For a longer block, that new result sets the next baseline."),
  wave: program("Weighted rep build", ["Push", "Pull"], 5, TWO, "Build three sets from six reps to ten.",
    "Use a tested 10-rep load. Repeat three sets of six in week one, then gradually add one rep per set in subsequent weeks. Complete three sets of ten before adding 5 lb and returning to six. The usual schedule is twice weekly."),
  redistribute: program("Fixed-total reps", ALL, 6, THREE, "Concentrate the same rep budget into fewer sets.",
    "Start with twice your clean max distributed across five sets. After success move one rep from the last set to an earlier set, balancing the earlier sets. With a max of ten, 4/4/4/4/4 becomes 5/4/4/4/3. Repeat an unfinished target. When progression stalls, rest and retest."),
  paused: program("Paused pull-up volume", ["Pull"], 12, THREE, "Build weekly sets while keeping reps steady.",
    "Use a pause at the top and keep the same range on each rep. Start 3 reps below your max. Each week has three parts that share its sets: eight in the first week and one more every week after. A part you miss carries over: your next workout is always the next part, and the block ends once every part is done."),
  speed: program("Explosive triples", ["Pull"], 4, TWO, "Practice fast pulls with a repeatable load.",
    "Use a 10-rep load for 8–10 sets of three, two or three times a week. Start with 20–40 seconds rest and allow more when speed drops. Keep reps crisp throughout the block."),
  pyramid: program("Pyramids", ALL, 4, THREE, "Add one rep per set to a clean peak, then subtract one per set back to one.",
    "Start with one rep, then do two, then three. When the next higher set looks doubtful, turn around. Count the peak once. A peak of four gives 1, 2, 3, 4, 3, 2, 1 for 16 total reps. Log each set in order, including a shortened descent. Compare peak and total on your next workout."),
  ladder: program("Ascending ladders", ALL, 6, TWO, "Build from singles to increasingly long sets.",
    "Start each ladder at one rep and add one per rung. Rest 5 seconds between rungs and 30 seconds between ladders. Restart at one when the next clean rung is doubtful. Complete three ladders and record each ladder separately."),
  distributed: program("Greasing the groove", ALL, 4, [0, 1, 2, 3, 4], "Spread easy sets through the day.",
    "Spread easy reps through the day. Add each bout to your daily total."),
  hang: program("Submaximal hangs", ["Supplemental"], 4, TWO, "Use a tested hold time to prescribe repeatable hangs.",
    "Choose one bar or handle and measure your longest clean hang in seconds. Aim for three holds at about 75% of that time. After a few weeks, rest a few days, retest and set up a new block using the new result."),
  mobility: program("Mobility holds", ["Mobility"], 4, THREE, "Timed holds towards the side split, front split and back bridge.",
    `Four weeks of three workouts, one exercise each; the side split alternates the side split hold and the pancake. Start workout gives ${MOBILITY_POSITION} seconds to get into position; then the clock times your hold. Pause when you need a rest, and Resume gives another ${MOBILITY_POSITION} seconds to get back into position before the hold goes on. End workout saves the total time held.`),
  hybrid: program("Barbell & bodyweight cycle", ["Full body"], 6, THREE, "Rotate a squat, press and deadlift with push-ups and pull-ups.",
    "Train three nonconsecutive days. Use separate 10-rep loads for the three lifts. Perform sets of ten at 50% and 75% before the top set at full training load. Build the top set from five to ten over six rounds of each lift. Optional back-off sets use 75%. Follow with bodyweight pushing and pulling. Test those on the first day of a cycle, then use 90%, 70% or 80% of the cycle max according to the lift day. The next cycle adds 5 lb to the press and 10 lb to the lower-body lifts."),
};
/** Per-set additions to (tested reps minus three), from the fixed-load table. */
const OFFSETS = ["00000", "10000", "11000", "11100", "11110", "21110", "22110", "11111", "21111", "22111", "22211", "22221", "32221", "33221"];
/** How far a block may run while parts remain: open-ended, but clear of the last date, 9999-12-31. */
export const OPEN_END = "9999-12-17";

const weekdayOf = (day: string) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
export type Setup = Record<string, any>;

/** A block (physical_plans row). Every block progresses by workouts done, not by calendar week: a week is as many
 *  parts as its sessions a week, and a missed part carries over. */
export class Plan {
  done = 0;
  finished: string | null = null;
  constructor(public id: number, public method: string, public group: string, public exercise: string, public start: string,
              public weeks: number, public days: number[], public setup: Setup, public enabled: boolean) {}

  /** Workouts per week of the block. */
  get parts(): number {
    if (this.setup.dates) return Math.max(1, Math.ceil(this.setup.dates.length / this.weeks)); // a planned calendar's average week
    if ("per_week" in this.setup) return Math.max(1, Math.floor(this.setup.per_week / (this.setup.rotation_length ?? 1)));
    if ("rotation" in this.setup) return Math.max(1, Math.floor(this.days.length / (this.setup.rotation_length ?? 3)));
    return this.method in LIBRARY ? LIBRARY[this.method].weekdays.length : 3;
  }
  sessionWeek(done: number): number { return Math.floor(done / this.parts); }
  /** An Open week plan (setup.open) never runs out of parts: it is an exercise and mode trained on the days chosen. */
  get totalParts(): number { return this.setup.open ? Infinity : this.setup.total ?? this.parts * this.weeks; }
  scheduleVersions(): [string, number[], boolean][] { return this.setup.schedule ?? [[this.start, this.days, this.enabled]]; }

  /** Scheduled dates in [start, stop), rotating splits included. */
  occurrences(start: string, stop: string): number {
    if (this.setup.dates) { // a planned calendar: its own dates
      const end = addDays(this.end, 1);
      return this.enabled ? (this.setup.dates as string[]).filter((d) => d >= start && d >= this.start && d < stop && d < end).length : 0;
    }
    const left = ordinal(start > this.start ? start : this.start);
    const right = Math.min(ordinal(stop), ordinal(this.end) + 1);
    const versions = this.scheduleVersions();
    let count = 0;
    versions.forEach(([stamp, days, enabled], i) => {
      const origin = ordinal(stamp);
      const a = Math.max(left, origin);
      const b = i + 1 < versions.length ? Math.min(right, ordinal(versions[i + 1][0])) : right;
      if (!enabled || b <= a) return;
      count += this.slots(stamp, days, b) - this.slots(stamp, days, a);
    });
    return count;
  }

  private slots(origin: string, days: number[], end: number): number {
    const span = end - ordinal(origin);
    const weeks = Math.floor(span / 7), extra = span - 7 * weeks;
    let sessions = weeks * days.length;
    for (let d = 0; d < extra; d++) if (days.includes((weekdayOf(origin) + d) % 7)) sessions++;
    if ("rotation" in this.setup) {
      const cycle = this.setup.rotation_length ?? 3;
      return Math.floor((sessions + cycle - 1 - this.setup.rotation) / cycle);
    }
    return sessions;
  }

  scheduled(day: string): boolean { return day <= this.end && !!this.occurrences(day, addDays(day, 1)); }

  freestyleOn(day: string): boolean {
    if (this.setup.dates) return false;
    if (this.start <= day && day <= this.end) {
      for (const [stamp, days, enabled] of [...this.scheduleVersions()].reverse()) if (stamp <= day) return enabled && !days.length;
    }
    return false;
  }

  /** The block's last day: the day its last part was logged, the day it was ended, or open while parts remain. */
  get end(): string {
    return [this.finished, this.setup.ended ?? null, OPEN_END].filter((d): d is string => !!d).sort()[0];
  }
}

export type Work = { label: string; cue: string; targets: number[]; ladders: boolean; optional: number; load: number | null; method: string; rep_step: number };
export const work = (label: string, cue: string, targets: number[], extra: Partial<Work> = {}): Work =>
  ({ label, cue, targets, ladders: false, optional: 0, load: null, method: "", rep_step: 0, ...extra });

export class WorkoutRecord {
  constructor(public day: string, public work: Work[], public actual: number[][][], public note: string) {}
  sets(group = 0): number[] { return (this.actual[group] ?? []).flat(); }
  /** Every set at target (a set without a result or a target is left out). */
  met(): boolean { return this.actual[0].slice(0, this.work[0].targets.length).every((field, i) => field.reduce((a, b) => a + b, 0) >= this.work[0].targets[i]); }
}

export const rounded = (x: number): number => Math.max(1, Math.floor(x + 0.5));

/** Three complete block weeks in a row without a gain in weekly top-set reps (two comparisons). */
export function stall(plan: Plan, logs: readonly WorkoutRecord[]): boolean {
  const complete = Math.floor(logs.length / plan.parts);
  if (complete < 3) return false;
  const totals = [complete - 3, complete - 2, complete - 1].map((w) =>
    logs.slice(w * plan.parts, (w + 1) * plan.parts).reduce((sum, r) => sum + r.sets()[1], 0));
  return totals[0] >= totals[1] && totals[1] >= totals[2];
}

/** The workout's parts (prescription): the block's own, then any companions (pull blocks saved with push and legs). */
export function prescription(p: Plan, history: readonly WorkoutRecord[], ahead = 0): Work[] {
  let parts = exercisePrescription(p, history, ahead);
  if (p.setup.load && ADDED_LOAD.includes(p.method)) {
    const load = loadText(p.exercise, p.setup.load, p.setup.unit ?? "kg");
    parts = parts.map((w, i) => (i ? w : { ...w, load: p.setup.load, cue: `${load}. ${w.cue}` }));
  }
  if (!parts[0].targets.length) return parts;
  for (const [group, config] of Object.entries((p.setup.companions ?? {}) as Setup)) {
    const moves = config.moves as { name: string; base: number }[];
    const move = moves[(history.length + ahead) % moves.length];
    const past = history.flatMap((r) => r.work.map((w, i) => [w, i] as const).filter(([w, i]) => i && w.label === move.name)
      .map(([w, i]) => new WorkoutRecord(r.day, [w], [r.actual[i]], r.note)));
    const companion = Object.assign(Object.create(Plan.prototype), p, { group, method: config.method, exercise: move.name,
                                                                     setup: { base: move.base, sets: config.sets } }) as Plan;
    const item = exercisePrescription(companion, past, 0)[0];
    item.method = config.method;
    parts.push(item);
  }
  return parts;
}

/** Exercises trained one side at a time: in straight sets, the left and right sets are logged apart. */
/** The exercises done with equipment, and a realistic first load for each in kg (the user, 2 December 2026); every
 *  other exercise is bodyweight, with a load added on top. */
export const LOADED: Record<string, number> = {
  "Overhead press": 30, "Bench press": 50, "Kettlebell press": 12, "Kettlebell floor press": 16, "Kettlebell row": 16, "Kettlebell high pull": 16,
  "Deadlift": 60, "Shoulder external rotation": 2, "Goblet squat": 16, "Kettlebell swing": 16, "Kettlebell deadlift": 24, "Kettlebell front squat": 16, "Turkish get-up": 12, "Farmer carry": 24,
  "Jefferson curl": 10, "Trap 3 raise": 2, "Weighted butterfly": 5,
};
/** A load as the workout names it: an implement's load, or what is added to the body ("+10 kg"). */
export const loadText = (exercise: string, load: number, unit: string) => `${exercise in LOADED ? "" : "+"}${shortText(load)} ${unit}`;
/** The daily modes whose own prescription carries no load: a chosen load is added to their description. */
const ADDED_LOAD = ["emom", "pyramid", "ladder", "distributed", "max20", "redistribute", "hang"];

/** Seconds of rest after each rung of a ladder or set of a pyramid, before the next starts (the user, 8 December 2026). */
export const RUNG_REST = 5;
/** A rest in words: "30 seconds", "1 minute", "2 minutes 30 seconds". */
const restWords = (seconds: number) => [[Math.floor(seconds / 60), "minute"], [seconds % 60, "second"]]
  .filter(([n]) => n).map(([n, unit]) => `${n} ${unit}${n === 1 ? "" : "s"}`).join(" ");
const rungWords = (seconds: number, what: string) => seconds ? `Rest ${restWords(seconds)} between ${what}.` : `No rest between ${what}.`;

export const SIDED = new Set(["Shoulder external rotation", "Kettlebell press", "Kettlebell row", "Turkish get-up", "Trap 3 raise", "Hip abduction"]);

function exercisePrescription(p: Plan, history: readonly WorkoutRecord[], ahead: number): Work[] {
  const s = p.setup, m = p.method;
  const n = history.length + ahead;
  const base = s.base, week = p.sessionWeek(n);
  const phase = n % 3;
  const label = p.exercise;
  const kg = s.unit === "kg" ? LB_PER_KG : 1;
  if (m === "mobility") {
    // One exercise a workout: a goal with two (side split, then pancake) alternates them from one of its workouts to
    // the next (the user, 3 December 2026).
    const goal = s.focus === "rotation" ? Object.keys(MOBILITY)[n % 3] : s.focus;
    const turn = s.focus === "rotation" ? Math.floor(n / 3) : n;
    // An Open week plan is the one exercise chosen for the day.
    const name = s.open ? label : MOBILITY[goal][turn % MOBILITY[goal].length];
    return [work(name, `${goal} · timed holds.`, [], { method: "mobility" })];
  }
  if (m === "hybrid") {
    const cycle = Math.floor(n / 18), position = n % 18;
    const lift = ["Squat", "Press", "Deadlift"][phase];
    const load = s[lift] + cycle * (phase === 1 ? 5 : 10) / kg;
    const reps = 5 + Math.floor(position / 3);
    const result = [work(lift, `${shortText(load * 0.5)} / ${shortText(load * 0.75)} / ${shortText(load)} ${s.unit}. Optional back-off sets of ten at ${shortText(load * 0.75)} ${s.unit}.`,
                         [10, 10, reps, 10, 10, 10], { optional: 3, load })];
    ["Push-up", "Pull-up"].forEach((name, j) => {
      let max = s[name];
      if (18 * cycle < history.length) max = Math.max(...history[18 * cycle].sets(j + 1));
      const target = rounded(max * [0.9, 0.7, 0.8][phase]);
      result.push(work(exerciseName(name), position === 0 ? "Test one clean max." : "Rest for clean reps.",
                       position === 0 ? [0] : Array([3, 5, 4][phase]).fill(target)));
    });
    return result;
  }
  if (m === "wtb") {
    const top = history.length ? history[history.length - 1].sets()[1] : base;
    return [work(label, "Warm-up / technical top set / back-off at 70% of today's top set. Rest 3–5 minutes.", [rounded(top * 0.5), 0, 0])];
  }
  if (m === "weighted") {
    let step = 0, baseline = base;
    for (const r of history) {
      if (step === OFFSETS.length) { baseline = r.sets()[0]; step = 0; } else if (r.met()) step++;
    }
    const load = `${shortText(s.load)} ${s.unit} added.`;
    if (!(8 <= baseline && baseline <= 12)) return [work(label, "Retest outside the 8–12 range. Start a new block with a newly tested load.", [])];
    if (step === OFFSETS.length) return [work(label, `${load} Retest after 48–72 hours of rest.`, [0], { load: s.load })];
    return [work(label, `${load} Workout ${step + 1} of 14 · rest 3–5 minutes.`, [...OFFSETS[step]].map((x) => baseline - 3 + Number(x)), { load: s.load })];
  }
  if (m === "rows" || m === "pull") {
    if (phase === 0) return [work(label, "Three technical-max sets · rest at least 5 minutes.", [0, 0, 0])];
    if (phase === 2) return [work(label, "Start each ladder at one. Rest 30 seconds between rungs and ladders.", Array(m === "rows" ? 3 : 5).fill(0), { ladders: true })];
    const maxima = history.filter((_, i) => i % 3 === 0);
    if (m === "rows") {
      const baseline = maxima.length ? Math.max(...maxima[maxima.length - 1].sets()) : base;
      return [work(label, "Volume day · rest 3 minutes.", Array(5).fill(Math.max(1, Math.ceil(0.7 * baseline))))];
    }
    const baseline = maxima.length ? Math.max(...maxima[0].sets()) : base;
    const target = Math.max(1, Math.ceil(baseline / 2)) + history.filter((_, i) => i % 3 === 1 && history[i].met()).length;
    return [work(label, "Volume day · rest exactly 60 seconds after each set.", Array(10).fill(target))];
  }
  if (m === "wave") {
    let level = 0, previous: boolean | null = null;
    const successes = new Map<number, boolean>();
    history.forEach((r, i) => { const w = p.sessionWeek(i); successes.set(w, (successes.get(w) ?? false) || r.met()); });
    for (const met of successes.values()) { if (previous) level++; previous = met; }
    if (history.length && p.sessionWeek(history.length - 1) < week && previous) level++;
    const load = s.load + Math.floor(level / 5) * 5 / kg;
    return [work(label, `${shortText(load)} ${s.unit} added · three work sets.`, Array(3).fill(6 + level % 5), { load })];
  }
  if (m === "redistribute") {
    const total = 2 * base, count = Math.min(total, 5);
    const targets = Array.from({ length: count }, (_, i) => Math.floor(total / count) + (i < total % count ? 1 : 0));
    for (const r of history) {
      if (r.met() && targets.length > 1) {
        const i = targets.indexOf(Math.min(...targets.slice(0, -1)));
        targets[i]++;
        targets[targets.length - 1]--;
        if (!targets[targets.length - 1]) targets.pop();
      }
    }
    return [work(label, `Keep the total at ${total} reps.`, targets)];
  }
  if (m === "emom") {
    const added = history.filter((r) => r.met()).length;
    return [work(label, "Start a set every minute for ten minutes.",
                 Array.from({ length: 10 }, (_, i) => rounded(0.3 * base) + Math.floor(added / 10) + (i < added % 10 ? 1 : 0)))];
  }
  if (m === "paused") {
    // Week k is p.parts workouts sharing 8 + k sets; the n-th workout is part n % parts of week n // parts.
    const wk = Math.floor(n / p.parts), part = n % p.parts;
    const count = Math.floor((8 + wk) / p.parts), extra = (8 + wk) % p.parts;
    return [work(label, "Pause at the top of each clean rep.", Array(count + (part < extra ? 1 : 0)).fill(Math.max(1, base - 3)))];
  }
  if (m === "speed") return [work(label, `${shortText(s.load)} ${s.unit} added · rest 20–40 seconds or until speed returns.`, Array(s.sets).fill(3))];
  // How many pyramids or ladders, and the rest between them, chosen in the custom builder (the user, 7 December 2026);
  // a block without them keeps one pyramid and three ladders with 30 seconds' rest.
  if (m === "pyramid") {
    const count = s.sets ?? 1;
    let cue = `${LIBRARY[m].instructions} ${rungWords(s.rung ?? RUNG_REST, "sets")}`;
    if (count > 1) cue += ` Do ${count} pyramids.`;
    if (count > 1 && s.rest !== undefined) cue += s.rest ? ` Rest ${restWords(s.rest)} between pyramids.` : " Go straight on from one pyramid to the next.";
    if (history.length) {
      const last = history[history.length - 1].sets();
      cue += ` Last ${count > 1 ? "workout" : "pyramid"}: peak ${Math.max(...last)}, ${last.reduce((a, b) => a + b, 0)} total reps.`;
    }
    return [work(label, cue, Array(count).fill(0), { ladders: true })];
  }
  if (m === "ladder") { // the rest chosen in the builder comes between ladders (the user, 7 December 2026)
    const rest = s.rest === undefined ? "Rest 30 seconds between ladders." : s.rest ? `Rest ${restWords(s.rest)} between ladders.` : "No rest between ladders.";
    return [work(label, `${rungWords(s.rung ?? RUNG_REST, "rungs")} ${rest} Log each rung, restarting at one for the next ladder.`,
                 Array(s.sets ?? 3).fill(0), { ladders: true })];
  }
  if (m === "distributed") return [work(label, "Add your reps throughout the day.", [0], { rep_step: ({ Push: 2, Pull: 1, Legs: 10 } as Record<string, number>)[p.group] ?? 1 })];
  if (m === "max20") return [work(label, "Three clean maximum-effort sets with 20 seconds of rest between sets.", [0, 0, 0])];
  if (m === "hang") return [work(label, "Three holds on the same grip, each at 75% of your tested time.", Array(3).fill(rounded(base * 0.75)))];
  const units = m === "timed" ? "seconds" : "reps";
  const load = s.load || null;
  const cue = `${s.sets} sets · ${base} ${units} per set` + (load ? ` · ${loadText(p.exercise, load, s.unit)}` : "") + ".";
  if (m === "sets" && SIDED.has(label)) return ["left", "right"].map((side) => work(`${label} · ${side}`, cue, Array(s.sets).fill(base), { load }));
  return [work(label, cue, Array(s.sets).fill(base), { load })];
}

/** Notes on each exercise's setup, kept comparable across sessions. */
export const EXERCISE_NOTES: Record<string, string> = {
  "Feet-elevated push-up": "Rest your feet on a stable raised surface and keep your trunk straight. Use the same elevation across sets.",
  "Diamond push-up": "Place your hands close beneath your chest, with thumbs and index fingers forming a diamond. Keep the movement controlled.",
  "Parallette push-up": "Grip the parallel handles and keep your trunk steady. Use the same handle spacing and depth across sets.",
  "Ring push-up": "Set the rings low and keep them close to your sides. Keep the trunk straight and the rings steady, pressing to straight arms.",
  "Straight bar dip": "Start in support above a single bar. Lean slightly forward as you lower under control, then press back to support.",
  "Push-up": "Keep the trunk and legs moving together. Use a consistent hand position and depth.",
  "Dip": "Choose stable supports and a repeatable comfortable depth. Record any added load.",
  "Deficit push-up": "Raise the hands on stable supports for more clearance. Keep foot height consistent between tests.",
  "Pike push-up": "Set the hips high and use the same hand and foot positions each time.",
  "Overhead press": "Record the implement, load and stance. Use a consistent start and overhead finish.",
  "Bench press": "Record the bar or dumbbells, the load and the grip width. Lower to the chest under control and press to straight arms.",
  "Kettlebell press": "Clean the bell to the rack position and press it overhead with one arm until the elbow is straight. Record the bell's weight and log each side's sets.",
  "Kettlebell floor press": "Lie on the floor with the bell in one or both hands, upper arms resting on the floor, and press to straight arms. Record the bell's weight.",
  "Kettlebell row": "Brace one hand on a bench or your thigh and row the bell to your hip, then lower it under control. Record the bell's weight and log each side's sets.",
  "Kettlebell high pull": "Hinge, then drive the hips and pull the bell to chest height with the elbows high. Keep the same bell and stance across sets.",
  "Pull-up": "Start from a controlled hang. Use the same grip and finish each clean rep with the chin over the bar.",
  "Close-grip pull-up": "Use an overhand grip narrower than shoulder width. Keep the same spacing for each set.",
  "Shoulder-width pull-up": "Place your hands about shoulder width apart with palms facing away. Start each rep from a controlled hang.",
  "Wide-grip pull-up": "Use a comfortable overhand grip wider than shoulder width. Keep the spacing and range consistent across sets.",
  "Ring pull-up": "Hang the rings high enough to hang with straight arms and feet clear. Pull until the rings reach the chest, letting the hands turn as needed, and lower under control.",
  "Chin-up": "Use a comfortable underhand grip and minimize leg swing. Keep the bottom position consistent.",
  "Close-grip chin-up": "Place your hands narrower than shoulder width with palms facing you. Keep the spacing consistent across sets.",
  "Shoulder-width chin-up": "Use an underhand grip about shoulder width apart. Start each rep from a controlled hang.",
  "Wide-grip chin-up": "Use a comfortable underhand grip wider than shoulder width. Keep your grip and range consistent across sets.",
  "Ring row": "Adjust ring height and foot position to set difficulty. Keep the trunk steady and control the return.",
  "Weighted pull-up": "Record the added load and grip. Keep the hang and top position consistent as load rises.",
  "Squat": "Choose a repeatable depth. For conditioning, distinguish continuous reps from reps with a pause at the top.",
  "Split squat": "Set the stance and any foot elevation before starting. For unilateral exercises record total reps across both sides consistently.",
  "Hindu squat": "Let your heels rise as you descend and return them to the floor as you stand. Keep a controlled rhythm.",
  "Horse stance squat": "Take a wide stance and bend and straighten your knees through a repeatable range. Count each rise as one rep.",
  "Constant-tension squat": "Reverse direction just before fully straightening your knees. Keep the reps continuous and use the same depth throughout the set.",
  "Reverse lunge": "Step back, lower under control and return to standing. Count one rep each time you return to the start.",
  "Front-foot-elevated lunge": "Keep your front foot on a stable raised surface and step back with the other foot. Use the same elevation across sets.",
  "Walking lunge": "Use controlled steps and a repeatable stride. Count each completed step as one repetition.",
  "Step-up": "Control the lowering phase and avoid pushing off with the trailing foot. Record box height.",
  "Deadlift": "Use the same implement, starting height and stance when comparing loads.",
  "Goblet squat": "Hold the bell by its horns against your chest and squat to a repeatable depth. Record the bell's weight.",
  "Kettlebell swing": "Hinge and snap the hips to float the bell to chest height, arms straight. Count each swing; keep the same bell across sets.",
  "Kettlebell deadlift": "Stand over the bell, hinge with a flat back and stand up tall. Record the bell's weight and stance.",
  "Kettlebell front squat": "Hold one or two bells in the rack position and squat to a repeatable depth. Record the bells' weight.",
  "Horse stance": "Choose a repeatable stance width and depth. Time the hold while you can maintain that position.",
  "Shoulder external rotation": "Keep the elbow position, resistance and range consistent. Log each side's sets.",
  "Bear crawl": "Move on hands and feet with controlled steps. Timed bouts work well when floor space varies.",
  "Dead hang": "Use the same grip and support when comparing hold times. Record changes in handle thickness or assistance.",
  "Calf raise": "Use the same support, range and pause. Record whether each set was bilateral or single-sided.",
  "Turkish get-up": "Press the bell to a straight arm on the floor and stand up under it, eyes on the bell, then reverse to the floor. One rep each way; log each side's sets.",
  "Farmer carry": "Carry one bell in each hand at your sides, shoulders level, and walk with controlled steps. Time the bouts or record the distance.",
  "Jefferson curl": "Stand on a box holding a light load, tuck the chin and roll down one vertebra at a time, then roll back up slowly. Keep the load and box height the same.",
  "Trap 3 raise": "Lean forward with the chest supported, thumb up, and raise a light weight diagonally overhead, shoulder blade down and back. Log each side's sets.",
  "Weighted butterfly": "Sit with the soles together and a light load on each knee; let the knees sink, press them up a little and relax again. Keep the load and time the same.",
  "Hip abduction": "Lie on your side with the legs straight and lift the top leg up and slightly back without rolling the hips. Add an ankle weight to progress. Log each side's sets.",
  "Side split hold": "Stand with the legs wide, toes forward or up, and slide the feet apart until you feel a strong stretch; support yourself on hands or blocks and keep the hips in line with the feet.",
  "Pancake": "Sit with the legs wide and straight, knees and toes up; tilt the pelvis forward and fold the chest towards the floor with a long back.",
  "Front split hold": "From a lunge, slide the front heel forward and the back knee back, hips square and supported on hands or blocks. Hold each side; time the side you are working.",
  "Back bridge hold": "Lie on your back, hands by the ears and feet flat; press up into an arch with straight arms, pushing the chest towards the hands.",
  "Seated pike lift": "Sit tall with the legs straight together and the hands on the floor beside the knees; lift both heels without leaning back. Count reps or time the hold.",
};
