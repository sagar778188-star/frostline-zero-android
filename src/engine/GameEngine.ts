import * as THREE from 'three';
import { AssetRegistry, DEFAULT_EXTERNAL_ASSETS } from './AssetRegistry';
import { AtmosphereRig, createAtmosphere } from './Atmosphere';
import { AudioEngine } from './AudioEngine';
import { EnemySoldier } from './EnemySoldier';
import { createHeightFogUniforms, createMaterialLibrary, MaterialLibrary } from './Materials';
import { createAlpineTerrain, groundHeightAt, PLAYABLE_RADIUS } from './Terrain';
import { WeaponViewModel } from './WeaponViewModel';
import { createWorldProps, WorldPropsResult } from './WorldProps';

export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';

export interface HudSnapshot {
  phase: GamePhase;
  health: number;
  maxHealth: number;
  ammo: number;
  magSize: number;
  reserveAmmo: number;
  isReloading: boolean;
  reloadProgress: number;
  isAds: boolean;
  wave: number;
  enemiesAlive: number;
  kills: number;
  bestWave: number;
  zoneRadius: number;
  outsideZone: boolean;
  hitmarkerType: 'none' | 'body' | 'head';
  damageFlash: number;
  waveBanner: string | null;
  muted: boolean;
  crosshairSpread: number;
}

export interface ControlInputState {
  moveX: number; // -1..1
  moveY: number; // -1..1 (+1 = forward)
  sprint: boolean;
  firing: boolean;
  ads: boolean;
}

interface BulletTracer {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  fromEnemy: boolean;
  life: number;
  whizzed: boolean;
  active: boolean;
}

interface ImpactParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  active: boolean;
}

const BEST_WAVE_KEY = 'frostline_zero_best_wave';

// Pre-allocated math helpers for zero-GC game loop
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _rayOrigin = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
const _tmpVec = new THREE.Vector3();
const _tmpVec2 = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');

export class GameEngine {
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly isSoftwareGl: boolean;

  private readonly assets = new AssetRegistry();
  private readonly audio: AudioEngine;
  private readonly materials: MaterialLibrary;
  private readonly atmosphere: AtmosphereRig;
  private readonly terrain: THREE.Mesh;
  private readonly worldProps: WorldPropsResult;
  private readonly weapon: WeaponViewModel;

  private readonly raycaster = new THREE.Raycaster();
  private readonly tracers: BulletTracer[] = [];
  private readonly impacts: ImpactParticle[] = [];
  private readonly enemies: EnemySoldier[] = [];
  private readonly clock = new THREE.Clock();

  private readonly onHudUpdate: (hud: HudSnapshot) => void;

  // Game state
  private phase: GamePhase = 'title';
  private health = 100;
  private readonly maxHealth = 100;
  private ammo = 30;
  private readonly magSize = 30;
  private reserveAmmo = 120;
  private reloadTimer = 0;
  private readonly reloadDuration = 1.45;
  private fireCooldown = 0;
  private wave = 1;
  private kills = 0;
  private bestWave = 1;
  private enemiesToSpawn = 0;
  private spawnTimer = 0;
  private nextEnemyId = 1;
  private zoneRadius = 66;
  private targetZoneRadius = 66;
  private zoneDamageTimer = 0;

  // Player kinematics
  private readonly playerPos = new THREE.Vector3(0, 2, 16);
  private playerVelY = 0;
  private isGrounded = true;
  private coyoteTimer = 0;
  private yaw = 0;
  private pitch = 0;
  private footstepTimer = 0;
  private cameraShake = 0;
  private hitstopTimer = 0;
  private hitmarkerTimer = 0;
  private hitmarkerType: 'none' | 'body' | 'head' = 'none';
  private damageFlash = 0;
  private waveBanner: string | null = null;
  private waveBannerTimer = 0;
  private distantExplosionTimer = 5.5;
  private hudSyncTimer = 0;

  // Inputs (desktop + mobile merged)
  private readonly keys = new Set<string>();
  private readonly touchInput: ControlInputState = {
    moveX: 0,
    moveY: 0,
    sprint: false,
    firing: false,
    ads: false,
  };
  private mouseFiring = false;
  private mouseAds = false;
  private jumpBuffered = false;

  // Loop & lifecycle
  private frameId = 0;
  private disposed = false;
  private titleElapsed = 0;
  private readonly disposableGeos: THREE.BufferGeometry[] = [];
  private readonly disposableMats: THREE.Material[] = [];

