<script lang="ts">
  interface Props {
    to: number;
    from?: number;
    duration?: number;
    decimals?: number;
    separator?: string;
    prefix?: string;
    suffix?: string;
    class?: string;
  }

  let {
    to,
    from = 0,
    duration = 0.85,
    decimals = 0,
    separator = '',
    prefix = '',
    suffix = '',
    class: className = '',
  }: Props = $props();

  let display = $state(0);

  $effect(() => {
    const target = to;
    const startVal = from;
    const ms = Math.max(120, duration * 1000);
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (reduced) {
      display = target;
      return;
    }

    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      const eased = 1 - Math.pow(1 - t, 3);
      display = startVal + (target - startVal) * eased;
      if (t < 1) {
        raf = requestAnimationFrame(tick);
      } else {
        display = target;
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  });

  function formatNumber(val: number): string {
    const fixed = val.toFixed(decimals);
    if (!separator) return fixed;
    const [whole, frac] = fixed.split('.');
    const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, separator);
    return frac !== undefined ? `${grouped}.${frac}` : grouped;
  }
</script>

<span class={className}>{prefix}{formatNumber(display)}{suffix}</span>
