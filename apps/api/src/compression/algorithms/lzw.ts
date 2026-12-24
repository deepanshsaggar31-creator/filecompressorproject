import { BitReader, BitWriter } from '../format/bit-io';
import { CompressionError } from '../format/errors';

const LZW_ASCII_FLAG = 0x80;
const LZW_ALPHABET_FLAG = 0x40;
const CLEAR_CODE = 256;
const FIRST_DICT_CODE = 257;
const INITIAL_BIT_WIDTH = 9;
const ASCII_CLEAR_CODE = 128;
const ASCII_FIRST_DICT_CODE = 129;
const ASCII_INITIAL_BIT_WIDTH = 8;
export const DEFAULT_LZW_MAX_BITS = 12;
export const MIN_LZW_MAX_BITS = 9;
export const MAX_LZW_MAX_BITS = 16;

function nextPowerOfTwo(n: number): number {
  let p = 1;
  while (p < n) {
    p <<= 1;
  }
  return p;
}

/**
 * Open-addressing integer hash table mapping (prefixCode << 8 | byte) -> dictCode.
 * Avoids JS string allocations and keeps arbitrary binary bytes exact.
 */
class LzwEncoderTable {
  private readonly mask: number;
  private readonly keys: Int32Array;
  private readonly values: Int32Array;

  constructor(maxDictSize: number) {
    const capacity = nextPowerOfTwo(maxDictSize * 2);
    this.mask = capacity - 1;
    this.keys = new Int32Array(capacity);
    this.values = new Int32Array(capacity);
    this.keys.fill(-1);
  }

  private hash(key: number): number {
    return Math.imul(key, 2654435761) & this.mask;
  }

  clear(): void {
    this.keys.fill(-1);
  }

  get(prefix: number, byte: number): number {
    const key = (prefix << 8) | byte;
    let slot = this.hash(key);
    while (true) {
      const k = this.keys[slot];
      if (k === -1) {
        return -1;
      }
      if (k === key) {
        return this.values[slot];
      }
      slot = (slot + 1) & this.mask;
    }
  }

  set(prefix: number, byte: number, code: number): void {
    const key = (prefix << 8) | byte;
    let slot = this.hash(key);
    while (this.keys[slot] !== -1) {
      slot = (slot + 1) & this.mask;
    }
    this.keys[slot] = key;
    this.values[slot] = code;
  }
}

