<script lang="ts">
  import type { BadgeType } from '../types/cmpz';

  interface Props {
    type: BadgeType;
    size?: 'sm' | 'md' | 'lg';
  }

  let { type, size = 'md' }: Props = $props();

  const BADGE_PALETTE: Record<
    BadgeType,
    { fill: string; stroke: string; fold: string; label: string; text: string }
  > = {
    HUFF: {
      fill: 'rgba(239, 68, 68, 0.14)',
      stroke: 'rgba(239, 68, 68, 0.55)',
      fold: 'rgba(239, 68, 68, 0.35)',
      label: 'HUFF',
      text: '#FCA5A5',
    },
    LZW: {
      fill: 'rgba(99, 102, 241, 0.16)',
      stroke: 'rgba(99, 102, 241, 0.60)',
      fold: 'rgba(99, 102, 241, 0.40)',
      label: 'LZW',
      text: '#C7D2FE',
    },
    BWT: {
      fill: 'rgba(16, 185, 129, 0.14)',
      stroke: 'rgba(16, 185, 129, 0.55)',
      fold: 'rgba(16, 185, 129, 0.35)',
      label: 'BWT',
      text: '#6EE7B7',
    },
    CMPZ: {
      fill: 'rgba(161, 161, 170, 0.14)',
      stroke: 'rgba(161, 161, 170, 0.45)',
      fold: 'rgba(161, 161, 170, 0.30)',
      label: 'CMPZ',
      text: '#D4D4D8',
    },
  };

  const DIMENSIONS = {
    sm: { width: 32, height: 38, fontSize: 8.2 },
    md: { width: 40, height: 48, fontSize: 9.8 },
    lg: { width: 48, height: 58, fontSize: 11.2 },
  };

  const palette = $derived(BADGE_PALETTE[type]);
  const dim = $derived(DIMENSIONS[size]);
</script>

<svg
  width={dim.width}
  height={dim.height}
  viewBox="0 0 40 48"
  fill="none"
  aria-label="{type} format badge"
  class="shrink-0"
>
  <path
    d="M5 1.5H27.5L38.5 12.5V43.5C38.5 45.1569 37.1569 46.5 35.5 46.5H5C3.34315 46.5 2 45.1569 2 43.5V4.5C2 2.84315 3.34315 1.5 5 1.5Z"
    fill={palette.fill}
    stroke={palette.stroke}
    stroke-width="1.25"
  />
  <path
    d="M27.5 1.5V10.5C27.5 11.6046 28.3954 12.5 29.5 12.5H38.5"
    fill={palette.fold}
    stroke={palette.stroke}
    stroke-width="1.25"
    stroke-linejoin="round"
  />
  <text
    x="20.25"
    y="34"
    text-anchor="middle"
    fill={palette.text}
    font-family="JetBrains Mono, ui-monospace, monospace"
    font-weight="600"
    font-size={dim.fontSize}
    letter-spacing="0.02em"
  >
    {palette.label}
  </text>
</svg>
