// WeighIn's page and its forms, drawn as HTML in OpenGrip's panels: the daily log, calorie budget, food, feeding
// window, activity, history, trends, macros, streaks, settings and profile, all for one chosen date. Every form posts
// to /weighin with its date; a refused input comes back as a notice above the page and saves nothing.
import { addDays, clockText, localDate } from "../data/days";
import { withCommas, fixedText, shortText, roundEven } from "../data/format";
import type { Store } from "../data/store";
import { strftime } from "../physical/pages";
import { escapeHtml as escape, url } from "../ui/html";
import { feedingClock, feedingHistory, feedingPlot, hhmm, macroPlot, metric, trendPlots } from "./charts";
import {
  ACTIVITIES, activityBurn, clock, InputError, LB_PER_KG, MACRO_KEYS, minute, nocase, PRESETS, readDay, timely, value,
  WeighInData, whole, type Custom, type DayTotal, type Food, type Form, type Label,
} from "./data";
import {
  bmr, boundTarget, classifyPhase, FEEDBACK_WINDOW, goalEnergyComponents, history,
  MIN_TRACKED_DAYS, STEP_KCAL, tdee, type Estimate, type Profile,
} from "./model";

const SURPLUSES = [-1000, -500, -300, -100, 0, 100, 300, 500];
const num = (v: number | null | undefined, d = 0) => (v === null || v === undefined ? "—" : withCommas(v, d));
const hidden = (name: string, v: unknown) => `<input type="hidden" name="${name}" value="${escape(String(v))}">`;
const field = (key: string, label: string, current: unknown = "", kind = "number", attrs = "") =>
  `<label>${escape(label)}<input type="${kind}" name="${key}" value="${escape(String(current))}" ${attrs}></label>`;
function select(key: string, label: string, options: [string, string][], current: string): string {
  const items = options.map(([v, text]) => `<option value="${escape(v)}"${v === current ? " selected" : ""}>${escape(text)}</option>`).join("");
  return `<label>${escape(label)}<select name="${key}">${items}</select></label>`;
}
const button = (label: string, attrs = 'class="rect"') => `<button type="submit" ${attrs}>${escape(label)}</button>`;
const secondary = (label: string, attrs = "") => button(label, `class="rect secondary" ${attrs}`);
const quiet = (label: string) => button(label, 'class="rect secondary wi-quiet"');
const metrics = (items: [string, string][]) => `<div class="metrics wi-metrics">${items.map(([l, v]) => metric(l, escape(v))).join("")}</div>`;
const median = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const bisectLeft = (list: string[], x: string) => { let i = 0; while (i < list.length && list[i] < x) i++; return i; };
const bisectRight = (list: string[], x: string) => { let i = 0; while (i < list.length && list[i] <= x) i++; return i; };
const EMPTY: DayTotal = { day: "", weight: null, weight_recorded: null, estimate: null, fasted: false, steps: 0, intake: null,
  protein: null, carbs: null, fat: null, sugar: null, alcohol: null, active: 0, climbing: 0, misc: 0 };

export class WeighIn {
  readonly data: WeighInData;
  private checked = false;

  constructor(private store: Store) {
    this.data = new WeighInData(store);
  }

  /** kg or lb: the app's choice (Settings → General → Units). */
  private units(): string { return this.store.preference("unit_lb") ? "lb" : "kg"; }

  /** The page for a query at a moment (ms since the epoch). */
  page(query: Form, nowMs: number): { title: string; body: string } {
    const today = localDate(nowMs);
    if (!this.checked) this.data.recordMilestone(this.data.profile(), today); // diaries reaching 100 days before the milestone was kept
    this.checked = true;
    return { title: "Daily log", body: new View(this.data, query, nowMs, this.units()).page() };
  }

  /** Settings → WeighIn (the user, 8 December 2026): height, sex and goal weight, nothing else. The weight itself is
   *  entered each day on the WeighIn page. */
  settings(today: string, error = ""): string {
    const p = this.data.profile();
    const units = this.units();
    const factor = units === "lb" ? LB_PER_KG : 1;
    const [heightUnit, heightFactor] = units === "lb" ? ["in", 2.54] : ["cm", 1];
    const fields = hidden("day", today) + hidden("section", "settings") + hidden("action", "profile")
      + field("height", `Height (${heightUnit})`, fixedText(p.height_cm / heightFactor, 1), "number", 'step="0.1" required')
      + select("sex", "Sex", [["female", "Female"], ["male", "Male"]], p.sex)
      + field("goal_weight", `Goal weight (${units}, optional)`, p.goal_kg !== null ? fixedText(p.goal_kg * factor, 1) : "", "number", 'step="0.1"')
      + button("Save");
    return `<article class="panel settings section" id="weighin"><div class="card-title"><h2>Body</h2></div>`
      + (error ? `<p class="error" role="alert">${escape(error)}</p>` : "")
      + `<form method="post" action="/weighin" class="wi-form wi-row">${fields}</form></article>`;
  }

  /** Today's two live clocks (feeding window, since the last bite), redrawn each minute without touching the forms. */
  clocks(nowMs: number): Record<string, string> {
    const profile = this.data.profile();
    const today = localDate(nowMs), now = minute(clockText(nowMs));
    if (this.data.firstWeighIn() === null) return {};
    const food = this.data.food(today), previous = this.data.food(addDays(today, -1));
    const older = this.data.food().filter((f) => f.day < today).at(-1);
    return { "wi-clock-window": feedingClock("window", profile, food, now, previous),
             "wi-clock-since": feedingClock("since", profile, food, now, previous, older ? minute(older.time) - 1440 * dayGap(older.day, today) : null) };
  }

