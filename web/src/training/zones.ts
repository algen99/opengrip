// The five training zones and the names the pages use for hands and zones.

export type Zone = { slug: string; title: string; seconds: number };

/** Power to Endurance, with each zone's target hold (s). session_number 1–5 is the zone's index + 1. */
export const ZONES: readonly Zone[] = [
  { slug: "power", title: "Power", seconds: 30 },
  { slug: "power-strength", title: "Power/Strength", seconds: 60 },
  { slug: "strength", title: "Strength", seconds: 100 },
  { slug: "strength-endurance", title: "Strength/Endurance", seconds: 150 },
  { slug: "endurance", title: "Endurance", seconds: 210 },
];
export const SLUGS = ZONES.map((z) => z.slug);
/** The first hold each zone's load is chosen for (s), Power to Endurance: Grip Gains' typical targets on 20 of its
 *  screens (four hands), rounded a little up. */
export const TIMER_SECONDS = [31, 70, 94, 141, 215] as const;
/** Each zone's window of hold times (s), Power to Endurance: where a fresh hold at the zone's load lands. */
export const WINDOWS: readonly [number, number][] = [[30, 40], [54, 72], [90, 120], [135, 160], [180, 240]];
/** Reps per zone, Power to Endurance. */
export const ZONE_REPS = [6, 5, 5, 4, 4] as const;
/** A hold's zone: the first bound it is under (47 s Power, 48 s Power/Strength). */
const ZONE_BOUNDS = [48, 82, 129, 180, Infinity] as const;
export const ZONE_MARKS: Record<string, string> = {
  power: "P", "power-strength": "P/S", strength: "S", "strength-endurance": "S/E", endurance: "E",
};

export const zoneIndex = (seconds: number): number => ZONE_BOUNDS.findIndex((bound) => seconds < bound);
export const zoneOf = (slug: string): number => SLUGS.indexOf(slug);

/** A device name in title case: each run of letters starts upper case ("edge 2" → "Edge 2", "o'neil" → "O'Neil"). */
export function title(text: string): string {
  return text.replace(/\p{L}+/gu, (word) => word[0].toUpperCase() + word.slice(1).toLowerCase());
}

/** "Left hand", "Right hand", or "Both hands" for a two-handed device's single line (side "both"). */
export const handLabel = (side: string): string => (side === "both" ? "Both hands" : `${title(side)} hand`);

