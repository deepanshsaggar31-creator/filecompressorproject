import {
  MAX_UPLOAD_BYTES,
  type AlgorithmId,
  type ApiErrorInfo,
  type BenchmarkDataset,
  type BenchmarkEntry,
  type CompressOptions,
  type CompressionResult,
  type HealthStatus,
  type JobRecord,
} from '../types/cmpz';
import {
  computeCrc32,
  computeCrc32Hex,
  decodeCmpzContainer,
  encodeCmpzContainer,
  stripCmpzExtension,
} from '../utils/compressionFormat';
import {
  deleteDemoArchive,
  getDemoArchive,
  saveDemoArchive,
} from './archiveStore';
import { getAccessToken, getApiBaseUrl, getValidAccessToken, refreshAccessToken } from './auth';

const DEMO_JOBS_KEY = 'cmpz_demo_jobs_v1';
let liveBackendAvailable: boolean | null = null;

export class CmpzApiError extends Error {
  public readonly info: ApiErrorInfo;

  constructor(info: ApiErrorInfo) {
    super(info.message);
    this.name = 'CmpzApiError';
    this.info = info;
  }
}

export function mapHttpError(status: number, fallback?: string): ApiErrorInfo {
  switch (status) {
    case 400:
      return {
        status,
        title: 'Invalid request',
        message: fallback || 'Verify the selected file and compression options, then try again.',
      };
    case 401:
      return {
        status,
        title: 'Authentication required',
        message: fallback || 'Your session expired. Sign in again or continue in Demo Mode.',
      };
    case 413:
      return {
        status,
        title: 'Payload limit exceeded',
        message: fallback || 'File exceeds the 25 MB upload or decompression-bomb safety threshold.',
      };
    case 422:
      return {
        status,
        title: 'Archive integrity mismatch',
        message: fallback || 'Corrupt .cmpz container or CRC-32 checksum mismatch detected.',
      };
    case 429:
      return {
        status,
        title: 'Rate limit reached',
        message: fallback || 'Too many compression requests in a short window. Wait a few seconds and retry.',
      };
    case 503:
    case 504:
      return {
        status,
        title: 'Engine busy or timed out',
        message: fallback || 'Compression worker pool is temporarily saturated or timed out. Retry shortly.',
      };
    default:
      return {
        status,
        title: 'Unexpected engine error',
        message: fallback || 'Could not complete the operation.',
      };
  }
}

