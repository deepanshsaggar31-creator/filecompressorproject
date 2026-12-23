<script lang="ts">
  import { Download, Gauge, Play, TrendingDown, Upload } from 'lucide-svelte';
  import AlgoIcon from './AlgoIcon.svelte';
  import ClickSpark from './ClickSpark.svelte';
  import CopyCrcButton from './CopyCrcButton.svelte';
  import CountUp from './CountUp.svelte';
  import DecryptedText from './DecryptedText.svelte';
  import FileBadge from './FileBadge.svelte';
  import ShinyText from './ShinyText.svelte';
  import SpotlightCard from './SpotlightCard.svelte';
  import {
    BENCHMARK_DATASETS,
    compressFile,
    runBenchmark,
    triggerBlobDownload,
  } from '../services/api';
  import {
    ALGORITHM_META,
    DEFAULT_COMPRESS_OPTIONS,
    type AlgorithmId,
    type BenchmarkDataset,
  } from '../types/cmpz';
  import {
    formatBytes,
    formatDurationMs,
    formatRatio,
    formatThroughputMBs,
  } from '../utils/compressionFormat';

  interface Props {
    workspaceFile: File | null;
    onJobCreated: () => void;
  }

  let { workspaceFile, onJobCreated }: Props = $props();

  let inputEl = $state<HTMLInputElement | null>(null);
  let selectedTab = $state<'text' | 'json' | 'logs'>('text');
  let customDataset = $state<BenchmarkDataset | null>(null);
  let activeFile = $state<File | null>(null);
  let running = $state(false);
  let downloadingAlgo = $state<AlgorithmId | null>(null);

  const sampleDataset = $derived(
    BENCHMARK_DATASETS.find((item) => item.id === selectedTab) ?? BENCHMARK_DATASETS[0]
  );
  const dataset = $derived(customDataset ?? sampleDataset);
  const maxThroughput = $derived(Math.max(...dataset.entries.map((e) => e.throughputMBs), 1));
  const bestEntry = $derived(
    dataset.entries.find((e) => e.isBestRatio) ?? dataset.entries[dataset.entries.length - 1]
  );
  const fastestEntry = $derived(
    dataset.entries.find((e) => e.isFastest) ?? dataset.entries[1] ?? dataset.entries[0]
  );

  async function handleRunOnFile(file: File) {
    activeFile = file;
    running = true;
    try {
      customDataset = await runBenchmark(file);
    } finally {
      running = false;
    }
  }

  function handleFileChange(event: Event) {
    const target = event.currentTarget as HTMLInputElement;
    const file = target.files?.[0];
    if (file) handleRunOnFile(file);
    target.value = '';
  }

  async function handleRunBenchmarkClick() {
    if (activeFile) {
      await handleRunOnFile(activeFile);
      return;
    }
    running = true;
    await new Promise((resolve) => window.setTimeout(resolve, 380));
    customDataset = null;
    running = false;
  }

  async function handleCompressAndDownload(algorithm: AlgorithmId) {
    downloadingAlgo = algorithm;
    try {
      const targetFile =
        activeFile ??
        new File(
          [
            'Cmpz Studio sample benchmark payload. '.repeat(
              Math.max(20, Math.round(dataset.originalBytes / 40))
            ),
          ],
          dataset.filename,
          { type: 'text/plain' }
        );
      const res = await compressFile(targetFile, algorithm, DEFAULT_COMPRESS_OPTIONS);
      onJobCreated();
      triggerBlobDownload(res.blob, res.outputFilename);
    } finally {
      downloadingAlgo = null;
    }
  }
</script>

