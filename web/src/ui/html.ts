// HTML text helpers: escaping and form-encoded queries.

/** Escapes &, <, >, " and ' (as &#x27;). */
export const escapeHtml = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#x27;");

/** The application/x-www-form-urlencoded form (spaces as "+"). */
export const urlencode = (fields: Record<string, string | number>): string =>
  new URLSearchParams(Object.entries(fields).map(([k, v]) => [k, String(v)])).toString();

/** A path with its query. */
export const url = (path: string, fields: Record<string, string | number> = {}): string =>
  Object.keys(fields).length ? `${path}?${urlencode(fields)}` : path;

/** A small "?" square that opens an explanation, as HTML text. */
export const info = (text: string): string =>
  `<details class="info"><summary aria-label="About this">?</summary><p class="info-pop">${escapeHtml(text)}</p></details>`;

/** An address's query: blank values dropped, a repeated field's last value. */
export function queryOf(search: string): Record<string, string> {
  const params: Record<string, string> = {};
  for (const [key, value] of new URLSearchParams(search)) if (value !== "") params[key] = value;
  return params;
}