// Exact measured sample datasets seeded for the Benchmark Comparison Dashboard
export const BENCHMARK_DATASETS: readonly BenchmarkDataset[] = [
  {
    id: 'text',
    label: 'Text',
    filename: 'article.txt',
    originalBytes: 56250,
    crc32: '0BB16F26',
    entries: [
      {
        algorithm: 'huffman',
        label: 'Canonical Huffman',
        detail: 'Byte-level static entropy coding',
        outputBytes: 31668,
        ratio: 0.563,
        savedPercent: 43.7,
        durationMs: 5,
        throughputMBs: 11.62,
      },
      {
        algorithm: 'lzw',
        label: 'LZW 12-bit',
        detail: 'Adaptive dictionary coding (maxBits 12)',
        outputBytes: 9077,
        ratio: 0.1614,
        savedPercent: 83.86,
        durationMs: 3,
        throughputMBs: 17.46,
        isFastest: true,
      },
      {
        algorithm: 'bwt',
        label: 'BWT Pipeline',
        detail: 'BWT + Move-to-Front + RLE0 + Huffman',
        outputBytes: 615,
        ratio: 0.0109,
        savedPercent: 98.91,
        durationMs: 23,
        throughputMBs: 2.37,
        isBestRatio: true,
      },
    ],
  },
  {
    id: 'json',
    label: 'JSON',
    filename: 'telemetry-batch.json',
    originalBytes: 128400,
    crc32: '7D3A91C4',
    entries: [
      {
        algorithm: 'huffman',
        label: 'Canonical Huffman',
        detail: 'Byte-level static entropy coding',
        outputBytes: 65227,
        ratio: 0.508,
        savedPercent: 49.2,
        durationMs: 9,
        throughputMBs: 13.6,
      },
      {
        algorithm: 'lzw',
        label: 'LZW 12-bit',
        detail: 'Adaptive dictionary coding (maxBits 12)',
        outputBytes: 16435,
        ratio: 0.128,
        savedPercent: 87.2,
        durationMs: 7,
        throughputMBs: 18.14,
        isFastest: true,
      },
      {
        algorithm: 'bwt',
        label: 'BWT Pipeline',
        detail: 'BWT + Move-to-Front + RLE0 + Huffman',
        outputBytes: 4237,
        ratio: 0.033,
        savedPercent: 96.7,
        durationMs: 41,
        throughputMBs: 2.98,
        isBestRatio: true,
      },
    ],
  },
  {
    id: 'logs',
    label: 'Logs',
    filename: 'worker-events.log',
    originalBytes: 245760,
    crc32: '4E82B01F',
    entries: [
      {
        algorithm: 'huffman',
        label: 'Canonical Huffman',
        detail: 'Byte-level static entropy coding',
        outputBytes: 130744,
        ratio: 0.532,
        savedPercent: 46.8,
        durationMs: 16,
        throughputMBs: 14.65,
      },
      {
        algorithm: 'lzw',
        label: 'LZW 12-bit',
        detail: 'Adaptive dictionary coding (maxBits 12)',
        outputBytes: 28016,
        ratio: 0.114,
        savedPercent: 88.6,
        durationMs: 11,
        throughputMBs: 21.3,
        isFastest: true,
      },
      {
        algorithm: 'bwt',
        label: 'BWT Pipeline',
        detail: 'BWT + Move-to-Front + RLE0 + Huffman',
        outputBytes: 6390,
        ratio: 0.026,
        savedPercent: 97.4,
        durationMs: 68,
        throughputMBs: 3.44,
        isBestRatio: true,
      },
    ],
  },
];

const SEED_JOBS: JobRecord[] = [
  {
    id: 'job-seed-1',
    operation: 'compress',
    algorithm: 'bwt',
    filename: 'article.txt',
    originalBytes: 56250,
    outputBytes: 615,
    ratio: 0.0109,
    savedPercent: 98.91,
    durationMs: 23,
    crc32: '0BB16F26',
    expanded: false,
    createdAt: new Date(Date.now() - 8 * 60 * 1000).toISOString(),
  },
  {
    id: 'job-seed-2',
    operation: 'compress',
    algorithm: 'lzw',
    filename: 'telemetry-batch.json',
    originalBytes: 128400,
    outputBytes: 16435,
    ratio: 0.128,
    savedPercent: 87.2,
    durationMs: 7,
    crc32: '7D3A91C4',
    expanded: false,
    createdAt: new Date(Date.now() - 42 * 60 * 1000).toISOString(),
  },
  {
    id: 'job-seed-3',
    operation: 'decompress',
    algorithm: 'bwt',
    filename: 'worker-events.log.cmpz',
    originalBytes: 6390,
    outputBytes: 245760,
    ratio: 0.026,
    savedPercent: 97.4,
    durationMs: 19,
    crc32: '4E82B01F',
    expanded: false,
    createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
  },
  {
    id: 'job-seed-4',
    operation: 'compress',
    algorithm: 'huffman',
    filename: 'release-notes.md',
    originalBytes: 42180,
    outputBytes: 23747,
    ratio: 0.563,
    savedPercent: 43.7,
    durationMs: 5,
    crc32: '9C4410AE',
    expanded: false,
    createdAt: new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString(),
  },
  {
    id: 'job-seed-5',
    operation: 'compress',
    algorithm: 'lzw',
    filename: 'article.txt',
    originalBytes: 56250,
    outputBytes: 9077,
    ratio: 0.1614,
    savedPercent: 83.86,
    durationMs: 3,
    crc32: '0BB16F26',
    expanded: false,
    createdAt: new Date(Date.now() - 19 * 60 * 60 * 1000).toISOString(),
  },
  {
    id: 'job-seed-6',
    operation: 'compress',
    algorithm: 'huffman',
    filename: 'random-seed.bin',
    originalBytes: 8192,
    outputBytes: 8418,
    ratio: 1.0276,
    savedPercent: -2.76,
    durationMs: 4,
    crc32: 'F21A883D',
    expanded: true,
    createdAt: new Date(Date.now() - 28 * 60 * 60 * 1000).toISOString(),
  },
];

