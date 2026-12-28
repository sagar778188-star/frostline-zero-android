import * as THREE from 'three';
import { MaterialLibrary } from './Materials';
import { groundHeightAt, PLAYABLE_RADIUS } from './Terrain';
import { CoverSpot } from './WorldProps';
import { AssetRegistry } from './AssetRegistry';

export type EnemyState = 'ADVANCE' | 'COVER' | 'WINDUP' | 'FIRE' | 'FLANK' | 'DEAD';

export interface EnemyFireEvent {
  origin: THREE.Vector3;
  direction: THREE.Vector3;
  enemyPos: THREE.Vector3;
}

export class EnemySoldier {
  public readonly id: number;
  public readonly group = new THREE.Group();
  public readonly hitboxes: THREE.Mesh[] = [];
  public health: number;
  public maxHealth: number;
  public state: EnemyState = 'ADVANCE';

  private readonly leftLegPivot = new THREE.Group();
  private readonly rightLegPivot = new THREE.Group();
  private readonly torsoGroup = new THREE.Group();
  private readonly headGroup = new THREE.Group();
  private readonly muzzleFlash: THREE.Mesh;
  private readonly telegraphGlint: THREE.Mesh;

  private readonly headHitbox: THREE.Mesh;
  private readonly bodyHitbox: THREE.Mesh;

  private walkPhase = Math.random() * Math.PI * 2;
  private stateTimer = 0;
  private burstLeft = 0;
  private burstCooldown = 0;
  private hitFlashTimer = 0;
  private deathTimer = 0;
  private flankDir = Math.random() < 0.5 ? 1 : -1;
  private targetCover: THREE.Vector3 | null = null;
  private readonly speed: number;

  private readonly geometriesToDispose: THREE.BufferGeometry[] = [];
  private readonly materialsToDispose: THREE.Material[] = [];

