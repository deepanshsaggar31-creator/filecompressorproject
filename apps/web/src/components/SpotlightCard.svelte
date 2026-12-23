<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    spotlightColor?: string;
    intensity?: number;
    borderColor?: string;
    class?: string;
    children: Snippet;
  }

  let {
    spotlightColor = '#6366f1',
    intensity = 0.12,
    borderColor = 'rgba(255, 255, 255, 0.10)',
    class: className = '',
    children,
  }: Props = $props();

  let el = $state<HTMLDivElement | null>(null);
  let mx = $state(50);
  let my = $state(50);
  let hovering = $state(false);

  function handleMove(event: PointerEvent) {
    if (!el) return;
    const rect = el.getBoundingClientRect();
    mx = event.clientX - rect.left;
    my = event.clientY - rect.top;
    hovering = true;
  }

  function handleLeave() {
    hovering = false;
  }
</script>

<div
  bind:this={el}
  role="presentation"
  onpointermove={handleMove}
  onpointerleave={handleLeave}
  class="relative isolate overflow-hidden rounded-2xl backdrop-blur-md transition-colors duration-200 {className}"
  style="background: rgba(12, 13, 18, 0.80); border: 1px solid {borderColor}; box-shadow: 0 20px 44px -26px rgba(0, 0, 0, 0.72);"
>
  <span
    aria-hidden="true"
    class="pointer-events-none absolute inset-0 -z-10 transition-opacity duration-300"
    style="opacity: {hovering ? 1 : 0}; background: radial-gradient(280px circle at {mx}px {my}px, color-mix(in srgb, {spotlightColor} {Math.round(intensity * 100)}%, transparent), transparent 72%);"
  ></span>
  {@render children()}
</div>