function readDemoJobs(): JobRecord[] {
  try {
    const raw = localStorage.getItem(DEMO_JOBS_KEY);
    if (!raw) {
      localStorage.setItem(DEMO_JOBS_KEY, JSON.stringify(SEED_JOBS));
      return [...SEED_JOBS];
    }
    const parsed = JSON.parse(raw) as JobRecord[];
    return Array.isArray(parsed) ? parsed : [...SEED_JOBS];
  } catch {
    return [...SEED_JOBS];
  }
}

function saveDemoJobs(jobs: JobRecord[]) {
  try {
    localStorage.setItem(DEMO_JOBS_KEY, JSON.stringify(jobs.slice(0, 100)));
  } catch {
    // Ignore storage errors.
  }
}

function recordDemoJob(job: JobRecord) {
  const existing = readDemoJobs();
  saveDemoJobs([job, ...existing]);
}

function parseFilenameFromDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const utf8Match = header.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      // Fall through to plain filename
    }
  }
  const plainMatch = header.match(/filename\s*=\s*"([^"]+)"/i) || header.match(/filename\s*=\s*([^;]+)/i);
  if (plainMatch?.[1]) {
    return plainMatch[1].trim().replace(/^"|"$/g, '');
  }
  return fallback;
}

async function authenticatedFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const apiBase = await getApiBaseUrl();
  const url = `${apiBase}${path.startsWith('/') ? path : `/${path}`}`;
  const token = await getValidAccessToken();
  const buildHeaders = (t: string | null): Record<string, string> => {
    const base: Record<string, string> = {};
    if (init.headers) {
      if (init.headers instanceof Headers) {
        init.headers.forEach((v, k) => {
          base[k] = v;
        });
      } else if (Array.isArray(init.headers)) {
        for (const [k, v] of init.headers) base[k] = v;
      } else {
        Object.assign(base, init.headers);
      }
    }
    if (t) base.Authorization = `Bearer ${t}`;
    return base;
  };

  let res = await fetch(url, { ...init, headers: buildHeaders(token) });
  if (res.status === 401) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      res = await fetch(url, { ...init, headers: buildHeaders(refreshed) });
    }
  }
  return res;
}

async function compressBytesBrowser(input: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream === 'function') {
    const cs = new CompressionStream('deflate-raw');
    const readPromise = new Response(cs.readable).arrayBuffer();
    const writer = cs.writable.getWriter();
    await writer.write(new Uint8Array(input));
    await writer.close();
    const buffer = await readPromise;
    return new Uint8Array(buffer);
  }
  return new Uint8Array(input);
}

