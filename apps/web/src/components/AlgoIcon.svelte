<script lang="ts">
  import type { AlgorithmId } from '../types/cmpz';

  interface Props {
    algorithm: AlgorithmId | 'cmpz';
    size?: number;
    color?: string;
    class?: string;
  }

  let { algorithm, size = 15, color, class: className = '' }: Props = $props();
</script>

{#if algorithm === 'huffman'}
  <svg
    width={size}
    height={size}
    viewBox="0 0 18 18"
    fill="none"
    stroke={color ?? 'currentColor'}
    stroke-width="1.4"
    stroke-linecap="square"
    stroke-linejoin="miter"
    aria-hidden="true"
    class={className}
  >
    <circle cx="9" cy="3.2" r="1.6" />
    <path d="M9 4.8V8.2" />
    <path d="M4.2 8.2H13.8" />
    <path d="M4.2 8.2V12.2" />
    <path d="M13.8 8.2V12.2" />
    <circle cx="4.2" cy="14" r="1.6" />
    <circle cx="13.8" cy="14" r="1.6" />
  </svg>
{:else if algorithm === 'lzw'}
  <svg
    width={size}
    height={size}
    viewBox="0 0 18 18"
    fill="none"
    stroke={color ?? 'currentColor'}
    stroke-width="1.4"
    stroke-linecap="square"
    stroke-linejoin="miter"
    aria-hidden="true"
    class={className}
  >
    <path d="M5.5 3H3V15H5.5" />
    <path d="M12.5 3H15V15H12.5" />
    <rect x="6.5" y="5" width="5" height="3.2" />
    <rect x="6.5" y="9.8" width="5" height="3.2" />
  </svg>
{:else if algorithm === 'bwt'}
  <svg
    width={size}
    height={size}
    viewBox="0 0 18 18"
    fill="none"
    stroke={color ?? 'currentColor'}
    stroke-width="1.4"
    stroke-linecap="square"
    stroke-linejoin="miter"
    aria-hidden="true"
    class={className}
  >
    <path d="M3 4.5H15" />
    <path d="M5 9H15" />
    <path d="M3 9H3.8" />
    <path d="M3 13.5H11" />
    <path d="M13.2 13.5H15" />
    <path d="M12.8 2.8L15 4.5L12.8 6.2" />
  </svg>
{:else}
  <svg
    width={size}
    height={size}
    viewBox="0 0 18 18"
    fill="none"
    stroke={color ?? 'currentColor'}
    stroke-width="1.4"
    stroke-linecap="square"
    stroke-linejoin="miter"
    aria-hidden="true"
    class={className}
  >
    <path d="M3.5 2.5H11L14.5 6V15.5H3.5V2.5Z" />
    <path d="M11 2.5V6H14.5" />
    <path d="M6.5 9.5H11.5" />
    <path d="M6.5 12.2H9.5" />
  </svg>
{/if}
