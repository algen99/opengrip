// A fitted force curve and what the pages read from it: loads in pounds, holds in seconds. The fit's five
// coefficients describe a straight heavy end up to `join` seconds, then an exponential tail.
import type { Coefficients } from "../lib/fit";

export const CEILING = 240; // s: the cruise endurance load is the curve's load at 240 s
export const CAPACITY_END = 270; // s: the end of Integrated performance's time domain

export class Fit implements Coefficients {
  readonly cmf: number;
  readonly slope: number;
  readonly r_squared: number;
  readonly join: number;
  readonly tail: number;

  constructor(c: Coefficients) {
    ({ cmf: this.cmf, slope: this.slope, r_squared: this.r_squared, join: this.join, tail: this.tail } = c);
  }

  /** The cruise endurance load: the curve's load at 240 s, or null. */
  get ceiling(): number | null {
    return this.loadAt(CEILING);
  }

  /** Seconds the displayed curve gives at a load, or null past its tail. */
  hold(loadLb: number): number | null {
    const effort = (loadLb - this.cmf) / this.slope;
    if (effort <= this.join) return Math.max(0, effort);
    const fraction = (effort - this.join) / this.tail;
    return fraction < 1 ? this.join - this.tail * Math.log1p(-fraction) : null;
  }

  /** The displayed curve's load at a hold time, or null where it is not above zero. */
  loadAt(seconds: number): number | null {
    const tail = Math.max(0, seconds - this.join);
    const load = this.cmf + this.slope * (Math.min(seconds, this.join) - this.tail * Math.expm1(-tail / this.tail));
    return load > 0 ? load : null;
  }

  /** Seconds the full fitted exponential gives at a load (predictions use it, not the displayed curve, whose straight
   *  heavy end lies below it); null at or below its asymptote. */
  historyHold(loadLb: number): number | null {
    const x = (this.cmf + this.slope * this.join - loadLb) / (this.slope * this.tail);
    return x > -1 ? Math.max(0, this.join - this.tail * Math.log1p(x)) : null;
  }

  /** The full fitted exponential's load at a hold time, including the heavy end; null where not above zero. */
  historyLoadAt(seconds: number): number | null {
    const atJoin = this.cmf + this.slope * this.join;
    const load = atJoin - this.slope * this.tail * Math.expm1((this.join - seconds) / this.tail);
    return load > 0 ? load : null;
  }

  /** Integrated performance: the area under the curve from 0 to 270 s, in lb·s. */
  get capacity(): number {
    return this.area(0, CAPACITY_END);
  }

  /** The area under the non-negative curve between two hold times, in lb·s. */
  area(start: number, end: number): number {
    const zero = this.hold(0);
    const integral = (seconds: number): number => {
      if (zero !== null) seconds = Math.min(seconds, zero);
      const head = Math.min(seconds, this.join);
      const tail = Math.max(0, seconds - this.join);
      const asymptote = this.cmf + this.slope * (this.join + this.tail);
      return head * (this.cmf + this.slope * head / 2) + asymptote * tail + this.slope * this.tail ** 2 * Math.expm1(-tail / this.tail);
    };
    return integral(end) - integral(start);
  }
}
