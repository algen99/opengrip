<script lang="ts">
  // A refused action or address, with what went wrong.
  let { status, message }: { status: string; message: string } = $props();
</script>

<h1>{status}</h1><p>{message}</p><p><a href="/">Back</a></p>
