import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { HeightFogUniforms } from './Materials';

export interface AtmosphereRig {
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  skyMesh: THREE.Mesh;
  zoneRing: THREE.Mesh;
  snowPoints: THREE.Points;
  update: (dt: number, elapsed: number, playerPos: THREE.Vector3, zoneRadius: number) => void;
  dispose: () => void;
}

export function createAtmosphere(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean,
  fogUniforms: HeightFogUniforms
): AtmosphereRig {
  // 1. Studio + Outdoor Environment Map via PMREMGenerator (required for metallic gunmetal & glass)
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const envRT = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.72;
  pmremGenerator.dispose();

  // Baseline exponential fog as safety fallback + uniform sync
  scene.fog = new THREE.FogExp2(0xcfa786, 0.0085);
  scene.background = new THREE.Color(0xcfa786);

  // 2. Low-angle Golden Hour Sunlight
  const sunDirection = new THREE.Vector3(-0.62, 0.25, -0.74).normalize();
  const sunLight = new THREE.DirectionalLight(0xffb46e, 2.85);
  sunLight.position.copy(sunDirection).multiplyScalar(140);
  sunLight.castShadow = !isSoftwareGl;
  if (!isSoftwareGl) {
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    const d = 68;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.camera.near = 10;
    sunLight.shadow.camera.far = 260;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.03;
    sunLight.shadow.radius = 2.5;
  }
  scene.add(sunLight);
  scene.add(sunLight.target);

  // 3. Cool Alpine Sky / Snow Shadow Bounce Hemisphere Light
  const hemiLight = new THREE.HemisphereLight(0x8bb8e8, 0x4b5668, 0.95);
  hemiLight.position.set(0, 60, 0);
  scene.add(hemiLight);

  // 4. Procedural Golden Hour Sky Dome
  const skyGeo = new THREE.SphereGeometry(430, 32, 24);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: { value: sunDirection.clone() },
      uFogColor: { value: new THREE.Vector3(0.812, 0.655, 0.525) },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4( position, 1.0 );
        vWorldDir = normalize( position );
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      varying vec3 vWorldDir;
      uniform vec3 uSunDir;
      uniform vec3 uFogColor;
      void main() {
        vec3 dir = normalize( vWorldDir );
        float h = clamp( dir.y, -0.2, 1.0 );

        vec3 horizonGold = vec3( 0.93, 0.68, 0.45 );
        vec3 midRose     = vec3( 0.56, 0.48, 0.59 );
        vec3 zenithBlue  = vec3( 0.14, 0.24, 0.39 );

        vec3 sky = mix( horizonGold, midRose, smoothstep( 0.0, 0.26, max( 0.0, h ) ) );
        sky = mix( sky, zenithBlue, smoothstep( 0.22, 0.78, max( 0.0, h ) ) );

        // Sun disc & golden atmospheric scattering corona
        float sunDot = max( 0.0, dot( dir, normalize( uSunDir ) ) );
        sky += vec3( 1.0, 0.62, 0.26 ) * pow( sunDot, 10.0 ) * 0.48;
        sky += vec3( 1.0, 0.85, 0.58 ) * pow( sunDot, 90.0 ) * 0.85;
        sky += vec3( 1.0, 0.96, 0.86 ) * smoothstep( 0.9985, 0.9996, sunDot ) * 2.2;

        // Blend lower horizon into golden valley fog color
        float mistBand = 1.0 - smoothstep( -0.04, 0.13, h );
        sky = mix( sky, uFogColor, mistBand * 0.92 );

        gl_FragColor = vec4( sky, 1.0 );
      }
    `,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.frustumCulled = false;
  scene.add(skyMesh);

  // 5. Shrinking Battle Royale Survival Zone Boundary
  const zoneGeo = new THREE.CylinderGeometry(1, 1, 46, 64, 1, true);
  const zoneMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uTime;
      void main() {
        float scan = 0.55 + 0.45 * sin( vUv.y * 55.0 - uTime * 3.0 );
        float fadeTop = 1.0 - smoothstep( 0.2, 1.0, vUv.y );
        float baseBand = smoothstep( 0.0, 0.15, vUv.y );
        float alpha = (0.14 + scan * 0.08) * fadeTop * baseBand;
        vec3 col = mix( vec3( 1.0, 0.45, 0.16 ), vec3( 0.35, 0.78, 1.0 ), vUv.y * 0.65 );
        gl_FragColor = vec4( col, alpha );
      }
    `,
  });
  const zoneRing = new THREE.Mesh(zoneGeo, zoneMat);
  zoneRing.position.set(0, 18, 0);
  scene.add(zoneRing);

  // 6. Wind-Driven Golden Snow Flurries
  const snowCount = 750;
  const snowPositions = new Float32Array(snowCount * 3);
  for (let i = 0; i < snowCount; i++) {
    snowPositions[i * 3] = (Math.random() - 0.5) * 70;
    snowPositions[i * 3 + 1] = Math.random() * 24;
    snowPositions[i * 3 + 2] = (Math.random() - 0.5) * 70;
  }
  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPositions, 3));
  const snowMat = new THREE.PointsMaterial({
    color: 0xffeedc,
    size: 0.12,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
  });
  const snowPoints = new THREE.Points(snowGeo, snowMat);
  snowPoints.frustumCulled = false;
  scene.add(snowPoints);

  return {
    sunLight,
    hemiLight,
    skyMesh,
    zoneRing,
    snowPoints,
    update: (dt, elapsed, playerPos, zoneRadius) => {
      skyMesh.position.set(playerPos.x, 0, playerPos.z);
      zoneRing.scale.set(zoneRadius, 1, zoneRadius);
      zoneMat.uniforms.uTime.value = elapsed;

      // Keep shadow frustum centered near player for razor-sharp nearby shadows
      if (sunLight.castShadow) {
        sunLight.target.position.set(playerPos.x, playerPos.y, playerPos.z);
        sunLight.position
          .copy(sunDirection)
          .multiplyScalar(140)
          .add(sunLight.target.position);
      }

      // Drift snowflakes around player
      const posAttr = snowGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < snowCount; i++) {
        let sx = posAttr.getX(i) + dt * (2.4 + Math.sin(elapsed + i) * 0.5);
        let sy = posAttr.getY(i) - dt * (1.8 + (i % 5) * 0.25);
        let sz = posAttr.getZ(i) + dt * 1.1;

        if (sx - playerPos.x > 35) sx -= 70;
        if (sx - playerPos.x < -35) sx += 70;
        if (sz - playerPos.z > 35) sz -= 70;
        if (sz - playerPos.z < -35) sz += 70;
        if (sy < playerPos.y - 3) sy = playerPos.y + 18 + Math.random() * 4;

        posAttr.setXYZ(i, sx, sy, sz);
      }
      posAttr.needsUpdate = true;
    },
    dispose: () => {
      envRT.dispose();
      skyGeo.dispose();
      skyMat.dispose();
      zoneGeo.dispose();
      zoneMat.dispose();
      snowGeo.dispose();
      snowMat.dispose();
    },
  };
}
