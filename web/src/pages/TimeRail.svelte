<script lang="ts">
  // A two-handle date slider: the band and dates follow the handles at once; shortly after, the plot is
  // redrawn for the new dates, and the address keeps them, so a reload opens on the same window.
  import type { Plotted, Rail } from "../app/recap";
  let { rail, redraw, onplot }: { rail: Rail; redraw: (query: Record<string, string>) => Plotted | null; onplot: (p: Plotted) => void } = $props();
  // svelte-ignore state_referenced_locally
  let lo = $state(rail.lo), hi = $state(rail.hi);
  let timer = 0;
  const day = (offset: number) => new Date(Date.parse(rail.first + "T00:00:00Z") + offset * 86_400_000);
  const label = (offset: number) => { const d = day(offset); return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`; };

  function moved(which: "lo" | "hi", value: number) {
    // The handles never cross: pushing one past the other carries the other along.
    if (which === "lo") { lo = value; if (lo > hi) hi = lo; } else { hi = value; if (hi < lo) lo = hi; }
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      const query = Object.fromEntries(new URLSearchParams(location.search));
      query[`${rail.key}_from`] = day(lo).toISOString().slice(0, 10);
      query[`${rail.key}_to`] = day(hi).toISOString().slice(0, 10);
      history.replaceState(null, "", `?${new URLSearchParams(query)}${location.hash}`);
      const next = redraw({ ...query, card: rail.key });
      if (next) onplot(next);
    }, 80);
  }
</script>

<div class="time-rail" data-card={rail.key} data-first={rail.first}><p class="time-labels"><b class="time-range">{label(lo)} – {label(hi)}</b></p><div
  class="time-slider" style="--from:{(lo / rail.span).toFixed(4)};--to:{(hi / rail.span).toFixed(4)}"><input type="range" min="0" max={rail.span} step="1"
  value={lo} aria-label="Start date" oninput={(e) => moved("lo", Number(e.currentTarget.value))}><input type="range" min="0" max={rail.span} step="1"
  value={hi} aria-label="End date" oninput={(e) => moved("hi", Number(e.currentTarget.value))}></div></div>
