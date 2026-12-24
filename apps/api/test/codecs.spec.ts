import {
  AlgorithmName,
  benchmark,
  compress,
  CompressionError,
  crc32,
  decompress,
  forwardBwt,
  inverseBwt,
  mtfDecode,
  mtfEncode,
  rle0Decode,
  rle0Encode,
  sanitizeFilename,
} from '../src/compression';
import {
  CMPZ_MAGIC,
  CMPZ_VERSION,
  getCompactHeaderSize,
} from '../src/compression/format/container';

function toBytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function createDeterministicRandomBytes(length: number, seed = 0x12345678): Uint8Array {
  const out = new Uint8Array(length);
  let state = seed >>> 0;
  for (let i = 0; i < length; i++) {
    // xorshift32
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    out[i] = state & 0xff;
  }
  return out;
}

function createAllBytesFixture(repeats = 4): Uint8Array {
  const out = new Uint8Array(256 * repeats);
  for (let i = 0; i < out.length; i++) {
    out[i] = i & 0xff;
  }
  return out;
}

function createRepetitiveText(repeats = 200): Uint8Array {
  const sample =
    'The Burrows-Wheeler Transform rearranges a character string into runs of similar characters. ' +
    'Combined with Move-To-Front, zero-run-length encoding, and canonical Huffman coding, it compresses logs and prose very effectively!\n';
  return toBytes(sample.repeat(repeats));
}

function expectExactBytes(actual: Uint8Array, expected: Uint8Array): void {
  expect(actual.length).toBe(expected.length);
  expect(Buffer.compare(Buffer.from(actual), Buffer.from(expected))).toBe(0);
}

