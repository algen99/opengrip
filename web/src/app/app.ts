// The training flow: what each page shows, and what each action changes. Pages are addressed by path (/launcher,
// /train, /train/done …) and query fields, and an action returns the address to show next; nothing here touches the
// page. Every change goes to the in-memory Store, which queues it for the database worker.
import { addDays, dayText, localDate, trainingDay, trainingDayAt, clockText, storedAt } from "../data/days";
import type { Fit } from "../data/curve";
import type { Fitter } from "../data/fitter";
import { floatText, withCommas, fixedText, shortText, roundEven, roundTo, secondsText } from "../data/format";
import { duration, eligible, LB_PER_KG, type Session } from "../data/session";
import { MAX_DEVICES, type Attempt, type ModeDays, type Store } from "../data/store";
import { FORM_WEIGHT, HOLD_LIMIT, nuclearFactors, recentForm, sessionGoals, type Goals } from "../training/expectations";
import {
  BALANCE_MESSAGE, CAPACITY_START, closedModes, DEVICE_UNLOCKS, deviceUnlockCount, HOLD_WINDOW, MODE_NAMES, onboardingEnd, onboardingFit,
  ONBOARDING_SESSIONS, PER_ZONE, progress, recommendedZone, RETRY_EXPONENT, RETRY_REST, retryExponent, retryLoad,
  TRAINING_MINIMUM, zoneChoices,
} from "../training/onboarding";
import {
  anchorBounds, FINE_LOAD_STEP, zoneAnchors, followUp, forSession, localAnchors, manualAnchors, manualValues,
  PREPARATION, repFractions, REST_FLOOR, REST_MAX, type Anchors, type TimerSetup,
} from "../training/targets";
import { previousTrainingDays, sessionsOnDay } from "../training/lines";
import { handLabel, SLUGS, TIMER_SECONDS, title, WINDOWS, ZONES, zoneIndex, zoneOf } from "../training/zones";
import { repChart, type Goal } from "../ui/charts";
import { escapeHtml, info, url } from "../ui/html";
import { ringSvg } from "../ui/ring";
import { calendarBody, weekCard, type CalendarInput } from "./calendar";
import { CurveRun, type CurvePage } from "./curve";
import { GAUGED, recapPage, recapPlot, zoneCurves, type Plotted, type RecapPage } from "./recap";
import { manageSession, sessionManager, sessionPage, SESSIONS_FIRST, tilesHtml } from "./sessions";
import { backupArticle, brandLogo, contactForm, settingsGroup, versionArticle, dangerZone, deleteDevicePage, faqPage, importPage } from "./settings";
import { ActivityLog, activityBody, detailBody, editBody, VIEWS } from "../physical/activity";
import { Habits } from "../physical/habits";
import { PhysicalTraining } from "../physical/pages";
import { WeighIn } from "../weighin/pages";

/** WeighIn is in the previews only for now (the user, 8 December 2026): nothing of it is in the Production build. */
const WEIGHIN = __VARIANT__ !== "production";

export type Params = Record<string, string>;
export const SHORT_NOTICE = "That first hold was under 20 s, so the session was aborted and not saved.";
const TILE_COLOURS = ["#6f52cc", "#c48a1a", "#c2507a", "#2a9d8f", "#3f7fc4", "#d9772b",
                      "#9b4fb8", "#7a9a2a", "#b8433a", "#2a8fb8", "#4b4fb8", "#b5762a"];
const MODE_SYMBOLS: Record<string, string> = { sick: "☣", nuclear: "☢", probe: "🩸", curve: "∿" };
const GOALS = [["expected", "Expected", "goal-expected"], ["growth", "Capacity growth", "goal-growth"],
               ["new_max", "New max force", "goal-max"]] as const;
/** How long a running session survives the app being closed or reloaded. */
export const KEEP_RUNNING_S = 10 * 60;
/** A climb at this RPE or more today: Curve convolution rests (one threshold with Nuclear mode). */
const HARD_RPE = 6;

/** The running session. Times are seconds since the epoch. */
export type Workout = {
  gripper: string; side: string; unit: string; zone: string; reps: number; rest: number;
  load: number; // lb
  nuclear: boolean; sick_day: string | null; holds: number[]; ready: number; nonce: number; paused: number | null;
  targets: number[]; fractions: number[]; goals: Goals | null; extra: boolean; probe_open: boolean;
  probe_warning?: boolean;
  last: number; // the last action, for keeping the session over a reload
};

// ---------------------------------------------------------------------------------------------------------------
// Page data: what each page shows, computed here; the components only lay it out.

export type Square = { action: string; css: string; name: string; symbol: string; on: boolean; available: boolean };
export type Tile = { name: string; label: string; colour: string; current: boolean; href: string };
export type Picker = { tiles: Tile[]; addable: boolean; removable: string[]; style: string };
export type StatusLine = { kind: "small" | "retry"; text: string };
export type Hand =
  | { kind: "first"; side: string; label: string; retry: string; value: string; wheelMax: number; unit: string; gripper: string }
  | { kind: "ring"; side: string; label: string; ticks: number; svg: string; status: StatusLine[] };
export type LauncherPage = {
  kind: "launcher"; gripper: string; unit: string; picker: Picker;
  panelClass: string; panelStyle: string; sickUsed: number; nuclearUsed: number; countdown: number | null;
  squares: Square[]; resumeCurve: boolean; later: { mode: string; name: string; symbol: string; text: string }[];
  notice: string; paused: string; single: boolean; hands: Hand[]; picked: string; habits: string;
};
export type RepCell = { state: string; label: string; held: string; target: string };
export type Forecast = { first: number; goals: Goal[]; load: string; detail: string; total: string; chart: string; grid: RepCell[];
                         marks: { key: string; min: string; max: string; value: string }[] };
export type Slider = { name: string; label: string; min: string; max: string; step: string; value: string; decimals: number;
                       suffix: string; css: string; note: string };
export type SetupPage = {
  kind: "setup"; gripper: string; side: string; unit: string; zone: string; zoneTitle: string; notice: string;
  nuclearOffer: string; chips: { sick: boolean; nuclear: boolean; extra: boolean }; forecast: Forecast;
  load: { value: string; step: string; fine: boolean; fineStep: string; wheelMax: string }; sliders: Slider[];
};
export type RunPage = { kind: "run"; workout: Workout; cues: string[] };
export type TrainedTodayPage = { kind: "trained-today"; gripper: string; side: string; zone: string; zoneTitle: string;
                                 count: number; proceed: string; back: string };
export type Change = { name: string; units: string; from: string | null; to: string | null; delta: string; css: string };
export type DonePage = {
  kind: "done"; id: number; title: string; changes: Change[]; zone: string; zoneTitle: string; probe: boolean;
  gripper: string; side: string; detail: string; chart: string;
  rows: { rep: number; planned: string; hit: string; difference: string; css: string }[];
  confirm: boolean; here: string; save: string;
};
/** A page drawn as HTML (calendar, sessions), with its tab title and section. */
export type Theme = "beach" | "weighin";
export type HtmlPage = { kind: "html"; title: string; active: string; body: string; theme?: Theme };
export type RehabPage = { kind: "rehab"; cues: string[]; theme?: Theme };
export type RecapView = RecapPage & { picker: string; week: string };
export type SettingsPage = { kind: "settings"; top: string; html: string };
export type Page = LauncherPage | SetupPage | RunPage | TrainedTodayPage | DonePage | { kind: "curve-resume" } | RecapView | HtmlPage
  | CurvePage | SettingsPage | RehabPage;

// ---------------------------------------------------------------------------------------------------------------

/** Seconds between a timer tap and now: the action counts from the tap, at most a minute back,
 *  never forward; a missing or unreadable time counts as now. */
export function tapDelay(params: Params, nowS: number): number {
  if (params.tapped === undefined) return 0;
  const tapped = Number(params.tapped);
  if (params.tapped.trim() === "" || Number.isNaN(tapped)) return 0;
  return Math.min(60, Math.max(0, nowS - tapped / 1000));
}