<section class="mx-auto max-w-[1360px] px-5 pt-9 pb-16 sm:px-7">
  <div class="cmpz-enter flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
    <div class="space-y-2">
      <div class="flex items-center gap-2 text-xs font-medium tracking-[0.14em] text-[#6366F1] tabular-mono">
        <span>02</span>
        <span aria-hidden="true" class="text-[#71717A]">·</span>
        <DecryptedText text="COMPARE" animateOn="view" speed={35} maxIterations={10} />
      </div>
      <h1 class="font-display text-[clamp(1.85rem,3vw,2.5rem)] font-bold tracking-tight text-[#F8FAFC] leading-tight">
        Benchmark Comparison
      </h1>
      <p class="max-w-xl text-sm text-[#A1A1AA]">
        Side-by-side ratio, runtime, and throughput measurements across Canonical Huffman, LZW 12-bit, and BWT Pipeline.
      </p>
    </div>

    <div class="flex flex-wrap items-center gap-2.5">
      <input bind:this={inputEl} type="file" onchange={handleFileChange} class="hidden" />
      {#if workspaceFile}
        <button
          type="button"
          onclick={() => workspaceFile && handleRunOnFile(workspaceFile)}
          class="cmpz-btn-secondary inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium whitespace-nowrap cursor-pointer"
        >
          Use {workspaceFile.name}
        </button>
      {/if}
      <button
        type="button"
        onclick={() => inputEl?.click()}
        class="cmpz-btn-secondary inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium whitespace-nowrap cursor-pointer"
      >
        <Upload class="h-3.5 w-3.5" />
        Choose file
      </button>
      <ClickSpark sparkRadius={22} duration={380}>
        <button
          type="button"
          disabled={running}
          onclick={handleRunBenchmarkClick}
          class="cmpz-btn-primary inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap disabled:opacity-60 cursor-pointer"
        >
          <Play class="h-3.5 w-3.5" />
          {running ? 'Running...' : 'Run Benchmark'}
        </button>
      </ClickSpark>
    </div>
  </div>

  <div class="cmpz-enter-delay-1 mt-6 grid gap-3 sm:grid-cols-2">
    <div class="flex items-center justify-between rounded-xl border border-[#10B981]/30 bg-[#10B981]/[0.07] px-4 py-3 text-xs backdrop-blur-md">
      <span class="inline-flex items-center gap-2 text-[#A1A1AA]">
        <TrendingDown class="h-4 w-4 text-[#10B981]" />
        <span>Best compression:</span>
        <strong class="font-semibold text-[#F8FAFC]">{bestEntry.label}</strong>
      </span>
      <span class="tabular-mono font-bold text-[#10B981]">
        -<CountUp to={bestEntry.savedPercent} decimals={2} duration={0.9} suffix="%" />
      </span>
    </div>
    <div class="flex items-center justify-between rounded-xl border border-[#6366F1]/30 bg-[#6366F1]/[0.07] px-4 py-3 text-xs backdrop-blur-md">
      <span class="inline-flex items-center gap-2 text-[#A1A1AA]">
        <Gauge class="h-4 w-4 text-[#818CF8]" />
        <span>Fastest throughput:</span>
        <strong class="font-semibold text-[#F8FAFC]">{fastestEntry.label}</strong>
      </span>
      <span class="tabular-mono font-bold text-[#A5B4FC]">
        <CountUp to={fastestEntry.throughputMBs} decimals={2} duration={0.9} suffix=" MB/s" />
      </span>
    </div>
  </div>

  <SpotlightCard spotlightColor="#10b981" intensity={0.08} class="cmpz-enter-delay-1 mt-5 p-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div class="space-y-1">
        <div class="flex flex-wrap items-center gap-2 text-xs text-[#A1A1AA]">
          <span class="font-medium text-[#F8FAFC]">{dataset.filename}</span>
          <span aria-hidden="true">·</span>
          <span class="tabular-mono">{formatBytes(dataset.originalBytes)}</span>
          <span aria-hidden="true">·</span>
          <CopyCrcButton crc32={dataset.crc32} labelPrefix="CRC-32:" verifiedIcon />
        </div>
        <p class="text-xs text-[#71717A]">
          Best compression achieved by {bestEntry.label} ({bestEntry.savedPercent.toFixed(2)}% smaller).
        </p>
      </div>

      <div
        role="tablist"
        aria-label="Sample benchmark dataset"
        class="inline-flex items-center rounded-xl border border-white/10 bg-black/35 p-1"
      >
        {#each BENCHMARK_DATASETS as tab (tab.id)}
          {@const active = !customDataset && selectedTab === tab.id}
          <button
            role="tab"
            type="button"
            aria-selected={active}
            onclick={() => {
              customDataset = null;
              activeFile = null;
              selectedTab = tab.id;
            }}
            class="rounded-lg px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer {active
              ? 'bg-[#6366F1] text-[#F8FAFC]'
              : 'text-[#A1A1AA] hover:text-[#F8FAFC]'}"
          >
            {tab.label}
          </button>
        {/each}
      </div>
    </div>

    <div class="mt-6 space-y-3">
      <div class="space-y-1.5">
        <div class="flex justify-between text-xs">
          <span class="text-[#A1A1AA]">Before (Original)</span>
          <span class="tabular-mono text-[#F8FAFC]">{formatBytes(dataset.originalBytes)}</span>
        </div>
        <div class="h-2.5 w-full overflow-hidden rounded-full bg-white/10">
          <div class="cmpz-bar-fill h-full w-full rounded-full bg-white/30" style="transform: scaleX(1);"></div>
        </div>
      </div>
      <div class="space-y-1.5">
        <div class="flex justify-between text-xs">
          <span class="text-[#A1A1AA]">After ({bestEntry.label})</span>
          <span class="tabular-mono text-[#10B981]">
            {formatBytes(bestEntry.outputBytes)} ({bestEntry.savedPercent.toFixed(2)}% saved)
          </span>
        </div>
        <div class="h-2.5 w-full overflow-hidden rounded-full bg-white/10">
          <div
            class="cmpz-bar-fill h-full w-full rounded-full bg-[#10B981]"
            style="transform: scaleX({Math.max(0.015, Math.min(1, bestEntry.ratio))});"
          ></div>
        </div>
      </div>
    </div>
  </SpotlightCard>

  <div class="cmpz-enter-delay-2 mt-6 grid gap-6 md:grid-cols-2">
    <div class="cmpz-card p-6 space-y-4">
      <div class="flex items-center justify-between">
        <h2 class="font-display text-sm font-semibold text-[#F8FAFC]">Space Saved (%)</h2>
        <span class="text-xs text-[#71717A]">Higher is better</span>
      </div>
      <div class="space-y-3.5">
        {#each dataset.entries as entry (entry.algorithm)}
          {@const meta = ALGORITHM_META[entry.algorithm]}
          {@const pctScale = Math.max(0.02, Math.min(1, entry.savedPercent / 100))}
          <div class="space-y-1.5">
            <div class="flex items-center justify-between text-xs">
              <span class="inline-flex items-center gap-2 font-medium text-[#F8FAFC]">
                <AlgoIcon algorithm={entry.algorithm} size={14} color={meta.accentHex} />
                {entry.label}
              </span>
              <span class="tabular-mono text-[#10B981]">{entry.savedPercent.toFixed(2)}%</span>
            </div>
            <div class="h-2 w-full overflow-hidden rounded-full bg-white/10">
              <div
                class="cmpz-bar-fill h-full w-full rounded-full"
                style="transform: scaleX({pctScale}); background-color: {entry.isBestRatio
                  ? '#10B981'
                  : meta.accentHex};"
              ></div>
            </div>
          </div>
        {/each}
      </div>
    </div>

    <div class="cmpz-card p-6 space-y-4">
      <div class="flex items-center justify-between">
        <h2 class="font-display text-sm font-semibold text-[#F8FAFC]">Throughput (MB/s)</h2>
        <span class="text-xs text-[#71717A]">Higher is faster</span>
      </div>
      <div class="space-y-3.5">
        {#each dataset.entries as entry (entry.algorithm)}
          {@const meta = ALGORITHM_META[entry.algorithm]}
          {@const scale = Math.max(0.04, Math.min(1, entry.throughputMBs / maxThroughput))}
          <div class="space-y-1.5">
            <div class="flex items-center justify-between text-xs">
              <span class="inline-flex items-center gap-2 font-medium text-[#F8FAFC]">
                <AlgoIcon algorithm={entry.algorithm} size={14} color={meta.accentHex} />
                {entry.label}
              </span>
              <span class="tabular-mono text-[#F8FAFC]">
                {formatThroughputMBs(entry.throughputMBs)}
              </span>
            </div>
            <div class="h-2 w-full overflow-hidden rounded-full bg-white/10">
              <div
                class="cmpz-bar-fill h-full w-full rounded-full"
                style="transform: scaleX({scale}); background-color: {entry.isFastest
                  ? '#6366F1'
                  : meta.accentHex};"
              ></div>
            </div>
          </div>
        {/each}
      </div>
    </div>
  </div>

  <div class="mt-6 grid gap-5 lg:grid-cols-3">
    {#each dataset.entries as entry (entry.algorithm)}
      {@const meta = ALGORITHM_META[entry.algorithm]}
      {@const highlight = Boolean(entry.isBestRatio)}
      {@const spotlightHex = highlight ? '#10b981' : entry.isFastest ? '#6366f1' : '#ef4444'}
      {@const borderColor = highlight
        ? 'rgba(16, 185, 129, 0.42)'
        : entry.isFastest
          ? 'rgba(99, 102, 241, 0.36)'
          : 'rgba(255, 255, 255, 0.10)'}
      <SpotlightCard
        spotlightColor={spotlightHex}
        intensity={highlight ? 0.14 : 0.1}
        {borderColor}
        class="cmpz-card-hover flex flex-col justify-between p-6"
      >
        <div>
          <div class="flex items-start justify-between gap-3">
            <div class="flex items-center gap-3">
              <FileBadge type={meta.badge} size="md" />
              <div>
                <h3 class="flex items-center gap-1.5 font-display text-base font-bold text-[#F8FAFC]">
                  <AlgoIcon algorithm={entry.algorithm} size={14} color={meta.accentHex} />
                  {entry.label}
                </h3>
                <p class="text-xs text-[#71717A]">{entry.detail}</p>
              </div>
            </div>
            {#if entry.isBestRatio}
              <span class="tabular-mono text-[10px] font-semibold tracking-wider shrink-0">
                <ShinyText text="BEST RATIO" color="#10b981" shineColor="#d1fae5" speed={3.2} />
              </span>
            {:else if entry.isFastest}
              <span class="tabular-mono text-[10px] font-semibold tracking-wider shrink-0">
                <ShinyText text="FASTEST" color="#818cf8" shineColor="#e0e7ff" speed={3.2} />
              </span>
            {/if}
          </div>

          <dl class="mt-6 space-y-2.5 border-t border-white/[0.08] pt-4 text-xs">
            <div class="flex items-center justify-between">
              <dt class="text-[#A1A1AA]">Output size</dt>
              <dd class="tabular-mono font-medium text-[#F8FAFC]">
                <CountUp to={entry.outputBytes} separator="," duration={0.8} suffix=" B" />
              </dd>
            </div>
            <div class="flex items-center justify-between">
              <dt class="text-[#A1A1AA]">Ratio</dt>
              <dd class="tabular-mono font-medium text-[#F8FAFC]">{formatRatio(entry.ratio)}</dd>
            </div>
            <div class="flex items-center justify-between">
              <dt class="text-[#A1A1AA]">Space saved</dt>
              <dd class="tabular-mono font-semibold text-[#10B981]">
                <CountUp to={entry.savedPercent} decimals={2} duration={0.9} suffix="%" />
              </dd>
            </div>
            <div class="flex items-center justify-between">
              <dt class="text-[#A1A1AA]">Duration</dt>
              <dd class="tabular-mono font-medium text-[#F8FAFC]">
                {formatDurationMs(entry.durationMs)}
              </dd>
            </div>
            <div class="flex items-center justify-between">
              <dt class="text-[#A1A1AA]">Throughput</dt>
              <dd class="tabular-mono font-medium text-[#F8FAFC]">
                {formatThroughputMBs(entry.throughputMBs)}
              </dd>
            </div>
          </dl>
        </div>

        <ClickSpark
          sparkColor={highlight ? ['#10b981', '#ffffff'] : ['#6366f1', '#ffffff']}
          sparkRadius={20}
          duration={360}
          class="mt-6 w-full"
        >
          <button
            type="button"
            disabled={downloadingAlgo === entry.algorithm}
            onclick={() => handleCompressAndDownload(entry.algorithm)}
            class="inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold cursor-pointer {highlight
              ? 'cmpz-btn-primary'
              : 'cmpz-btn-secondary'}"
          >
            <Download class="h-3.5 w-3.5" />
            {downloadingAlgo === entry.algorithm ? 'Encoding...' : 'Compress & Download'}
          </button>
        </ClickSpark>
      </SpotlightCard>
    {/each}
  </div>
</section>
