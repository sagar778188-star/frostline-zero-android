import * as THREE from 'three';
import { fbm3D } from './Noise';
import { MaterialLibrary } from './Materials';
import { groundHeightAt, groundNormalAt, PLAYABLE_RADIUS } from './Terrain';
import { AssetRegistry } from './AssetRegistry';

export interface CollisionBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export interface CollisionCylinder {
  x: number;
  z: number;
  radius: number;
  maxY: number;
}

export interface CoverSpot {
  position: THREE.Vector3;
  normal: THREE.Vector3;
}

export interface WorldPropsResult {
  group: THREE.Group;
  raycastBlockers: THREE.Object3D[];
  collisionBoxes: CollisionBox[];
  collisionCylinders: CollisionCylinder[];
  coverSpots: CoverSpot[];
  dispose: () => void;
}

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Builds a realistic scalloped, drooping evergreen bough tier geometry
 * (not a plain cone!) with radial branch clusters and downward needle sag.
 */
function createPineBoughGeometry(
  baseRadius: number,
  height: number,
  yOffset: number,
  radialSegs = 18,
  heightSegs = 4
): THREE.BufferGeometry {
  const geo = new THREE.ConeGeometry(baseRadius, height, radialSegs, heightSegs, false);
  geo.translate(0, yOffset + height * 0.5, 0);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.sqrt(x * x + z * z);
    if (r > 0.01) {
      const angle = Math.atan2(z, x);
      const t = THREE.MathUtils.clamp((y - yOffset) / height, 0, 1);
      // Scalloped radial bough lobes + natural branch droop near rim
      const lobe = 1 + 0.22 * Math.sin(angle * 7) + 0.1 * Math.cos(angle * 11);
      const droop = (1 - t) * (1 - t) * -0.32 * baseRadius;
      pos.setXYZ(i, x * lobe, y + droop, z * lobe);
    }
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a high-poly displaced alpine granite boulder geometry with flattened base.
 */
function createBoulderGeometry(seedOffset: number): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, 3);
  const pos = geo.attributes.position as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const n = fbm3D(x * 1.45 + seedOffset, y * 1.45, z * 1.45 - seedOffset, 3);
    const scale = 0.82 + n * 0.38;
    x *= scale * 1.15;
    z *= scale * 1.05;
    y *= scale * 0.85;

    // Flatten underside so boulders sit stably in the snow
    if (y < -0.35) {
      y = -0.35 + (y + 0.35) * 0.25;
    }
    pos.setXYZ(i, x, y + 0.35, z);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a composite multi-part reinforced concrete & steel tactical bunker.
 */
