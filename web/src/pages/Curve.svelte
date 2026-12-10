<script lang="ts">
  // Curve convolution: the run's setup, then the run itself, redrawn as its clock runs.
  import type { CurvePage } from "../app/curve";
  import { curveScreen } from "../app/curve";
  import { handLabel, title } from "../training/zones";
  import type { Actions } from "./actions";
  let { page, act }: { page: CurvePage; act: Actions } = $props();
  // svelte-ignore state_referenced_locally
  let now = $state(act.now());
  $effect(() => {
    if (page.kind !== "curve-run") return;
    const timer = setInterval(() => { now = act.now(); }, 200);
    return () => clearInterval(timer);
  });
  const screen = $derived(page.kind === "curve-run" ? curveScreen(page.run, now) : null);
</script>

{#if page.kind === "curve-choose"}
  <h1>Curve convolution</h1><a href="/launcher#launch-pad">Choose a hand in the Launcher</a>
{:else if page.kind === "curve-setup"}
  <h1>Curve convolution</h1>
  <form method="post" action="/curve" data-swap="follow" onsubmit={act.follow}><input type="hidden" name="version" value={page.version}><input
    type="hidden" name="gripper" value={page.gripper}><input type="hidden" name="side" value={page.side}><input type="hidden" name="unit"
    value={page.unit}><input type="hidden" name="opener" value={page.opener}><input type="hidden" name="zone" value={page.zone}>{#each page.holds as hold (hold.name)}<input
    type="hidden" name={hold.name} value={hold.value}>{/each}
  <article class="panel section curve-plan-card">
    <div class="curve-head"><b>{title(page.gripper)} · {handLabel(page.side)}</b>{#if page.rows.length}<span>Weight <b>{page.rows[0].load}</b></span><span>Target
      <b>{page.target} s</b></span><span>Holds <b>{page.rows.length}</b></span><span>Total time <b>{page.total}</b></span><span class="progress">Progress target
      <b>{page.growth} s</b></span>{/if}</div>
    {#if page.forecast}<div class="plot">{@html page.forecast}</div>{/if}
    {#if page.target}<p class="curve-target">{page.target}<span>s</span></p>{/if}
    <button class="start" name="action" value="start">Start</button>
    <fieldset class="rest-choice"><legend>Rest between holds</legend><div class="choices">{#each page.rests as v (v)}<label><input type="radio" name="rest"
      value={v} checked={v === page.rest}><span>{v} s</span></label>{/each}</div></fieldset>
    <label class="check"><input type="checkbox" name="skip" value="1">Skip warm-up</label>
  </article>
  </form>
  {#if page.rows.length}
    <article class="panel section curve-holds"><div class="curve-head"><b>{title(page.gripper)} · {handLabel(page.side)}</b><span>Holds <b>{page.rows.length}</b></span><span>Rest
      <b>{page.rest} s</b></span></div>
      <ol>{#each page.rows as row, i (i)}<li><i class="zone-dot {row.slug}"></i><span class="index">{i + 1}</span><b class="load">{row.load}</b><span
        class="aim"><b>{row.target} s</b><small>{row.window}</small></span></li>{/each}</ol>
      <p class="muted note">{page.notes[0]}</p>
      {#if page.warning}<p class="notice">{page.warning}</p>{/if}
      <p class="muted note">{page.notes[1]}</p>
    </article>
    <article class="panel section curve-force"><h2>Your force curve</h2><div class="plot">{@html page.curve}</div>
      <p class="muted note">The purple line is where the holds are expected to land on your curve.</p></article>
  {:else}
    <p class="muted note">{"The opener uses your force curve. Later loads come from previous tired holds on this hand and device when available."}</p>
  {/if}
{:else if screen && page.kind === "curve-run"}
  <h1>Curve convolution</h1><article class="panel timer section"><h2>{screen.heading}</h2>
    <p>{title(page.run.gripper)} · {handLabel(page.run.side)} · {screen.description}</p>
    <p class="timer-clock"><span class="clock-tick">{screen.clock}</span>{" s"}</p>
    <form class="actions" method="post" action="/curve" data-swap="follow" onsubmit={act.follow}><input type="hidden" name="version"
      value={page.version}>{#if screen.controls === "warm"}<button name="action" value="warm">Complete warm-up hold</button><button class="secondary"
      name="action" value="skip">Skip warm-up</button>{:else if screen.controls === "wait-first"}Get ready{:else if screen.controls === "wait"}Rest between
      holds{:else}<label>Actual load ({page.run.unit}) <input type="number" min="0" step="any" name="actual_load" value={screen.load} required></label><button
      name="action" value="hold">Record hold</button>{/if}</form>
    <p class="muted note">{screen.completed} of {screen.total} holds saved</p>
    <form method="post" action="/curve" data-swap="follow" onsubmit={act.follow}><input type="hidden" name="version" value={page.version}><button
      class="secondary" name="action" value="finish">{screen.completed ? "End run" : "Cancel run"}</button></form></article>
{/if}
