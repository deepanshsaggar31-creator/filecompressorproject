import { CompressionError } from './errors';

/**
 * MSB-first bit writer backed by a dynamically growing Uint8Array.
 */
export class BitWriter {
  private buffer: Uint8Array;
  private bytePos = 0;
  private currentByte = 0;
  private bitsInByte = 0;

  constructor(initialCapacity = 1024) {
    this.buffer = new Uint8Array(Math.max(16, initialCapacity));
  }

  private ensureCapacity(additionalBytes: number): void {
    const needed = this.bytePos + additionalBytes;
    if (needed <= this.buffer.length) {
      return;
    }
    let nextSize = this.buffer.length;
    while (nextSize < needed) {
      nextSize *= 2;
    }
    const grown = new Uint8Array(nextSize);
    grown.set(this.buffer.subarray(0, this.bytePos));
    this.buffer = grown;
  }

  /** Write the lowest `bitCount` (1..32) bits of `value`, MSB first. */
  writeBits(value: number, bitCount: number): void {
    if (bitCount === 0) {
      return;
    }
    if (bitCount < 0 || bitCount > 32) {
      throw new RangeError(`bitCount must be between 0 and 32, got ${bitCount}`);
    }
    let remaining = bitCount;
    while (remaining > 0) {
      const space = 8 - this.bitsInByte;
      const take = Math.min(space, remaining);
      const shift = remaining - take;
      const chunk = (value >>> shift) & ((1 << take) - 1);
      this.currentByte = (this.currentByte << take) | chunk;
      this.bitsInByte += take;
      remaining -= take;

      if (this.bitsInByte === 8) {
        this.ensureCapacity(1);
        this.buffer[this.bytePos++] = this.currentByte;
        this.currentByte = 0;
        this.bitsInByte = 0;
      }
    }
  }

  /** Flush remaining bits (zero-padded on the right) and return exact bytes. */
  finish(): Uint8Array {
    if (this.bitsInByte > 0) {
      this.ensureCapacity(1);
      this.buffer[this.bytePos++] = (this.currentByte << (8 - this.bitsInByte)) & 0xff;
      this.currentByte = 0;
      this.bitsInByte = 0;
    }
    return this.buffer.slice(0, this.bytePos);
  }
}

/**
 * MSB-first bit reader over a fixed Uint8Array slice.
 */
export class BitReader {
  private readonly data: Uint8Array;
  private bytePos = 0;
  private bitBuffer = 0;
  private bitsAvailable = 0;

  constructor(data: Uint8Array, startOffset = 0) {
    this.data = data;
    this.bytePos = startOffset;
  }

  get bytesConsumed(): number {
    const unusedWholeBytes = Math.floor(this.bitsAvailable / 8);
    return this.bytePos - unusedWholeBytes;
  }

  readBit(): number {
    if (this.bitsAvailable === 0) {
      if (this.bytePos >= this.data.length) {
        throw new CompressionError('TRUNCATED_INPUT', 'Unexpected end of compressed bitstream');
      }
      this.bitBuffer = this.data[this.bytePos++];
      this.bitsAvailable = 8;
    }
    this.bitsAvailable -= 1;
    return (this.bitBuffer >>> this.bitsAvailable) & 1;
  }

  /** Read `bitCount` (1..32) bits, MSB first. */
  readBits(bitCount: number): number {
    if (bitCount === 0) {
      return 0;
    }
    if (bitCount < 0 || bitCount > 32) {
      throw new RangeError(`bitCount must be between 0 and 32, got ${bitCount}`);
    }
    let result = 0;
    let remaining = bitCount;
    while (remaining > 0) {
      if (this.bitsAvailable === 0) {
        if (this.bytePos >= this.data.length) {
          throw new CompressionError('TRUNCATED_INPUT', 'Unexpected end of compressed bitstream');
        }
        this.bitBuffer = this.data[this.bytePos++];
        this.bitsAvailable = 8;
      }
      const take = Math.min(this.bitsAvailable, remaining);
      const shift = this.bitsAvailable - take;
      const chunk = (this.bitBuffer >>> shift) & ((1 << take) - 1);
      result = ((result << take) | chunk) >>> 0;
      this.bitsAvailable -= take;
      remaining -= take;
    }
    return result >>> 0;
  }
}
