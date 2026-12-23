import { performance } from 'node:perf_hooks';
import {
  compressBwt,
  decompressBwt,
  DEFAULT_BWT_BLOCK_SIZE,
} from './algorithms/bwt';
import { compressHuffman, decompressHuffman } from './algorithms/huffman';
import { compressLzw, decompressLzw, DEFAULT_LZW_MAX_BITS } from './algorithms/lzw';
import {
  AlgorithmName,
  CMPZ_FLAGS,
  decodeContainerHeader,
  DEFAULT_MAX_DECOMPRESSED_BYTES,
  encodeContainer,
  sanitizeFilename,
} from './format/container';
import { crc32, formatCrc32Hex } from './format/crc32';
import { CompressionError } from './format/errors';

export { CompressionError } from './format/errors';
export type { CompressionErrorCode } from './format/errors';
export type { AlgorithmName, ContainerHeader } from './format/container';
export {
  CMPZ_FLAGS,
  CMPZ_VERSION,
  DEFAULT_MAX_DECOMPRESSED_BYTES,
  sanitizeFilename,
} from './format/container';
export { crc32, formatCrc32Hex } from './format/crc32';
export {
  DEFAULT_BWT_BLOCK_SIZE,
  forwardBwt,
  inverseBwt,
  mtfDecode,
  mtfEncode,
  rle0Decode,
  rle0Encode,
} from './algorithms/bwt';
export { DEFAULT_LZW_MAX_BITS } from './algorithms/lzw';

export interface CompressOptions {
  algorithm: AlgorithmName;
  filename?: string;
  lzwMaxBits?: number;
  bwtBlockSize?: number;
  bwtOnly?: boolean;
}

export interface CompressionMetrics {
  algorithm: AlgorithmName;
  filename: string;
  originalSize: number;
  outputSize: number;
  ratio: number; // outputSize / originalSize (0 when originalSize === 0)
  spaceSavedPct: number; // (1 - ratio) * 100
  durationMs: number;
  crc32: string;
  expanded: boolean;
  stored?: boolean;
  bwtOnly?: boolean;
}

export interface CompressResult {
  data: Uint8Array;
  metrics: CompressionMetrics;
}

export interface DecompressOptions {
  maxDecompressedBytes?: number;
}

export interface DecompressResult {
  data: Uint8Array;
  metrics: CompressionMetrics;
}

export interface BenchmarkEntry extends CompressionMetrics {
  throughputMBps: number;
}

function computeRatio(originalSize: number, outputSize: number): {
  ratio: number;
  spaceSavedPct: number;
} {
  if (originalSize === 0) {
    return { ratio: 0, spaceSavedPct: 0 };
  }
  const ratio = Number((outputSize / originalSize).toFixed(4));
  const spaceSavedPct = Number(((1 - outputSize / originalSize) * 100).toFixed(2));
  return { ratio, spaceSavedPct };
}

export function compress(input: Uint8Array, options: CompressOptions): CompressResult {
  const start = performance.now();
  const safeName = sanitizeFilename(options.filename);
  const checksum = crc32(input);
  let flags = 0;
  let stored = false;
  let payload: Uint8Array;
  const bwtOnly = options.algorithm === 'bwt' && Boolean(options.bwtOnly);

  switch (options.algorithm) {
    case 'huffman':
      payload = compressHuffman(input);
      break;
    case 'lzw':
      payload = compressLzw(input, options.lzwMaxBits ?? DEFAULT_LZW_MAX_BITS);
      break;
    case 'bwt': {
      flags = CMPZ_FLAGS.CHUNKED_BLOCKS | (bwtOnly ? CMPZ_FLAGS.BWT_ONLY : 0);
      payload = compressBwt(input, {
        blockSize: options.bwtBlockSize ?? DEFAULT_BWT_BLOCK_SIZE,
        bwtOnly,
      });
      break;
    }
    default:
      throw new CompressionError(
        'UNSUPPORTED_ALGORITHM',
        `Unsupported algorithm: ${String(options.algorithm)}`,
      );
  }

  // Automatic STORED fallback: never let an algorithm inflate payload bytes
  // (critical for small files, random data, and already-compressed binaries).
  if (!bwtOnly && input.length > 0 && payload.length >= input.length) {
    payload = input;
    flags = (flags & ~CMPZ_FLAGS.CHUNKED_BLOCKS) | CMPZ_FLAGS.STORED;
    stored = true;
  }

  const data = encodeContainer(
    {
      algorithm: options.algorithm,
      flags,
      originalSize: input.length,
      crc32: checksum,
      filename: safeName,
    },
    payload,
  );

  const durationMs = Math.max(0, Math.round(performance.now() - start));
  const { ratio, spaceSavedPct } = computeRatio(input.length, data.length);

  return {
    data,
    metrics: {
      algorithm: options.algorithm,
      filename: safeName,
      originalSize: input.length,
      outputSize: data.length,
      ratio,
      spaceSavedPct,
      durationMs,
      crc32: formatCrc32Hex(checksum),
      expanded: input.length > 0 && data.length >= input.length,
      stored,
      ...(options.algorithm === 'bwt' ? { bwtOnly } : {}),
    },
  };
}

