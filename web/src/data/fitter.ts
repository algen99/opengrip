// Which sessions the force-curve fit uses and with which weights, around the WebAssembly fit. Fits are
// kept by their exact inputs, and a hand's history by its sessions, so a page that asks again costs nothing.
import type { Fit as NativeFit, Point } from "../lib/fit";
import { WINDOW } from "../lib/fit";
import { Fit } from "./curve";
import { duration, eligible, type Session } from "./session";

/** 2^(-index / 10) for index 0..59, as the C library's exp2 gives them, written with digits that read back bit for
 *  bit. JavaScript's Math.pow(2, x) differs from them in the last bit for 6 of them. */
export const RECENCY: readonly number[] = [1.0, 0.9330329915368074, 0.8705505632961241, 0.8122523963562356, 0.757858283255199, 0.7071067811865476, 0.6597539553864471, 0.6155722066724582, 0.5743491774985174, 0.5358867312681466, 0.5, 0.4665164957684037, 0.43527528164806206, 0.40612619817811774, 0.37892914162759955, 0.3535533905932738, 0.32987697769322355, 0.3077861033362291, 0.2871745887492587, 0.2679433656340733, 0.25, 0.23325824788420185, 0.217637640824031, 0.2030630990890589, 0.18946457081379978, 0.1767766952966369, 0.16493848884661177, 0.1538930516681145, 0.1435872943746294, 0.13397168281703664, 0.125, 0.11662912394210093, 0.1088188204120155, 0.10153154954452945, 0.09473228540689989, 0.08838834764831845, 0.08246924442330589, 0.07694652583405726, 0.0717936471873147, 0.06698584140851832, 0.0625, 0.05831456197105048, 0.05440941020600775, 0.050765774772264724, 0.04736614270344993, 0.04419417382415922, 0.04123462221165296, 0.03847326291702863, 0.03589682359365735, 0.03349292070425915, 0.03125, 0.02915728098552524, 0.027204705103003875, 0.025382887386132362, 0.023683071351724965, 0.02209708691207961, 0.02061731110582648, 0.019236631458514314, 0.017948411796828673, 0.016746460352129577];

/** One eligible session of a hand's history, with the fit before it and the fit after it. */
export type HistoryRow = { session: Session; count: number; before: Fit | null; after: Fit | null };
type Replay = { recent: Session[]; count: number; previous: Fit | null };
type Kept = { sessions: readonly Session[]; rows: HistoryRow[]; state: Replay; partial?: boolean };

export class Fitter {
  /** Damage probes count half. */
  probeWeight = 0.5;
  private fits = new Map<string, Fit | null>();
  private histories: Kept[] = [];

  constructor(private readonly native: NativeFit) {}

  isProbe(s: Session): boolean {
    return !!this.probeWeight && s.mode === "probe" && !eligible(s);
  }

  /** The fit of a hand's sessions (oldest first): its last 60 eligible sessions and damage probes, the newest weighing
   *  1 and each older one 2^(-1/10) less; a probe weighs probeWeight times as much. */
  fit(sessions: readonly Session[]): Fit | null {
    const recent = sessions.filter((s) => eligible(s) || this.isProbe(s)).slice(-WINDOW);
    const points: Point[] = [...recent].reverse().map((s, index) =>
      [s.weight, duration(s), RECENCY[index] * (this.isProbe(s) ? this.probeWeight : 1)]);
    const key = points.flat().join(",");
    let fit = this.fits.get(key);
    if (fit === undefined) {
      const found = this.native(points);
      fit = found ? new Fit(found) : null;
      this.fits.set(key, fit);
      if (this.fits.size > 4096) this.fits.delete(this.fits.keys().next().value!);
    }
    return fit;
  }

  /** Every eligible session of a hand with the fit before it and after it. One fit per
   *  session, so results are kept by their sessions (the latest 24 histories); a history that extends a kept one (a new
   *  session) continues from it, an edit or a deletion starts over. */
  history(sessions: readonly Session[]): HistoryRow[] {
    return this.extend(sessions, () => false).rows;
  }

  /** Work on a hand's history ahead of time until `stop()` says so (the page is idle no longer); the part done is
   *  kept, and history() continues from it. Returns whether the whole history is ready. */
  warm(sessions: readonly Session[], stop: () => boolean): boolean {
    return this.extend(sessions, stop).sessions.length === sessions.length;
  }

  private extend(sessions: readonly Session[], stop: () => boolean): Kept {
    const same = (kept: readonly Session[], length: number) => kept.length === length && kept.every((s, i) => s === sessions[i]);
    const exact = this.histories.find((k) => same(k.sessions, sessions.length));
    if (exact) return exact;
    let start: Kept | undefined;
    for (const kept of this.histories) {
      if ((start?.sessions.length ?? 0) < kept.sessions.length && kept.sessions.length <= sessions.length
          && same(kept.sessions, kept.sessions.length)) start = kept;
    }
    let { recent, count, previous } = start?.state ?? { recent: [] as Session[], count: 0, previous: null as Fit | null };
    const rows = [...(start?.rows ?? [])];
    let done = start?.sessions.length ?? 0;
    for (; done < sessions.length; done++) {
      const session = sessions[done];
      if (this.isProbe(session)) {
        recent = [...recent, session].slice(-WINDOW); // it shapes the next fit, but is not an observation itself
        continue;
      }
      if (!eligible(session)) continue;
      if (done > (start?.sessions.length ?? 0) && stop()) break;
      count += 1;
      recent = [...recent, session].slice(-WINDOW);
      const current = this.fit(recent);
      rows.push({ session, count, before: previous, after: current });
      previous = current;
    }
    const kept: Kept = { sessions: sessions.slice(0, done), rows, state: { recent, count, previous }, partial: done < sessions.length };
    if (start?.partial) this.histories.splice(this.histories.indexOf(start), 1); // a part done ahead of time, now extended
    this.histories.push(kept);
    if (this.histories.length > 24) this.histories.shift();
    return kept;
  }
}