/** The FAQ texts by file name: OpenGrip's (resources/opengrip/*.txt) and Open Bodyweight's (resources/bodyweight/*.txt). */
// WeighIn's FAQs only outside Production (previews only for now).
const FAQ_FILES = Object.entries({
  ...import.meta.glob(["../../../resources/*/*.txt", "!../../../resources/weighin/*.txt"], { query: "?raw", import: "default", eager: true }),
  ...(WEIGHIN ? import.meta.glob("../../../resources/weighin/*.txt", { query: "?raw", import: "default", eager: true }) : {}),
} as Record<string, string>);
const faqsOf = (app: string): [string, string][] =>
  FAQ_FILES.filter(([path]) => path.split("/").at(-2) === app).map(([path, text]) => [path.split("/").pop()!, text]);
const FAQS = { opengrip: faqsOf("opengrip"), bodyweight: faqsOf("bodyweight"), weighin: WEIGHIN ? faqsOf("weighin") : [] };

const sideOf = (s: Session) => `${s.gripper}\u0000${s.side}`;

export class App {
  workout: Workout | null = null;
  readonly curve: CurveRun;
  readonly physical: PhysicalTraining;
  readonly weighin: WeighIn | null;
  readonly activity: ActivityLog;
  readonly habits: Habits;
  private nonces = 0;
  /** Shown in Settings → App version. */
  version = "";
  /** Curve convolution offered (on again, the user, 1 December 2026). False takes it away: no Launcher switch, no run
   *  page, a setting or run saved before ignored; its past sessions stay in the history. */
  curveSupported = true;
  /** The session and season trends on the Recap (previews only for now, the user, 1 December 2026). */
  trendsShown = true;
  /** WeighIn, the weight and calorie diary (previews only for now, the user, 8 December 2026). */
  weighInShown = WEIGHIN;

  private needCurve(): void {
    if (!this.curveSupported) throw new Error("Curve convolution is not supported.");
  }

  /** The Curve convolution run under way, when Curve convolution is offered. */
  private curveRunning(): { gripper: string; run_id: string } | null {
    return this.curveSupported ? this.store.curveRun() : null;
  }

  /** `clock`: ms since the epoch (tests set it). */
  constructor(readonly store: Store, readonly fitter: Fitter, public clock: () => number = Date.now) {
    fitter.probeWeight = 0.5; // damage probes count half in the curve
    this.curve = new CurveRun(store, fitter);
    this.physical = new PhysicalTraining(store);
    this.weighin = WEIGHIN ? new WeighIn(store) : null;
    this.activity = new ActivityLog(store);
    this.habits = new Habits(store);
  }

  private line(gripper: string, side: string): Session[] {
    return this.store.sessions().filter((s) => s.gripper === gripper && s.side === side);
  }

  private today(): string {
    return trainingDayAt(this.clock());
  }

  /** The devices (in the order added), the chosen device ("" without one), hand, unit and zone. */
  select(params: Params) {
    const grippers = this.store.deviceNames();
    const gripper = grippers.includes(params.gripper) ? params.gripper : grippers[0] ?? "";
    const sides = this.store.sidesOf(gripper);
    const side = sides.includes(params.side ?? "right") ? params.side ?? "right" : sides[sides.length - 1];
    const unit = params.unit === "lb" ? "lb" : "kg";
    const zone = SLUGS.includes(params.zone ?? "strength") ? params.zone ?? "strength" : "strength";
    return { grippers, gripper, side, unit, zone, sessions: this.store.sessions() };
  }

  /** The kg/lb choice: an explicit one is remembered, a page reached without one uses the remembered unit. */
  withUnit(params: Params): Params {
    if (params.unit === "kg" || params.unit === "lb") {
      this.store.setPreference("unit_lb", Number(params.unit === "lb"));
      return params;
    }
    return { ...params, unit: this.store.preference("unit_lb") ? "lb" : "kg" };
  }

  // ---- pages ----------------------------------------------------------------------------------------------------

  get(path: string, query: Params): Page {
    this.physical.closePast(this.today());
    let params = this.withUnit(query);
    if (path === "/train" && this.workout) params = { gripper: this.workout.gripper, side: this.workout.side, unit: this.workout.unit, zone: this.workout.zone };
    if (path === "/" || path === "/launcher") return this.launcher(params);
    if (path === "/train/done") return this.done(params);
    if (path === "/train") return this.train(params);
    if (path === "/metrics") return this.recap(params);
    if (path === "/calendar") return this.calendar(params);
    if (path === "/curve") return this.needCurve(), this.curve.page(params, this.clock());
    if (path === "/settings" || path === "/sessions") return this.settings(params);
    if (path === "/settings/import") return { kind: "html", title: "Import sessions", active: "settings", body: importPage() };
    if (path === "/settings/delete-gripper") {
      const key = this.deletable(params.name);
      const count = this.store.sessions().filter((s) => s.gripper === key).length;
      return { kind: "html", title: "Delete a gripper", active: "settings", body: deleteDevicePage(key, count, this.store.sidesOf(key)) };
    }
    // Physical training's pages pass app=bodyweight: its own FAQs and rehab timer, on its own background.
    const bodyweight = params.app === "bodyweight" ? { theme: "beach" as const } : WEIGHIN && params.app === "weighin" && this.weighInShown ? { theme: "weighin" as const } : {};
    if (path === "/resources") {
      return { kind: "html", title: "FAQs", active: "resources", body: faqPage(bodyweight.theme === "beach" ? FAQS.bodyweight : bodyweight.theme === "weighin" ? FAQS.weighin : FAQS.opengrip), ...bodyweight };
    }
    if (path === "/rehab") return { kind: "rehab", cues: this.cues(), ...bodyweight };
    if (path === "/session") return this.session(params);
    if (WEIGHIN && path === "/weighin") {
      if (!this.weighInShown) throw new Error("This route is unavailable");
      return { kind: "html", active: "weighin", theme: "weighin", ...this.weighin!.page(query, this.clock()) };
    }
    if (path === "/physical" || (path === "/climbing" && params.view === "supplement")) {
      const { title, body } = this.physical.page(params, this.today(), this.cues().join(" "));
      return { kind: "html", title, active: "climbing", body, theme: "beach" };
    }
    if (path === "/climbing") return this.climbing(params);
    if (path === "/climbing/session" || path === "/climbing/edit") {
      const view = params.view ?? "";
      const id = Number(params.id ?? "0") || 0;
      const body = path === "/climbing/session" ? detailBody(this.activity, view, id) : editBody(this.activity, view, id, this.today(), params.confirm === "delete");
      return { kind: "html", title: VIEWS[view][0] + (path === "/climbing/session" ? " session" : ""), active: view === "climb" ? "training" : "climbing", body };
    }
    throw new Error("This page is unavailable.");
  }

  /** The activity log: a view's log form, counts and the year's sessions. */
  private climbing(params: Params): HtmlPage {
    const { gripper, unit } = this.select(params);
    const view = params.view && params.view in VIEWS ? params.view : "climb";
    const climbing = view === "climb";
    const year = /^\d+$/.test(params.year ?? "") ? Number(params.year) : null;
    const head = `<div class="page-head"><h1>${VIEWS[view][0]}</h1>${climbing ? viewSwitch("climb", gripper, unit) : ""}</div>`;
    return { kind: "html", title: VIEWS[view][0], active: climbing ? "training" : "climbing",
             body: head + activityBody(this.activity, view, year, this.today(), params.saved === "1") };
  }

  private calendarInput(): CalendarInput {
    return { sessions: this.store.sessions(), grippers: this.store.deviceNames(), sidesOf: (g) => this.store.sidesOf(g),
             today: this.today(), activity: this.store.activityDays(), habits: this.store.habitDays() };
  }

  /** The Recap of a device. Its data is kept while the sessions, the day and the query stay the
   *  same, so going back and forth costs nothing; the Launcher prepares it in idle moments. */
  private recap(params: Params): RecapView {
    const { grippers, gripper, unit, sessions } = this.select(params);
    const gauged = this.gauged();
    const key = JSON.stringify([gripper, unit, this.today(), [...gauged].sort(), Object.entries(params).filter(([k]) => /_(from|to)$/.test(k)).sort()]);
    if (this.recapKept?.sessions !== sessions || this.recapKept.key !== key) {
      this.recapKept = { sessions, key, page: recapPage(this.fitter, sessions, gripper, unit, params, this.store.sidesOf(gripper), gauged, this.trendsShown) };
    }
    return { kind: "recap", ...this.recapKept.page, picker: tilesHtml(grippers, gripper, unit, "/metrics"), week: weekCard(this.calendarInput(), gripper) };
  }
  private recapKept: { sessions: readonly Session[]; key: string; page: ReturnType<typeof recapPage> } | null = null;

