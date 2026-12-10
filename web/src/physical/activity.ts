// The activity log: climbing and supplemental sessions with their type, duration, RPE and notes,
// counted by week, month and year. Climbs go into the shared climbs table (a hard climb turns Nuclear mode on);
// supplemental sessions have their own table. Rows are named by their SQLite rowid.
import { addDays, dayText, parseDay } from "../data/days";
import { parseNumber, shortText } from "../data/format";
import type { Row, Store } from "../data/store";
import { escapeHtml as escape, info, url } from "../ui/html";

const CLIMB_KINDS = ["Indoor bouldering", "Outdoor bouldering", "Indoor sport climbing", "Outdoor sport climbing", "Trad climbing", "Multipitch", "Mountaineering", "Other"];
const SUPPLEMENTS = ["Weightlifting", "Bodyweight", "Running", "Cycling", "Swimming", "Mobility", "Other"];
export const VIEWS: Record<string, [title: string, side: string, kindLabel: string, kinds: string[]]> = {
  climb: ["Climbing", "left", "Type of climbing", CLIMB_KINDS], supplement: ["Supplemental", "right", "Activity", SUPPLEMENTS],
};
/** Indoor or outdoor from the climbing type; empty for Other. */
const location = (kind: string) => (kind.startsWith("Indoor") ? "indoor" : kind === "Other" ? "" : "outdoor");
export type Entry = { id: number; day: string; kind: string; minutes: number; rpe: number; notes: string };
const weekday = (day: string) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;

export class ActivityLog {
  constructor(private store: Store) { store.tables.climbs ??= []; store.tables.supplements ??= []; }
  private table(view: string): Row[] { return this.store.tables[view === "climb" ? "climbs" : "supplements"]; }

  /** A view's entries, newest first (day, then rowid). */
  entries(view: string): Entry[] {
    return this.table(view).map((r) => ({ id: Number(r._rowid), day: String(r.day), kind: String(view === "climb" ? r.kind : r.activity), minutes: Number(r.minutes),
                                          rpe: Number(r.rpe), notes: String(r.notes ?? "") }))
      .sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : b.id - a.id));
  }

  entry(view: string, id: number): Entry {
    const found = this.entries(view).find((e) => e.id === id);
    if (!found) throw new Error("This session no longer exists.");
    return found;
  }

  /** Add or update (with id) a session; `now` (ms) dates a climb logged today, for the Nuclear default. */
  save(data: Record<string, string | undefined>, today: string, now: number): string {
    const view = data.view ?? "";
    if (!(view in VIEWS)) throw new Error("Choose climbing or supplemental training.");
    const kinds = VIEWS[view][3];
    const kind = data.kind ?? "", day = parseDay(data.day ?? "");
    const whole = (text: string | undefined, fallback: string) => {
      const t = (text ?? fallback).trim();
      if (!/^[+-]?\d+$/.test(t)) throw new Error("Choose a type, a duration and an RPE from 1 to 10.");
      return Number(t);
    };
    let minutes = whole(data.minutes, "0");
    const rpe = whole(data.rpe, "0");
    if ("duration_hours" in data) {
      let hours: number;
      try { hours = parseNumber(data.duration_hours ?? ""); } catch { throw new Error("Choose between 0.5 and 12 hours in half-hour steps."); }
      if (!(0.5 <= hours && hours <= 12) || !Number.isInteger(2 * hours)) throw new Error("Choose between 0.5 and 12 hours in half-hour steps.");
      minutes = Math.trunc(hours * 60);
    } else if ("hours" in data) {
      const hours = whole(data.hours, "0");
      if (hours < 0 || !(0 <= minutes && minutes < 60)) throw new Error("Choose hours and minutes for the duration.");
      minutes += 60 * hours;
    }
    if (!(1 <= minutes && minutes <= 720)) throw new Error("Choose a duration between 1 minute and 12 hours.");
    const notes = (data.notes ?? "").trim().slice(0, 2000);
    if (!kinds.includes(kind) || !(1 <= rpe && rpe <= 10)) throw new Error("Choose a type, a duration and an RPE from 1 to 10.");
    const rows = this.table(view);
    if (data.id) {
      const id = Number(data.id);
      const row = rows.find((r) => Number(r._rowid) === id);
      if (view === "climb") {
        if (row) Object.assign(row, { day, kind, minutes, rpe, notes, location: location(kind) });
        this.store.queue("UPDATE climbs SET day=?, kind=?, minutes=?, rpe=?, notes=?, location=? WHERE rowid=?", [day, kind, minutes, rpe, notes, location(kind), id]);
      } else {
        if (row) Object.assign(row, { day, activity: kind, minutes, rpe, notes });
        this.store.queue("UPDATE supplements SET day=?, activity=?, minutes=?, rpe=?, notes=? WHERE rowid=?", [day, kind, minutes, rpe, notes, id]);
      }
    } else {
      const rowid = Math.max(0, ...rows.map((r) => Number(r._rowid))) + 1;
      if (view === "climb") {
        // When it was logged: a hard climb logged today turns Nuclear mode on for 90 minutes.
        // UTC, with the fraction only when it is not zero.
        const logged = day === today ? new Date(now).toISOString().replace(/\.000Z$/, "+00:00").replace(/Z$/, "000+00:00") : "";
        rows.push({ _rowid: rowid, day, location: location(kind), minutes, rpe, logged, kind, notes });
        this.store.queue("INSERT INTO climbs (rowid, day, kind, minutes, rpe, notes, location, logged) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                         [rowid, day, kind, minutes, rpe, notes, location(kind), logged]);
      } else {
        rows.push({ _rowid: rowid, day, activity: kind, minutes, rpe, notes });
        this.store.queue("INSERT INTO supplements (rowid, day, activity, minutes, rpe, notes) VALUES (?, ?, ?, ?, ?, ?)", [rowid, day, kind, minutes, rpe, notes]);
      }
    }
    return url("/climbing", { view, year: day.slice(0, 4), saved: 1 }) + "#log";
  }

  delete(data: Record<string, string | undefined>): string {
    const view = data.view ?? "";
    if (!(view in VIEWS)) throw new Error("Choose climbing or supplemental training.");
    if (data.id === undefined) throw new Error("'id'");
    const id = Number(data.id);
    const table = view === "climb" ? "climbs" : "supplements";
    this.store.tables[table] = this.table(view).filter((r) => Number(r._rowid) !== id);
    this.store.queue(`DELETE FROM ${table} WHERE rowid=?`, [id]);
    return url("/climbing", { view }) + "#history";
  }
}

