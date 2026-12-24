import { BitReader, BitWriter } from '../format/bit-io';
import { CompressionError } from '../format/errors';
import { decodeCanonicalSymbols, encodeCanonicalSymbols } from './huffman';

export const DEFAULT_BWT_BLOCK_SIZE = 64 * 1024; // 64 KB
export const MIN_BWT_BLOCK_SIZE = 1024;
export const MAX_BWT_BLOCK_SIZE = 512 * 1024; // 512 KB

// RLE0 alphabet: 0 = RUNA, 1 = RUNB, 2..256 = MTF values 1..255
const RLE0_ALPHABET_SIZE = 257;
const RUNA = 0;
const RUNB = 1;

/**
 * Forward Burrows-Wheeler Transform using cyclic prefix-doubling suffix array
 * with radix/counting sort — O(n log n) time, O(n) space.
 */
export function forwardBwt(block: Uint8Array): { transformed: Uint8Array; primaryIndex: number } {
  const n = block.length;
  if (n <= 1) {
    return { transformed: block.slice(), primaryIndex: 0 };
  }

  let sa = new Int32Array(n);
  let tmpSa = new Int32Array(n);
  let rank = new Int32Array(n);
  let nextRank = new Int32Array(n);

  // Initial counting sort over byte values 0..255
  let maxRank = 256;
  let counts = new Int32Array(Math.max(maxRank, n));
  for (let i = 0; i < n; i++) {
    counts[block[i]]++;
  }
  for (let i = 1; i < 256; i++) {
    counts[i] += counts[i - 1];
  }
  for (let i = n - 1; i >= 0; i--) {
    sa[--counts[block[i]]] = i;
  }

  // Initial equivalence classes
  rank[sa[0]] = 0;
  let classes = 1;
  for (let i = 1; i < n; i++) {
    if (block[sa[i]] !== block[sa[i - 1]]) {
      classes++;
    }
    rank[sa[i]] = classes - 1;
  }

  // Cyclic prefix doubling
  for (let k = 1; k < n && classes < n; k <<= 1) {
    // Shifting sorted SA indices back by k yields cyclic second-key order.
    for (let i = 0; i < n; i++) {
      let shifted = sa[i] - k;
      if (shifted < 0) shifted += n;
      tmpSa[i] = shifted;
    }

    // Stable counting sort by first key rank[tmpSa[i]]
    counts.fill(0, 0, classes);
    for (let i = 0; i < n; i++) {
      counts[rank[tmpSa[i]]]++;
    }
    for (let i = 1; i < classes; i++) {
      counts[i] += counts[i - 1];
    }
    for (let i = n - 1; i >= 0; i--) {
      const idx = tmpSa[i];
      sa[--counts[rank[idx]]] = idx;
    }

    nextRank[sa[0]] = 0;
    let nextClasses = 1;
    for (let i = 1; i < n; i++) {
      const a = sa[i];
      const b = sa[i - 1];
      let a2 = a + k;
      if (a2 >= n) a2 -= n;
      let b2 = b + k;
      if (b2 >= n) b2 -= n;
      if (rank[a] !== rank[b] || rank[a2] !== rank[b2]) {
        nextClasses++;
      }
      nextRank[a] = nextClasses - 1;
    }

    const swap = rank;
    rank = nextRank;
    nextRank = swap;
    classes = nextClasses;
  }

  const transformed = new Uint8Array(n);
  let primaryIndex = 0;
  for (let i = 0; i < n; i++) {
    const pos = sa[i];
    if (pos === 0) {
      primaryIndex = i;
      transformed[i] = block[n - 1];
    } else {
      transformed[i] = block[pos - 1];
    }
  }

  return { transformed, primaryIndex };
}

/**
 * Inverse Burrows-Wheeler Transform via LF-mapping — O(n) time, O(n) space.
 */