  /** One card's plot for new dates (GET /metrics/plot), as the date slider asks for it. */
  recapPlot(query: Params): Plotted {
    const params = this.withUnit(query);
    const { gripper, unit, sessions } = this.select(params);
    return recapPlot(this.fitter, sessions, gripper, unit, params, this.store.sidesOf(gripper), this.gauged());
  }

  /** The devices set to FDP or FDS: the performance gauge and the trends take them together. */
  private gauged(): Set<string> {
    return new Set(this.store.devices.filter((d) => GAUGED.includes(d.muscle)).map((d) => d.name));
  }

  private calendar(params: Params): HtmlPage {
    const { gripper, unit } = this.select(params);
    const year = /^\d+$/.test(params.year ?? "") ? Number(params.year) : null;
    return { kind: "html", title: "Calendar", active: "training", body: calendarBody(this.calendarInput(), unit, params.gripper ? gripper : "", year) };
  }

  /** Settings: units, session cues, the saved sessions, backup and the app's version, contact, and the Danger zone.
   *  A unit or cue choice is a link, remembered here; an import, a deletion or a restore comes back with its notice. */
  private settings(params: Params): SettingsPage {
    const { grippers, gripper: chosen, unit } = this.select(params);
    let notice = "";
    if (/^\d+$/.test(params.imported ?? "")) {
      const added = Number(params.imported);
      if (params.skipped !== undefined && !/^\s*[+-]?\d+\s*$/.test(params.skipped)) throw new Error("The number of skipped sessions must be a whole number.");
      const skipped = Number(params.skipped ?? "0");
      notice = `Imported ${added} session${added === 1 ? "" : "s"}` + (skipped ? `; ${skipped} already stored` : "") + ".";
    }
    if (params.deleted) {
      const count = params.count ?? "0";
      notice = `Deleted ${title(params.deleted)} and its ${count} session${count === "1" ? "" : "s"}.`;
    }
    for (const cue of ["sound", "vibrate", "wake"]) {
      if (params[cue] === "on" || params[cue] === "off") this.store.setPreference(`cue_${cue}`, Number(params[cue] === "on"));
    }
    if (params.graphs === "light" || params.graphs === "dark") this.store.setPreference("charts_dark", Number(params.graphs === "dark"));
    if (params.programming === "daily" || params.programming === "open") this.store.setPreference("physical_open_week", Number(params.programming === "open"));
    const shown = /^\d+$/.test(params.shown ?? "") ? Number(params.shown) : SESSIONS_FIRST;
    const gripper = params.gripper === "none" ? "" : chosen;
    const units = [["kg", "Kilograms (kg)", "left"], ["lb", "Pounds (lb)", "right"]].map(([choice, label, side]) =>
      `<a class="${side}" href="${escapeHtml(url("/settings", { unit: choice }))}"${choice === unit ? ' aria-current="true"' : ""}>${label}</a>`).join("");
    const cues = this.store.cues();
    const rows = ([["sound", "Sound"], ["vibrate", "Vibration"], ["wake", "Keep screen awake"]] as const).map(([cue, label]) =>
      `<div class="cue-row"><span>${label}</span><nav class="view-switch choice" aria-label="${label}">` +
      ([["on", "On", "left", true], ["off", "Off", "right", false]] as const).map(([value, text, side, on]) =>
        `<a class="${side}" data-swap href="${escapeHtml(url("/settings", { [cue]: value }))}#cues"${cues[cue] === on ? ' aria-current="true"' : ""}>${text}</a>`).join("") +
      "</nav></div>").join("");
    const about = "During a session: a beep (or a buzz, on a device that vibrates) at 3, 2 and 1 seconds before each hold, a " +
      "long one when the hold starts, and a double one when it reaches its target. Keep screen awake stops the " +
      "screen dimming while a session runs.";
    const restored = params.restored === "1" ? '<p class="notice saved" role="status">Backup restored.</p>' : "";
    // Settings in three parts (the user, 2 December 2026): the app version and contact first, then General (what both
    // halves share), OpenGrip, OpenBodyweight, and Danger zone last.
    const top = `<div class="page-head"><h1>Settings</h1>${restored}</div>` + versionArticle(this.version) + contactForm();
    const general = settingsGroup("general", "General", `<article class="panel settings"><div class="card-title"><h2>Units</h2>
       ${info("Kilograms or pounds for every load, curve and total in the app.")}</div>
       <nav class="view-switch choice" aria-label="Units">${units}</nav></article>${this.graphsChoice()}`);
    const grip = settingsGroup("opengrip", `${brandLogo("Grip")} Settings`, `<article class="panel settings section" id="cues"><div class="card-title"><h2>Session cues</h2>${info(about)}</div>
       ${rows}</article>${sessionManager(this.store, gripper, unit, params.side ?? "left", shown, notice)}` + backupArticle());
    const bodyweight = settingsGroup("openbodyweight", `${brandLogo("Bodyweight")} Settings`, this.programmingChoice());
    const weighin = WEIGHIN && this.weighInShown
      ? settingsGroup("weighin-settings", '<span class="brand-split weighin"><span class="open">Weigh</span><span class="grip">In</span></span> Settings',
                      this.weighin!.settings(localDate(this.clock()), params.weighin_error ?? ""))
      : "";
    const html = general + grip + bodyweight + weighin + dangerZone(grippers, !!params.danger, this.habits.management());
    return { kind: "settings", top, html };
  }

  /** Graphs drawn light (the default) or dark (the user, 1 December 2026). */
  chartsDark(): boolean {
    return Boolean(this.store.preference("charts_dark"));
  }

  private graphsChoice(): string {
    const dark = this.chartsDark();
    const links = ([["light", "Light", "left", !dark], ["dark", "Dark", "right", dark]] as const).map(([value, label, side, on]) =>
      `<a class="${side}" data-swap href="${escapeHtml(url("/settings", { graphs: value }))}#graphs"${on ? ' aria-current="true"' : ""}>${label}</a>`).join("");
    return `<article class="panel settings section" id="graphs"><div class="card-title"><h2>Graphs</h2>
       ${info("Every graph, in Training for climbing and in Physical training, on a light or a dark background.")}</div>
       <nav class="view-switch choice" aria-label="Graphs">${links}</nav></article>`;
  }

  /** Physical training's programming (the user, 8 December 2026): Daily program, blocks made in Programming with
   *  each day's workouts set, or Open week, a number of workouts per category each week and each day's chosen on the
   *  Launcher (preference `physical_open_week`). */
  private programmingChoice(): string {
    const open = this.physical.openWeek;
    const links = ([["daily", "Daily program", "left", !open], ["open", "Open week", "right", open]] as const).map(([value, label, side, on]) =>
      `<a class="${side}" data-swap href="${escapeHtml(url("/settings", { programming: value }))}#programming"${on ? ' aria-current="true"' : ""}>${label}</a>`).join("");
    const about = open
      ? "Each week, set how many push, pull, legs, supplemental and mobility workouts you aim for, then choose each day's workout on the Launcher. Programming keeps the guidelines and the exercise library."
      : "Programs, their training days and their details are set in Physical training, under Programming, and each day's workouts wait on the Launcher.";
    return `<article class="panel settings section" id="programming"><div class="card-title"><h2>Programming</h2>
       ${info("Daily program: blocks you make in Programming, their workouts on set days. Open week: no blocks; a weekly target per category, and each day you choose what to train. Your blocks and workouts stay when you switch.")}</div>
       <nav class="view-switch choice" aria-label="Programming">${links}</nav><p>${about}</p>`
      + (open ? "" : '<a class="button rect secondary" href="/physical?tab=programming">Open Programming</a>') + "</article>";
  }

  /** The device a deletion names, if it is listed. */
  deletable(name: string | undefined): string {
    if (name === undefined || !this.store.deviceNames().includes(name)) throw new Error("Choose a device to delete.");
    return name;
  }

