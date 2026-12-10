// Saved sessions under Settings, and one session's edit or delete, as HTML.
import { addDays, dayText, localDay, parseDay, trainingDayAt } from "../data/days";
import { instantOf, utcIsoformat } from "../data/isodate";
import { floatText, fixedText, parseNumber, shortText, secondsText } from "../data/format";
import { duration, firstHold, LB_PER_KG, modeLabel, type Session } from "../data/session";
import { MUSCLES, type Store, type Workout } from "../data/store";
import { handLabel, title, ZONE_MARKS, ZONES } from "../training/zones";
import { escapeHtml, info, url } from "../ui/html";
import { fmtLoad } from "./recap";

const PEN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z"/><path d="M13.5 6.5l4 4"/></svg>';
const BIN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5"/></svg>';
export const SESSIONS_FIRST = 6, SESSIONS_SHOWN = 25;
const MODE_MARKS: Record<string, string> = { nuclear: "☢", sick_day: "☣", probe: "🩸", early_stop: "Early", bodyweight: "BW" };
const TILE_COLOURS = ["#6f52cc", "#c48a1a", "#c2507a", "#2a9d8f", "#3f7fc4", "#d9772b", "#9b4fb8", "#7a9a2a", "#b8433a", "#2a8fb8", "#4b4fb8", "#b5762a"];

const grouped = (w: Workout) => !!w.holds[0].session.run_id && w.holds[0].session.mode === "curve_fresh";
/** What an edit compares against: the workout as it was shown. */
export const version = (w: Workout) => JSON.stringify(w.holds);

/** Device tiles linking to `path` (without a + tile); with `toggle` the selected tile deselects. */
export function tilesHtml(grippers: readonly string[], selected: string, unit: string, path: string, toggle = false): string {
  const tiles = grippers.map((grip, i) => `<a class="big-tile gripper-tile" style="--tile:${TILE_COLOURS[i % 12]}"${grip === selected ? ' aria-current="true"' : ""} ` +
    `data-swap href="${escapeHtml(url(path, { gripper: toggle && grip === selected ? "none" : grip, unit }))}#gripper">` +
    `<span style="--chars:${Math.max(grip.length, 1)}">${escapeHtml(title(grip))}</span></a>`);
  const n = tiles.length;
  const [height, font] = n <= 2 ? [7.5, 3.6] : n <= 3 ? [7, 3] : n <= 4 ? [6.2, 2.5] : n <= 6 ? [5.6, 2.1] : [4.8, 1.7];
  return `<nav class="tile-row" id="gripper" aria-label="Gripper" style="--cols:${Math.min(n, 6)};--cols-narrow:${Math.min(n, 3)};` +
         `--tile-h:${shortText(height)}rem;--tile-font:${shortText(font)}rem">${tiles.join("")}</nav>`;
}

