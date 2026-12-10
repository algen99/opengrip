<script lang="ts" module>
  export type Status = { label: string; value: string; ok?: boolean };
  export type Line = { device: string; side: string; sessions: number; cmf: string };
  export type Tap = { what: string; where: string; ms: number };
</script>

<script lang="ts">
  // Below Settings on the preview addresses only ("next" and "ref"), for checking a test version: how its parts
  // started, the last taps and how fast each showed, each hand's sustained max force, and on "ref" the reference data
  // loaded again.
  let { rows, lines, total, taps, variant, onreference }: {
    rows: Status[]; lines: Line[]; total: number; taps: Tap[]; variant: string; onreference: () => void;
  } = $props();
</script>

<section class="panel preview-checks">
  <h2>Preview checks</h2>
  <table class="skeleton">
    <tbody>
      {#each rows as row (row.label)}
        <tr><th scope="row">{row.label}</th><td>{row.ok === false ? "✗ " : row.ok ? "✓ " : ""}{row.value}</td></tr>
      {/each}
    </tbody>
  </table>
  {#if taps.length}
    <table class="taps">
      <caption>Last taps, newest first: from the tap to the next frame drawn (targets: 100 ms for a tap, 300 ms for a screen)</caption>
      <thead><tr><th scope="col">Tapped</th><th scope="col">Page shown</th><th scope="col">ms</th></tr></thead>
      <tbody>
        {#each taps as tap, i (i)}
          <tr><td>{tap.what}</td><td>{tap.where}</td><td>{tap.ms}</td></tr>
        {/each}
      </tbody>
    </table>
  {/if}
  <p class="total">{total} session{total === 1 ? "" : "s"}</p>
  {#if lines.length}
    <table class="lines">
      <thead><tr><th scope="col">Device</th><th scope="col">Hand</th><th scope="col">Sessions</th><th scope="col">Sustained max force</th></tr></thead>
      <tbody>
        {#each lines as line (line.device + line.side)}
          <tr><td>{line.device}</td><td>{line.side}</td><td>{line.sessions}</td><td>{line.cmf}</td></tr>
        {/each}
      </tbody>
    </table>
  {/if}
  {#if variant === "ref"}
    <p><button type="button" onclick={onreference}>Reload reference data</button></p>
  {/if}
</section>
