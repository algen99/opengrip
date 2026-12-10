<script lang="ts">
  // The views of Training for climbing, in swipe order.
  import { url } from "../ui/html";
  let { active, gripper, unit }: { active: string; gripper: string; unit: string } = $props();
  const views = [["launch", "/launcher", "Launcher", "left"], ["metrics", "/metrics", "Recap", "right"],
                 ["climb", "/climbing", "Activity log", "left"]] as const;
</script>

<nav class="training-switch" data-auto-hide={active !== "launch" ? "" : undefined} aria-label="Training view">
  {#each views as [key, path, label, side] (key)}<a class={side} data-swap href={url(path, { gripper, unit })}
    aria-current={key === active ? "page" : undefined}><span class="visually-hidden">{label}</span></a>{/each}
</nav>
