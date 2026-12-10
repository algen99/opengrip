<script lang="ts">
  // A Recap plot card: Left and Right switches that hide a hand's series (stylesheet), the change
  // badge, the plot and its date slider.
  import type { HandCard, Plotted } from "../app/recap";
  import Info from "./Info.svelte";
  import TimeRail from "./TimeRail.svelte";
  let { card, sides, redraw }: { card: HandCard; sides: string[]; redraw: (q: Record<string, string>) => Plotted | null } = $props();
  // svelte-ignore state_referenced_locally
  let plot = $state(card.plot), badge = $state(card.badge);
  const name = (side: string) => side[0].toUpperCase() + side.slice(1);
</script>

<article class="panel section recap-card" id={card.id}><div class="card-head"><div class="card-title"><h2>{card.title}</h2><Info text={card.about} /></div><div
  class="hand-controls">{#if sides.length > 1}<div class="hand-switch" role="group" aria-label="{card.title} hands">{#each sides as side (side)}<input
  type="checkbox" id="{card.id}-{side}" value={side} checked><label class={side} for="{card.id}-{side}">{name(side)}</label>{/each}</div>{/if}{@html
  badge}</div></div><div class="plot">{@html plot}</div>{#if card.rail}<TimeRail rail={card.rail} {redraw} onplot={(p) => { plot = p.plot; if (p.badge) badge = p.badge; }} />{/if}<p
  class="empty no-hand">Choose a hand.</p></article>
