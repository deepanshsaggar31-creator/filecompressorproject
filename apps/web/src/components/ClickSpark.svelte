<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    sparkColor?: string[];
    sparkCount?: number;
    sparkRadius?: number;
    duration?: number;
    class?: string;
    children: Snippet;
  }

  let {
    sparkColor = ['#6366f1', '#10b981', '#ffffff'],
    sparkCount = 8,
    sparkRadius = 24,
    duration = 380,
    class: className = '',
    children,
  }: Props = $props();

  let wrapEl = $state<HTMLSpanElement | null>(null);

  function spawn(event: PointerEvent) {
    if (!wrapEl) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    const rect = wrapEl.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const size = sparkRadius * 2 + 24;
    const canvas = document.createElement('canvas');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    Object.assign(canvas.style, {
      position: 'absolute',
      left: `${x - size / 2}px`,
      top: `${y - size / 2}px`,
      width: `${size}px`,
      height: `${size}px`,
      pointerEvents: 'none',
      zIndex: '40',
    });
    wrapEl.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      canvas.remove();
      return;
    }

    const start = performance.now();
    const cx = size / 2;
    const cy = size / 2;
    const draw = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const ease = 1 - Math.pow(1 - p, 3);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);
      for (let i = 0; i < sparkCount; i++) {
        const angle = (Math.PI * 2 * i) / sparkCount;
        const r0 = ease * sparkRadius * 0.65;
        const r1 = r0 + (1 - p) * 10;
        ctx.strokeStyle = sparkColor[i % sparkColor.length];
        ctx.globalAlpha = 1 - p;
        ctx.lineWidth = 1.8 * (1 - p * 0.5);
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(angle) * r0, cy + Math.sin(angle) * r0);
        ctx.lineTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
        ctx.stroke();
      }
      if (p < 1) {
        requestAnimationFrame(draw);
      } else {
        canvas.remove();
      }
    };
    requestAnimationFrame(draw);
  }
</script>

<span
  bind:this={wrapEl}
  role="presentation"
  onpointerdown={spawn}
  class="relative inline-flex {className}"
>
  {@render children()}
</span>