export function compressLzw(input: Uint8Array, maxBits = DEFAULT_LZW_MAX_BITS): Uint8Array {
  if (!Number.isInteger(maxBits) || maxBits < MIN_LZW_MAX_BITS || maxBits > MAX_LZW_MAX_BITS) {
    throw new CompressionError(
      'INVALID_OPTIONS',
      `LZW maxBits must be an integer between ${MIN_LZW_MAX_BITS} and ${MAX_LZW_MAX_BITS}`,
    );
  }

  if (input.length === 0) {
    return new Uint8Array([maxBits]);
  }

  // Use compact 7-bit ASCII mode (8-bit initial codes instead of 9-bit) when all bytes <= 127.
  // Saves 1 bit (12.5%) on every literal code for prose, JSON, CSV, logs, and source code.
  let asciiMode = true;
  for (let i = 0; i < input.length; i++) {
    if (input[i] > 127) {
      asciiMode = false;
      break;
    }
  }

  const clearCode = asciiMode ? ASCII_CLEAR_CODE : CLEAR_CODE;
  const firstDictCode = asciiMode ? ASCII_FIRST_DICT_CODE : FIRST_DICT_CODE;
  const initialBitWidth = asciiMode ? ASCII_INITIAL_BIT_WIDTH : INITIAL_BIT_WIDTH;

  const maxDictSize = 1 << maxBits;
  const table = new LzwEncoderTable(maxDictSize);
  const writer = new BitWriter(Math.max(64, Math.ceil(input.length * 0.75)));

  let bitWidth = initialBitWidth;
  let nextCode = firstDictCode;
  let prefix = input[0];

  for (let i = 1; i < input.length; i++) {
    const byte = input[i];
    const existing = table.get(prefix, byte);
    if (existing !== -1) {
      prefix = existing;
      continue;
    }

    writer.writeBits(prefix, bitWidth);

    if (nextCode < maxDictSize) {
      table.set(prefix, byte, nextCode++);
      if (nextCode > (1 << bitWidth) && bitWidth < maxBits) {
        bitWidth++;
      }
      prefix = byte;
    } else {
      // Dictionary full: emit CLEAR code and reset for a fresh phrase starting at `byte`.
      writer.writeBits(clearCode, bitWidth);
      table.clear();
      nextCode = firstDictCode;
      bitWidth = initialBitWidth;
      prefix = byte;
    }
  }

  writer.writeBits(prefix, bitWidth);
  const bitstream = writer.finish();

  const standardOut = new Uint8Array(1 + bitstream.length);
  standardOut[0] = (asciiMode ? LZW_ASCII_FLAG : 0) | maxBits;
  standardOut.set(bitstream, 1);

  // On small/moderate files, try compact-alphabet LZW (bitmask header + narrower initial codes).
  // E.g. 29 unique chars start at 5-bit codes instead of 8-bit, saving ~25–35% on 160B text/JSON.
  if (input.length <= 4096) {
    const present = new Uint8Array(256);
    let minByte = 255;
    let maxByte = 0;
    let alphaSize = 0;
    for (let i = 0; i < input.length; i++) {
      const b = input[i];
      if (!present[b]) {
        present[b] = 1;
        alphaSize++;
        if (b < minByte) minByte = b;
        if (b > maxByte) maxByte = b;
      }
    }

    if (alphaSize >= 2 && alphaSize <= 126) {
      const symMap = new Int16Array(256).fill(-1);
      let symIdx = 0;
      for (let b = minByte; b <= maxByte; b++) {
        if (present[b]) symMap[b] = symIdx++;
      }

      const maskByteCount = Math.floor((maxByte - minByte) / 8) + 1;
      const alphaClear = alphaSize;
      const alphaFirstDict = alphaSize + 1;
      // Ensure alphaFirstDict < (1 << alphaInitWidth) so encoder/decoder stay strictly synced.
      const alphaInitWidth = Math.max(2, Math.ceil(Math.log2(alphaSize + 2)));
      const effectiveMaxBits = Math.max(alphaInitWidth + 1, maxBits);
      const alphaMaxDictSize = 1 << effectiveMaxBits;
      const alphaTable = new LzwEncoderTable(Math.min(alphaMaxDictSize, Math.max(512, input.length * 2)));
      const alphaWriter = new BitWriter(Math.max(32, Math.ceil(input.length * 0.75)));

      let aBitWidth = alphaInitWidth;
      let aNextCode = alphaFirstDict;
      let aPrefix = symMap[input[0]];

      for (let i = 1; i < input.length; i++) {
        const sym = symMap[input[i]];
        const existing = alphaTable.get(aPrefix, sym);
        if (existing !== -1) {
          aPrefix = existing;
          continue;
        }
        alphaWriter.writeBits(aPrefix, aBitWidth);
        if (aNextCode < alphaMaxDictSize) {
          alphaTable.set(aPrefix, sym, aNextCode++);
          if (aNextCode > (1 << aBitWidth) && aBitWidth < effectiveMaxBits) {
            aBitWidth++;
          }
        } else {
          alphaWriter.writeBits(alphaClear, aBitWidth);
          alphaTable.clear();
          aNextCode = alphaFirstDict;
          aBitWidth = alphaInitWidth;
        }
        aPrefix = sym;
      }
      alphaWriter.writeBits(aPrefix, aBitWidth);
      const alphaBits = alphaWriter.finish();
      const alphaHeaderLen = 3 + maskByteCount;

      if (alphaHeaderLen + alphaBits.length < standardOut.length) {
        const alphaOut = new Uint8Array(alphaHeaderLen + alphaBits.length);
        alphaOut[0] = LZW_ALPHABET_FLAG | effectiveMaxBits;
        alphaOut[1] = minByte;
        alphaOut[2] = maskByteCount;
        for (let b = minByte; b <= maxByte; b++) {
          if (present[b]) {
            const delta = b - minByte;
            alphaOut[3 + (delta >>> 3)] |= 1 << (delta & 7);
          }
        }
        alphaOut.set(alphaBits, alphaHeaderLen);
        return alphaOut;
      }
    }
  }

  return standardOut;
}

