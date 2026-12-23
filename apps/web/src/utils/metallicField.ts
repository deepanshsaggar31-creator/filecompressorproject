/**
 * Pure field-generation math for MetallicPaint.
 * Builds a normalized signed edge-distance & mask texture (RGBA8) from an
 * alpha mask so the liquid-chrome shader can bend specular reflections smoothly
 * around both outer silhouettes and interior cutouts.
 */

export interface FieldDimensions {
  width: number;
  height: number;
}

const INF = 1e6;

/**
 * Computes an approximate Euclidean distance transform (chamfer 3-4-5 / 2-pass)
 * for pixels where predicate(index) is true. Returns normalized distances.
 */
function computeDistance(
  binary: Uint8Array,
  width: number,
  height: number,
  targetValue: number
): Float32Array {
  const size = width * height;
  const dist = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    dist[i] = binary[i] === targetValue ? 0 : INF;
  }

  const d1 = 1.0;
  const d2 = 1.4142135;

  // Forward pass
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const idx = row + x;
      let d = dist[idx];
      if (x > 0) d = Math.min(d, dist[idx - 1] + d1);
      if (y > 0) {
        d = Math.min(d, dist[idx - width] + d1);
        if (x > 0) d = Math.min(d, dist[idx - width - 1] + d2);
        if (x < width - 1) d = Math.min(d, dist[idx - width + 1] + d2);
      }
      dist[idx] = d;
    }
  }

  // Backward pass
  for (let y = height - 1; y >= 0; y--) {
    const row = y * width;
    for (let x = width - 1; x >= 0; x--) {
      const idx = row + x;
      let d = dist[idx];
      if (x < width - 1) d = Math.min(d, dist[idx + 1] + d1);
      if (y < height - 1) {
        d = Math.min(d, dist[idx + width] + d1);
        if (x < width - 1) d = Math.min(d, dist[idx + width + 1] + d2);
        if (x > 0) d = Math.min(d, dist[idx + width - 1] + d2);
      }
      dist[idx] = d;
    }
  }

  return dist;
}

/**
 * Generates an RGBA8 data texture encoding:
 * - R: alpha mask (0..255) preserving anti-aliased SVG edges
 * - G: normalized interior edge distance (0 at border, 255 deep inside)
 * - B: smoothed gradient X mapped from [-1, 1] -> [0, 255]
 * - A: smoothed gradient Y mapped from [-1, 1] -> [0, 255]
 */
export function buildBevelField(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  bevelRadiusPx = Math.max(4, Math.min(width, height) * 0.14)
): Uint8Array {
  const size = width * height;
  const binary = new Uint8Array(size);
  const alphaFloat = new Float32Array(size);

  for (let i = 0; i < size; i++) {
    const a = rgba[i * 4 + 3] / 255;
    alphaFloat[i] = a;
    binary[i] = a >= 0.45 ? 1 : 0;
  }

  // Distance to nearest outside pixel gives interior bevel depth.
  const insideDist = computeDistance(binary, width, height, 0);
  const outsideDist = computeDistance(binary, width, height, 1);

  const signed = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const raw = binary[i] === 1 ? insideDist[i] : -outsideDist[i];
    signed[i] = raw / Math.max(1, bevelRadiusPx);
  }

  // Light box-blur pass over signed distance for silky bevel gradients
  const smoothed = new Float32Array(size);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let count = 0;
      for (let ky = -1; ky <= 1; ky++) {
        const ny = y + ky;
        if (ny < 0 || ny >= height) continue;
        for (let kx = -1; kx <= 1; kx++) {
          const nx = x + kx;
          if (nx < 0 || nx >= width) continue;
          sum += signed[ny * width + nx];
          count++;
        }
      }
      smoothed[y * width + x] = sum / count;
    }
  }

  const out = new Uint8Array(size * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const xl = Math.max(0, x - 1);
      const xr = Math.min(width - 1, x + 1);
      const yu = Math.max(0, y - 1);
      const yd = Math.min(height - 1, y + 1);

      const gx = (smoothed[y * width + xr] - smoothed[y * width + xl]) * 2.5;
      const gy = (smoothed[yd * width + x] - smoothed[yu * width + x]) * 2.5;
      const mag = Math.hypot(gx, gy) || 1;
      const nx = Math.max(-1, Math.min(1, gx / Math.max(1, mag * 0.85)));
      const ny = Math.max(-1, Math.min(1, gy / Math.max(1, mag * 0.85)));

      const edgeDepth = Math.max(0, Math.min(1, insideDist[idx] / Math.max(1, bevelRadiusPx)));
      const easedDepth = edgeDepth * (2 - edgeDepth);

      out[idx * 4 + 0] = Math.round(Math.max(0, Math.min(1, alphaFloat[idx])) * 255);
      out[idx * 4 + 1] = Math.round(easedDepth * 255);
      out[idx * 4 + 2] = Math.round((nx * 0.5 + 0.5) * 255);
      out[idx * 4 + 3] = Math.round((ny * 0.5 + 0.5) * 255);
    }
  }

  return out;
}
