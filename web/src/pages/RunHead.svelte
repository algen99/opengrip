<script lang="ts">
  // Every session screen's header: the session type (zone), then device · hand, the load (bigger) and the rest of the
  // summary when given, then mode chips or details.
  import { handLabel, title } from "../training/zones";
  let { zone, gripper, side, chips = { sick: false, nuclear: false, extra: false }, detail = "", load = "", summary = "" }:
    { zone: string; gripper: string; side: string; chips?: { sick: boolean; nuclear: boolean; extra: boolean }; detail?: string; load?: string; summary?: string } =
      $props();
</script>

<div class="run-head">{#if zone}<span class="zone-chip">{zone}</span>{/if}<h2>{title(gripper)} · {handLabel(side)}</h2>
  {#if load}<p class="run-load">{load}</p>{/if}{#if summary}<p class="run-summary">{summary}</p>{/if}{#if detail}<div class="run-more"><p>{detail}</p></div>
  {:else if chips.sick || chips.nuclear || chips.extra}<div class="run-more">{#if chips.sick}<span class="mode-chip sick">☣ Sick Day</span>{/if}{#if chips.nuclear}<span
    class="mode-chip nuclear">☢ Nuclear mode</span>{/if}{#if chips.extra}<span class="mode-chip extra">Extra session · not in the curve or graphs</span>{/if}</div>{/if}</div>