  /** The checks before deleting a device (POST /settings/delete-gripper), so the app can save its backup file first. */
  checkDeletion(params: Params): string {
    if (params.name === undefined) throw new Error("'name'");
    const key = this.deletable(params.name);
    if ((params.confirm ?? "").trim().toLowerCase() !== key) throw new Error(`Type ${title(key)} to confirm the deletion.`);
    if (this.workout?.gripper === key || this.curveRunning()?.gripper === key) {
      throw new Error("Finish or abort the running session on this device first.");
    }
    return key;
  }

  private session(params: Params): HtmlPage {
    const unit = params.unit === "lb" ? "lb" : "kg";
    const workout = this.store.workout(Number(params.id ?? "0") || 0);
    const { title: name, body } = sessionPage(this.store, workout, unit, params.confirm === "delete");
    return { kind: "html", title: name, active: "settings", body };
  }

  private hardClimbToday(today: string): boolean {
    return this.store.climbs().some((c) => c.day === today && Number(c.rpe) >= HARD_RPE);
  }

  launcher(params: Params): LauncherPage {
    const { grippers, gripper, unit, sessions } = this.select(params);
    const nowMs = this.clock(), today = trainingDayAt(nowMs);
    // A mode belongs to the device it was switched on for; opening another device resets them all, except a running
    // Curve convolution run.
    if (this.store.resetModes(gripper) && !this.store.curveRun()) this.store.configureCurve({ enabled: "0" });
    const sick = this.store.sickDays(today);
    let nuclear: ModeDays = this.store.nuclear(today, nowMs);
    const sides = this.store.sidesOf(gripper);
    const hands = sides.map((side) => sessions.filter((s) => s.gripper === gripper && s.side === side));
    const count = deviceUnlockCount(sessions, gripper, sides);
    const unlocked = count >= DEVICE_UNLOCKS.curve;
    const handReady = hands.some((h) => onboardingEnd(h) !== null);
    let nuclearUntil = this.store.nuclearDefault(nowMs);
    if (nuclearUntil !== null && !handReady) {
      nuclear = { ...nuclear, active: false }; // no Nuclear default in the burn-in
      nuclearUntil = null;
    }
    const suspended = this.hardClimbToday(today) || sick.active || nuclear.active;
    const curveOn = this.curveSupported && this.store.curveEnabled();
    const curveEffective = curveOn && unlocked && !suspended;
    const withSessions = new Set(sessions.map((s) => s.gripper));
    const tiles: Tile[] = grippers.map((name, i) => ({ name, label: title(name), colour: TILE_COLOURS[i % TILE_COLOURS.length],
                                                      current: name === gripper, href: url("/launcher", { gripper: name, unit }) + "#gripper" }));
    const addable = grippers.length < MAX_DEVICES;
    const n = tiles.length + (addable ? 1 : 0);
    const [height, font] = n <= 2 ? [7.5, 3.6] : n <= 3 ? [7, 3] : n <= 4 ? [6.2, 2.5] : n <= 6 ? [5.6, 2.1] : [4.8, 1.7];
    const picker: Picker = { tiles, addable, removable: grippers.filter((d) => !withSessions.has(d)),
                             style: `--cols:${Math.min(n, 6)};--cols-narrow:${Math.min(n, 3)};--tile-h:${shortText(height)}rem;--tile-font:${shortText(font)}rem` };
    const page: LauncherPage = {
      kind: "launcher", gripper, unit, picker, panelClass: "", panelStyle: "", sickUsed: sick.used, nuclearUsed: nuclear.used,
      countdown: null, squares: [], resumeCurve: false, later: [], notice: "", paused: "", single: sides.length === 1, hands: [], picked: "",
      habits: this.habits.section(today, gripper),
    };
    if (!gripper) return page;

    // One mode themes the panel; with several on, its outline splits into their colours, each glowing inward.
    const modes = [["sick", sick.active, "125 220 90"], ["nuclear", nuclear.active, "242 201 76"], ["curve", curveOn, "185 163 236"]] as const;
    const active = modes.filter(([, on]) => on);
    if (active.length > 1) {
      const step = 360 / active.length;
      const stops: string[] = [], glows: string[] = [];
      let nuclearAt = "";
      active.forEach(([key, , rgb], i) => {
        stops.push(`rgb(${rgb}) ${shortText(i * step)}deg ${shortText((i + 1) * step)}deg`);
        const angle = (-90 + (i + 0.5) * step) * Math.PI / 180;
        const at = `${fixedText(50 + 50 * Math.sin(angle), 0)}% ${fixedText(50 - 50 * Math.cos(angle), 0)}%`;
        glows.push(`radial-gradient(ellipse 75% 95% at ${at}, rgb(${rgb} / 30%), transparent 72%)`);
        if (key === "nuclear") nuclearAt = at;
      });
      page.panelClass = " launch-multi" + (nuclearAt ? " with-nuclear" : "");
      page.panelStyle = `--modes: conic-gradient(from -90deg, ${stops.join(", ")}); --modes-glow: ${glows.join(", ")}` +
                        (nuclearAt ? `; --nuclear-at: ${nuclearAt}` : "");
    } else {
      page.panelClass = sick.active ? " launch-sick" : nuclear.active ? " launch-nuclear" : active.length ? " launch-curve" : "";
    }
    page.later = closedModes(handReady, count).filter(([mode]) => mode !== "curve" || this.curveSupported).map(([mode, text]) => ({ mode, name: MODE_NAMES[mode], symbol: MODE_SYMBOLS[mode], text }));
    if (curveOn && !curveEffective && unlocked) {
      const why = sick.active ? "Sick Day is on" : nuclear.active ? "Nuclear mode is on" : `a climb today at RPE ${HARD_RPE} or more`;
      page.paused = `Curve convolution rests today (${why}): sessions run as regular sessions.`;
    }
    if (nuclearUntil !== null) page.countdown = Math.max(0, Math.ceil((nuclearUntil - nowMs) / 1000));
    page.squares = [
      { action: "/curve/settings", css: "whole-curve", name: "Curve convolution", symbol: "∿", on: curveOn,
        available: unlocked && !(sick.active || nuclear.active) },
      { action: "/sick-day", css: "sick-day", name: "Sick Day", symbol: "☣", on: sick.active, available: handReady && !curveOn },
      { action: "/nuclear", css: "nuclear", name: "Nuclear mode", symbol: "☢", on: nuclear.active, available: handReady && !curveOn },
    ].filter((square) => square.action !== "/curve/settings" || this.curveSupported);
    page.resumeCurve = this.curveRunning() !== null;
    page.notice = this.launcherNotice(params, gripper, sessions);
    const exponent = retryExponent(sessions); // a retry load learns from all counted holds
    page.hands = sides.map((side, i) => this.hand(hands[i], gripper, side, unit, today, curveEffective, nowMs, exponent));
    // Below the rings, each hand's force curve with its zone strips; the picked slice's shows (stylesheet).
    page.picked = sides.filter((_, i) => hands[i].length).map((side) => zoneCurves(this.fitter, sessions, gripper, side, unit)).join("");
    return page;
  }

  /** After a saved session: its hand, zone and holds; after a discarded one, that it was discarded. */
  private launcherNotice(params: Params, gripper: string, sessions: readonly Session[]): string {
    let notice = params.discarded ? "Session discarded." : "";
    const saved = params.saved;
    const done = saved && this.store.sidesOf(gripper).includes(saved) ? sessions.filter((s) => s.gripper === gripper && s.side === saved) : [];
    if (done.length) {
      const last = done[done.length - 1];
      const name = 1 <= last.session_number && last.session_number <= ZONES.length ? ZONES[last.session_number - 1].title : "Session";
      const holds = last.rep_times ? last.rep_times.replaceAll(",", ", ") : shortText(duration(last));
      notice = `Saved · ${handLabel(saved)} · ${name} · ${holds} s`;
    }
    return notice;
  }

  /** The retry advice after a rejected burn-in hold, and the load to retry with (display unit, one decimal). The
   *  learned exponent everywhere. */
  private retryAdvice(attempt: Attempt | null, unit: string, nowS: number, exponent: number): [string, string] {
    if (!attempt) return ["", ""];
    const [at, weight, hold] = attempt;
    const load = retryLoad(weight, hold, exponent) / (unit === "kg" ? LB_PER_KG : 1);
    const wait = at + RETRY_REST > nowS ? `Rest until ${clockText((at + RETRY_REST) * 1000)}, then retry` : "Retry";
    return [`That hold lasted ${shortText(hold)} s, outside ${HOLD_WINDOW[0]}–${HOLD_WINDOW[1]} s, so it did not count. ` +
            `${wait} at about ${fixedText(load, 1)} ${unit}.`, fixedText(load, 1)];
  }