  /** A form's action; returns the address to show. */
  save(form: Form, nowMs: number): string {
    const today = localDate(nowMs);
    let section = value(form, "section", "budget");
    let detail = value(form, "detail");
    const query: Record<string, string | number> = { day: today };
    const saved = this.store.checkpoint();
    try {
      const day = readDay(value(form, "day"), today);
      query.day = day;
      const action = value(form, "action");
      const preview = value(form, "preview") === "yes";
      if (preview && action === "density") {
        section = "food";
        this.data.chosen(form);
        for (const key of ["food", "grams", "density", "q"]) query[key] = value(form, key);
        query.time = clock(value(form, "time"));
      } else if (preview && (action === "estimate_day" || action === "estimate_meal")) {
        [section, detail] = ["food", "emergency"];
        if (action === "estimate_day") query.day_estimate = whole(form, "kcal", 1, 20000);
        else {
          query.meal_estimate = whole(form, "kcal", 500, 2000);
          query.time = clock(value(form, "time"));
        }
      } else {
        section = this.data.apply(day, form, today, clockText(nowMs), this.units());
      }
    } catch (error) {
      if (!(error instanceof InputError)) throw error;
      this.store.rollback(saved);
      query.error = error.message;
    }
    if (section === "settings" && value(form, "action") === "profile") {
      return url("/settings", query.error ? { weighin_error: String(query.error) } : {}) + "#weighin";
    }
    query.panel = section;
    if (detail) query.detail = detail;
    return url("/weighin", query) + "#" + encodeURIComponent(detail || section);
  }
}

const dayGap = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** One rendering: the chosen date, the saved records through today and the model's estimates (views.View). */
class View {
  private today: string;
  private day: string;
  private now: string;
  private second: number;
  private panel: string;
  private detail: string;
  private profile: Profile;
  private first: string | null;
  private factor: number;
  private totals = new Map<string, DayTotal>();
  private entries: DayTotal = EMPTY;
  private estimates: Estimate[] = [];
  private byDay = new Map<string, Estimate>();
  private estimate: Estimate | undefined;
  private food = new Map<string, Food[]>();

  constructor(private data: WeighInData, private query: Form, nowMs: number, private units: string) {
    this.today = localDate(nowMs);
    this.day = readDay(value(query, "day", this.today), this.today);
    this.now = clockText(nowMs);
    this.second = new Date(nowMs).getSeconds();
    this.panel = value(query, "panel");
    this.detail = value(query, "detail");
    this.factor = units === "lb" ? LB_PER_KG : 1;
    const settings = data.profile();
    this.first = data.firstWeighIn();
    this.profile = settings;
    if (this.first === null) return;
    // The current weight: the day's weigh-in, else the latest before it (the first one before any).
    const start = data.currentWeight(this.first)!;
    const weightOn = (day: string) => data.currentWeight(day) ?? start;
    this.profile = { ...settings, weight_kg: weightOn(this.day) };
    this.tdeeOn = (day) => tdee({ ...settings, weight_kg: weightOn(day) });
    this.totals = data.totals(this.today);
    this.entries = this.totals.get(this.day) ?? EMPTY;
    this.estimates = history(data.observations(this.totals), { ...settings, weight_kg: start }, this.today, this.tdeeOn);
    this.byDay = new Map(this.estimates.map((e) => [e.day, e]));
    this.estimate = this.byDay.get(this.day);
    for (const f of data.food()) if (f.day <= this.today) this.food.set(f.day, [...(this.food.get(f.day) ?? []), f]);
  }

  private tdeeOn: (day: string) => number = () => 0;
  private get p(): Profile { return this.profile; }
  private foodOn(day: string): Food[] { return this.food.get(day) ?? []; }

  /** A link keeping the chosen date. */
  private url(section = "budget", extra: Record<string, string> = {}): string {
    return url("/weighin", { day: this.day, panel: section, ...extra }) + "#" + encodeURIComponent(extra.detail || section);
  }

  private form(section: string, action: string, content: string, { detail = "", css = "wi-row", day = "" } = {}): string {
    const fields = hidden("day", day || this.day) + hidden("section", section) + hidden("action", action) + (detail ? hidden("detail", detail) : "");
    return `<form method="post" action="/weighin" class="wi-form ${css}">${fields}${content}</form>`;
  }

  /** A section that stays open after its own form is sent. */
  private details(key: string, title: string, content: string, opened = false): string {
    const active = key === "custom" && this.detail.startsWith("custom-entry-");
    const open = opened || active || key === this.panel || key === this.detail ? " open" : "";
    return `<details class="wi-details" id="${escape(key)}"${open}><summary>${escape(title)}</summary><div class="wi-inside">${content}</div></details>`;
  }

  private panelOf(id: string, title: string, body: string): string {
    return `<article class="panel section wi-panel" id="${id}"><h2>${escape(title)}</h2>${body}</article>`;
  }

  private datePicker(): string {
    return '<form class="wi-row wi-date" action="/weighin" method="get">'
      + field("day", "Log date", this.day, "date", `max="${this.today}" required`) + secondary("View date")
      + `<a class="button rect secondary" href="/weighin">Today</a></form>`;
  }

  private get stepBurn() { return this.entries.steps * STEP_KCAL; }
  private get activeBurn() { return activityBurn(this.entries); }
  private get base() { return this.tdeeOn(this.day) + (this.estimate?.fine_tune ?? 0); }
  private get target() { return boundTarget(this.base + this.activeBurn + this.p.surplus); }

