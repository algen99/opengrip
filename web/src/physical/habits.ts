// Daily habits: up to ten, each with its colour, ticked for today or yesterday; the Launcher shows the
// last five days and the streak, the calendars every ticked day.
import { addDays, dayText } from "../data/days";
import type { Row, Store } from "../data/store";
import { HABIT_COLOURS, habitSquare } from "../app/calendar";
import { escapeHtml as escape } from "../ui/html";
import { maxPerDay, PER_DAY, PER_DAY_KEY, STRETCHES, stretchList } from "./stretches";
type List = keyof typeof STRETCHES;

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const weekday = (day: string) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;

export class Habits {
  constructor(private store: Store) { store.tables.habits ??= []; store.tables.habit_days ??= []; }
  private get habits(): Row[] { return this.store.tables.habits; }
  private get days(): Row[] { return this.store.tables.habit_days; }

  /** The active habits (id, name, slot) by colour slot. */
  active(): [number, string, number][] {
    return this.habits.filter((h) => Number(h.active) === 1).map((h) => [Number(h.id), String(h.name), Number(h.slot)] as [number, string, number]).sort((a, b) => a[2] - b[2]);
  }

  /** A new habit takes the first colour no active habit uses, preferring one no stopped habit with check-ins used,
   *  so a stopped habit's past days keep their own colour in the calendars. */
  add(name: string): void {
    name = name.trim();
    if (!(1 <= name.length && name.length <= 60)) throw new Error("Enter a habit name of up to 60 characters.");
    const active = this.active();
    if (active.some(([, n]) => n.toLowerCase() === name.toLowerCase())) throw new Error("That habit is already on your list.");
    const used = new Set(active.map(([, , slot]) => slot));
    const remembered = new Set(this.habits.filter((h) => Number(h.active) !== 1 && this.days.some((d) => Number(d.habit) === Number(h.id))).map((h) => Number(h.slot)));
    const free = HABIT_COLOURS.map((_, i) => i).filter((i) => !used.has(i));
    const slot = free.find((i) => !remembered.has(i)) ?? free[0];
    if (slot === undefined) throw new Error("You can track up to 10 daily habits.");
    const id = Math.max(0, ...this.habits.map((h) => Number(h.id))) + 1;
    this.habits.push({ _rowid: id, id, name, slot, active: 1 });
    this.store.queue("INSERT INTO habits(id, name, slot) VALUES (?, ?, ?)", [id, name, slot]);
  }

  /** Stop tracking an active habit; its check-ins stay (an id that is not an active habit is refused). */
  stop(id: number): void {
    const habit = this.habits.find((h) => Number(h.id) === id && Number(h.active) === 1);
    if (!habit) throw new Error("Choose an active habit.");
    habit.active = 0;
    this.store.queue("UPDATE habits SET active=0 WHERE id=?", [id]);
  }

  /** Settings → Danger zone → Manage habits: stop tracking an active habit (habits.Habits.management). */
  management(): string {
    const rows = this.active().map(([habit, name]) => `<details class="danger-item"><summary>${escape(name)}</summary>`
      + `<p>Stop tracking ${escape(name)}? Your past check-ins stay in the calendar.</p>`
      + `<form method="post" action="/settings/stop-habit"><input type="hidden" name="id" value="${habit}"><button class="danger rect">Stop tracking ${escape(name)}</button>`
      + "</form></details>").join("");
    return rows ? `<details class="danger-item"><summary>Manage habits</summary>${rows}</details>` : "";
  }

  /** Stretches a day for each list: the one chosen, else the usual. */
  stretchCounts(): Record<List, number> {
    return Object.fromEntries((Object.keys(STRETCHES) as List[]).map((list) => {
      const chosen = Number(this.store.preference(PER_DAY_KEY[list]));
      return [list, chosen >= 1 && chosen <= maxPerDay(list) ? chosen : PER_DAY[list]];
    })) as Record<List, number>;
  }

  update(data: Record<string, string | undefined>, today: string): void {
    const action = data.action;
    if (action === "add") return this.add(data.name ?? "");
    if (action === "stretch_count") { // how many stretches a day, upper and lower body, each at least 1
      const chosen = (Object.keys(STRETCHES) as List[]).map((list) => {
        const field = data[list === "Upper body" ? "upper" : "lower"] ?? "", most = maxPerDay(list);
        if (!/^\d+$/.test(field) || Number(field) < 1 || Number(field) > most) throw new Error(`${list} stretches a day must be between 1 and ${most}.`);
        return [list, Number(field)] as const;
      });
      for (const [list, n] of chosen) this.store.setPreference(PER_DAY_KEY[list], n); // both valid, both saved
      return;
    }
    const id = Number(data.id ?? "0") || 0;
    if (!this.active().some(([h]) => h === id)) throw new Error("Choose an active habit.");
    if (data.day !== today && data.day !== addDays(today, -1)) throw new Error("Only today and yesterday can be changed.");
    const day = data.day!;
    if (action === "done") {
      if (!this.days.some((d) => Number(d.habit) === id && d.day === day)) {
        this.days.push({ habit: id, day });
        this.store.queue("INSERT OR IGNORE INTO habit_days VALUES (?, ?)", [id, day]);
      }
    } else if (action === "undo") {
      this.store.tables.habit_days = this.days.filter((d) => !(Number(d.habit) === id && d.day === day));
      this.store.queue("DELETE FROM habit_days WHERE habit=? AND day=?", [id, day]);
    } else {
      throw new Error("Choose a habit action.");
    }
  }