  private hand(line: Session[], gripper: string, side: string, unit: string, today: string, curve: boolean, nowMs: number,
               exponent: number): Hand {
    const attempt = this.store.pendingAttempt(gripper, side, line);
    const [advice, value] = this.retryAdvice(attempt, unit, nowMs / 1000, exponent);
    const learning = progress(line);
    if (!learning.sessions) {
      return { kind: "first", side, label: handLabel(side), retry: advice, unit, gripper, wheelMax: unit === "kg" ? 60 : 130,
               value: shortText(roundEven(Number(value || (unit === "kg" ? 10 : 20)) * 2) / 2) };
    }
    const preceding = previousTrainingDays(line, today);
    const { counts, allowed } = zoneChoices(line);
    const focus = recommendedZone(counts, allowed);
    const alreadyRun = curve && line.some((s) => s.mode === "curve_fresh" && trainingDay(s.date_time) === today);
    const resting = alreadyRun || preceding.length >= 5;
    const status: StatusLine[] = [];
    if (!learning.done) {
      status.push({ kind: "small", text: `Curve building · ${Math.min(learning.sessions, ONBOARDING_SESSIONS)} of ${ONBOARDING_SESSIONS} sessions, at least ${PER_ZONE} per zone` });
    }
    if (!resting && allowed.length < ZONES.length) status.push({ kind: "small", text: "Pick an available zone to keep two sessions per zone." });
    if (advice) status.push({ kind: "retry", text: advice });
    if (alreadyRun) status.push({ kind: "small", text: "Run logged today" });
    if (preceding.length >= 5) {
      const opens = addDays(preceding[preceding.length - 5], 7);
      status.push({ kind: "small", text: `Trained on ${preceding.length} of the previous six days. Opens ${dayText(opens)}.` });
    }
    return { kind: "ring", side, label: handLabel(side), ticks: sessionsOnDay(line, today), status,
             svg: ringSvg({ gripper, side, unit, counts, allowed, focus, resting, curve }) };
  }

  // ---- the session page -----------------------------------------------------------------------------------------

  private train(params: Params): Page {
    if (this.curveRunning()) return { kind: "curve-resume" };
    const { gripper, side, unit, zone, sessions } = this.select(params);
    const today = this.today();
    const series = this.line(gripper, side);
    const done = sessionsOnDay(series, today);
    if (done && !this.workout && params.extra !== "1") {
      return { kind: "trained-today", gripper, side, zone, zoneTitle: ZONES[zoneOf(zone)].title, count: done,
               proceed: url("/train", { gripper, side, zone, unit, extra: "1" }), back: url("/launcher", { gripper, unit }) + "#launch-pad" };
    }
    if (this.workout) return { kind: "run", workout: this.workout, cues: this.cues() };
    // Nuclear mode is the Launcher switch, for a hand past its burn-in.
    const useNuclear = this.store.nuclear(today, this.clock()).active && onboardingEnd(series) !== null;
    const p = this.prescribe(params, gripper, side, unit, zone, sessions, useNuclear, today);
    return this.setupPage(gripper, side, unit, p, useNuclear ? today : "", params.notice === "short" ? SHORT_NOTICE : "", !!done);
  }

  cues(): string[] {
    return Object.entries(this.store.cues()).filter(([, on]) => on).map(([cue]) => cue);
  }

  /** The prescription for a hand: the fit, the balance lock and the chosen zone, and the setup (load, reps, rest, rep
   *  targets), with manual values in a preview and the retry load after a rejected burn-in hold. */
  prescribe(params: Params, gripper: string, side: string, unit: string, zone: string, sessions: readonly Session[],
            useNuclear: boolean, today: string) {
    const series = sessions.filter((s) => s.gripper === gripper && s.side === side);
    const sick = this.store.sickDays(today).active && onboardingEnd(series) !== null;
    const { counts, allowed } = zoneChoices(series);
    if (!this.workout && (params.zone === undefined || !allowed.includes(zone))) zone = recommendedZone(counts, allowed);
    const fit = this.fitter.fit(series) ?? onboardingFit(series);
    const preview = params.preview === "1" && !this.workout;
    let [load, reps, rest]: (number | null)[] = preview ? manualValues(params, REST_FLOOR) : [null, null, null];
    const anchors = preview ? manualAnchors(params) : null;
    const attempt = this.store.pendingAttempt(gripper, side, series);
    if (attempt && load === null && !this.workout) {
      // After a rejected burn-in hold the session opens at the adjusted retry load.
      load = roundTo(retryLoad(attempt[1], attempt[2], retryExponent(sessions)) / (unit === "kg" ? LB_PER_KG : 1), 1);
    }
    let setup = forSession(fit, zone, unit, { load, reps, rest, learned: localAnchors(series, zone, zoneAnchors(zone)), anchors });
    const retrying = !!attempt && !this.workout;
    let goals: Goals | null;
    [setup, goals] = this.localTargets(setup, series, fit, gripper, side, zone, unit, useNuclear, !preview && !retrying);
    return { series, sick, zone, fit, preview, setup, goals };
  }

  /** The first-hold target becomes the Expected time and the follow-ups come from it; in Nuclear mode both use
   *  Nuclear mode's learned factors. With `adjustable` (a prescribed load, not a chosen one) the load is the step whose
   *  Expected time comes closest to the zone's target time, never beyond 240 s; the burn-in curve prescribes when it
   *  gets closer. A load the fit cannot predict keeps the regular targets. */
  localTargets(setup: TimerSetup, series: readonly Session[], fit: Fit | null, gripper: string, side: string, zone: string,
               unit: string, nuclear: boolean, adjustable = false): [TimerSetup, Goals | null] {
    if (!fit || !setup.load) return [setup, null];
    const number = zoneOf(zone) + 1;
    let fractions = setup.fractions;
    let firstFactor = 1;
    if (nuclear) {
      const everything = this.store.sessions();
      const lines = new Map<string, Session[]>();
      for (const s of everything) lines.set(sideOf(s), [...(lines.get(sideOf(s)) ?? []), s]);
      const regular = new Map<string, number[]>();
      const fractionsFor = (s: Session) => {
        const slug = 1 <= s.session_number && s.session_number <= ZONES.length ? ZONES[s.session_number - 1].slug : zone;
        const key = `${sideOf(s)}\u0000${slug}\u0000${s.reps}`;
        if (!regular.has(key)) regular.set(key, repFractions(localAnchors(lines.get(sideOf(s))!, slug, zoneAnchors(slug)), s.reps));
        return regular.get(key)!;
      };
      const factors = nuclearFactors(everything, this.fitter, setup.reps, fractionsFor);
      firstFactor = factors[0];
      const n = Math.min(fractions.length, factors.length); // zip(fractions[1:], factors[1:])
      fractions = [1, ...fractions.slice(1, n).map((f, i) => f * factors[i + 1])];
    }
    // Half the recent form (the full form put the first hold 5–16% above Grip Gains' targets; the user wants at most 2–5%).
    const form = FORM_WEIGHT * recentForm(this.fitter, series);
    let load = setup.load;
    const scale = unit === "kg" ? LB_PER_KG : 1;
    if (adjustable) {
      const nominal = TIMER_SECONDS[number - 1];
      const step = setup.fineLoads ? FINE_LOAD_STEP[unit] : 0.5;
      const best = (curve: Fit): [number, number] | null => {
        let choice: [number, number] | null = null;
        for (let k = 1; k <= Math.floor(4 * setup.load! / step + 1e-9); k++) {
          const candidate = roundTo(k * step, 1);
          const hold = curve.historyHold(candidate * scale);
          if (hold && hold > 0) {
            const expected = hold * (1 + form) * firstFactor;
            const option: [number, number] = [Math.abs(expected - nominal), candidate];
            if (expected <= HOLD_LIMIT && (choice === null || option[0] < choice[0] || (option[0] === choice[0] && option[1] < choice[1]))) choice = option;
          }
        }
        return choice;
      };
      let choice = best(fit);
      if (choice === null || choice[0] > 0.25 * nominal) {
        const bridge = onboardingFit(series);
        const alternative = bridge ? best(bridge) : null;
        if (alternative && (choice === null || alternative[0] < choice[0])) {
          fit = bridge;
          choice = alternative;
        }
      }
      if (choice) load = choice[1];
    }
    if (!fit!.historyHold(load * scale)) return [{ ...setup, load }, null]; // the fit cannot predict this load
    const goals = sessionGoals(this.fitter, series, fit!, load * scale, number, side, gripper, unit, firstFactor, form);
    // Never under the zone's window (Grip Gains prescribes no Power hold under 30 s).
    goals.expected = Math.max(goals.expected, WINDOWS[number - 1][0]);
    return [{ ...setup, load, targets: [goals.expected, ...followUp(goals.expected, fractions)], fractions }, goals];
  }

