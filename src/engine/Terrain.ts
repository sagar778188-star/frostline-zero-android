import * as THREE from 'three';
import { fbm2D, ridged2D } from './Noise';

export const PLAYABLE_RADIUS = 72;
export const TERRAIN_SIZE = 520;
export const TERRAIN_SEGMENTS = 220;

const _tmpSnowColor = new THREE.Color();

/**
 * Deterministic heightfield for the entire alpine valley & surrounding mountain ring.
 * Keeps the central combat arena gently rolling and traversable while rising into
 * dramatic snow-capped mountain peaks beyond PLAYABLE_RADIUS.
 */
export function groundHeightAt(x: number, z: number): number {
  const dist = Math.sqrt(x * x + z * z);

  // Rolling valley drifts inside the combat basin
  const rolling =
    fbm2D(x * 0.018 + 3.1, z * 0.018 - 1.7, 4) * 3.8 +
    fbm2D(x * 0.055 - 4.2, z * 0.055 + 2.8, 2) * 0.85;

  // Subtle tactical central overlook mound + east/west flanks
  const centerKnoll = Math.exp(-(dist * dist) / (22 * 22)) * 2.1;

  // Mountain ring rising smoothly outside playable zone
  const ringT = THREE.MathUtils.clamp((dist - (PLAYABLE_RADIUS - 6)) / 110, 0, 1);
  const ringCurve = ringT * ringT * (3 - 2 * ringT);

  const ridge = ridged2D(x * 0.011 + 8.4, z * 0.011 + 5.2, 5);
  const secondaryPeak = fbm2D(x * 0.007 - 2.3, z * 0.007 + 9.1, 3) * 0.5 + 0.5;
  const mountainHeight = ringCurve * (28 + ridge * 92 + secondaryPeak * 22);

  return rolling * (1 - ringCurve * 0.35) + centerKnoll + mountainHeight;
}

export function groundNormalAt(x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
  const eps = 0.6;
  const hL = groundHeightAt(x - eps, z);
  const hR = groundHeightAt(x + eps, z);
  const hD = groundHeightAt(x, z - eps);
  const hU = groundHeightAt(x, z + eps);
  return out.set(hL - hR, 2 * eps, hD - hU).normalize();
}

export function createAlpineTerrain(material: THREE.Material): THREE.Mesh {
  const geometry = new THREE.PlaneGeometry(
    TERRAIN_SIZE,
    TERRAIN_SIZE,
    TERRAIN_SEGMENTS,
    TERRAIN_SEGMENTS
  );
  geometry.rotateX(-Math.PI / 2);

  const pos = geometry.attributes.position as THREE.BufferAttribute;
  const count = pos.count;

  for (let i = 0; i < count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, groundHeightAt(x, z));
  }
  pos.needsUpdate = true;
  geometry.computeVertexNormals();

  // Compute slope- & elevation-driven vertex colors (alpine snow vs granite cliff faces)
  const normals = geometry.attributes.normal as THREE.BufferAttribute;
  const colors = new Float32Array(count * 3);

  const snowColor = new THREE.Color(0xf1f5fa);
  const shadowSnow = new THREE.Color(0xd5dfec);
  const rockColor = new THREE.Color(0x4a5058);
  const warmPeakRock = new THREE.Color(0x655f5c);
  const c = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = normals.getY(i);

    // Steep slopes expose dark granite rock; gentler slopes & peaks hold deep snow
    const snowMask = THREE.MathUtils.smoothstep(ny, 0.56, 0.82);
    const driftVariation = fbm2D(x * 0.04, z * 0.04, 2) * 0.5 + 0.5;

    _tmpSnowColor.copy(snowColor).lerp(shadowSnow, 1 - driftVariation * 0.75);
    c.copy(rockColor).lerp(warmPeakRock, THREE.MathUtils.clamp((y - 25) / 60, 0, 1));
    c.lerp(_tmpSnowColor, snowMask);

    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.name = 'AlpineTerrain';
  return mesh;
}
