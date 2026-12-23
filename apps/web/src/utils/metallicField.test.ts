import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBevelField } from './metallicField';

test('buildBevelField encodes mask alpha and deeper interior distance at center', () => {
  const width = 16;
  const height = 16;
  const rgba = new Uint8ClampedArray(width * height * 4);

  // Fill a centered 8x8 opaque square mask
  for (let y = 4; y < 12; y++) {
    for (let x = 4; x < 12; x++) {
      const idx = (y * width + x) * 4;
      rgba[idx + 3] = 255;
    }
  }

  const field = buildBevelField(rgba, width, height, 4);
  const sample = (x: number, y: number) => {
    const idx = (y * width + x) * 4;
    return {
      alpha: field[idx],
      depth: field[idx + 1],
      nx: field[idx + 2],
      ny: field[idx + 3],
    };
  };

  const outside = sample(1, 1);
  const edge = sample(4, 8);
  const center = sample(8, 8);

  assert.equal(outside.alpha, 0);
  assert.equal(outside.depth, 0);
  assert.equal(edge.alpha, 255);
  assert.equal(center.alpha, 255);
  assert.ok(center.depth > edge.depth, 'center should have greater bevel depth than edge');
  assert.ok(edge.nx > 128, 'left interior edge gradient should point right toward center');
});
