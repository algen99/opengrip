// One hand's session ring on the Launcher, as SVG text. The ring shows the recent zone balance;
// the centre shows the recommended (or picked) zone and its session count. Picking needs no script: each open slice is
// focusable; the stylesheet pops the focused one out and shows its centre view, and its start link becomes tappable a
// moment later, so a second tap starts the session.
import { floatText, fixedText, shortText } from "../data/format";
import { escapeHtml, url } from "./html";
import { handLabel, ZONE_MARKS, ZONES } from "../training/zones";

/** Slice sizes: recent counts, with a thin slice kept for unused zones so each stays selectable. */
export function ringShares(counts: readonly number[], floorShare = 0.05): number[] {
  const empty = counts.filter((n) => n === 0).length;
  const total = counts.reduce((a, b) => a + b, 0);
  if (!total) return counts.map(() => 1 / counts.length);
  const rest = 1 - floorShare * empty;
  return counts.map((n) => (n ? rest * n / total : floorShare));
}

/** SVG path of a ring sector between angles a0 < a1 (radians, clockwise from 12 o'clock) about (50, 50). */
export function donutSector(a0: number, a1: number, inner = 24, outer = 46): string {
  a1 = Math.min(a1, a0 + 2 * Math.PI - 1e-4); // a full circle would collapse the arc
  const large = a1 - a0 > Math.PI ? 1 : 0;
  const at = (r: number, a: number) => `${fixedText(50 + r * Math.sin(a), 2)} ${fixedText(50 - r * Math.cos(a), 2)}`;
  const o = floatText(outer), i = floatText(inner); // floats with a decimal: "49.0"
  return `M${at(outer, a0)}A${o} ${o} 0 ${large} 1 ${at(outer, a1)}L${at(inner, a1)}A${i} ${i} 0 ${large} 0 ${at(inner, a0)}Z`;
}

export type RingInput = {
  gripper: string; side: string; unit: string;
  counts: number[]; allowed: string[]; focus: string;
  resting: boolean; curve: boolean; // Curve convolution in effect: the slices start a run
};

/** The ring's SVG: the slices (the recommended one drawn last) and one centre view per zone. */
export function ringSvg({ gripper, side, unit, counts, allowed, focus, resting, curve }: RingInput): string {
  const inner = 29, outer = 49, markR = 39, arcR = 25.5, k = 1.3;
  const who = handLabel(side).toLowerCase();
  const slices: string[] = [];
  const outlines: Record<string, string> = {};
  const shares = ringShares(counts);
  let start = 0;
  ZONES.forEach(({ slug, title }, i) => {
    const share = shares[i];
    const a0 = 2 * Math.PI * start, a1 = 2 * Math.PI * (start + share);
    const middle = (a0 + a1) / 2;
    const dx = fixedText(3.5 * Math.sin(middle), 2), dy = fixedText(-3.5 * Math.cos(middle), 2);
    const shift = ` style="--dx:${dx};--dy:${dy}"`;
    const mark = share >= 0.07
      ? `<text x="${fixedText(50 + markR * Math.sin(middle), 2)}" y="${fixedText(50 - markR * Math.cos(middle), 2)}">${ZONE_MARKS[slug]}</text>` : "";
    const css = `slice ${slug}${slug === focus ? " focus" : ""}`;
    const path = donutSector(a0, a1, inner, outer);
    const body = `<path d="${path}"/>${mark}`;
    if (!resting && allowed.includes(slug)) {
      const action = curve ? `Start Curve convolution · ${title}` : `Start ${title}`;
      const go = escapeHtml(url(curve ? "/curve" : "/train", { gripper, side, zone: slug, unit }));
      outlines[slug] = `<path class="ring-outline when-picked" d="${path}" style="transform:translate(${dx}px,${dy}px)"/>`;
      slices.push(`<g class="${css}" tabindex="0" role="button" aria-label="Pick ${title}, ${who}"${shift}>` +
                  `${body}<a class="go" data-swap href="${go}" aria-label="${action}, ${who}"><path d="${path}"/></a></g>`);
    } else {
      slices.push(`<g class="${css} closed"${shift}>${body}</g>`);
    }
    start += share;
  });
  const top = ZONES.findIndex((z) => z.slug === focus);
  const ordered = [...slices.slice(0, top), ...slices.slice(top + 1), slices[top]];

  // Inner ring: the zone's sessions among the recent 30, six arcs (a balanced share), one more per session beyond.
  const arcs = (total: number, filled: number, balanced = 6): string => {
    const gap = Math.min(0.12, 0.3 * Math.PI / total);
    let out = "";
    for (let i = 0; i < total; i++) {
      const a = 2 * Math.PI * i / total + gap, b = 2 * Math.PI * (i + 1) / total - gap;
      out += `<path class="day-arc${i >= balanced ? " over" : i < filled ? " on" : ""}" ` +
             `d="M${fixedText(50 + arcR * Math.sin(a), 2)} ${fixedText(50 - arcR * Math.cos(a), 2)}` +
             `A${shortText(arcR)} ${shortText(arcR)} 0 0 1 ${fixedText(50 + arcR * Math.sin(b), 2)} ${fixedText(50 - arcR * Math.cos(b), 2)}"/>`;
    }
    return out;
  };
  const centre = (slug: string, idle: boolean): string => {
    const index = ZONES.findIndex((z) => z.slug === slug);
    const n = counts[index];
    const words = ZONES[index].title.replace("/", "/ ").split(" ");
    const lift = 3.5 * k * (words.length - 1);
    const lines = words.map((w, i) => `<tspan x="50" dy="${i === 0 ? "0" : shortText(7 * k)}">${escapeHtml(w)}</tspan>`).join("");
    return arcs(Math.max(6, n), n)
      + (idle ? `<text class="ring-days when-idle" x="50" y="${fixedText(50 - 11 * k - lift, 2)}">next</text>` : "")
      + `<text class="ring-centre" x="50" y="${fixedText(50 - 4 * k - lift, 2)}">${lines}</text>`
      + `<text class="ring-days" x="50" y="${fixedText(50 + 5 * k + lift, 2)}">${n} session${n === 1 ? "" : "s"}</text>`
      + `<text class="ring-days when-picked" x="50" y="${fixedText(50 + 11 * k + lift, 2)}">tap again</text>`;
  };
  const views = ZONES.map(({ slug }) => `<g class="zone-view ${slug}${slug === focus ? " default" : ""}">` +
                                        `${outlines[slug] ?? ""}${centre(slug, slug === focus)}</g>`).join("");
  return `<svg class="launch-ring" viewBox="-1.5 -1.5 103 103" role="group" aria-label="${handLabel(side)} sessions">` +
         `${ordered.join("")}${views}</svg>`;
}
