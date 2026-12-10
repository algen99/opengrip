// Text forms of numbers and strings, as the app shows and stores them. Each function's comment gives its exact rules.

/** Digits and exponent of the shortest decimal that reads back to x (the shortest round-trip form, as JavaScript's
 *  Number.prototype.toString chooses it; David Gay's algorithm). */
function shortest(x: number): { digits: string; exponent: number } {
  const [mantissa, exp] = Math.abs(x).toExponential().split("e"); // e.g. "1.234e+2"
  return { digits: mantissa.replace(".", ""), exponent: Number(exp) };
}

/** A float's text: shortest round-trip digits; scientific below 1e-4 or from 1e16 ("1e-05", "1e+16"), else fixed with
 *  at least one decimal ("30.0"); "nan", "inf", "-inf" and "-0.0" for the special values. */
export function floatText(x: number): string {
  if (Number.isNaN(x)) return "nan";
  if (!Number.isFinite(x)) return x > 0 ? "inf" : "-inf";
  if (x === 0) return Object.is(x, -0) ? "-0.0" : "0.0";
  const sign = x < 0 ? "-" : "";
  const { digits, exponent } = shortest(x);
  if (exponent < -4 || exponent >= 16) {
    const mantissa = digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits;
    return `${sign}${mantissa}e${exponent < 0 ? "-" : "+"}${String(Math.abs(exponent)).padStart(2, "0")}`;
  }
  if (exponent < 0) return `${sign}0.${"0".repeat(-exponent - 1)}${digits}`;
  const whole = digits.slice(0, exponent + 1).padEnd(exponent + 1, "0");
  const fraction = digits.slice(exponent + 1);
  return `${sign}${whole}.${fraction || "0"}`;
}

/** A stored hold time, comma-joined in sessions.rep_times: floatText without a trailing ".0" (68, 12.5), every digit
 *  kept. */
export function secondsText(x: number): string {
  const text = floatText(x);
  return text.endsWith(".0") ? text.slice(0, -2) : text;
}

/** A quoted string: single quotes, unless the text holds a single quote and no double quote; backslashes, the quote,
 *  line breaks, tabs and other control characters escaped. */
export function quotedText(s: string): string {
  const quote = s.includes("'") && !s.includes('"') ? '"' : "'";
  const body = [...s].map((c) => {
    if (c === "\\") return "\\\\";
    if (c === quote) return "\\" + c;
    if (c === "\n") return "\\n";
    if (c === "\r") return "\\r";
    if (c === "\t") return "\\t";
    const code = c.codePointAt(0)!;
    if (code < 0x20 || code === 0x7f) return "\\x" + code.toString(16).padStart(2, "0");
    return c;
  }).join("");
  return quote + body + quote;
}

/** Numbers are read with any Unicode decimal digit (Arabic-Indic "٣" is 3): each becomes its ASCII digit.
 *  Decimal digits come in runs of ten, 0 to 9, so a digit's value is its distance from its run's start, modulo 10. */
function asciiDigits(text: string): string {
  return text.replace(/\p{Nd}/gu, (c) => {
    let start = c.codePointAt(0)!;
    while (/\p{Nd}/u.test(String.fromCodePoint(start - 1))) start--;
    return String((c.codePointAt(0)! - start) % 10);
  });
}

const INT = /^\s*[+-]?\d(?:_?\d)*\s*$/; // "007" is 7: leading zeros are allowed
const FLOAT = /^\s*[+-]?(?:(?:\d(?:_?\d)*)?\.?\d(?:_?\d)*(?:[eE][+-]?\d(?:_?\d)*)?|\d(?:_?\d)*\.(?:[eE][+-]?\d(?:_?\d)*)?|inf(?:inity)?|nan)\s*$/i;

/** A whole number from text: an optional sign, digits with single underscores between them, white space around;
 *  else an error naming the text. */
export function parseWhole(text: string): number {
  const ascii = asciiDigits(text);
  if (!INT.test(ascii)) throw new Error(`not a whole number: ${quotedText(text)}`);
  return Number(ascii.trim().replaceAll("_", "")) + 0; // + 0: "-0" is 0, not -0
}

/** A number from text: decimal or exponent form, digits as in parseWhole, or inf, infinity, nan in any case; else an
 *  error naming the text. */
