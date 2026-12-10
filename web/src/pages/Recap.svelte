<script lang="ts">
  // The Recap: this week, the performance gauge and the trends (devices set to FDP or FDS), the device, its current
  // values and its cards.
  import type { RecapView } from "../app/app";
  import { INFO, sideName, type Plotted } from "../app/recap";
  import ComparePane from "./ComparePane.svelte";
  import HandCard from "./HandCard.svelte";
  import Info from "./Info.svelte";
  import PlotCard from "./PlotCard.svelte";
  import ViewSwitch from "./ViewSwitch.svelte";
  let { page, redraw }: { page: RecapView; redraw: (q: Record<string, string>) => Plotted | null } = $props();
  const name = (side: string) => side[0].toUpperCase() + side.slice(1);
  const about = "Choose a hand and two dates to compare its fitted curve through each date.";
</script>

<div class="page-head"><h1>Recap</h1><ViewSwitch active="metrics" gripper={page.gripper} unit={page.unit} /></div>
{@html page.week}
{#if page.combined}<PlotCard id="combined" title="Performance gauge" about={INFO.combined} start={page.combined} {redraw} />{/if}
{#each page.trends as card (card.id)}<PlotCard id={card.id} title={card.title} about={card.about} start={card} {redraw} />{/each}
{@html page.picker}
<article class="panel section"><div class="metrics totals"><div class="metric pair-metric session-total"><span>Total sessions</span><small>{`First session: ${page.totals.first}`}</small><div class="lr">{#each page.sides as side (side)}<div class={side}><strong>{page.totals.counts[side]}</strong><small>{sideName(side)}</small></div>{/each}</div></div>{#each
  page.totals.values as metric (metric.name)}<div class="metric pair-metric"><span>{metric.name} <i class="unit">({metric.units})</i></span><div
  class="lr">{#each page.sides as side (side)}<div class={side}><strong>{metric.values[side]}</strong><small>{sideName(side)}</small></div>{/each}</div></div>{/each}</div></article>
{#each page.cards as card (card.id)}<HandCard {card} sides={page.sides} {redraw} />{/each}
<article class="panel section recap-card" id="comparison"><div class="card-head"><div class="card-title"><h2>Force curve comparator</h2><Info
  text={about} /></div><div class="hand-controls">{#if page.sides.length > 1}<div class="hand-switch" role="group" aria-label="Force curve comparator hands">{#each
  page.sides as side, i (side)}<input type="radio" name="compare-hand" id="comparison-{side}" value={side} checked={i === 0}><label class={side}
  for="comparison-{side}">{name(side)}</label>{/each}</div>{/if}</div></div><div class="plot">{#each page.comparison as pane (pane.side)}<ComparePane {pane} {redraw} />{/each}</div><p
  class="empty no-hand">Choose a hand.</p></article>
