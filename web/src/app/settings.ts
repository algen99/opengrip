// Settings' own parts: Backup, App version, Contact, the danger zone, deleting a device, Import and the FAQs.
// Deleting a device saves a backup file to the device first.
import { escapeHtml as escape, url } from "../ui/html";
import { title } from "../training/zones";

/** Backup (no form token: the app has no server). */
export function backupArticle(): string {
  return `<article class="panel settings section" id="backup"><h2>Backup</h2>
    <p>Everything lives on this device only. Save a backup file now and then, for example to Files or a cloud drive:
    it holds every session, workout, habit and setting.</p>
    <button type="button" class="rect" id="save-backup">Save backup</button>
    <p id="backup-file" role="status"></p>
    <form class="pt-form" id="restore" action="/restore" method="post" enctype="multipart/form-data">
    <label>Restore from a backup<input name="backup" type="file" required
      accept="application/octet-stream,application/vnd.sqlite3,application/x-sqlite3,.sqlite3,.sqlite,.db"></label>
    <button class="rect secondary">Restore backup</button></form></article>`;
}

/** App version and Check for update, first on Settings. */
export function versionArticle(version: string): string {
  return `<article class="panel settings section" id="offline-app"><h2>App version</h2>
    <p>Version ${escape(version)}. It works offline. For a new version, connect and tap Check for update; your records
    stay on this device.</p>
    <button type="button" class="rect" id="check-update">Check for update</button>
    <p id="update-status" role="status"></p>
    <p class="muted"><a href="/licenses/README.txt" target="_blank">Licences</a></p></article>`;
}

/** One of Settings' three parts (the user, 2 December 2026): General, then each half of the app under its logo. */
export function settingsGroup(id: string, heading: string, body: string): string {
  return `<section class="panel settings-group" id="${id}" aria-labelledby="${id}-title"><h2 class="group-title" id="${id}-title">${heading}</h2>${body}</section>`;
}
export const brandLogo = (second: "Grip" | "Bodyweight") =>
  `<span class="brand-split${second === "Bodyweight" ? " bodyweight" : ""}"><span class="open">Open</span><span class="grip">${second}</span></span>`;

// Contact: the form, not sending yet (how messages reach the developer is still to be decided).
const CONTACT_KINDS = ["Feature request", "Bug fix request", "Other"];

export function contactForm(): string {
  const kinds = CONTACT_KINDS.map((kind) => `<option>${kind}</option>`).join("");
  return `<article class="panel settings section" id="contact"><div class="card-head"><h2>Contact</h2>
         <span class="soon">Coming soon</span></div>
       <form class="contact-form" aria-disabled="true"><fieldset disabled>
         <label>About<select name="kind">${kinds}</select></label>
         <label>Message<textarea name="message" rows="5"></textarea></label>
         <label>Your email (optional, for an answer)<input type="email" name="email"></label>
         <button class="rect" type="button">Send</button></fieldset></form></article>`;
}

export const DELETE_BACKUP = "A backup file of everything is saved to your downloads first.";

/** Last on Settings, closed: Remove device (each device leads to a confirmation page) and Manage habits. */
export function dangerZone(grippers: readonly string[], opened: boolean, habits: string): string {
  const rows = grippers.map((g) => `<a class="danger-row" href="${escape(url("/settings/delete-gripper", { name: g }))}">${escape(title(g))}</a>`).join("");
  const about = `Removing a device deletes it and every session recorded on it. ${DELETE_BACKUP} Export your sessions before, if you want them as a CSV file.`;
  return `<details class="panel settings section danger-zone" id="danger"${opened ? " open" : ""}>`
    + `<summary><h2>Danger zone</h2></summary><div class="danger-menu">`
    + `<details class="danger-item"${opened ? " open" : ""}><summary>Remove device</summary>`
    + `<p class="muted">${escape(about)}</p><div class="danger-rows">${rows}</div></details>${habits}</div></details>`;
}

