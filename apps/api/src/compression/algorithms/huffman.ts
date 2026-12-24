import { BitReader, BitWriter } from '../format/bit-io';
import { CompressionError } from '../format/errors';

const MAX_CODE_LENGTH = 28; // Guarantees canonical codes fit safely in uint32

interface HeapNode {
  freq: number;
  minSymbol: number;
  symbol: number; // >= 0 for leaf, -1 for internal
  left: HeapNode | null;
  right: HeapNode | null;
}

class MinHeap {
  private readonly items: HeapNode[] = [];

  get size(): number {
    return this.items.length;
  }

  private static isLess(a: HeapNode, b: HeapNode): boolean {
    if (a.freq !== b.freq) {
      return a.freq < b.freq;
    }
    return a.minSymbol < b.minSymbol;
  }

  push(node: HeapNode): void {
    this.items.push(node);
    let idx = this.items.length - 1;
    while (idx > 0) {
      const parent = (idx - 1) >>> 1;
      if (!MinHeap.isLess(this.items[idx], this.items[parent])) {
        break;
      }
      const tmp = this.items[idx];
      this.items[idx] = this.items[parent];
      this.items[parent] = tmp;
      idx = parent;
    }
  }

  pop(): HeapNode {
    const top = this.items[0];
    const last = this.items.pop()!;
    if (this.items.length > 0) {
      this.items[0] = last;
      let idx = 0;
      const len = this.items.length;
      while (true) {
        const left = idx * 2 + 1;
        const right = left + 1;
        let smallest = idx;
        if (left < len && MinHeap.isLess(this.items[left], this.items[smallest])) {
          smallest = left;
        }
        if (right < len && MinHeap.isLess(this.items[right], this.items[smallest])) {
          smallest = right;
        }
        if (smallest === idx) {
          break;
        }
        const tmp = this.items[idx];
        this.items[idx] = this.items[smallest];
        this.items[smallest] = tmp;
        idx = smallest;
      }
    }
    return top;
  }
}

interface SymbolLength {
  symbol: number;
  length: number;
  freq: number;
}

/**
 * Limit Huffman code lengths to `maxLen` while preserving a valid prefix code
 * (Kraft inequality sum <= 2^maxLen).
 */
function limitCodeLengths(entries: SymbolLength[], maxLen: number): void {
  let needsLimit = false;
  for (let i = 0; i < entries.length; i++) {
    if (entries[i].length > maxLen) {
      entries[i].length = maxLen;
      needsLimit = true;
    }
  }
  if (!needsLimit) {
    return;
  }

  const target = 1 << maxLen;
  let kraft = 0;
  for (let i = 0; i < entries.length; i++) {
    kraft += 1 << (maxLen - entries[i].length);
  }

  // Sort least-frequent symbols first so lengthening impacts fewest occurrences.
  entries.sort((a, b) => {
    if (a.freq !== b.freq) return a.freq - b.freq;
    return b.symbol - a.symbol;
  });

  while (kraft > target) {
    let adjusted = false;
    for (let i = 0; i < entries.length; i++) {
      if (entries[i].length < maxLen) {
        const len = entries[i].length;
        const saved = 1 << (maxLen - len - 1);
        entries[i].length = len + 1;
        kraft -= saved;
        adjusted = true;
        if (kraft <= target) {
          break;
        }
      }
    }
    if (!adjusted) {
      throw new CompressionError('CORRUPT_DATA', 'Unable to satisfy canonical Huffman Kraft limit');
    }
  }
}

