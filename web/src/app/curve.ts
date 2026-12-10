// Curve convolution: a run of five holds down the whole curve, one per zone, starting from the chosen
// zone; the first hold is fresh, the later ones tired. Each hold is saved as it is recorded, and the run is kept in the
// database (curve_timer), so it survives closing the app.
import { trainingDay, trainingDayAt, storedAt } from "../data/days";
import type { Fit } from "../data/curve";
import type { Fitter } from "../data/fitter";
import { fixedText, parseNumber, shortText, roundTo } from "../data/format";
import { LB_PER_KG, type Session } from "../data/session";
import type { Store } from "../data/store";
import { BALANCE_MESSAGE, DEVICE_UNLOCKS, deviceUnlockCount, recommendedZone, zoneChoices } from "../training/onboarding";
import { previousTrainingDays } from "../training/lines";
import { localAnchors, plannedLoad, repFractions, zoneAnchors } from "../training/targets";
import { expectedHold, FORM_WEIGHT, recentForm } from "../training/expectations";
import { handLabel, SLUGS, title, WINDOWS, ZONES } from "../training/zones";
import { forceHandsChart, handObservations, repChart } from "../ui/charts";
import { forceTrace } from "./recap";

export type Run = { run_id: string; gripper: string; side: string; unit: string; rest: number; opener: number; loads: number[];
                    warm_loads: (number | null)[]; position: number; ready_at: number; // position −2, −1: the warm-up holds
                    zones?: number[]; bases?: number[]; targets?: number[] }; // the plan (runs saved before it have none)

/** Later holds aim this much above their prediction: a little push (the user, 1 December 2026). */
export const PUSH = 1.05;
/** A later hold predicted shorter than this is left out of the run. */
export const SHORTEST = 10;

export type PlanHold = { zone: number; load: number; loadLb: number; base: number; target: number };
export type Plan = { holds: PlanHold[]; dropped: number[]; growth: number };

/** The run's plan: the opener at its zone's planned load, aiming at the hold the curve expects today (with the recent
 *  form); then each other zone's planned load, heavy to light, aiming at the curve's hold at that load times the
 *  follow-up fraction of its place in the run (the regular sessions' fatigue model, learned from this hand), pushed
 *  by PUSH. A later hold predicted under SHORTEST seconds is left out. `growth`: the opener's progress target, the hold
 *  that grows the curve (the regular session's Capacity growth). */
export function curvePlan(fitter: Fitter, line: readonly Session[], opener: number, unit: string): Plan | null {
  const fit = fitter.fit(line);
  if (!fit) return null;
  const scale = unit === "kg" ? LB_PER_KG : 1;
  const anchors = localAnchors(line, SLUGS[opener - 1], zoneAnchors(SLUGS[opener - 1]));
  const form = FORM_WEIGHT * recentForm(fitter, line);
  const build = (zones: number[]): PlanHold[] => {
    const fractions = repFractions(anchors, zones.length);
    return zones.map((zone, i) => {
      const load = plannedLoad(fit, zone - 1, unit) ?? 0;
      const loadLb = load * scale;
      if (i === 0) {
        const expected = expectedHold(fit, loadLb, form);
        return { zone, load, loadLb, base: expected, target: expected };
      }
      const base = (fit.historyHold(loadLb) || 0) * fractions[i];
      return { zone, load, loadLb, base, target: Math.max(1, Math.ceil(base * PUSH)) };
    });
  };
  let zones = zoneOrder(opener), holds = build(zones);
  const dropped: number[] = [];
  for (let short = holds.findIndex((h, i) => i > 0 && h.base < SHORTEST); short >= 0; short = holds.findIndex((h, i) => i > 0 && h.base < SHORTEST)) {
    dropped.push(holds[short].zone);
    zones = zones.filter((_, i) => i !== short);
    holds = build(zones);
  }
  return { holds, dropped, growth: Math.floor((fit.historyHold(holds[0].loadLb) || 0) + 0.5) + 1 };
}

/** The remaining targets after a hold: each prediction scaled by how this hold went against its own, then pushed. */
export function adapt(run: Run, held: number): void {
  if (!run.bases || !run.targets) return;
  const form = held / run.bases[run.position];
  for (let i = run.position + 1; i < run.targets.length; i++) run.targets[i] = Math.max(1, Math.ceil(run.bases[i] * form * PUSH));
}

/** The run's zone numbers (1 Power … 5 Endurance): the opener, then the others in order; an Endurance opener ends
 *  with a second Endurance hold. */