/** The saved sessions of one device and hand, newest first: the last 6, then 25 more at a time. */
export function sessionManager(store: Store, gripper: string, unit: string, sideWanted: string, shown: number, notice: string): string {
  const sides = gripper ? store.sidesOf(gripper) : ["left", "right"];
  const side = sides.includes(sideWanted) ? sideWanted : sides[0];
  const rows: string[] = [];
  let total = 0;
  for (const workout of [...store.workouts()].reverse()) {
    const s = workout.holds[0].session;
    if (s.gripper !== gripper || s.side !== side) continue;
    if (++total > shown) continue;
    const holds = workout.holds.map((h) => h.session);
    const loads = holds.map((h) => h.weight);
    const lo = Math.min(...loads), hi = Math.max(...loads);
    const load = lo === hi ? fmtLoad(loads[0], unit) : `${fmtLoad(lo, unit).split(" ")[0]}–${fmtLoad(hi, unit)}`;
    const zone = 1 <= s.session_number && s.session_number <= ZONES.length ? ZONES[s.session_number - 1] : null;
    const mode = grouped(workout) ? "Curve convolution run" : s.mode === "normal" ? "" : modeLabel(s);
    const mark = grouped(workout) ? "∿" : MODE_MARKS[s.mode] ?? (mode ? "?" : "");
    const day = localDay(s.date_time);
    const tag = zone ? `<span class="zone-tag ${zone.slug}">${ZONE_MARKS[zone.slug]}</span>` : "—";
    const who = handLabel(s.side).toLowerCase();
    rows.push(`<tr tabindex="0"><td><time datetime="${day}">${dayText(day)}</time></td><td>${tag}</td>` +
      `<td>${load}</td><td>${shortText(Math.max(...holds.map((h) => h.max_hold)))} s</td><td class="mode"><span class="mode-name">${escapeHtml(mode)}</span><span class="mode-mark">${mark}</span></td>` +
      `<td class="row-tools"><a class="tool" href="${escapeHtml(url("/session", { id: workout.id, unit }))}" aria-label="Edit the ${day} ${who} session">${PEN}</a>` +
      `<a class="tool bin" href="${escapeHtml(url("/session", { id: workout.id, unit, confirm: "delete" }))}" aria-label="Delete the ${day} ${who} session">${BIN}</a></td></tr>`);
  }
  const hands = sides.length > 1 ? `<nav class="view-switch choice hands" aria-label="Hand">` + [["left", "Left"], ["right", "Right"]].map(([hand, label]) =>
    `<a class="${hand}" data-swap href="${escapeHtml(url("/settings", { gripper, unit, side: hand }))}#sessions"${side === hand ? ' aria-current="true"' : ""}>${label}</a>`).join("") + "</nav>" : "";
  const step = shown >= SESSIONS_SHOWN ? SESSIONS_SHOWN : SESSIONS_SHOWN - shown;
  const following = url("/settings", { gripper, unit, side, shown: String(shown + step) });
  const label = shown < SESSIONS_SHOWN ? "Show more" : `Show ${Math.min(SESSIONS_SHOWN, total - shown)} more`;
  const more = total > shown ? `<a class="button secondary rect show-more" data-swap href="${escapeHtml(following)}#more">${label}</a>` : "";
  const listing = rows.length ? `<div class="table-wrap"><table class="session-list"><thead><tr><th>Date</th><th>Zone</th>` +
    `<th>Load</th><th>Max hold</th><th>Mode</th><th><span class="visually-hidden">Tools</span></th></tr></thead>` +
    `<tbody>${rows.join("")}</tbody></table></div>` : '<p class="empty">No sessions here yet.</p>';
  const about = "Your saved sessions, newest first: the last 6, then 25 more at a time. Tap one, then the pen to edit it or the red bin to " +
    "delete it; one session can be edited per training week. Export saves every session as one CSV file; " +
    "import adds sessions from a CSV in the same format and skips those already stored.";
  return `<article class="panel settings section" id="sessions"><div class="card-head">
         <div class="card-title"><h2>Sessions management</h2>${info(about)}</div>
         <nav class="view-switch choice tools" aria-label="Import and export"><a class="left" href="/settings/import">Import sessions</a>
         <a class="right" href="/sessions.csv">Export all sessions</a></nav></div>
       ${notice ? `<p class="notice saved" role="status">${escapeHtml(notice)}</p>` : ""}
       ${tilesHtml(store.deviceNames(), gripper, unit, "/settings", true)}
       ${gripper ? `${muscleChoice(store, gripper)}${hands}${listing}<div id="more">${more}</div>` : ""}</article>`;
}

/** The muscle the chosen device trains: a menu that saves at once (ui/behaviour.ts: data-autosubmit). */
function muscleChoice(store: Store, gripper: string): string {
  const chosen = store.muscle(gripper);
  const options = [["", "Not chosen"], ...MUSCLES.map((m) => [m, m])].map(([value, label]) =>
    `<option value="${value}"${value === chosen ? " selected" : ""}>${label}</option>`).join("");
  return `<form class="muscle-choice" method="post" action="/devices" data-swap="part" data-autosubmit>
         <input type="hidden" name="action" value="muscle"><input type="hidden" name="name" value="${escapeHtml(gripper)}">
         <label>Muscle trained<select name="muscle">${options}</select></label></form>`;
}

/** A date box in DD/MM/YYYY. */
const dayField = (name: string, day: string, label = "Date") =>
  `<label class="day-field">${label}<input name="${name}" value="${dayText(day)}" placeholder="DD/MM/YYYY" ` +
  'inputmode="numeric" pattern="[0-3]?[0-9]/[01]?[0-9]/[0-9]{4}" required></label>';