export function inverseBwt(transformed: Uint8Array, primaryIndex: number): Uint8Array {
  const n = transformed.length;
  if (n === 0) {
    return new Uint8Array(0);
  }
  if (primaryIndex < 0 || primaryIndex >= n) {
    throw new CompressionError(
      'CORRUPT_DATA',
      `Invalid BWT primaryIndex: ${primaryIndex} (block length ${n})`,
    );
  }

  const counts = new Uint32Array(256);
  for (let i = 0; i < n; i++) {
    counts[transformed[i]]++;
  }

  const firstOcc = new Uint32Array(256);
  let total = 0;
  for (let b = 0; b < 256; b++) {
    firstOcc[b] = total;
    total += counts[b];
  }

  const seen = new Uint32Array(256);
  const lf = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const b = transformed[i];
    lf[i] = firstOcc[b] + seen[b]++;
  }

  const out = new Uint8Array(n);
  let idx = primaryIndex;
  for (let i = n - 1; i >= 0; i--) {
    out[i] = transformed[idx];
    idx = lf[idx];
  }

  return out;
}

/** Move-To-Front transform over byte alphabet 0..255. */
export function mtfEncode(input: Uint8Array): Uint8Array {
  const table = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    table[i] = i;
  }

  const out = new Uint8Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const target = input[i];
    let pos = 0;
    while (table[pos] !== target) {
      pos++;
    }
    out[i] = pos;
    // Shift entries right to move target to front
    for (let j = pos; j > 0; j--) {
      table[j] = table[j - 1];
    }
    table[0] = target;
  }
  return out;
}

export function mtfDecode(input: Uint8Array): Uint8Array {
  const table = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    table[i] = i;
  }

  const out = new Uint8Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const pos = input[i];
    const value = table[pos];
    out[i] = value;
    for (let j = pos; j > 0; j--) {
      table[j] = table[j - 1];
    }
    table[0] = value;
  }
  return out;
}

/**
 * Bijective base-2 zero-run-length encoding (bzip2 style):
 * - Runs of 0 are encoded with RUNA (0, weight 1) and RUNB (1, weight 2).
 * - Non-zero MTF value v (1..255) is shifted to v + 1 (2..256).
 */
export function rle0Encode(mtf: Uint8Array): Uint16Array {
  const out: number[] = [];
  let zeroRun = 0;

  const flushZeros = (): void => {
    while (zeroRun > 0) {
      zeroRun -= 1;
      out.push((zeroRun & 1) === 0 ? RUNA : RUNB);
      zeroRun >>>= 1;
    }
  };

  for (let i = 0; i < mtf.length; i++) {
    const v = mtf[i];
    if (v === 0) {
      zeroRun++;
    } else {
      flushZeros();
      out.push(v + 1);
    }
  }
  flushZeros();

  return Uint16Array.from(out);
}

export function rle0Decode(symbols: Uint16Array, expectedBlockLen: number): Uint8Array {
  const out = new Uint8Array(expectedBlockLen);
  let outPos = 0;
  let i = 0;

  while (i < symbols.length) {
    const sym = symbols[i];
    if (sym === RUNA || sym === RUNB) {
      let runLen = 0;
      let power = 1;
      while (i < symbols.length && (symbols[i] === RUNA || symbols[i] === RUNB)) {
        runLen += (symbols[i] + 1) * power;
        power *= 2;
        i++;
      }
      if (outPos + runLen > expectedBlockLen) {
        throw new CompressionError('CORRUPT_DATA', 'BWT RLE0 zero-run exceeds block length');
      }
      // Uint8Array is zero-initialized, so advancing outPos emits `runLen` zeros.
      outPos += runLen;
    } else {
      if (sym > 256) {
        throw new CompressionError('CORRUPT_DATA', `Invalid BWT RLE0 symbol: ${sym}`);
      }
      if (outPos >= expectedBlockLen) {
        throw new CompressionError('CORRUPT_DATA', 'BWT RLE0 output exceeds block length');
      }
      out[outPos++] = sym - 1;
      i++;
    }
  }

  if (outPos !== expectedBlockLen) {
    throw new CompressionError(
      'CORRUPT_DATA',
      `BWT RLE0 decoded length mismatch (${outPos} !== ${expectedBlockLen})`,
    );
  }

  return out;
}

