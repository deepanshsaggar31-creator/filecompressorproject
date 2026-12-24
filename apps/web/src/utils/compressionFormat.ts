import { MAX_UPLOAD_BYTES, type AlgorithmId } from '../types/cmpz';

// Precomputed IEEE 802.3 CRC-32 lookup table
const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

export function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function computeCrc32Hex(bytes: Uint8Array): string {
  return computeCrc32(bytes).toString(16).toUpperCase().padStart(8, '0');
}

export function formatBytes(bytes: number): string {
  const safe = Math.max(0, Math.round(bytes));
  return `${safe.toLocaleString('en-US')} B`;
}

export function formatBytesCompact(bytes: number): string {
  const safe = Math.max(0, bytes);
  if (safe < 1024) return `${Math.round(safe)} B`;
  if (safe < 1024 * 1024) return `${(safe / 1024).toFixed(1)} KB`;
  return `${(safe / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatRatio(ratio: number): string {
  if (!Number.isFinite(ratio) || ratio < 0) return '0.0000';
  return ratio.toFixed(4);
}

export function formatSavedBadge(savedPercent: number): string {
  if (!Number.isFinite(savedPercent)) return '0.00%';
  if (savedPercent >= 0) {
    return `-${savedPercent.toFixed(2)}%`;
  }
  return `+${Math.abs(savedPercent).toFixed(2)}%`;
}

export function formatDurationMs(ms: number): string {
  return `${Math.max(1, Math.round(ms))} ms`;
}

export function formatThroughputMBs(mbs: number): string {
  return `${Math.max(0.01, mbs).toFixed(2)} MB/s`;
}

export function formatRelativeTime(isoString: string, nowMs = Date.now()): string {
  const timestamp = Date.parse(isoString);
  if (Number.isNaN(timestamp)) return 'just now';
  const diffSec = Math.max(0, Math.floor((nowMs - timestamp) / 1000));
  if (diffSec < 45) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

export function isWithinUploadLimit(sizeBytes: number): boolean {
  return sizeBytes > 0 && sizeBytes <= MAX_UPLOAD_BYTES;
}

export function algorithmToCode(algorithm: AlgorithmId): number {
  if (algorithm === 'huffman') return 1;
  if (algorithm === 'lzw') return 2;
  return 3;
}

export function codeToAlgorithm(code: number): AlgorithmId | null {
  if (code === 1) return 'huffman';
  if (code === 2) return 'lzw';
  if (code === 3) return 'bwt';
  return null;
}

export function stripCmpzExtension(filename: string): string {
  return filename.toLowerCase().endsWith('.cmpz')
    ? filename.slice(0, -5) || 'restored.bin'
    : `${filename}.restored`;
}

const CMPZ_MAGIC = [0x43, 0x4d, 0x50, 0x5a]; // "CMPZ"
const CMPZ_VERSION = 1;

export interface EncodedCmpzHeader {
  algorithm: AlgorithmId;
  bwtOnly: boolean;
  stored?: boolean;
  originalBytes: number;
  crc32: number;
  originalFilename: string;
  payload: Uint8Array;
}

/**
 * Encodes a real binary .cmpz envelope containing magic bytes, version,
 * algorithm ID, flags, original size, IEEE CRC-32, original filename, and
 * payload bytes so client-side Demo Mode supports lossless roundtrip checks.
 */
export function encodeCmpzContainer(input: EncodedCmpzHeader): Uint8Array {
  const encoder = new TextEncoder();
  const nameBytes = encoder.encode(input.originalFilename.slice(0, 255));
  const headerLen = 4 + 1 + 1 + 1 + 4 + 4 + 2 + nameBytes.length;
  const out = new Uint8Array(headerLen + input.payload.length);
  const view = new DataView(out.buffer);

  out.set(CMPZ_MAGIC, 0);
  view.setUint8(4, CMPZ_VERSION);
  view.setUint8(5, algorithmToCode(input.algorithm));
  view.setUint8(6, (input.bwtOnly ? 1 : 0) | (input.stored ? 4 : 0));
  view.setUint32(7, input.originalBytes >>> 0, false);
  view.setUint32(11, input.crc32 >>> 0, false);
  view.setUint16(15, nameBytes.length, false);
  out.set(nameBytes, 17);
  out.set(input.payload, headerLen);
  return out;
}

export function decodeCmpzContainer(bytes: Uint8Array): EncodedCmpzHeader {
  if (bytes.length < 17) {
    throw new Error('Archive header is truncated or invalid (.cmpz expected).');
  }
  for (let i = 0; i < 4; i++) {
    if (bytes[i] !== CMPZ_MAGIC[i]) {
      throw new Error('Missing CMPZ magic header. This file is not a valid .cmpz archive.');
    }
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint8(4);
  if (version !== CMPZ_VERSION) {
    throw new Error(`Unsupported .cmpz archive version (${version}).`);
  }
  const algorithm = codeToAlgorithm(view.getUint8(5));
  if (!algorithm) {
    throw new Error('Unknown compression algorithm identifier in .cmpz header.');
  }
  const flags = view.getUint8(6);
  const bwtOnly = (flags & 1) === 1;
  const stored = (flags & 4) === 4;
  const originalBytes = view.getUint32(7, false);
  const crc32 = view.getUint32(11, false);
  const nameLen = view.getUint16(15, false);
  const headerLen = 17 + nameLen;
  if (bytes.length < headerLen) {
    throw new Error('Corrupt .cmpz filename table.');
  }
  const decoder = new TextDecoder();
  const originalFilename = decoder.decode(bytes.subarray(17, headerLen)) || 'restored.bin';
  const payload = bytes.subarray(headerLen);

  return {
    algorithm,
    bwtOnly,
    stored,
    originalBytes,
    crc32,
    originalFilename,
    payload,
  };
}