  /** The live forecast while Advanced settings change (GET /train/forecast): the query's load, reps, rest and
   *  coefficients; Nuclear mode as the session would use it (for a hand past its burn-in). */
  forecast(query: Params): Forecast {
    const params = this.withUnit(query);
    const { gripper, side, unit, zone, sessions } = this.select(params);
    const today = this.today();
    const useNuclear = this.store.nuclear(today, this.clock()).active && onboardingEnd(this.line(gripper, side)) !== null;
    const p = this.prescribe({ ...params, preview: "1" }, gripper, side, unit, zone, sessions, useNuclear, today);
    return forecastBlock(p.setup, zoneOf(p.zone), unit, p.goals);
  }

  private setupPage(gripper: string, side: string, unit: string, p: ReturnType<App["prescribe"]>, offer: string, notice: string,
                    extra: boolean): SetupPage {
    const { setup } = p;
    const i = zoneOf(p.zone);
    let load = setup.load || 0;
    // The load moves in 0.5 steps; "Allow fractional increments" refines that. A prescribed load off the coarse grid
    // opens with the fine steps on, so the box accepts it.
    const fineStep = FINE_LOAD_STEP[unit];
    const fineGrid = Math.abs(load / fineStep - roundEven(load / fineStep)) < 1e-9;
    const fine = (setup.fineLoads && fineGrid) || Math.abs(load / 0.5 - roundEven(load / 0.5)) > 1e-9;
    if (fine) load = roundEven(load / fineStep) * fineStep;
    const { bounds } = anchorBounds(setup.anchors);
    const keys = ["power", "anaerobic", "aerobic"] as const;
    const labels = ["Power coefficient", "Power-endurance coefficient", "Endurance coefficient"];
    const notes = ["Rep 2 target as a fraction of the first rep", "Rep 4 target as a fraction of the first rep",
                   "The level later reps settle at, as a fraction of the first rep"];
    return {
      kind: "setup", gripper, side, unit, zone: p.zone, zoneTitle: ZONES[i].title, notice, nuclearOffer: offer,
      // A Sick Day session of one rep is a Sick Day session too.
      chips: { sick: p.sick, nuclear: !!offer, extra },
      forecast: forecastBlock(setup, i, unit, p.goals),
      load: { value: setup.load ? shortText(load) : "", step: shortText(fine ? fineStep : 0.5), fine, fineStep: shortText(fineStep),
              wheelMax: shortText(Math.max(2 * load, unit === "kg" ? 40 : 90)) },
      sliders: [
        slider("reps", "Reps", 1, Math.max(10, setup.reps), 1, setup.reps, 0, ""),
        slider("rest", "Rest between reps", REST_FLOOR, REST_MAX, 5, setup.rest, 0, " s"),
        ...keys.map((key, k) => slider(key, labels[k], bounds[key][0], bounds[key][1], 0.01, setup.anchors[k], 2, "", key, notes[k])),
      ],
    };
  }

  // ---- the recap -------------------------------------------------------------------------------------------------

  private done(params: Params): DonePage {
    const unit = params.unit === "lb" ? "lb" : "kg";
    const workout = this.store.workout(Number(params.id ?? "0") || 0);
    const session = workout.holds[0].session;
    let forecast = (params.forecast ?? "").split(",").filter((t) => /^\d+$/.test(t)).map(Number);
    const ids = new Set(workout.holds.map((h) => h.session));
    const line = this.line(session.gripper, session.side);
    const changes = curveChanges(curveValues(this.fitter, line.filter((s) => !ids.has(s)), unit), curveValues(this.fitter, line, unit), unit);
    const holds = session.rep_times ? session.rep_times.split(",").map(Number) : [duration(session)];
    const probe = session.mode === "probe";
    if (probe) forecast = forecast.slice(0, 1); // a probe is its single hold
    const reps = Math.max(forecast.length, holds.length);
    const zone = ZONES[1 <= session.session_number && session.session_number <= ZONES.length ? session.session_number - 1 : 2];
    const rows = Array.from({ length: reps }, (_, i) => {
      const planned = forecast[i] ?? null, hold = holds[i] ?? null;
      const both = planned !== null && hold !== null;
      return { rep: i + 1, planned: planned !== null ? `${planned} s` : "—", hit: hold !== null ? `${shortText(hold)} s` : "—",
               difference: both ? `${hold - planned >= 0 ? "+" : ""}${shortText(hold - planned)} s` : "",
               css: both ? (hold >= planned ? "over" : "under") : "" };
    });
    return {
      kind: "done", id: workout.id, changes, zone: zone.slug, zoneTitle: zone.title, probe, gripper: session.gripper, side: session.side,
      title: probe ? "Damage probe saved" : session.mode === "early_stop" ? "Session ended early"
        : session.mode === "extra" ? "Extra session saved" : "Session saved",
      detail: `${fmtLoad(session.weight, unit)} · ${holds.length} rep${holds.length === 1 ? "" : "s"}`,
      chart: repChart(reps, forecast, holds, "Session recap", { zone: zoneOf(zone.slug) + 1, legend: true, fromFirst: true, phone: true }),
      rows, confirm: params.confirm === "discard",
      here: url("/train/done", { id: workout.id, forecast: forecast.join(","), unit }),
      save: url("/launcher", { gripper: session.gripper, unit, saved: session.side }) + "#launch-pad",
    };
  }

  // ---- actions ---------------------------------------------------------------------------------------------------

  /** An action (a form sent by a page): changes the state and returns the address to show next; a refused
   *  action changes nothing. */
  post(path: string, params: Params): string {
    const saved = this.store.checkpoint();
    try {
      return this.act(path, params);
    } catch (error) {
      this.store.rollback(saved);
      throw error;
    }
  }

  private act(path: string, params: Params): string {
    this.physical.closePast(this.today());
    if (path === "/curve/settings" || path === "/curve") this.needCurve();
    if (path === "/curve/settings") {
      const today = this.today();
      if (params.enabled === "1" && (this.store.sickDays(today).active || this.store.nuclear(today, this.clock()).active)) {
        throw new Error("Switch Sick Day and Nuclear mode off before Curve convolution.");
      }
      this.store.configureCurve(params);
      return "/launcher#launch-pad";
    }
    if (path === "/curve") {
      const wall = this.clock() / 1000;
      return this.curve.act(params, wall - tapDelay(params, wall), this.workout !== null);
    }
    if (path === "/sessions/import") {
      if (params.file === undefined) throw new Error("Choose a CSV file to upload");
      const { added, skipped } = this.store.importCsv(params.file, new Date(this.clock()));
      return `/settings?imported=${added}&skipped=${skipped}#sessions`;
    }
    if (path === "/settings/delete-gripper") {
      const key = this.checkDeletion(params);
      return url("/settings", { deleted: key, count: this.store.deleteDevice(key) }) + "#danger";
    }
    if (path === "/settings/stop-habit") {
      this.habits.stop(Number(params.id ?? "0") || 0);
      return "/settings?danger=1#danger";
    }
    if (path === "/habits") {
      this.habits.update(params, this.today());
      return url("/launcher", { gripper: params.gripper ?? "" }) + "#habits";
    }
    if (WEIGHIN && path === "/weighin") {
      if (!this.weighInShown) throw new Error("This route is unavailable");
      return this.weighin!.save(params, this.clock());
    }
    if (path === "/physical") return this.physical.save(params, this.today(), localIso(this.clock()));
    if (path === "/climbing/log") return this.activity.save(params, this.today(), this.clock());
    if (path === "/climbing/delete") return this.activity.delete(params);
    if ((path === "/sick-day" || path === "/nuclear") && params.enabled === "1" && this.curveSupported && this.store.curveEnabled()) {
      throw new Error("Switch Curve convolution off first: it does not combine with Sick Day or Nuclear mode.");
    }
    if (path === "/sick-day" || path === "/nuclear") {
      const name = path === "/sick-day" ? "Sick Day" : "Nuclear mode";
      if (params.enabled === undefined) throw new Error("'enabled'");
      if (params.enabled !== "0" && params.enabled !== "1") throw new Error(`Choose On or Off for ${name}.`);
      if (path === "/sick-day") this.store.setSickDay(params.enabled === "1");
      else this.store.setNuclear(params.enabled === "1", this.today(), this.clock());
      return "/launcher#launch-pad";
    }
    if (path === "/session/edit" || path === "/session/delete") return manageSession(this.store, path, params, this.clock(), this.curveRunning());
    if (path === "/train/discard") {
      if (params.id === undefined) throw new Error("'id'");
      const workout = this.store.workout(Number(params.id) || 0);
      this.store.deleteWorkout(workout);
      return url("/launcher", { gripper: workout.holds[0].session.gripper, discarded: 1 }) + "#launch-pad";
    }
    if (path === "/devices") {
      if (params.action === "muscle") {
        if (params.name === undefined) throw new Error("'name'");
        this.store.setMuscle(params.name, params.muscle ?? "");
        return url("/settings", { gripper: params.name }) + "#sessions";
      }
      if (params.action === "remove") {
        if (params.name === undefined) throw new Error("'name'");
        this.store.removeDevice(params.name);
        return "/launcher#gripper";
      }
      if (params.name === undefined) throw new Error("'name'");
      return url("/launcher", { gripper: this.store.addDevice(params.name, params.hands === "both") }) + "#gripper";
    }
    if (path !== "/timer") throw new Error("This route is unavailable");
    return this.timer(params);
  }

