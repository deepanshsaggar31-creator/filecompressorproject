<script lang="ts">
  import {
    ArrowDownToLine,
    ArrowUpFromLine,
    ChevronLeft,
    ChevronRight,
    Clock,
    Download,
    Layers,
    Loader2,
    Search,
    Trash2,
  } from 'lucide-svelte';
  import AlgoIcon from './AlgoIcon.svelte';
  import CopyCrcButton from './CopyCrcButton.svelte';
  import CountUp from './CountUp.svelte';
  import DecryptedText from './DecryptedText.svelte';
  import FileBadge from './FileBadge.svelte';
  import SpotlightCard from './SpotlightCard.svelte';
  import { downloadJobArchive } from '../services/api';
  import {
    ALGORITHM_META,
    type AlgorithmId,
    type JobRecord,
    type OperationType,
  } from '../types/cmpz';
  import {
    formatBytes,
    formatDurationMs,
    formatRelativeTime,
    formatSavedBadge,
  } from '../utils/compressionFormat';

  interface Props {
    jobs: JobRecord[];
    onDeleteJob: (id: string) => Promise<void> | void;
  }

  let { jobs, onDeleteJob }: Props = $props();

  const PAGE_SIZE = 6;
  let opFilter = $state<'all' | OperationType>('all');
  let algoFilter = $state<'all' | AlgorithmId>('all');
  let query = $state('');
  let page = $state(1);
  let confirmDeleteId = $state<string | null>(null);
  let downloadingId = $state<string | null>(null);
  let actionError = $state<string | null>(null);

  async function handleDownload(job: JobRecord) {
    actionError = null;
    downloadingId = job.id;
    try {
      await downloadJobArchive(job);
    } catch (err) {
      actionError =
        err instanceof Error ? err.message : 'Unable to download stored archive.';
    } finally {
      downloadingId = null;
    }
  }

  const filtered = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return jobs.filter((job) => {
      if (opFilter !== 'all' && job.operation !== opFilter) return false;
      if (algoFilter !== 'all' && job.algorithm !== algoFilter) return false;
      if (q && !job.filename.toLowerCase().includes(q) && !job.crc32.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  });

  const totalPages = $derived(Math.max(1, Math.ceil(filtered.length / PAGE_SIZE)));
  const currentPage = $derived(Math.min(page, totalPages));
  const startIdx = $derived((currentPage - 1) * PAGE_SIZE);
  const pageRows = $derived(filtered.slice(startIdx, startIdx + PAGE_SIZE));

  const totalSavedKb = $derived(
    Number(
      (
        jobs.reduce(
          (acc, j) =>
            j.operation === 'compress' && j.originalBytes > j.outputBytes
              ? acc + (j.originalBytes - j.outputBytes)
              : acc,
          0
        ) / 1024
      ).toFixed(1)
    )
  );

  function resetFilters() {
    opFilter = 'all';
    algoFilter = 'all';
    query = '';
    page = 1;
  }
</script>

<section class="mx-auto max-w-[1360px] px-5 pt-9 pb-16 sm:px-7">
  <div class="cmpz-enter flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
    <div class="space-y-2">
      <div class="flex items-center gap-2 text-xs font-medium tracking-[0.14em] text-[#6366F1] tabular-mono">
        <span>03</span>
        <span aria-hidden="true" class="text-[#71717A]">·</span>
        <DecryptedText text="HISTORY" animateOn="view" speed={35} maxIterations={10} />
      </div>
      <h1 class="font-display text-[clamp(1.85rem,3vw,2.5rem)] font-bold tracking-tight text-[#F8FAFC] leading-tight">
        Job History
      </h1>
      <p class="text-sm text-[#A1A1AA]">
        Audit every single and batch job with verified byte counts and CRC-32 checksums.
      </p>
    </div>

    <div class="flex flex-wrap items-center gap-4 text-xs">
      <div class="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-[#0c0d12]/70 px-3 py-2">
        <Layers class="h-3.5 w-3.5 text-[#818CF8]" />
        <span class="text-[#A1A1AA]">Records:</span>
        <CountUp to={jobs.length} duration={0.7} class="tabular-mono font-semibold text-[#F8FAFC]" />
      </div>
      <div class="inline-flex items-center gap-2 rounded-lg border border-[#10B981]/30 bg-[#10B981]/10 px-3 py-2">
        <span class="text-[#A1A1AA]">Total saved:</span>
        <span class="tabular-mono font-semibold text-[#10B981]">
          <CountUp to={totalSavedKb} decimals={1} duration={0.9} suffix=" KB" />
        </span>
      </div>
    </div>
  </div>

  <SpotlightCard spotlightColor="#6366f1" intensity={0.07} class="cmpz-enter-delay-1 mt-7">
    <div class="flex flex-col gap-3 border-b border-white/[0.08] p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
      <div class="flex flex-wrap items-center gap-3">
        <div
          role="group"
          aria-label="Filter by operation"
          class="inline-flex items-center rounded-lg border border-white/10 bg-black/35 p-0.5"
        >
          {#each ['all', 'compress', 'decompress'] as const as op (op)}
            {@const active = opFilter === op}
            <button
              type="button"
              aria-pressed={active}
              onclick={() => {
                opFilter = op;
                page = 1;
              }}
              class="rounded-md px-3 py-1.5 text-xs font-medium capitalize whitespace-nowrap cursor-pointer {active
                ? 'bg-[#6366F1] text-[#F8FAFC]'
                : 'text-[#A1A1AA] hover:text-[#F8FAFC]'}"
            >
              {op}
            </button>
          {/each}
        </div>

        <div role="group" aria-label="Filter by algorithm" class="inline-flex items-center gap-1.5">
          {#each ['all', 'huffman', 'lzw', 'bwt'] as const as algo (algo)}
            {@const active = algoFilter === algo}
            {@const label = algo === 'all' ? 'All' : ALGORITHM_META[algo].badge}
            <button
              type="button"
              aria-pressed={active}
              onclick={() => {
                algoFilter = algo;
                page = 1;
              }}
              class="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 tabular-mono text-[11px] font-medium whitespace-nowrap cursor-pointer {active
                ? 'border-[#6366F1] bg-[#6366F1]/18 text-[#F8FAFC]'
                : 'border-white/10 bg-transparent text-[#A1A1AA] hover:border-white/20 hover:text-[#F8FAFC]'}"
            >
              {#if algo !== 'all'}
                <AlgoIcon algorithm={algo} size={13} />
              {/if}
              {label}
            </button>
          {/each}
        </div>
      </div>

      <div class="relative w-full lg:w-72">
        <Search class="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#71717A]" />
        <input
          type="search"
          bind:value={query}
          oninput={() => (page = 1)}
          placeholder="Search filename or CRC-32..."
          aria-label="Search jobs by filename or CRC-32"
          class="w-full rounded-lg border border-white/12 bg-black/40 py-2 pr-3 pl-9 text-xs text-[#F8FAFC] placeholder:text-[#52525B] focus:border-[#6366F1] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6366F1]/40"
        />
      </div>
    </div>

    {#if actionError}
      <div
        role="alert"
        class="mx-5 mt-4 rounded-xl border border-red-500/35 bg-red-500/10 px-3.5 py-2.5 text-xs text-[#FCA5A5]"
      >
        {actionError}
      </div>
    {/if}

    {#if pageRows.length === 0}
      <div class="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
        <p class="text-sm font-medium text-[#F8FAFC]">No matching jobs found</p>
        <p class="text-xs text-[#71717A]">
          Adjust your operation, algorithm, or filename search criteria.
        </p>
        <button
          type="button"
          onclick={resetFilters}
          class="cmpz-btn-secondary mt-1 rounded-lg px-4 py-2 text-xs font-medium cursor-pointer"
        >
          Reset filters
        </button>
      </div>
    {:else}
      <div class="overflow-x-auto">
        <table class="w-full min-w-[940px] border-collapse text-left text-xs">
          <thead>
            <tr class="border-b border-white/[0.08] text-[11px] font-medium text-[#71717A]">
              <th class="py-3 pr-3 pl-5">Algo</th>
              <th class="px-3 py-3">Filename</th>
              <th class="px-3 py-3">Op</th>
              <th class="px-3 py-3 text-right">Original</th>
              <th class="px-3 py-3 text-right">Output</th>
              <th class="px-3 py-3">Savings</th>
              <th class="px-3 py-3 text-right">Time</th>
              <th class="px-3 py-3">CRC-32</th>
              <th class="px-3 py-3 text-right">When</th>
              <th class="py-3 pr-5 pl-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-white/[0.06]">
            {#each pageRows as job (job.id)}
              {@const meta = ALGORITHM_META[job.algorithm]}
              {@const barScale = Math.max(0.04, Math.min(1, Math.max(0, job.savedPercent) / 100))}
              <tr class="transition-colors hover:bg-white/[0.03]">
                <td class="py-3.5 pr-3 pl-5">
                  <FileBadge type={meta.badge} size="sm" />
                </td>
                <td class="max-w-[210px] truncate px-3 py-3.5 font-medium text-[#F8FAFC]">
                  {job.filename}
                </td>
                <td class="px-3 py-3.5">
                  <span class="inline-flex items-center gap-1 tabular-mono text-[11px] text-[#A1A1AA]">
                    {#if job.operation === 'compress'}
                      <ArrowDownToLine class="h-3 w-3 text-[#818CF8]" />
                      CMP
                    {:else}
                      <ArrowUpFromLine class="h-3 w-3 text-[#10B981]" />
                      DEC
                    {/if}
                  </span>
                </td>
                <td class="px-3 py-3.5 text-right tabular-mono text-[#A1A1AA] whitespace-nowrap">
                  {formatBytes(job.originalBytes)}
                </td>
                <td class="px-3 py-3.5 text-right tabular-mono text-[#F8FAFC] whitespace-nowrap">
                  {formatBytes(job.outputBytes)}
                </td>
                <td class="px-3 py-3.5">
                  <div class="flex items-center gap-2.5">
                    <div class="h-1.5 w-16 overflow-hidden rounded-full bg-white/10">
                      <div
                        class="cmpz-bar-fill h-full w-full rounded-full {job.expanded
                          ? 'bg-amber-400'
                          : 'bg-[#10B981]'}"
                        style="transform: scaleX({barScale});"
                      ></div>
                    </div>
                    <span
                      class="tabular-mono font-medium whitespace-nowrap {job.expanded
                        ? 'text-amber-300'
                        : 'text-[#10B981]'}"
                    >
                      {formatSavedBadge(job.savedPercent)}
                    </span>
                  </div>
                </td>
                <td class="px-3 py-3.5 text-right tabular-mono text-[#A1A1AA] whitespace-nowrap">
                  {formatDurationMs(job.durationMs)}
                </td>
                <td class="px-3 py-3.5">
                  <CopyCrcButton crc32={job.crc32} verifiedIcon />
                </td>
                <td class="px-3 py-3.5 text-right tabular-mono text-[#71717A] whitespace-nowrap">
                  <span class="inline-flex items-center gap-1">
                    <Clock class="h-3 w-3" />
                    {formatRelativeTime(job.createdAt)}
                  </span>
                </td>
                <td class="py-3.5 pr-5 pl-3 text-right">
                  {#if confirmDeleteId === job.id}
                    <div class="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onclick={async () => {
                          actionError = null;
                          try {
                            await onDeleteJob(job.id);
                            confirmDeleteId = null;
                          } catch (err) {
                            actionError =
                              err instanceof Error ? err.message : 'Unable to delete job.';
                            confirmDeleteId = null;
                          }
                        }}
                        class="rounded-md bg-red-500/20 px-2 py-1 text-[11px] font-medium text-[#FCA5A5] hover:bg-red-500/30 cursor-pointer"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onclick={() => (confirmDeleteId = null)}
                        class="rounded-md px-1.5 py-1 text-[11px] text-[#71717A] hover:text-[#F8FAFC] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  {:else}
                    <div class="inline-flex items-center justify-end gap-1">
                      <button
                        type="button"
                        disabled={!job.canDownload || downloadingId === job.id}
                        onclick={() => handleDownload(job)}
                        title={job.canDownload
                          ? `Download ${job.filename}.cmpz`
                          : job.operation === 'decompress'
                            ? 'Decompress jobs are not stored'
                            : 'Not stored (created before archive saving)'}
                        aria-label={job.canDownload
                          ? `Download compressed archive for ${job.filename}`
                          : `Archive unavailable for ${job.filename}`}
                        class="inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors {job.canDownload
                          ? 'text-[#A1A1AA] hover:bg-white/[0.08] hover:text-[#6EE7B7] cursor-pointer'
                          : 'text-[#52525B]/60 cursor-not-allowed'}"
                      >
                        {#if downloadingId === job.id}
                          <Loader2 class="h-3.5 w-3.5 animate-spin text-[#6EE7B7]" />
                        {:else}
                          <Download class="h-3.5 w-3.5" />
                        {/if}
                      </button>
                      <button
                        type="button"
                        onclick={() => (confirmDeleteId = job.id)}
                        aria-label="Delete job for {job.filename}"
                        class="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#71717A] hover:bg-white/[0.08] hover:text-[#FCA5A5] transition-colors cursor-pointer"
                      >
                        <Trash2 class="h-3.5 w-3.5" />
                      </button>
                    </div>
                  {/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}

    <div class="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] px-5 py-3.5 text-xs text-[#71717A]">
      <span class="tabular-mono">
        {#if filtered.length === 0}
          Showing 0 of 0
        {:else}
          Showing {startIdx + 1}–{Math.min(startIdx + PAGE_SIZE, filtered.length)} of {filtered.length}
        {/if}
      </span>
      <div class="flex items-center gap-2">
        <button
          type="button"
          disabled={currentPage <= 1}
          onclick={() => (page = Math.max(1, page - 1))}
          class="cmpz-btn-secondary inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium disabled:opacity-40 cursor-pointer"
        >
          <ChevronLeft class="h-3.5 w-3.5" />
          Prev
        </button>
        <button
          type="button"
          disabled={currentPage >= totalPages}
          onclick={() => (page = Math.min(totalPages, page + 1))}
          class="cmpz-btn-secondary inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium disabled:opacity-40 cursor-pointer"
        >
          Next
          <ChevronRight class="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  </SpotlightCard>
</section>