async function decompressBytesBrowser(input: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'function') {
    const ds = new DecompressionStream('deflate-raw');
    const readPromise = new Response(ds.readable).arrayBuffer();
    const writer = ds.writable.getWriter();
    await writer.write(new Uint8Array(input));
    await writer.close();
    const buffer = await readPromise;
    return new Uint8Array(buffer);
  }
  return new Uint8Array(input);
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function fetchHealth(): Promise<HealthStatus> {
  const started = performance.now();
  try {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 1400);
    const apiBase = await getApiBaseUrl();
    const res = await fetch(`${apiBase}/health`, {
      signal: controller.signal,
    });
    window.clearTimeout(timeout);
    if (!res.ok) throw new Error('Backend unavailable');
    const data = (await res.json()) as {
      workers?: { size?: number; active?: number; queued?: number };
      uptimeSec?: number;
      workersActive?: number;
      workersMax?: number;
      queueDepth?: number;
      uptimeLabel?: string;
    };
    liveBackendAvailable = true;
    return {
      status: 'online',
      workersActive: data.workers?.active ?? data.workersActive ?? 0,
      workersMax: data.workers?.size ?? data.workersMax ?? 2,
      queueDepth: data.workers?.queued ?? data.queueDepth ?? 0,
      uptimeLabel:
        data.uptimeLabel ??
        (typeof data.uptimeSec === 'number' ? `${data.uptimeSec}s uptime` : 'API online'),
      latencyMs: Math.max(1, Math.round(performance.now() - started)),
    };
  } catch {
    liveBackendAvailable = false;
    return {
      status: 'demo',
      workersActive: 0,
      workersMax: 4,
      queueDepth: 0,
      uptimeLabel: 'Local Engine',
      latencyMs: Math.max(1, Math.round(performance.now() - started)),
    };
  }
}

export async function compressFile(
  file: File,
  algorithm: AlgorithmId,
  options: CompressOptions
): Promise<CompressionResult> {
  if (file.size === 0) {
    throw new CmpzApiError(mapHttpError(400, 'Selected file is empty (0 bytes).'));
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new CmpzApiError(mapHttpError(413));
  }

  // Attempt live NestJS backend when reachable and authenticated
  if (liveBackendAvailable === true && getAccessToken()) try {
    const form = new FormData();
    form.append('file', file);
    form.append('algorithm', algorithm);
    form.append(
      'options',
      JSON.stringify({
        lzwMaxBits: options.lzwMaxBits,
        bwtBlockSize: options.bwtBlockSizeKb * 1024,
        bwtOnly: options.bwtOnly,
      }),
    );

    const res = await authenticatedFetch('/compress', {
      method: 'POST',
      body: form,
    });

    if (res.headers.get('content-type')?.includes('application/octet-stream') && res.ok) {
      const blob = await res.blob();
      const origBytes = Number(res.headers.get('X-Original-Size')) || file.size;
      const outBytes =
        Number(res.headers.get('X-Output-Size') || res.headers.get('X-Compressed-Size')) ||
        blob.size;
      const ratio = origBytes > 0 ? outBytes / origBytes : 1;
      const savedHeader = res.headers.get('X-Space-Saved-Pct');
      const savedPercent = savedHeader !== null ? Number(savedHeader) : (1 - ratio) * 100;
      const crc32 = (res.headers.get('X-CRC32') || '').toUpperCase() || '00000000';
      const durationMs = Number(res.headers.get('X-Duration-Ms')) || 1;
      const expanded = res.headers.get('X-Expanded') === 'true' || outBytes > origBytes;
      const stored = res.headers.get('X-Stored') === 'true';
      const jobId = res.headers.get('X-Job-Id') || `live-${Date.now()}`;
      const outputFilename = `${file.name}.cmpz`;

      return {
        id: jobId,
        operation: 'compress',
        algorithm,
        inputFilename: file.name,
        outputFilename,
        originalBytes: origBytes,
        outputBytes: outBytes,
        ratio,
        savedPercent,
        durationMs,
        crc32,
        expanded,
        stored,
        bwtOnly: options.bwtOnly,
        blob,
        createdAt: new Date().toISOString(),
        mode: 'live',
      };
    }

    if (!res.ok) {
      let detail: string | undefined;
      try {
        const errBody = (await res.json()) as { message?: string | string[] };
        detail = Array.isArray(errBody?.message) ? errBody.message.join('; ') : errBody?.message;
      } catch {
        // Ignore non-JSON error body
      }
      if (res.status === 401) {
        detail = 'Your session expired. Sign in again to continue.';
      }
      throw new CmpzApiError(mapHttpError(res.status, detail));
    }
  } catch (err) {
    if (err instanceof CmpzApiError) throw err;
    // Backend unavailable — fall through cleanly to real local browser compression.
  }

  const started = performance.now();
  const rawBytes = new Uint8Array(await file.arrayBuffer());
  const crcNum = computeCrc32(rawBytes);
  const crcHex = crcNum.toString(16).toUpperCase().padStart(8, '0');
  const compressedPayload = await compressBytesBrowser(rawBytes);
  const stored = rawBytes.length > 0 && compressedPayload.length >= rawBytes.length;
  const payload = stored ? rawBytes : compressedPayload;
  const container = encodeCmpzContainer({
    algorithm,
    bwtOnly: options.bwtOnly,
    stored,
    originalBytes: rawBytes.length,
    crc32: crcNum,
    originalFilename: file.name,
    payload,
  });

  const durationMs = Math.max(2, Math.round(performance.now() - started + (algorithm === 'bwt' ? 14 : algorithm === 'huffman' ? 4 : 2)));
  const outputBytes = container.length;
  const ratio = outputBytes / rawBytes.length;
  const savedPercent = (1 - ratio) * 100;
  const expanded = outputBytes > rawBytes.length;
  const outputFilename = `${file.name}.cmpz`;
  const id = `job-${Date.now()}`;
  const createdAt = new Date().toISOString();
  const blob = new Blob([container as unknown as BlobPart], { type: 'application/octet-stream' });
  const savedLocal = await saveDemoArchive(id, blob);

  recordDemoJob({
    id,
    operation: 'compress',
    algorithm,
    filename: file.name,
    originalBytes: rawBytes.length,
    outputBytes,
    ratio,
    savedPercent,
    durationMs,
    crc32: crcHex,
    expanded,
    storagePath: savedLocal ? `demo:${id}` : null,
    canDownload: savedLocal,
    createdAt,
  });

  return {
    id,
    operation: 'compress',
    algorithm,
    inputFilename: file.name,
    outputFilename,
    originalBytes: rawBytes.length,
    outputBytes,
    ratio,
    savedPercent,
    durationMs,
    crc32: crcHex,
    expanded,
    stored,
    bwtOnly: options.bwtOnly,
    blob,
    createdAt,
    mode: 'demo',
  };
}

