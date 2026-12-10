<script lang="ts">
  // The Launcher: the device tiles and, for the chosen device, its modes and one ring per hand.
  import type { LauncherPage } from "../app/app";
  import { title } from "../training/zones";
  import { wheel } from "../ui/wheel";
  import type { Actions } from "./actions";
  import Info from "./Info.svelte";
  import ModeSquare from "./ModeSquare.svelte";
  import ViewSwitch from "./ViewSwitch.svelte";

  let { page, act }: { page: LauncherPage; act: Actions } = $props();

  // A hard climb's Nuclear default counts its minutes down, and the page is drawn again when they run out.
  const shown = performance.now();
  let passed = $state(0);
  $effect(() => {
    if (page.countdown === null) return;
    const tick = setInterval(() => { passed = Math.floor((performance.now() - shown) / 1000); }, 200);
    const end = setTimeout(act.redraw, page.countdown * 1000 + 150);
    return () => { clearInterval(tick); clearTimeout(end); };
  });
  const minutes = $derived(page.countdown === null ? 0 : Math.ceil(Math.max(0, page.countdown - passed) / 60));
  const about = $derived("Tap a slice to pick a zone, tap it again to start. Sick Day: holds are recorded but left out of your " +
    `curve and metrics (${page.sickUsed} this year). Nuclear mode: a session right after climbing, with the ` +
    `holds adjusted for fatigue (${page.nuclearUsed} this year). ` +
    (page.squares.some((square) => square.css === "whole-curve") ? "Curve convolution: each session runs as five " +
      "holds down the whole curve; you choose the rest when it starts. " : "") + "Tap a mode to see its name, tap it " +
    "again to switch it. Modes switch off when you pick another device. After a climb logged at RPE 6 or " +
    "more, Nuclear mode is on for 90 minutes unless you switch it off; the box at the top right counts the " +
    "minutes down.");
</script>

<div class="page-head"><h1>Launcher</h1><ViewSwitch active="launch" gripper={page.gripper} unit={page.unit} /></div>
<nav class="tile-row" id="gripper" aria-label="Gripper" style={page.picker.style}>
  {#each page.picker.tiles as tile (tile.name)}<a class="big-tile gripper-tile" style="--tile:{tile.colour}"
    aria-current={tile.current ? "true" : undefined} data-swap href={tile.href}><span style="--chars:{Math.max(tile.name.length, 1)}">{tile.label}</span></a>{/each}
  {#if page.picker.addable}<details class="big-tile add-tile"><summary aria-label="Add a training device">+</summary><form
      class="filters" method="post" action="/devices" onsubmit={act.submit}><label>Device<input name="name" maxlength="10" required></label><fieldset
      class="hands-choice"><legend>Held with</legend><label><input type="radio" name="hands" value="one" checked> One hand at a time</label><label><input
      type="radio" name="hands" value="both"> Both hands together</label></fieldset><button>Add</button></form>{#each page.picker.removable as key (key)}<form
      method="post" action="/devices" onsubmit={act.submit}><input type="hidden" name="action" value="remove"><input type="hidden" name="name" value={key}><button
      class="secondary">Remove {title(key)}</button></form>{/each}</details>{/if}
</nav>
{#if !page.gripper}
  <article class="panel section"><p>Add your first training device with the + tile.</p></article>{@html page.habits}
{:else}
  <article class="panel section launch{page.panelClass}" id="launch-pad" style={page.panelStyle || undefined}><div class="page-head">
    <div class="card-title"><h2>Session picker</h2><Info text={about} /></div>
    {#if page.countdown !== null}<p class="nuclear-countdown"><span aria-hidden="true">☢</span><span class="clock-tick">{minutes}</span> min</p>{/if}<div
      class="mode-squares">{#each page.squares as square, i (square.css)}<ModeSquare {square} {act} />{#if i === 0 && page.resumeCurve}<a
      class="button" href="/curve">Resume Curve convolution</a>{/if}{/each}</div>{#if page.later.length}<p class="opens-later">{#each page.later as l (l.mode)}<span
      class={l.mode} aria-label="{l.name}: {l.text}"><b aria-hidden="true">{l.symbol}</b>{l.text}</span>{/each}</p>{/if}</div>
    {#if page.notice}<p class="notice saved" role="status">{page.notice}</p>{/if}{#if page.paused}<p class="notice" role="status">{page.paused}</p>{/if}
    <div class="launch-pair{page.single ? ' single' : ''}">
      {#each page.hands as hand (hand.side)}
        {#if hand.kind === "first"}
          <figure class="launch-hand" data-side={hand.side}><figcaption>{hand.label}</figcaption><div class="first-hold"><p><b>First session.</b>{" Pick a load you could hold for about a minute and hang on until you fail. The hold should last 20 to 240 s; it sets your starting force curve."}</p>{#if hand.retry}<p class="retry">{hand.retry}</p>{/if}<form method="post" action="/timer" data-swap="follow"
            onsubmit={act.follow}><input type="hidden" name="action" value="start"><input type="hidden" name="gripper" value={hand.gripper}><input
            type="hidden" name="side" value={hand.side}><input type="hidden" name="unit" value={hand.unit}><input type="hidden" name="zone"
            value="strength"><input type="hidden" name="reps" value="1"><input type="hidden" name="rest" value="20"><input type="hidden" name="page"
            value="train"><div class="first-load"><span>Load ({hand.unit})</span><input type="number" name="load" min="0" step="0.5" value={hand.value}
            required data-wheel-max={hand.wheelMax} use:wheel={"0.5"}></div><button>Start first hold</button></form></div></figure>
        {:else}
          <figure class="launch-hand{hand.ticks ? ' done' : ''}" data-side={hand.side}><figcaption>{hand.label}{#if hand.ticks}<span class="ticks"
            aria-label="Trained today, {hand.ticks} session{hand.ticks === 1 ? '' : 's'}">{"✓".repeat(Math.min(hand.ticks, 5))}</span>{/if}</figcaption>{@html
            hand.svg}{#each hand.status as line, i (i)}{#if line.kind === "retry"}<p class="retry">{line.text}</p>{:else}<small
            class="line-status">{line.text}</small>{/if}{/each}</figure>
        {/if}
      {/each}
    </div>{@html page.picked}
  </article>{@html page.habits}
{/if}
