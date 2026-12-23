import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCrc32,
  computeCrc32Hex,
  decodeCmpzContainer,
  encodeCmpzContainer,
  formatBytes,
  formatRatio,
  formatRelativeTime,
  formatSavedBadge,
  isWithinUploadLimit,
  stripCmpzExtension,
} from './compressionFormat';

test('CRC-32 matches standard IEEE 802.3 test vector "123456789"', () => {
  const data = new TextEncoder().encode('123456789');
  assert.equal(computeCrc32Hex(data), 'CBF43926');
});

test('formatters emit expected tabular strings', () => {
  assert.equal(formatBytes(56250), '56,250 B');
  assert.equal(formatRatio(0.0109), '0.0109');
  assert.equal(formatSavedBadge(98.91), '-98.91%');
  assert.equal(formatSavedBadge(-4.2), '+4.20%');
  assert.equal(stripCmpzExtension('article.txt.cmpz'), 'article.txt');
});

test('formatRelativeTime produces crisp relative labels', () => {
  const now = Date.parse('2026-12-22T12:00:00Z');
  assert.equal(formatRelativeTime('2026-12-22T11:59:45Z', now), 'just now');
  assert.equal(formatRelativeTime('2026-12-22T11:45:00Z', now), '15m ago');
  assert.equal(formatRelativeTime('2026-12-22T09:00:00Z', now), '3h ago');
  assert.equal(formatRelativeTime('2026-12-20T12:00:00Z', now), '2d ago');
});

test('upload size limit rejects empty and oversized files', () => {
  assert.equal(isWithinUploadLimit(0), false);
  assert.equal(isWithinUploadLimit(1024), true);
  assert.equal(isWithinUploadLimit(25 * 1024 * 1024), true);
  assert.equal(isWithinUploadLimit(25 * 1024 * 1024 + 1), false);
});

test('encodeCmpzContainer and decodeCmpzContainer roundtrip cleanly', () => {
  const payload = new TextEncoder().encode('lossless payload bytes');
  const crc32 = computeCrc32(payload);
  const packed = encodeCmpzContainer({
    algorithm: 'bwt',
    bwtOnly: false,
    originalBytes: payload.length,
    crc32,
    originalFilename: 'article.txt',
    payload,
  });
  const unpacked = decodeCmpzContainer(packed);
  assert.equal(unpacked.algorithm, 'bwt');
  assert.equal(unpacked.bwtOnly, false);
  assert.equal(unpacked.originalBytes, payload.length);
  assert.equal(unpacked.crc32, crc32);
  assert.equal(unpacked.originalFilename, 'article.txt');
  assert.deepEqual(Array.from(unpacked.payload), Array.from(payload));
});

test('decodeCmpzContainer rejects invalid magic headers', () => {
  assert.throws(() => decodeCmpzContainer(new Uint8Array(24)), /CMPZ magic header/);
});
