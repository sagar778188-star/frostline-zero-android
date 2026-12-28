import * as THREE from 'three';
import { MaterialLibrary } from './Materials';
import { AssetRegistry } from './AssetRegistry';

interface ShellCasing {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
  active: boolean;
}

export class WeaponViewModel {
  public readonly root = new THREE.Group();
  public readonly gunPivot = new THREE.Group();
  public readonly muzzleAnchor = new THREE.Object3D();
  public readonly muzzleLight: THREE.PointLight;

  private readonly muzzleFlashGroup = new THREE.Group();
  private readonly magazineGroup = new THREE.Group();
  private readonly chargingHandle: THREE.Mesh;
  private readonly shells: ShellCasing[] = [];
  private readonly geometriesToDispose: THREE.BufferGeometry[] = [];
  private readonly materialsToDispose: THREE.Material[] = [];

  private recoilZ = 0;
  private recoilPitch = 0;
  private recoilRoll = 0;
  private flashTimer = 0;
  private boltKick = 0;
  private bobPhase = 0;
  private adsBlend = 0;

  // Hip-fire vs ADS offsets relative to camera
  private readonly hipPos = new THREE.Vector3(0.24, -0.23, -0.44);
  private readonly adsPos = new THREE.Vector3(0.0, -0.158, -0.31);

  constructor(
    materials: MaterialLibrary,
    scene: THREE.Scene,
    assets?: AssetRegistry
  ) {
    this.root.name = 'WeaponViewRoot';
    this.gunPivot.name = 'TacticalAssaultRifle';
    this.root.add(this.gunPivot);

    this.muzzleLight = new THREE.PointLight(0xffaa44, 0, 9, 2);
    this.gunPivot.add(this.muzzleLight);

    const externalRifle = assets?.getModelClone('assaultRifleGlb');
    if (externalRifle) {
      externalRifle.scale.setScalar(1);
      this.gunPivot.add(externalRifle);
      this.chargingHandle = new THREE.Mesh(
        new THREE.BoxGeometry(0.01, 0.01, 0.01),
        materials.gunAccent
      );
      this.chargingHandle.visible = false;
      this.gunPivot.add(this.chargingHandle);
    } else {
      this.chargingHandle = this.buildProceduralRifle(materials);
    }

    this.buildMuzzleFlash();
    this.buildShellPool(materials, scene);
    this.gunPivot.position.copy(this.hipPos);
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometriesToDispose.push(g);
    return g;
  }

  private buildProceduralRifle(materials: MaterialLibrary): THREE.Mesh {
    const rifle = new THREE.Group();
    // Rifle points along -Z (forward away from camera)

    // 1. Forged Upper + Lower Receiver (beveled ExtrudeGeometry profile)
    const recShape = new THREE.Shape();
    recShape.moveTo(-0.14, -0.025);
    recShape.lineTo(0.11, -0.025);
    recShape.lineTo(0.12, 0.032);
    recShape.lineTo(-0.135, 0.032);
    recShape.closePath();

    const recGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(recShape, {
        depth: 0.044,
        bevelEnabled: true,
        bevelThickness: 0.005,
        bevelSize: 0.004,
        bevelSegments: 2,
      })
    );
    recGeo.rotateY(Math.PI / 2);
    recGeo.translate(-0.022, 0, 0);
    const receiver = new THREE.Mesh(recGeo, materials.gunmetal);
    rifle.add(receiver);

    // 2. Top Picatinny Rail + machined cross notches
    const railBaseGeo = this.trackGeo(new THREE.BoxGeometry(0.026, 0.012, 0.44));
    const railBase = new THREE.Mesh(railBaseGeo, materials.gunmetal);
    railBase.position.set(0, 0.04, -0.1);
    rifle.add(railBase);

    const notchGeo = this.trackGeo(new THREE.BoxGeometry(0.028, 0.005, 0.012));
    for (let i = 0; i < 14; i++) {
      const notch = new THREE.Mesh(notchGeo, materials.gunPolymer);
      notch.position.set(0, 0.046, 0.08 - i * 0.027);
      rifle.add(notch);
    }