export function parseNumber(text: string): number {
  const ascii = asciiDigits(text);
  if (!FLOAT.test(ascii)) throw new Error(`not a number: ${quotedText(text)}`);
  const t = ascii.trim().replaceAll("_", "").toLowerCase();
  const sign = t.startsWith("-") ? -1 : 1;
  const bare = t.replace(/^[+-]/, "");
  if (bare.startsWith("inf")) return sign * Infinity;
  if (bare === "nan") return NaN;
  return Number(t);
}

/** x with 6 decimals, as the duplicate key compares loads: toFixed rounds the exact binary value to the nearest
 *  decimal (an exact tie, such as 0.0078125, upward). */
export function round6(x: number): string {
  return x.toFixed(6);
}

/** x = m·2^e exactly (m a non-negative integer), from the bits of |x|. */
function decompose(x: number): { m: bigint; e: number } {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, Math.abs(x));
  const high = view.getUint32(0), low = view.getUint32(4);
  const biased = high >>> 20;
  const fraction = (BigInt(high & 0xfffff) << 32n) | BigInt(low);
  return biased === 0 ? { m: fraction, e: -1074 } : { m: fraction | (1n << 52n), e: biased - 1075 };
}

/** |x|·10^d rounded to an integer, halves to even, from the exact binary value of x (d may be negative): correctly
 *  rounded, as David Gay's dtoa rounds. */
function scaledRound(x: number, d: number): bigint {
  const { m, e } = decompose(x);
  let num = m, den = 1n;
  if (e >= 0) num <<= BigInt(e); else den <<= BigInt(-e);
  if (d >= 0) num *= 10n ** BigInt(d); else den *= 10n ** BigInt(-d);
  const q = num / den, twice = (num % den) * 2n;
  return twice > den || (twice === den && q % 2n === 1n) ? q + 1n : q;
}

const special = (x: number) => (Number.isNaN(x) ? "nan" : x > 0 ? "inf" : "-inf");

/** x with d decimals, rounded half to even from its exact binary value (0.125 → "0.12"). toFixed rounds an exact tie
 *  away from zero instead ("0.13"); a tie always shows as an exact .5 in |x|·10^d, so only then the exact path runs.
 *  A negative number that rounds to zero keeps its sign ("-0.0"). */
export function fixedText(x: number, d: number): string {
  if (!Number.isFinite(x)) return special(x);
  const sign = x < 0 || Object.is(x, -0) ? "-" : "";
  const a = Math.abs(x), scaled = a * 10 ** d;
  if (scaled - Math.floor(scaled) !== 0.5 && a < 1e21) return sign + a.toFixed(d);
  const digits = scaledRound(a, d).toString().padStart(d + 1, "0");
  return sign + (d ? `${digits.slice(0, -d)}.${digits.slice(-d)}` : digits);
}

/** 6 significant digits, rounded half to even, trailing zeros dropped, scientific below 1e-4 and from 1e6 on
 *  (1234567 → 1.23457e+06). */
export function shortText(x: number): string {
  if (!Number.isFinite(x)) return special(x);
  const sign = x < 0 || Object.is(x, -0) ? "-" : "";
  if (x === 0) return sign + "0";
  if (Number.isInteger(x) && Math.abs(x) < 1e6) return String(x);
  let exponent = Math.floor(Math.log10(Math.abs(x)));
  let q = scaledRound(x, 5 - exponent);
  if (q >= 1000000n) q = scaledRound(x, 5 - ++exponent);
  else if (q < 100000n) q = scaledRound(x, 5 - --exponent);
  const digits = q.toString().replace(/0+$/, "");
  if (exponent >= -4 && exponent < 6) {
    if (exponent < 0) return `${sign}0.${"0".repeat(-exponent - 1)}${digits}`;
    const whole = digits.slice(0, exponent + 1).padEnd(exponent + 1, "0"), fraction = digits.slice(exponent + 1);
    return sign + whole + (fraction ? "." + fraction : "");
  }
  const mantissa = digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits;
  return `${sign}${mantissa}e${exponent < 0 ? "-" : "+"}${String(Math.abs(exponent)).padStart(2, "0")}`;
}

/** fixedText with thousands separated by commas (and a "+" on a positive number with plus). */
export function withCommas(x: number, d: number, plus = false): string {
  const text = fixedText(x, d);
  const sign = text.startsWith("-") ? "-" : plus ? "+" : "";
  const [whole, fraction] = text.replace(/^-/, "").split(".");
  return sign + whole.replace(/\B(?=(\d{3})+$)/g, ",") + (fraction !== undefined ? "." + fraction : "");
}