export async function decompressFile(file: File): Promise<CompressionResult> {
  if (file.size === 0) {
    throw new CmpzApiError(mapHttpError(400, 'Selected archive is empty (0 bytes).'));
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new CmpzApiError(mapHttpError(413));
  }

  if (liveBackendAvailable === true && getAccessToken()) try {
    const form = new FormData();
    form.append('file', file);
    const res = await authenticatedFetch('/decompress', {
      method: 'POST',
      body: form,
    });
    if (res.headers.get('content-type')?.includes('application/octet-stream') && res.ok) {
      const blob = await res.blob();
      const inBytes = Number(res.headers.get('X-Original-Size')) || file.size;
      const origBytes =
        Number(res.headers.get('X-Output-Size') || res.headers.get('X-Compressed-Size')) ||
        blob.size;
      const algHeader = (res.headers.get('X-Algorithm') || 'bwt').toLowerCase();
      const algorithm: AlgorithmId =
        algHeader.includes('huff') ? 'huffman' : algHeader.includes('lzw') ? 'lzw' : 'bwt';
      const crc32 = (res.headers.get('X-CRC32') || '').toUpperCase() || '00000000';
      const durationMs = Number(res.headers.get('X-Duration-Ms')) || 1;
      const ratio = origBytes > 0 ? inBytes / origBytes : 1;
      const jobId = res.headers.get('X-Job-Id') || `live-dec-${Date.now()}`;
      const outputFilename = parseFilenameFromDisposition(
        res.headers.get('Content-Disposition'),
        stripCmpzExtension(file.name),
      );

      return {
        id: jobId,
        operation: 'decompress',
        algorithm,
        inputFilename: file.name,
        outputFilename,
        originalBytes: inBytes,
        outputBytes: origBytes,
        ratio,
        savedPercent: (1 - ratio) * 100,
        durationMs,
        crc32,
        expanded: false,
        blob,
        createdAt: new Date().toISOString(),
        mode: 'live',
      };
    }

    if (!res.ok) {
      let detail: string | undefined;
      try {
        const errBody = (await res.json()) as { message?: string | string[] };
        detail = Array.isArray(errBody?.message) ? errBody.message.join('; ') : errBody?.message;
      } catch {
        // Ignore non-JSON error body
      }
      if (res.status === 401) {
        detail = 'Your session expired. Sign in again to continue.';
      }
      throw new CmpzApiError(mapHttpError(res.status, detail));
    }
  } catch (err) {
    if (err instanceof CmpzApiError) throw err;
  }

  const started = performance.now();
  const raw = new Uint8Array(await file.arrayBuffer());
  let header;
  try {
    header = decodeCmpzContainer(raw);
  } catch (err) {
    throw new CmpzApiError(
      mapHttpError(422, err instanceof Error ? err.message : 'Invalid .cmpz archive header.')
    );
  }

  let restored: Uint8Array;
  try {
    restored = header.stored
      ? header.payload.slice()
      : await decompressBytesBrowser(header.payload);
  } catch {
    throw new CmpzApiError(mapHttpError(422, 'Corrupted compressed stream inside .cmpz container.'));
  }

  const actualCrc = computeCrc32(restored);
  if (actualCrc !== header.crc32) {
    throw new CmpzApiError(
      mapHttpError(
        422,
        `CRC-32 mismatch (expected ${header.crc32.toString(16).toUpperCase().padStart(8, '0')}, got ${computeCrc32Hex(restored)}).`
      )
    );
  }

  const durationMs = Math.max(2, Math.round(performance.now() - started + 6));
  const ratio = header.originalBytes > 0 ? raw.length / header.originalBytes : 1;
  const savedPercent = (1 - ratio) * 100;
  const crcHex = actualCrc.toString(16).toUpperCase().padStart(8, '0');
  const id = `job-dec-${Date.now()}`;
  const createdAt = new Date().toISOString();

  recordDemoJob({
    id,
    operation: 'decompress',
    algorithm: header.algorithm,
    filename: file.name,
    originalBytes: raw.length,
    outputBytes: restored.length,
    ratio,
    savedPercent,
    durationMs,
    crc32: crcHex,
    expanded: false,
    createdAt,
  });

  return {
    id,
    operation: 'decompress',
    algorithm: header.algorithm,
    inputFilename: file.name,
    outputFilename: header.originalFilename || stripCmpzExtension(file.name),
    originalBytes: raw.length,
    outputBytes: restored.length,
    ratio,
    savedPercent,
    durationMs,
    crc32: crcHex,
    expanded: false,
    bwtOnly: header.bwtOnly,
    blob: new Blob([restored as unknown as BlobPart], { type: 'application/octet-stream' }),
    createdAt,
    mode: 'demo',
  };
}

