import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/**
 * External Asset Swap Hooks
 * -------------------------
 * All models, PBR textures, and audio effects run 100% procedurally out of the box
 * with zero external dependencies. When you are ready to drop in custom .glb models,
 * PBR texture maps, or .mp3/.wav audio files, register their URLs here or call
 * `AssetRegistry.loadExternalAssets(...)` at startup.
 */

export interface ExternalPBRTextureSet {
  mapUrl?: string;
  normalMapUrl?: string;
  roughnessMapUrl?: string;
  metalnessMapUrl?: string;
}

export interface ExternalAssetManifest {
  models?: {
    assaultRifleGlb?: string;
    enemySoldierGlb?: string;
    pineTreeGlb?: string;
    bunkerGlb?: string;
  };
  textures?: {
    snow?: ExternalPBRTextureSet;
    rock?: ExternalPBRTextureSet;
    bark?: ExternalPBRTextureSet;
    gunmetal?: ExternalPBRTextureSet;
    concrete?: ExternalPBRTextureSet;
  };
  audio?: {
    rifleShot?: string;
    bulletWhiz?: string;
    explosion?: string;
    snowStep?: string;
    wind?: string;
    reload?: string;
  };
}

export interface LoadedPBRMaps {
  map?: THREE.Texture;
  normalMap?: THREE.Texture;
  roughnessMap?: THREE.Texture;
  metalnessMap?: THREE.Texture;
}

export class AssetRegistry {
  public readonly gltfLoader = new GLTFLoader();
  public readonly textureLoader = new THREE.TextureLoader();

  public readonly models = new Map<string, THREE.Group>();
  public readonly textureOverrides = new Map<string, LoadedPBRMaps>();
  public readonly audioOverrides = new Map<string, AudioBuffer>();

  public async preloadManifest(
    manifest: ExternalAssetManifest,
    maxAnisotropy = 4,
    audioCtx?: AudioContext
  ): Promise<void> {
    const tasks: Promise<unknown>[] = [];

    if (manifest.models) {
      for (const [key, url] of Object.entries(manifest.models)) {
        if (!url) continue;
        tasks.push(
          this.loadGLB(key, url).catch((err) => {
            console.warn(`[AssetRegistry] Fallback to procedural model for "${key}":`, err);
          })
        );
      }
    }

    if (manifest.textures) {
      for (const [key, set] of Object.entries(manifest.textures)) {
        if (!set) continue;
        tasks.push(
          this.loadPBRTextureSet(key, set, maxAnisotropy).catch((err) => {
            console.warn(`[AssetRegistry] Fallback to procedural textures for "${key}":`, err);
          })
        );
      }
    }

    if (manifest.audio && audioCtx) {
      for (const [key, url] of Object.entries(manifest.audio)) {
        if (!url) continue;
        tasks.push(
          this.loadAudioClip(key, url, audioCtx).catch((err) => {
            console.warn(`[AssetRegistry] Fallback to Web Audio synth for "${key}":`, err);
          })
        );
      }
    }

    await Promise.all(tasks);
  }

  public async loadGLB(key: string, url: string): Promise<THREE.Group> {
    const gltf = await this.gltfLoader.loadAsync(url);
    gltf.scene.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
    this.models.set(key, gltf.scene);
    return gltf.scene;
  }

  public getModelClone(key: string): THREE.Group | null {
    const cached = this.models.get(key);
    return cached ? cached.clone(true) : null;
  }

  public async loadPBRTextureSet(
    key: string,
    set: ExternalPBRTextureSet,
    maxAnisotropy = 4
  ): Promise<LoadedPBRMaps> {
    const result: LoadedPBRMaps = {};
    const loadTex = async (url: string, isColor: boolean) => {
      const tex = await this.textureLoader.loadAsync(url);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = maxAnisotropy;
      tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      return tex;
    };

    if (set.mapUrl) result.map = await loadTex(set.mapUrl, true);
    if (set.normalMapUrl) result.normalMap = await loadTex(set.normalMapUrl, false);
    if (set.roughnessMapUrl) result.roughnessMap = await loadTex(set.roughnessMapUrl, false);
    if (set.metalnessMapUrl) result.metalnessMap = await loadTex(set.metalnessMapUrl, false);

    this.textureOverrides.set(key, result);
    return result;
  }

  public async loadAudioClip(
    key: string,
    url: string,
    audioCtx: AudioContext
  ): Promise<AudioBuffer> {
    const res = await fetch(url);
    const buffer = await res.arrayBuffer();
    const decoded = await audioCtx.decodeAudioData(buffer);
    this.audioOverrides.set(key, decoded);
    return decoded;
  }

  public dispose(): void {
    this.textureOverrides.forEach((maps) => {
      maps.map?.dispose();
      maps.normalMap?.dispose();
      maps.roughnessMap?.dispose();
      maps.metalnessMap?.dispose();
    });
    this.textureOverrides.clear();
    this.models.clear();
    this.audioOverrides.clear();
  }
}

/**
 * Default empty manifest — populate URLs here to override any procedural asset
 * with external .glb, PBR textures, or .mp3/.wav audio files.
 */
export const DEFAULT_EXTERNAL_ASSETS: ExternalAssetManifest = {
  models: {},
  textures: {},
  audio: {},
};