function buildBunkerGroup(
  materials: MaterialLibrary,
  x: number,
  z: number,
  yaw: number,
  collisionBoxes: CollisionBox[],
  coverSpots: CoverSpot[],
  raycastBlockers: THREE.Object3D[]
): THREE.Group {
  const y = groundHeightAt(x, z);
  const bunker = new THREE.Group();
  bunker.position.set(x, y, z);
  bunker.rotation.y = yaw;

  // 1. Concrete foundation plinth embedded deep into sloped terrain
  const plinthGeo = new THREE.BoxGeometry(7.2, 1.8, 5.4);
  const plinth = new THREE.Mesh(plinthGeo, materials.bunkerConcrete);
  plinth.position.set(0, -0.75, 0);
  plinth.receiveShadow = true;
  plinth.castShadow = true;
  bunker.add(plinth);

  // 2. Left & Right beveled concrete side bastions
  const wallShape = new THREE.Shape();
  wallShape.moveTo(-2.3, 0);
  wallShape.lineTo(2.3, 0);
  wallShape.lineTo(2.1, 2.35);
  wallShape.lineTo(-2.1, 2.35);
  wallShape.closePath();

  const wallGeo = new THREE.ExtrudeGeometry(wallShape, {
    depth: 0.72,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.08,
    bevelSegments: 2,
  });
  wallGeo.translate(0, 0, -0.36);

  const leftWall = new THREE.Mesh(wallGeo, materials.bunkerConcrete);
  leftWall.rotation.y = Math.PI / 2;
  leftWall.position.set(-2.95, 0.1, 0);
  leftWall.castShadow = true;
  leftWall.receiveShadow = true;
  bunker.add(leftWall);

  const rightWall = new THREE.Mesh(wallGeo, materials.bunkerConcrete);
  rightWall.rotation.y = Math.PI / 2;
  rightWall.position.set(2.95, 0.1, 0);
  rightWall.castShadow = true;
  rightWall.receiveShadow = true;
  bunker.add(rightWall);

  // 3. Front low breastwork wall with firing embrasure gap
  const frontWallGeo = new THREE.BoxGeometry(5.6, 1.15, 0.68);
  const frontWall = new THREE.Mesh(frontWallGeo, materials.bunkerConcrete);
  frontWall.position.set(0, 0.68, 2.15);
  frontWall.castShadow = true;
  frontWall.receiveShadow = true;
  bunker.add(frontWall);

  // 4. Rear concrete flank pillars (creating doorway in center)
  const pillarGeo = new THREE.BoxGeometry(1.75, 2.35, 0.7);
  const rearLeft = new THREE.Mesh(pillarGeo, materials.bunkerConcrete);
  rearLeft.position.set(-2.0, 1.25, -2.1);
  rearLeft.castShadow = true;
  rearLeft.receiveShadow = true;
  bunker.add(rearLeft);

  const rearRight = new THREE.Mesh(pillarGeo, materials.bunkerConcrete);
  rearRight.position.set(2.0, 1.25, -2.1);
  rearRight.castShadow = true;
  rearRight.receiveShadow = true;
  bunker.add(rearRight);

  // 5. Sloped reinforced roof slab with snow cap
  const roofGeo = new THREE.BoxGeometry(7.5, 0.42, 5.7);
  const roof = new THREE.Mesh(roofGeo, materials.bunkerConcrete);
  roof.position.set(0, 2.55, 0);
  roof.rotation.x = 0.05;
  roof.castShadow = true;
  roof.receiveShadow = true;
  bunker.add(roof);

  // 6. Steel blast shield & structural I-beam lintel
  const lintelGeo = new THREE.BoxGeometry(6.6, 0.24, 0.34);
  const frontLintel = new THREE.Mesh(lintelGeo, materials.bunkerSteel);
  frontLintel.position.set(0, 2.24, 2.18);
  frontLintel.castShadow = true;
  bunker.add(frontLintel);

  const blastShieldGeo = new THREE.BoxGeometry(1.9, 1.25, 0.14);
  const shieldL = new THREE.Mesh(blastShieldGeo, materials.bunkerSteel);
  shieldL.position.set(-1.7, 1.45, 2.48);
  shieldL.rotation.y = 0.12;
  shieldL.castShadow = true;
  shieldL.receiveShadow = true;
  bunker.add(shieldL);

  // 7. Tactical steel supply crate inside/beside bunker
  const crateGeo = new THREE.BoxGeometry(1.1, 0.78, 0.82);
  const crate = new THREE.Mesh(crateGeo, materials.bunkerSteel);
  crate.position.set(1.5, 0.5, 0.3);
  crate.rotation.y = 0.24;
  crate.castShadow = true;
  crate.receiveShadow = true;
  bunker.add(crate);

  // 8. Corner steel rebar/antenna mast accent
  const mastGeo = new THREE.CylinderGeometry(0.03, 0.04, 2.2, 8);
  const mast = new THREE.Mesh(mastGeo, materials.bunkerSteel);
  mast.position.set(-3.1, 3.5, -2.0);
  mast.castShadow = true;
  bunker.add(mast);

  // Register approximate world-space collision AABBs for walls & front breastwork
  bunker.updateMatrixWorld(true);
  const addBoxCollider = (localCenter: THREE.Vector3, hx: number, hy: number, hz: number) => {
    const corners = [
      new THREE.Vector3(localCenter.x - hx, localCenter.y - hy, localCenter.z - hz),
      new THREE.Vector3(localCenter.x + hx, localCenter.y + hy, localCenter.z + hz),
      new THREE.Vector3(localCenter.x - hx, localCenter.y + hy, localCenter.z + hz),
      new THREE.Vector3(localCenter.x + hx, localCenter.y - hy, localCenter.z - hz),
    ];
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const c of corners) {
      c.applyMatrix4(bunker.matrixWorld);
      minX = Math.min(minX, c.x);
      maxX = Math.max(maxX, c.x);
      minY = Math.min(minY, c.y);
      maxY = Math.max(maxY, c.y);
      minZ = Math.min(minZ, c.z);
      maxZ = Math.max(maxZ, c.z);
    }
    collisionBoxes.push({ minX, maxX, minY, maxY, minZ, maxZ });
  };

  addBoxCollider(new THREE.Vector3(-2.95, 1.25, 0), 0.45, 1.35, 2.4);
  addBoxCollider(new THREE.Vector3(2.95, 1.25, 0), 0.45, 1.35, 2.4);
  addBoxCollider(new THREE.Vector3(0, 0.65, 2.15), 2.8, 0.7, 0.42);
  addBoxCollider(new THREE.Vector3(-2.0, 1.25, -2.1), 0.9, 1.3, 0.42);
  addBoxCollider(new THREE.Vector3(2.0, 1.25, -2.1), 0.9, 1.3, 0.42);

  // Register AI tactical cover positions around the bunker exterior & embrasure
  const localCovers = [
    new THREE.Vector3(0, 0, 3.4),
    new THREE.Vector3(-4.1, 0, 0.6),
    new THREE.Vector3(4.1, 0, -0.4),
    new THREE.Vector3(0, 0, -3.4),
  ];
  for (const lc of localCovers) {
    const wp = lc.clone().applyMatrix4(bunker.matrixWorld);
    wp.y = groundHeightAt(wp.x, wp.z);
    const n = wp.clone().sub(bunker.position).setY(0).normalize();
    coverSpots.push({ position: wp, normal: n });
  }

  raycastBlockers.push(leftWall, rightWall, frontWall, rearLeft, rearRight, roof, shieldL);
  return bunker;
}