export const zoneOrder = (opener: number): number[] => [opener, ...[1, 2, 3, 4, 5].filter((n) => n !== opener), ...(opener === 5 ? [5] : [])];

/** A climb logged today at RPE 6 or more (one threshold with Nuclear mode). */
export const hardClimb = (store: Store, today: string): boolean => store.climbs().some((c) => c.day === today && Number(c.rpe) >= 6);

const token = () => crypto.randomUUID().replaceAll("-", "");

function positiveLoad(text: string): number {
  const load = parseNumber(text);
  if (!(Number.isFinite(load) && load > 0)) throw new Error("Enter a finite, positive load in the selected unit.");
  return load;
}

export type CurveSetup = { kind: "curve-setup"; gripper: string; side: string; unit: string; zone: string; opener: number; version: string;
                           rest: number; rests: number[]; holds: { legend: string; name: string; value: string }[];
                           rows: { slug: string; load: string; target: number; window: string }[]; target: number; growth: number;
                           total: string; forecast: string; curve: string; notes: string[]; warning: string };
export type CurveActive = { kind: "curve-run"; run: Run; version: string };
export type CurvePage = CurveSetup | CurveActive | { kind: "curve-choose" };

export class CurveRun {
  constructor(private store: Store, private fitter: Fitter) {}

  enabled(): boolean { return this.store.curveEnabled(); }
  rest(): number { return Number(this.store.tables.curve_settings?.[0]?.plate_rest ?? 30); }

  state(): { version: string; run: Run | null } {
    const row = this.store.tables.curve_timer?.[0];
    return { version: String(row?.version ?? ""), run: row?.run ? JSON.parse(String(row.run)) as Run : null };
  }

  private setState(run: Run | null, rest?: number): void {
    const row = this.store.tables.curve_timer![0];
    row.version = token();
    row.run = run ? JSON.stringify(run) : null;
    if (rest !== undefined) {
      this.store.tables.curve_settings![0].plate_rest = rest;
      this.store.queue("UPDATE curve_settings SET plate_rest=?", [rest]);
    }
    this.store.queue("UPDATE curve_timer SET version=?, run=?", [row.version, row.run]);
  }

  /** The hand's history and the run's opening zone (the chosen one, else the recommendation; a balance lock wins). */
  line(gripper: string, side: string, today: string, nowMs: number, zone = ""): [Session[], number] {
    const sessions = this.store.sessions();
    if (!this.enabled()) throw new Error("Switch Curve convolution on in the Launcher first.");
    if (!this.store.sidesOf(gripper).includes(side)) throw new Error("Choose a device and a hand.");
    const line = sessions.filter((s) => s.gripper === gripper && s.side === side);
    if (deviceUnlockCount(sessions, gripper, this.store.sidesOf(gripper)) < DEVICE_UNLOCKS.curve) {
      throw new Error("Curve convolution opens at 60 post-burn-in sessions for this device.");
    }
    if (hardClimb(this.store, today) || this.store.sickDays(today).active || this.store.nuclear(today, nowMs).active) {
      throw new Error("Regular sessions are active today: open the Launcher.");
    }
    if (line.some((s) => s.mode === "curve_fresh" && trainingDay(s.date_time) === today)) {
      throw new Error("This hand and device already have a Curve convolution run for this training day.");
    }
    if (previousTrainingDays(line, today).length >= 5) throw new Error("This hand has trained on five of the preceding six days.");
    const { counts, allowed } = zoneChoices(line);
    if (zone && !SLUGS.includes(zone)) throw new Error("Choose a training zone.");
    if (zone && !allowed.includes(zone)) throw new Error(BALANCE_MESSAGE);
    return [line, SLUGS.indexOf(zone || recommendedZone(counts, allowed)) + 1];
  }