/** Confirm deleting a whole device by typing its name; "both hands" only for a device held one hand at a time. */
export function deleteDevicePage(key: string, count: number, sides: readonly string[]): string {
  const name = escape(title(key));
  return `<div class="page-head"><h1>Delete ${name}</h1>
         <a class="button secondary rect" href="/settings?danger=1#danger">Back to Settings</a></div>
       <article class="panel settings danger-zone"><h2>This cannot be undone here</h2>
         <p class="delete-what">${name} and its ${count} session${count === 1 ? "" : "s"} will be deleted${sides.length > 1 ? ", both hands" : ""}.
         ${DELETE_BACKUP}</p>
         <form class="confirm-delete" method="post" action="/settings/delete-gripper">
           <input type="hidden" name="name" value="${escape(key)}">
           <label>Type <b>${name}</b> to confirm<input name="confirm" autocomplete="off" required></label>
           <button class="danger rect">Delete ${name}</button></form></article>`;
}

// The session CSV columns, for the import guide (the export writes the same columns, so it imports back).
const CSV_COLUMNS: [string, string][] = [
  ["session_number", "Zone of the first hold: 1 Power, 2 Power/Strength, 3 Strength, 4 Strength/Endurance, 5 Endurance"],
  ["date_time", "When the session started, ISO 8601 with a time zone, e.g. 2026-11-19T18:05:00+01:00"],
  ["side", "left, right, or both for a two-handed device"],
  ["gripper", "Device name, as in the app"],
  ["reps", "Number of reps"],
  ["rest", "Rest between reps, in seconds"],
  ["weight", "Load in pounds"],
  ["max_hold", "Longest hold, in seconds"],
];
const CSV_OPTIONAL: [string, string][] = [
  ["rep1", "First hold, in seconds"],
  ["mode", "normal, early_stop (ended early), sick_day, nuclear (Nuclear mode), probe (Damage probe), "
           + "curve_fresh or curve_tired (Curve convolution holds), bodyweight, extra (a further session on a day the "
           + "hand already trained); leave empty when unknown"],
  ["rep_times", 'Every hold in seconds, comma-separated and quoted, e.g. "63,40,30"'],
  ["run_id", "The same text on every hold of one Curve convolution run"],
];

/** Settings → Import sessions: how to set up the CSV file, then the upload. */
export function importPage(): string {
  const rows = (columns: [string, string][]) => columns.map(([name, text]) => `<tr><th><code>${name}</code></th><td>${escape(text)}</td></tr>`).join("");
  return `<div class="page-head"><h1>Import sessions</h1>
         <a class="button secondary rect" href="/settings#sessions">Back to Settings</a></div>
       <article class="panel settings import-page"><h2>Upload a CSV file</h2>
         <form class="csv-import" method="post" action="/sessions/import" enctype="multipart/form-data">
           <input type="file" name="file" accept=".csv,text/csv"
           aria-label="CSV file to import" required><button class="rect">Import</button></form>
         <p>Sessions already stored (same gripper, hand, time and load) are skipped. A file with a mistake is rejected
         as a whole, with the line to fix.</p></article>
       <article class="panel settings section import-page"><h2>How to set up the CSV file</h2>
         <p>One row per session, with a header row naming the columns, in any order; other columns are ignored.
         The export uses exactly this format, so an exported file imports back as it is.</p>
         <h3>Required columns</h3><table class="csv-columns"><tbody>${rows(CSV_COLUMNS)}</tbody></table>
         <h3>Optional columns</h3><table class="csv-columns"><tbody>${rows(CSV_OPTIONAL)}</tbody></table></article>`;
}

/** The FAQs: each file (by name) is a section, its title first, then "Q. …" and "A. …" pairs. */
export function faqPage(files: [name: string, text: string][]): string {
  const sections: string[] = [];
  for (const [, text] of [...files].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    const [heading, ...chunks] = text.trim().split("\n\nQ. ");
    // Each question opens on its own, and several can be open at once; an answer's lines are its paragraphs.
    const questions = chunks.flatMap((chunk) => {
      const at = chunk.indexOf("\nA. ");
      const answer = chunk.slice(at + 4).split("\n").map((line) => `<p>${escape(line)}</p>`).join("");
      return at < 0 ? [] : [`<details class="faq-q"><summary>${escape(chunk.slice(0, at))}</summary>${answer}</details>`];
    });
    if (questions.length) sections.push(`<section class="panel faq"><h2>${escape(heading)}</h2>${questions.join("")}</section>`);
  }
  return `<div class="page-head"><h1>FAQs</h1></div>${sections.join("") || "<p>The FAQ texts are missing from this installation.</p>"}`;
}
