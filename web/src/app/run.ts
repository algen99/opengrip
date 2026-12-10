// The running session's screen at a moment: computed from the session and the time alone, so the clock is redrawn as
// often as wanted and always shows the exact second.
import { ZONES, zoneIndex, zoneOf } from "../training/zones";
import { repChart } from "../ui/charts";
import { fmtLoad, goalPoints, repGrid, type RepCell, type Workout } from "./app";

export type RunState = {
  zone: string; zoneTitle: string;
  caption: string; // "Get ready", "Rest", "Rep 2 of 5", with " · Paused"
  holding: boolean;
  phase: "hold" | "ready";
  big: string; // the big clock's number, with "+" past the target
  countdown: boolean; // the big clock counts down (cues are given then)
  held: number | null; // seconds held, during a hold
  chase: { css: string; text: string } | null; // the next first-hold goal still ahead, or the last one reached
  refresh: number; // seconds until the screen changes phase (0: none)
  load: string;
  detail: string;
  probe: boolean; // "Save as damage probe" is offered
  kept: string; end: "finish" | "cancel";
  warning: { first: number; growth: number } | null;
};

const GOAL_CHASE = [["growth", "Capacity growth", "goal-growth"], ["new_max", "New max force", "goal-max"]] as const;

export function runState(w: Workout, now: number): RunState {
  const count = w.holds.length;
  const clock = (w.paused ?? now) - w.ready;
  const target = w.targets[count];
  let start: number, refresh: number, caption: string;
  if (clock < 0) {
    start = Math.ceil(-clock);
    refresh = start;
    caption = count ? "Rest" : "Get ready";
  } else {
    const seconds = Math.trunc(clock);
    start = Math.abs(target - seconds);
    refresh = seconds < target ? start : 0;
    caption = `Rep ${count + 1} of ${w.reps}`;
  }
  const sign = clock >= target ? "+" : "";
  const holding = clock >= 0;
  const paused = w.paused !== null;
  if (paused) {
    caption += " · Paused";
    refresh = 0;
  }
  const i = count ? zoneIndex(w.holds[0]) : zoneOf(w.zone);
  const held = holding ? Math.max(0, Math.trunc(now - w.ready)) : null;
  let chase: RunState["chase"] = null;
  if (holding && count === 0 && w.goals) {
    const ahead = GOAL_CHASE.filter(([key]) => w.goals![key]).map(([key, label, css]) => ({ seconds: w.goals![key]!, label, css }));
    const coming = ahead.find((g) => g.seconds > held!);
    if (coming) {
      const left = Math.trunc(coming.seconds) - held!;
      chase = { css: coming.css, text: `${coming.label} ${left} s` };
      refresh = refresh ? Math.min(refresh, left) : left;
    } else if (ahead.length) {
      chase = { css: ahead[ahead.length - 1].css, text: `${ahead[ahead.length - 1].label} reached` };
    }
  }
  return {
    zone: ZONES[i].slug, zoneTitle: ZONES[i].title, caption, holding, phase: holding ? "hold" : "ready",
    big: `${sign}${start}`, countdown: !paused && !(holding && clock >= target), held, chase, refresh,
    load: fmtLoad(w.load, w.unit), detail: `${w.rest} s rest`,
    probe: count === 1 && !w.extra && w.probe_open,
    kept: count ? `The ${count} hold${count === 1 ? "" : "s"} done so far ${count === 1 ? "is" : "are"} kept; ` +
                  `the recap lets you discard ${count === 1 ? "it" : "them"}.` : "No hold yet: nothing is saved.",
    end: count ? "finish" : "cancel",
    warning: w.probe_warning ? { first: w.holds[0], growth: w.goals!.growth } : null,
  };
}

/** The chart and rep grid of a running session: they change only when a hold ends. */
export function runFigures(w: Workout): { chart: string; grid: RepCell[] } {
  const count = w.holds.length;
  const i = count ? zoneIndex(w.holds[0]) : zoneOf(w.zone);
  return {
    chart: repChart(w.reps, w.targets, w.holds, "Repetition times", { zone: i + 1, legend: !!count,
                    goals: count ? [] : goalPoints(w.goals), fromFirst: true, phone: true }),
    grid: repGrid(w.reps, w.targets, w.holds, count),
  };
}
