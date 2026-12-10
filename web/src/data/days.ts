// Days as the app counts them (training days and local days), as "YYYY-MM-DD" texts, which compare and sort like
// the dates. Local means the device's time zone, as the browser reports it.
import { instantOf } from "./isodate";

const pad = (n: number, width = 2) => String(n).padStart(width, "0");
const DAY_MS = 86_400_000;
/** The day number of 1970-01-01, counting 0001-01-01 as day 1. */
const ORDINAL_1970 = 719_163;

/** The local calendar date of a moment (ms since the epoch). */
export function localDate(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** A date n days later (earlier for n < 0). */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const t = new Date(0);
  t.setUTCFullYear(y, m - 1, d + n);
  return `${pad(t.getUTCFullYear(), 4)}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** The day number of a date: 1 for 0001-01-01. */
export function ordinal(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  const t = new Date(0);
  t.setUTCFullYear(y, m - 1, d);
  return Math.round(t.getTime() / DAY_MS) + ORDINAL_1970;
}

/** Days from a to b (b − a). */
export const daysBetween = (a: string, b: string): number => ordinal(b) - ordinal(a);

/** "DD/MM/YYYY", as every page writes a date. */
export const dayText = (day: string): string => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;

/** The training day of a moment: its local date, turning at 03:00 local time. 3 hours are subtracted from the
 *  local wall-clock time, so the day turns at 03:00 on the clock, also on the nights the clock changes. */
export function trainingDayAt(ms: number): string {
  const day = localDate(ms);
  return new Date(ms).getHours() < 3 ? addDays(day, -1) : day;
}

const trainingDays = new Map<string, string>();
const localDays = new Map<string, string>();

/** The training day of a stored session date (kept: pages ask for the same dates again and again). */
export function trainingDay(stored: string): string {
  let day = trainingDays.get(stored);
  if (day === undefined) {
    day = trainingDayAt(Math.floor(instantOf(stored) / 1000));
    if (trainingDays.size > 100_000) trainingDays.clear();
    trainingDays.set(stored, day);
  }
  return day;
}

/** The local calendar date of a stored session date, no 03:00 turn. */
export function localDay(stored: string): string {
  let day = localDays.get(stored);
  if (day === undefined) {
    day = localDate(Math.floor(instantOf(stored) / 1000));
    if (localDays.size > 100_000) localDays.clear();
    localDays.set(stored, day);
  }
  return day;
}

/** A moment as the app stores it: UTC with microseconds, "2026-11-30T22:36:51.655000+00:00". */
export function storedAt(ms: number): string {
  return new Date(Math.floor(ms)).toISOString().slice(0, 23) + "000+00:00";
}

/** The local wall-clock time "HH:MM" of a moment. */
export function clockText(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** A date typed as DD/MM/YYYY, or YYYY-MM-DD. */
export function parseDay(text: string): string {
  text = text.trim();
  const bad = new Error("Enter the date as DD/MM/YYYY.");
  let y: number, m: number, d: number;
  if (text.includes("/")) {
    const parts = text.split("/");
    if (parts.length !== 3 || !parts.every((p) => /^\s*[+-]?\d+\s*$/.test(p))) throw bad;
    [d, m, y] = parts.map(Number);
  } else {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text) ?? /^(\d{4})(\d{2})(\d{2})$/.exec(text);
    if (!match) throw bad;
    [y, m, d] = match.slice(1).map(Number);
  }
  const day = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  if (y < 1 || y > 9999 || m < 1 || m > 12 || d < 1 || addDays(day, 0) !== day) throw bad;
  return day;
}
