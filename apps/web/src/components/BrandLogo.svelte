<script lang="ts">
  import { onMount } from 'svelte';

  interface Props {
    light?: boolean;
    onNavigate?: () => void;
  }

  let { light = false, onNavigate }: Props = $props();
  let videoEl = $state<HTMLVideoElement | null>(null);
  const LOGO_VIDEO_SRC = '/assets/aistudio/isometric_10f002e6.mp4';

  onMount(() => {
    const video = videoEl;
    if (!video) return;

    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const apply = () => {
      if (mq?.matches) {
        video.pause();
        video.currentTime = 0;
      } else {
        video.play().catch(() => {});
      }
    };
    apply();
    mq?.addEventListener?.('change', apply);
    return () => mq?.removeEventListener?.('change', apply);
  });

  function handleClick(event: MouseEvent) {
    if (!onNavigate) return;
    event.preventDefault();
    onNavigate();
  }
</script>

<a
  href="/"
  onclick={handleClick}
  aria-label="Cmpz Studio — Go to Workspace"
  class="group pointer-events-auto relative z-20 flex shrink-0 items-center gap-3 rounded-lg px-1 py-1 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 {light
    ? 'focus-visible:outline-slate-900'
    : 'focus-visible:outline-[#F8FAFC]'}"
>
  <span
    class="relative flex h-[44px] w-[44px] shrink-0 items-center justify-center overflow-hidden rounded-[10px] {light
      ? 'bg-[#111014] shadow-sm ring-1 ring-slate-900/10'
      : 'bg-transparent'}"
    aria-hidden="true"
  >
    <video
      bind:this={videoEl}
      src={LOGO_VIDEO_SRC}
      autoplay
      muted
      loop
      playsinline
      preload="auto"
      data-testid="brand-logo-video"
      class="h-full w-full object-cover {light
        ? 'scale-[1.08]'
        : 'scale-[1.12] mix-blend-screen brightness-[1.05] contrast-[1.16]'}"
    ></video>
  </span>

  <span class="flex flex-col leading-none transition-opacity duration-150 group-hover:opacity-90">
    <span
      class="font-display text-[16px] font-bold tracking-[-0.025em] leading-[1.15] {light
        ? 'text-[#0F172A]'
        : 'text-[#F8FAFC]'}"
    >
      Cmpz Studio
    </span>
    <span
      class="hidden sm:block text-[11px] font-medium leading-[1.2] tracking-[0.005em] {light
        ? 'text-[#52525B]'
        : 'text-[#71717A]'}"
    >
      Lossless Compression
    </span>
  </span>
</a>