  /** How many stretches a day, upper and lower body, each from 1 to half its list. */
  private countForm(fields: string): string {
    const counts = this.stretchCounts();
    const pick = (list: List, name: string) => `<label>${list}<select name="${name}">` + Array.from({ length: maxPerDay(list) }, (_, i) => i + 1)
      .map((n) => `<option${n === counts[list] ? " selected" : ""}>${n}</option>`).join("") + "</select></label>";
    return `<form class="filters stretch-count" method="post" action="/habits">${fields}<input type="hidden" name="action" value="stretch_count">`
      + `<p>Stretches a day</p>${pick("Upper body", "upper")}${pick("Lower body", "lower")}<button class="secondary rect">Save</button></form>`;
  }

  /** The daily habits at the bottom of the Launcher: the last five days per habit, its streak, and +. */
  section(today: string, gripper: string): string {
    const fields = `<input type="hidden" name="gripper" value="${escape(gripper)}">`;
    const days = [0, 1, 2, 3, 4].map((i) => addDays(today, -i));
    const headings = days.map((d) => `<span>${d === today ? "Today" : DAYS[weekday(d)]}<br>${d.slice(8)}</span>`).join("");
    const active = this.active();
    const rows = active.map(([habit, name, slot]) => {
      const dates = new Set(this.days.filter((d) => Number(d.habit) === habit).map((d) => String(d.day)));
      let day = dates.has(today) ? today : addDays(today, -1), streak = 0;
      while (dates.has(day)) { streak++; day = addDays(day, -1); }
      const habitFields = fields + `<input type="hidden" name="id" value="${habit}">`;
      const stretching = isStretching(name);
      const cells = days.map((d) => {
        const filled = dates.has(d);
        const label = escape(`${name}, ${dayText(d)}`);
        const css = `habit-box${filled ? " filled" : ""}`;
        const cell = stretching && d === today
          ? `<span class="${css}" role="img" aria-label="${label}: ${filled ? "done" : "every stretch to do"}"></span>`
          : d >= addDays(today, -1)
          ? `<form method="post" action="/habits">${habitFields}<input type="hidden" name="day" value="${d}"><button class="${css}" aria-label="${label}" aria-pressed="${filled}" name="action" value="${filled ? "undo" : "done"}"></button></form>`
          : `<span class="${css}" role="img" aria-label="${label}: ${filled ? "done" : "missed"}"></span>`;
        return `<div>${cell}</div>`;
      }).join("");
      const list = stretching ? `<details class="habit-stretches"><summary>Today's stretches</summary><p>Hold each for 10–20 deep belly breaths. `
        + "Tap one when it is done and it turns green; today's box fills once all are done. Its ? shows how it is done. Every stretch comes round before any comes back.</p>"
        + `<div class="pt-stretches" data-stretch-day="${today}" data-filled="${dates.has(today) ? 1 : 0}">${stretchList(today, this.stretchCounts())}`
        + `<form method="post" action="/habits" data-stretch-form hidden>${habitFields}<input type="hidden" name="day" value="${today}">`
        + `<input type="hidden" name="action" value="done"></form></div>${this.countForm(fields)}</details>` : "";
      return `<article class="panel habit-card" style="--habit:${HABIT_COLOURS[slot]}"><h2>${habitSquare(slot, name)} ${escape(name)}<small>${streak}-day streak</small></h2>${cells}${list}</article>`;
    }).join("");
    const add = active.length < HABIT_COLOURS.length ? '<details class="habit-add"><summary aria-label="Add habit">+</summary>'
      + `<form class="filters" method="post" action="/habits">${fields}<label>Habit name<input name="name" maxlength="60" required></label><button name="action" value="add">Add habit</button></form></details>` : "";
    const header = active.length ? `<div class="habit-dates"><strong>Habit</strong>${headings}</div>` : "";
    return `<section class="habit-list" id="habits"><h2 class="habit-heading">Daily habits</h2>${header}${rows}${add}</section>`;
  }
}

/** The habit that holds Daily stretching: the one named Stretching (any case). */
export const isStretching = (name: string) => name.trim().toLowerCase() === "stretching";