function buildCanonicalLengths(frequencies: Uint32Array): SymbolLength[] {
  const active: number[] = [];
  for (let sym = 0; sym < frequencies.length; sym++) {
    if (frequencies[sym] > 0) {
      active.push(sym);
    }
  }

  if (active.length === 0) {
    return [];
  }
  if (active.length === 1) {
    return [{ symbol: active[0], length: 0, freq: frequencies[active[0]] }];
  }

  const heap = new MinHeap();
  for (let i = 0; i < active.length; i++) {
    const sym = active[i];
    heap.push({
      freq: frequencies[sym],
      minSymbol: sym,
      symbol: sym,
      left: null,
      right: null,
    });
  }

  while (heap.size > 1) {
    const a = heap.pop();
    const b = heap.pop();
    heap.push({
      freq: a.freq + b.freq,
      minSymbol: Math.min(a.minSymbol, b.minSymbol),
      symbol: -1,
      left: a,
      right: b,
    });
  }

  const entries: SymbolLength[] = [];
  const walk = (node: HeapNode, depth: number): void => {
    if (node.symbol >= 0) {
      entries.push({ symbol: node.symbol, length: depth, freq: node.freq });
      return;
    }
    if (node.left) walk(node.left, depth + 1);
    if (node.right) walk(node.right, depth + 1);
  };
  walk(heap.pop(), 0);

  limitCodeLengths(entries, MAX_CODE_LENGTH);

  // Canonical ordering: (bitLength ascending, symbol ascending)
  entries.sort((a, b) => {
    if (a.length !== b.length) return a.length - b.length;
    return a.symbol - b.symbol;
  });

  return entries;
}

function assignCanonicalCodes(entries: SymbolLength[]): {
  codes: Uint32Array;
  lengths: Uint8Array;
} {
  let maxSym = 0;
  for (let i = 0; i < entries.length; i++) {
    if (entries[i].symbol > maxSym) {
      maxSym = entries[i].symbol;
    }
  }
  const codes = new Uint32Array(maxSym + 1);
  const lengths = new Uint8Array(maxSym + 1);

  let code = 0;
  let prevLen = entries[0]?.length ?? 0;
  for (let i = 0; i < entries.length; i++) {
    const { symbol, length } = entries[i];
    if (length > prevLen) {
      code <<= length - prevLen;
      prevLen = length;
    }
    codes[symbol] = code >>> 0;
    lengths[symbol] = length;
    code++;
  }

  return { codes, lengths };
}

const RANGE_MASK_HEADER_FLAG = 0x8000;
const COMPACT_HEADER_FLAG = 0xc000;
const HEADER_MODE_MASK = 0xc000;
const COMPACT_HAS_256_FLAG = 0x0400;
const COMPACT_COUNT_MASK = 0x03ff;

/**
 * Generalized canonical Huffman encoder over symbols in [0, alphabetSize - 1].
 * Automatically chooses the compact nibble-packed header (1.5 B/symbol) when
 * maxLen <= 15, falling back to the legacy table (2–3 B/symbol) otherwise.
 */
