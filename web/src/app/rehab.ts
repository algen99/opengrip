// The rehab timer for tendonitis (the user's protocol, 7 December 2026). Four sets to failure with one light weight,
// daily, at 5 s lifting and 5 s lowering. Set 1 aims at 150 s under tension (200 s when the tendonitis is severe): its
// first half should be about pain free, its second half may bring mild discomfort. After 60 s of rest, set 2 aims at
// 55 % of set 1's time and sets 3 and 4 at 35 % (the protocol's 50–60 % and 30–40 %). Nothing is saved.

export const REHAB_FIRST = { mild: 150, severe: 200 } as const;
export const REHAB_SETS = 4;
export const REHAB_SHARES = [100, 55, 35, 35] as const; // % of set 1, as whole percents: 35 × 170 / 100 is exactly 59.5
export const REHAB_REST = 60; // s between sets
export const REHAB_READY = 10; // s to get into position before set 1
export const CADENCE = 5; // s lifting, then s lowering

/** A rehab run: set 1's aim (s), the sets done (s each), and when the current set starts (s, on the clock). */
export type Rehab = { first: number; held: number[]; ready: number };

export type RehabScreen = {
  done: boolean; holding: boolean; set: number; // the current set, 1–4
  caption: string; big: number; // "Get ready", "Rest", "Set 2 of 4"; the seconds counted down, or held so far
  cadence: string; // "Lift 4" / "Lower 2" while holding
  note: string; // what the set should feel like
  targets: number[];
};

export const startRehab = (first: number, now: number): Rehab => ({ first, held: [], ready: now + REHAB_READY });

/** Each set's aim: set 1's own, the others a share of set 1 as done (of its aim until then). */
export const rehabTargets = (r: Rehab): number[] =>
  REHAB_SHARES.map((share, i) => (i === 0 ? r.first : Math.round((share * (r.held[0] ?? r.first)) / 100)));

/** Hit failure: the set's whole seconds are kept and the rest starts; after the fourth set the run is done. */
export function failRehab(r: Rehab, now: number): Rehab {
  if (now < r.ready || r.held.length >= REHAB_SETS) return r;
  return { ...r, held: [...r.held, Math.floor(now - r.ready)], ready: now + REHAB_REST };
}

export function rehabScreen(r: Rehab, now: number): RehabScreen {
  const targets = rehabTargets(r), done = r.held.length >= REHAB_SETS, set = Math.min(r.held.length + 1, REHAB_SETS);
  const base = { done, set, targets, cadence: "", note: "" };
  if (done) return { ...base, holding: false, caption: "Done", big: 0 };
  if (now < r.ready) return { ...base, holding: false, caption: r.held.length ? "Rest" : "Get ready", big: Math.ceil(r.ready - now) };
  const held = Math.floor(now - r.ready), target = targets[set - 1];
  // Lift for the first 5 s of each 10, lower for the next 5; the number counts down the seconds left of the move.
  const lifting = Math.floor(held / CADENCE) % 2 === 0;
  const cadence = `${lifting ? "Lift" : "Lower"} ${CADENCE - (held % CADENCE)}`;
  const note = held >= target ? "Past the target: keep going to failure"
    : set > 1 ? `To failure, about ${target} s`
    : held < target / 2 ? "First half: about pain free" : "Second half: mild discomfort is fine";
  return { ...base, holding: true, caption: `Set ${set} of ${REHAB_SETS}`, big: held, cadence, note };
}
