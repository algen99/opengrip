<script lang="ts">
  // A slice of a hand that already trained today: rest and come back tomorrow, or an extra session (saved, but out of
  // the force curve and the graphs).
  import type { TrainedTodayPage } from "../app/app";
  import RunHead from "./RunHead.svelte";
  let { page }: { page: TrainedTodayPage } = $props();
  const times = $derived(page.count === 1 ? "once" : page.count === 2 ? "twice" : `${page.count} times`);
</script>

<div class="page-head"><h1>Session</h1></div>
<article class="panel run trained-today {page.zone}"><RunHead zone={page.zoneTitle} gripper={page.gripper} side={page.side} />
  <p class="ticks big" aria-hidden="true">{"✓".repeat(Math.min(page.count, 5))}</p>
  <h3>This hand has trained today</h3>
  <p>It trained {times} today. Rest and come back tomorrow.</p>
  <p class="muted">Another session today is saved, but it does not build your force curve and stays out of the graphs.</p>
  <div class="run-buttons"><a class="button rect" data-swap href={page.proceed}>Proceed anyway</a>
    <a class="button secondary rect" data-swap href={page.back}>Back to Launcher</a></div></article>