  private overview(): string {
    const e = this.entries;
    const intake = e.intake ?? 0;
    const remaining = this.target - intake;
    const timed = e.estimate === null && !e.fasted;
    const sugar = timed ? e.sugar : null;
    const boost = this.form("activity", "step_adjust", hidden("step_adjust", 1000) + secondary("+1,000 steps"), { css: "wi-inline" });
    const quick = metrics([
      ["Intake", `${num(intake)} kcal`], ["Target", `${num(this.target)} kcal`],
      ["Protein", timed && e.protein !== null ? `${num(e.protein)} g` : "—"],
      ["Sugar energy", sugar !== null && intake ? `${fixedText(400 * sugar / intake, 0)}%` : "—"], ["Steps", num(e.steps)],
    ]);
    const meter = `<progress value="${fixedText(Math.min(intake, this.target), 3)}" max="${fixedText(this.target, 3)}" aria-label="Calories logged toward target"></progress>`;
    const window = this.day === this.today
      ? `<p>Feeding window <span id="wi-clock-window">${escape(this.liveClock("window"))}</span></p>`
      : `<p>Feeding window ${escape(feedingClock("window", this.p, this.foodOn(this.day), null))}</p>`;
    return `<article class="panel wi-panel wi-overview" id="daily"><div class="wi-overview-head"><div><p>${strftime(this.day, "%A, %d %B %Y")}</p>`
      + `<h2>Daily log</h2></div>${this.datePicker()}</div>`
      + `<div class="wi-balance${remaining >= 0 ? "" : " over"}"><strong>${num(Math.abs(remaining))}</strong><span>kcal ${remaining >= 0 ? "remaining" : "over target"}</span>`
      + "</div>"
      + `${quick}<div class="wi-progress">${meter}${boost}</div>${window}</article>`;
  }

  /** Today's live clocks: the window's state, the time since the last bite (an earlier day's when none today). */
  private liveClock(part: "window" | "since"): string {
    const now = minute(this.now);
    const previous = this.foodOn(addDays(this.day, -1));
    const older = [...this.food.values()].flat().filter((f) => f.day < this.day).at(-1);
    return feedingClock(part, this.p, this.foodOn(this.day), now, previous, older ? minute(older.time) - 1440 * dayGap(older.day, this.day) : null);
  }

  private budget(): string {
    const p = this.p, observed = this.entries.weight;
    let weight = this.form("budget", "weight", field("weight", `Scale weight (${this.units})`, observed === null ? "" : fixedText(observed * this.factor, 2), "number", 'required step="0.01"') + button("Save weight"));
    if (observed !== null && p.show_delete) weight += this.form("budget", "delete_weight", quiet("Remove weigh-in"), { css: "wi-inline" });
    let goal: string;
    if (p.goal_kg === null) goal = '<p><a href="/settings#weighin">Set a goal weight in Settings</a></p>';
    else {
      // The two compartments' energy relative to the goal: the slow mass (fat) and the fast, reversible mass
      // (glycogen, water and gut content), each in kcal; the bar splits their sizes.
      const [fat, glycogen] = goalEnergyComponents(this.estimate?.slow ?? p.weight_kg, this.estimate?.transient ?? 0, p.goal_kg);
      const need = -(fat + glycogen);
      const size = Math.abs(fat) + Math.abs(glycogen) || 1;
      const part = (cls: string, label: string, v: number) =>
        `<span class="${cls}" style="flex-grow: ${fixedText(Math.max(Math.abs(v) / size, 0.18), 3)}">${label}: ${withCommas(v, 0, true)}</span>`;
      const pace = need * p.surplus > 0 ? `<p>About ${num(Math.abs(need / p.surplus))} days at this adjustment.</p>` : "";
      goal = `<div class="wi-split" role="img" aria-label="Fat ${withCommas(fat, 0, true)} kcal, glycogen ${withCommas(glycogen, 0, true)} kcal relative to the goal">`
        + part("wi-fat", "Fat", fat) + part("wi-glycogen", "Glycogen", glycogen) + "</div>"
        + `<a class="wi-set" href="#adjustment">Set deficit</a>`
        + metrics([["Energy change to reach goal", `${withCommas(need, 0, true)} kcal`], ["Fat (long-term)", `${withCommas(fat, 0, true)} kcal`],
                   ["Glycogen (short-term)", `${withCommas(glycogen, 0, true)} kcal`]]) + pace;
    }
    const presets = SURPLUSES.map((level) => button(level ? withCommas(level, 0, true) : "0",
      `name="surplus" value="${level}" class="rect secondary${p.surplus === level ? " on" : ""}" aria-pressed="${p.surplus === level}"`)).join("");
    const slider = `<div class="wi-adjust-head"><span>Daily calorie balance</span><strong>${withCommas(p.surplus, 0)} kcal/day</strong></div>`
      + `<div class="wi-slider"><small>−3000</small><input type="range" name="surplus" min="-3000" max="500" step="10" value="${p.surplus}" `
      + `aria-label="Daily calorie balance (kcal/day)"><small>+500</small></div>`;
    const surplus = `<div id="adjustment">` + this.form("budget", "surplus", slider + button("Set adjustment"), { css: "wi-adjust" })
      + this.form("budget", "surplus", presets, { css: "wi-presets" })
      + this.details("exact-adjustment", "Enter an exact adjustment", this.form("budget", "surplus",
        field("surplus", "Adjustment (kcal/day)", p.surplus, "number", 'min="-3000" max="500" required') + button("Set adjustment"))) + "</div>";
    const intake = this.entries.intake;
    const burn = metrics([
      ["BMR", num(bmr(p))], ["TDEE", num(this.tdeeOn(this.day))], ["Step burn", num(this.stepBurn)], ["Active burn", num(this.entries.active)],
      ["Climbing burn", num(this.entries.climbing)], ["Other burn", num(this.entries.misc)], ["Total burn", num(this.tdeeOn(this.day) + this.activeBurn)],
      ["Intake", num(intake)], ["Balance vs effective burn", num(intake !== null ? intake - this.base - this.activeBurn : null)],
    ]);
    const tracked = this.estimate?.tracked_days ?? 0, weighIns = this.estimate?.weigh_ins ?? 0, fine = this.estimate?.fine_tune ?? null;
    let correction = metrics([["Intake coverage", `${tracked}/${FEEDBACK_WINDOW} days`], ["Weight coverage", `${weighIns}/${FEEDBACK_WINDOW} weigh-ins`]]);
    const e = this.estimate;
    if (e && e.mean_reported_balance !== null && e.mean_implied_balance !== null) {
      correction += metrics([["Mean logged balance", `${withCommas(e.mean_reported_balance, 1, true)} kcal/day`],
                             ["Mean trend-implied balance", `${withCommas(e.mean_implied_balance, 1, true)} kcal/day`]]);
    }
    // Confidence (this app's own rule): the share of the 21-day window with a tracked intake.
    const feedback = metrics([["Adjustment", fine !== null ? `${withCommas(fine, 0, true)} kcal/day` : tracked < MIN_TRACKED_DAYS ? `${tracked}/${MIN_TRACKED_DAYS} days` : "More weigh-ins"],
                              ["Confidence", `${fixedText(100 * Math.min(1, tracked / FEEDBACK_WINDOW), 0)}%`],
                              ["Effective TDEE", num(this.base + this.activeBurn)]]);
    return this.panelOf("budget-panel", "Calorie budget", this.details("budget", "Weigh-in and goal",
      `<div class="wi-actions">${weight}</div>${goal}${surplus}${feedback}`
      + this.details("breakdown", "Breakdown (kcal)", burn + correction),
      this.panel === "" || this.panel === "budget"));
  }