  /** The session's state machine (POST /timer). */
  private timer(params: Params): string {
    const action = params.action;
    if (action === undefined) throw new Error("'action'");
    const wall = this.clock() / 1000;
    const now = wall - tapDelay(params, wall); // the moment of the tap
    let workout = this.workout;
    let saved = 0;
    if (action === "start" || action === "preview") {
      if (workout !== null || this.curveRunning()) throw new Error("A session is already running");
      const { gripper, side, unit, zone, sessions } = this.select(params);
      if (!gripper) throw new Error("Add a device with the + tile first.");
      const series = sessions.filter((s) => s.gripper === gripper && s.side === side);
      const [load, reps, rest] = manualValues(params, REST_FLOOR);
      const day = this.today();
      const ready = onboardingEnd(series) !== null; // Sick Day and Nuclear mode need the hand past its burn-in
      const sick = this.store.sickDays(day).active && ready; // one rep too
      const nuclear = params.nuclear === day && ready; // the page's offer: the mode as the page showed it
      if (!zoneChoices(series).allowed.includes(zone)) throw new Error(BALANCE_MESSAGE);
      if (action === "preview") {
        return url("/train", { gripper, side, unit, zone, preview: "1", load: floatText(load), reps, rest });
      }
      const fit = this.fitter.fit(series) ?? onboardingFit(series);
      let setup = forSession(fit, zone, unit, { load, reps, rest, learned: localAnchors(series, zone, zoneAnchors(zone)), anchors: manualAnchors(params) });
      let goals: Goals | null;
      [setup, goals] = this.localTargets(setup, series, fit, gripper, side, zone, unit, nuclear);
      workout = {
        gripper, side, unit, zone, reps, rest, load: unit === "kg" ? Math.floor(load * LB_PER_KG * 100 + 0.5) / 100 : load,
        nuclear, sick_day: sick ? day : null, holds: [], ready: now + PREPARATION, nonce: ++this.nonces, paused: null,
        targets: setup.targets, fractions: setup.fractions, goals,
        extra: sessionsOnDay(series, day) > 0, // a hand that already trained today does an extra session
        probe_open: deviceUnlockCount(sessions, gripper, this.store.sidesOf(gripper)) >= DEVICE_UNLOCKS.probe, last: wall,
      };
      this.workout = workout;
    } else if (workout !== null && String(workout.nonce) === params.nonce) {
      workout.last = wall;
      if (action === "cancel") {
        this.workout = null;
      } else if (action === "continue" && workout.probe_warning) {
        Object.assign(workout, { probe_warning: false, paused: null, ready: Math.max(now, workout.ready), nonce: ++this.nonces });
      } else if (action === "pause" && workout.paused === null) {
        Object.assign(workout, { paused: now, nonce: ++this.nonces });
      } else if (action === "resume" && workout.paused !== null) {
        Object.assign(workout, { ready: workout.ready + now - workout.paused, paused: null, nonce: ++this.nonces });
      } else if (action === "finish" && workout.holds.length) {
        saved = this.saveWorkout(workout, workout.holds);
      } else if (action === "probe" && workout.holds.length === 1 && workout.probe_open) {
        saved = this.saveWorkout(workout, workout.holds, true);
      } else if (action === "probe") {
        throw new Error("A damage probe is saved after the first hold, once the device reaches 30 post-burn-in sessions.");
      } else if (action === "fail" && workout.paused === null && now >= workout.ready) {
        const held = Math.max(1, Math.trunc(now - workout.ready));
        if (!workout.holds.length) {
          // The first hold decides validity: in the burn-in it must land in 20–240 s (else rest 15 minutes and retry at
          // an adjusted load), in training at least 20 s. Either way the session is aborted without saving.
          const learning = !progress(this.line(workout.gripper, workout.side)).done;
          if (held < (learning ? HOLD_WINDOW[0] : TRAINING_MINIMUM) || (learning && held > HOLD_WINDOW[1])) {
            this.workout = null;
            if (learning) {
              this.store.saveAttempt(workout.gripper, workout.side, wall, workout.load, held);
              return url("/launcher", { gripper: workout.gripper }) + "#launch-pad";
            }
            return url("/train", { gripper: workout.gripper, side: workout.side, unit: workout.unit, zone: workout.zone, notice: "short" });
          }
        }
        const holds = [...workout.holds, held];
        if (holds.length === workout.reps) {
          saved = this.saveWorkout(workout, holds);
          workout.holds = holds;
        } else {
          if (holds.length === 1) {
            workout.targets = [workout.targets[0], ...followUp(held, workout.fractions)];
          } else {
            const shortfall = Math.max(0, workout.targets[holds.length - 1] - held);
            workout.targets = [...workout.targets.slice(0, holds.length), ...workout.targets.slice(holds.length).map((t) => Math.max(1, t - shortfall))];
          }
          Object.assign(workout, { holds, ready: now + workout.rest, nonce: ++this.nonces });
          const growth = workout.goals?.growth;
          if (holds.length === 1 && workout.probe_open && !workout.extra && growth && 100 * held < 95 * growth) {
            Object.assign(workout, { probe_warning: true, paused: now });
          }
        }
      }
    }
    if (workout === null) return "/launcher#launch-pad";
    if (this.workout === null) {
      // A saved session opens its recap; an aborted one returns to the Launcher.
      if (saved) return url("/train/done", { id: saved, forecast: workout.targets.join(",") });
      return url("/launcher", { gripper: workout.gripper }) + "#launch-pad";
    }
    return url("/train", { gripper: workout.gripper, side: workout.side, unit: workout.unit, zone: workout.zone });
  }

  /** Save the run as a session; `probe` saves its single hold as a damage probe. Returns the record id. */
  private saveWorkout(workout: Workout, holds: number[], probe = false): number {
    let mode = holds.length === workout.reps ? "normal" : "early_stop";
    if (workout.extra) mode = "extra"; // the hand already trained today: saved, but out of the curve and the graphs
    else if (probe) mode = "probe";
    else if (workout.sick_day) mode = "sick_day"; // a one-rep session on a Sick Day too
    else if (workout.reps === 1 && workout.probe_open) mode = "probe"; // one maximal hold
    else if (workout.nuclear) mode = "nuclear";
    const record = this.store.save({
      session_number: zoneIndex(holds[0]) + 1, date_time: storedAt(this.clock()), side: workout.side, gripper: workout.gripper,
      reps: holds.length, rest: workout.rest, weight: workout.load, max_hold: Math.max(...holds), rep1: holds[0], mode,
      rep_times: holds.map(secondsText).join(","), run_id: "",
    }, workout.sick_day);
    this.workout = null;
    return record;
  }

