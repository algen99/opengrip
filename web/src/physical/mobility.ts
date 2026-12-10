// Mobility (the user, 3 December 2026): the programming form, the workout with its hold timer (physical/behaviour.ts
// runs it). A workout's record keeps the time held in whole seconds, one total per exercise
// (actual[i] = [[s]]).
import { escapeHtml as escape } from "../ui/html";
import { EXERCISE_NOTES, LIBRARY, MOBILITY, MOBILITY_POSITION, MOBILITY_ROTATION, Plan, WorkoutRecord, type Work } from "./programs";

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

/** Seconds as 0:45, 12:05 or 1 h 05 min. */
export function duration(seconds: number): string {
  const s = Math.round(seconds), m = Math.floor(s / 60);
  if (s < 3600) return `${m}:${String(s % 60).padStart(2, "0")}`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
}

/** The focuses a block can take: the three goals in turn, or one goal every workout. */
export const FOCUSES: [string, string, string][] = [
  ["rotation", MOBILITY_ROTATION, "Daily undulating: side split, front split and back bridge in turn, one a workout (the side split alternates the side split hold and the pancake)."],
  ...Object.entries(MOBILITY).map(([goal, names]): [string, string, string] => [goal, goal, names.length > 1 ? `${names.join(" and ")} in turn, one a workout.` : `Every workout: ${names[0].toLowerCase()}.`]),
];

/** Programming → Mobility: the focus and the three training days. */
export function mobilityProgramming(weekdays: string): string {
  const choices = FOCUSES.map(([key, name, note], i) => `<li><label class="pt-exercise-choice"><input type="radio" name="focus" value="${key}" required${i ? "" : " checked"}>`
    + `<span><strong>${escape(name)}</strong><small>${escape(note)}</small></span></label></li>`).join("");
  return `<article class="panel settings section pt-panel"><h2>Mobility</h2><p>${escape(LIBRARY.mobility.instructions)}</p>`
    + '<form class="pt-form" method="post" action="/physical"><input type="hidden" name="action" value="add_mobility">'
    + `<fieldset class="pt-slot"><legend>Focus</legend><ul class="pt-exercise-list pt-program-list">${choices}</ul></fieldset>`
    + `${weekdays}<button class="rect">Schedule mobility block</button></form></article>`;
}

/** Seconds held in an exercise of a workout. */
const heldIn = (record: WorkoutRecord, i: number) => sum(record.sets(i));

/** One mobility workout: each exercise with its time held and best so far, and the timer while it is today's. */
export function mobilityWork(p: Plan, day: string, work: Work[], record: WorkoutRecord | null, before: WorkoutRecord[], live: boolean, cues: string): string {
  const best = (label: string) => Math.max(0, ...before.flatMap((r) => r.work.flatMap((w, i) => (w.label === label ? [heldIn(r, i)] : []))));
  const parts = work.map((w, i) => {
    const previous = best(w.label);
    return `<section class="pt-part" id="part${i}"><p class="pt-part-kind"><span class="pt-dot mobility"></span>Mobility · ${escape(LIBRARY.mobility.name)}</p>`
      + `<h3>${escape(w.label)}</h3><p>${escape(EXERCISE_NOTES[w.label] ?? "")}</p>${previous ? `<p>Best so far: ${duration(previous)}</p>` : ""}</section>`;
  }).join("");
  if (!live) return parts + (record ? heldLine(record) : "<p>Mobility holds are timed on the day.</p>");
  return parts + mobilityRun(p, work, record, cues, day);
}

/** The time held today, once saved. */
const heldLine = (record: WorkoutRecord) => record.work.map((_, i) => `<p class="pt-recap-line">Held ${duration(heldIn(record, i))}</p>`).join("");

/** The hold timer (physical/behaviour.ts), on the Launcher and on the workout's page (the user, 8 December 2026):
 *  Start workout gives MOBILITY_POSITION seconds to get into position, then times the hold; Pause times a rest, Resume
 *  gives the seconds to get back into position and the hold goes on; End workout saves the total held, added to
 *  today's if the workout was already saved. */
export function mobilityRun(p: Plan, work: Work[], record: WorkoutRecord | null, cues: string, day: string): string {
  const labels = work.map((w) => escape(w.label)).join("|");
  return (record ? heldLine(record) : "")
    + `<div class="pt-mobility" data-exercises="${labels}" data-position="${MOBILITY_POSITION}" data-cues="${escape(cues)}" data-plan="${p.id}" data-day="${day}">`
    + '<div class="pt-run-live" data-mob-live hidden><p class="run-phase" data-mob-phase></p><p class="timer-clock"><span data-mob-clock></span></p><p class="run-detail" data-mob-detail></p></div>'
    + `<div class="run-buttons" data-mob-stage="idle"><button type="button" class="start" data-mob="start">${record ? "Continue workout" : "Start workout"}</button></div>`
    + '<div class="run-buttons" data-mob-stage="hold" hidden><button type="button" class="start" data-mob="pause">Pause</button></div>'
    + '<div class="run-buttons" data-mob-stage="pause" hidden><button type="button" class="start" data-mob="resume">Resume</button></div>'
    + '<div class="run-buttons" data-mob-end hidden><button type="button" class="end" data-mob="end">End workout</button></div></div>';
}