export function decompress(
  input: Uint8Array,
  options: DecompressOptions = {},
): DecompressResult {
  const start = performance.now();
  const maxBytes = options.maxDecompressedBytes ?? DEFAULT_MAX_DECOMPRESSED_BYTES;
  const header = decodeContainerHeader(input, maxBytes);
  const payload = input.subarray(header.payloadOffset);

  const isStored = (header.flags & CMPZ_FLAGS.STORED) !== 0;
  let data: Uint8Array;
  if (isStored) {
    if (payload.length !== header.originalSize) {
      throw new CompressionError(
        'CORRUPT_DATA',
        `Stored payload length mismatch (${payload.length} !== ${header.originalSize})`,
      );
    }
    data = payload.slice();
  } else {
    switch (header.algorithm) {
      case 'huffman':
        data = decompressHuffman(payload, header.originalSize);
        break;
      case 'lzw':
        data = decompressLzw(payload, header.originalSize);
        break;
      case 'bwt': {
        const bwtOnly = (header.flags & CMPZ_FLAGS.BWT_ONLY) !== 0;
        data = decompressBwt(payload, header.originalSize, bwtOnly);
        break;
      }
      default:
        throw new CompressionError(
          'UNSUPPORTED_ALGORITHM',
          `Unsupported CMPZ algorithm: ${header.algorithm}`,
        );
    }
  }

  const actualCrc = crc32(data);
  if (actualCrc !== header.crc32) {
    throw new CompressionError(
      'CRC_MISMATCH',
      `CRC-32 mismatch: expected ${formatCrc32Hex(header.crc32)}, got ${formatCrc32Hex(actualCrc)}`,
    );
  }

  const durationMs = Math.max(0, Math.round(performance.now() - start));
  const { ratio, spaceSavedPct } = computeRatio(input.length, data.length);

  return {
    data,
    metrics: {
      algorithm: header.algorithm,
      filename: header.filename,
      originalSize: input.length,
      outputSize: data.length,
      ratio,
      spaceSavedPct,
      durationMs,
      crc32: formatCrc32Hex(actualCrc),
      expanded: false,
      ...(header.algorithm === 'bwt'
        ? { bwtOnly: (header.flags & CMPZ_FLAGS.BWT_ONLY) !== 0 }
        : {}),
    },
  };
}

export function benchmark(input: Uint8Array, filename = 'benchmark.bin'): BenchmarkEntry[] {
  const algorithms: AlgorithmName[] = ['huffman', 'lzw', 'bwt'];
  return algorithms.map((algorithm) => {
    const start = performance.now();
    const { metrics } = compress(input, { algorithm, filename });
    const elapsedSec = Math.max((performance.now() - start) / 1000, 0.0001);
    const throughputMBps = Number(((input.length / (1024 * 1024)) / elapsedSec).toFixed(2));
    return {
      ...metrics,
      throughputMBps,
    };
  });
}