  constructor(
    id: number,
    spawnPos: THREE.Vector3,
    wave: number,
    materials: MaterialLibrary,
    assets?: AssetRegistry
  ) {
    this.id = id;
    this.maxHealth = 85 + Math.min(80, (wave - 1) * 15);
    this.health = this.maxHealth;
    this.speed = 4.2 + Math.min(2.4, (wave - 1) * 0.25);

    this.group.position.copy(spawnPos);
    this.group.name = `EnemySoldier_${id}`;

    // Invisible simplified raycast hitboxes (Head = 2x crit, Body = 1x)
    const hitboxMat = new THREE.MeshBasicMaterial({ visible: false });
    this.materialsToDispose.push(hitboxMat);

    const bodyHitGeo = this.trackGeo(new THREE.BoxGeometry(0.66, 1.15, 0.45));
    this.bodyHitbox = new THREE.Mesh(bodyHitGeo, hitboxMat);
    this.bodyHitbox.position.set(0, 0.92, 0);
    this.bodyHitbox.userData = { enemyId: id, hitZone: 'body' };
    this.group.add(this.bodyHitbox);

    const headHitGeo = this.trackGeo(new THREE.SphereGeometry(0.24, 10, 10));
    this.headHitbox = new THREE.Mesh(headHitGeo, hitboxMat);
    this.headHitbox.position.set(0, 1.66, 0);
    this.headHitbox.userData = { enemyId: id, hitZone: 'head' };
    this.group.add(this.headHitbox);

    this.hitboxes.push(this.headHitbox, this.bodyHitbox);

    const externalModel = assets?.getModelClone('enemySoldierGlb');
    if (externalModel) {
      this.group.add(externalModel);
    } else {
      this.buildProceduralSoldier(materials);
    }

    // Muzzle flash & tactical optic windup glint
    const flashMat = new THREE.MeshBasicMaterial({
      color: 0xffb84d,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const glintMat = new THREE.MeshBasicMaterial({
      color: 0xff3b30,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.materialsToDispose.push(flashMat, glintMat);

    const flashGeo = this.trackGeo(new THREE.SphereGeometry(0.11, 8, 8));
    this.muzzleFlash = new THREE.Mesh(flashGeo, flashMat);
    this.muzzleFlash.position.set(0.2, 1.32, 0.68);
    this.muzzleFlash.visible = false;
    this.torsoGroup.add(this.muzzleFlash);

    const glintGeo = this.trackGeo(new THREE.SphereGeometry(0.06, 8, 8));
    this.telegraphGlint = new THREE.Mesh(glintGeo, glintMat);
    this.telegraphGlint.position.set(0.18, 1.4, 0.35);
    this.telegraphGlint.visible = false;
    this.torsoGroup.add(this.telegraphGlint);
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometriesToDispose.push(g);
    return g;
  }

  private buildProceduralSoldier(materials: MaterialLibrary): void {
    // Grounded bottom-center pivot at y = 0 (boot soles)

    // 1. Articulated Legs (Left & Right)
    const buildLeg = (pivot: THREE.Group, xOffset: number) => {
      pivot.position.set(xOffset, 0.86, 0);

      const thighGeo = this.trackGeo(new THREE.CapsuleGeometry(0.095, 0.28, 6, 10));
      const thigh = new THREE.Mesh(thighGeo, materials.enemyCamo);
      thigh.position.y = -0.22;
      thigh.castShadow = true;
      pivot.add(thigh);

      const kneeGeo = this.trackGeo(new THREE.BoxGeometry(0.14, 0.12, 0.15));
      const knee = new THREE.Mesh(kneeGeo, materials.enemyArmor);
      knee.position.set(0, -0.44, 0.03);
      knee.castShadow = true;
      pivot.add(knee);

      const shinGeo = this.trackGeo(new THREE.CapsuleGeometry(0.078, 0.26, 6, 10));
      const shin = new THREE.Mesh(shinGeo, materials.enemyCamo);
      shin.position.y = -0.62;
      shin.castShadow = true;
      pivot.add(shin);

      const bootGeo = this.trackGeo(new THREE.BoxGeometry(0.14, 0.12, 0.26));
      const boot = new THREE.Mesh(bootGeo, materials.enemyArmor);
      boot.position.set(0, -0.8, 0.04);
      boot.castShadow = true;
      pivot.add(boot);

      this.group.add(pivot);
    };

    buildLeg(this.leftLegPivot, -0.14);
    buildLeg(this.rightLegPivot, 0.14);

    // 2. Torso + Tactical Plate Carrier & Pouches
    this.torsoGroup.position.set(0, 0, 0);
    this.group.add(this.torsoGroup);

    const torsoGeo = this.trackGeo(new THREE.CapsuleGeometry(0.19, 0.34, 8, 12));
    const torso = new THREE.Mesh(torsoGeo, materials.enemyCamo);
    torso.scale.set(1.12, 1, 0.78);
    torso.position.set(0, 1.18, 0);
    torso.castShadow = true;
    torso.receiveShadow = true;
    this.torsoGroup.add(torso);

    const vestGeo = this.trackGeo(new THREE.BoxGeometry(0.41, 0.42, 0.29));
    const vest = new THREE.Mesh(vestGeo, materials.enemyArmor);
    vest.position.set(0, 1.22, 0.01);
    vest.castShadow = true;
    this.torsoGroup.add(vest);

    // Chest magazine pouches + backpack
    const pouchGeo = this.trackGeo(new THREE.BoxGeometry(0.085, 0.14, 0.065));
    for (let i = -1; i <= 1; i++) {
      const pouch = new THREE.Mesh(pouchGeo, materials.enemyCamo);
      pouch.position.set(i * 0.11, 1.12, 0.17);
      pouch.castShadow = true;
      this.torsoGroup.add(pouch);
    }

    const packGeo = this.trackGeo(new THREE.BoxGeometry(0.32, 0.38, 0.16));
    const backpack = new THREE.Mesh(packGeo, materials.enemyArmor);
    backpack.position.set(0, 1.24, -0.2);
    backpack.castShadow = true;
    this.torsoGroup.add(backpack);

    // 3. Shoulders, Arms & Compact Tactical Carbine
    const pauldronGeo = this.trackGeo(new THREE.SphereGeometry(0.11, 10, 10));
    const armGeo = this.trackGeo(new THREE.CapsuleGeometry(0.065, 0.34, 6, 10));

    const leftShoulder = new THREE.Mesh(pauldronGeo, materials.enemyArmor);
    leftShoulder.position.set(-0.26, 1.4, 0);
    leftShoulder.castShadow = true;
    this.torsoGroup.add(leftShoulder);

    const rightShoulder = new THREE.Mesh(pauldronGeo, materials.enemyArmor);
    rightShoulder.position.set(0.26, 1.4, 0);
    rightShoulder.castShadow = true;
    this.torsoGroup.add(rightShoulder);

    const leftArm = new THREE.Mesh(armGeo, materials.enemyCamo);
    leftArm.position.set(-0.16, 1.27, 0.22);
    leftArm.rotation.set(1.12, 0, -0.45);
    leftArm.castShadow = true;
    this.torsoGroup.add(leftArm);

    const rightArm = new THREE.Mesh(armGeo, materials.enemyCamo);
    rightArm.position.set(0.24, 1.26, 0.18);
    rightArm.rotation.set(1.18, 0, 0.18);
    rightArm.castShadow = true;
    this.torsoGroup.add(rightArm);

    // Enemy Carbine (+Z forward in soldier local space)
    const carbineGroup = new THREE.Group();
    carbineGroup.position.set(0.16, 1.28, 0.34);

    const gunRecGeo = this.trackGeo(new THREE.BoxGeometry(0.055, 0.085, 0.36));
    const gunRec = new THREE.Mesh(gunRecGeo, materials.gunmetal);
    gunRec.castShadow = true;
    carbineGroup.add(gunRec);

    const gunBarrelGeo = this.trackGeo(new THREE.CylinderGeometry(0.014, 0.016, 0.28, 8));
    gunBarrelGeo.rotateX(Math.PI / 2);
    const gunBarrel = new THREE.Mesh(gunBarrelGeo, materials.gunmetal);
    gunBarrel.position.set(0, 0.01, 0.3);
    carbineGroup.add(gunBarrel);

    const gunMagGeo = this.trackGeo(new THREE.BoxGeometry(0.036, 0.16, 0.065));
    const gunMag = new THREE.Mesh(gunMagGeo, materials.gunPolymer);
    gunMag.position.set(0, -0.1, 0.06);
    gunMag.rotation.x = 0.22;
    carbineGroup.add(gunMag);

    this.torsoGroup.add(carbineGroup);

    // 4. Head, Neck Gaiter, Ballistic Helmet & Tinted Tactical Visor
    this.headGroup.position.set(0, 1.56, 0);
    this.torsoGroup.add(this.headGroup);

    const headGeo = this.trackGeo(new THREE.SphereGeometry(0.125, 14, 14));
    const head = new THREE.Mesh(headGeo, materials.enemyArmor);
    head.castShadow = true;
    this.headGroup.add(head);

    const helmetGeo = this.trackGeo(
      new THREE.SphereGeometry(0.148, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62)
    );
    const helmet = new THREE.Mesh(helmetGeo, materials.enemyCamo);
    helmet.position.y = 0.025;
    helmet.castShadow = true;
    this.headGroup.add(helmet);

    const nvgGeo = this.trackGeo(new THREE.BoxGeometry(0.065, 0.045, 0.045));
    const nvg = new THREE.Mesh(nvgGeo, materials.gunmetal);
    nvg.position.set(0, 0.11, 0.14);
    this.headGroup.add(nvg);

    const visorGeo = this.trackGeo(
      new THREE.CylinderGeometry(0.132, 0.132, 0.068, 14, 1, true, -0.95, 1.9)
    );
    const visor = new THREE.Mesh(visorGeo, materials.enemyVisor);
    visor.position.set(0, 0.02, 0.01);
    this.headGroup.add(visor);
  }

  public applyDamage(amount: number): boolean {
    if (this.state === 'DEAD') return false;
    this.health -= amount;
    this.hitFlashTimer = 0.09;
    this.torsoGroup.scale.set(1.06, 0.94, 1.06);

    if (this.health <= 0) {
      this.health = 0;
      this.state = 'DEAD';
      this.deathTimer = 0;
      this.telegraphGlint.visible = false;
      this.muzzleFlash.visible = false;
      this.hitboxes.forEach((h) => {
        h.raycast = () => {};
      });
      return true;
    }

    // Flinch / seek cover if wounded
    if (this.state === 'ADVANCE' && Math.random() < 0.45) {
      this.state = 'FLANK';
      this.stateTimer = 1.4;
      this.flankDir = -this.flankDir;
    }
    return false;
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    zoneRadius: number,
    coverSpots: CoverSpot[],
    hasLineOfSight: boolean,
    onFire: (evt: EnemyFireEvent) => void
  ): boolean {
    // Returns false when finished dying and ready for removal
    if (this.state === 'DEAD') {
      this.deathTimer += dt;
      const fallT = Math.min(1, this.deathTimer / 0.45);
      this.group.rotation.x = -fallT * (Math.PI * 0.48);
      this.group.position.y = groundHeightAt(this.group.position.x, this.group.position.z) + 0.14 * (1 - fallT);
      return this.deathTimer < 2.2;
    }

    // Hit flash squash recovery
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer -= dt;
      if (this.hitFlashTimer <= 0) {
        this.torsoGroup.scale.set(1, 1, 1);
      }
    } else {
      this.torsoGroup.scale.x = THREE.MathUtils.damp(this.torsoGroup.scale.x, 1, 18, dt);
      this.torsoGroup.scale.y = THREE.MathUtils.damp(this.torsoGroup.scale.y, 1, 18, dt);
      this.torsoGroup.scale.z = THREE.MathUtils.damp(this.torsoGroup.scale.z, 1, 18, dt);
    }

    const pos = this.group.position;
    const dx = playerPos.x - pos.x;
    const dz = playerPos.z - pos.z;
    const distToPlayer = Math.hypot(dx, dz);
    const targetYaw = Math.atan2(dx, dz);

    // Smooth yaw turn toward player
    let yawDiff = targetYaw - this.group.rotation.y;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    this.group.rotation.y += yawDiff * Math.min(1, dt * 6.5);

    this.stateTimer -= dt;
    this.muzzleFlash.visible = false;
    this.telegraphGlint.visible = false;

    let moveX = 0;
    let moveZ = 0;
    let moveSpeed = 0;

    // Pull inward if outside shrinking Battle Royale storm ring
    const distFromCenter = Math.hypot(pos.x, pos.z);
    if (distFromCenter > zoneRadius - 3) {
      const toCenterLen = distFromCenter || 1;
      moveX = -pos.x / toCenterLen;
      moveZ = -pos.z / toCenterLen;
      moveSpeed = this.speed * 1.15;
    } else {
      switch (this.state) {
        case 'ADVANCE': {
          if (distToPlayer > 17 || !hasLineOfSight) {
            const len = distToPlayer || 1;
            moveX = dx / len;
            moveZ = dz / len;
            moveSpeed = this.speed;

            // Opportunistically duck toward nearby cover if in mid-range
            if (distToPlayer < 42 && this.stateTimer <= 0 && coverSpots.length > 0) {
              let bestSpot: THREE.Vector3 | null = null;
              let bestScore = Infinity;
              for (const spot of coverSpots) {
                const dEnemy = spot.position.distanceTo(pos);
                const dPlayer = spot.position.distanceTo(playerPos);
                if (dEnemy < 16 && dPlayer > 10 && dPlayer < distToPlayer + 4) {
                  if (dEnemy < bestScore) {
                    bestScore = dEnemy;
                    bestSpot = spot.position;
                  }
                }
              }
              if (bestSpot && Math.random() < 0.55) {
                this.targetCover = bestSpot;
                this.state = 'COVER';
                this.stateTimer = 2.4;
              } else {
                this.stateTimer = 1.6;
              }
            }
          } else {
            this.state = 'WINDUP';
            this.stateTimer = 0.48;
          }
          break;
        }

        case 'COVER': {
          if (this.targetCover) {
            const cx = this.targetCover.x - pos.x;
            const cz = this.targetCover.z - pos.z;
            const cDist = Math.hypot(cx, cz);
            if (cDist > 1.2) {
              moveX = cx / cDist;
              moveZ = cz / cDist;
              moveSpeed = this.speed * 1.05;
            }
          }
          if (this.stateTimer <= 0) {
            if (hasLineOfSight && distToPlayer < 52) {
              this.state = 'WINDUP';
              this.stateTimer = 0.42;
            } else {
              this.state = 'ADVANCE';
              this.stateTimer = 2.0;
            }
          }
          break;
        }

        case 'FLANK': {
          const len = distToPlayer || 1;
          const nx = dx / len;
          const nz = dz / len;
          // Strafe perpendicular + slight advance
          moveX = -nz * this.flankDir * 0.85 + nx * 0.3;
          moveZ = nx * this.flankDir * 0.85 + nz * 0.3;
          moveSpeed = this.speed * 0.9;
          if (this.stateTimer <= 0) {
            this.state = hasLineOfSight ? 'WINDUP' : 'ADVANCE';
            this.stateTimer = 0.42;
          }
          break;
        }

        case 'WINDUP': {
          // Visible red optic glint telegraph before firing
          this.telegraphGlint.visible = true;
          const pulse = 0.8 + Math.sin(this.stateTimer * 28) * 0.35;
          this.telegraphGlint.scale.setScalar(pulse);
          if (this.stateTimer <= 0) {
            if (hasLineOfSight && distToPlayer < 62) {
              this.state = 'FIRE';
              this.burstLeft = 3;
              this.burstCooldown = 0;
            } else {
              this.state = 'ADVANCE';
              this.stateTimer = 1.5;
            }
          }
          break;
        }

        case 'FIRE': {
          this.burstCooldown -= dt;
          if (this.burstCooldown <= 0 && this.burstLeft > 0) {
            this.burstLeft--;
            this.burstCooldown = 0.16;
            this.muzzleFlash.visible = true;
            this.muzzleFlash.scale.setScalar(0.8 + Math.random() * 0.6);

            const origin = new THREE.Vector3(0.2, 1.32, 0.68);
            this.group.localToWorld(origin);
            const aimTarget = playerPos.clone().add(new THREE.Vector3(0, 1.38, 0));
            const dir = aimTarget.sub(origin).normalize();
            // Realistic tactical inaccuracy spread
            const spread = 0.055;
            dir.x += (Math.random() - 0.5) * spread;
            dir.y += (Math.random() - 0.5) * spread * 0.6;
            dir.z += (Math.random() - 0.5) * spread;
            dir.normalize();

            onFire({ origin, direction: dir, enemyPos: pos.clone() });
          }
          if (this.burstLeft <= 0 && this.burstCooldown <= 0) {
            this.state = Math.random() < 0.55 ? 'FLANK' : 'ADVANCE';
            this.stateTimer = 1.4 + Math.random() * 0.9;
            this.flankDir = Math.random() < 0.5 ? 1 : -1;
          }
          break;
        }
      }
    }

    if (moveSpeed > 0.1) {
      pos.x += moveX * moveSpeed * dt;
      pos.z += moveZ * moveSpeed * dt;
      const clampR = PLAYABLE_RADIUS - 2;
      const r = Math.hypot(pos.x, pos.z);
      if (r > clampR) {
        pos.x = (pos.x / r) * clampR;
        pos.z = (pos.z / r) * clampR;
      }
      this.walkPhase += dt * moveSpeed * 2.1;
      const swing = Math.sin(this.walkPhase) * 0.52;
      this.leftLegPivot.rotation.x = swing;
      this.rightLegPivot.rotation.x = -swing;
      this.torsoGroup.position.y = Math.abs(Math.cos(this.walkPhase)) * 0.045;
    } else {
      this.leftLegPivot.rotation.x = THREE.MathUtils.damp(this.leftLegPivot.rotation.x, 0, 10, dt);
      this.rightLegPivot.rotation.x = THREE.MathUtils.damp(this.rightLegPivot.rotation.x, 0, 10, dt);
      this.torsoGroup.position.y = THREE.MathUtils.damp(this.torsoGroup.position.y, 0, 10, dt);
    }

    pos.y = groundHeightAt(pos.x, pos.z);
    return true;
  }

  public dispose(): void {
    this.geometriesToDispose.forEach((g) => g.dispose());
    this.materialsToDispose.forEach((m) => m.dispose());
  }
}