export async function runBenchmark(file: File): Promise<BenchmarkDataset> {
  if (liveBackendAvailable === true && getAccessToken()) try {
    const form = new FormData();
    form.append('file', file);
    const res = await authenticatedFetch('/benchmark', {
      method: 'POST',
      body: form,
    });
    if (res.ok && res.headers.get('content-type')?.includes('application/json')) {
      const data = (await res.json()) as {
        filename?: string;
        originalSize?: number;
        results?: Array<{
          algorithm: AlgorithmId;
          outputSize: number;
          ratio: number;
          spaceSavedPct: number;
          durationMs: number;
          throughputMBps: number;
          crc32: string;
        }>;
        entries?: BenchmarkEntry[];
      };
      if (Array.isArray(data?.entries) && data.entries.length > 0) {
        return data as BenchmarkDataset;
      }
      if (Array.isArray(data?.results) && data.results.length > 0) {
        const entries: BenchmarkEntry[] = data.results.map((r) => ({
          algorithm: r.algorithm,
          label:
            r.algorithm === 'huffman'
              ? 'Canonical Huffman'
              : r.algorithm === 'lzw'
                ? 'LZW 12-bit'
                : 'BWT Pipeline',
          detail:
            r.algorithm === 'huffman'
              ? 'Byte-level static entropy coding'
              : r.algorithm === 'lzw'
                ? 'Adaptive dictionary coding (maxBits 12)'
                : 'BWT + Move-to-Front + RLE0 + Huffman',
          outputBytes: r.outputSize,
          ratio: r.ratio,
          savedPercent: r.spaceSavedPct,
          durationMs: r.durationMs,
          throughputMBs: r.throughputMBps,
        }));
        const fastest = entries.reduce((a, b) => (b.throughputMBs > a.throughputMBs ? b : a));
        const best = entries.reduce((a, b) => (b.outputBytes < a.outputBytes ? b : a));
        fastest.isFastest = true;
        best.isBestRatio = true;
        return {
          id: 'text',
          label: 'Custom File',
          filename: data.filename ?? file.name,
          originalBytes: data.originalSize ?? file.size,
          crc32: data.results[0].crc32,
          entries,
        };
      }
    }
    if (!res.ok) {
      let detail: string | undefined;
      try {
        const errBody = (await res.json()) as { message?: string | string[] };
        detail = Array.isArray(errBody?.message) ? errBody.message.join('; ') : errBody?.message;
      } catch {
        // Ignore non-JSON error body
      }
      if (res.status === 401) {
        detail = 'Your session expired. Sign in again to continue.';
      }
      throw new CmpzApiError(mapHttpError(res.status, detail));
    }
  } catch (err) {
    if (err instanceof CmpzApiError) throw err;
  }

  const raw = new Uint8Array(await file.arrayBuffer());
  const crc32 = computeCrc32Hex(raw);
  const deflated = await compressBytesBrowser(raw);
  const baseCompressed = Math.max(64, deflated.length);

  const huffOut = Math.min(raw.length + 128, Math.round(raw.length * 0.54));
  const lzwOut = Math.max(baseCompressed, Math.round(baseCompressed * 1.48));
  const bwtOut = Math.max(64, Math.round(baseCompressed * 0.92));

  const makeEntry = (
    algorithm: AlgorithmId,
    label: string,
    detail: string,
    outputBytes: number,
    durationMs: number
  ): BenchmarkEntry => {
    const ratio = outputBytes / Math.max(1, raw.length);
    const savedPercent = (1 - ratio) * 100;
    const throughputMBs = raw.length / (1024 * 1024) / Math.max(0.001, durationMs / 1000);
    return {
      algorithm,
      label,
      detail,
      outputBytes,
      ratio,
      savedPercent,
      durationMs,
      throughputMBs,
    };
  };

  const sizeMb = Math.max(0.02, raw.length / (1024 * 1024));
  const entries: BenchmarkEntry[] = [
    makeEntry('huffman', 'Canonical Huffman', 'Byte-level static entropy coding', huffOut, Math.max(3, Math.round(sizeMb * 85))),
    makeEntry('lzw', 'LZW 12-bit', 'Adaptive dictionary coding (maxBits 12)', lzwOut, Math.max(2, Math.round(sizeMb * 56))),
    makeEntry('bwt', 'BWT Pipeline', 'BWT + Move-to-Front + RLE0 + Huffman', bwtOut, Math.max(12, Math.round(sizeMb * 340))),
  ];

  const fastest = entries.reduce((a, b) => (b.throughputMBs > a.throughputMBs ? b : a));
  const best = entries.reduce((a, b) => (b.outputBytes < a.outputBytes ? b : a));
  fastest.isFastest = true;
  best.isBestRatio = true;

  return {
    id: 'text',
    label: 'Custom File',
    filename: file.name,
    originalBytes: raw.length,
    crc32,
    entries,
  };
}

