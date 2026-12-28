import * as THREE from 'three';
import { fbm2D, ridged2D } from './Noise';

export interface ProceduralTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

function createCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function configureTexture(
  tex: THREE.CanvasTexture,
  isColor: boolean,
  maxAnisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Converts a scalar height buffer (0..1) into a seamless tangent-space normal map.
 */
function buildNormalMapFromHeight(
  heightField: Float32Array,
  size: number,
  strength: number,
  maxAnisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(size);
  const img = ctx.createImageData(size, size);
  const d = img.data;

  const sample = (x: number, y: number) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return heightField[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;

      const invLen = 1.0 / Math.sqrt(dx * dx + dy * dy + dz * dz);
      const nx = -dx * invLen;
      const ny = -dy * invLen;
      const nz = dz * invLen;

      const idx = (y * size + x) * 4;
      d[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return configureTexture(
    new THREE.CanvasTexture(canvas),
    false,
    maxAnisotropy,
    repeatX,
    repeatY
  );
}

function buildGrayscaleMap(
  values: Float32Array,
  size: number,
  maxAnisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let i = 0; i < size * size; i++) {
    const v = Math.max(0, Math.min(255, Math.round(values[i] * 255)));
    const idx = i * 4;
    d[idx] = v;
    d[idx + 1] = v;
    d[idx + 2] = v;
    d[idx + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return configureTexture(
    new THREE.CanvasTexture(canvas),
    false,
    maxAnisotropy,
    repeatX,
    repeatY
  );
}

/**
 * Tileable FBM helper by blending periodic domain coordinates.
 */
function tileableFbm(u: number, v: number, scale: number, octaves: number): number {
  const x = u * scale;
  const y = v * scale;
  const a = fbm2D(x, y, octaves);
  const b = fbm2D(x - scale, y, octaves);
  const c = fbm2D(x, y - scale, octaves);
  const d = fbm2D(x - scale, y - scale, octaves);
  const wx = u;
  const wy = v;
  const ab = a * (1 - wx) + b * wx;
  const cd = c * (1 - wx) + d * wx;
  return ab * (1 - wy) + cd * wy;
}

export function generateSnowTextures(
  maxAnisotropy: number,
  size = 512
): ProceduralTextureSet {
  const [canvas, ctx] = createCanvas(size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Wind-swept sastrugi ripples + fine ice crystal grain
      const drift = Math.sin((u * 3.0 + v * 1.5) * Math.PI * 2 + tileableFbm(u, v, 5, 3) * 3.2) * 0.5 + 0.5;
      const micro = tileableFbm(u, v, 18, 4) * 0.5 + 0.5;
      const grain = ((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1 + 1) % 1;

      const h = drift * 0.55 + micro * 0.38 + grain * 0.07;
      const i = y * size + x;
      height[i] = h;
      rough[i] = 0.52 + (1 - drift) * 0.25 - (grain > 0.94 ? 0.25 : 0);

      const idx = i * 4;
      // Subtle cool shadow blue in troughs, crisp warm-white on crests
      d[idx] = Math.round(218 + h * 35);
      d[idx + 1] = Math.round(224 + h * 30);
      d[idx + 2] = Math.round(234 + h * 21);
      d[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return {
    map: configureTexture(new THREE.CanvasTexture(canvas), true, maxAnisotropy, 28, 28),
    normalMap: buildNormalMapFromHeight(height, size, 2.4, maxAnisotropy, 28, 28),
    roughnessMap: buildGrayscaleMap(rough, size, maxAnisotropy, 28, 28),
  };
}

export function generateRockTextures(
  maxAnisotropy: number,
  size = 512
): ProceduralTextureSet {
  const [canvas, ctx] = createCanvas(size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const strata = ridged2D(u * 4.5, v * 9.0, 4);
      const cracks = ridged2D(u * 12.0 + 3.1, v * 12.0 + 7.4, 3);
      const grit = fbm2D(u * 28.0, v * 28.0, 3) * 0.5 + 0.5;
      const h = strata * 0.55 + (1 - cracks) * 0.3 + grit * 0.15;

      const i = y * size + x;
      height[i] = h;
      rough[i] = 0.72 + (1 - h) * 0.24;

      const idx = i * 4;
      const base = 58 + h * 68;
      const warmTint = grit * 12;
      d[idx] = Math.round(base + warmTint);
      d[idx + 1] = Math.round(base + warmTint * 0.65);
      d[idx + 2] = Math.round(base + 6);
      d[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return {
    map: configureTexture(new THREE.CanvasTexture(canvas), true, maxAnisotropy, 3, 3),
    normalMap: buildNormalMapFromHeight(height, size, 4.6, maxAnisotropy, 3, 3),
    roughnessMap: buildGrayscaleMap(rough, size, maxAnisotropy, 3, 3),
  };
}

export function generateBarkTextures(
  maxAnisotropy: number,
  size = 512
): ProceduralTextureSet {
  const [canvas, ctx] = createCanvas(size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Vertical furrowed bark plates
      const furrow = ridged2D(u * 16.0, v * 3.5, 4);
      const grain = fbm2D(u * 36.0, v * 10.0, 3) * 0.5 + 0.5;
      const h = furrow * 0.75 + grain * 0.25;

      const i = y * size + x;
      height[i] = h;
      rough[i] = 0.84 + (1 - h) * 0.14;

      const idx = i * 4;
      d[idx] = Math.round(46 + h * 54);
      d[idx + 1] = Math.round(32 + h * 36);
      d[idx + 2] = Math.round(24 + h * 26);
      d[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return {
    map: configureTexture(new THREE.CanvasTexture(canvas), true, maxAnisotropy, 2, 4),
    normalMap: buildNormalMapFromHeight(height, size, 4.2, maxAnisotropy, 2, 4),
    roughnessMap: buildGrayscaleMap(rough, size, maxAnisotropy, 2, 4),
  };
}

export function generateGunmetalTextures(
  maxAnisotropy: number,
  size = 512
): ProceduralTextureSet {
  const [canvas, ctx] = createCanvas(size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Fine horizontal CNC brushed streaks
      const brush = fbm2D(u * 4.0, v * 140.0, 3) * 0.5 + 0.5;
      const wearPatch = fbm2D(u * 7.0 + 11.2, v * 7.0 + 4.8, 3) * 0.5 + 0.5;
      const h = brush * 0.65 + wearPatch * 0.35;

      const i = y * size + x;
      height[i] = h;
      rough[i] = 0.24 + (1 - brush) * 0.16 + wearPatch * 0.12;

      const idx = i * 4;
      const shade = 44 + brush * 22 + (wearPatch > 0.68 ? 18 : 0);
      d[idx] = Math.round(shade);
      d[idx + 1] = Math.round(shade + 3);
      d[idx + 2] = Math.round(shade + 7);
      d[idx + 3] = 255;
    }
  }

  // Add subtle tactical scratches and edge wear lines
  ctx.putImageData(img, 0, 0);
  ctx.strokeStyle = 'rgba(170, 180, 195, 0.22)';
  for (let s = 0; s < 38; s++) {
    const sx = ((Math.sin(s * 91.7) * 0.5 + 0.5) * size) | 0;
    const sy = ((Math.cos(s * 47.3) * 0.5 + 0.5) * size) | 0;
    const len = 14 + (s % 24);
    const ang = ((s * 37) % 100) * 0.015 - 0.75;
    ctx.lineWidth = s % 4 === 0 ? 1.3 : 0.7;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len);
    ctx.stroke();
  }

  return {
    map: configureTexture(new THREE.CanvasTexture(canvas), true, maxAnisotropy, 1, 1),
    normalMap: buildNormalMapFromHeight(height, size, 1.5, maxAnisotropy, 1, 1),
    roughnessMap: buildGrayscaleMap(rough, size, maxAnisotropy, 1, 1),
  };
}

export function generateConcreteTextures(
  maxAnisotropy: number,
  size = 512
): ProceduralTextureSet {
  const [canvas, ctx] = createCanvas(size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const aggregate = fbm2D(u * 22.0, v * 22.0, 4) * 0.5 + 0.5;
      const stain = fbm2D(u * 4.5 + 2.1, v * 4.5 + 9.3, 3) * 0.5 + 0.5;
      // Formwork horizontal seams
      const seam = y % 128 < 3 ? 0.25 : 1.0;
      const h = (aggregate * 0.7 + stain * 0.3) * seam;

      const i = y * size + x;
      height[i] = h;
      rough[i] = 0.78 + (1 - h) * 0.18;

      const idx = i * 4;
      const shade = (92 + h * 48) * (0.86 + stain * 0.2);
      d[idx] = Math.round(shade);
      d[idx + 1] = Math.round(shade + 2);
      d[idx + 2] = Math.round(shade + 4);
      d[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return {
    map: configureTexture(new THREE.CanvasTexture(canvas), true, maxAnisotropy, 2, 2),
    normalMap: buildNormalMapFromHeight(height, size, 2.6, maxAnisotropy, 2, 2),
    roughnessMap: buildGrayscaleMap(rough, size, maxAnisotropy, 2, 2),
  };
}

export function generateWinterCamoTextures(
  maxAnisotropy: number,
  size = 256
): ProceduralTextureSet {
  const [canvas, ctx] = createCanvas(size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const weave = ((x + y) % 2 === 0 ? 0.1 : -0.1) + (fbm2D(u * 40, v * 40, 2) * 0.15);
      const pattern = fbm2D(u * 6.0, v * 6.0, 3);
      const i = y * size + x;
      height[i] = 0.5 + weave;
      rough[i] = 0.85;

      const idx = i * 4;
      if (pattern > 0.18) {
        // Dark slate splinter
        d[idx] = 52;
        d[idx + 1] = 58;
        d[idx + 2] = 66;
      } else if (pattern > -0.12) {
        // Olive/grey tactical cloth
        d[idx] = 104;
        d[idx + 1] = 110;
        d[idx + 2] = 108;
      } else {
        // Frost off-white camo patch
        d[idx] = 192;
        d[idx + 1] = 198;
        d[idx + 2] = 204;
      }
      d[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return {
    map: configureTexture(new THREE.CanvasTexture(canvas), true, maxAnisotropy, 2, 2),
    normalMap: buildNormalMapFromHeight(height, size, 1.4, maxAnisotropy, 2, 2),
    roughnessMap: buildGrayscaleMap(rough, size, maxAnisotropy, 2, 2),
  };
}