export function createWorldProps(
  materials: MaterialLibrary,
  assets?: AssetRegistry
): WorldPropsResult {
  const group = new THREE.Group();
  group.name = 'WorldProps';

  const raycastBlockers: THREE.Object3D[] = [];
  const collisionBoxes: CollisionBox[] = [];
  const collisionCylinders: CollisionCylinder[] = [];
  const coverSpots: CoverSpot[] = [];

  const rand = seededRandom(20261227);
  const geometriesToDispose: THREE.BufferGeometry[] = [];

  // ------------------------------------------------------------
  // 1. Tactical Bunkers & Cover Structures (5 outposts)
  // ------------------------------------------------------------
  const bunkerPlacements = [
    { x: 0, z: -20, yaw: 0.15 },
    { x: -28, z: 14, yaw: -0.65 },
    { x: 26, z: 18, yaw: 0.72 },
    { x: 32, z: -26, yaw: -2.2 },
    { x: -34, z: -28, yaw: 2.35 },
  ];

  const externalBunker = assets?.getModelClone('bunkerGlb');
  for (const bp of bunkerPlacements) {
    if (externalBunker) {
      const clone = externalBunker.clone(true);
      clone.position.set(bp.x, groundHeightAt(bp.x, bp.z), bp.z);
      clone.rotation.y = bp.yaw;
      group.add(clone);
      raycastBlockers.push(clone);
    } else {
      const bunker = buildBunkerGroup(
        materials,
        bp.x,
        bp.z,
        bp.yaw,
        collisionBoxes,
        coverSpots,
        raycastBlockers
      );
      group.add(bunker);
    }
  }

  // ------------------------------------------------------------
  // 2. High-Poly Snow-Capped Alpine Boulders (InstancedMesh)
  // ------------------------------------------------------------
  const boulderGeoA = createBoulderGeometry(1.7);
  const boulderGeoB = createBoulderGeometry(9.4);
  geometriesToDispose.push(boulderGeoA, boulderGeoB);

  const boulderCountA = 26;
  const boulderCountB = 26;
  const boulderInstA = new THREE.InstancedMesh(boulderGeoA, materials.mountainRock, boulderCountA);
  const boulderInstB = new THREE.InstancedMesh(boulderGeoB, materials.mountainRock, boulderCountB);
  boulderInstA.castShadow = true;
  boulderInstA.receiveShadow = true;
  boulderInstB.castShadow = true;
  boulderInstB.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();
  const _n = new THREE.Vector3();

  const placeBoulder = (inst: THREE.InstancedMesh, index: number) => {
    let bx = 0;
    let bz = 0;
    for (let attempt = 0; attempt < 25; attempt++) {
      const angle = rand() * Math.PI * 2;
      const dist = 12 + rand() * (PLAYABLE_RADIUS - 4);
      bx = Math.cos(angle) * dist;
      bz = Math.sin(angle) * dist;
      const tooCloseToBunker = bunkerPlacements.some(
        (b) => Math.hypot(b.x - bx, b.z - bz) < 8.5
      );
      if (!tooCloseToBunker) break;
    }

    const by = groundHeightAt(bx, bz);
    groundNormalAt(bx, bz, _n);
    const scale = 1.15 + rand() * 1.95;

    dummy.position.set(bx, by - 0.18, bz);
    dummy.rotation.set((rand() - 0.5) * 0.25, rand() * Math.PI * 2, (rand() - 0.5) * 0.25);
    dummy.scale.set(scale * (0.9 + rand() * 0.3), scale * (0.75 + rand() * 0.4), scale);
    dummy.updateMatrix();
    inst.setMatrixAt(index, dummy.matrix);

    const tint = 0.85 + rand() * 0.25;
    tmpColor.setRGB(tint, tint, tint);
    inst.setColorAt(index, tmpColor);

    collisionCylinders.push({
      x: bx,
      z: bz,
      radius: scale * 0.92,
      maxY: by + scale * 1.15,
    });

    if (scale > 1.7) {
      coverSpots.push({
        position: new THREE.Vector3(bx, by, bz),
        normal: new THREE.Vector3(Math.cos(index), 0, Math.sin(index)).normalize(),
      });
    }
  };

  for (let i = 0; i < boulderCountA; i++) placeBoulder(boulderInstA, i);
  for (let i = 0; i < boulderCountB; i++) placeBoulder(boulderInstB, i);

  boulderInstA.instanceMatrix.needsUpdate = true;
  boulderInstB.instanceMatrix.needsUpdate = true;
  if (boulderInstA.instanceColor) boulderInstA.instanceColor.needsUpdate = true;
  if (boulderInstB.instanceColor) boulderInstB.instanceColor.needsUpdate = true;
  boulderInstA.computeBoundingSphere();
  boulderInstB.computeBoundingSphere();

  group.add(boulderInstA, boulderInstB);
  raycastBlockers.push(boulderInstA, boulderInstB);

  // ------------------------------------------------------------
  // 3. Realistic Multi-Tiered Pine Trees (7-Part Composite InstancedMesh)
  // ------------------------------------------------------------
  const treeCount = 155;
  const externalPine = assets?.getModelClone('pineTreeGlb');

  // Trunk + 5 drooping scalloped bough tiers + top spire
  const trunkGeo = new THREE.CylinderGeometry(0.14, 0.34, 4.4, 9);
  trunkGeo.translate(0, 2.2, 0);
  const bough1Geo = createPineBoughGeometry(2.35, 2.2, 1.55);
  const bough2Geo = createPineBoughGeometry(1.95, 2.0, 2.75);
  const bough3Geo = createPineBoughGeometry(1.55, 1.85, 3.9);
  const bough4Geo = createPineBoughGeometry(1.15, 1.65, 4.95);
  const bough5Geo = createPineBoughGeometry(0.75, 1.45, 5.9);
  const crownGeo = createPineBoughGeometry(0.38, 1.25, 6.75, 12, 3);

  geometriesToDispose.push(
    trunkGeo,
    bough1Geo,
    bough2Geo,
    bough3Geo,
    bough4Geo,
    bough5Geo,
    crownGeo
  );

  if (externalPine) {
    for (let i = 0; i < treeCount; i++) {
      const angle = rand() * Math.PI * 2;
      const dist = 16 + Math.pow(rand(), 0.72) * 86;
      const tx = Math.cos(angle) * dist;
      const tz = Math.sin(angle) * dist;
      const ty = groundHeightAt(tx, tz);
      const s = 0.8 + rand() * 0.55;
      const tree = externalPine.clone(true);
      tree.position.set(tx, ty - 0.15, tz);
      tree.rotation.y = rand() * Math.PI * 2;
      tree.scale.setScalar(s);
      group.add(tree);
      collisionCylinders.push({ x: tx, z: tz, radius: 0.42 * s, maxY: ty + 5 * s });
    }
  } else {
    const trunkInst = new THREE.InstancedMesh(trunkGeo, materials.pineBark, treeCount);
    const boughInsts = [bough1Geo, bough2Geo, bough3Geo, bough4Geo, bough5Geo, crownGeo].map(
      (geo) => new THREE.InstancedMesh(geo, materials.pineFoliage, treeCount)
    );

    trunkInst.castShadow = true;
    trunkInst.receiveShadow = true;
    boughInsts.forEach((inst) => {
      inst.castShadow = true;
      inst.receiveShadow = true;
    });

    for (let i = 0; i < treeCount; i++) {
      let tx = 0;
      let tz = 0;
      for (let attempt = 0; attempt < 25; attempt++) {
        const angle = rand() * Math.PI * 2;
        // Dense pine groves on perimeter slopes + scattered tactical cover pines inside valley
        const dist = rand() < 0.45 ? 16 + rand() * 48 : 58 + rand() * 54;
        tx = Math.cos(angle) * dist;
        tz = Math.sin(angle) * dist;
        const clearOfPlayerSpawn = Math.hypot(tx, tz - 4) > 8.5;
        const clearOfBunkers = bunkerPlacements.every(
          (b) => Math.hypot(b.x - tx, b.z - tz) > 7.5
        );
        if (clearOfPlayerSpawn && clearOfBunkers) break;
      }

      const ty = groundHeightAt(tx, tz);
      const scaleH = 0.85 + rand() * 0.58;
      const scaleW = scaleH * (0.88 + rand() * 0.24);

      dummy.position.set(tx, ty - 0.15, tz);
      dummy.rotation.set((rand() - 0.5) * 0.05, rand() * Math.PI * 2, (rand() - 0.5) * 0.05);
      dummy.scale.set(scaleW, scaleH, scaleW);
      dummy.updateMatrix();

      trunkInst.setMatrixAt(i, dummy.matrix);
      const foliageTint = 0.82 + rand() * 0.34;
      tmpColor.setRGB(foliageTint * 0.92, foliageTint, foliageTint * 0.95);

      for (const bInst of boughInsts) {
        bInst.setMatrixAt(i, dummy.matrix);
        bInst.setColorAt(i, tmpColor);
      }

      if (Math.hypot(tx, tz) < PLAYABLE_RADIUS + 8) {
        collisionCylinders.push({
          x: tx,
          z: tz,
          radius: 0.42 * scaleW,
          maxY: ty + 4.5 * scaleH,
        });
      }
    }

    trunkInst.instanceMatrix.needsUpdate = true;
    trunkInst.computeBoundingSphere();
    group.add(trunkInst);
    raycastBlockers.push(trunkInst);

    for (const bInst of boughInsts) {
      bInst.instanceMatrix.needsUpdate = true;
      if (bInst.instanceColor) bInst.instanceColor.needsUpdate = true;
      bInst.computeBoundingSphere();
      group.add(bInst);
    }
  }

  return {
    group,
    raycastBlockers,
    collisionBoxes,
    collisionCylinders,
    coverSpots,
    dispose: () => {
      geometriesToDispose.forEach((g) => g.dispose());
    },
  };
}