  /** An action of the run's forms (CurveRun.act); `now` is the tap's moment (s since the epoch). */
  act(data: Record<string, string>, now: number, regularRunning: boolean): string {
    let { version, run } = this.state();
    if (data.version === undefined) throw new Error("'version'");
    if (data.version !== version) return run ? "/curve" : "/launcher#launch-pad";
    const stamp = storedAt(now * 1000);
    const action = data.action;
    if (action === undefined) throw new Error("'action'");
    let rest: number | undefined;
    if (action === "start" && !run) {
      if (regularRunning) throw new Error("Finish the running session first.");
      const { gripper, side, unit } = data;
      if (gripper === undefined) throw new Error("'gripper'");
      if (side === undefined) throw new Error("'side'");
      if (unit === undefined) throw new Error("'unit'");
      if (unit !== "kg" && unit !== "lb") throw new Error("Choose kg or lb.");
      const [line, opener] = this.line(gripper, side, trainingDayAt(now * 1000), now * 1000, data.zone ?? "");
      if (data.opener === undefined) throw new Error("'opener'");
      if (Number(data.opener) !== opener) throw new Error("The recommended opener changed. Reopen the run setup.");
      const plan = curvePlan(this.fitter, line, opener, unit);
      const zones = plan ? plan.holds.map((h) => h.zone) : zoneOrder(opener);
      const loads = zones.map((_, i) => {
        if (data[`load_${i}`] === undefined) throw new Error(`'load_${i}'`);
        return positiveLoad(data[`load_${i}`]);
      });
      const fit = this.fitter.fit(line);
      const warm = [2, 0].map((zone) => plannedLoad(fit, zone, unit));
      const skip = data.skip === "1";
      rest = data.rest !== undefined ? Number(data.rest) : this.rest();
      if (!(Number.isInteger(rest) && rest >= 10 && rest <= 60)) throw new Error("Choose a rest between holds from 10 to 60 seconds.");
      run = { run_id: token(), gripper, side, unit, rest, opener, loads, warm_loads: warm, position: skip ? 0 : -2, ready_at: skip ? now + 3 : now,
              zones, bases: plan?.holds.map((h) => h.base), targets: plan?.holds.map((h) => h.target) };
    } else if (!run) {
      return "/launcher#launch-pad";
    } else if (action === "finish") {
      run = null;
    } else if (run.position < 0 && (action === "warm" || action === "skip")) {
      run.position = action === "skip" ? 0 : run.position + 1;
      run.ready_at = run.position === 0 ? now + 3 : now;
    } else if (action === "hold" && run.position >= 0) {
      if (now < run.ready_at) throw new Error("The next hold has not started yet.");
      if (run.position === 0) {
        const day = trainingDay(stamp);
        if (this.store.sessions().some((s) => s.mode === "curve_fresh" && s.gripper === run!.gripper && s.side === run!.side && trainingDay(s.date_time) === day)) {
          throw new Error("A run is already logged for this hand on this training day.");
        }
      }
      const seconds = Math.max(1, Math.trunc(now - run.ready_at));
      if (data.actual_load === undefined) throw new Error("'actual_load'");
      const weight = positiveLoad(data.actual_load) * (run.unit === "kg" ? LB_PER_KG : 1);
      if (!Number.isFinite(weight)) throw new Error("The load is outside the supported numeric range.");
      const order = run.zones ?? zoneOrder(run.opener);
      this.store.save({ session_number: order[run.position], date_time: stamp, side: run.side, gripper: run.gripper, reps: 1, rest: run.rest,
                        weight, max_hold: seconds, rep1: seconds, mode: run.position === 0 ? "curve_fresh" : "curve_tired",
                        rep_times: String(seconds), run_id: run.run_id });
      adapt(run, seconds);
      run.position += 1;
      if (run.position === order.length) run = null;
      else run.ready_at = now + run.rest;
    } else {
      throw new Error("This action is unavailable during the current hold.");
    }
    this.setState(run, rest);
    return run ? "/curve" : "/launcher#launch-pad";
  }

