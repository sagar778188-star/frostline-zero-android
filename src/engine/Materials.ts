import * as THREE from 'three';
import { AssetRegistry } from './AssetRegistry';
import {
  generateBarkTextures,
  generateConcreteTextures,
  generateGunmetalTextures,
  generateRockTextures,
  generateSnowTextures,
  generateWinterCamoTextures,
  ProceduralTextureSet,
} from './ProceduralTextures';

export interface HeightFogUniforms {
  uHeightFogColor: { value: THREE.Color };
  uHeightFogNear: { value: number };
  uHeightFogDensity: { value: number };
  uHeightFogBaseY: { value: number };
  uHeightFogFalloff: { value: number };
}

export function createHeightFogUniforms(): HeightFogUniforms {
  return {
    // Warm golden-mist valley color matching horizon glow
    uHeightFogColor: { value: new THREE.Color(0xcfa786) },
    uHeightFogNear: { value: 14.0 },
    uHeightFogDensity: { value: 0.0175 },
    uHeightFogBaseY: { value: 2.0 },
    uHeightFogFalloff: { value: 0.052 },
  };
}

/**
 * Injects world-space height-based atmospheric valley fog into any Three.js PBR material
 * while preserving real-time shadows, directional lighting, and environment reflections.
 */
export function applyHeightFog(
  material: THREE.Material,
  fogUniforms: HeightFogUniforms,
  options?: { snowCap?: boolean; snowTint?: THREE.Color; snowThreshold?: number }
): void {
  const snowCap = Boolean(options?.snowCap);
  const snowTint = options?.snowTint ?? new THREE.Color(0xeef4fa);
  const snowThreshold = options?.snowThreshold ?? 0.45;
  const cacheKey = `hf_${snowCap ? 'snow' : 'plain'}_${snowThreshold.toFixed(2)}`;

  const prevCompile = material.onBeforeCompile;
  material.customProgramCacheKey = () => cacheKey;

  material.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile(shader, renderer);

    shader.uniforms.uHeightFogColor = fogUniforms.uHeightFogColor;
    shader.uniforms.uHeightFogNear = fogUniforms.uHeightFogNear;
    shader.uniforms.uHeightFogDensity = fogUniforms.uHeightFogDensity;
    shader.uniforms.uHeightFogBaseY = fogUniforms.uHeightFogBaseY;
    shader.uniforms.uHeightFogFalloff = fogUniforms.uHeightFogFalloff;
    if (snowCap) {
      shader.uniforms.uSnowCapColor = { value: snowTint };
      shader.uniforms.uSnowThreshold = { value: snowThreshold };
    }

    // Vertex shader: compute world position (supporting InstancedMesh) + optional world normal
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <fog_pars_vertex>',
        `#include <fog_pars_vertex>
        varying vec3 vHfWorldPos;
        ${snowCap ? 'varying vec3 vHfWorldNormal;' : ''}`
      )
      .replace(
        '#include <fog_vertex>',
        `#include <fog_vertex>
        vec4 hfLocalPos = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          hfLocalPos = instanceMatrix * hfLocalPos;
        #endif
        vec4 hfWorld = modelMatrix * hfLocalPos;
        vHfWorldPos = hfWorld.xyz;
        ${
          snowCap
            ? `vec3 hfNorm = objectNormal;
               #ifdef USE_INSTANCING
                 hfNorm = mat3( instanceMatrix ) * hfNorm;
               #endif
               vHfWorldNormal = normalize( mat3( modelMatrix ) * hfNorm );`
            : ''
        }`
      );

    // Fragment shader: snow accumulation on upward surfaces + height-attenuated exponential fog
    if (snowCap) {
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vHfWorldNormal;
          uniform vec3 uSnowCapColor;
          uniform float uSnowThreshold;`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float hfSnowMask = smoothstep( uSnowThreshold, uSnowThreshold + 0.28, vHfWorldNormal.y );
          diffuseColor.rgb = mix( diffuseColor.rgb, uSnowCapColor, hfSnowMask * 0.88 );`
        );
    }

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <fog_pars_fragment>',
        `#include <fog_pars_fragment>
        varying vec3 vHfWorldPos;
        uniform float uHeightFogNear;
        uniform float uHeightFogDensity;
        uniform float uHeightFogBaseY;
        uniform float uHeightFogFalloff;`
      )
      .replace(
        '#include <fog_fragment>',
        `#ifdef USE_FOG
          float hfDist = length( vHfWorldPos - cameraPosition );
          float hfEffDist = max( 0.0, hfDist - uHeightFogNear );
          float hfAlt = max( 0.0, vHfWorldPos.y - uHeightFogBaseY );
          float hfHeightFactor = exp( -hfAlt * uHeightFogFalloff );
          float hfCamFactor = exp( -max( 0.0, cameraPosition.y - uHeightFogBaseY ) * (uHeightFogFalloff * 0.35) );
          float hfDensity = uHeightFogDensity * mix( hfHeightFactor, hfCamFactor, 0.25 );
          float hfFactor = 1.0 - exp( -pow( hfEffDist * hfDensity, 1.35 ) );
          hfFactor = clamp( hfFactor, 0.0, 0.96 );
          gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, hfFactor );
        #endif`
      );
  };
}