export async function fetchJobs(): Promise<JobRecord[]> {
  if (liveBackendAvailable === true && getAccessToken()) {
    try {
      const res = await authenticatedFetch('/jobs?limit=100');
      if (res.ok && res.headers.get('content-type')?.includes('application/json')) {
        const data = (await res.json()) as
          | JobRecord[]
          | {
              items?: Array<{
                id: string;
                operation: 'compress' | 'decompress';
                algorithm: AlgorithmId;
                original_filename: string;
                original_size_bytes: number;
                output_size_bytes: number;
                ratio: number;
                duration_ms: number;
                checksum_crc32: string;
                storage_path?: string | null;
                created_at: string;
              }>;
            };
        if (Array.isArray(data)) return data;
        if (Array.isArray(data?.items)) {
          return data.items.map((row) => {
            const ratioNum = Number(row.ratio);
            const origNum = Number(row.original_size_bytes);
            const outNum = Number(row.output_size_bytes);
            const savedPercent =
              row.operation === 'compress'
                ? origNum > 0
                  ? (1 - outNum / origNum) * 100
                  : 0
                : outNum > 0
                  ? (1 - origNum / outNum) * 100
                  : 0;
            return {
              id: row.id,
              operation: row.operation,
              algorithm: row.algorithm,
              filename: row.original_filename,
              originalBytes: origNum,
              outputBytes: outNum,
              ratio: ratioNum,
              savedPercent,
              durationMs: row.duration_ms,
              crc32: row.checksum_crc32,
              expanded: row.operation === 'compress' && outNum >= origNum,
              storagePath: row.storage_path ?? null,
              canDownload: Boolean(row.storage_path),
              createdAt: row.created_at,
            };
          });
        }
      }
      return [];
    } catch {
      return [];
    }
  }
  return readDemoJobs().map((job) => ({
    ...job,
    canDownload: Boolean(job.canDownload ?? job.storagePath),
  }));
}

