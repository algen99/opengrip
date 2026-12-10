<script lang="ts">
  // The set at a glance: what each rep held against its target.
  import type { RepCell } from "../app/app";
  let { cells }: { cells: RepCell[] } = $props();
</script>

<div class="rep-grid">{#each cells as cell (cell.label)}<span class="rep-cell {cell.state}"><b>{cell.label}</b><span><i>{cell.held}</i> / {cell.target} s</span></span>{/each}</div>
