<script lang="ts">
  // A small "?" square that opens an explanation.
  let { text }: { text: string } = $props();
</script>

<details class="info"><summary aria-label="About this">?</summary><p class="info-pop">{text}</p></details>