export function decompressLzw(payload: Uint8Array, expectedSize: number): Uint8Array {
  if (payload.length < 1) {
    throw new CompressionError('TRUNCATED_INPUT', 'Missing LZW maxBits header byte');
  }

  const alphabetMode = (payload[0] & LZW_ALPHABET_FLAG) !== 0;
  const asciiMode = !alphabetMode && (payload[0] & LZW_ASCII_FLAG) !== 0;
  const maxBits = payload[0] & 0x3f;
  if (maxBits < MIN_LZW_MAX_BITS || maxBits > MAX_LZW_MAX_BITS) {
    throw new CompressionError('CORRUPT_DATA', `Invalid LZW maxBits in header: ${maxBits}`);
  }

  const out = new Uint8Array(expectedSize);
  if (expectedSize === 0) {
    return out;
  }

  let alphabet: Uint8Array | null = null;
  let dataOffset = 1;
  let clearCode = asciiMode ? ASCII_CLEAR_CODE : CLEAR_CODE;
  let firstDictCode = asciiMode ? ASCII_FIRST_DICT_CODE : FIRST_DICT_CODE;
  let initialBitWidth = asciiMode ? ASCII_INITIAL_BIT_WIDTH : INITIAL_BIT_WIDTH;

  if (alphabetMode) {
    if (payload.length < 3) {
      throw new CompressionError('TRUNCATED_INPUT', 'Truncated LZW compact alphabet header');
    }
    const minByte = payload[1];
    const maskByteCount = payload[2];
    if (maskByteCount === 0 || maskByteCount > 32 || payload.length < 3 + maskByteCount) {
      throw new CompressionError('CORRUPT_DATA', 'Invalid LZW compact alphabet bitmask');
    }
    const syms: number[] = [];
    for (let i = 0; i < maskByteCount; i++) {
      const mask = payload[3 + i];
      for (let bit = 0; bit < 8; bit++) {
        if ((mask & (1 << bit)) !== 0) {
          const val = minByte + i * 8 + bit;
          if (val > 255) {
            throw new CompressionError('CORRUPT_DATA', 'Out-of-range byte in LZW alphabet bitmask');
          }
          syms.push(val);
        }
      }
    }
    if (syms.length < 2 || syms.length > 126) {
      throw new CompressionError('CORRUPT_DATA', `Invalid LZW compact alphabet size: ${syms.length}`);
    }
    alphabet = Uint8Array.from(syms);
    dataOffset = 3 + maskByteCount;
    clearCode = alphabet.length;
    firstDictCode = alphabet.length + 1;
    initialBitWidth = Math.max(2, Math.ceil(Math.log2(alphabet.length + 2)));
  }

  const maxDictSize = 1 << maxBits;
  const parent = new Int32Array(maxDictSize);
  const charAt = new Uint8Array(maxDictSize);
  const stack = new Uint8Array(maxDictSize);

  const resetTable = (): void => {
    for (let i = 0; i < clearCode; i++) {
      parent[i] = -1;
      charAt[i] = alphabet ? alphabet[i] : i;
    }
  };

  resetTable();
  const reader = new BitReader(payload, dataOffset);

  let bitWidth = initialBitWidth;
  let nextCode = firstDictCode;
  let outPos = 0;

  // Decode a phrase into `stack` in reverse order; returns length and first byte.
  const decodePhrase = (code: number): { length: number; firstByte: number } => {
    let cur = code;
    let len = 0;
    while (cur !== -1) {
      if (len >= maxDictSize) {
        throw new CompressionError('CORRUPT_DATA', 'LZW dictionary cycle detected');
      }
      stack[len++] = charAt[cur];
      cur = parent[cur];
    }
    return { length: len, firstByte: stack[len - 1] };
  };

  const emitStack = (len: number): void => {
    if (outPos + len > expectedSize) {
      throw new CompressionError('CORRUPT_DATA', 'LZW decoded output exceeds declared original size');
    }
    for (let i = len - 1; i >= 0; i--) {
      out[outPos++] = stack[i];
    }
  };

  let prevCode = reader.readBits(bitWidth);
  if (prevCode >= clearCode) {
    throw new CompressionError('CORRUPT_DATA', `Invalid initial LZW code: ${prevCode}`);
  }
  let prevFirstByte = alphabet ? alphabet[prevCode] : prevCode;
  out[outPos++] = prevFirstByte;

  while (outPos < expectedSize) {
    const code = reader.readBits(bitWidth);

    if (code === clearCode) {
      resetTable();
      nextCode = firstDictCode;
      bitWidth = initialBitWidth;

      if (outPos >= expectedSize) {
        break;
      }
      prevCode = reader.readBits(bitWidth);
      if (prevCode >= clearCode) {
        throw new CompressionError('CORRUPT_DATA', `Invalid LZW code after CLEAR: ${prevCode}`);
      }
      prevFirstByte = alphabet ? alphabet[prevCode] : prevCode;
      out[outPos++] = prevFirstByte;
      continue;
    }

    let firstByte: number;
    if (code < nextCode && code !== clearCode) {
      const phrase = decodePhrase(code);
      firstByte = phrase.firstByte;
      emitStack(phrase.length);
    } else if (code === nextCode && nextCode < maxDictSize) {
      // Classic KwKwK edge case: phrase is prevPhrase + prevPhrase[0].
      const phrase = decodePhrase(prevCode);
      firstByte = phrase.firstByte;
      if (outPos + phrase.length + 1 > expectedSize) {
        throw new CompressionError('CORRUPT_DATA', 'LZW KwKwK output exceeds declared original size');
      }
      for (let i = phrase.length - 1; i >= 0; i--) {
        out[outPos++] = stack[i];
      }
      out[outPos++] = prevFirstByte;
    } else {
      throw new CompressionError('CORRUPT_DATA', `Out-of-range LZW code: ${code} (nextCode=${nextCode})`);
    }

    if (nextCode < maxDictSize) {
      parent[nextCode] = prevCode;
      charAt[nextCode] = firstByte;
      nextCode++;
      if (nextCode >= (1 << bitWidth) && bitWidth < maxBits) {
        bitWidth++;
      }
    }

    prevCode = code;
    prevFirstByte = firstByte;
  }

  return out;
}