  private foodPanel(): string {
    const search = value(this.query, "q").slice(0, 80);
    const needle = search.toLowerCase();
    const searchForm = '<form class="wi-row" method="get" action="/weighin">' + hidden("day", this.day) + hidden("panel", "food")
      + field("q", "Calorie density search", search, "search", 'maxlength="80" placeholder="Food or ingredient"') + secondary("Search") + "</form>";
    let foods = this.data.available();
    if (needle) foods = [...foods.filter((c) => c.name.toLowerCase() === needle), ...foods.filter((c) => c.name.toLowerCase() !== needle)];
    const results: [string, string][] = [];
    for (const c of foods) {
      if (needle && ![c.name, c.group, ...c.aliases].some((t) => t.toLowerCase().includes(needle))) continue;
      const unit = c.limits && c.limits[0] !== c.limits[1] ? `${num(c.limits[0])}–${num(c.limits[1])}` : num(c.kcal);
      results.push([c.key, `${c.name} · ${unit} kcal/100 g`]);
    }
    let catalogue = "";
    if (results.length) {
      const key = value(this.query, "food");
      let grams = 100, position = 0.5, when = this.now;
      if (results.some(([k]) => k === key)) {
        try {
          const portion = this.data.chosen(this.query);
          when = clock(value(this.query, "time"));
          ({ grams, density_position: position } = portion as { grams: number; density_position: number });
          catalogue = `<p role="status"><strong>${escape(portion.name)} · ${shortText(grams)} g</strong> · ${num(portion.kcal, 1)} kcal</p>`;
        } catch (error) {
          if (!(error instanceof InputError)) throw error;
        }
      }
      catalogue += this.form("food", "density", hidden("q", search) + select("food", "Food", results, key) + portionFields(grams, position)
        + field("time", "Time", when, "time", "required") + button("Log food") + secondary("Preview portion", 'name="preview" value="yes"'));
    } else catalogue = "<p>No matching foods.</p>";
    const named = this.data.food().filter((f) => f.name !== "Quick intake" && f.name !== "Estimated meal");
    const latest = new Map<string, Food>();
    for (const f of named) if (!latest.has(f.name) || f.id > latest.get(f.name)!.id) latest.set(f.name, f);
    const recent = [...latest.values()].sort((a, b) => b.id - a.id).slice(0, 30);
    // Regulars: each name's most used portion (grams and density), the latest breaking ties; names by total uses.
    const portions = new Map<string, { name: string; id: number; uses: number }>();
    for (const f of named) {
      const k = JSON.stringify([f.name, f.grams, f.density_position]);
      const seen = portions.get(k);
      portions.set(k, { name: f.name, id: Math.max(seen?.id ?? 0, f.id), uses: (seen?.uses ?? 0) + 1 });
    }
    const byName = new Map<string, { id: number; uses: number }[]>();
    for (const v of portions.values()) byName.set(v.name, [...(byName.get(v.name) ?? []), v]);
    const regular = [...byName.values()].map((list) => ({
      best: [...list].sort((a, b) => b.uses - a.uses || b.id - a.id)[0], total: list.reduce((t, v) => t + v.uses, 0), latest: Math.max(...list.map((v) => v.id)),
    })).sort((a, b) => b.total - a.total || b.latest - a.latest).slice(0, 30).map((r) => named.find((f) => f.id === r.best.id)!);
    const quick = this.form("food", "quick", field("kcal", "Quick intake (kcal)", "", "number", 'step="any" min="1" required')
      + field("time", "Time", this.now, "time", "required") + button("Log intake"));
    return this.panelOf("food", "Food log", searchForm + catalogue
      + this.details("recent", "Recent foods · last 30", this.repeats(recent, "recent"))
      + this.details("regular", "Frequent foods · top 30", this.repeats(regular, "regular"))
      + this.details("custom", "Custom foods and densities", this.customFoods())
      + this.details("meals", "Saved meals", this.meals())
      + this.details("emergency", "Emergency logging", this.emergency()) + quick);
  }

  private repeats(rows: Food[], panel: string): string {
    if (!rows.length) return "";
    return '<div class="wi-list">' + rows.map((row) => {
      let fields = hidden("id", row.id);
      if (row.grams !== null) fields += portionFields(row.grams, row.density_position ?? 0);
      return `<div class="wi-list-row"><span><strong>${escape(row.name)}</strong><small>${num(row.kcal, 1)} kcal</small></span>`
        + this.form("food", "repeat_food", fields + secondary("Add"), { detail: panel }) + "</div>";
    }).join("") + "</div>";
  }