/** One session's edit form, or its delete confirmation. */
export function sessionPage(store: Store, workout: Workout, unit: string, confirm: boolean): { title: string; body: string } {
  const { id, session } = workout.holds[0];
  const current = localDay(session.date_time);
  const scale = unit === "kg" ? LB_PER_KG : 1;
  let description = `${escapeHtml(title(session.gripper))} · ${handLabel(session.side)} · ${dayText(current)}`;
  if (grouped(workout)) description += ` · Curve convolution · ${workout.holds.length} holds`;
  const back = `<a class="button secondary" href="${escapeHtml(url("/settings", { gripper: session.gripper, unit }))}#sessions">Back to sessions</a>`;
  const fields = `<input type="hidden" name="id" value="${id}"><input type="hidden" name="unit" value="${unit}">` +
                 `<input type="hidden" name="version" value="${escapeHtml(version(workout))}">`;
  if (confirm) {
    return { title: "Manage session", body: `<h1>Delete session</h1><article class="panel section"><p>${description}</p>
            <form class="actions" action="/session/delete" method="post">${fields}<button>Delete session</button>${back}</form></article>` };
  }
  const measurements = workout.holds.map(({ id: holdId, session: hold }, i) => {
    const suffix = grouped(workout) ? `_${holdId}` : "";
    const label = grouped(workout) ? "Hold (s)" : firstHold(hold) !== null ? "First hold (s)" : "Recorded max hold (s)";
    let inputs = `<label>Load (${unit})<input type="number" name="load${suffix}" step="any" min="0" value="${fixedText(hold.weight / scale, 6)}" required></label>
                <label>${label}<input type="number" name="hold${suffix}" min="0" step="any" value="${floatText(duration(hold))}" required></label>`;
    if (grouped(workout)) {
      const zone = 1 <= hold.session_number && hold.session_number <= ZONES.length ? ZONES[hold.session_number - 1].title : "Unassigned zone";
      inputs = `<fieldset><legend>Hold ${i + 1} · ${zone}</legend>${inputs}</fieldset>`;
    }
    return inputs;
  });
  const controls = grouped(workout) ? `<div class="run-holds">${measurements.join("")}</div>` : measurements.join("");
  const options = store.sidesOf(session.gripper).map((s) => `<option value="${s}"${s === session.side ? " selected" : ""}>${handLabel(s)}</option>`).join("");
  const remove = escapeHtml(url("/session", { id, unit, confirm: "delete" }));
  return { title: "Manage session", body: `<h1>Manage session</h1><article class="panel section"><h2>${description}</h2>
            <form class="filters section" action="/session/edit" method="post">${fields}
            ${dayField("date", current)}
            <label>Hand<select name="side">${options}</select></label>
            ${controls}
            <button>Save edit</button></form>
            <p class="muted note">One session can be edited per training week.</p>
            <div class="filters section">${back}<a href="${remove}">Delete session</a></div></article>` };
}

/** One hold as edited: a load given to 6 decimals as shown keeps the stored load exactly. */
function reviseHold(s: Session, unit: string, side: string, shiftDays: number, loadText: string, holdText: string): Session {
  const load = parseNumber(loadText), hold = parseNumber(holdText);
  if (!(0 < load && load <= 1000 && Number.isFinite(hold) && hold > 0)) throw new Error("Enter positive session measurements");
  const scale = unit === "kg" ? LB_PER_KG : 1;
  const weight = loadText === fixedText(s.weight / scale, 6) ? s.weight : load * scale;
  if (weight === s.weight && hold === duration(s) && side === s.side && !shiftDays) return s;
  const date_time = shiftDays ? utcIsoformat(instantOf(s.date_time) + shiftDays * 86_400_000_000) : s.date_time;
  let { rep_times, max_hold } = s;
  const first = firstHold(s) !== null ? hold : null;
  if (hold !== duration(s)) {
    if (rep_times) {
      const times = [hold, ...rep_times.split(",").slice(1).map(Number)];
      max_hold = Math.max(...times);
      rep_times = times.map(secondsText).join(",");
    } else {
      max_hold = s.reps === 1 || first === null ? hold : Math.max(hold, max_hold);
    }
  }
  return { ...s, date_time, side, weight, max_hold, rep1: first, rep_times };
}

/** POST /session/edit and /session/delete. */
/** `active`: the Curve convolution run under way, if any. */
export function manageSession(store: Store, path: string, params: Record<string, string>, nowMs: number,
                              active: { run_id: string } | null): string {
  if (params.id === undefined) throw new Error("'id'");
  const workout = store.workout(Number(params.id) || 0);
  const session = workout.holds[0].session;
  if (active && active.run_id === session.run_id) throw new Error("End the active Curve convolution run before changing its saved holds.");
  if (params.version === undefined) throw new Error("'version'");
  if (params.version !== version(workout)) throw new Error("This session changed. Open it again before saving.");
  const unit = params.unit === "lb" ? "lb" : "kg";
  if (path === "/session/delete") {
    store.deleteWorkout(workout);
  } else {
    const original = store.originalTimestamp(workout.id, session.date_time);
    if (params.date === undefined) throw new Error("'date'");
    const day = parseDay(params.date);
    const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
    if (Math.abs((ms(day) - ms(localDay(original))) / 86_400_000) > 3) throw new Error("Choose a date within three days of the original date");
    if (params.side === undefined) throw new Error("'side'");
    const side = params.side;
    if (!store.sidesOf(session.gripper).includes(side)) throw new Error("Choose a hand");
    const shift = Math.round((ms(day) - ms(localDay(session.date_time))) / 86_400_000);
    const revised = workout.holds.map(({ id, session: hold }) => {
      const suffix = grouped(workout) ? `_${id}` : "";
      if (params[`load${suffix}`] === undefined) throw new Error(`'load${suffix}'`);
      if (params[`hold${suffix}`] === undefined) throw new Error(`'hold${suffix}'`);
      return reviseHold(hold, unit, side, shift, params[`load${suffix}`], params[`hold${suffix}`]);
    });
    const today = trainingDayAt(nowMs);
    const week = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7)); // one edit per training week, Monday to Sunday
    store.editWorkout(workout, revised, week, original);
  }
  return url("/settings", { gripper: session.gripper, unit }) + "#sessions";
}

