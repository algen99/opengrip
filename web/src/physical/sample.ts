// Sample Physical training for the "ref" preview only (the user, 8 December 2026): about ten months of push, pull,
// legs and mobility workouts ending yesterday, so the Recap's graphs can be seen filled. The same every time (a seeded
// generator); never part of the Production build (App.svelte imports it for the ref preview only).
import { addDays, trainingDayAt } from "../data/days";
import type { PhysicalData } from "./data";
import { MOBILITY, work } from "./programs";

/** mulberry32 (public domain, T. Ettinger): a small seeded generator. */
function generator(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Adds the sample workouts as Open week plans (each exercise and mode its own plan, none chosen for today). */
export function addSampleTraining(data: PhysicalData, today = trainingDayAt(Date.now())): number {
  const next = generator(20261208);
  const days = 300, first = addDays(today, -days);
  const open = { open: true, unit: "kg", load: 0 };
  const plan = (method: string, group: string, name: string, setup: object) => data.plan(data.addPlan(method, group, name, first, 1, [], { ...open, ...setup }));
  const push = plan("sets", "Push", "Push-up", { base: 12, sets: 3, rest: 120 });
  const dips = plan("sets", "Push", "Dip", { base: 6, sets: 4, rest: 120 });
  const pull = plan("emom", "Pull", "Shoulder-width pull-up", { base: 10 });
  const rows = plan("sets", "Pull", "Ring row", { base: 10, sets: 3, rest: 90 });
  const legs = plan("sets", "Legs", "Squat", { base: 20, sets: 3, rest: 90 });
  const lunges = plan("sets", "Legs", "Reverse lunge", { base: 12, sets: 3, rest: 90 });
  const holds = Object.values(MOBILITY).flat().map((name) =>
    plan("mobility", "Mobility", name, { focus: Object.keys(MOBILITY).find((goal) => MOBILITY[goal].includes(name)) }));
  let count = 0;
  const sets = (p: ReturnType<typeof plan>, day: string, n: number, reps: number) => {
    const done = Array.from({ length: n }, (_, i) => Math.max(1, Math.round(reps - i * 0.6 * next() + (next() - 0.5) * 2)));
    data.saveRecord(p, day, [work(p.exercise, "", Array(n).fill(reps))], [done.map((r) => [r])], "");
    count++;
  };
  // A week of push, pull, legs and mobility in turn, a day off now and then; everything grows slowly over the months.
  for (let d = 0; d < days; d++) {
    const day = addDays(first, d), grow = d / days;
    if (next() < 0.3) continue;
    const turn = d % 4;
    if (turn === 0) next() < 0.6 ? sets(push, day, 3, Math.round(12 + 10 * grow)) : sets(dips, day, 4, Math.round(6 + 6 * grow));
    else if (turn === 1 && next() < 0.6) {
      const reps = Math.round(3 + 3 * grow);
      const rounds = Array.from({ length: 10 }, () => [Math.max(1, reps - (next() < 0.2 ? 1 : 0))]);
      data.saveRecord(pull, day, [work(pull.exercise, "", Array(10).fill(reps), { method: "emom" })], [rounds], "");
      count++;
    } else if (turn === 1) sets(rows, day, 3, Math.round(10 + 6 * grow));
    else if (turn === 2) next() < 0.6 ? sets(legs, day, 3, Math.round(20 + 15 * grow)) : sets(lunges, day, 3, Math.round(12 + 8 * grow));
    else {
      const k = Math.floor(next() * holds.length), p = holds[k];
      const seconds = Math.round((60 + 30 * k) * (1 + 1.5 * grow) * (0.8 + 0.4 * next()));
      data.saveRecord(p, day, [work(p.exercise, "", [], { method: "mobility" })], [[[seconds]]], "");
      count++;
    }
  }
  return count;
}