const BWT_COMPACT_SINGLE_BLOCK = 0x80;
const BWT_COMPACT_EXPGOLOMB_FLAG = 0x40;

function writeExpGolomb(writer: BitWriter, x: number, k: number): void {
  const offset = 1 << k;
  const val = x + offset;
  const group = Math.floor(Math.log2(val)) - k;
  if (group > 0) {
    writer.writeBits(0, group);
  }
  writer.writeBits(val, group + k + 1);
}

function readExpGolomb(reader: BitReader, k: number): number {
  let zeros = 0;
  while (reader.readBit() === 0) {
    zeros++;
    if (zeros > 24) {
      throw new CompressionError('CORRUPT_DATA', 'BWT Exp-Golomb code overflow');
    }
  }
  const restBits = zeros + k;
  const rest = restBits > 0 ? reader.readBits(restBits) : 0;
  return ((1 << restBits) | rest) - (1 << k);
}

function encodeRleExpGolomb(rle: Uint16Array, k: number): Uint8Array {
  const writer = new BitWriter(Math.max(32, rle.length));
  for (let i = 0; i < rle.length; i++) {
    writeExpGolomb(writer, rle[i], k);
  }
  return writer.finish();
}

function decodeRleExpGolombToMtf(
  payload: Uint8Array,
  offset: number,
  expectedBlockLen: number,
  k: number,
): Uint8Array {
  const reader = new BitReader(payload, offset);
  const out = new Uint8Array(expectedBlockLen);
  let outPos = 0;
  let power = 1;
  let inRun = false;

  while (outPos < expectedBlockLen) {
    const sym = readExpGolomb(reader, k);
    if (sym === RUNA || sym === RUNB) {
      const add = (sym + 1) * power;
      if (outPos + add > expectedBlockLen) {
        throw new CompressionError('CORRUPT_DATA', 'BWT Exp-Golomb zero-run exceeds block length');
      }
      outPos += add;
      power *= 2;
      inRun = true;
    } else {
      if (sym > 256) {
        throw new CompressionError('CORRUPT_DATA', `Invalid BWT RLE0 symbol: ${sym}`);
      }
      if (inRun) {
        power = 1;
        inRun = false;
      }
      out[outPos++] = sym - 1;
    }
  }
  return out;
}

function writeVarint(target: number[], value: number): void {
  let v = value >>> 0;
  while (v >= 0x80) {
    target.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  target.push(v);
}

function readVarint(bytes: Uint8Array, offset: number): { value: number; nextOffset: number } {
  let result = 0;
  let shift = 0;
  let pos = offset;
  while (pos < bytes.length) {
    const byte = bytes[pos++];
    result |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      return { value: result >>> 0, nextOffset: pos };
    }
    shift += 7;
    if (shift > 35) {
      throw new CompressionError('CORRUPT_DATA', 'BWT varint overflow');
    }
  }
  throw new CompressionError('TRUNCATED_INPUT', 'Truncated BWT compact header varint');
}

export interface BwtOptions {
  blockSize?: number;
  bwtOnly?: boolean;
}

