<script lang="ts">
  // The forecast the setup redraws as settings change: the first-hold target and its goals, a
  // summary, Start, the rep chart and the rep grid, and each coefficient's bounds for the sliders.
  import type { Forecast } from "../app/app";
  import { shortText } from "../data/format";
  import RepGrid from "./RepGrid.svelte";
  let { forecast }: { forecast: Forecast } = $props();
</script>

<div class="run-top"><div class="run-status"><p class="run-phase">Session target</p><p class="timer-clock">{forecast.first}<span>{" s"}</span></p>{#if
  forecast.goals.length}<div class="goals">{#each forecast.goals as [label, seconds, css] (css)}<span class="goal {css}">{label} <b>{shortText(seconds)} s</b></span>{/each}</div>{/if}</div><div class="run-actions"><div
  class="run-buttons"><button class="start" name="action" value="start">Start</button></div></div></div>{@html forecast.chart}<RepGrid
  cells={forecast.grid} />{#each forecast.marks as m (m.key)}<i hidden data-bound={m.key} data-min={m.min} data-max={m.max} data-value={m.value}></i>{/each}