    // 3. Octagonal Ventilated M-LOK Handguard
    const handguardGeo = this.trackGeo(new THREE.CylinderGeometry(0.028, 0.031, 0.27, 8));
    handguardGeo.rotateX(Math.PI / 2);
    const handguard = new THREE.Mesh(handguardGeo, materials.gunPolymer);
    handguard.position.set(0, 0.012, -0.255);
    rifle.add(handguard);

    // Side M-LOK rail heat-shield strips
    const sideStripGeo = this.trackGeo(new THREE.BoxGeometry(0.056, 0.012, 0.21));
    const sideStrip = new THREE.Mesh(sideStripGeo, materials.gunmetal);
    sideStrip.position.set(0, 0.012, -0.25);
    rifle.add(sideStrip);

    // Angled Tactical Foregrip
    const foregripShape = new THREE.Shape();
    foregripShape.moveTo(0, 0);
    foregripShape.lineTo(0.045, 0);
    foregripShape.lineTo(0.025, -0.075);
    foregripShape.lineTo(-0.01, -0.075);
    foregripShape.closePath();
    const foregripGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(foregripShape, {
        depth: 0.024,
        bevelEnabled: true,
        bevelThickness: 0.003,
        bevelSize: 0.003,
        bevelSegments: 2,
      })
    );
    foregripGeo.rotateY(Math.PI / 2);
    foregripGeo.translate(-0.012, -0.015, -0.26);
    const foregrip = new THREE.Mesh(foregripGeo, materials.gunPolymer);
    rifle.add(foregrip);

    // 4. Heavy Fluted Barrel + Gas Block + 3-Prong Muzzle Brake
    const barrelGeo = this.trackGeo(new THREE.CylinderGeometry(0.011, 0.013, 0.28, 16));
    barrelGeo.rotateX(Math.PI / 2);
    const barrel = new THREE.Mesh(barrelGeo, materials.gunmetal);
    barrel.position.set(0, 0.014, -0.49);
    rifle.add(barrel);

    const gasBlockGeo = this.trackGeo(new THREE.BoxGeometry(0.024, 0.032, 0.035));
    const gasBlock = new THREE.Mesh(gasBlockGeo, materials.gunmetal);
    gasBlock.position.set(0, 0.02, -0.41);
    rifle.add(gasBlock);

    const brakeGeo = this.trackGeo(new THREE.CylinderGeometry(0.015, 0.014, 0.056, 12));
    brakeGeo.rotateX(Math.PI / 2);
    const brake = new THREE.Mesh(brakeGeo, materials.gunmetal);
    brake.position.set(0, 0.014, -0.645);
    rifle.add(brake);

    const prongGeo = this.trackGeo(new THREE.BoxGeometry(0.006, 0.006, 0.026));
    for (let p = 0; p < 3; p++) {
      const a = (p * Math.PI * 2) / 3;
      const prong = new THREE.Mesh(prongGeo, materials.gunmetal);
      prong.position.set(Math.cos(a) * 0.011, 0.014 + Math.sin(a) * 0.011, -0.675);
      rifle.add(prong);
    }

    // 5. Ergonomic Pistol Grip + Trigger Guard
    const gripShape = new THREE.Shape();
    gripShape.moveTo(0, 0);
    gripShape.lineTo(0.036, 0);
    gripShape.lineTo(0.058, -0.098);
    gripShape.lineTo(0.02, -0.104);
    gripShape.closePath();
    const gripGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(gripShape, {
        depth: 0.028,
        bevelEnabled: true,
        bevelThickness: 0.004,
        bevelSize: 0.004,
        bevelSegments: 2,
      })
    );
    gripGeo.rotateY(Math.PI / 2);
    gripGeo.translate(-0.014, -0.02, 0.075);
    const pistolGrip = new THREE.Mesh(gripGeo, materials.gunPolymer);
    rifle.add(pistolGrip);

    // 6. Curved 30-Round STANAG Magazine (animated group for reloads)
    const magShape = new THREE.Shape();
    magShape.moveTo(-0.026, 0);
    magShape.lineTo(0.028, 0);
    magShape.lineTo(0.04, -0.145);
    magShape.lineTo(-0.014, -0.155);
    magShape.closePath();
    const magGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(magShape, {
        depth: 0.026,
        bevelEnabled: true,
        bevelThickness: 0.003,
        bevelSize: 0.003,
        bevelSegments: 2,
      })
    );
    magGeo.rotateY(Math.PI / 2);
    magGeo.translate(-0.013, -0.02, -0.05);
    const magMesh = new THREE.Mesh(magGeo, materials.gunPolymer);
    this.magazineGroup.add(magMesh);

    // Brass top round visible inside mag lip
    const roundGeo = this.trackGeo(new THREE.CylinderGeometry(0.004, 0.004, 0.036, 8));
    roundGeo.rotateX(Math.PI / 2);
    const topRound = new THREE.Mesh(roundGeo, materials.gunAccent);
    topRound.position.set(0, -0.018, -0.05);
    this.magazineGroup.add(topRound);
    rifle.add(this.magazineGroup);

    // 7. Adjustable Tactical Buttstock + Cheek Riser
    const stockTubeGeo = this.trackGeo(new THREE.CylinderGeometry(0.017, 0.017, 0.19, 12));
    stockTubeGeo.rotateX(Math.PI / 2);
    const stockTube = new THREE.Mesh(stockTubeGeo, materials.gunmetal);
    stockTube.position.set(0, 0.01, 0.21);
    rifle.add(stockTube);

    const stockBodyGeo = this.trackGeo(new THREE.BoxGeometry(0.038, 0.095, 0.15));
    const stockBody = new THREE.Mesh(stockBodyGeo, materials.gunPolymer);
    stockBody.position.set(0, -0.015, 0.255);
    rifle.add(stockBody);

    // 8. Reciprocating Brass Bolt / Charging Handle
    const boltGeo = this.trackGeo(new THREE.BoxGeometry(0.012, 0.013, 0.065));
    const bolt = new THREE.Mesh(boltGeo, materials.gunAccent);
    bolt.position.set(0.024, 0.018, -0.01);
    rifle.add(bolt);

    // 9. Tactical 3D Optical Scope (housing + beveled sunshade + turrets + optical glass + reticle)
    const scopeGroup = new THREE.Group();
    scopeGroup.position.set(0, 0.088, -0.035);

    const mountGeo = this.trackGeo(new THREE.BoxGeometry(0.034, 0.032, 0.085));
    const mount = new THREE.Mesh(mountGeo, materials.gunmetal);
    mount.position.set(0, -0.026, 0);
    scopeGroup.add(mount);

    const scopeTubeGeo = this.trackGeo(new THREE.CylinderGeometry(0.023, 0.023, 0.15, 24));
    scopeTubeGeo.rotateX(Math.PI / 2);
    const scopeTube = new THREE.Mesh(scopeTubeGeo, materials.gunmetal);
    scopeGroup.add(scopeTube);

    // Objective bell & ocular bell (LatheGeometry for smooth machined flare)
    const bellPts = [
      new THREE.Vector2(0.023, 0),
      new THREE.Vector2(0.029, 0.025),
      new THREE.Vector2(0.029, 0.055),
      new THREE.Vector2(0.025, 0.055),
      new THREE.Vector2(0.025, 0.026),
      new THREE.Vector2(0.021, 0),
    ];
    const objBellGeo = this.trackGeo(new THREE.LatheGeometry(bellPts, 24));
    objBellGeo.rotateX(-Math.PI / 2);
    const objBell = new THREE.Mesh(objBellGeo, materials.gunmetal);
    objBell.position.z = -0.072;
    scopeGroup.add(objBell);

    const ocularGeo = this.trackGeo(new THREE.CylinderGeometry(0.027, 0.024, 0.042, 24));
    ocularGeo.rotateX(Math.PI / 2);
    const ocular = new THREE.Mesh(ocularGeo, materials.gunPolymer);
    ocular.position.z = 0.085;
    scopeGroup.add(ocular);

    // Windage & Elevation Turrets
    const turretGeo = this.trackGeo(new THREE.CylinderGeometry(0.009, 0.009, 0.014, 14));
    const topTurret = new THREE.Mesh(turretGeo, materials.gunAccent);
    topTurret.position.set(0, 0.027, 0);
    scopeGroup.add(topTurret);

    const sideTurret = new THREE.Mesh(turretGeo, materials.gunAccent);
    sideTurret.rotation.z = Math.PI / 2;
    sideTurret.position.set(0.027, 0, 0);
    scopeGroup.add(sideTurret);

    // Front & Rear Optical Glass Lenses
    const lensGeo = this.trackGeo(new THREE.CircleGeometry(0.023, 24));
    const rearLens = new THREE.Mesh(lensGeo, materials.scopeGlass);
    rearLens.position.z = 0.105;
    rearLens.renderOrder = 5;
    scopeGroup.add(rearLens);

    const frontLens = new THREE.Mesh(lensGeo, materials.scopeGlass);
    frontLens.position.z = -0.12;
    frontLens.rotation.y = Math.PI;
    frontLens.renderOrder = 5;
    scopeGroup.add(frontLens);

    // Illuminated Red Holographic Reticle Ring inside Scope
    const reticleRingGeo = this.trackGeo(new THREE.RingGeometry(0.0085, 0.01, 24));
    const reticleRing = new THREE.Mesh(reticleRingGeo, materials.scopeReticle);
    reticleRing.position.z = 0.05;
    reticleRing.renderOrder = 4;
    scopeGroup.add(reticleRing);

    const reticleDotGeo = this.trackGeo(new THREE.CircleGeometry(0.0018, 12));
    const reticleDot = new THREE.Mesh(reticleDotGeo, materials.scopeReticle);
    reticleDot.position.z = 0.05;
    reticleDot.renderOrder = 4;
    scopeGroup.add(reticleDot);

    rifle.add(scopeGroup);

    // Muzzle Anchor positioned right at muzzle brake exit
    this.muzzleAnchor.position.set(0, 0.014, -0.7);
    rifle.add(this.muzzleAnchor);

    this.gunPivot.add(rifle);
    return bolt;
  }

  private buildMuzzleFlash(): void {
    const flashMat = new THREE.MeshBasicMaterial({
      color: 0xffc864,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.materialsToDispose.push(flashMat);

    // Multi-petal star flash planes
    const bladeGeo = this.trackGeo(new THREE.PlaneGeometry(0.24, 0.08));
    for (let i = 0; i < 3; i++) {
      const blade = new THREE.Mesh(bladeGeo, flashMat);
      blade.rotation.z = (i * Math.PI) / 3;
      blade.position.z = -0.08;
      this.muzzleFlashGroup.add(blade);
    }

    const coreGeo = this.trackGeo(new THREE.SphereGeometry(0.04, 10, 10));
    const core = new THREE.Mesh(coreGeo, flashMat);
    core.scale.set(1, 1, 2.1);
    core.position.z = -0.05;
    this.muzzleFlashGroup.add(core);

    this.muzzleFlashGroup.visible = false;
    this.muzzleAnchor.add(this.muzzleFlashGroup);
  }

  private buildShellPool(materials: MaterialLibrary, scene: THREE.Scene): void {
    const shellGeo = this.trackGeo(new THREE.CylinderGeometry(0.0055, 0.0055, 0.028, 8));
    shellGeo.rotateZ(Math.PI / 2);
    for (let i = 0; i < 16; i++) {
      const mesh = new THREE.Mesh(shellGeo, materials.gunAccent);
      mesh.visible = false;
      scene.add(mesh);
      this.shells.push({
        mesh,
        vel: new THREE.Vector3(),
        rotVel: new THREE.Vector3(),
        life: 0,
        active: false,
      });
    }
  }

  public triggerFire(camera: THREE.Camera): void {
    this.recoilZ = Math.min(0.075, this.recoilZ + 0.048);
    this.recoilPitch = Math.min(0.11, this.recoilPitch + 0.055);
    this.recoilRoll = (Math.random() - 0.5) * 0.05;
    this.boltKick = 0.055;
    this.flashTimer = 0.045;

    this.muzzleFlashGroup.visible = true;
    this.muzzleFlashGroup.rotation.z = Math.random() * Math.PI * 2;
    const s = 0.85 + Math.random() * 0.45;
    this.muzzleFlashGroup.scale.setScalar(s);

    this.muzzleLight.position.copy(this.muzzleAnchor.position);
    this.muzzleLight.intensity = 6.5;

    // Eject spinning brass casing into world space
    const slot = this.shells.find((c) => !c.active) ?? this.shells[0];
    slot.active = true;
    slot.life = 1.1;
    slot.mesh.visible = true;

    const worldOrigin = new THREE.Vector3(0.04, 0.02, -0.02);
    this.gunPivot.localToWorld(worldOrigin);
    slot.mesh.position.copy(worldOrigin);
    slot.mesh.quaternion.copy(camera.quaternion);

    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    const back = new THREE.Vector3(0, 0, 1).applyQuaternion(camera.quaternion);

    slot.vel
      .copy(right)
      .multiplyScalar(2.4 + Math.random() * 0.9)
      .addScaledVector(up, 1.8 + Math.random() * 0.6)
      .addScaledVector(back, 0.5);
    slot.rotVel.set(16 + Math.random() * 10, 12 + Math.random() * 8, 22);
  }

  public update(
    dt: number,
    isAds: boolean,
    moveSpeedRatio: number,
    isGrounded: boolean,
    reloadProgress: number // 0 = not reloading, 0..1 = reloading
  ): void {
    // Smooth ADS blend
    const targetAds = isAds && reloadProgress <= 0 ? 1 : 0;
    this.adsBlend = THREE.MathUtils.damp(this.adsBlend, targetAds, 14, dt);

    // Recoil & bolt recovery
    this.recoilZ = THREE.MathUtils.damp(this.recoilZ, 0, 16, dt);
    this.recoilPitch = THREE.MathUtils.damp(this.recoilPitch, 0, 14, dt);
    this.recoilRoll = THREE.MathUtils.damp(this.recoilRoll, 0, 16, dt);
    this.boltKick = THREE.MathUtils.damp(this.boltKick, 0, 26, dt);
    this.chargingHandle.position.z = -0.01 + this.boltKick;

    // Muzzle flash fade
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) {
        this.muzzleFlashGroup.visible = false;
        this.muzzleLight.intensity = 0;
      }
    }

    // Idle breathing + movement bob
    const bobAmp = (isGrounded ? 0.0022 + moveSpeedRatio * 0.011 : 0.0015) * (1 - this.adsBlend * 0.82);
    this.bobPhase += dt * (2.2 + moveSpeedRatio * 8.4);
    const bobX = Math.cos(this.bobPhase * 0.5) * bobAmp;
    const bobY = Math.abs(Math.sin(this.bobPhase)) * bobAmp * 1.15;

    // Reload tilt + magazine drop/insert animation
    let reloadTiltZ = 0;
    let reloadDropY = 0;
    let magOffsetY = 0;
    if (reloadProgress > 0) {
      const env = Math.sin(reloadProgress * Math.PI);
      reloadTiltZ = 0.58 * env;
      reloadDropY = -0.055 * env;
      if (reloadProgress < 0.45) {
        magOffsetY = -0.22 * (reloadProgress / 0.45);
      } else if (reloadProgress < 0.78) {
        magOffsetY = -0.22 * (1 - (reloadProgress - 0.45) / 0.33);
      } else {
        magOffsetY = 0;
      }
    }
    this.magazineGroup.position.y = magOffsetY;

    // Interpolate base position
    const bx = THREE.MathUtils.lerp(this.hipPos.x, this.adsPos.x, this.adsBlend);
    const by = THREE.MathUtils.lerp(this.hipPos.y, this.adsPos.y, this.adsBlend);
    const bz = THREE.MathUtils.lerp(this.hipPos.z, this.adsPos.z, this.adsBlend);

    this.gunPivot.position.set(
      bx + bobX,
      by - bobY + reloadDropY,
      bz + this.recoilZ * (1 - this.adsBlend * 0.35)
    );
    this.gunPivot.rotation.set(
      this.recoilPitch * (1 - this.adsBlend * 0.4),
      0,
      this.recoilRoll + reloadTiltZ
    );

    // Update ejected brass casings
    for (const s of this.shells) {
      if (!s.active) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }
      s.vel.y -= 9.8 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.rotation.x += s.rotVel.x * dt;
      s.mesh.rotation.y += s.rotVel.y * dt;
      s.mesh.rotation.z += s.rotVel.z * dt;
    }
  }

  public getAdsBlend(): number {
    return this.adsBlend;
  }

  public dispose(): void {
    this.shells.forEach((s) => s.mesh.parent?.remove(s.mesh));
    this.geometriesToDispose.forEach((g) => g.dispose());
    this.materialsToDispose.forEach((m) => m.dispose());
  }
}
