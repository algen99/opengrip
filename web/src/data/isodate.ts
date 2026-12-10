// ISO 8601 date-time texts: the reading of session dates (CSV import) and the form every session date is stored in
// (UTC with microseconds). The forms read:
//   date  YYYY-MM-DD | YYYYMMDD | YYYY-Www | YYYYWww | YYYY-Www-D | YYYYWwwD
//   then optionally any one separator character and a time HH[:MM[:SS[.f…]]] or HH[MM[SS[.f…]]], ',' allowed for '.',
//   fraction digits beyond 6 dropped; then an offset Z | ±HH[:MM[:SS[.ffffff]]] | ±HH[MM[SS[.ffffff]]].
import { quotedText } from "./format";

export type Instant = {
  micros: number; // microseconds since 1970-01-01 UTC (exact: |micros| < 2^53 for every year 1..9999)
  offset: boolean; // whether the text gave a UTC offset ("date_time requires a timezone" otherwise)
};

const invalid = (text: string) => new Error(`not a date and time: ${quotedText(text)}`);
const DAY_MICROS = 86_400_000_000;

function daysFromCivil(y: number, m: number, d: number): number {
  const date = new Date(0);
  date.setUTCFullYear(y, m - 1, d); // setUTCFullYear keeps years 1..99 (Date.UTC would map them to 1900..1999)
  return Math.round(date.getTime() / 86_400_000);
}

function checkDate(y: number, m: number, d: number): void {
  if (y < 1 || y > 9999) throw new Error(`year ${y} is out of range`);
  if (m < 1 || m > 12) throw new Error("month must be in 1..12");
  const last = new Date(Date.UTC(2000, m, 0)).getUTCDate() - (m === 2 && !(y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)) ? 1 : 0);
  if (d < 1 || d > last) throw new Error("day is out of range for month");
}

/** Days since 1970-01-01 of a date part, or null when it is not one of the forms read. */
function parseDate(part: string): number | null {
  let match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(part) ?? /^(\d{4})(\d{2})(\d{2})$/.exec(part);
  if (match) {
    const [y, m, d] = match.slice(1).map(Number);
    checkDate(y, m, d);
    return daysFromCivil(y, m, d);
  }
  match = /^(\d{4})-?W(\d{2})(?:-?(\d))?$/.exec(part);
  if (match && (part.includes("-") === /^\d{4}-W\d{2}(-\d)?$/.test(part))) {
    const [y, week, day] = [Number(match[1]), Number(match[2]), Number(match[3] ?? 1)];
    if (y < 1 || y > 9999) throw new Error(`year ${y} is out of range`);
    const jan4 = daysFromCivil(y, 1, 4);
    const weekday = ((jan4 + 3) % 7 + 7) % 7; // 0 = Monday (1970-01-01 was a Thursday)
    // ISO years have 52 or 53 weeks: 53 when 1 January or (leap year) 2 January is a Thursday.
    const jan1 = ((daysFromCivil(y, 1, 1) + 3) % 7 + 7) % 7;
    const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
    const weeks = jan1 === 3 || (leap && jan1 === 2) ? 53 : 52;
    if (week < 1 || week > weeks) throw new Error(`Invalid week: ${week}`);
    if (day < 1 || day > 7) throw new Error(`Invalid weekday: ${day} (range is [1, 7])`);
    return jan4 - weekday + (week - 1) * 7 + (day - 1);
  }
  return null;
}

/** Microseconds of a time-of-day text (no offset), or null when malformed. */
function parseTime(part: string): number | null {
  const match = /^(\d{2})(?::?(\d{2})(?::?(\d{2})(?:[.,](\d+))?)?)?$/.exec(part);
  if (!match) return null;
  // The same style throughout: either all colons or none.
  const colons = (part.split(/[.,]/)[0].match(/:/g) ?? []).length;
  const fields = [match[2], match[3]].filter((x) => x !== undefined).length;
  if (colons !== 0 && colons !== fields) return null;
  const [h, mi, s] = [Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)];
  const micro = match[4] ? Number(match[4].slice(0, 6).padEnd(6, "0")) : 0;
  if (h > 23) throw new Error("hour must be in 0..23");
  if (mi > 59) throw new Error("minute must be in 0..59");
  if (s > 59) throw new Error("second must be in 0..59");
  return ((h * 60 + mi) * 60 + s) * 1_000_000 + micro;
}

export function fromIsoformat(text: string): Instant {
  const date = /^(\d{4}-\d{2}-\d{2}|\d{4}-W\d{2}-\d|\d{4}W\d{2}\d|\d{4}-W\d{2}|\d{4}W\d{2}|\d{8})/.exec(text);
  if (!date) throw invalid(text);
  const days = parseDate(date[1]);
  if (days === null) throw invalid(text);
  const rest = text.slice(date[1].length);
  if (!rest) return { micros: days * DAY_MICROS, offset: false };
  const body = [...rest].slice(1).join(""); // any one separator character
  const zone = /(Z|[+-]\d{2}(?::?\d{2}(?::?\d{2}(?:\.\d{1,6})?)?)?)$/.exec(body);
  const timePart = zone ? body.slice(0, zone.index) : body;
  const time = parseTime(timePart);
  if (time === null) throw invalid(text);
  let offset = 0;
  if (zone && zone[1] !== "Z") {
    const z = /^([+-])(\d{2}):?(\d{2})?(?::?(\d{2})(?:\.(\d{1,6}))?)?$/.exec(zone[1]);
    if (!z) throw invalid(text);
    const [hh, mm, ss] = [Number(z[2]), Number(z[3] ?? 0), Number(z[4] ?? 0)];
    const micro = z[5] ? Number(z[5].padEnd(6, "0")) : 0;
    if (hh > 23 || mm > 59 || ss > 59) throw invalid(text);
    offset = (z[1] === "-" ? -1 : 1) * (((hh * 60 + mm) * 60 + ss) * 1_000_000 + micro);
  }
  return { micros: days * DAY_MICROS + time - offset, offset: !!zone };
}

/** The stored form: UTC with microseconds, "2026-11-30T22:36:51.655000+00:00". */
export function utcIsoformat(micros: number): string {
  const ms = Math.floor(micros / 1000);
  const extra = micros - ms * 1000;
  const iso = new Date(ms).toISOString(); // 2026-11-30T22:36:51.655Z
  const year = new Date(ms).getUTCFullYear();
  const yyyy = String(year).padStart(4, "0");
  return `${yyyy}${iso.slice(iso.indexOf("-"), 19)}.${iso.slice(20, 23)}${String(extra).padStart(3, "0")}+00:00`;
}

/** The ordering key of a stored date text: microseconds since 1970-01-01 UTC. */
export function instantOf(stored: string): number {
  return fromIsoformat(stored).micros;
}