export function compressBwt(input: Uint8Array, options: BwtOptions = {}): Uint8Array {
  const blockSize = options.blockSize ?? DEFAULT_BWT_BLOCK_SIZE;
  const bwtOnly = Boolean(options.bwtOnly);

  if (
    !Number.isInteger(blockSize) ||
    blockSize < MIN_BWT_BLOCK_SIZE ||
    blockSize > MAX_BWT_BLOCK_SIZE
  ) {
    throw new CompressionError(
      'INVALID_OPTIONS',
      `BWT blockSize must be an integer between ${MIN_BWT_BLOCK_SIZE} and ${MAX_BWT_BLOCK_SIZE}`,
    );
  }

  if (input.length === 0) {
    const emptyHeader = new Uint8Array(8);
    const view = new DataView(emptyHeader.buffer);
    view.setUint32(0, blockSize, false);
    view.setUint32(4, 0, false); // blockCount = 0
    return emptyHeader;
  }

  // Compact single-block encoding: cuts 24B fixed header down to 2–5B for files <= blockSize.
  // For small blocks, automatically compares canonical Huffman vs. zero-header Exp-Golomb (k=0/1)
  // over RLE0(MTF(BWT(input))) so BWT never wastes 45B+ on a Huffman table for a 160B file.
  if (!bwtOnly && input.length <= blockSize) {
    const { transformed, primaryIndex } = forwardBwt(input);
    const mtf = mtfEncode(transformed);
    const rle = rle0Encode(mtf);
    const huff = encodeCanonicalSymbols(rle, RLE0_ALPHABET_SIZE);

    const huffHeader: number[] = [BWT_COMPACT_SINGLE_BLOCK];
    writeVarint(huffHeader, primaryIndex);
    writeVarint(huffHeader, rle.length);

    let best = new Uint8Array(huffHeader.length + huff.length);
    best.set(huffHeader, 0);
    best.set(huff, huffHeader.length);

    if (input.length <= 8192) {
      for (const k of [0, 1] as const) {
        const egBody = encodeRleExpGolomb(rle, k);
        const egHeader: number[] = [BWT_COMPACT_SINGLE_BLOCK | BWT_COMPACT_EXPGOLOMB_FLAG | k];
        writeVarint(egHeader, primaryIndex);
        if (egHeader.length + egBody.length < best.length) {
          const candidate = new Uint8Array(egHeader.length + egBody.length);
          candidate.set(egHeader, 0);
          candidate.set(egBody, egHeader.length);
          best = candidate;
        }
      }
    }

    return best;
  }

  const chunks: Uint8Array[] = [];
  let totalPayloadLen = 8; // blockSizeConfig + blockCount
  let blockCount = 0;

  for (let offset = 0; offset < input.length; offset += blockSize) {
    const end = Math.min(offset + blockSize, input.length);
    const block = input.subarray(offset, end);
    const { transformed, primaryIndex } = forwardBwt(block);

    if (bwtOnly) {
      const entry = new Uint8Array(8 + transformed.length);
      const view = new DataView(entry.buffer);
      view.setUint32(0, block.length, false);
      view.setUint32(4, primaryIndex, false);
      entry.set(transformed, 8);
      chunks.push(entry);
      totalPayloadLen += entry.length;
    } else {
      const mtf = mtfEncode(transformed);
      const rle = rle0Encode(mtf);
      const huff = encodeCanonicalSymbols(rle, RLE0_ALPHABET_SIZE);

      const entry = new Uint8Array(16 + huff.length);
      const view = new DataView(entry.buffer);
      view.setUint32(0, block.length, false);
      view.setUint32(4, primaryIndex, false);
      view.setUint32(8, rle.length, false);
      view.setUint32(12, huff.length, false);
      entry.set(huff, 16);
      chunks.push(entry);
      totalPayloadLen += entry.length;
    }
    blockCount++;
  }

  const out = new Uint8Array(totalPayloadLen);
  const headerView = new DataView(out.buffer);
  headerView.setUint32(0, blockSize, false);
  headerView.setUint32(4, blockCount, false);

  let writePos = 8;
  for (let i = 0; i < chunks.length; i++) {
    out.set(chunks[i], writePos);
    writePos += chunks[i].length;
  }

  return out;
}

