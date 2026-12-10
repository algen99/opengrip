// Premade workouts (the user, 8 December 2026): standard workouts under the Launcher, started as they are. Each is a
// superset: one exercise per slot, chosen when it starts, done one after the other at every step, then a fixed rest.
// A step k asks k times each slot's reps (a pull +1, a push +2 and a legs exercise +5 per step in the bodyweight ones).
// Nothing is adjustable: the steps and rests are the workout. A saved one is a workout of the day in each slot's
// category, so it counts toward the week's targets.
import { GROUPS, LOADED } from "./programs";

export type Slot = { group: string; step: number; seconds: number; choices: string[] };
/** `blocks`: each ladder, pyramid or run of rounds as its steps; `emom`: each step starts on the minute.
 *  `volume` and `intensity` from 1 to 3, as shown. */
export type Premade = { name: string; about: string; noun: string; slots: Slot[]; blocks: number[][]; emom: boolean; volume: number; intensity: number };

/** Seconds of rest after a step, and between two ladders or pyramids. */
export const STEP_REST = 30, BLOCK_REST = 120;

const bodyweight = (group: string) => GROUPS[group].filter((name) => !(name in LOADED));
const bell = (group: string) => GROUPS[group].filter((name) => name.startsWith("Kettlebell") || name === "Goblet squat");
// Rough seconds per rep, for the time shown: a pull-up 3, a push-up or squat 2; a one-arm bell exercise 4 (both sides).
const pull = (step: number): Slot => ({ group: "Pull", step, seconds: 3, choices: bodyweight("Pull") });
const push = (step: number): Slot => ({ group: "Push", step, seconds: 2, choices: bodyweight("Push") });
const legs = (step: number): Slot => ({ group: "Legs", step, seconds: 2, choices: bodyweight("Legs") });
const up = (peak: number) => Array.from({ length: peak }, (_, i) => i + 1);
const pyramid = (peak: number) => [...up(peak), ...up(peak - 1).reverse()];

export const PREMADE: Record<string, Premade> = {
  ppl_pyramid: { name: "PPL pyramid", noun: "Pyramid", slots: [pull(1), push(2), legs(5)], blocks: [pyramid(5)], emom: false, volume: 2, intensity: 2,
    about: "The balanced one. Steps 1 to 5 and back down: 1 pull, 2 push and 5 legs reps at step 1, twice as many at step 2, and so on." },
  ppl_ladders: { name: "PPL ladders", noun: "Ladder", slots: [pull(1), push(2), legs(5)], blocks: [up(4), up(4), up(4)], emom: false, volume: 3, intensity: 1,
    about: "Lots of easy reps. Three ladders, steps 1 to 4: 1 pull, 2 push and 5 legs reps at step 1, twice as many at step 2, and so on." },
  ppl_countdown: { name: "PPL countdown", noun: "Countdown", slots: [pull(1), push(2), legs(5)], blocks: [[5, 4, 3, 2, 1]], emom: false, volume: 1, intensity: 3,
    about: "Short and hard: the biggest step first, while you are fresh. Steps 5 down to 1: 5 pull, 10 push and 25 legs reps, then 4, 8 and 20, and so on." },
  ppl_emom: { name: "PPL EMOM", noun: "Round", slots: [pull(1), push(2), legs(5)], blocks: [Array(10).fill(2)], emom: true, volume: 2, intensity: 3,
    about: "Ten rounds, one starting every minute: 2 pull, 4 push and 10 legs reps, then rest for what is left of the minute." },
  upper_pyramid: { name: "Push & pull pyramid", noun: "Pyramid", slots: [pull(1), push(2)], blocks: [pyramid(6)], emom: false, volume: 3, intensity: 3,
    about: "Upper body only, and the hardest. Steps 1 to 6 and back down: 1 pull and 2 push reps at step 1, twice as many at step 2, and so on." },
  bell_ladders: { name: "Kettlebell ladders", noun: "Ladder", emom: false, volume: 3, intensity: 2, blocks: [up(5), up(5), up(5)],
    slots: [{ group: "Pull", step: 1, seconds: 4, choices: bell("Pull") }, { group: "Push", step: 1, seconds: 4, choices: bell("Push") },
            { group: "Legs", step: 3, seconds: 2, choices: bell("Legs") }],
    about: "One bell, three ladders, steps 1 to 5: 1 pull, 1 press and 3 legs reps at step 1, twice as many at step 2, and so on. One-arm exercises: the reps on each side. Use a bell you can press about 8 times." },
};

/** A slot's reps at each step, all blocks in a row. */
export const slotTargets = (w: Premade, i: number) => w.blocks.flat().map((k) => k * w.slots[i].step);

/** About how long the workout takes, in whole minutes: the reps at each slot's pace and the fixed rests; an EMOM is a
 *  minute a round. */
export function premadeMinutes(w: Premade): number {
  const steps = w.blocks.flat();
  if (w.emom) return steps.length;
  const perStep = w.slots.reduce((s, slot) => s + slot.step * slot.seconds, 0);
  const work = steps.reduce((s, k) => s + k * perStep, 0);
  return Math.round((work + (steps.length - w.blocks.length) * STEP_REST + (w.blocks.length - 1) * BLOCK_REST) / 60);
}