/** The nearest integer, halves to even (20.5 → 20). */
export function roundEven(x: number): number {
  const floor = Math.floor(x), rest = x - floor;
  return (rest > 0.5 || (rest === 0.5 && floor % 2 !== 0) ? floor + 1 : floor) + 0; // + 0: never -0
}

/** x rounded to d decimals: the double nearest the decimal that fixedText writes. */
export const roundTo = (x: number, d: number): number => Number(fixedText(x, d));

/** Neumaier's compensated summation, so ten 0.1s sum to 1.0, where adding left to right gives 0.9999999999999999. */
export function compensatedSum(values: readonly number[]): number {
  let total = 0, compensation = 0;
  for (const x of values) {
    const t = total + x;
    compensation += Math.abs(total) >= Math.abs(x) ? (total - t) + x : (x - t) + total;
    total = t;
  }
  return compensation && Number.isFinite(compensation) ? total + compensation : total;
}

/** The exactly rounded sum of finite values (Shewchuk's exact summation with non-overlapping partials). */
export function fsum(values: readonly number[]): number {
  const partials: number[] = [];
  for (let x of values) {
    let i = 0;
    for (let y of partials) {
      if (Math.abs(x) < Math.abs(y)) [x, y] = [y, x];
      const hi = x + y, lo = y - (hi - x);
      if (lo) partials[i++] = lo;
      x = hi;
    }
    partials.length = i;
    partials.push(x);
  }
  let n = partials.length, hi = 0, lo = 0;
  if (n > 0) {
    hi = partials[--n];
    while (n > 0) {
      const x = hi, y = partials[--n];
      hi = x + y;
      lo = y - (hi - x);
      if (lo) break;
    }
    // Round half to even when the remaining partials push the tie one way.
    if (n > 0 && ((lo < 0 && partials[n - 1] < 0) || (lo > 0 && partials[n - 1] > 0))) {
      const y = lo * 2, x = hi + y;
      if (y === x - hi) hi = x;
    }
  }
  return hi;
}

/** The mean, from the exactly rounded sum. */
export const fmean = (values: readonly number[]): number => fsum(values) / values.length;

/** a·b as an exact sum hi + lo (Dekker's product with Veltkamp's split; exact without overflow or underflow). */
function twoProduct(a: number, b: number): [number, number] {
  const split = (x: number): [number, number] => {
    const c = 134217729 * x; // 2^27 + 1
    const high = c - (c - x);
    return [high, x - high];
  };
  const hi = a * b;
  const [ah, al] = split(a), [bh, bl] = split(b);
  return [hi, al * bl - (((hi - ah * bh) - al * bh) - ah * bl)];
}

/** The weighted mean: the sum of the products (each product split into an exact pair, then fsum) over fsum(weights). */
export function fmeanWeighted(values: readonly number[], weights: readonly number[]): number {
  return fsum(values.flatMap((v, i) => twoProduct(v, weights[i]))) / fsum(weights);
}

/** JSON text with ", " and ": " separators, non-ASCII escaped (·), and floats as floatText writes them. JavaScript has
 *  one number type, so `floats` names the keys whose numbers are written as floats (20.0, not 20). */
export function jsonText(value: unknown, floats: ReadonlySet<string> = new Set(), key = ""): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return floats.has(key) ? floatText(value) : String(value);
  if (typeof value === "string") {
    return '"' + [...value].map((c) => {
      const code = c.codePointAt(0)!;
      if (c === '"') return '\\"';
      if (c === "\\") return "\\\\";
      if (c === "\n") return "\\n";
      if (c === "\r") return "\\r";
      if (c === "\t") return "\\t";
      if (code < 0x20 || code > 0x7e) {
        const hex = (n: number) => "\\u" + n.toString(16).padStart(4, "0");
        return code > 0xffff ? hex(0xd800 + ((code - 0x10000) >> 10)) + hex(0xdc00 + ((code - 0x10000) & 0x3ff)) : hex(code);
      }
      return c;
    }).join("") + '"';
  }
  if (Array.isArray(value)) return "[" + value.map((v) => jsonText(v, floats, key)).join(", ") + "]";
  return "{" + Object.entries(value as object).map(([k, v]) => `${jsonText(k)}: ${jsonText(v, floats, k)}`).join(", ") + "}";
}