export interface MaterialLibrary {
  textures: {
    snow: ProceduralTextureSet;
    rock: ProceduralTextureSet;
    bark: ProceduralTextureSet;
    gunmetal: ProceduralTextureSet;
    concrete: ProceduralTextureSet;
    camo: ProceduralTextureSet;
  };
  terrain: THREE.MeshPhysicalMaterial;
  mountainRock: THREE.MeshStandardMaterial;
  pineBark: THREE.MeshStandardMaterial;
  pineFoliage: THREE.MeshStandardMaterial;
  bunkerConcrete: THREE.MeshStandardMaterial;
  bunkerSteel: THREE.MeshStandardMaterial;
  gunmetal: THREE.MeshPhysicalMaterial;
  gunPolymer: THREE.MeshStandardMaterial;
  gunAccent: THREE.MeshStandardMaterial;
  scopeGlass: THREE.MeshPhysicalMaterial;
  scopeReticle: THREE.MeshBasicMaterial;
  enemyCamo: THREE.MeshStandardMaterial;
  enemyArmor: THREE.MeshStandardMaterial;
  enemyVisor: THREE.MeshPhysicalMaterial;
  dispose: () => void;
}

export function createMaterialLibrary(
  maxAnisotropy: number,
  isSoftwareGl: boolean,
  fogUniforms: HeightFogUniforms,
  assets?: AssetRegistry
): MaterialLibrary {
  const snowTex = generateSnowTextures(maxAnisotropy);
  const rockTex = generateRockTextures(maxAnisotropy);
  const barkTex = generateBarkTextures(maxAnisotropy);
  const gunTex = generateGunmetalTextures(maxAnisotropy);
  const concreteTex = generateConcreteTextures(maxAnisotropy);
  const camoTex = generateWinterCamoTextures(maxAnisotropy);

  // Allow external PBR texture overrides if provided in AssetRegistry
  const applyOverride = (key: string, target: ProceduralTextureSet) => {
    const ov = assets?.textureOverrides.get(key);
    if (!ov) return target;
    return {
      map: (ov.map as THREE.CanvasTexture) ?? target.map,
      normalMap: (ov.normalMap as THREE.CanvasTexture) ?? target.normalMap,
      roughnessMap: (ov.roughnessMap as THREE.CanvasTexture) ?? target.roughnessMap,
    };
  };

  const snow = applyOverride('snow', snowTex);
  const rock = applyOverride('rock', rockTex);
  const bark = applyOverride('bark', barkTex);
  const gunmetalSet = applyOverride('gunmetal', gunTex);
  const concrete = applyOverride('concrete', concreteTex);

  // Layered Snow Terrain (MeshPhysicalMaterial with subtle crystalline clearcoat & sheen)
  const terrain = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    map: snow.map,
    normalMap: snow.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: snow.roughnessMap,
    roughness: 0.78,
    metalness: 0.0,
    clearcoat: 0.22,
    clearcoatRoughness: 0.42,
    sheen: 0.35,
    sheenRoughness: 0.6,
    sheenColor: new THREE.Color(0xfff0d8),
  });
  applyHeightFog(terrain, fogUniforms);

  // Snow-capped Alpine Rock
  const mountainRock = new THREE.MeshStandardMaterial({
    color: 0x8f969f,
    map: rock.map,
    normalMap: rock.normalMap,
    normalScale: new THREE.Vector2(1.3, 1.3),
    roughnessMap: rock.roughnessMap,
    roughness: 0.9,
    metalness: 0.04,
  });
  applyHeightFog(mountainRock, fogUniforms, { snowCap: true, snowThreshold: 0.52 });

  // Pine Trunk Bark
  const pineBark = new THREE.MeshStandardMaterial({
    color: 0x8d6e5a,
    map: bark.map,
    normalMap: bark.normalMap,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughnessMap: bark.roughnessMap,
    roughness: 0.92,
    metalness: 0.0,
  });
  applyHeightFog(pineBark, fogUniforms);

  // Pine Foliage with snow accumulation on top of boughs
  const pineFoliage = new THREE.MeshStandardMaterial({
    color: 0x263f2c,
    normalMap: bark.normalMap,
    normalScale: new THREE.Vector2(0.35, 0.35),
    roughness: 0.86,
    metalness: 0.02,
  });
  applyHeightFog(pineFoliage, fogUniforms, { snowCap: true, snowThreshold: 0.36 });

  // Weathered Concrete Bunker with snow on roof/ledges
  const bunkerConcrete = new THREE.MeshStandardMaterial({
    color: 0xaab0b6,
    map: concrete.map,
    normalMap: concrete.normalMap,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughnessMap: concrete.roughnessMap,
    roughness: 0.88,
    metalness: 0.05,
  });
  applyHeightFog(bunkerConcrete, fogUniforms, { snowCap: true, snowThreshold: 0.62 });

  const bunkerSteel = new THREE.MeshStandardMaterial({
    color: 0x3b4248,
    map: gunmetalSet.map,
    normalMap: gunmetalSet.normalMap,
    roughnessMap: gunmetalSet.roughnessMap,
    roughness: 0.52,
    metalness: 0.78,
  });
  applyHeightFog(bunkerSteel, fogUniforms);

  // Brushed Gunmetal (First-Person Rifle)
  const gunmetal = new THREE.MeshPhysicalMaterial({
    color: 0x3a4048,
    map: gunmetalSet.map,
    normalMap: gunmetalSet.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: gunmetalSet.roughnessMap,
    roughness: 0.28,
    metalness: 0.92,
    anisotropy: 0.85,
    clearcoat: 0.14,
    clearcoatRoughness: 0.35,
  });

  // Stippled Matte Polymer (Handguard grip, magazine, buttstock)
  const gunPolymer = new THREE.MeshStandardMaterial({
    color: 0x1e2228,
    normalMap: concrete.normalMap,
    normalScale: new THREE.Vector2(0.28, 0.28),
    roughness: 0.78,
    metalness: 0.08,
  });

  // Brass / Titanium Tactical Accent (charging handle, bolt carrier, shell casing)
  const gunAccent = new THREE.MeshStandardMaterial({
    color: 0xb9965b,
    roughness: 0.26,
    metalness: 0.9,
  });

  // Scope Optical Glass
  const scopeGlass = new THREE.MeshPhysicalMaterial({
    color: 0x8ad8d0,
    metalness: 0.0,
    roughness: 0.04,
    transmission: isSoftwareGl ? 0 : 0.82,
    transparent: true,
    opacity: isSoftwareGl ? 0.28 : 0.96,
    ior: 1.52,
    thickness: 0.2,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    depthWrite: false,
  });

  const scopeReticle = new THREE.MeshBasicMaterial({
    color: 0xff3b30,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });

  // Enemy Tactical Winter Camo & Armor
  const enemyCamo = new THREE.MeshStandardMaterial({
    color: 0xd0d6dc,
    map: camoTex.map,
    normalMap: camoTex.normalMap,
    roughnessMap: camoTex.roughnessMap,
    roughness: 0.82,
    metalness: 0.05,
  });
  applyHeightFog(enemyCamo, fogUniforms);

  const enemyArmor = new THREE.MeshStandardMaterial({
    color: 0x2a3038,
    map: gunmetalSet.map,
    normalMap: gunmetalSet.normalMap,
    roughness: 0.54,
    metalness: 0.42,
  });
  applyHeightFog(enemyArmor, fogUniforms);

  const enemyVisor = new THREE.MeshPhysicalMaterial({
    color: 0xd97a36,
    roughness: 0.14,
    metalness: 0.88,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });
  applyHeightFog(enemyVisor, fogUniforms);

  const allMaterials = [
    terrain,
    mountainRock,
    pineBark,
    pineFoliage,
    bunkerConcrete,
    bunkerSteel,
    gunmetal,
    gunPolymer,
    gunAccent,
    scopeGlass,
    scopeReticle,
    enemyCamo,
    enemyArmor,
    enemyVisor,
  ];

  const allTextureSets = [snowTex, rockTex, barkTex, gunTex, concreteTex, camoTex];

  return {
    textures: {
      snow,
      rock,
      bark,
      gunmetal: gunmetalSet,
      concrete,
      camo: camoTex,
    },
    terrain,
    mountainRock,
    pineBark,
    pineFoliage,
    bunkerConcrete,
    bunkerSteel,
    gunmetal,
    gunPolymer,
    gunAccent,
    scopeGlass,
    scopeReticle,
    enemyCamo,
    enemyArmor,
    enemyVisor,
    dispose: () => {
      allMaterials.forEach((m) => m.dispose());
      allTextureSets.forEach((set) => {
        set.map.dispose();
        set.normalMap.dispose();
        set.roughnessMap.dispose();
      });
    },
  };
}
