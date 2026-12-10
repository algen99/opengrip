<script lang="ts">
  // The rehab timer (src/app/rehab.ts): the protocol explained, how bad the tendonitis is, then four sets to failure
  // timed as the grip session is, with the lift and lower cadence and the rest between sets. Nothing is saved: leaving
  // the page ends the run.
  import type { RehabPage } from "../app/app";
  import { failRehab, REHAB_FIRST, REHAB_REST, rehabScreen, startRehab, type Rehab } from "../app/rehab";
  import { cue, keepAwake } from "../ui/cues";
  import type { Actions } from "./actions";
  import RepGrid from "./RepGrid.svelte";

  let { page, act }: { page: RehabPage; act: Actions } = $props();
  let first: number = $state(REHAB_FIRST.mild);
  let run: Rehab | null = $state(null);
  let armed = $state(false); // End session: a second tap on "Tap again to end session"
  // svelte-ignore state_referenced_locally
  let now = $state(act.now());
  $effect(() => {
    const timer = setInterval(() => { now = act.now(); }, 100);
    return () => clearInterval(timer);
  });
  const screen = $derived(run ? rehabScreen(run, now) : null);
  const cells = $derived(screen ? screen.targets.map((target, i) => {
    const held = run!.held[i];
    const state = held !== undefined ? `done ${held >= target ? "reached" : "short"}` : i === screen.set - 1 && !screen.done ? "now" : "";
    return { label: `Set ${i + 1}`, state, held: held !== undefined ? String(held) : "–", target: String(target) };
  }) : []);

  // 3, 2, 1 before a set, the start of the set, each change of move, and the set's target: as the grip session cues.
  let last: { holding: boolean; big: number; cadence: string } | null = null;
  $effect(() => {
    const s = screen, prev = last;
    const cur = s ? { holding: s.holding, big: s.big, cadence: s.cadence.split(" ")[0] } : null;
    last = cur;
    if (!s || !cur || !prev || s.done) return;
    if (!s.holding) {
      if (!prev.holding && s.big !== prev.big && [1, 2, 3].includes(s.big)) cue("count", page.cues);
    } else if (!prev.holding) {
      cue("go", page.cues);
    } else if (s.big !== prev.big && s.big === s.targets[s.set - 1]) {
      cue("target", page.cues);
    } else if (cur.cadence !== prev.cadence) {
      cue("count", page.cues);
    }
  });
  $effect(() => {
    void keepAwake(!!run && page.cues.includes("wake"));
    return () => void keepAwake(false);
  });

  function start() {
    run = startRehab(first, act.now());
    armed = false;
  }
</script>

<div class="page-head"><h1>Rehab timer</h1></div>
{#if !run || !screen}
  <article class="panel rehab-intro">
    <h2>For tendonitis</h2>
    <p>Four sets to failure with one light weight, every day. Move slowly: 5 seconds lifting, 5 seconds lowering. The
      timer counts the moves for you.</p>
    <p><b>First, find the right movement.</b> The protocol only works with a training implement and a movement that load
      the damaged area. Try different implements and different movements: the one that brings on the tendonitis pain is
      the one to use for all four sets.</p>
    <p><b>Set 1:</b> choose a weight you can keep moving for about 150 seconds, or about 200 seconds if the tendonitis is
      severe. The first half should be about pain free; mild tendonitis discomfort in the second half is fine. Keep going
      past the target if you can, until failure.</p>
    <p><b>Sets 2 to 4:</b> after {REHAB_REST} seconds of rest each, to failure again with the same weight: set 2 lasts
      about 55% of set 1's time, sets 3 and 4 about 35%.</p>
    <p>Err on the side of lighter rather than heavier. Relief usually comes within 3–5 days and full resolution within
      2–4 weeks; the longer you have had the tendonitis, the longer it takes. Nothing is saved.</p>
    <fieldset class="rest-choice"><legend>How bad is it?</legend><div class="choices">
      <label><input type="radio" name="severity" value={REHAB_FIRST.mild} bind:group={first}><span>Mild · {REHAB_FIRST.mild} s</span></label>
      <label><input type="radio" name="severity" value={REHAB_FIRST.severe} bind:group={first}><span>Severe · {REHAB_FIRST.severe} s</span></label>
    </div></fieldset>
    <div class="run-buttons"><button type="button" class="start" onclick={start}>Start</button></div>
  </article>
{:else if screen.done}
  <article class="panel run rehab">
    <div class="run-head"><h2>Rehab done</h2><p class="run-summary">Four sets to failure. Same again tomorrow.</p></div>
    <RepGrid {cells} />
    <div class="run-buttons"><button type="button" class="start" onclick={() => (run = null)}>Done</button></div>
  </article>
{:else}
  <article class="panel run running rehab">
    <div class="run-head"><h2>Rehab</h2><p class="run-summary">{screen.note || `Set ${screen.set} aims at about ${screen.targets[screen.set - 1]} s`}</p></div>
    <div class="run-top"><div class="run-status"><p class="run-phase">{screen.caption}</p><p class="timer-clock"><span
      class="clock-tick">{screen.big}</span><span>{" s"}</span></p>{#if screen.holding}<p class="rehab-cadence {screen.cadence.split(' ')[0].toLowerCase()}">{screen.cadence}</p>{:else}<p
      class="rehab-cadence placeholder" aria-hidden="true">0</p>{/if}</div>
      <div class="run-buttons">{#if screen.holding}<button type="button" class="fail" onclick={() => { run = failRehab(run!, act.now()); armed = false; }}>Hit failure</button>{/if}</div></div>
    <RepGrid {cells} />
    <div class="run-end">{#if armed}<button type="button" class="end" onclick={() => (run = null)}>Tap again to end session</button><p
      class="muted">Nothing is saved.</p>{:else}<button type="button" class="end" onclick={() => (armed = true)}>End session</button>{/if}</div>
  </article>
{/if}