  private customFoods(): string {
    const rows = this.data.customs();
    const samples = this.data.labels();
    const out: string[] = [];
    for (const density of [false, true]) {
      const action = density ? "custom_density" : "custom";
      const name = density ? "Custom density" : "Custom portion";
      const unit = density ? "kcal/100 g" : "kcal";
      out.push(`<h3>${name}</h3>`);
      for (const row of rows.filter((r) => r.density === density)) {
        const id = hidden("id", row.id);
        let tools = density ? "" : this.form("food", "custom_log", id + secondary("Add"), { detail: "custom", css: "wi-inline" });
        if (this.p.show_delete) tools += this.form("food", "custom_delete", id + quiet("Remove"), { detail: "custom", css: "wi-inline" });
        const count = (samples.get(row.id) ?? []).length;
        const amounts = count ? `${count} ${count === 1 ? "label" : "labels"}` : row.kcal ? `${num(row.kcal)} ${unit}` : "Add a label";
        out.push(`<div class="wi-list-row"><span>${escape(row.name)} · ${amounts}</span><div class="wi-actions">${tools}</div></div>`);
        let edit = this.customForm("custom_edit", unit, "Save changes", row);
        if (density) edit += this.labelForms(row.id, samples.get(row.id) ?? []);
        out.push(this.details(`custom-entry-${row.id}`, `Edit ${row.name}`, edit));
      }
      out.push(this.customForm(action, unit, `Save ${name.toLowerCase()}`));
    }
    return out.join("");
  }

  private labelForms(id: number, labels: Label[]): string {
    const rows = labels.map((l) => {
      const remove = this.p.show_delete ? this.form("food", "label_remove", hidden("id", l.id) + quiet("Remove label"), { detail: `custom-entry-${id}`, css: "wi-inline" }) : "";
      return `<div class="wi-list-row"><span>${num(l.kcal, 1)} kcal in ${num(l.grams, 1)} g · ${num(l.per100, 1)} kcal/100 g</span>${remove}</div>`;
    });
    const entry = this.form("food", "label_add", hidden("id", id) + field("grams", "Label portion (g)", "", "number", 'min="0.1" step="any" required')
      + field("kcal", "Label calories (kcal)", "", "number", 'min="0.1" step="any" required') + button("Add label"), { detail: `custom-entry-${id}` });
    return "<h3>Package labels</h3>" + rows.join("") + entry;
  }

  private customForm(action: string, unit: string, submit: string, row: Custom | null = null): string {
    const density = unit === "kcal/100 g";
    const energy = field("kcal", density ? "Fallback kcal/100 g (optional)" : unit, row?.kcal ? shortText(row.kcal) : "", "number",
                         'min="0.1" step="any"' + (density ? "" : " required"));
    const body = (row ? hidden("id", row.id) : "") + field("name", "Food name", row?.name ?? "", "text", 'maxlength="80" required') + energy + button(submit)
      + `<details class="wi-details wi-macros"><summary>Macros (optional)</summary><div class="wi-row">${macroFields(row)}</div></details>`;
    return this.form("food", action, body, { detail: row ? `custom-entry-${row.id}` : "custom" });
  }

  private meals(): string {
    // Each portion of this date can be ticked; each tick is its own field (item_<id>).
    const picker = this.foodOn(this.day).map((r) => `<label class="wi-check"><input type="checkbox" name="item_${r.id}" value="${r.id}">${escape(r.name)} · ${num(r.kcal)} kcal</label>`).join("");
    const items = picker ? `<fieldset><legend>Include portions from this day</legend>${picker}</fieldset>` : "";
    const out = this.data.meals().map((meal) => {
      const id = hidden("meal", meal.id);
      const parts = meal.items.map((r) => {
        const remove = this.p.show_delete ? this.form("food", "meal_remove", id + hidden("id", r.id) + quiet("Remove"), { detail: "meals", css: "wi-inline" }) : "";
        return `<div class="wi-list-row"><span>${escape(r.name)} · ${num(r.kcal)} kcal</span>${remove}</div>`;
      }).join("");
      let tools = this.form("food", "meal_log", id + button("Log meal"), { detail: "meals", css: "wi-inline" });
      if (this.p.show_delete) tools += this.form("food", "meal_delete", id + quiet("Remove meal"), { detail: "meals", css: "wi-inline" });
      return `<div class="wi-sub"><h3>${escape(meal.name)}</h3>${parts}<div class="wi-actions">${tools}</div>`
        + (picker ? this.form("food", "meal_add", id + items + secondary("Add portions"), { detail: "meals" }) : "") + "</div>";
    });
    return out.join("") + this.form("food", "meal_create", field("name", "New meal name", "", "text", 'maxlength="80" required') + items + button("Save meal"), { detail: "meals" });
  }

