<script lang="ts">
  import {
    AlertTriangle,
    ArrowRight,
    Check,
    ChevronDown,
    Download,
    FileStack,
    FileText,
    FolderDown,
    Layers,
    Loader2,
    RotateCcw,
    ShieldCheck,
    SlidersHorizontal,
    Trash2,
    Upload,
  } from 'lucide-svelte';
  import AlgoIcon from './AlgoIcon.svelte';
  import ClickSpark from './ClickSpark.svelte';
  import CopyCrcButton from './CopyCrcButton.svelte';
  import CountUp from './CountUp.svelte';
  import DecryptedText from './DecryptedText.svelte';
  import FileBadge from './FileBadge.svelte';
  import ShinyText from './ShinyText.svelte';
  import SpotlightCard from './SpotlightCard.svelte';
  import {
    CmpzApiError,
    compressFile,
    decompressFile,
    triggerBlobDownload,
  } from '../services/api';
  import {
    ALGORITHM_META,
    DEFAULT_COMPRESS_OPTIONS,
    MAX_UPLOAD_BYTES,
    type AlgorithmId,
    type ApiErrorInfo,
    type AuthUser,
    type CompressOptions,
    type CompressionResult,
    type JobRecord,
    type OperationType,
  } from '../types/cmpz';
  import {
    formatBytes,
    formatDurationMs,
    formatRatio,
    formatRelativeTime,
    formatSavedBadge,
  } from '../utils/compressionFormat';

  interface Props {
    user: AuthUser | null;
    jobs: JobRecord[];
    selectedFile: File | null;
    onSelectFile: (file: File | null) => void;
    onJobCreated: () => void;
    onNavigateHistory: () => void;
    onOpenAuth: (mode: 'login' | 'signup') => void;
  }

  let {
    user,
    jobs,
    selectedFile,
    onSelectFile,
    onJobCreated,
    onNavigateHistory,
    onOpenAuth,
  }: Props = $props();

  interface BatchItem {
    id: string;
    file: File;
    status: 'queued' | 'processing' | 'done' | 'error';
    result?: CompressionResult;
    error?: string;
  }

  const FORMAT_LIST = ['TXT', 'JSON', 'LOG', 'CSV', 'BIN', '.CMPZ', '25 MB MAX'];
  const BWT_BLOCKS: readonly (32 | 64 | 128 | 256)[] = [32, 64, 128, 256];
  const MAX_BATCH_FILES = 20;

  let inputEl = $state<HTMLInputElement | null>(null);
  let operation = $state<OperationType>('compress');
  let algorithm = $state<AlgorithmId>('bwt');
  let options = $state<CompressOptions>({ ...DEFAULT_COMPRESS_OPTIONS });
  let detailsOpen = $state(false);
  let dragOver = $state(false);
  let dropHovered = $state(false);
  let processing = $state(false);
  let queue = $state<BatchItem[]>([]);
  let error = $state<ApiErrorInfo | null>(null);
  let liveAnnouncement = $state('');

  $effect(() => {
    if (selectedFile && queue.length === 0) {
      queue = [{ id: `init-${selectedFile.name}`, file: selectedFile, status: 'queued' }];
    }
  });

  function createSampleArticleFile(): File {
    const paragraph =
      'Cmpz Studio performs lossless byte-exact encoding using Canonical Huffman, adaptive LZW dictionaries, and Burrows-Wheeler transforms paired with Move-to-Front, zero-run-length coding, and IEEE CRC-32 checksum verification. ';
    const body = paragraph.repeat(260).slice(0, 56250);
    return new File([body], 'article.txt', { type: 'text/plain' });
  }

  function createSampleBatchFiles(): File[] {
    const article = createSampleArticleFile();
    const logs = new File(
      [
        '[2026-12-22T15:00:01Z] INFO worker=01 status=ok algo=bwt block=64KB ratio=0.0109 crc=0BB16F26\n'.repeat(
          180
        ),
      ],
      'worker-events.log',
      { type: 'text/plain' }
    );
    const json = new File(
      [
        JSON.stringify(
          Array.from({ length: 120 }, (_, i) => ({
            id: i,
            codec: 'bwt',
            lossless: true,
            crcVerified: true,
          }))
        ),
      ],
      'telemetry-batch.json',
      { type: 'application/json' }
    );
    return [article, logs, json];
  }

  const batchSummary = $derived.by(() => {
    const done = queue.filter((q) => q.status === 'done' && q.result);
    const failed = queue.filter((q) => q.status === 'error');
    const queued = queue.filter((q) => q.status === 'queued');
    const totalOrig = done.reduce((acc, q) => acc + (q.result?.originalBytes ?? 0), 0);
    const totalOut = done.reduce((acc, q) => acc + (q.result?.outputBytes ?? 0), 0);
    const totalDuration = done.reduce((acc, q) => acc + (q.result?.durationMs ?? 0), 0);
    const savedBytes = Math.max(0, totalOrig - totalOut);
    const savedPercent = totalOrig > 0 ? (1 - totalOut / totalOrig) * 100 : 0;
    return {
      total: queue.length,
      doneCount: done.length,
      failedCount: failed.length,
      queuedCount: queued.length,
      totalOrig,
      totalOut,
      totalDuration,
      savedBytes,
      savedPercent,
      doneItems: done,
    };
  });

  const singleDoneResult = $derived(
    queue.length === 1 && queue[0].status === 'done' ? queue[0].result ?? null : null
  );
  const hasAnyDone = $derived(batchSummary.doneCount > 0);
  const stepState = $derived(hasAnyDone ? 3 : queue.length > 0 || processing ? 2 : 1);
  const recentJobs = $derived(jobs.slice(0, 3));
  const ratioBarScale = $derived(
    singleDoneResult
      ? Math.max(0.02, Math.min(1, singleDoneResult.operation === 'compress' ? singleDoneResult.ratio : 1))
      : 1
  );

  function addFiles(incoming: File[]) {
    if (incoming.length === 0) return;
    error = null;

    const valid: BatchItem[] = [];
    const oversized: string[] = [];

    for (const file of incoming) {
      if (file.size > MAX_UPLOAD_BYTES) {
        oversized.push(`${file.name} (${formatBytes(file.size)})`);
        continue;
      }
      valid.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${file.name}`,
        file,
        status: 'queued',
      });
    }

    if (oversized.length > 0) {
      error = {
        status: 413,
        title: 'Some files exceed the 25 MB limit',
        message: `Skipped: ${oversized.join(', ')}.`,
      };
    }

    if (valid.length === 0) return;

    const next = [...queue, ...valid].slice(0, MAX_BATCH_FILES);
    if (queue.length + valid.length > MAX_BATCH_FILES) {
      error = {
        status: 400,
        title: `Batch capped at ${MAX_BATCH_FILES} files`,
        message: 'Remove completed items before queueing additional files.',
      };
    }
    queue = next;
    onSelectFile(next[0]?.file ?? null);

    if (incoming.every((f) => f.name.toLowerCase().endsWith('.cmpz'))) {
      operation = 'decompress';
    }

    liveAnnouncement =
      valid.length === 1
        ? `Queued ${valid[0].file.name}, ${formatBytes(valid[0].file.size)}.`
        : `Queued ${valid.length} files for batch ${operation}.`;
  }

  function handleFileInput(event: Event) {
    const target = event.currentTarget as HTMLInputElement;
    const files = target.files ? Array.from(target.files) : [];
    addFiles(files);
    target.value = '';
  }

  function handleDrop(event: DragEvent) {
    event.preventDefault();
    dragOver = false;
    const files = event.dataTransfer?.files ? Array.from(event.dataTransfer.files) : [];
    addFiles(files);
  }

  function removeQueueItem(id: string) {
    queue = queue.filter((item) => item.id !== id);
    onSelectFile(queue[0]?.file ?? null);
  }

  async function processOne(item: BatchItem) {
    queue = queue.map((q) =>
      q.id === item.id ? { ...q, status: 'processing', error: undefined } : q
    );

    try {
      const minDelay = new Promise((resolve) => window.setTimeout(resolve, 260));
      const task =
        operation === 'compress'
          ? compressFile(item.file, algorithm, options)
          : decompressFile(item.file);
      const [res] = await Promise.all([task, minDelay]);
      queue = queue.map((q) => (q.id === item.id ? { ...q, status: 'done', result: res } : q));
    } catch (err) {
      const message =
        err instanceof CmpzApiError
          ? `${err.info.title}: ${err.info.message}`
          : err instanceof Error
            ? err.message
            : 'Unable to process file.';
      queue = queue.map((q) => (q.id === item.id ? { ...q, status: 'error', error: message } : q));
    }
  }

  async function handleRunQueue() {
    const pending = queue.filter((q) => q.status === 'queued' || q.status === 'error');
    if (pending.length === 0 || processing) return;

    error = null;
    processing = true;
    liveAnnouncement = `Processing ${pending.length} ${pending.length === 1 ? 'file' : 'files'}.`;

    for (const item of pending) {
      await processOne(item);
    }

    onJobCreated();
    processing = false;
    liveAnnouncement = `Finished processing ${pending.length} file(s).`;
  }

  function handleDownloadAll() {
    batchSummary.doneItems.forEach((item, idx) => {
      const res = item.result;
      if (!res) return;
      window.setTimeout(() => {
        triggerBlobDownload(res.blob, res.outputFilename);
      }, idx * 180);
    });
  }

  function handleReset() {
    queue = [];
    error = null;
    onSelectFile(null);
    liveAnnouncement = 'Workspace cleared. Ready for next files.';
  }
</script>

<section class="mx-auto max-w-[1360px] px-5 pt-9 pb-16 sm:px-7">
  <div class="sr-only" aria-live="polite" aria-atomic="true">{liveAnnouncement}</div>

  <div class="cmpz-enter flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
    <div class="space-y-2">
      <div class="flex items-center gap-2 text-xs font-medium tracking-[0.14em] text-[#6366F1] tabular-mono">
        <span>01</span>
        <span aria-hidden="true" class="text-[#71717A]">·</span>
        <DecryptedText
          text={operation === 'compress' ? 'COMPRESS' : 'DECOMPRESS'}
          animateOn="view"
          speed={35}
          maxIterations={10}
        />
        {#if queue.length > 1}
          <span class="ml-1 inline-flex items-center gap-1 rounded border border-[#6366F1]/40 bg-[#6366F1]/12 px-1.5 py-0.5 text-[10px] tracking-wider text-[#C7D2FE]">
            <Layers class="h-3 w-3" />
            BATCH · {queue.length}
          </span>
        {/if}
      </div>
      <h1 class="font-display text-[clamp(1.85rem,3vw,2.5rem)] font-bold tracking-tight text-[#F8FAFC] leading-tight">
        Compression Workspace
      </h1>
      <p class="max-w-xl text-sm text-[#A1A1AA]">
        Single or multi-file batch lossless encoding with embedded CRC-32 verification and automatic container detection.
      </p>
    </div>

    <ol aria-label="Workflow progress" class="flex flex-wrap items-center gap-2 text-xs">
      {#each [
        { num: 1, label: 'Add files' },
        { num: 2, label: operation === 'compress' ? 'Compress' : 'Decompress' },
        { num: 3, label: 'Download' },
      ] as step, index (step.num)}
        {@const done = stepState > step.num || (step.num === 3 && hasAnyDone)}
        {@const active = stepState === step.num && !done}
        <li class="flex items-center gap-2">
          <span
            class="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-medium whitespace-nowrap tabular-mono transition-colors {done
              ? 'border-[#10B981]/40 bg-[#10B981]/14 text-[#6EE7B7]'
              : active
                ? 'border-[#6366F1]/55 bg-[#6366F1]/16 text-[#F8FAFC]'
                : 'border-white/[0.08] bg-white/[0.03] text-[#71717A]'}"
          >
            {#if done}
              <Check class="h-3 w-3 text-[#10B981]" />
            {:else}
              <span>{step.num}</span>
            {/if}
            <span class="font-sans">{step.label}</span>
          </span>
          {#if index < 2}
            <ArrowRight class="h-3.5 w-3.5 text-[#52525B]" aria-hidden="true" />
          {/if}
        </li>
      {/each}
    </ol>
  </div>

  <div class="cmpz-enter-delay-1 mt-7 flex flex-wrap items-center gap-4">
    <div
      role="group"
      aria-label="Operation mode"
      class="inline-flex items-center rounded-xl border border-white/10 bg-[#0c0d12]/80 p-1"
    >
      {#each ['compress', 'decompress'] as const as mode (mode)}
        {@const active = operation === mode}
        <button
          type="button"
          aria-pressed={active}
          onclick={() => {
            operation = mode;
            error = null;
            queue = queue.map((q) => ({
              ...q,
              status: 'queued',
              result: undefined,
              error: undefined,
            }));
          }}
          class="rounded-lg px-4 py-1.5 text-xs font-semibold capitalize whitespace-nowrap transition-colors cursor-pointer {active
            ? 'bg-[#6366F1] text-[#F8FAFC]'
            : 'text-[#A1A1AA] hover:text-[#F8FAFC]'}"
        >
          {mode}
        </button>
      {/each}
    </div>

    <span class="inline-flex items-center gap-1.5 text-xs text-[#A1A1AA]">
      <FileStack class="h-3.5 w-3.5 text-[#818CF8]" />
      {operation === 'decompress'
        ? 'Drop one or more .cmpz archives — algorithm header auto-detected.'
        : `Drop 1 file or batch up to ${MAX_BATCH_FILES} files at once.`}
    </span>
  </div>

  <div class="cmpz-enter-delay-2 mt-6 grid gap-6 lg:grid-cols-12 items-start">
    <div class="space-y-5 lg:col-span-8">
      {#if error}
        <div
          role="alert"
          class="flex items-start justify-between gap-3 rounded-2xl border border-red-500/40 bg-red-500/12 px-5 py-4 text-sm text-[#FCA5A5] backdrop-blur-md"
        >
          <div class="flex items-start gap-3">
            <AlertTriangle class="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
            <div>
              <p class="font-semibold text-[#FECACA]">
                {error.status ? `${error.status} · ` : ''}{error.title}
              </p>
              <p class="mt-0.5 text-xs text-[#FCA5A5]/90">{error.message}</p>
            </div>
          </div>
          <button
            type="button"
            onclick={() => (error = null)}
            class="text-xs font-medium text-[#FECACA] hover:underline shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      {/if}

      {#if singleDoneResult}
        <SpotlightCard
          spotlightColor={singleDoneResult.expanded ? '#f59e0b' : '#10b981'}
          intensity={0.12}
          class="cmpz-enter space-y-6 p-6 sm:p-8"
        >
          <div class="flex flex-wrap items-start justify-between gap-4">
            <div class="flex items-center gap-3.5">
              <FileBadge
                type={singleDoneResult.operation === 'compress'
                  ? ALGORITHM_META[singleDoneResult.algorithm].badge
                  : 'CMPZ'}
                size="lg"
              />
              <div>
                <div class="flex flex-wrap items-center gap-2.5 text-xs font-medium text-[#10B981]">
                  <span class="inline-flex items-center gap-1 rounded-md bg-[#10B981]/14 px-2 py-0.5">
                    <Check class="h-3.5 w-3.5" />
                    All done
                  </span>
                  <span class="inline-flex items-center gap-1 tabular-mono text-[11px]">
                    <ShieldCheck class="h-3.5 w-3.5 text-[#10B981]" />
                    <ShinyText text="CRC·VERIFIED" color="#10b981" shineColor="#d1fae5" speed={3.2} />
                  </span>
                  {#if singleDoneResult.mode === 'demo'}
                    <span class="text-[#71717A]">· Local engine</span>
                  {/if}
                </div>
                <h2 class="mt-1.5 font-display text-xl font-bold text-[#F8FAFC] break-all">
                  {singleDoneResult.outputFilename}
                </h2>
              </div>
            </div>

            <div class="text-left sm:text-right">
              <span
                class="inline-block rounded-lg px-3 py-1.5 font-display text-2xl font-bold tabular-mono {singleDoneResult.expanded
                  ? 'bg-amber-500/15 text-amber-300'
                  : 'bg-[#10B981]/14 text-[#10B981]'}"
              >
                {#if singleDoneResult.operation === 'compress'}
                  {singleDoneResult.savedPercent >= 0 ? '-' : '+'}<CountUp
                    to={Math.abs(singleDoneResult.savedPercent)}
                    decimals={2}
                    duration={0.95}
                    suffix="%"
                  />
                {:else}
                  RESTORED
                {/if}
              </span>
              <p class="mt-1 tabular-mono text-xs text-[#A1A1AA]">
                {formatBytes(singleDoneResult.originalBytes)} → {formatBytes(singleDoneResult.outputBytes)}
              </p>
            </div>
          </div>

          {#if singleDoneResult.expanded}
            <div class="flex items-start gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
              <AlertTriangle class="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div>
                {#if singleDoneResult.stored}
                  <span class="font-semibold tabular-mono">STORED RAW</span> — Payload was stored uncompressed (no algorithm bloat). The extra bytes are only the compact <span class="tabular-mono">.cmpz</span> integrity header (magic, algorithm, filename &amp; CRC-32 checksum).
                {:else}
                  <span class="font-semibold tabular-mono">EXPANDED</span> — Payload was compressed, but the compact <span class="tabular-mono">.cmpz</span> integrity header (filename &amp; CRC-32) exceeded the bytes saved on this very small file.
                {/if}
              </div>
            </div>
          {/if}

          <div class="space-y-2.5 rounded-xl border border-white/[0.08] bg-black/30 p-4">
            <div class="flex items-center justify-between text-xs">
              <span class="text-[#A1A1AA]">
                {singleDoneResult.operation === 'compress' ? 'Original size' : 'Archive size'}
              </span>
              <span class="tabular-mono text-[#F8FAFC]">
                {formatBytes(singleDoneResult.originalBytes)}
              </span>
            </div>
            <div class="h-2.5 w-full overflow-hidden rounded-full bg-white/10">
              <div class="cmpz-bar-fill h-full w-full rounded-full bg-white/30" style="transform: scaleX(1);"></div>
            </div>

            <div class="flex items-center justify-between pt-1 text-xs">
              <span class="text-[#A1A1AA]">
                {singleDoneResult.operation === 'compress' ? 'Compressed output' : 'Restored output'}
              </span>
              <span class="tabular-mono text-[#10B981]">
                {formatBytes(singleDoneResult.outputBytes)}
              </span>
            </div>
            <div class="h-2.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                class="cmpz-bar-fill h-full w-full rounded-full {singleDoneResult.expanded
                  ? 'bg-amber-400'
                  : 'bg-[#10B981]'}"
                style="transform: scaleX({ratioBarScale});"
              ></div>
            </div>
          </div>

          <div class="grid grid-cols-2 gap-4 border-y border-white/[0.08] py-4 sm:grid-cols-4">
            <div>
              <p class="text-[11px] text-[#71717A]">Ratio</p>
              <p class="mt-1 tabular-mono text-sm font-medium text-[#F8FAFC]">
                {formatRatio(singleDoneResult.ratio)}
              </p>
            </div>
            <div>
              <p class="text-[11px] text-[#71717A]">Duration</p>
              <p class="mt-1 tabular-mono text-sm font-medium text-[#F8FAFC]">
                {formatDurationMs(singleDoneResult.durationMs)}
              </p>
            </div>
            <div>
              <p class="text-[11px] text-[#71717A]">Algorithm</p>
              <p class="mt-1 inline-flex items-center gap-1.5 text-sm font-medium text-[#F8FAFC]">
                <AlgoIcon
                  algorithm={singleDoneResult.algorithm}
                  size={14}
                  color={ALGORITHM_META[singleDoneResult.algorithm].accentHex}
                />
                {ALGORITHM_META[singleDoneResult.algorithm].shortName}
              </p>
            </div>
            <div>
              <p class="text-[11px] text-[#71717A]">Checksum</p>
              <div class="mt-0.5 -ml-1.5">
                <CopyCrcButton crc32={singleDoneResult.crc32} labelPrefix="CRC-32:" />
              </div>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-3">
            <ClickSpark sparkColor={['#10b981', '#6366f1', '#ffffff']}>
              <button
                type="button"
                onclick={() =>
                  singleDoneResult &&
                  triggerBlobDownload(singleDoneResult.blob, singleDoneResult.outputFilename)}
                class="cmpz-btn-primary inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold cursor-pointer"
              >
                <Download class="h-4 w-4" />
                {singleDoneResult.operation === 'compress'
                  ? 'Download .cmpz'
                  : `Download ${singleDoneResult.outputFilename}`}
              </button>
            </ClickSpark>
            <button
              type="button"
              onclick={handleReset}
              class="cmpz-btn-secondary inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium cursor-pointer"
            >
              <RotateCcw class="h-3.5 w-3.5" />
              Compress another
            </button>
          </div>
        </SpotlightCard>
      {:else}
        <SpotlightCard spotlightColor="#6366f1" intensity={0.1} class="p-6 sm:p-8">
          <div
            ondragover={(e) => {
              e.preventDefault();
              dragOver = true;
            }}
            ondragleave={() => (dragOver = false)}
            ondrop={handleDrop}
            onpointerenter={() => (dropHovered = true)}
            onpointerleave={() => (dropHovered = false)}
            onclick={() => inputEl?.click()}
            role="button"
            tabindex="0"
            aria-label="Upload one or multiple files dropzone"
            onkeydown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                inputEl?.click();
              }
            }}
            class="group relative flex flex-col items-center justify-center rounded-2xl border-[1.5px] border-dashed px-6 text-center transition-all duration-200 cursor-pointer {queue.length >
            0
              ? 'min-h-[190px] py-7'
              : 'min-h-[290px] py-10'} {dragOver
              ? 'border-[#6366F1] bg-[#6366F1]/12'
              : 'border-white/20 bg-black/25 hover:border-[#6366F1]/65 hover:bg-[#6366F1]/[0.05]'}"
          >
            <input
              bind:this={inputEl}
              type="file"
              multiple
              onchange={handleFileInput}
              class="hidden"
              data-testid="workspace-file-input"
            />

            <div
              class="mb-4 flex h-13 w-13 items-center justify-center rounded-full border transition-transform duration-200 {dragOver
                ? 'border-[#6366F1] bg-[#6366F1]/20 text-[#C7D2FE] scale-105'
                : 'border-white/15 bg-white/[0.04] text-[#F8FAFC] group-hover:-translate-y-0.5 group-hover:border-[#6366F1]/60'}"
            >
              <Upload class="h-5 w-5" />
            </div>

            <div class="relative h-8 w-full max-w-xs overflow-hidden">
              <span
                class="absolute inset-0 font-display text-xl font-bold tracking-tight text-[#F8FAFC] transition-all duration-200 {dropHovered ||
                dragOver
                  ? '-translate-y-2 opacity-0'
                  : 'translate-y-0 opacity-100'}"
              >
                Drag &amp; Drop
              </span>
              <span
                class="absolute inset-0 font-display text-xl font-bold tracking-tight text-[#C7D2FE] transition-all duration-200 {dropHovered ||
                dragOver
                  ? 'translate-y-0 opacity-100'
                  : 'translate-y-2 opacity-0'}"
              >
                Click to add files
              </span>
            </div>

            <p class="mt-1.5 text-xs text-[#A1A1AA]">
              {operation === 'compress'
                ? 'Drop one file or a batch of documents, logs, JSON, or binaries.'
                : 'Drop one or more .cmpz archives to verify CRC-32 and restore original bytes.'}
            </p>

            <div class="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onclick={(e) => {
                  e.stopPropagation();
                  inputEl?.click();
                }}
                class="cmpz-btn-primary rounded-lg px-5 py-2.5 text-xs font-semibold cursor-pointer"
              >
                Choose files
              </button>
              {#if operation === 'compress'}
                <button
                  type="button"
                  onclick={(e) => {
                    e.stopPropagation();
                    addFiles([createSampleArticleFile()]);
                  }}
                  class="cmpz-btn-secondary rounded-lg px-3.5 py-2.5 text-xs font-medium cursor-pointer"
                >
                  Try article.txt
                </button>
                <button
                  type="button"
                  onclick={(e) => {
                    e.stopPropagation();
                    addFiles(createSampleBatchFiles());
                  }}
                  class="cmpz-btn-secondary inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2.5 text-xs font-medium cursor-pointer"
                >
                  <Layers class="h-3.5 w-3.5 text-[#818CF8]" />
                  Try 3-file batch
                </button>
              {/if}
            </div>

            <div class="mt-6 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[11px] tabular-mono text-[#71717A]">
              {#each FORMAT_LIST as fmt, idx (fmt)}
                <span class="inline-flex items-center gap-2">
                  <span>{fmt}</span>
                  {#if idx < FORMAT_LIST.length - 1}
                    <span aria-hidden="true" class="text-white/20">·</span>
                  {/if}
                </span>
              {/each}
            </div>
          </div>

          {#if queue.length > 0}
            <div class="mt-5 space-y-4 border-t border-white/[0.08] pt-5">
              <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span class="inline-flex items-center gap-2 font-medium text-[#F8FAFC]">
                  <FileStack class="h-4 w-4 text-[#818CF8]" />
                  {queue.length === 1
                    ? 'Queued File'
                    : `Batch Queue (${batchSummary.doneCount}/${queue.length} done)`}
                </span>
                <button
                  type="button"
                  disabled={processing}
                  onclick={handleReset}
                  class="text-[#71717A] hover:text-[#FCA5A5] disabled:opacity-40 cursor-pointer"
                >
                  Clear all
                </button>
              </div>

              {#if queue.length > 1 && batchSummary.doneCount > 0}
                <div class="grid grid-cols-2 gap-3 rounded-xl border border-[#10B981]/30 bg-[#10B981]/[0.08] p-3.5 sm:grid-cols-4 text-xs">
                  <div>
                    <p class="text-[11px] text-[#A1A1AA]">Completed</p>
                    <p class="mt-0.5 tabular-mono font-semibold text-[#F8FAFC]">
                      <CountUp to={batchSummary.doneCount} duration={0.6} /> / {batchSummary.total}
                    </p>
                  </div>
                  <div>
                    <p class="text-[11px] text-[#A1A1AA]">Total Saved</p>
                    <p class="mt-0.5 tabular-mono font-semibold text-[#10B981]">
                      -<CountUp to={Math.max(0, batchSummary.savedPercent)} decimals={1} duration={0.8} suffix="%" />
                    </p>
                  </div>
                  <div>
                    <p class="text-[11px] text-[#A1A1AA]">Bytes Reduced</p>
                    <p class="mt-0.5 tabular-mono font-semibold text-[#F8FAFC]">
                      {formatBytes(batchSummary.savedBytes)}
                    </p>
                  </div>
                  <div>
                    <p class="text-[11px] text-[#A1A1AA]">Total Time</p>
                    <p class="mt-0.5 tabular-mono font-semibold text-[#F8FAFC]">
                      {formatDurationMs(batchSummary.totalDuration)}
                    </p>
                  </div>
                </div>
              {/if}

              <ul class="space-y-2.5">
                {#each queue as item (item.id)}
                  {@const isCmpz = item.file.name.toLowerCase().endsWith('.cmpz')}
                  {@const badge = isCmpz ? 'CMPZ' : ALGORITHM_META[algorithm].badge}
                  <li
                    class="rounded-xl border px-4 py-3 transition-colors {item.status === 'done'
                      ? 'border-[#10B981]/35 bg-[#10B981]/[0.05]'
                      : item.status === 'error'
                        ? 'border-red-500/35 bg-red-500/[0.06]'
                        : item.status === 'processing'
                          ? 'border-[#6366F1]/50 bg-[#6366F1]/[0.07]'
                          : 'border-white/10 bg-white/[0.03]'}"
                  >
                    <div class="flex flex-wrap items-center justify-between gap-3">
                      <div class="flex min-w-0 items-center gap-3">
                        <FileBadge type={badge} size="sm" />
                        <div class="min-w-0">
                          <p class="truncate text-sm font-medium text-[#F8FAFC]">
                            {item.file.name}
                          </p>
                          <div class="flex flex-wrap items-center gap-2 tabular-mono text-[11px] text-[#71717A]">
                            <span>{formatBytes(item.file.size)}</span>
                            {#if item.status === 'queued'}
                              <span>· Ready ({ALGORITHM_META[algorithm].shortName})</span>
                            {:else if item.status === 'processing'}
                              <span class="inline-flex items-center gap-1 text-[#A5B4FC]">
                                <Loader2 class="h-3 w-3 animate-spin" />
                                Encoding...
                              </span>
                            {:else if item.status === 'done' && item.result}
                              <span>→ {formatBytes(item.result.outputBytes)}</span>
                              <span
                                class="font-semibold {item.result.expanded
                                  ? 'text-amber-300'
                                  : 'text-[#10B981]'}"
                              >
                                {formatSavedBadge(item.result.savedPercent)}
                              </span>
                              <span>· {formatDurationMs(item.result.durationMs)}</span>
                            {:else if item.status === 'error'}
                              <span class="text-[#FCA5A5]">{item.error}</span>
                            {/if}
                          </div>
                        </div>
                      </div>

                      <div class="flex items-center gap-1.5 shrink-0">
                        {#if item.status === 'done' && item.result}
                          <CopyCrcButton crc32={item.result.crc32} verifiedIcon />
                          <button
                            type="button"
                            onclick={() =>
                              item.result &&
                              triggerBlobDownload(item.result.blob, item.result.outputFilename)}
                            aria-label="Download {item.result.outputFilename}"
                            class="cmpz-btn-secondary inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium cursor-pointer"
                          >
                            <Download class="h-3.5 w-3.5" />
                            <span class="hidden sm:inline">Download</span>
                          </button>
                        {/if}
                        <button
                          type="button"
                          onclick={() => removeQueueItem(item.id)}
                          aria-label="Remove {item.file.name}"
                          disabled={item.status === 'processing'}
                          class="rounded-lg p-1.5 text-[#71717A] hover:bg-white/[0.08] hover:text-[#FCA5A5] transition-colors cursor-pointer disabled:opacity-40"
                        >
                          <Trash2 class="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    {#if item.status === 'processing'}
                      <div class="cmpz-scan-bar mt-2.5 h-1 w-full rounded-full bg-white/10"></div>
                    {/if}
                  </li>
                {/each}
              </ul>

              <div class="flex flex-wrap items-center justify-end gap-3 pt-1">
                {#if batchSummary.doneCount > 1}
                  <button
                    type="button"
                    onclick={handleDownloadAll}
                    class="cmpz-btn-secondary inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold cursor-pointer"
                  >
                    <FolderDown class="h-4 w-4 text-[#10B981]" />
                    Download All ({batchSummary.doneCount})
                  </button>
                {/if}

                {#if batchSummary.queuedCount > 0 || batchSummary.failedCount > 0}
                  <ClickSpark>
                    <button
                      type="button"
                      onclick={handleRunQueue}
                      disabled={processing}
                      class="cmpz-btn-primary inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold disabled:opacity-60 cursor-pointer"
                    >
                      {#if processing}
                        <Loader2 class="h-4 w-4 animate-spin" />
                        Processing...
                      {:else if queue.length > 1}
                        {operation === 'compress' ? 'Compress All' : 'Decompress All'} ({batchSummary.queuedCount + batchSummary.failedCount})
                        <ArrowRight class="h-4 w-4" />
                      {:else}
                        {operation === 'compress' ? 'Compress File' : 'Decompress File'}
                        <ArrowRight class="h-4 w-4" />
                      {/if}
                    </button>
                  </ClickSpark>
                {/if}
              </div>
            </div>
          {/if}

          <p class="mt-5 text-center text-[11px] text-[#71717A]">
            Compressed archives saved to history · Byte-exact CRC-32 integrity verified
          </p>
        </SpotlightCard>
      {/if}
    </div>

    <div class="space-y-5 lg:col-span-4">
      <div class="cmpz-card p-5">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <h2 class="font-display text-sm font-semibold text-[#F8FAFC]">Recent Jobs</h2>
            <span class="tabular-mono text-xs text-[#71717A]">{jobs.length}</span>
          </div>
          <button
            type="button"
            onclick={onNavigateHistory}
            class="text-xs font-medium text-[#818CF8] hover:text-[#A5B4FC] cursor-pointer"
          >
            View all →
          </button>
        </div>

        {#if !user}
          <div class="mt-4 space-y-3 border-t border-white/[0.08] pt-4">
            <p class="text-xs leading-relaxed text-[#A1A1AA]">
              Sign in to sync single &amp; batch jobs across sessions, or explore history locally in Demo Mode.
            </p>
            <div class="flex items-center gap-2">
              <button
                type="button"
                onclick={() => onOpenAuth('login')}
                class="cmpz-btn-secondary rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer"
              >
                Log in
              </button>
              <button
                type="button"
                onclick={onNavigateHistory}
                class="px-2 py-1.5 text-xs font-medium text-[#A1A1AA] hover:text-[#F8FAFC] cursor-pointer"
              >
                Browse local
              </button>
            </div>
          </div>
        {:else if recentJobs.length === 0}
          <p class="mt-4 border-t border-white/[0.08] pt-4 text-xs text-[#71717A]">
            No jobs yet. Compress a file to record its metrics here.
          </p>
        {:else}
          <ul class="mt-3 divide-y divide-white/[0.06]">
            {#each recentJobs as job (job.id)}
              <li class="flex items-center justify-between gap-3 py-2.5">
                <div class="flex min-w-0 items-center gap-2.5">
                  <FileText class="h-3.5 w-3.5 shrink-0 text-[#71717A]" />
                  <div class="min-w-0">
                    <p class="truncate text-xs font-medium text-[#F8FAFC]">{job.filename}</p>
                    <p class="tabular-mono text-[11px] text-[#71717A]">
                      {ALGORITHM_META[job.algorithm].badge} · {formatRelativeTime(job.createdAt)}
                    </p>
                  </div>
                </div>
                <span
                  class="tabular-mono text-xs font-medium shrink-0 {job.expanded
                    ? 'text-amber-300'
                    : 'text-[#10B981]'}"
                >
                  {formatSavedBadge(job.savedPercent)}
                </span>
              </li>
            {/each}
          </ul>
        {/if}
      </div>

      <div class="cmpz-card p-5 space-y-4">
        <div class="flex items-center justify-between">
          <h2 class="inline-flex items-center gap-2 font-display text-sm font-semibold text-[#F8FAFC]">
            <SlidersHorizontal class="h-3.5 w-3.5 text-[#818CF8]" />
            Algorithm Settings
          </h2>
          <span class="text-[11px] text-[#71717A]">
            {operation === 'decompress' ? 'Auto on decode' : 'Select pipeline'}
          </span>
        </div>

        <div role="radiogroup" aria-label="Compression algorithm" class="space-y-2.5">
          {#each ['huffman', 'lzw', 'bwt'] as const as id (id)}
            {@const meta = ALGORITHM_META[id]}
            {@const selected = algorithm === id}
            <button
              type="button"
              role="radio"
              aria-checked={selected}
              onclick={() => (algorithm = id)}
              class="w-full rounded-xl border p-3.5 text-left transition-all duration-150 cursor-pointer {selected
                ? 'border-[#6366F1] bg-[#6366F1]/[0.12]'
                : 'border-white/10 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.04]'}"
            >
              <div class="flex items-start justify-between gap-3">
                <div class="flex items-start gap-3">
                  <FileBadge type={meta.badge} size="sm" />
                  <div class="min-w-0">
                    <div class="flex flex-wrap items-center gap-2">
                      <AlgoIcon algorithm={id} size={13} color={meta.accentHex} />
                      <span class="text-sm font-semibold text-[#F8FAFC]">{meta.name}</span>
                      {#if meta.isDefault}
                        <span class="tabular-mono text-[10px] font-semibold tracking-wider">
                          <ShinyText text="DEFAULT" color="#10b981" shineColor="#d1fae5" speed={3.5} />
                        </span>
                      {/if}
                    </div>
                    <p class="mt-1 text-xs leading-relaxed text-[#A1A1AA]">{meta.description}</p>
                  </div>
                </div>
                <span
                  aria-hidden="true"
                  class="mt-1 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border {selected
                    ? 'border-[#6366F1]'
                    : 'border-white/25'}"
                >
                  {#if selected}
                    <span class="h-2 w-2 rounded-full bg-[#6366F1]"></span>
                  {/if}
                </span>
              </div>
            </button>
          {/each}
        </div>

        <div class="border-t border-white/[0.08] pt-3">
          <button
            type="button"
            aria-expanded={detailsOpen}
            onclick={() => (detailsOpen = !detailsOpen)}
            class="flex w-full items-center justify-between py-1 text-xs font-medium text-[#A1A1AA] hover:text-[#F8FAFC] cursor-pointer"
          >
            <span>{detailsOpen ? 'Hide details' : 'Show details'}</span>
            <ChevronDown
              class="h-4 w-4 transition-transform duration-200 {detailsOpen ? 'rotate-180' : ''}"
            />
          </button>

          {#if detailsOpen}
            <div class="mt-3 space-y-4 border-t border-white/[0.06] pt-3.5 text-xs">
              <div class="space-y-2">
                <div class="flex items-center justify-between">
                  <label for="opt-lzw-bits" class="font-medium text-[#A1A1AA]">LZW maxBits</label>
                  <span class="tabular-mono text-[#F8FAFC]">{options.lzwMaxBits}-bit</span>
                </div>
                <input
                  id="opt-lzw-bits"
                  type="range"
                  min={9}
                  max={16}
                  step={1}
                  bind:value={options.lzwMaxBits}
                  class="cmpz-range"
                />
                <div class="flex justify-between tabular-mono text-[10px] text-[#71717A]">
                  <span>9</span>
                  <span>12</span>
                  <span>16</span>
                </div>
              </div>

              <div class="flex items-center justify-between gap-3">
                <label for="opt-bwt-block" class="font-medium text-[#A1A1AA]">BWT block size</label>
                <select
                  id="opt-bwt-block"
                  bind:value={options.bwtBlockSizeKb}
                  class="rounded-lg border border-white/12 bg-black/50 px-2.5 py-1.5 tabular-mono text-xs text-[#F8FAFC]"
                >
                  {#each BWT_BLOCKS as kb (kb)}
                    <option value={kb}>{kb} KB</option>
                  {/each}
                </select>
              </div>

              <div class="flex items-center justify-between gap-3 pt-0.5">
                <label for="opt-bwt-only" class="font-medium text-[#A1A1AA] cursor-pointer">
                  BWT-only (inspect transform)
                </label>
                <button
                  id="opt-bwt-only"
                  type="button"
                  role="switch"
                  aria-checked={options.bwtOnly}
                  aria-label="Toggle BWT-only transform inspection"
                  onclick={() => (options.bwtOnly = !options.bwtOnly)}
                  class="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer {options.bwtOnly
                    ? 'bg-[#6366F1]'
                    : 'bg-white/20'}"
                >
                  <span
                    class="inline-block h-3.5 w-3.5 rounded-full bg-[#F8FAFC] transition-transform {options.bwtOnly
                      ? 'translate-x-[18px]'
                      : 'translate-x-[3px]'}"
                  ></span>
                </button>
              </div>
            </div>
          {/if}
        </div>
      </div>
    </div>
  </div>
</section>