export function encodeCanonicalSymbols(
  symbols: Uint8Array | Uint16Array,
  alphabetSize: number,
): Uint8Array {
  if (symbols.length === 0) {
    return new Uint8Array(0);
  }

  const wideSymbols = alphabetSize > 256;
  const freq = new Uint32Array(alphabetSize);
  for (let i = 0; i < symbols.length; i++) {
    freq[symbols[i]]++;
  }

  const entries = buildCanonicalLengths(freq);
  const entryByteSize = wideSymbols ? 3 : 2;
  const legacyHeaderLen = 2 + entries.length * entryByteSize;

  // Single unique symbol: store only the symbol with bitLength = 0 and no bitstream.
  if (entries.length === 1) {
    const header = new Uint8Array(legacyHeaderLen);
    const view = new DataView(header.buffer);
    view.setUint16(0, 1, false);
    if (wideSymbols) {
      view.setUint16(2, entries[0].symbol, false);
      view.setUint8(4, 0);
    } else {
      view.setUint8(2, entries[0].symbol);
      view.setUint8(3, 0);
    }
    return header;
  }

  let maxLen = 0;
  let pos256 = -1;
  for (let i = 0; i < entries.length; i++) {
    if (entries[i].length > maxLen) maxLen = entries[i].length;
    if (entries[i].symbol === 256) pos256 = i;
  }

  const has256 = pos256 !== -1;
  const packedLenBytes = Math.ceil(entries.length / 2);
  const compactHeaderLen =
    2 + (has256 ? 2 : 0) + (entries.length - (has256 ? 1 : 0)) + packedLenBytes;

  let minSym = 255;
  let maxSym = 0;
  if (!wideSymbols && maxLen <= 15) {
    for (let i = 0; i < entries.length; i++) {
      if (entries[i].symbol < minSym) minSym = entries[i].symbol;
      if (entries[i].symbol > maxSym) maxSym = entries[i].symbol;
    }
  }
  const maskByteCount =
    !wideSymbols && maxLen <= 15 ? Math.floor((maxSym - minSym) / 8) + 1 : 0;
  const rangeMaskHeaderLen = 2 + 1 + 1 + maskByteCount + packedLenBytes;

  const canUseCompact = maxLen <= 15 && compactHeaderLen < legacyHeaderLen;
  const canUseRangeMask =
    !wideSymbols &&
    maxLen <= 15 &&
    rangeMaskHeaderLen < legacyHeaderLen &&
    rangeMaskHeaderLen < compactHeaderLen;
  const headerLen = canUseRangeMask
    ? rangeMaskHeaderLen
    : canUseCompact
      ? compactHeaderLen
      : legacyHeaderLen;

  const { codes, lengths } = assignCanonicalCodes(entries);
  const writer = new BitWriter(Math.max(64, Math.ceil(symbols.length * 0.75)));
  for (let i = 0; i < symbols.length; i++) {
    const sym = symbols[i];
    writer.writeBits(codes[sym], lengths[sym]);
  }
  const body = writer.finish();

  const out = new Uint8Array(headerLen + body.length);
  const view = new DataView(out.buffer);
  if (canUseRangeMask) {
    // Bitmask-range header (0x8000 | count): saves ~15–20 B on small ASCII text/JSON/log files.
    const ascEntries = entries.slice().sort((a, b) => a.symbol - b.symbol);
    view.setUint16(0, RANGE_MASK_HEADER_FLAG | ascEntries.length, false);
    out[2] = minSym;
    out[3] = maskByteCount;
    for (let i = 0; i < ascEntries.length; i++) {
      const delta = ascEntries[i].symbol - minSym;
      out[4 + (delta >>> 3)] |= 1 << (delta & 7);
    }
    let offset = 4 + maskByteCount;
    for (let i = 0; i < ascEntries.length; i += 2) {
      const hi = ascEntries[i].length & 0x0f;
      const lo = i + 1 < ascEntries.length ? ascEntries[i + 1].length & 0x0f : 0;
      out[offset++] = (hi << 4) | lo;
    }
  } else if (canUseCompact) {
    const tag = COMPACT_HEADER_FLAG | (has256 ? COMPACT_HAS_256_FLAG : 0) | entries.length;
    view.setUint16(0, tag, false);
    let offset = 2;
    if (has256) {
      view.setUint16(offset, pos256, false);
      offset += 2;
    }
    for (let i = 0; i < entries.length; i++) {
      if (entries[i].symbol !== 256) {
        out[offset++] = entries[i].symbol;
      }
    }
    for (let i = 0; i < entries.length; i += 2) {
      const hi = entries[i].length & 0x0f;
      const lo = i + 1 < entries.length ? entries[i + 1].length & 0x0f : 0;
      out[offset++] = (hi << 4) | lo;
    }
  } else {
    view.setUint16(0, entries.length, false);
    let offset = 2;
    for (let i = 0; i < entries.length; i++) {
      if (wideSymbols) {
        view.setUint16(offset, entries[i].symbol, false);
        view.setUint8(offset + 2, entries[i].length);
        offset += 3;
      } else {
        view.setUint8(offset, entries[i].symbol);
        view.setUint8(offset + 1, entries[i].length);
        offset += 2;
      }
    }
  }
  out.set(body, headerLen);
  return out;
}

