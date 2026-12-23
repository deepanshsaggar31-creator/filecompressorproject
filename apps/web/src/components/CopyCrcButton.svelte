<script lang="ts">
  import { Check, Copy, ShieldCheck } from 'lucide-svelte';
  import DecryptedText from './DecryptedText.svelte';

  interface Props {
    crc32: string;
    labelPrefix?: string;
    verifiedIcon?: boolean;
  }

  let { crc32, labelPrefix, verifiedIcon = false }: Props = $props();
  let copied = $state(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(crc32);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = crc32;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    copied = true;
    window.setTimeout(() => (copied = false), 1600);
  }
</script>

<button
  type="button"
  onclick={handleCopy}
  title="Copy CRC-32 checksum {crc32}"
  aria-label="Copy CRC-32 checksum {crc32}"
  class="group inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 tabular-mono text-xs text-[#F8FAFC] hover:bg-white/10 transition-colors cursor-pointer whitespace-nowrap"
>
  {#if verifiedIcon}
    <ShieldCheck class="h-3.5 w-3.5 text-[#10B981] shrink-0" />
  {/if}
  {#if labelPrefix}
    <span class="text-[#71717A]">{labelPrefix}</span>
  {/if}
  <DecryptedText
    text={crc32}
    animateOn="hover"
    speed={28}
    maxIterations={8}
    characters="0123456789ABCDEF"
    class="tabular-mono"
    encryptedClass="tabular-mono text-[#6366F1]"
  />
  {#if copied}
    <Check class="h-3.5 w-3.5 text-[#10B981]" />
  {:else}
    <Copy class="h-3 w-3 text-[#71717A] transition-colors group-hover:text-[#F8FAFC]" />
  {/if}
</button>
