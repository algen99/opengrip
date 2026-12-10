<script lang="ts">
  // The running session: the clock for the current step, redrawn as often as it changes, Hit failure while holding,
  // and below the reps the damage probe and End session. Cues as chosen in Settings.
  import type { RunPage } from "../app/app";
  import { runFigures, runState } from "../app/run";
  import { LB_PER_KG } from "../data/session";
  import { cue, keepAwake } from "../ui/cues";
  import type { Actions } from "./actions";
  import RepGrid from "./RepGrid.svelte";
  import RunHead from "./RunHead.svelte";

  let { page, act }: { page: RunPage; act: Actions } = $props();
  // svelte-ignore state_referenced_locally
  let now = $state(act.now());
  $effect(() => {
    const timer = setInterval(() => { now = act.now(); }, 100);
    return () => clearInterval(timer);
  });
  const screen = $derived(runState(page.workout, now));
  const figures = $derived(runFigures(page.workout));
  const w = $derived(page.workout);
  // End session takes two taps, the second on "Tap again to end session" (a new page, after any action, starts unarmed).
  let armed = $state(false);

  // 3, 2, 1 before a hold, the start of the hold, and its target: given as the big clock passes them.
  let last: { phase: string; big: string; countdown: boolean; caption: string } | null = null;
  $effect(() => {
    const s = screen, prev = last;
    last = { phase: s.phase, big: s.big, countdown: s.countdown, caption: s.caption };
    if (!prev || w.paused !== null) return;
    if (s.phase === "ready") {
      if (prev.phase === "ready" && s.big !== prev.big && ["1", "2", "3"].includes(s.big)) cue("count", page.cues);
    } else if (prev.phase === "ready") {
      cue("go", page.cues);
    } else if (prev.caption === s.caption && prev.countdown && !s.countdown) {
      cue("target", page.cues);
    }
  });
  $effect(() => {
    void keepAwake(page.cues.includes("wake"));
    return () => void keepAwake(false);
  });

  /** The probe warning shows at once, and becomes a modal a frame later (the browser takes a while for that); Esc
   *  continues the session. */
  function modal(dialog: HTMLDialogElement) {
    requestAnimationFrame(() => setTimeout(() => {
      if (!dialog.isConnected) return;
      dialog.close();
      dialog.showModal();
      dialog.querySelector<HTMLButtonElement>('[value="continue"]')?.focus(); // Continue first
    }));
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      dialog.querySelector<HTMLButtonElement>('[value="continue"]')?.click();
    });
  }

</script>

<div class="page-head"><h1>Session</h1></div>
<article class="panel run running {screen.zone}" data-refresh={screen.refresh} data-phase={screen.phase} data-load-kg={(w.load / LB_PER_KG).toFixed(2)} data-cues={page.cues.join(" ")}><RunHead zone={screen.zoneTitle} gripper={w.gripper} side={w.side}
  chips={{ sick: !!w.sick_day, nuclear: w.nuclear, extra: w.extra }} load={screen.load} summary={screen.detail} />
  <div class="run-top"><div class="run-status"><p class="run-phase">{screen.caption}</p><p class="timer-clock">{screen.big.startsWith("+") ? "+" : ""}<span
    class="clock-tick">{screen.big.replace("+", "")}</span><span>{" s"}</span></p>{#if screen.chase}<p class="goal-clock {screen.chase.css}">{screen.chase.text}</p>{:else}<p
    class="goal-clock placeholder" aria-hidden="true">0</p>{/if}{#if screen.held !== null}<p class="hold-clock"><span class="clock-tick">{screen.held}</span><span>{" s held"}</span></p>{:else}<p class="hold-clock placeholder" aria-hidden="true">0<span>{" s held"}</span></p>{/if}</div>
  <form class="run-actions" method="post" action="/timer" data-swap="follow" onsubmit={act.follow}><input type="hidden" name="nonce" value={w.nonce}>
    <div class="run-buttons">{#if screen.holding}<button class="fail" name="action" value="fail">Hit failure</button>{/if}</div>{#if
      screen.warning}<dialog open class="probe-warning" aria-labelledby="probe-title" use:modal><h2 id="probe-title">Below capacity growth target</h2><p>{`Your first hold lasted ${screen.warning.first} s. Your capacity growth target was ${screen.warning.growth} s.`}</p><p>{"Consider saving this hold as a damage probe and coming back more rested tomorrow."}</p><div class="run-buttons">{#if screen.probe}<button class="probe" name="action" value="probe"><span
      aria-hidden="true">🩸</span> Save as damage probe</button>{/if}<button class="secondary" name="action" value="continue">Continue session</button></div></dialog>{/if}</form></div>
  {@html figures.chart}<RepGrid cells={figures.grid} />
  <form class="run-end" method="post" action="/timer" data-swap="follow" onsubmit={act.follow}><input type="hidden" name="nonce" value={w.nonce}>{#if
    screen.probe}<button class="probe" name="action" value="probe"><span aria-hidden="true">🩸</span> Save as damage probe</button>{/if}{#if
    armed}<button class="end" name="action" value={screen.end}>Tap again to end session</button><p class="muted">{screen.kept}</p>{:else}<button
    class="end" type="button" name="action" value={screen.end} onclick={() => (armed = true)}>End session</button>{/if}</form></article>
