// What a hand's line (one device, one hand) did on recent training days.
import { addDays, trainingDay } from "../data/days";
import { countsForPlan, type Session } from "../data/session";

/** Distinct training days of the line's counted sessions in the six days before today. */
export function previousTrainingDays(line: readonly Session[], today: string): string[] {
  const days = new Set(line.filter(countsForPlan).map((s) => trainingDay(s.date_time)));
  const from = addDays(today, -6);
  return [...days].filter((d) => from <= d && d < today).sort();
}

/** How many sessions one hand did on a training day (a Curve convolution run counts once). */
export const sessionsOnDay = (line: readonly Session[], day: string): number =>
  new Set(line.filter((s) => trainingDay(s.date_time) === day).map((s) => s.run_id || s.date_time)).size;