const dayField = (name: string, day: string) => `<label class="day-field">Date<input name="${name}" value="${dayText(day)}" placeholder="DD/MM/YYYY" `
  + 'inputmode="numeric" pattern="[0-3]?[0-9]/[01]?[0-9]/[0-9]{4}" required></label>';

/** The log form (a new session, or `entry` to edit). */
export function entryForm(view: string, today: string, entry: Entry | null = null): string {
  const [title, , kindLabel, kinds] = VIEWS[view];
  const minutes = entry ? entry.minutes : 30;
  const hours = Math.min(24, Math.max(1, Math.floor((minutes + 15) / 30))) / 2;
  const note = entry && minutes !== hours * 60 ? `<small>Previously logged as ${minutes} min. Saving uses the selected duration.</small>` : "";
  const selected = entry ? entry.kind : "";
  const choices = kinds.map((k) => `<option value="${escape(k)}"${k === selected ? " selected" : ""}>${escape(k)}</option>`).join("");
  return `<form class="activity-form" method="post" action="/climbing/log">
        <input type="hidden" name="view" value="${view}">
        ${entry ? `<input type="hidden" name="id" value="${entry.id}">` : ""}
        <div class="climb-type-date"><label>${kindLabel}<select name="kind" required>
          <option value="" disabled${kinds.includes(selected) ? "" : " selected"}>Select</option>${choices}</select></label>${dayField("day", entry ? entry.day : today)}</div>
        <div class="duration-wheels">
          <fieldset><legend>Hours</legend><input type="number" name="duration_hours" value="${shortText(hours)}" min="0.5" max="12"
            step="0.5" required aria-label="Hours" data-wheel-label="Hours" data-wheel-max="12">${note}</fieldset>
          <fieldset><legend>RPE</legend><input type="number" name="rpe" value="${entry ? entry.rpe : 1}" min="1" max="10"
            step="1" required aria-label="RPE" data-wheel-label="RPE" data-wheel-max="10"></fieldset>
        </div>
        <label class="notes">Notes<textarea name="notes" rows="4" maxlength="2000"
          placeholder="What you trained, how it went…">${entry ? escape(entry.notes) : ""}</textarea></label>
        <button class="rect save">${entry ? "Save changes" : `Log ${title.toLowerCase()} session`}</button></form>`;
}

function counts(entries: Entry[], today: string): string {
  const week = addDays(today, -weekday(today));
  const spans: [string, (d: string) => boolean][] = [["This week", (d) => week <= d && d <= today], ["This month", (d) => d.slice(0, 7) === today.slice(0, 7)],
                                                     ["This year", (d) => d.slice(0, 4) === today.slice(0, 4)]];
  return '<div class="metrics count-tiles">' + spans.map(([label, within]) => {
    const chosen = entries.filter((e) => within(e.day));
    const hours = chosen.reduce((a, e) => a + e.minutes, 0) / 60;
    return `<div class="metric count-tile"><span>${label}</span><strong>${chosen.length}</strong><span>Session${chosen.length === 1 ? "" : "s"}</span><small>${shortText(hours)}&nbsp;h</small></div>`;
  }).join("") + "</div>";
}

