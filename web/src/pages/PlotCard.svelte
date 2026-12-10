<script lang="ts">
  // A Recap card with one plot for every hand together (the performance gauge, the trends): its title, explanation,
  // plot and date slider.
  import type { Plotted } from "../app/recap";
  import Info from "./Info.svelte";
  import TimeRail from "./TimeRail.svelte";
  let { id, title, about, start, redraw }: { id: string; title: string; about: string; start: Plotted;
    redraw: (q: Record<string, string>) => Plotted | null } = $props();
  // svelte-ignore state_referenced_locally
  let plot = $state(start.plot);
</script>

<article class="panel section" {id}><div class="card-title"><h2>{title}</h2><Info text={about} /></div><div
  class="plot">{@html plot}</div>{#if start.rail}<TimeRail rail={start.rail} {redraw} onplot={(p) => { plot = p.plot; }} />{/if}</article>
