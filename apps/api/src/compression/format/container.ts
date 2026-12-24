import { CompressionError } from './errors';

export const CMPZ_MAGIC = new Uint8Array([0x43, 0x4d, 0x50, 0x5a]); // "CMPZ"
export const CMPZ_VERSION = 0x01;
export const CMPZ_VERSION_COMPACT = 0x02;
export const DEFAULT_MAX_DECOMPRESSED_BYTES = 100 * 1024 * 1024; // 100 MB
export const MAX_FILENAME_BYTES = 255;

export enum AlgorithmId {
  Huffman = 0x01,
  Lzw = 0x02,
  Bwt = 0x03,
}

export type AlgorithmName = 'huffman' | 'lzw' | 'bwt';

export const CMPZ_FLAGS = {
  BWT_ONLY: 0x01,
  CHUNKED_BLOCKS: 0x02,
  STORED: 0x04,
} as const;

export const FIXED_HEADER_SIZE = 22; // Legacy v1: 4 magic + 1 ver + 1 algo + 1 flags + 1 res + 8 size + 4 crc + 2 nameLen
const MIN_COMPACT_HEADER_SIZE = 11; // v2 min: 4 magic + 1 ver + 1 meta + 1 varint + 4 crc (+ 1 nameLen = 12)

function encodeVarint(value: number): number[] {
  const bytes: number[] = [];
  let v = value;
  while (v >= 0x80) {
    bytes.push((v % 128) | 0x80);
    v = Math.floor(v / 128);
  }
  bytes.push(v);
  return bytes;
}

function readVarint(
  input: Uint8Array,
  offset: number,
): { value: number; nextOffset: number } {
  let result = 0;
  let multiplier = 1;
  let pos = offset;
  while (pos < input.length) {
    const byte = input[pos++];
    result += (byte & 0x7f) * multiplier;
    if ((byte & 0x80) === 0) {
      return { value: result, nextOffset: pos };
    }
    multiplier *= 128;
    if (multiplier > Number.MAX_SAFE_INTEGER) {
      throw new CompressionError('CORRUPT_DATA', 'CMPZ v2 originalSize varint overflow');
    }
  }
  throw new CompressionError('TRUNCATED_INPUT', 'Input truncated inside CMPZ v2 size field');
}

export function getCompactHeaderSize(originalSize: number, filenameBytes: number): number {
  return 4 + 1 + 1 + encodeVarint(originalSize).length + 4 + 1 + filenameBytes;
}

export interface ContainerHeader {
  version: number;
  algorithmId: AlgorithmId;
  algorithm: AlgorithmName;
  flags: number;
  originalSize: number;
  crc32: number;
  filename: string;
  payloadOffset: number;
}

export function algorithmNameToId(name: AlgorithmName): AlgorithmId {
  switch (name) {
    case 'huffman':
      return AlgorithmId.Huffman;
    case 'lzw':
      return AlgorithmId.Lzw;
    case 'bwt':
      return AlgorithmId.Bwt;
    default:
      throw new CompressionError('UNSUPPORTED_ALGORITHM', `Unsupported algorithm: ${String(name)}`);
  }
}

export function algorithmIdToName(id: number): AlgorithmName {
  switch (id) {
    case AlgorithmId.Huffman:
      return 'huffman';
    case AlgorithmId.Lzw:
      return 'lzw';
    case AlgorithmId.Bwt:
      return 'bwt';
    default:
      throw new CompressionError('UNSUPPORTED_ALGORITHM', `Unsupported CMPZ algorithm ID: 0x${id.toString(16)}`);
  }
}

/**
 * Strip directory paths, control characters, and quotes to prevent path traversal
 * and Content-Disposition header injection.
 */
