<script lang="ts">
  // The session setup: the prescription for one hand and zone, with Advanced
  // settings that redraw the forecast as they change, and Start.
  import { tick } from "svelte";
  import type { Forecast, SetupPage } from "../app/app";
  import { url } from "../ui/html";
  import { wheel } from "../ui/wheel";
  import { fieldsOf, type Actions } from "./actions";
  import ForecastBlock from "./ForecastBlock.svelte";
  import RunHead from "./RunHead.svelte";

  let { page, act }: { page: SetupPage; act: Actions } = $props();
  // svelte-ignore state_referenced_locally
  let forecast: Forecast = $state(page.forecast);
  // svelte-ignore state_referenced_locally
  let step = $state(page.load.step);
  let form: HTMLFormElement;
  let pending = 0;

  /** A slider shows its value at once (Number(value).toFixed(decimals) + suffix). */
  function echo(input: HTMLInputElement) {
    const out = form.querySelector<HTMLOutputElement>(`output[for="${input.id}"]`);
    if (out) out.textContent = Number(input.value).toFixed(Number(out.dataset.decimals || 0)) + (out.dataset.suffix || "");
  }

  /** A change in Advanced settings: shortly after, the forecast for the new settings, and each coefficient's bounds
   *  and clamped value, which the other sliders take on (the coefficients bound each other). */
  function live(event: Event) {
    const input = event.target as HTMLInputElement;
    if (input.dataset.fineFor) {
      const box = form.elements.namedItem(input.dataset.fineFor) as HTMLInputElement;
      step = input.checked ? box.dataset.fine! : box.dataset.coarse!;
      if (!input.checked && box.value) box.value = String(Math.round(Number(box.value) * 2) / 2); // back onto the 0.5 grid
    }
    echo(input);
    clearTimeout(pending);
    pending = window.setTimeout(async () => {
      const next = act.forecast(fieldsOf(form));
      if (!next) return; // e.g. an empty load while typing
      forecast = next;
      await tick();
      for (const mark of next.marks) {
        const slider = form.elements.namedItem(mark.key) as HTMLInputElement | null;
        if (!slider || slider === document.activeElement) continue; // the slider in hand keeps its value
        slider.min = mark.min;
        slider.max = mark.max;
        slider.value = mark.value;
        echo(slider);
      }
    }, 120);
  }
</script>

<div class="page-head"><h1>Session</h1>
  <a class="button secondary rect" href={url("/launcher", { gripper: page.gripper, unit: page.unit }) + "#launch-pad"}>Back to Launcher</a></div>
{#if page.notice}<p class="notice" role="alert">{page.notice}</p>{/if}
<form method="post" action="/timer" data-live="/train/forecast" data-swap="follow" bind:this={form} onsubmit={act.follow} oninput={live}><input
  type="hidden" name="gripper" value={page.gripper}><input type="hidden" name="side" value={page.side}><input type="hidden" name="unit"
  value={page.unit}><input type="hidden" name="zone" value={page.zone}><input type="hidden" name="page" value="train">{#if page.nuclearOffer}<input
  type="hidden" name="nuclear" value={page.nuclearOffer}>{/if}
<article class="panel run {page.zone}"><RunHead zone={page.zoneTitle} gripper={page.gripper} side={page.side} chips={page.chips}
  load={forecast.load} summary={`${forecast.detail} · ${forecast.total}`} /><div
  id="forecast"><ForecastBlock {forecast} /></div></article>
<details class="panel section advanced"><summary>Advanced settings</summary><div class="advanced-grid">
  <div class="adv-field"><label for="load">Load ({page.unit})</label>
    <input id="load" type="number" name="load" min="0" {step} value={page.load.value} required data-coarse="0.5" data-fine={page.load.fineStep}
      data-wheel-max={page.load.wheelMax} use:wheel={step}>
    <label class="check fine"><input type="checkbox" data-fine-for="load" checked={page.load.fine}>
      Allow fractional increments ({page.load.fineStep} {page.unit})</label></div>
  {#each page.sliders as s (s.name)}<div class="adv-field slider {s.css}"><div class="adv-head"><label for={s.name}>{s.label}</label><output
    for={s.name} data-decimals={s.decimals} data-suffix={s.suffix}>{s.value}{s.suffix}</output></div><input id={s.name} type="range" name={s.name}
    min={s.min} max={s.max} step={s.step} value={s.value}>{#if s.css}<div class="ends"><span>Easier</span><span>Harder</span></div>{/if}{#if
    s.note}<p class="muted">{s.note}</p>{/if}</div>{/each}</div></details></form>