  private emergency(): string {
    const intakes = [...this.totals.values()].filter((t) => t.day < this.day && t.intake !== null && t.intake > 0).map((t) => t.intake!);
    const suggested = roundEven(intakes.length ? median(intakes) : this.target);
    const bounds = intakes.length
      ? `${intakes.length} logged days · min ${num(Math.min(...intakes))} · median ${withCommas(suggested, 0)} · max ${num(Math.max(...intakes))} kcal`
      : "";
    const low = intakes.length ? Math.max(1, Math.min(20000, roundEven(Math.min(...intakes)))) : 1;
    const high = intakes.length ? Math.max(low, Math.min(20000, roundEven(Math.max(...intakes)))) : 20000;
    const dayEstimate = this.query.day_estimate !== undefined ? whole(this.query, "day_estimate", 1, 20000) : Math.min(20000, Math.max(1, suggested));
    const mealEstimate = this.query.meal_estimate !== undefined ? whole(this.query, "meal_estimate", 500, 2000) : 1000;
    const estimate = (key: string, action: string, label: string, amount: number, lower: number, upper: number) => {
      const meal = action === "estimate_meal";
      const time = meal ? field("time", "Time", clock(value(this.query, "time", this.now)), "time", "required") : "";
      const save = meal ? "Save meal" : "Save full day";
      const exact = this.form("food", action, field("kcal", `${label} (kcal)`, amount, "number", meal ? 'min="500" max="2000" required' : 'min="1" max="20000" required')
        + time + button(save), { detail: "emergency" });
      if (lower === upper) return exact;
      const control = `<label for="${key}-slider">${label}</label><div class="wi-slider"><small>${withCommas(lower, 0)}</small>`
        + `<input type="range" id="${key}-slider" name="kcal" min="${lower}" max="${upper}" value="${Math.min(upper, Math.max(lower, amount))}" step="1">`
        + `<small>${withCommas(upper, 0)} kcal</small></div>${time}<div class="wi-actions">${button(save)}${secondary("Check amount", 'name="preview" value="yes"')}</div>`;
      const checked = this.query[key] !== undefined;
      return this.form("food", action, control, { css: "wi-estimate", detail: "emergency" })
        + (checked ? `<p role="status">Selected ${withCommas(amount, 0)} kcal</p>` : "")
        + this.details(`${key}-exact`, "Enter exact calories", exact, checked);
    };
    let fast = this.form("food", "fasted", secondary("Mark day as fasted"), { detail: "emergency" });
    if (this.entries.fasted || this.entries.estimate !== null) fast += this.form("food", "clear_estimate", quiet("Clear fast or full-day estimate"), { detail: "emergency" });
    return (bounds ? `<p>${bounds}</p>` : "") + `${estimate("day_estimate", "estimate_day", "Full-day estimate", dayEstimate, low, high)}`
      + estimate("meal_estimate", "estimate_meal", "Single-meal estimate", mealEstimate, 500, 2000)
      + fast;
  }

  private feeding(): string {
    const p = this.p;
    const choices = (key: string, label: string, options: [string, string][], active: string) =>
      `<fieldset><legend>${label}</legend>${options.map(([v, text]) => `<label class="wi-check"><input type="radio" name="${key}" value="${v}"${v === active ? " checked" : ""}>${escape(text)}</label>`).join("")}</fieldset>`;
    const duration = (((minute(p.feeding_end) - minute(p.feeding_start)) % 1440) + 1440) % 1440;
    const settings = this.form("feeding", "feeding",
      choices("protocol", "Tracking mode", [["window", "Eating window"], ["freestyle", "Freestyle"]], p.feeding_protocol)
      + '<div class="wi-window">' + choices("mode", "Window start", [["fixed", "Set times"], ["first_bite", "First bite"]], p.feeding_mode)
      + choices("preset", "Window length", [...Object.keys(PRESETS).map((k): [string, string] => [k, k]), ["custom", "Custom"]], p.feeding_preset)
      + '<div class="wi-row">' + field("start", "Opens at", p.feeding_start, "time") + field("end", "Closes at", p.feeding_end, "time")
      + field("duration", "Length in minutes", duration, "number", 'min="1" max="1439"') + "</div>"
      + choices("compliance", "Compliance", [["strict", "Strict · judge every bite"], ["loose", "Loose · close at 90% of daily calories"]], p.feeding_compliance)
      + `</div><div class="wi-actions">${button("Set window")}<a class="button rect secondary" href="${escape(this.url("feeding"))}">Cancel</a></div>`,
      { css: "wi-window-form" });
    const today = this.day === this.today;
    const since = today ? `<span id="wi-clock-since">${escape(this.liveClock("since"))}</span>`
      : escape(feedingClock("since", p, this.foodOn(this.day), null, this.foodOn(addDays(this.day, -1))));
    const chart = feedingPlot(p, this.foodOn(this.day), this.foodOn(addDays(this.day, -1)), this.target, today ? minute(this.now) : null, since, this.second);
    return this.panelOf("feeding-panel", "Feeding window",
      this.details("feeding", "Today's intake and window", chart + this.details("window-settings", "Window settings", settings), this.panel === "" || this.panel === "feeding"));
  }

  private activityLog(): string {
    const adjust = this.form("activity", "step_adjust", secondary("−1,000", 'name="step_adjust" value="-1000"') + secondary("+1,000", 'name="step_adjust" value="1000"'), { css: "wi-actions" });
    const steps = this.form("activity", "steps", field("steps", "Steps (thousands)", shortText(this.entries.steps / 1000), "number", 'min="0" max="200" step="0.001" required') + button("Save steps"));
    const timed = this.form("activity", "activity_time", select("kind", "Timed activity", [["active", "Active time"], ["climbing", "Climbing"]], "active")
      + field("minutes", "Duration (minutes)", "", "number", 'min="1" max="1440" step="any" required') + field("time", "Time", this.now, "time", "required") + button("Log duration"));
    const entry = this.form("activity", "activity", hidden("kind", "misc") + field("burned_kcal", "Energy burned (kcal)", "", "number", 'min="0" max="20000" step="any" required')
      + field("time", "Time", this.now, "time", "required") + button("Log burned kcal"));
    return this.panelOf("activity-panel", "Activity log", this.details("activity", "Steps and activity",
      metrics([["Steps", num(this.entries.steps)], ["Estimated step burn", `${num(this.stepBurn)} kcal`]]) + adjust + steps + timed + entry));
  }