function history(entries: Entry[], view: string, year: number, today: string): string {
  const years = [...new Set([...entries.map((e) => Number(e.day.slice(0, 4))), Number(today.slice(0, 4))])].sort((a, b) => b - a);
  const tabs = years.map((y) => `<a data-swap href="${escape(url("/climbing", { view, year: String(y) }))}#history"${y === year ? ' aria-current="true"' : ""}>${y}</a>`).join("");
  const shown = entries.filter((e) => Number(e.day.slice(0, 4)) === year);
  const rows = shown.map((e) => `<tr><td><a class="session-detail-link" href="${escape(url("/climbing/session", { view, id: String(e.id) }))}">${dayText(e.day)}</a></td>`
    + `<td>${escape(e.kind)}</td><td>${shortText(e.minutes / 60)} h</td><td><span class="rpe-tag r${e.rpe}">${e.rpe}</span></td>`
    + `<td class="notes-cell">${escape([...e.notes].slice(0, 80).join(""))}${[...e.notes].length > 80 ? "…" : ""}</td></tr>`).join("");
  const table = shown.length ? '<div class="table-wrap"><table class="session-list activity-list"><thead><tr><th>Date</th><th>Type</th><th>Duration</th><th>RPE</th><th>Notes</th></tr></thead>'
    + `<tbody>${rows}</tbody></table></div>` : `<p class="empty">Nothing logged in ${year}.</p>`;
  return `<article class="panel settings section" id="history"><div class="card-head"><h2>Your sessions</h2><nav class="year-tabs" aria-label="Year">${tabs}</nav></div>`
    + `<p class="year-total"><strong>${shown.length}</strong> session${shown.length === 1 ? "" : "s"} in ${year}</p>${table}</article>`;
}

/** The activity page of a view (its log form, counts and the year's sessions), without its head. */
export function activityBody(log: ActivityLog, view: string, year: number | null, today: string, saved: boolean): string {
  const entries = log.entries(view);
  const about = "Log every climbing or supplemental session on the day you did it: tap the type, the duration and how "
    + "hard it felt (RPE, 1 = very easy, 10 = maximal), and add notes if you like. The counts use the calendar "
    + "week (Monday to Sunday), month and year.";
  return (saved ? '<p class="notice saved" role="status">Session saved.</p>' : "")
    + `<article class="panel settings" id="log"><div class="card-title"><h2>Quick log</h2>${info(about)}</div>${entryForm(view, today)}</article>`
    + `<article class="panel settings section"><h2>How often</h2>${counts(entries, today)}</article>`
    + history(entries, view, year ?? Number(today.slice(0, 4)), today);
}

export function detailBody(log: ActivityLog, view: string, id: number): string {
  if (!(view in VIEWS)) throw new Error("Choose climbing or supplemental training.");
  const entry = log.entry(view, id);
  const edit = escape(url("/climbing/edit", { view, id: String(id) }));
  const back = escape(url("/climbing", { view, year: entry.day.slice(0, 4) }));
  return `<div class="page-head"><h1>${VIEWS[view][0]} session</h1></div>
        <article class="panel settings"><h2>${escape(entry.kind)}</h2>
        <p>${dayText(entry.day)} · ${shortText(entry.minutes / 60)} h · RPE ${entry.rpe}</p>
        <h3>Notes</h3><p class="session-notes">${escape(entry.notes) || "No notes."}</p>
        <div class="actions"><a class="button rect" href="${edit}">Edit</a>
        <a class="button secondary rect" href="${edit}&amp;confirm=delete">Delete</a>
        <a class="button secondary rect" href="${back}#history">Back to sessions</a></div></article>`;
}

export function editBody(log: ActivityLog, view: string, id: number, today: string, confirm: boolean): string {
  if (!(view in VIEWS)) throw new Error("Choose climbing or supplemental training.");
  const entry = log.entry(view, id);
  const back = `<a class="button secondary rect" href="${escape(url("/climbing/session", { view, id: String(id) }))}">Back</a>`;
  const body = confirm
    ? `<article class="panel settings"><h2>Delete this session?</h2><p class="delete-what">${dayText(entry.day)} · ${escape(entry.kind)} · ${shortText(entry.minutes / 60)} h · RPE ${entry.rpe}</p>`
      + `<form class="actions" method="post" action="/climbing/delete"><input type="hidden" name="view" value="${view}"><input type="hidden" name="id" value="${entry.id}">`
      + `<button class="danger rect">Delete</button>${back}</form></article>`
    : `<article class="panel settings"><h2>Edit session</h2>${entryForm(view, today, entry)}${back}</article>`;
  return `<div class="page-head"><h1>${VIEWS[view][0]}</h1></div>${body}`;
}