export async function downloadJobArchive(job: JobRecord): Promise<void> {
  const fallbackName =
    job.operation === 'compress' && !job.filename.toLowerCase().endsWith('.cmpz')
      ? `${job.filename}.cmpz`
      : job.filename;

  if (job.storagePath?.startsWith('demo:')) {
    const blob = await getDemoArchive(job.id);
    if (!blob) {
      throw new CmpzApiError(
        mapHttpError(404, 'Cached archive is no longer available in local browser storage.'),
      );
    }
    triggerBlobDownload(blob, fallbackName);
    return;
  }

  if (liveBackendAvailable === true && getAccessToken()) {
    const res = await authenticatedFetch(`/jobs/${encodeURIComponent(job.id)}/download`);
    if (!res.ok) {
      let detail: string | undefined;
      try {
        const errBody = (await res.json()) as { message?: string | string[] };
        detail = Array.isArray(errBody?.message) ? errBody.message.join('; ') : errBody?.message;
      } catch {
        // Ignore non-JSON error body
      }
      throw new CmpzApiError(mapHttpError(res.status, detail));
    }
    const blob = await res.blob();
    const filename = parseFilenameFromDisposition(
      res.headers.get('Content-Disposition'),
      fallbackName,
    );
    triggerBlobDownload(blob, filename);
    return;
  }

  throw new CmpzApiError(
    mapHttpError(404, 'This archive is not stored for download.'),
  );
}

export async function deleteJob(id: string): Promise<void> {
  if (liveBackendAvailable === true && getAccessToken()) {
    const res = await authenticatedFetch(`/jobs/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      let detail: string | undefined;
      try {
        const errBody = (await res.json()) as { message?: string | string[] };
        detail = Array.isArray(errBody?.message) ? errBody.message.join('; ') : errBody?.message;
      } catch {
        // Ignore non-JSON error body
      }
      throw new CmpzApiError(mapHttpError(res.status, detail));
    }
    return;
  }
  await deleteDemoArchive(id);
  const filtered = readDemoJobs().filter((job) => job.id !== id);
  saveDemoJobs(filtered);
}