  private historyPanel(): string {
    const dates: [string, string][] = [...this.totals.keys()].reverse().map((d) => [d, strftime(d, "%d %b %Y")]);
    if (!dates.some(([d]) => d === this.day)) dates.unshift([this.day, strftime(this.day, "%d %b %Y")]);
    const choose = '<form action="/weighin" method="get" class="wi-row">' + hidden("panel", "history") + select("day", "Recorded date", dates, this.day)
      + secondary("View records") + "</form>";
    const e = this.entries, intake = e.intake, weight = e.weight;
    let summary = metrics([
      ["Weigh-in", weight !== null ? `${num(weight * this.factor, 2)} ${this.units}` : "—"], ["Intake", intake !== null ? `${num(intake)} kcal` : "—"],
      ["Burn", `${num(this.tdeeOn(this.day) + this.activeBurn)} kcal`], ["Balance", intake !== null ? `${num(intake - this.base - this.activeBurn)} kcal` : "—"],
    ]);
    if (weight !== null && this.p.show_delete) summary += this.form("history", "delete_weight", quiet("Remove weigh-in"), { css: "wi-inline" });
    const rows: string[] = [];
    if (e.estimate !== null || e.fasted) rows.push(`<li class="wi-list-row"><strong>${e.fasted ? "Fasted · 0 kcal" : `Full-day estimate · ${num(e.estimate)} kcal`}</strong></li>`);
    type Event = ["food", Food] | ["activity", ReturnType<WeighInData["activity"]>[number]];
    const events: Event[] = [...this.foodOn(this.day).map((r): Event => ["food", r]), ...this.data.activity(this.day).map((r): Event => ["activity", r])];
    events.sort((a, b) => (a[1].time < b[1].time ? -1 : a[1].time > b[1].time ? 1 : 0));
    for (const [kind, row] of events) {
      const title = kind === "food" ? row.name : ACTIVITIES[row.kind];
      let kcal = `${num(row.kcal, 1)} kcal`;
      if (kind === "food" && row.grams !== null) kcal = `${num(row.grams, 1)} g · ${kcal}`;
      if (kind === "activity" && row.duration_minutes !== null) kcal = `${num(row.duration_minutes)} min · ${kcal}`;
      const remove = this.p.show_delete ? this.form("history", `delete_${kind}`, hidden("id", row.id) + quiet("Remove"), { css: "wi-inline" }) : "";
      const timing = this.form("history", `retime_${kind}`, hidden("id", row.id) + field("time", "Time", row.time, "time", "required") + secondary("Save time"));
      rows.push(`<li class="wi-list-row"><span><strong>${escape(title)}</strong><small>${row.time} · ${kcal}</small></span>${remove}`
        + `<details class="wi-details wi-retime"><summary>Change time</summary>${timing}</details></li>`);
    }
    const log = rows.length ? `<ul class="wi-entries">${rows.join("")}</ul>` : "";
    const count = this.totals.size;
    return this.panelOf("history-panel", "History", this.details("history", `Records · ${count} ${count === 1 ? "day" : "days"}`, choose + summary + log));
  }

  private phasePanel(): string {
    const divergence = this.estimate ? this.estimate.transient : null;
    const first = addDays(this.day, -6);
    const recent = [...this.totals.values()].filter((t) => first <= t.day && t.day <= this.day && t.weight !== null).length;
    const [phase, confidence] = classifyPhase(divergence, recent);
    const heading = metrics([
      ["Phase", phase],
      ["Divergence (fast − slow)", divergence !== null ? `${fixedText(divergence * this.factor, 3).replace(/^(?!-)/, "+")} ${this.units}` : "—"],
      ["Confidence", `${confidence} · ${recent}/7 weigh-ins`],
    ]);
    return heading;
  }

  private trends(): string {
    const header = this.phasePanel();
    const dates = [...this.totals.keys()].filter((d) => d <= this.day && this.byDay.has(d));
    if (!dates.length) return this.panelOf("trends", "Trends", header);
    const first = dates[0], last = dates[dates.length - 1];
    const defaultEnd = this.query.start !== undefined ? this.day : last;
    const clampDay = (raw: string) => readDay(raw, this.today);
    let end = [this.day, [first, clampDay(value(this.query, "end", defaultEnd))].sort()[1]].sort()[0];
    let start = [first, clampDay(value(this.query, "start", first))].sort()[1];
    if (this.query.from_index !== undefined || this.query.through_index !== undefined) {
      // The two handles step through the recorded dates.
      const stops = ["from_index", "through_index"].map((k) => Math.min(dates.length - 1, whole(this.query, k, 0, 3652059))).sort((a, b) => a - b);
      [start, end] = [dates[stops[0]], dates[stops[1]]];
    }
    if (start > end) start = end;
    const lower = bisectLeft(dates, start), upper = bisectRight(dates, end);
    const selected = dates.slice(lower, upper).map((d) => this.byDay.get(d)!);
    const lastThirty = dates[Math.max(0, dates.length - 30)];
    const quick = `<div class="wi-actions"><a class="button rect secondary" href="${escape(this.url("trends", { start: lastThirty }))}">Last 30 logged dates</a>`
      + `<a class="button rect secondary" href="${escape(this.url("trends"))}">All history</a></div>`;
    let interval = "";
    if (first !== last) {
      const [l, r] = [Math.min(lower, dates.length - 1), Math.max(0, upper - 1)].sort((a, b) => a - b);
      interval = '<form class="wi-range" method="get" action="/weighin">' + hidden("day", this.day) + hidden("panel", "trends")
        + `<div class="range-labels"><span>${strftime(dates[l], "%d %b %Y")}</span><span>${strftime(dates[r], "%d %b %Y")}</span></div>`
        + [["from_index", "Chart range start", l], ["through_index", "Chart range end", r]].map(([key, label, point]) =>
          `<input type="range" aria-label="${label}" name="${key}" min="0" max="${dates.length - 1}" value="${point}">`).join("")
        + secondary("Apply chart range") + "</form>";
    }
    const dateFields = '<form action="/weighin" method="get" class="wi-row">' + hidden("day", this.day) + hidden("panel", "trends")
      + field("start", "Chart start", start, "date", `min="${first}" max="${this.day}" required`)
      + field("end", "Chart end", end, "date", `min="${first}" max="${this.day}" required`) + secondary("Show range") + "</form>";
    const plot = selected.length ? trendPlots(selected, this.totals, this.p, this.factor, this.units, this.tdeeOn) : "";
    return this.panelOf("trends", "Trends", `${header}${interval}${this.details("chart-dates", "Choose exact chart dates", dateFields)}${quick}`
      + plot);
  }