export function decompressBwt(
  payload: Uint8Array,
  expectedSize: number,
  bwtOnly: boolean,
): Uint8Array {
  if (payload.length < 1) {
    throw new CompressionError('TRUNCATED_INPUT', 'Truncated BWT payload header');
  }

  // Compact single-block header (bit 7 set; legacy v1 blockSize <= 512 KB starts with 0x00)
  if (!bwtOnly && (payload[0] & BWT_COMPACT_SINGLE_BLOCK) !== 0) {
    const pIdx = readVarint(payload, 1);
    if ((payload[0] & BWT_COMPACT_EXPGOLOMB_FLAG) !== 0) {
      const k = payload[0] & 0x01;
      const mtf = decodeRleExpGolombToMtf(payload, pIdx.nextOffset, expectedSize, k);
      const transformed = mtfDecode(mtf);
      return inverseBwt(transformed, pIdx.value);
    }
    const rleLen = readVarint(payload, pIdx.nextOffset);
    const huffBytes = payload.subarray(rleLen.nextOffset);

    const rle = decodeCanonicalSymbols(huffBytes, rleLen.value, RLE0_ALPHABET_SIZE);
    const mtf = rle0Decode(rle, expectedSize);
    const transformed = mtfDecode(mtf);
    return inverseBwt(transformed, pIdx.value);
  }

  if (payload.length < 8) {
    throw new CompressionError('TRUNCATED_INPUT', 'Truncated BWT payload header');
  }

  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const blockCount = view.getUint32(4, false);

  const out = new Uint8Array(expectedSize);
  let readPos = 8;
  let outPos = 0;

  for (let b = 0; b < blockCount; b++) {
    if (bwtOnly) {
      if (readPos + 8 > payload.length) {
        throw new CompressionError('TRUNCATED_INPUT', 'Truncated BWT-only block header');
      }
      const blockLen = view.getUint32(readPos, false);
      const primaryIndex = view.getUint32(readPos + 4, false);
      readPos += 8;

      if (readPos + blockLen > payload.length) {
        throw new CompressionError('TRUNCATED_INPUT', 'Truncated BWT-only block data');
      }
      if (outPos + blockLen > expectedSize) {
        throw new CompressionError('CORRUPT_DATA', 'BWT output exceeds declared original size');
      }

      const transformed = payload.subarray(readPos, readPos + blockLen);
      readPos += blockLen;

      const restored = inverseBwt(transformed, primaryIndex);
      out.set(restored, outPos);
      outPos += blockLen;
    } else {
      if (readPos + 16 > payload.length) {
        throw new CompressionError('TRUNCATED_INPUT', 'Truncated BWT block header');
      }
      const blockLen = view.getUint32(readPos, false);
      const primaryIndex = view.getUint32(readPos + 4, false);
      const rleSymbolCount = view.getUint32(readPos + 8, false);
      const huffLen = view.getUint32(readPos + 12, false);
      readPos += 16;

      if (readPos + huffLen > payload.length) {
        throw new CompressionError('TRUNCATED_INPUT', 'Truncated BWT Huffman block payload');
      }
      if (outPos + blockLen > expectedSize) {
        throw new CompressionError('CORRUPT_DATA', 'BWT output exceeds declared original size');
      }

      const huffBytes = payload.subarray(readPos, readPos + huffLen);
      readPos += huffLen;

      const rle = decodeCanonicalSymbols(huffBytes, rleSymbolCount, RLE0_ALPHABET_SIZE);
      const mtf = rle0Decode(rle, blockLen);
      const transformed = mtfDecode(mtf);
      const restored = inverseBwt(transformed, primaryIndex);

      out.set(restored, outPos);
      outPos += blockLen;
    }
  }

  if (outPos !== expectedSize) {
    throw new CompressionError(
      'CORRUPT_DATA',
      `BWT total decoded size mismatch (${outPos} !== ${expectedSize})`,
    );
  }

  return out;
}