export function sanitizeFilename(rawName?: string): string {
  if (!rawName) {
    return 'file.bin';
  }
  const normalized = rawName.replace(/\\/g, '/');
  const lastSegment = normalized.split('/').pop() ?? '';
  const cleaned = lastSegment
    .replace(/[\u0000-\u001f\u007f"<>:|?*]/g, '')
    .replace(/^\.+$/, '')
    .trim();

  if (!cleaned) {
    return 'file.bin';
  }

  const encoder = new TextEncoder();
  const encoded = encoder.encode(cleaned);
  if (encoded.length <= MAX_FILENAME_BYTES) {
    return cleaned;
  }

  // Safely truncate UTF-8 without splitting a multi-byte sequence
  const decoder = new TextDecoder('utf-8', { fatal: false });
  let sliceLen = MAX_FILENAME_BYTES;
  while (sliceLen > 0 && (encoded[sliceLen] & 0xc0) === 0x80) {
    sliceLen--;
  }
  return decoder.decode(encoded.subarray(0, sliceLen)).replace(/\uFFFD/g, '') || 'file.bin';
}

export function encodeContainer(
  params: {
    algorithm: AlgorithmName;
    flags?: number;
    originalSize: number;
    crc32: number;
    filename?: string;
  },
  payload: Uint8Array,
): Uint8Array {
  const safeName = sanitizeFilename(params.filename);
  const nameBytes = new TextEncoder().encode(safeName);
  if (nameBytes.length > MAX_FILENAME_BYTES) {
    throw new CompressionError('INVALID_OPTIONS', 'Sanitized filename exceeds 255 UTF-8 bytes');
  }

  const algoId = algorithmNameToId(params.algorithm);
  const flags = (params.flags ?? 0) & 0x0f;

  // Use compact v2 header (saves 9–10 B on small files) when originalSize fits cleanly.
  if (params.originalSize <= 0xffffffff) {
    const sizeVarint = encodeVarint(params.originalSize);
    const headerSize = 4 + 1 + 1 + sizeVarint.length + 4 + 1 + nameBytes.length;
    const out = new Uint8Array(headerSize + payload.length);
    const view = new DataView(out.buffer, out.byteOffset, out.byteLength);

    out.set(CMPZ_MAGIC, 0);
    view.setUint8(4, CMPZ_VERSION_COMPACT);
    view.setUint8(5, ((algoId & 0x0f) << 4) | flags);
    let pos = 6;
    for (let i = 0; i < sizeVarint.length; i++) {
      out[pos++] = sizeVarint[i];
    }
    view.setUint32(pos, params.crc32 >>> 0, false);
    pos += 4;
    view.setUint8(pos++, nameBytes.length);
    out.set(nameBytes, pos);
    out.set(payload, headerSize);
    return out;
  }

  const headerSize = FIXED_HEADER_SIZE + nameBytes.length;
  const out = new Uint8Array(headerSize + payload.length);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);

  out.set(CMPZ_MAGIC, 0);
  view.setUint8(4, CMPZ_VERSION);
  view.setUint8(5, algoId);
  view.setUint8(6, (params.flags ?? 0) & 0xff);
  view.setUint8(7, 0x00); // reserved
  view.setBigUint64(8, BigInt(params.originalSize), false);
  view.setUint32(16, params.crc32 >>> 0, false);
  view.setUint16(20, nameBytes.length, false);
  out.set(nameBytes, FIXED_HEADER_SIZE);
  out.set(payload, headerSize);

  return out;
}

export function decodeContainerHeader(
  input: Uint8Array,
  maxDecompressedBytes = DEFAULT_MAX_DECOMPRESSED_BYTES,
): ContainerHeader {
  if (input.length < MIN_COMPACT_HEADER_SIZE) {
    throw new CompressionError(
      'TRUNCATED_INPUT',
      `Input too short for CMPZ header (${input.length} < ${MIN_COMPACT_HEADER_SIZE} bytes)`,
    );
  }

  for (let i = 0; i < 4; i++) {
    if (input[i] !== CMPZ_MAGIC[i]) {
      throw new CompressionError('INVALID_MAGIC', 'Invalid CMPZ header magic bytes');
    }
  }

  const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
  const version = view.getUint8(4);

  if (version === CMPZ_VERSION_COMPACT) {
    const meta = view.getUint8(5);
    const algorithmId = (meta >>> 4) as AlgorithmId;
    const algorithm = algorithmIdToName(algorithmId);
    const flags = meta & 0x0f;
    const sizeInfo = readVarint(input, 6);
    if (sizeInfo.value > maxDecompressedBytes) {
      throw new CompressionError(
        'DECOMPRESSION_LIMIT_EXCEEDED',
        `Declared original size (${sizeInfo.value} bytes) exceeds limit (${maxDecompressedBytes} bytes)`,
      );
    }
    const crcOffset = sizeInfo.nextOffset;
    if (input.length < crcOffset + 5) {
      throw new CompressionError('TRUNCATED_INPUT', 'Input truncated inside CMPZ v2 header');
    }
    const crc = view.getUint32(crcOffset, false);
    const nameLen = view.getUint8(crcOffset + 4);
    const nameStart = crcOffset + 5;
    const payloadOffset = nameStart + nameLen;
    if (input.length < payloadOffset) {
      throw new CompressionError('TRUNCATED_INPUT', 'Input truncated inside CMPZ v2 filename field');
    }
    const rawFilename = new TextDecoder('utf-8', { fatal: false }).decode(
      input.subarray(nameStart, payloadOffset),
    );
    const filename = sanitizeFilename(rawFilename);
    return {
      version,
      algorithmId,
      algorithm,
      flags,
      originalSize: sizeInfo.value,
      crc32: crc >>> 0,
      filename,
      payloadOffset,
    };
  }

  if (version !== CMPZ_VERSION) {
    throw new CompressionError('UNSUPPORTED_VERSION', `Unsupported CMPZ version: ${version}`);
  }
  if (input.length < FIXED_HEADER_SIZE) {
    throw new CompressionError(
      'TRUNCATED_INPUT',
      `Input too short for CMPZ v1 header (${input.length} < ${FIXED_HEADER_SIZE} bytes)`,
    );
  }

  const algorithmId = view.getUint8(5) as AlgorithmId;
  const algorithm = algorithmIdToName(algorithmId);
  const flags = view.getUint8(6);
  const originalSizeBig = view.getBigUint64(8, false);
  if (originalSizeBig > BigInt(maxDecompressedBytes)) {
    throw new CompressionError(
      'DECOMPRESSION_LIMIT_EXCEEDED',
      `Declared original size (${originalSizeBig.toString()} bytes) exceeds limit (${maxDecompressedBytes} bytes)`,
    );
  }
  const originalSize = Number(originalSizeBig);
  const crc = view.getUint32(16, false);
  const nameLen = view.getUint16(20, false);

  const payloadOffset = FIXED_HEADER_SIZE + nameLen;
  if (input.length < payloadOffset) {
    throw new CompressionError('TRUNCATED_INPUT', 'Input truncated inside CMPZ filename field');
  }

  const rawFilename = new TextDecoder('utf-8', { fatal: false }).decode(
    input.subarray(FIXED_HEADER_SIZE, payloadOffset),
  );
  const filename = sanitizeFilename(rawFilename);

  return {
    version,
    algorithmId,
    algorithm,
    flags,
    originalSize,
    crc32: crc >>> 0,
    filename,
    payloadOffset,
  };
}
