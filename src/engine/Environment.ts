import * as THREE from 'three';

export interface EnvironmentRig {
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  skyMesh: THREE.Mesh;
  update: (dt: number, elapsed: number, playerPos: THREE.Vector3) => void;
  setShadowQuality: (ultra: boolean) => void;
}

const SKY_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uSunDir;
  uniform float uTime;
  varying vec3 vWorldDir;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p *= 2.05;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float y = clamp(dir.y, -0.25, 1.0);
    float up = max(y, 0.0);

    // Rich stormy twilight zenith -> cool steel slate -> warm dusk horizon
    vec3 zenith = vec3(0.032, 0.052, 0.098);
    vec3 midSky = vec3(0.095, 0.145, 0.215);
    vec3 horizon = vec3(0.32, 0.24, 0.21);
    vec3 ground = vec3(0.025, 0.03, 0.038);

    vec3 col = mix(horizon, midSky, pow(up, 0.36));
    col = mix(col, zenith, pow(up, 0.85));
    if (y < 0.0) {
      col = mix(horizon * 0.45, ground, clamp(-y * 5.0, 0.0, 1.0));
    }

    // Golden-hour Mie scattering & low setting sun glow
    float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
    vec3 sunGlow = vec3(1.15, 0.52, 0.22) * pow(sunDot, 7.0) * 0.75;
    vec3 sunCore = vec3(2.8, 1.65, 0.85) * pow(sunDot, 180.0) * 1.4;
    col += sunGlow + sunCore;

    // Dramatic drifting dusk storm clouds catching amber rim light
    if (dir.y > 0.02) {
      vec2 cloudUV = dir.xz / (dir.y + 0.18) * 1.35 + vec2(uTime * 0.008, uTime * 0.004);
      float c = fbm(cloudUV);
      float c2 = fbm(cloudUV * 2.1 - vec2(uTime * 0.005, 0.0));
      float cloudDensity = smoothstep(0.42, 0.82, c * 0.72 + c2 * 0.38) * smoothstep(0.02, 0.22, dir.y);
      vec3 darkCloud = vec3(0.045, 0.062, 0.092);
      vec3 litCloud = mix(vec3(0.24, 0.26, 0.32), vec3(0.95, 0.48, 0.22), pow(sunDot, 2.2));
      vec3 cloudCol = mix(darkCloud, litCloud, smoothstep(0.35, 0.78, c2) * 0.75 + pow(sunDot, 3.0) * 0.55);
      col = mix(col, cloudCol, cloudDensity * 0.78);
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

export function createEnvironment(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene
): EnvironmentRig {
  const sunDir = new THREE.Vector3(-0.62, 0.28, -0.73).normalize();

  // Atmospheric dusk mist
  scene.fog = new THREE.FogExp2(0x111722, 0.0175);

  // Visible sky dome
  const skyUniforms = {
    uSunDir: { value: sunDir.clone() },
    uTime: { value: 0 },
  };
  const skyMat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(160, 32, 20), skyMat);
  scene.add(skyMesh);

  // Build high-dynamic-range procedural PMREM environment for crisp PBR reflections
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new THREE.Scene();

  const envSky = new THREE.Mesh(
    new THREE.SphereGeometry(40, 24, 16),
    new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: { uSunDir: { value: sunDir.clone() }, uTime: { value: 0 } },
      side: THREE.BackSide,
    })
  );
  envScene.add(envSky);

  // Bright emissive reflection cards representing industrial sodium floodlights + cool work LEDs
  const warmCardMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(6.0, 3.1, 1.1) });
  const coolCardMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 3.2, 4.6) });
  const groundBounce = new THREE.Mesh(
    new THREE.PlaneGeometry(60, 60),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.06, 0.08, 0.11) })
  );
  groundBounce.rotation.x = -Math.PI / 2;
  groundBounce.position.y = -6;
  envScene.add(groundBounce);

  const warmPositions: [number, number, number][] = [
    [14, 10, 8],
    [-16, 11, -10],
    [10, 9, -15],
  ];
  for (const [x, y, z] of warmPositions) {
    const card = new THREE.Mesh(new THREE.PlaneGeometry(5, 2.2), warmCardMat);
    card.position.set(x, y, z);
    card.lookAt(0, 0, 0);
    envScene.add(card);
  }
  const coolPositions: [number, number, number][] = [
    [-12, 8, 14],
    [0, 14, 2],
  ];
  for (const [x, y, z] of coolPositions) {
    const card = new THREE.Mesh(new THREE.PlaneGeometry(6, 2), coolCardMat);
    card.position.set(x, y, z);
    card.lookAt(0, 0, 0);
    envScene.add(card);
  }

  const envRT = pmrem.fromScene(envScene, 0.025);
  scene.environment = envRT.texture;
  pmrem.dispose();

  // Key golden-hour directional sunlight with crisp shadows
  const sunLight = new THREE.DirectionalLight(0xffb577, 3.2);
  sunLight.position.copy(sunDir).multiplyScalar(38);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 4;
  sunLight.shadow.camera.far = 92;
  const d = 26;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.00045;
  sunLight.shadow.normalBias = 0.025;
  scene.add(sunLight);

  // Sky-to-ground hemisphere fill (cool dusk blue sky vs warm damp ground bounce)
  const hemiLight = new THREE.HemisphereLight(0x5274a3, 0x26201c, 0.72);
  scene.add(hemiLight);

  // Fine atmospheric drizzle & drifting light-catching rain streaks
  const rainCount = 900;
  const rainPos = new Float32Array(rainCount * 6);
  const rainOrigins = new Float32Array(rainCount * 3);
  const rainSpeeds = new Float32Array(rainCount);
  const spread = 34;

  for (let i = 0; i < rainCount; i++) {
    const rx = (Math.random() - 0.5) * spread;
    const ry = Math.random() * 14;
    const rz = (Math.random() - 0.5) * spread;
    rainOrigins[i * 3] = rx;
    rainOrigins[i * 3 + 1] = ry;
    rainOrigins[i * 3 + 2] = rz;
    rainSpeeds[i] = 11 + Math.random() * 6;
  }

  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainMat = new THREE.LineBasicMaterial({
    color: 0xaac4de,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
  });
  const rainLines = new THREE.LineSegments(rainGeo, rainMat);
  rainLines.frustumCulled = false;
  scene.add(rainLines);

  // Subtle floating dust / mist motes near lights
  const dustCount = 260;
  const dustArr = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dustArr[i * 3] = (Math.random() - 0.5) * 32;
    dustArr[i * 3 + 1] = 0.4 + Math.random() * 7.5;
    dustArr[i * 3 + 2] = (Math.random() - 0.5) * 32;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustArr, 3));
  const dustMat = new THREE.PointsMaterial({
    color: 0xffd7aa,
    size: 0.065,
    transparent: true,
    opacity: 0.34,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const dustPoints = new THREE.Points(dustGeo, dustMat);
  scene.add(dustPoints);

  const update = (dt: number, elapsed: number, playerPos: THREE.Vector3) => {
    skyUniforms.uTime.value = elapsed;
    skyMesh.position.copy(playerPos);

    // Update rain streaks around player
    const attr = rainGeo.getAttribute('position') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const half = spread * 0.5;
    for (let i = 0; i < rainCount; i++) {
      let y = rainOrigins[i * 3 + 1] - rainSpeeds[i] * dt;
      if (y < 0) y += 14;
      rainOrigins[i * 3 + 1] = y;

      // Wrap around player XZ so rain is always dense nearby
      let x = rainOrigins[i * 3];
      let z = rainOrigins[i * 3 + 2];
      while (x - playerPos.x > half) x -= spread;
      while (x - playerPos.x < -half) x += spread;
      while (z - playerPos.z > half) z -= spread;
      while (z - playerPos.z < -half) z += spread;
      rainOrigins[i * 3] = x;
      rainOrigins[i * 3 + 2] = z;

      const idx = i * 6;
      arr[idx] = x;
      arr[idx + 1] = y;
      arr[idx + 2] = z;
      arr[idx + 3] = x + 0.04;
      arr[idx + 4] = y - 0.42;
      arr[idx + 5] = z + 0.03;
    }
    attr.needsUpdate = true;

    // Gentle drift of illuminated mist motes
    dustPoints.position.x = Math.sin(elapsed * 0.25) * 0.35;
    dustPoints.position.y = Math.cos(elapsed * 0.32) * 0.18;
  };

  const setShadowQuality = (ultra: boolean) => {
    const res = ultra ? 2048 : 1024;
    if (sunLight.shadow.mapSize.x !== res) {
      sunLight.shadow.mapSize.set(res, res);
      sunLight.shadow.map?.dispose();
      sunLight.shadow.map = null;
    }
  };

  return { sunLight, hemiLight, skyMesh, update, setShadowQuality };
}

/**
 * Translucent volumetric light shaft mesh with soft Fresnel & vertical attenuation.
 * Produces atmospheric god-rays under floodlights and skylight openings.
 */
export function createVolumetricCone(
  radiusTop: number,
  radiusBottom: number,
  height: number,
  colorHex: number,
  intensity = 0.2
): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(radiusTop, radiusBottom, height, 24, 1, true);
  // Shift pivot to top of cone so positioning aligns cleanly with light fixture
  geo.translate(0, -height * 0.5, 0);

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uIntensity: { value: intensity },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uIntensity;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        float verticalFade = smoothstep(0.0, 0.72, vUv.y) * smoothstep(1.0, 0.85, vUv.y);
        float fresnel = pow(abs(dot(normalize(vNormalView), normalize(vViewDir))), 1.75);
        float alpha = verticalFade * fresnel * uIntensity;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 3;
  return mesh;
}