  private analytics(): string {
    const customs = this.data.customs();
    const editors = ([[false, "Custom food macros", "per serving"], [true, "Custom density macros", "per 100 g"]] as const).map(([density, title, unit]) => {
      const detail = density ? "density-macros" : "food-macros";
      const forms = customs.filter((r) => r.density === density).map((r) => `<h3>${escape(r.name)} <small>${unit}</small></h3>`
        + this.form("macros", "custom_macros", hidden("id", r.id) + macroFields(r) + button("Save macros"), { detail }));
      if (!forms.length) forms.push(`<p><a href="${escape(this.url("food", { detail: "custom" }))}">Add a custom ${density ? "density" : "food"}</a></p>`);
      return this.details(detail, title, forms.join(""));
    }).join("");
    const windows = feedingHistory(this.food, this.p, this.day);
    return (windows ? this.panelOf("feeding-history", "Feeding window history", windows) : "")
      + this.panelOf("macros", "Macros", macroPlot(this.totals, this.food, this.day) + editors)
      + this.panelOf("streaks", "Current streaks", this.streaks());
  }

  private streaks(): string {
    const logged: string[] = [], weights: string[] = [], intake: string[] = [], both: string[] = [];
    for (const t of this.totals.values()) {
      if (t.day > this.day) break;
      logged.push(t.day);
      const ok = timely(t.day, t, this.day);
      if (ok) weights.push(t.day);
      if (t.intake !== null) {
        intake.push(t.day);
        if (ok) both.push(t.day);
      }
    }
    let milestones = "";
    const rows = ([["Weigh-ins", weights], ["Intake", intake], ["Weight and intake", both], ["Any log", logged]] as const).map(([title, days]) => {
      let previous: string | null = null, run = 0, longest = 0;
      for (const d of days) {
        run = previous === addDays(d, -1) ? run + 1 : 1;
        longest = Math.max(longest, run);
        previous = d;
      }
      const active = previous === this.day || (this.day === this.today && previous === addDays(this.day, -1));
      const current = active ? run : 0;
      if (title === "Weigh-ins") {
        const earned = this.p.weight_streak_100_on;
        milestones = metrics([["7-day weigh-in streak", `${Math.min(current, 7)} / 7 days`],
                              ["100-day weigh-in milestone", earned && earned <= this.day ? `Reached ${earned}` : `${Math.min(longest, 100)} / 100 days`]]);
      }
      const span = current && previous ? `${strftime(addDays(previous, 1 - current), "%d %b")}–${strftime(previous, "%d %b")}` : "—";
      return `<tr><th scope="row">${title}</th><td>${current}</td><td>${longest}</td><td>${span}</td></tr>`;
    });
    return '<div class="table-wrap"><table class="wi-table"><thead><tr><th scope="col">Log</th><th scope="col">Current</th><th scope="col">Best</th>'
      + `<th scope="col">Dates</th></tr></thead><tbody>${rows.join("")}</tbody></table></div>${milestones}`;
  }

  private settings(): string {
    const inputs = `<label class="wi-check"><input type="checkbox" name="show_delete" value="yes"${this.p.show_delete ? " checked" : ""}>Show delete buttons</label>` + button("Save settings");
    return this.panelOf("settings-panel", "Settings", this.details("settings", "Delete buttons", this.form("settings", "settings", inputs)));
  }

  page(): string {
    const error = value(this.query, "error").slice(0, 300);
    const message = error ? `<p class="error" role="alert">${escape(error)}</p>` : "";
    if (this.first === null) return message + this.start();
    return message + [this.overview(), this.budget(), this.foodPanel(), this.feeding(), this.activityLog(), this.historyPanel(),
                      this.trends(), this.analytics(), this.settings()].join("");
  }

  /** Before the first weigh-in: the day's weight is all WeighIn asks (height, sex and goal are in Settings). */
  private start(): string {
    const weight = this.form("budget", "weight", field("weight", `${this.day === this.today ? "Today's weight" : "Weight"} (${this.units})`, "", "number", 'required step="0.01" min="0"')
      + button("Save weight"));
    return `<article class="panel wi-panel wi-overview" id="daily"><div class="wi-overview-head"><div><p>${strftime(this.day, "%A, %d %B %Y")}</p>`
      + `<h2>Daily log</h2></div>${this.datePicker()}</div>${weight}<p><a href="/settings#weighin">Height, sex and goal</a></p></article>`;
  }
}

function portionFields(grams: number, position: number): string {
  return field("grams", "Grams", shortText(grams), "number", 'min="0.1" max="10000" step="any" required')
    + field("density", "Density (0–1)", shortText(position), "number", 'min="0" max="1" step="any" required');
}

/** The optional macro amounts, an explicit zero kept apart from a blank. */
function macroFields(row: Custom | null): string {
  return MACRO_KEYS.map((k) => field(k, `${k[0].toUpperCase()}${k.slice(1)} (g)`, row && row[k] !== null ? shortText(row[k]!) : "", "number", 'min="0" step="any"')).join("");
}

export { hhmm, nocase };
