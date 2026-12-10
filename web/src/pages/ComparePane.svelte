<script lang="ts">
  // One hand of the force curve comparator: its curve through each of two chosen dates.
  import type { Plotted } from "../app/recap";
  import TimeRail from "./TimeRail.svelte";
  let { pane, redraw }: { pane: Plotted & { side: string }; redraw: (q: Record<string, string>) => Plotted | null } = $props();
  // svelte-ignore state_referenced_locally
  let plot = $state(pane.plot);
</script>

<div class="compare-{pane.side}"><div class="comparison-plot">{@html plot}</div>{#if pane.rail}<TimeRail rail={pane.rail} {redraw} onplot={(p) => { plot = p.plot; }} />{/if}</div>