export function decodeCanonicalSymbols(
  encoded: Uint8Array,
  expectedCount: number,
  alphabetSize: number,
): Uint16Array {
  const out = new Uint16Array(expectedCount);
  if (expectedCount === 0) {
    return out;
  }

  if (encoded.length < 2) {
    throw new CompressionError('TRUNCATED_INPUT', 'Truncated Huffman header');
  }

  const wideSymbols = alphabetSize > 256;
  const view = new DataView(encoded.buffer, encoded.byteOffset, encoded.byteLength);
  const rawTag = view.getUint16(0, false);
  const modeBits = rawTag & HEADER_MODE_MASK;
  const isRangeMask = modeBits === RANGE_MASK_HEADER_FLAG;
  const isCompact = modeBits === COMPACT_HEADER_FLAG;

  const entries: Array<{ symbol: number; length: number }> = [];
  let headerLen = 0;
  let maxLen = 0;
  let symbolCount = 0;

  if (isRangeMask) {
    symbolCount = rawTag & COMPACT_COUNT_MASK;
    if (wideSymbols || symbolCount === 0 || symbolCount > 256) {
      throw new CompressionError('CORRUPT_DATA', `Invalid range-mask Huffman header count: ${symbolCount}`);
    }
    if (encoded.length < 4) {
      throw new CompressionError('TRUNCATED_INPUT', 'Truncated range-mask Huffman header');
    }
    const minSym = encoded[2];
    const maskByteCount = encoded[3];
    if (maskByteCount === 0 || maskByteCount > 32) {
      throw new CompressionError('CORRUPT_DATA', `Invalid range-mask Huffman width: ${maskByteCount}`);
    }
    const packedLenBytes = Math.ceil(symbolCount / 2);
    headerLen = 4 + maskByteCount + packedLenBytes;
    if (encoded.length < headerLen) {
      throw new CompressionError('TRUNCATED_INPUT', 'Truncated range-mask Huffman table');
    }
    const symbols: number[] = [];
    for (let byteIdx = 0; byteIdx < maskByteCount; byteIdx++) {
      const mask = encoded[4 + byteIdx];
      for (let bit = 0; bit < 8; bit++) {
        if ((mask & (1 << bit)) !== 0) {
          const sym = minSym + byteIdx * 8 + bit;
          if (sym >= alphabetSize) {
            throw new CompressionError('CORRUPT_DATA', `Out-of-range symbol in Huffman bitmask: ${sym}`);
          }
          symbols.push(sym);
        }
      }
    }
    if (symbols.length !== symbolCount) {
      throw new CompressionError(
        'CORRUPT_DATA',
        `Huffman bitmask count mismatch (${symbols.length} !== ${symbolCount})`,
      );
    }
    const lenOffset = 4 + maskByteCount;
    for (let i = 0; i < symbolCount; i++) {
      const byte = encoded[lenOffset + (i >>> 1)];
      const length = (i & 1) === 0 ? (byte >>> 4) & 0x0f : byte & 0x0f;
      if (length === 0) {
        throw new CompressionError('CORRUPT_DATA', `Zero length in range-mask Huffman table`);
      }
      if (length > maxLen) maxLen = length;
      entries.push({ symbol: symbols[i], length });
    }
  } else if (isCompact) {
    const has256 = (rawTag & COMPACT_HAS_256_FLAG) !== 0;
    symbolCount = rawTag & COMPACT_COUNT_MASK;
    if (symbolCount === 0 || symbolCount > alphabetSize) {
      throw new CompressionError('CORRUPT_DATA', `Invalid Huffman symbol count: ${symbolCount}`);
    }
    if (has256 && !wideSymbols) {
      throw new CompressionError('CORRUPT_DATA', 'Symbol 256 invalid for byte-mode Huffman table');
    }

    const packedLenBytes = Math.ceil(symbolCount / 2);
    headerLen = 2 + (has256 ? 2 : 0) + (symbolCount - (has256 ? 1 : 0)) + packedLenBytes;
    if (encoded.length < headerLen) {
      throw new CompressionError('TRUNCATED_INPUT', 'Truncated compact Huffman code-length table');
    }

    let offset = 2;
    let pos256 = -1;
    if (has256) {
      pos256 = view.getUint16(offset, false);
      offset += 2;
      if (pos256 >= symbolCount) {
        throw new CompressionError('CORRUPT_DATA', `Invalid pos256 index in compact Huffman header: ${pos256}`);
      }
    }

    const symbols = new Uint16Array(symbolCount);
    for (let i = 0; i < symbolCount; i++) {
      if (i === pos256) {
        symbols[i] = 256;
      } else {
        symbols[i] = encoded[offset++];
      }
    }
    for (let i = 0; i < symbolCount; i++) {
      const byte = encoded[offset + (i >>> 1)];
      const length = (i & 1) === 0 ? (byte >>> 4) & 0x0f : byte & 0x0f;
      if (symbols[i] >= alphabetSize || length === 0) {
        throw new CompressionError(
          'CORRUPT_DATA',
          `Invalid compact Huffman table entry (symbol=${symbols[i]}, length=${length})`,
        );
      }
      if (length > maxLen) maxLen = length;
      entries.push({ symbol: symbols[i], length });
    }
  } else {
    const entryByteSize = wideSymbols ? 3 : 2;
    symbolCount = rawTag;

    if (symbolCount === 0 || symbolCount > alphabetSize) {
      throw new CompressionError('CORRUPT_DATA', `Invalid Huffman symbol count: ${symbolCount}`);
    }

    headerLen = 2 + symbolCount * entryByteSize;
    if (encoded.length < headerLen) {
      throw new CompressionError('TRUNCATED_INPUT', 'Truncated Huffman code-length table');
    }

    let offset = 2;
    for (let i = 0; i < symbolCount; i++) {
      const symbol = wideSymbols ? view.getUint16(offset, false) : view.getUint8(offset);
      const length = view.getUint8(offset + (wideSymbols ? 2 : 1));
      offset += entryByteSize;

      if (symbol >= alphabetSize || length > MAX_CODE_LENGTH) {
        throw new CompressionError(
          'CORRUPT_DATA',
          `Invalid Huffman table entry (symbol=${symbol}, length=${length})`,
        );
      }
      if (length > maxLen) {
        maxLen = length;
      }
      entries.push({ symbol, length });
    }
  }

  // Single unique symbol shortcut (length === 0)
  if (symbolCount === 1) {
    if (entries[0].length !== 0) {
      throw new CompressionError('CORRUPT_DATA', 'Expected length 0 for single-symbol Huffman table');
    }
    out.fill(entries[0].symbol);
    return out;
  }

  // Ensure table is sorted canonically and build fast length-indexed decode tables
  entries.sort((a, b) => {
    if (a.length !== b.length) return a.length - b.length;
    return a.symbol - b.symbol;
  });

  const countByLen = new Int32Array(maxLen + 1);
  const firstCode = new Uint32Array(maxLen + 1);
  const firstIndex = new Int32Array(maxLen + 1);
  const orderedSymbols = new Uint16Array(symbolCount);

  for (let i = 0; i < symbolCount; i++) {
    if (entries[i].length === 0) {
      throw new CompressionError('CORRUPT_DATA', 'Zero code length in multi-symbol Huffman table');
    }
    countByLen[entries[i].length]++;
    orderedSymbols[i] = entries[i].symbol;
  }

  let code = 0;
  let idx = 0;
  for (let len = 1; len <= maxLen; len++) {
    firstCode[len] = code >>> 0;
    firstIndex[len] = idx;
    const cnt = countByLen[len];
    code = ((code + cnt) << 1) >>> 0;
    idx += cnt;
  }

  const reader = new BitReader(encoded, headerLen);
  for (let i = 0; i < expectedCount; i++) {
    let curCode = 0;
    let decoded = false;
    for (let len = 1; len <= maxLen; len++) {
      curCode = ((curCode << 1) | reader.readBit()) >>> 0;
      const cnt = countByLen[len];
      if (cnt > 0) {
        const diff = curCode - firstCode[len];
        if (curCode >= firstCode[len] && diff < cnt) {
          out[i] = orderedSymbols[firstIndex[len] + diff];
          decoded = true;
          break;
        }
      }
    }
    if (!decoded) {
      throw new CompressionError('CORRUPT_DATA', 'Invalid Huffman code encountered during decode');
    }
  }

  return out;
}

export function compressHuffman(input: Uint8Array): Uint8Array {
  return encodeCanonicalSymbols(input, 256);
}

export function decompressHuffman(payload: Uint8Array, expectedSize: number): Uint8Array {
  if (expectedSize === 0) {
    return new Uint8Array(0);
  }
  const symbols = decodeCanonicalSymbols(payload, expectedSize, 256);
  const out = new Uint8Array(expectedSize);
  for (let i = 0; i < expectedSize; i++) {
    out[i] = symbols[i];
  }
  return out;
}
