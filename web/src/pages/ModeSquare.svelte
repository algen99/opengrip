<script lang="ts">
  // A mode as a square showing its symbol: the first tap focuses it and it widens to show its name (CSS), the
  // switch it then reveals turns it on or off. Not available: a grey square, unless it is on.
  import type { Square } from "../app/app";
  import type { Actions } from "./actions";
  let { square, act }: { square: Square; act: Actions } = $props();
</script>

{#if !(square.available || square.on)}
  <div class="mode-square {square.css} disabled" aria-disabled="true" aria-label="{square.name} (not available)"><span
    class="mode-symbol" aria-hidden="true">{square.symbol}</span></div>
{:else}
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="mode-square {square.css}{square.on ? ' on' : ''}" tabindex="0" role="group" aria-label={square.name}><span
    class="mode-symbol" aria-hidden="true">{square.symbol}</span><span class="mode-name">{square.name}<small>{square.on
    ? "On · tap to turn off" : "Tap to turn on"}</small></span><form method="post" action={square.action} data-swap
    onsubmit={act.swap}><button class="mode-go" name="enabled" value={square.on ? "0" : "1"} aria-pressed={square.on ? "true" : "false"}><span
    class="visually-hidden">Turn {square.name} {square.on ? "off" : "on"}</span></button></form></div>
{/if}