  constructor(container: HTMLElement, onHudUpdate: (hud: HudSnapshot) => void) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;

    try {
      const saved = localStorage.getItem(BEST_WAVE_KEY);
      if (saved) this.bestWave = Math.max(1, parseInt(saved, 10) || 1);
    } catch {
      // ignore storage errors in restricted webviews
    }

    // 1. Software WebGL detection (used strictly for render cost, never scene content)
    this.isSoftwareGl = (() => {
      const probeCanvas = document.createElement('canvas');
      const gl = probeCanvas.getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    // 2. WebGL Renderer with ACES Filmic Tone Mapping & SRGB
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    // 3. Scene & Camera
    this.scene = new THREE.Scene();
    const aspect = (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(72, aspect, 0.08, 520);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    // 4. Audio, Materials, Atmosphere, Terrain, Props & Weapon
    this.audio = new AudioEngine(this.assets);
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const fogUniforms = createHeightFogUniforms();
    this.materials = createMaterialLibrary(maxAniso, this.isSoftwareGl, fogUniforms, this.assets);
    this.atmosphere = createAtmosphere(this.scene, this.renderer, this.isSoftwareGl, fogUniforms);

    this.terrain = createAlpineTerrain(this.materials.terrain);
    this.scene.add(this.terrain);

    this.worldProps = createWorldProps(this.materials, this.assets);
    this.scene.add(this.worldProps.group);

    this.weapon = new WeaponViewModel(this.materials, this.scene, this.assets);
    this.camera.add(this.weapon.root);
    this.weapon.root.visible = false;

    this.buildTracerAndImpactPools();

    // Pre-warm shaders on hardware GPUs
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Optional external asset overrides hook
    void this.assets.preloadManifest(DEFAULT_EXTERNAL_ASSETS, maxAniso);

    this.bindEvents();
    this.emitHud();
    this.tick();
  }

  private buildTracerAndImpactPools(): void {
    const tracerGeo = new THREE.CylinderGeometry(0.015, 0.015, 1.35, 6);
    tracerGeo.rotateX(Math.PI / 2);
    const playerTracerMat = new THREE.MeshBasicMaterial({
      color: 0xffd27a,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const enemyTracerMat = new THREE.MeshBasicMaterial({
      color: 0xff5a36,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.disposableGeos.push(tracerGeo);
    this.disposableMats.push(playerTracerMat, enemyTracerMat);

    for (let i = 0; i < 36; i++) {
      const fromEnemy = i >= 16;
      const mesh = new THREE.Mesh(tracerGeo, fromEnemy ? enemyTracerMat : playerTracerMat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.tracers.push({
        mesh,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        fromEnemy,
        life: 0,
        whizzed: false,
        active: false,
      });
    }

    const impactGeo = new THREE.SphereGeometry(0.06, 6, 6);
    const impactMat = new THREE.MeshBasicMaterial({
      color: 0xf4f7fb,
      transparent: true,
      opacity: 0.85,
    });
    this.disposableGeos.push(impactGeo);
    this.disposableMats.push(impactMat);

    for (let i = 0; i < 36; i++) {
      const mesh = new THREE.Mesh(impactGeo, impactMat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.impacts.push({
        mesh,
        vel: new THREE.Vector3(),
        life: 0,
        active: false,
      });
    }
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
  }

  private handleResize = (): void => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    this.keys.add(e.code);
    if (this.phase === 'playing') {
      if (e.code === 'Space') {
        this.jumpBuffered = true;
      } else if (e.code === 'KeyR') {
        this.triggerReload();
      } else if (e.code === 'KeyQ') {
        this.mouseAds = !this.mouseAds;
      } else if (e.code === 'Escape' || e.code === 'KeyP') {
        this.pauseGame();
      }
    } else if (this.phase === 'paused' && (e.code === 'Escape' || e.code === 'KeyP')) {
      this.resumeGame();
    } else if (this.phase === 'title' && (e.code === 'Enter' || e.code === 'Space')) {
      this.startGame();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleWindowBlur = (): void => {
    this.keys.clear();
    this.mouseFiring = false;
    this.touchInput.firing = false;
    this.touchInput.moveX = 0;
    this.touchInput.moveY = 0;
  };

  private handlePointerLockChange = (): void => {
    // Only pause if pointer lock was explicitly exited by user on desktop
  };

  public requestDesktopPointerLock(): void {
    if (this.phase !== 'playing') return;
    const canvas = this.renderer.domElement;
    if (document.pointerLockElement !== canvas && canvas.requestPointerLock) {
      try {
        const res = canvas.requestPointerLock() as unknown as Promise<void> | undefined;
        if (res && typeof res.catch === 'function') {
          res.catch(() => {
            // Iframe or mobile browser may deny pointer lock; drag-aim handles it seamlessly
          });
        }
      } catch {
        // Fallback drag-aim remains active
      }
    }
  }

  public setTouchMove(x: number, y: number, sprint: boolean): void {
    this.touchInput.moveX = THREE.MathUtils.clamp(x, -1, 1);
    this.touchInput.moveY = THREE.MathUtils.clamp(y, -1, 1);
    this.touchInput.sprint = sprint;
  }

  public setTouchFiring(firing: boolean): void {
    this.touchInput.firing = firing;
  }

  public toggleTouchAds(): void {
    this.touchInput.ads = !this.touchInput.ads;
    this.emitHud();
  }

  public setMouseFiring(firing: boolean): void {
    this.mouseFiring = firing;
  }

  public setMouseAds(ads: boolean): void {
    this.mouseAds = ads;
  }

  public addAimDelta(dx: number, dy: number): void {
    if (this.phase !== 'playing') return;
    const adsScale = this.isAdsActive() ? 0.55 : 1.0;
    const sensitivity = 0.0028 * adsScale;
    this.yaw -= dx * sensitivity;
    this.pitch = THREE.MathUtils.clamp(
      this.pitch - dy * sensitivity,
      -Math.PI * 0.44,
      Math.PI * 0.44
    );
  }

  public triggerJump(): void {
    if (this.phase !== 'playing') return;
    this.jumpBuffered = true;
  }

  public triggerReload(): void {
    if (this.phase !== 'playing') return;
    if (this.reloadTimer > 0 || this.ammo >= this.magSize || this.reserveAmmo <= 0) return;
    this.reloadTimer = this.reloadDuration;
    this.touchInput.ads = false;
    this.mouseAds = false;
    this.audio.playReload();
    this.emitHud();
  }

  public toggleMute(): void {
    this.audio.init();
    this.audio.setMuted(!this.audio.isMuted());
    this.emitHud();
  }

  public startGame(): void {
    this.audio.init();
    this.clearEnemies();

    this.health = this.maxHealth;
    this.ammo = this.magSize;
    this.reserveAmmo = 120;
    this.reloadTimer = 0;
    this.fireCooldown = 0;
    this.wave = 1;
    this.kills = 0;
    this.zoneRadius = 66;
    this.targetZoneRadius = 64;
    this.damageFlash = 0;
    this.hitmarkerTimer = 0;
    this.touchInput.ads = false;
    this.mouseAds = false;
    this.touchInput.firing = false;
    this.mouseFiring = false;

    this.playerPos.set(0, groundHeightAt(0, 14), 14);
    this.playerVelY = 0;
    this.isGrounded = true;
    this.yaw = 0;
    this.pitch = 0.02;

    this.phase = 'playing';
    this.weapon.root.visible = true;
    this.beginWave(1);
    this.emitHud();
  }

  public pauseGame(): void {
    if (this.phase !== 'playing') return;
    this.phase = 'paused';
    this.keys.clear();
    this.mouseFiring = false;
    this.touchInput.firing = false;
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    this.emitHud();
  }

  public resumeGame(): void {
    if (this.phase !== 'paused') return;
    this.audio.init();
    this.phase = 'playing';
    this.clock.getDelta();
    this.emitHud();
  }

  private clearEnemies(): void {
    for (const e of this.enemies) {
      this.scene.remove(e.group);
      e.dispose();
    }
    this.enemies.length = 0;
  }

  private beginWave(waveNum: number): void {
    this.wave = waveNum;
    if (this.wave > this.bestWave) {
      this.bestWave = this.wave;
      try {
        localStorage.setItem(BEST_WAVE_KEY, String(this.bestWave));
      } catch {
        // ignore
      }
    }

    const totalForWave = 4 + waveNum * 2;
    this.enemiesToSpawn = totalForWave;
    this.spawnTimer = 0.6;
    this.targetZoneRadius = Math.max(26, 66 - (waveNum - 1) * 5.5);

    this.waveBanner = `WAVE ${waveNum} — HOSTILES CLOSING IN`;
    this.waveBannerTimer = 2.8;

    // Resupply between waves after wave 1
    if (waveNum > 1) {
      this.health = Math.min(this.maxHealth, this.health + 28);
      this.reserveAmmo = Math.min(180, this.reserveAmmo + 45);
      this.audio.playDistantExplosion((Math.random() - 0.5) * 1.4);
    }
  }

  private spawnEnemy(): void {
    const angle = Math.random() * Math.PI * 2;
    const minDist = Math.max(28, this.zoneRadius * 0.65);
    const maxDist = Math.min(PLAYABLE_RADIUS - 3, this.zoneRadius - 2);
    const dist = minDist + Math.random() * Math.max(4, maxDist - minDist);

    let sx = Math.cos(angle) * dist;
    let sz = Math.sin(angle) * dist;

    // Avoid spawning right on top of player
    if (Math.hypot(sx - this.playerPos.x, sz - this.playerPos.z) < 22) {
      sx = -sx;
      sz = -sz;
    }

    const spawnPos = new THREE.Vector3(sx, groundHeightAt(sx, sz), sz);
    const soldier = new EnemySoldier(
      this.nextEnemyId++,
      spawnPos,
      this.wave,
      this.materials,
      this.assets
    );
    this.scene.add(soldier.group);
    this.enemies.push(soldier);
  }

  private isAdsActive(): boolean {
    return (this.touchInput.ads || this.mouseAds) && this.reloadTimer <= 0;
  }

  private firePlayerWeapon(): void {
    if (this.ammo <= 0) {
      this.triggerReload();
      return;
    }

    this.ammo--;
    this.fireCooldown = 0.098;
    this.cameraShake = Math.min(0.025, this.cameraShake + 0.008);
    this.pitch = Math.min(Math.PI * 0.44, this.pitch + (this.isAdsActive() ? 0.006 : 0.011));
    this.yaw += (Math.random() - 0.5) * 0.005;

    this.weapon.triggerFire(this.camera);
    this.audio.playRifleShot(false, 0, 0);

    // Raycast from camera center with slight hip-fire spread
    const spread = this.isAdsActive() ? 0.0025 : 0.016;
    _rayOrigin.copy(this.camera.position);
    _rayDir.set(
      (Math.random() - 0.5) * spread,
      (Math.random() - 0.5) * spread,
      -1
    ).normalize().applyQuaternion(this.camera.quaternion);

    this.raycaster.set(_rayOrigin, _rayDir);
    this.raycaster.near = 0.3;
    this.raycaster.far = 160;

    // Check world cover blockers first
    const blockerHits = this.raycaster.intersectObjects(this.worldProps.raycastBlockers, true);
    let blockerDist = blockerHits.length > 0 ? blockerHits[0].distance : 160;

    // Collect living enemy hitboxes
    const hitTargets: THREE.Object3D[] = [];
    for (const e of this.enemies) {
      if (e.state !== 'DEAD') {
        hitTargets.push(...e.hitboxes);
      }
    }

    const enemyHits = this.raycaster.intersectObjects(hitTargets, false);
    let hitPoint = _rayOrigin.clone().addScaledVector(_rayDir, Math.min(blockerDist, 95));

    if (enemyHits.length > 0 && enemyHits[0].distance < blockerDist) {
      const hit = enemyHits[0];
      hitPoint = hit.point.clone();
      const { enemyId, hitZone } = hit.object.userData as {
        enemyId: number;
        hitZone: 'head' | 'body';
      };
      const target = this.enemies.find((e) => e.id === enemyId);
      if (target) {
        const isHead = hitZone === 'head';
        const dmg = isHead ? 68 : 30;
        const killed = target.applyDamage(dmg);
        this.hitmarkerType = isHead ? 'head' : 'body';
        this.hitmarkerTimer = 0.16;
        this.audio.playHitmarker(isHead);
        this.spawnImpactBurst(hitPoint, 5, isHead ? 0xff4433 : 0xdbe6f2);

        if (killed) {
          this.kills++;
          this.hitstopTimer = 0.032;
        }
      }
    } else if (blockerHits.length > 0) {
      hitPoint = blockerHits[0].point.clone();
      this.spawnImpactBurst(hitPoint, 4, 0xd8e3ee);
    } else {
      // Check terrain intersection by short ray step
      for (let d = 4; d < 110; d += 2.5) {
        _tmpVec.copy(_rayOrigin).addScaledVector(_rayDir, d);
        const gh = groundHeightAt(_tmpVec.x, _tmpVec.z);
        if (_tmpVec.y <= gh) {
          hitPoint.set(_tmpVec.x, gh + 0.04, _tmpVec.z);
          this.spawnImpactBurst(hitPoint, 4, 0xeef5fc);
          break;
        }
      }
    }

    // Spawn bright player bullet tracer from muzzle toward impact
    this.weapon.muzzleAnchor.getWorldPosition(_tmpVec);
    const tracerDir = hitPoint.sub(_tmpVec).normalize();
    this.spawnTracer(_tmpVec, tracerDir, 150, false);

    if (this.ammo === 0 && this.reserveAmmo > 0) {
      this.triggerReload();
    }
  }

  private spawnTracer(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    speed: number,
    fromEnemy: boolean
  ): void {
    const slot =
      this.tracers.find((t) => t.fromEnemy === fromEnemy && !t.active) ??
      this.tracers.find((t) => t.fromEnemy === fromEnemy);
    if (!slot) return;

    slot.active = true;
    slot.life = fromEnemy ? 1.4 : 0.45;
    slot.whizzed = false;
    slot.pos.copy(origin);
    slot.vel.copy(dir).multiplyScalar(speed);
    slot.mesh.position.copy(origin);
    _tmpVec2.copy(origin).add(dir);
    slot.mesh.lookAt(_tmpVec2);
    slot.mesh.visible = true;
  }

  private spawnImpactBurst(pos: THREE.Vector3, count: number, colorHex: number): void {
    for (let i = 0; i < count; i++) {
      const slot = this.impacts.find((p) => !p.active);
      if (!slot) break;
      slot.active = true;
      slot.life = 0.3 + Math.random() * 0.25;
      slot.mesh.position.copy(pos);
      (slot.mesh.material as THREE.MeshBasicMaterial).color.setHex(colorHex);
      slot.mesh.visible = true;
      slot.vel.set(
        (Math.random() - 0.5) * 4.5,
        1.8 + Math.random() * 3.5,
        (Math.random() - 0.5) * 4.5
      );
    }
  }

  private resolveHorizontalCollisions(): void {
    const r = 0.52;
    const py = this.playerPos.y;

    // 1. World boundary clamp
    const distCenter = Math.hypot(this.playerPos.x, this.playerPos.z);
    if (distCenter > PLAYABLE_RADIUS - 1.5) {
      const scale = (PLAYABLE_RADIUS - 1.5) / distCenter;
      this.playerPos.x *= scale;
      this.playerPos.z *= scale;
    }

    // 2. Tree trunks & alpine boulders
    for (const cyl of this.worldProps.collisionCylinders) {
      if (py > cyl.maxY) continue;
      const dx = this.playerPos.x - cyl.x;
      const dz = this.playerPos.z - cyl.z;
      const minD = cyl.radius + r;
      const dSq = dx * dx + dz * dz;
      if (dSq < minD * minD && dSq > 0.0001) {
        const d = Math.sqrt(dSq);
        const push = (minD - d) / d;
        this.playerPos.x += dx * push;
        this.playerPos.z += dz * push;
      }
    }

    // 3. Concrete bunker walls
    for (const box of this.worldProps.collisionBoxes) {
      if (py + 1.6 < box.minY || py > box.maxY) continue;
      const closestX = THREE.MathUtils.clamp(this.playerPos.x, box.minX, box.maxX);
      const closestZ = THREE.MathUtils.clamp(this.playerPos.z, box.minZ, box.maxZ);
      const dx = this.playerPos.x - closestX;
      const dz = this.playerPos.z - closestZ;
      const dSq = dx * dx + dz * dz;
      if (dSq < r * r) {
        if (dSq > 0.00001) {
          const d = Math.sqrt(dSq);
          const push = (r - d) / d;
          this.playerPos.x += dx * push;
          this.playerPos.z += dz * push;
        } else {
          // Inside AABB fallback: push out along nearest face
          const penLeft = Math.abs(this.playerPos.x - box.minX);
          const penRight = Math.abs(box.maxX - this.playerPos.x);
          const penBack = Math.abs(this.playerPos.z - box.minZ);
          const penFront = Math.abs(box.maxZ - this.playerPos.z);
          const minPen = Math.min(penLeft, penRight, penBack, penFront);
          if (minPen === penLeft) this.playerPos.x = box.minX - r;
          else if (minPen === penRight) this.playerPos.x = box.maxX + r;
          else if (minPen === penBack) this.playerPos.z = box.minZ - r;
          else this.playerPos.z = box.maxZ + r;
        }
      }
    }
  }

  private hasLineOfSightToPlayer(fromPos: THREE.Vector3): boolean {
    _rayOrigin.set(fromPos.x, fromPos.y + 1.45, fromPos.z);
    _tmpVec.set(this.playerPos.x, this.playerPos.y + 1.45, this.playerPos.z);
    _rayDir.copy(_tmpVec).sub(_rayOrigin);
    const dist = _rayDir.length();
    if (dist < 0.5) return true;
    _rayDir.divideScalar(dist);

    this.raycaster.set(_rayOrigin, _rayDir);
    this.raycaster.near = 0.4;
    this.raycaster.far = dist - 0.3;
    const hits = this.raycaster.intersectObjects(this.worldProps.raycastBlockers, true);
    return hits.length === 0;
  }

  private updatePlaying(dt: number, elapsed: number): void {
    // Hitstop micro-freeze on heavy eliminations
    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= dt;
      return;
    }

    // 1. Gather combined keyboard + mobile touch movement
    let moveX = this.touchInput.moveX;
    let moveY = this.touchInput.moveY;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveX -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveX += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveY += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveY -= 1;

    const moveMag = Math.hypot(moveX, moveY);
    if (moveMag > 1) {
      moveX /= moveMag;
      moveY /= moveMag;
    }

    const adsActive = this.isAdsActive();
    const wantsSprint =
      !adsActive && (this.touchInput.sprint || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) && moveY > 0.35;
    const speed = adsActive ? 3.5 : wantsSprint ? 8.6 : 5.8;

    _forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    _right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    this.playerPos.addScaledVector(_forward, moveY * speed * dt);
    this.playerPos.addScaledVector(_right, moveX * speed * dt);
    this.resolveHorizontalCollisions();

    // 2. Vertical gravity, coyote time, & jump
    const groundY = groundHeightAt(this.playerPos.x, this.playerPos.z);
    if (this.isGrounded) {
      this.coyoteTimer = 0.12;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }

    if (this.jumpBuffered) {
      this.jumpBuffered = false;
      if (this.coyoteTimer > 0) {
        this.playerVelY = 7.6;
        this.isGrounded = false;
        this.coyoteTimer = 0;
        this.audio.playSnowFootstep(true);
      }
    }

    this.playerVelY -= 21.0 * dt;
    this.playerPos.y += this.playerVelY * dt;
    if (this.playerPos.y <= groundY) {
      if (!this.isGrounded && this.playerVelY < -4) {
        this.audio.playSnowFootstep(true);
      }
      this.playerPos.y = groundY;
      this.playerVelY = 0;
      this.isGrounded = true;
    } else if (this.playerPos.y > groundY + 0.08) {
      this.isGrounded = false;
    }

    // 3. Snow footsteps cadence
    const actualMoveRatio = Math.min(1, moveMag) * (wantsSprint ? 1.2 : 1.0);
    if (this.isGrounded && actualMoveRatio > 0.2) {
      this.footstepTimer -= dt * (wantsSprint ? 1.45 : 1.0);
      if (this.footstepTimer <= 0) {
        this.footstepTimer = 0.42;
        this.audio.playSnowFootstep(wantsSprint);
      }
    } else {
      this.footstepTimer = 0.08;
    }

    // 4. Reload & Weapon Firing
    if (this.reloadTimer > 0) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.reloadTimer = 0;
        const needed = this.magSize - this.ammo;
        const take = Math.min(needed, this.reserveAmmo);
        this.ammo += take;
        this.reserveAmmo -= take;
      }
    }

    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    const wantsFire = this.touchInput.firing || this.mouseFiring;
    if (wantsFire && this.fireCooldown <= 0 && this.reloadTimer <= 0) {
      this.firePlayerWeapon();
    }

    // 5. Camera Position, Shake, & ADS FOV Zoom
    this.cameraShake = THREE.MathUtils.damp(this.cameraShake, 0, 14, dt);
    const shakeX = (Math.random() - 0.5) * this.cameraShake;
    const shakeY = (Math.random() - 0.5) * this.cameraShake;

    this.camera.position.set(
      this.playerPos.x + shakeX,
      this.playerPos.y + 1.66 + shakeY,
      this.playerPos.z
    );
    _euler.set(this.pitch, this.yaw, 0, 'YXZ');
    this.camera.quaternion.setFromEuler(_euler);

    const targetFov = adsActive ? 44 : wantsSprint ? 77 : 72;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 14, dt);
      this.camera.updateProjectionMatrix();
    }

    const reloadProg =
      this.reloadTimer > 0 ? 1 - this.reloadTimer / this.reloadDuration : 0;
    this.weapon.update(dt, adsActive, actualMoveRatio, this.isGrounded, reloadProg);

    // 6. Shrinking Battle Royale Zone
    this.zoneRadius = THREE.MathUtils.damp(this.zoneRadius, this.targetZoneRadius, 0.35, dt);
    const playerDistCenter = Math.hypot(this.playerPos.x, this.playerPos.z);
    if (playerDistCenter > this.zoneRadius) {
      this.zoneDamageTimer -= dt;
      if (this.zoneDamageTimer <= 0) {
        this.zoneDamageTimer = 0.85;
        this.applyPlayerDamage(5);
      }
    }

    // 7. Wave Spawning & Enemy AI
    if (this.enemiesToSpawn > 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0 && this.enemies.length < 10) {
        this.spawnEnemy();
        this.enemiesToSpawn--;
        this.spawnTimer = Math.max(0.7, 2.0 - this.wave * 0.12);
      }
    } else if (this.enemies.every((e) => e.state === 'DEAD')) {
      this.beginWave(this.wave + 1);
    }

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const enemy = this.enemies[i];
      const los =
        enemy.state !== 'DEAD' && this.hasLineOfSightToPlayer(enemy.group.position);

      const aliveInScene = enemy.update(
        dt,
        this.playerPos,
        this.zoneRadius,
        this.worldProps.coverSpots,
        los,
        (fireEvt) => {
          this.spawnTracer(fireEvt.origin, fireEvt.direction, 68, true);

          // Spatial stereo pan for enemy gunshot
          _tmpVec.copy(fireEvt.enemyPos).sub(this.playerPos);
          const dist = _tmpVec.length();
          _right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
          const pan = _tmpVec.normalize().dot(_right);
          this.audio.playRifleShot(true, pan, dist);
        }
      );

      if (!aliveInScene) {
        this.scene.remove(enemy.group);
        enemy.dispose();
        this.enemies.splice(i, 1);
      }
    }

    // 8. Update Tracers & Enemy Projectile Hit / Bullet Whiz
    this.updateTracersAndImpacts(dt);

    // 9. Atmospheric Distant Explosions & Wind
    this.audio.updateWind(elapsed);
    this.distantExplosionTimer -= dt;
    if (this.distantExplosionTimer <= 0) {
      this.distantExplosionTimer = 9 + Math.random() * 11;
      this.audio.playDistantExplosion((Math.random() - 0.5) * 1.6);
    }

    // 10. Feedback Timers
    if (this.hitmarkerTimer > 0) {
      this.hitmarkerTimer -= dt;
      if (this.hitmarkerTimer <= 0) this.hitmarkerType = 'none';
    }
    this.damageFlash = THREE.MathUtils.damp(this.damageFlash, 0, 7, dt);
    if (this.waveBannerTimer > 0) {
      this.waveBannerTimer -= dt;
      if (this.waveBannerTimer <= 0) this.waveBanner = null;
    }
  }

  private updateTracersAndImpacts(dt: number): void {
    const playerEyeY = this.playerPos.y + 1.42;

    for (const tr of this.tracers) {
      if (!tr.active) continue;
      tr.life -= dt;
      if (tr.life <= 0) {
        tr.active = false;
        tr.mesh.visible = false;
        continue;
      }

      const prevX = tr.pos.x;
      const prevY = tr.pos.y;
      const prevZ = tr.pos.z;
      tr.pos.addScaledVector(tr.vel, dt);
      tr.mesh.position.copy(tr.pos);

      // Terrain floor check
      if (tr.pos.y <= groundHeightAt(tr.pos.x, tr.pos.z)) {
        tr.active = false;
        tr.mesh.visible = false;
        continue;
      }

      if (tr.fromEnemy) {
        // Distance to player torso/head segment
        const dx = tr.pos.x - this.playerPos.x;
        const dy = tr.pos.y - playerEyeY;
        const dz = tr.pos.z - this.playerPos.z;
        const distSq = dx * dx + dy * dy + dz * dz;

        if (distSq < 0.42 * 0.42) {
          tr.active = false;
          tr.mesh.visible = false;
          this.applyPlayerDamage(7 + Math.min(6, this.wave));
          continue;
        }

        if (!tr.whizzed && distSq < 2.6 * 2.6) {
          tr.whizzed = true;
          _right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
          const pan = _tmpVec.set(dx, 0, dz).normalize().dot(_right);
          this.audio.playBulletWhiz(pan);
        }

        // Stop enemy bullets on bunkers/boulders
        for (const box of this.worldProps.collisionBoxes) {
          if (
            tr.pos.x >= box.minX &&
            tr.pos.x <= box.maxX &&
            tr.pos.y >= box.minY &&
            tr.pos.y <= box.maxY &&
            tr.pos.z >= box.minZ &&
            tr.pos.z <= box.maxZ
          ) {
            tr.active = false;
            tr.mesh.visible = false;
            this.spawnImpactBurst(tr.pos, 3, 0xd8e0ea);
            break;
          }
        }
        // Also check step midpoint against ground
        if (tr.active && (prevY + tr.pos.y) * 0.5 < groundHeightAt((prevX + tr.pos.x) * 0.5, (prevZ + tr.pos.z) * 0.5)) {
          tr.active = false;
          tr.mesh.visible = false;
        }
      }
    }

    for (const p of this.impacts) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      p.vel.y -= 9.8 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
    }
  }

  private applyPlayerDamage(amount: number): void {
    if (this.phase !== 'playing') return;
    this.health = Math.max(0, this.health - amount);
    this.damageFlash = 1.0;
    this.cameraShake = Math.min(0.055, this.cameraShake + 0.032);
    this.audio.playPlayerHit();

    if (this.health <= 0) {
      this.phase = 'gameover';
      this.weapon.root.visible = false;
      this.keys.clear();
      this.mouseFiring = false;
      this.touchInput.firing = false;
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
    }
    this.emitHud();
  }

  private updateTitleCamera(dt: number): void {
    this.titleElapsed += dt;
    const angle = this.titleElapsed * 0.075;
    const radius = 34;
    const cx = Math.cos(angle) * radius;
    const cz = Math.sin(angle) * radius;
    const cy = groundHeightAt(cx, cz) + 8.5;

    this.camera.position.set(cx, cy, cz);
    this.camera.lookAt(0, groundHeightAt(0, -10) + 3.5, -10);
    this.atmosphere.update(dt, this.titleElapsed, this.camera.position, 66);
  }

  private emitHud(): void {
    const aliveCount =
      this.enemiesToSpawn + this.enemies.filter((e) => e.state !== 'DEAD').length;
    const distFromCenter = Math.hypot(this.playerPos.x, this.playerPos.z);

    let spread = this.isAdsActive() ? 0 : 10;
    if (!this.isAdsActive()) {
      const moveAmt = Math.hypot(this.touchInput.moveX, this.touchInput.moveY);
      spread += moveAmt * 10 + (this.fireCooldown > 0 ? 12 : 0);
    }

    this.onHudUpdate({
      phase: this.phase,
      health: Math.ceil(this.health),
      maxHealth: this.maxHealth,
      ammo: this.ammo,
      magSize: this.magSize,
      reserveAmmo: this.reserveAmmo,
      isReloading: this.reloadTimer > 0,
      reloadProgress:
        this.reloadTimer > 0 ? 1 - this.reloadTimer / this.reloadDuration : 0,
      isAds: this.isAdsActive(),
      wave: this.wave,
      enemiesAlive: aliveCount,
      kills: this.kills,
      bestWave: this.bestWave,
      zoneRadius: Math.round(this.zoneRadius),
      outsideZone: distFromCenter > this.zoneRadius,
      hitmarkerType: this.hitmarkerType,
      damageFlash: this.damageFlash,
      waveBanner: this.waveBanner,
      muted: this.audio.isMuted(),
      crosshairSpread: spread,
    });
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;
    const rawDt = this.clock.getDelta();
    const dt = Math.min(rawDt, 0.05);
    const elapsed = this.clock.elapsedTime;

    if (this.phase === 'title') {
      this.updateTitleCamera(dt);
    } else if (this.phase === 'playing') {
      this.updatePlaying(dt, elapsed);
      this.atmosphere.update(dt, elapsed, this.playerPos, this.zoneRadius);
      this.hudSyncTimer += dt;
      if (this.hudSyncTimer >= 0.05) {
        this.hudSyncTimer = 0;
        this.emitHud();
      }
    } else {
      // Paused or Game Over: gentle snow drift only
      this.atmosphere.update(dt * 0.25, elapsed, this.playerPos, this.zoneRadius);
    }

    this.renderer.render(this.scene, this.camera);

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);

    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock?.();
    }

    this.clearEnemies();
    this.weapon.dispose();
    this.worldProps.dispose();
    this.terrain.geometry.dispose();
    this.atmosphere.dispose();
    this.materials.dispose();
    this.assets.dispose();
    this.audio.dispose();
    this.disposableGeos.forEach((g) => g.dispose());
    this.disposableMats.forEach((m) => m.dispose());
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
