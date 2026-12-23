export type AlgorithmId = 'huffman' | 'lzw' | 'bwt';
export type BadgeType = 'HUFF' | 'LZW' | 'BWT' | 'CMPZ';
export type OperationType = 'compress' | 'decompress';
export type AppView = 'workspace' | 'benchmark' | 'history' | 'auth';

export interface CompressOptions {
  lzwMaxBits: number; // 9–16, default 12
  bwtBlockSizeKb: 32 | 64 | 128 | 256;
  bwtOnly: boolean;
}

export interface CompressionResult {
  id: string;
  operation: OperationType;
  algorithm: AlgorithmId;
  inputFilename: string;
  outputFilename: string;
  originalBytes: number;
  outputBytes: number;
  ratio: number; // outputBytes / originalBytes
  savedPercent: number; // (1 - ratio) * 100
  durationMs: number;
  crc32: string;
  expanded: boolean;
  stored?: boolean;
  bwtOnly?: boolean;
  blob: Blob;
  createdAt: string;
  mode: 'live' | 'demo';
}

export interface JobRecord {
  id: string;
  operation: OperationType;
  algorithm: AlgorithmId;
  filename: string;
  originalBytes: number;
  outputBytes: number;
  ratio: number;
  savedPercent: number;
  durationMs: number;
  crc32: string;
  expanded: boolean;
  storagePath?: string | null;
  canDownload?: boolean;
  createdAt: string;
}

export interface BenchmarkEntry {
  algorithm: AlgorithmId;
  label: string;
  detail: string;
  outputBytes: number;
  ratio: number;
  savedPercent: number;
  durationMs: number;
  throughputMBs: number;
  isFastest?: boolean;
  isBestRatio?: boolean;
}

export interface BenchmarkDataset {
  id: 'text' | 'json' | 'logs';
  label: string;
  filename: string;
  originalBytes: number;
  crc32: string;
  entries: BenchmarkEntry[];
}

export interface HealthStatus {
  status: 'online' | 'demo' | 'degraded';
  workersActive: number;
  workersMax: number;
  queueDepth: number;
  uptimeLabel: string;
  latencyMs: number;
}

export interface AuthUser {
  id: string;
  email: string;
  mode: 'supabase' | 'demo';
}

export interface ApiErrorInfo {
  status: number;
  title: string;
  message: string;
}

export const ALGORITHM_META: Record<
  AlgorithmId,
  {
    id: AlgorithmId;
    name: string;
    shortName: string;
    badge: BadgeType;
    description: string;
    accentHex: string;
    accentTint: string;
    isDefault?: boolean;
  }
> = {
  huffman: {
    id: 'huffman',
    name: 'Canonical Huffman',
    shortName: 'Huffman',
    badge: 'HUFF',
    description: 'Fast byte-level entropy coding with compact canonical code tables.',
    accentHex: '#EF4444',
    accentTint: 'rgba(239, 68, 68, 0.14)',
  },
  lzw: {
    id: 'lzw',
    name: 'LZW Dictionary',
    shortName: 'LZW 12-bit',
    badge: 'LZW',
    description: 'Adaptive dictionary coding (maxBits 9–16) tuned for speed on structured data.',
    accentHex: '#6366F1',
    accentTint: 'rgba(99, 102, 241, 0.14)',
  },
  bwt: {
    id: 'bwt',
    name: 'BWT Pipeline',
    shortName: 'BWT',
    badge: 'BWT',
    description: 'Burrows–Wheeler transform + Move-to-Front + RLE0 + Huffman entropy pass.',
    accentHex: '#10B981',
    accentTint: 'rgba(16, 185, 129, 0.14)',
    isDefault: true,
  },
};

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB
export const DEFAULT_COMPRESS_OPTIONS: CompressOptions = {
  lzwMaxBits: 12,
  bwtBlockSizeKb: 128,
  bwtOnly: false,
};