  /** GET /curve: the run under way, else its setup for the hand in the query. */
  page(data: Record<string, string>, nowMs: number): CurvePage {
    const { version, run } = this.state();
    if (run) return { kind: "curve-run", run, version };
    const gripper = data.gripper ?? "", side = data.side ?? "";
    if (!gripper && !side) return { kind: "curve-choose" };
    const unit = data.unit === "lb" ? "lb" : "kg";
    const zone = data.zone ?? "";
    const [line, opener] = this.line(gripper, side, trainingDayAt(nowMs), nowMs, zone);
    const rest = this.rest();
    const base = { kind: "curve-setup" as const, gripper, side, unit, zone, opener, version, rest,
                   rests: [...new Set([10, 20, 30, 40, 50, 60, rest])].sort((a, b) => a - b) };
    const plan = curvePlan(this.fitter, line, opener, unit);
    if (!plan) {
      return { ...base, holds: loadFields(line, opener, this.fitter.fit(line), unit), rows: [], target: 0, growth: 0, total: "", forecast: "",
               curve: "", notes: [], warning: "" };
    }
    const fit = this.fitter.fit(line);
    const { holds } = plan;
    const targets = holds.map((h) => h.target);
    const seconds = targets.reduce((a, b) => a + b, 0) + rest * (holds.length - 1) + 3;
    const zoneName = (zone: number) => ZONES[zone - 1].title;
    const windowText = (zone: number) => `${WINDOWS[zone - 1][0]}–${WINDOWS[zone - 1][1]}`;
    const opening = zoneName(opener).toLowerCase();
    return {
      ...base, target: targets[0], growth: plan.growth, total: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`,
      holds: holds.map((h, i) => ({ legend: `Hold ${i + 1} · ${zoneName(h.zone)}`, name: `load_${i}`, value: shortText(h.load) })),
      rows: holds.map((h, i) => ({ slug: SLUGS[h.zone - 1], load: `${fixedText(h.load, 1)} ${unit}`, target: h.target,
                                   window: i === 0 ? `${opening} · ${windowText(h.zone)}` : `aimed at · ${windowText(h.zone)}` })),
      forecast: repChart(holds.length, targets, [], "Curve convolution forecast",
                         { zone: opener, legend: true, goals: [["Progress target", plan.growth, "goal-growth"]], phone: true }),
      curve: forceHandsChart(`${title(gripper)} ${handLabel(side).toLowerCase()} force curve`, unit,
                             { [side]: [forceTrace(fit), handObservations(line)] }, [], [], true, holds.map((h) => [h.loadLb, h.target])),
      notes: [`Your normal ${holds.length === 5 ? "five" : "zone"} weights. The tired holds land short of their windows, each aimed a little above its ` +
                `prediction. Every hold is to failure. Dial in ${shortText(holds[0].load)} ${unit} to start.`,
              `About ${Math.max(1, Math.round(seconds / 60))} minutes. Hold 1 is your ${opening} session today, fresh. The rest follow heavy to light.`],
      warning: plan.dropped.map((z) => `The ${zoneName(z)} hold is left out today: after your opener it is predicted to land under ${SHORTEST} s.`).join(" "),
    };
  }
}


/** Each hold's load box: the opener from the curve, later holds from the last tired hold of that zone (preferably
 *  one of a run with the same opener). */
function loadFields(line: readonly Session[], opener: number, fit: Fit | null, unit: string) {
  const scale = unit === "kg" ? LB_PER_KG : 1;
  const openers = new Map(line.filter((s) => s.mode === "curve_fresh" && s.run_id).map((s) => [s.run_id, s.session_number]));
  const tired = line.filter((s) => s.mode === "curve_tired").reverse();
  return zoneOrder(opener).map((zone, i) => {
    let value = plannedLoad(fit, zone - 1, unit);
    if (i) {
      const matches = tired.filter((s) => s.session_number === zone);
      const previous = matches.find((s) => openers.get(s.run_id) === opener) ?? matches[0];
      value = previous ? roundTo(previous.weight / scale, 2) : null;
    }
    return { legend: `Hold ${i + 1} · ${ZONES[zone - 1].title}`, name: `load_${i}`, value: value ? shortText(value) : "" };
  });
}

/** The run's screen at a moment. */
export function curveScreen(run: Run, now: number) {
  const order = run.zones ?? zoneOrder(run.opener);
  const remaining = Math.max(0, Math.ceil(run.ready_at - now));
  const passed = Math.max(0, Math.trunc(now - run.ready_at));
  let heading: string, description: string, clock: number, controls: "warm" | "wait-first" | "wait" | "hold", load: number | null;
  if (run.position < 0) {
    const index = run.position + 2;
    heading = `Warm-up ${index + 1} of 2 · ${["Strength", "Power"][index]}`;
    load = run.warm_loads[index];
    description = load ? `${shortText(load)} ${run.unit}` : "Use your warm-up load";
    clock = passed;
    controls = "warm";
  } else {
    heading = `Hold ${run.position + 1} of ${order.length} · ${ZONES[order[run.position] - 1].title}`;
    load = run.loads[run.position];
    description = `${shortText(load)} ${run.unit} · ${run.position === 0 ? "Fresh opener" : "Later hold"}` +
      (run.targets ? ` · target ${run.targets[run.position]} s` : "");
    clock = remaining || passed;
    controls = remaining ? (run.position === 0 ? "wait-first" : "wait") : "hold";
  }
  const completed = Math.max(0, run.position);
  return { heading, description, clock, controls, load: load === null ? "" : shortText(load), completed, total: order.length };
}