describe('Phase 1 — Compression Core (CMPZ + Huffman + LZW + BWT)', () => {
  const algorithms: AlgorithmName[] = ['huffman', 'lzw', 'bwt'];

  describe('CRC-32 & Filename Sanitization', () => {
    it('computes standard IEEE 802.3 CRC-32 test vector', () => {
      expect(crc32(toBytes('123456789'))).toBe(0xcbf43926);
      expect(crc32(new Uint8Array(0))).toBe(0x00000000);
    });

    it('sanitizes path traversal, quotes, and control characters', () => {
      expect(sanitizeFilename('../../etc/passwd')).toBe('passwd');
      expect(sanitizeFilename('C:\\Windows\\System32\\secret.txt')).toBe('secret.txt');
      expect(sanitizeFilename('report\r\n"evil".pdf')).toBe('reportevil.pdf');
      expect(sanitizeFilename('...')).toBe('file.bin');
      expect(sanitizeFilename('')).toBe('file.bin');
      expect(sanitizeFilename('a'.repeat(400)).length).toBe(255);
    });
  });

  describe('BWT Building Blocks', () => {
    it('matches classic "banana" forward and inverse BWT', () => {
      const input = toBytes('banana');
      const { transformed, primaryIndex } = forwardBwt(input);
      expect(new TextDecoder().decode(transformed)).toBe('nnbaaa');
      expect(primaryIndex).toBe(3);
      expectExactBytes(inverseBwt(transformed, primaryIndex), input);
    });

    it('round-trips MTF and RLE0 including long zero runs', () => {
      const mtf = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 5, 0, 255, 0, 0, 1, ...new Array(300).fill(0)]);
      const rle = rle0Encode(mtf);
      expectExactBytes(rle0Decode(rle, mtf.length), mtf);

      const raw = createDeterministicRandomBytes(1024);
      expectExactBytes(mtfDecode(mtfEncode(raw)), raw);
    });
  });

  describe.each(algorithms)('Round-trip integrity for %s', (algorithm) => {
    const fixtures: Array<[string, () => Uint8Array]> = [
      ['empty file (0 bytes)', () => new Uint8Array(0)],
      ['single byte', () => new Uint8Array([0x42])],
      ['two identical bytes', () => new Uint8Array([0xff, 0xff])],
      ['single repeated symbol (100 KB)', () => new Uint8Array(100_000).fill(0x61)],
      ['short ASCII text', () => toBytes('hello world! hello compression!')],
      ['UTF-8 multilingual + emoji', () => toBytes('Compressão 🚀 圧縮 данных — café naïve '.repeat(50))],
      ['all 256 byte values', () => createAllBytesFixture(16)],
      ['repetitive structured JSON', () => toBytes(JSON.stringify(Array.from({ length: 150 }, (_, i) => ({ id: i, status: 'completed', algo: 'bwt', ok: true }))))],
      ['random incompressible data (32 KB)', () => createDeterministicRandomBytes(32 * 1024)],
      ['KwKwK-heavy repeating pattern', () => toBytes('ABABABA'.repeat(500) + 'AAAAAAAAAAAAAAA'.repeat(200))],
    ];

    it.each(fixtures)('preserves exact bytes for %s', (_label, makeData) => {
      const original = makeData();
      const compressed = compress(original, { algorithm, filename: 'sample.bin' });

      expect(compressed.metrics.algorithm).toBe(algorithm);
      expect(compressed.metrics.originalSize).toBe(original.length);
      expect(compressed.metrics.outputSize).toBe(compressed.data.length);

      const restored = decompress(compressed.data);
      expect(restored.metrics.algorithm).toBe(algorithm);
      expect(restored.metrics.filename).toBe('sample.bin');
      expect(restored.metrics.crc32).toBe(compressed.metrics.crc32);
      expectExactBytes(restored.data, original);
    });
  });

  describe('Algorithm-Specific Modes & Options', () => {
    it('supports LZW across multiple maxBits values and dictionary resets', () => {
      const input = createRepetitiveText(250); // ~55 KB triggers multiple resets at 9–12 bits
      for (const maxBits of [9, 10, 12, 14]) {
        const compressed = compress(input, { algorithm: 'lzw', lzwMaxBits: maxBits });
        const restored = decompress(compressed.data);
        expectExactBytes(restored.data, input);
      }
    });

    it('handles multi-block BWT and BWT-only transform mode', () => {
      const input = createRepetitiveText(300); // ~66 KB
      const multiBlock = compress(input, {
        algorithm: 'bwt',
        bwtBlockSize: 8 * 1024,
        filename: 'logs.txt',
      });
      const restored = decompress(multiBlock.data);
      expectExactBytes(restored.data, input);

      const bwtOnly = compress(input.subarray(0, 4096), {
        algorithm: 'bwt',
        bwtOnly: true,
        filename: 'inspect.txt',
      });
      expect(bwtOnly.metrics.bwtOnly).toBe(true);
      const restoredOnly = decompress(bwtOnly.data);
      expect(restoredOnly.metrics.bwtOnly).toBe(true);
      expectExactBytes(restoredOnly.data, input.subarray(0, 4096));
    });

    it('achieves genuine compression on repetitive text across all three algorithms', () => {
      const input = createRepetitiveText(250);
      const results = benchmark(input, 'article.txt');

      expect(results).toHaveLength(3);
      for (const entry of results) {
        expect(entry.ratio).toBeLessThan(0.65);
        expect(entry.spaceSavedPct).toBeGreaterThan(35);
        expect(entry.expanded).toBe(false);
        expect(entry.throughputMBps).toBeGreaterThan(0);
      }
      const bwt = results.find((r) => r.algorithm === 'bwt')!;
      const huff = results.find((r) => r.algorithm === 'huffman')!;
      expect(bwt.outputSize).toBeLessThan(huff.outputSize);
    });

    it('flags incompressible random data as expanded', () => {
      const random = createDeterministicRandomBytes(16 * 1024, 0xdeadbeef);
      for (const algorithm of algorithms) {
        const result = compress(random, { algorithm, filename: 'noise.bin' });
        expect(result.metrics.expanded).toBe(true);
        expect(result.metrics.stored).toBe(true);
        // Stored fallback guarantees payload never exceeds raw input bytes.
        const headerBytes = getCompactHeaderSize(random.length, Buffer.byteLength('noise.bin', 'utf8'));
        expect(result.data.length).toBe(headerBytes + random.length);
        expectExactBytes(decompress(result.data).data, random);
      }
    });

    it('prevents algorithm payload inflation on tiny and incompressible small files', () => {
      const tiny = toBytes('hello world test');
      const random200 = createDeterministicRandomBytes(200, 0x13579bdf);
      for (const input of [tiny, random200]) {
        for (const algorithm of algorithms) {
          const result = compress(input, { algorithm, filename: 'tiny.txt' });
          const headerBytes = getCompactHeaderSize(input.length, Buffer.byteLength('tiny.txt', 'utf8'));
          const payloadBytes = result.data.length - headerBytes;
          expect(payloadBytes).toBeLessThanOrEqual(input.length);
          expectExactBytes(decompress(result.data).data, input);
        }
      }
    });

    it('shrinks realistic ~160-byte files across all three algorithms', () => {
      const fixtures: Array<[string, Uint8Array]> = [
        [
          'prose-160B',
          toBytes(
            'Hello world! This is a short sample text file that demonstrates lossless compression across Huffman, LZW, and Burrows-Wheeler algorithms for testing small file',
          ),
        ],
        ['repeat-160B', toBytes('Cmpz Studio lossless compression test. '.repeat(5).slice(0, 160))],
        [
          'json-160B',
          toBytes(
            '{"id":101,"user":"deepansh","status":"ok","algo":"bwt","ratio":0.42,"crc":"0BB16F26","items":["alpha","beta","alpha","beta","alpha"],"ok":true,"note":"test test"}',
          ),
        ],
        [
          'logs-160B',
          toBytes(
            '[INFO] worker=1 ok status=200\n[INFO] worker=1 ok status=200\n[INFO] worker=1 ok status=200\n[INFO] worker=2 ok status=200\n[INFO] worker=2 ok status=200\n[INFO] ok 200',
          ),
        ],
      ];

      for (const [_name, input] of fixtures) {
        for (const algorithm of algorithms) {
          const result = compress(input, { algorithm, filename: 'test.txt' });
          expect(result.data.length).toBeLessThan(input.length);
          expect(result.metrics.expanded).toBe(false);
          expectExactBytes(decompress(result.data).data, input);
        }
      }
    });

    it('handles LZW compact-alphabet edge cases (2, 3, and 126 unique bytes)', () => {
      const twoChars = toBytes('ABABBAABBABBBAAABBB'.repeat(10));
      const threeChars = toBytes('ABCACBBACABCBAC'.repeat(12));
      const manyArr: number[] = [];
      for (let r = 0; r < 6; r++) {
        for (let b = 0; b < 126; b++) manyArr.push(b);
      }
      const manyChars = Uint8Array.from(manyArr);
      for (const input of [twoChars, threeChars, manyChars]) {
        const compressed = compress(input, { algorithm: 'lzw', filename: 'edge.txt' });
        expectExactBytes(decompress(compressed.data).data, input);
      }
    });

    it('decodes legacy v1 CMPZ containers for backwards compatibility', () => {
      const payload = toBytes('legacy v1 stored payload');
      const name = toBytes('old.txt');
      const header = new Uint8Array(22 + name.length + payload.length);
      const view = new DataView(header.buffer);
      header.set(CMPZ_MAGIC, 0);
      view.setUint8(4, CMPZ_VERSION); // v1
      view.setUint8(5, 0x01); // huffman
      view.setUint8(6, 0x04); // STORED
      view.setUint8(7, 0x00);
      view.setBigUint64(8, BigInt(payload.length), false);
      view.setUint32(16, crc32(payload), false);
      view.setUint16(20, name.length, false);
      header.set(name, 22);
      header.set(payload, 22 + name.length);

      const restored = decompress(header);
      expect(restored.metrics.filename).toBe('old.txt');
      expectExactBytes(restored.data, payload);
    });

    it('handles BWT compact wide-symbol Huffman table including symbol 256', () => {
      // Craft an input containing all 256 bytes plus repeated runs so MTF emits 255 -> RLE0 symbol 256
      const parts: number[] = [];
      for (let r = 0; r < 12; r++) {
        for (let b = 0; b < 256; b++) parts.push(b);
        for (let z = 0; z < 64; z++) parts.push(0);
      }
      const data = Uint8Array.from(parts);
      const compressed = compress(data, { algorithm: 'bwt', filename: 'wide.bin' });
      expect(compressed.metrics.outputSize).toBeLessThan(data.length);
      expectExactBytes(decompress(compressed.data).data, data);
    });

    it('handles LZW ASCII 8-bit mode and non-ASCII UTF-8 seamlessly', () => {
      const ascii = toBytes('Structured JSON log entry with repeated keys {"ok":true}\n'.repeat(20));
      const asciiCmpz = compress(ascii, { algorithm: 'lzw', lzwMaxBits: 9, filename: 'ascii.log' });
      expect(asciiCmpz.metrics.expanded).toBe(false);
      expectExactBytes(decompress(asciiCmpz.data).data, ascii);

      const utf8 = toBytes('UTF-8 café 🚀 圧縮 данных — repeat '.repeat(30));
      const utf8Cmpz = compress(utf8, { algorithm: 'lzw', lzwMaxBits: 10, filename: 'utf8.txt' });
      expectExactBytes(decompress(utf8Cmpz.data).data, utf8);
    });
  });

  describe('Security & Negative Validation Tests', () => {
    it('rejects invalid magic bytes', () => {
      const bad = new Uint8Array(32).fill(0x58);
      expect(() => decompress(bad)).toThrow(CompressionError);
      expect(() => decompress(bad)).toThrow(/magic/i);
    });

    it('rejects truncated containers and payloads', () => {
      const compressed = compress(toBytes('hello world!'.repeat(20)), { algorithm: 'huffman' }).data;
      expect(() => decompress(compressed.subarray(0, 10))).toThrow(CompressionError);
      expect(() => decompress(compressed.subarray(0, compressed.length - 5))).toThrow(CompressionError);
    });

    it('detects single-bit corruption via CRC-32 or decoder check', () => {
      const compressed = compress(createRepetitiveText(20), { algorithm: 'huffman' }).data.slice();
      compressed[compressed.length - 3] ^= 0x01;
      expect(() => decompress(compressed)).toThrow(CompressionError);
    });

    it('detects CRC-32 mismatch when header CRC is altered', () => {
      const compressed = compress(toBytes('verify crc integrity'), { algorithm: 'lzw' }).data.slice();
      compressed[8] ^= 0xff; // flip CRC-32 byte inside compact v2 header (magic 4 + ver 1 + meta 1 + varint 1 = offset 7..10)
      try {
        decompress(compressed);
        throw new Error('Expected CRC_MISMATCH error');
      } catch (err) {
        expect(err).toBeInstanceOf(CompressionError);
        expect((err as CompressionError).code).toBe('CRC_MISMATCH');
      }
    });

    it('enforces maxDecompressedBytes decompression-bomb guard', () => {
      const compressed = compress(new Uint8Array(5000).fill(0x41), { algorithm: 'bwt' }).data;
      try {
        decompress(compressed, { maxDecompressedBytes: 1024 });
        throw new Error('Expected DECOMPRESSION_LIMIT_EXCEEDED error');
      } catch (err) {
        expect(err).toBeInstanceOf(CompressionError);
        expect((err as CompressionError).code).toBe('DECOMPRESSION_LIMIT_EXCEEDED');
      }
    });

    it('rejects invalid algorithm options', () => {
      expect(() => compress(toBytes('test'), { algorithm: 'lzw', lzwMaxBits: 8 })).toThrow(CompressionError);
      expect(() => compress(toBytes('test'), { algorithm: 'lzw', lzwMaxBits: 17 })).toThrow(CompressionError);
      expect(() => compress(toBytes('test'), { algorithm: 'bwt', bwtBlockSize: 16 })).toThrow(CompressionError);
    });
  });
});