  /** Ahead of a tap on the Launcher: the work a hand's session page needs that takes longest (its history, one fit per
   *  session), a slice at a time while `stop()` allows. Returns whether everything is ready. */
  warm(gripper: string, stop: () => boolean): boolean {
    const sides = this.store.sidesOf(gripper);
    for (const side of sides) {
      if (!this.fitter.warm(this.line(gripper, side), stop)) return false;
    }
    // Then each hand's prescription for its recommended zone (its goals refit the curve dozens of times; the fits are
    // kept), one hand per idle moment.
    const unit = this.store.preference("unit_lb") ? "lb" : "kg";
    const today = this.today();
    for (const side of sides) {
      const key = `${gripper}\u0000${side}\u0000${unit}\u0000${this.store.sessions().length}`;
      if (this.warmed.has(key)) continue;
      this.warmed.add(key);
      try {
        const series = this.line(gripper, side);
        const nuclear = this.store.nuclear(today, this.clock()).active && onboardingEnd(series) !== null;
        this.prescribe({ gripper, side, unit }, gripper, side, unit, "strength", this.store.sessions(), nuclear, today);
      } catch { /* nothing to prepare */ }
      if (stop()) return false;
    }
    // Then every other hand's history (the Recap's gauge ranks every device), and this device's Recap.
    for (const device of this.store.deviceNames()) {
      for (const side of this.store.sidesOf(device)) {
        if (!this.fitter.warm(this.line(device, side), stop)) return false;
      }
    }
    if (stop()) return false;
    this.recap({ gripper, unit: this.store.preference("unit_lb") ? "lb" : "kg" });
    return true;
  }
  private warmed = new Set<string>();

  /** The running session as kept over a reload, or nothing once 10 minutes have passed since its last action. */
  restore(saved: Workout | null): void {
    if (saved && this.clock() / 1000 - saved.last <= KEEP_RUNNING_S) {
      this.workout = saved;
      this.nonces = Math.max(this.nonces, saved.nonce);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Helpers shared by the pages.

export const fmtLoad = (load: number | null, unit: string): string =>
  load === null ? "—" : `${fixedText(load / (unit === "kg" ? LB_PER_KG : 1), 1)} ${unit}`;

function slider(name: string, label: string, lo: number, hi: number, step: number, value: number, decimals: number, suffix: string,
                css = "", note = ""): Slider {
  return { name, label, decimals, suffix, css, note, step: shortText(step), value: fixedText(value, decimals),
           min: shortText(decimals ? Math.floor(lo * 100) / 100 : lo), max: shortText(decimals ? Math.floor(hi * 100) / 100 : hi) };
}

const goalValues = (goals: Goals | null): Goal[] =>
  goals ? GOALS.filter(([key]) => goals[key]).map(([key, label, css]) => [label, goals[key]!, css]) : [];

/** The goals drawn at rep 1: Expected is the forecast's own first point. */
export const goalPoints = (goals: Goals | null): Goal[] => goalValues(goals).filter(([, , css]) => css !== "goal-expected");

/** The set at a glance: what each rep held against its target ("–" until done); the current rep outlined. */
export function repGrid(reps: number, targets: readonly number[], holds: readonly number[], current: number | null = null): RepCell[] {
  return Array.from({ length: reps }, (_, k) => {
    const target = k < targets.length ? shortText(targets[k]) : "–";
    let state = "", held = "–";
    if (k < holds.length) {
      state = k < targets.length && holds[k] >= targets[k] ? "done reached" : "done short";
      held = shortText(holds[k]);
    } else if (k === current) {
      state = "now";
    }
    return { state, label: `Rep ${k + 1}`, held, target };
  });
}

/** The forecast the setup redraws as settings change: first-hold target, goals, summary, chart, rep grid, and each
 *  coefficient's bounds and clamped value for the sliders. */
export function forecastBlock(setup: TimerSetup, zone: number, unit: string, goals: Goals | null): Forecast {
  const total = setup.targets.reduce((a, b) => a + b, 0) + (setup.targets.length - 1) * setup.rest;
  const { bounds } = anchorBounds(setup.anchors);
  const keys = ["power", "anaerobic", "aerobic"] as const;
  return {
    first: setup.targets[0], goals: goalPoints(goals), // no Expected chip: it is the first-hold target above it
    load: setup.load ? `${shortText(setup.load)} ${unit}` : "", detail: `${setup.reps} rep${setup.reps === 1 ? "" : "s"} · ${setup.rest} s rest`,
    total: `Tot. ${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`,
    chart: repChart(setup.reps, setup.targets, [], "Repetition times", { zone: zone + 1, goals: goalPoints(goals), phone: true }),
    grid: repGrid(setup.reps, setup.targets, []),
    marks: keys.map((key, i) => ({ key, min: fixedText(Math.floor(bounds[key][0] * 100) / 100, 2), max: fixedText(Math.floor(bounds[key][1] * 100) / 100, 2),
                                   value: fixedText(setup.anchors[i], 2) })),
  };
}

const CHANGES = [["cmf", "Sustained max force", 1], ["ceiling", "Cruise endurance load", 1], ["capacity", "Integrated performance", 0]] as const;
type Values = Record<(typeof CHANGES)[number][0], number | null>;

/** A hand's Sustained max force, Cruise endurance load and Integrated performance in the display unit, as the Recap
 *  shows them (the first two after the burn-in, the capacity from 15 counted sessions). */
export function curveValues(fitter: Fitter, line: readonly Session[], unit: string): Values {
  const fit = fitter.fit(line);
  const counted = line.filter(eligible).length;
  const scale = unit === "kg" ? LB_PER_KG : 1;
  const ready = onboardingEnd(line) !== null;
  const ceiling = fit?.ceiling ?? null;
  return { cmf: fit && ready ? fit.cmf / scale : null, ceiling: fit && ready && ceiling ? ceiling / scale : null,
           capacity: fit && counted >= CAPACITY_START ? fit.capacity / scale : null };
}

/** After a session: each value from before the session to now, and the change (+0.2, -0.1, +0). */
export function curveChanges(before: Values, after: Values, unit: string): Change[] {
  return CHANGES.map(([key, name, decimals]) => {
    const units = key === "capacity" ? `${unit}·s` : unit;
    const a = before[key], b = after[key];
    if (b === null) return { name, units, from: null, to: null, delta: "", css: "same" };
    const change = a !== null ? roundTo(b, decimals) - roundTo(a, decimals) : null;
    const same = change === null || Math.abs(change) < 0.5 * 10 ** -decimals;
    return { name, units, from: a !== null ? withCommas(a, decimals) : "", to: withCommas(b, decimals),
             delta: same ? "+0" : withCommas(change!, decimals, true), css: same ? "same" : change! > 0 ? "up" : "down" };
  });
}

/** The rolling number's cells: each digit a column 0–9 moved from the old digit to the new one, aligned from the
 *  right; other characters stay. */
export function rollCells(from: string, to: string): { digit: boolean; from: number; to: string }[] {
  const old = from.slice(-to.length).padStart(to.length, " ");
  return [...to].map((after, i) => ({ digit: /\d/.test(after), from: /\d/.test(old[i]) ? Number(old[i]) : 0, to: after }));
}

export { escapeHtml, title, handLabel, ZONES, RETRY_EXPONENT, dayText };
export type { Anchors };

/** The local wall-clock time of a moment, "YYYY-MM-DDTHH:MM:SS". */
function localIso(ms: number): string {
  const d = new Date(ms), pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** The views of Training for climbing, in swipe order, as HTML. */
export function viewSwitch(active: string, gripper: string, unit: string): string {
  const views = [["launch", "/launcher", "Launcher", "left"], ["metrics", "/metrics", "Recap", "right"], ["climb", "/climbing", "Activity log", "left"]];
  return `<nav class="training-switch"${active !== "launch" ? " data-auto-hide" : ""} aria-label="Training view">` + views.map(([key, path, label, side]) =>
    `<a class="${side}" data-swap href="${escapeHtml(url(path, { gripper, unit }))}"${key === active ? ' aria-current="page"' : ""}><span class="visually-hidden">${label}</span></a>`).join("") + "</nav>";
}
