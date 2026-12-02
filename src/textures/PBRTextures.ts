import * as THREE from 'three';

/**
 * High-precision tileable procedural PBR texture generator.
 * Synthesizes correlated Albedo, Normal (Sobel from heightfield), Roughness, and Metalness maps
 * so every surface reacts authentically to IBL reflections and directional/point lights.
 */

// Fast deterministic integer hash for tileable noise
function hash2(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Tileable value noise with integer period `period` */
function tileNoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period;
  const y = v * period;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smoothstep(x - x0);
  const fy = smoothstep(y - y0);

  const ix0 = ((x0 % period) + period) % period;
  const iy0 = ((y0 % period) + period) % period;
  const ix1 = (ix0 + 1) % period;
  const iy1 = (iy0 + 1) % period;

  const n00 = hash2(ix0, iy0, seed);
  const n10 = hash2(ix1, iy0, seed);
  const n01 = hash2(ix0, iy1, seed);
  const n11 = hash2(ix1, iy1, seed);

  return lerp(lerp(n00, n10, fx), lerp(n01, n11, fx), fy);
}

/** Multi-octave tileable fBm noise in [0, 1] */
function fbm(u: number, v: number, basePeriod: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let i = 0; i < octaves; i++) {
    sum += amp * tileNoise(u, v, p, seed + i * 31);
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
}

function makeCanvasTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  repeatX = 1,
  repeatY = 1,
  maxAnisotropy = 16
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAnisotropy;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Convert heightfield [0..1] to tangent-space normal map via Sobel operator */
function buildNormalCanvas(
  height: Float32Array,
  size: number,
  strength: number,
  flatMask?: Float32Array
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const sample = (x: number, y: number) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return height[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const flat = flatMask ? flatMask[idx] : 0;
      const effStrength = strength * (1 - flat * 0.97);

      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * effStrength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * effStrength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const p = idx * 4;
      data[p] = clamp(Math.round((-dx * invLen * 0.5 + 0.5) * 255), 0, 255);
      data[p + 1] = clamp(Math.round((-dy * invLen * 0.5 + 0.5) * 255), 0, 255);
      data[p + 2] = clamp(Math.round((dz * invLen * 0.5 + 0.5) * 255), 0, 255);
      data[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function buildGrayCanvas(values: Float32Array, size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;
  for (let i = 0; i < size * size; i++) {
    const v = clamp(Math.round(values[i] * 255), 0, 255);
    const p = i * 4;
    data[p] = v;
    data[p + 1] = v;
    data[p + 2] = v;
    data[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

export interface MaterialLibrary {
  wetConcreteFloor: THREE.MeshStandardMaterial;
  brutalistWall: THREE.MeshStandardMaterial;
  darkConcreteTrim: THREE.MeshStandardMaterial;
  containerTeal: THREE.MeshStandardMaterial;
  containerRust: THREE.MeshStandardMaterial;
  containerOlive: THREE.MeshStandardMaterial;
  hazardConcrete: THREE.MeshStandardMaterial;
  diamondPlate: THREE.MeshStandardMaterial;
  structuralSteel: THREE.MeshStandardMaterial;
  plywoodCrate: THREE.MeshStandardMaterial;
  hazardBarrel: THREE.MeshStandardMaterial;
  gunmetalAnodized: THREE.MeshStandardMaterial;
  gunmetalChrome: THREE.MeshStandardMaterial;
  carbonPolymer: THREE.MeshStandardMaterial;
  rubberGrip: THREE.MeshStandardMaterial;
  sandbagFabric: THREE.MeshStandardMaterial;
  tacticalMonitor: THREE.MeshStandardMaterial;
  glassReinforced: THREE.MeshPhysicalMaterial;
  bulletDecalConcrete: THREE.MeshStandardMaterial;
  bulletDecalMetal: THREE.MeshStandardMaterial;
  chainLink: THREE.MeshStandardMaterial;
}

export function createMaterialLibrary(maxAnisotropy: number): MaterialLibrary {
  // 1. RAIN-SLICKED COURTYARD CONCRETE / ASPHALT FLOOR (512x512)
  const wetConcreteFloor = createWetConcreteFloorMaterial(512, maxAnisotropy);

  // 2. BRUTALIST POURED CONCRETE WALL (512x512)
  const brutalistWall = createBrutalistWallMaterial(512, maxAnisotropy);

  // 3. DARK ARCHITECTURAL CONCRETE TRIM
  const darkConcreteTrim = brutalistWall.clone();
  darkConcreteTrim.color = new THREE.Color(0x525862);
  darkConcreteTrim.roughness = 0.85;

  // 4. CORRUGATED SHIPPING CONTAINERS (3 authentic weathered liveries)
  const containerTeal = createCorrugatedMaterial(512, [46, 84, 96], 101, maxAnisotropy);
  const containerRust = createCorrugatedMaterial(512, [122, 54, 42], 202, maxAnisotropy);
  const containerOlive = createCorrugatedMaterial(512, [74, 84, 62], 303, maxAnisotropy);

  // 5. HAZARD CHEVRON CONCRETE BARRIER
  const hazardConcrete = createHazardConcreteMaterial(512, maxAnisotropy);

  // 6. DIAMOND PLATE STEEL CATWALK
  const diamondPlate = createDiamondPlateMaterial(512, maxAnisotropy);

  // 7. STRUCTURAL WEATHERED STEEL GIRDERS
  const structuralSteel = createBrushedMetalMaterial(256, [58, 64, 72], 0.85, 0.44, 444, maxAnisotropy);

  // 8. MILITARY PLYWOOD CRATE
  const plywoodCrate = createPlywoodCrateMaterial(512, maxAnisotropy);

  // 9. EXPLOSIVE HAZARD BARREL
  const hazardBarrel = createBarrelMaterial(512, maxAnisotropy);

  // 10. WEAPON MATERIALS (High-precision PBR)
  const gunmetalAnodized = createBrushedMetalMaterial(256, [34, 38, 44], 0.88, 0.34, 701, maxAnisotropy);
  gunmetalAnodized.envMapIntensity = 1.45;

  const gunmetalChrome = createBrushedMetalMaterial(256, [155, 162, 170], 0.96, 0.22, 709, maxAnisotropy);
  gunmetalChrome.envMapIntensity = 1.7;

  const carbonPolymer = createCarbonPolymerMaterial(256, maxAnisotropy);
  const rubberGrip = createStippledGripMaterial(256, maxAnisotropy);
  const sandbagFabric = createSandbagMaterial(256, maxAnisotropy);
  const tacticalMonitor = createTacticalMonitorMaterial(512, maxAnisotropy);

  const glassReinforced = new THREE.MeshPhysicalMaterial({
    color: 0xaad4e6,
    metalness: 0.05,
    roughness: 0.08,
    transmission: 0.72,
    ior: 1.5,
    thickness: 0.08,
    transparent: true,
    opacity: 0.55,
    envMapIntensity: 2.0,
  });

  const bulletDecalConcrete = createBulletDecalMaterial(false);
  const bulletDecalMetal = createBulletDecalMaterial(true);
  const chainLink = createChainLinkMaterial(256, maxAnisotropy);

  return {
    wetConcreteFloor,
    brutalistWall,
    darkConcreteTrim,
    containerTeal,
    containerRust,
    containerOlive,
    hazardConcrete,
    diamondPlate,
    structuralSteel,
    plywoodCrate,
    hazardBarrel,
    gunmetalAnodized,
    gunmetalChrome,
    carbonPolymer,
    rubberGrip,
    sandbagFabric,
    tacticalMonitor,
    glassReinforced,
    bulletDecalConcrete,
    bulletDecalMetal,
    chainLink,
  };
}

function createWetConcreteFloorMaterial(size: number, maxAniso: number): THREE.MeshStandardMaterial {
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);
  const puddleMask = new Float32Array(size * size);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;

      // Multi-scale concrete aggregate & micro relief
      const macro = fbm(u, v, 3, 4, 11);
      const mid = fbm(u, v, 12, 3, 29);
      const grain = fbm(u, v, 48, 2, 53);

      // Expansion slab seams (2x2 slabs per tile)
      const sx = Math.abs(((u * 2) % 1) - 0.5);
      const sy = Math.abs(((v * 2) % 1) - 0.5);
      const seamX = sx > 0.492 ? 1.0 - (0.5 - sx) / 0.008 : 0;
      const seamY = sy > 0.492 ? 1.0 - (0.5 - sy) / 0.008 : 0;
      const seam = Math.max(seamX, seamY);

      // Cracks using ridged noise
      const crackRaw = Math.abs(fbm(u, v, 6, 4, 88) - 0.5) * 2.0;
      const crack = crackRaw < 0.032 ? (1.0 - crackRaw / 0.032) * 0.65 : 0;

      // Standing rain puddles in depressed macro basins
      const basin = macro * 0.72 + mid * 0.28;
      const puddle = clamp((0.435 - basin) / 0.075, 0, 1);
      const damp = clamp((0.54 - basin) / 0.14, 0, 1);
      puddleMask[idx] = puddle;

      const h = clamp(0.45 + macro * 0.22 + mid * 0.16 + grain * 0.15 - seam * 0.42 - crack * 0.3, 0, 1);
      height[idx] = lerp(h, 0.32, puddle);

      // Wet concrete darkens dramatically (physically accurate total internal reflection inside water film)
      const baseLum = 68 + macro * 34 + mid * 18 + (grain - 0.5) * 24 - seam * 38 - crack * 30;
      const wetFactor = 1.0 - damp * 0.34 - puddle * 0.22;
      const oilTint = fbm(u, v, 8, 2, 131);

      const r = clamp(Math.round(baseLum * wetFactor * (0.97 + oilTint * 0.06)), 10, 230);
      const g = clamp(Math.round(baseLum * wetFactor * (0.99 + oilTint * 0.04)), 12, 232);
      const b = clamp(Math.round(baseLum * wetFactor * (1.03 + puddle * 0.05)), 14, 238);

      const p = idx * 4;
      data[p] = r;
      data[p + 1] = g;
      data[p + 2] = b;
      data[p + 3] = 255;

      // Roughness: crisp mirror puddles (0.045) next to damp concrete (0.38) and dry aggregate (0.86)
      const dryRough = 0.78 + grain * 0.16;
      const dampRough = lerp(dryRough, 0.36, damp);
      rough[idx] = lerp(dampRough, 0.045, puddle);
    }
  }
  ctx.putImageData(img, 0, 0);

  const map = makeCanvasTexture(albedoCanvas, true, 9, 9, maxAniso);
  const normalMap = makeCanvasTexture(buildNormalCanvas(height, size, 3.8, puddleMask), false, 9, 9, maxAniso);
  const roughnessMap = makeCanvasTexture(buildGrayCanvas(rough, size), false, 9, 9, maxAniso);

  return new THREE.MeshStandardMaterial({
    map,
    normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap,
    roughness: 1.0,
    metalness: 0.08,
    envMapIntensity: 1.55,
  });
}

function createBrutalistWallMaterial(size: number, maxAniso: number): THREE.MeshStandardMaterial {
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;

      const macro = fbm(u, v, 4, 4, 201);
      const micro = fbm(u, v, 32, 3, 217);

      // Horizontal formwork panel grooves (4 panels vertically)
      const panelV = (v * 4) % 1;
      const hGroove = panelV < 0.025 || panelV > 0.975 ? 1 : 0;
      const panelU = (u * 2) % 1;
      const vGroove = panelU < 0.015 || panelU > 0.985 ? 0.75 : 0;

      // Formwork circular tie-rod holes
      const cellU = ((u * 4) % 1) - 0.5;
      const cellV = ((v * 4) % 1) - 0.5;
      const holeDist = Math.hypot(cellU, cellV);
      const tieHole = holeDist < 0.065 ? smoothstep(1 - holeDist / 0.065) : 0;

      // Rainwater grime streaks running downward
      const streak = fbm(u, v * 0.2, 16, 3, 241);
      const grime = clamp((streak - 0.45) * 1.4, 0, 1) * (0.4 + 0.6 * v);

      // Pitting pores
      const pitRaw = tileNoise(u, v, 96, 277);
      const pit = pitRaw < 0.045 ? (0.045 - pitRaw) * 14 : 0;

      const groove = Math.max(hGroove, vGroove);
      height[idx] = clamp(0.55 + macro * 0.2 + micro * 0.14 - groove * 0.32 - tieHole * 0.5 - pit * 0.25, 0, 1);

      const shade = 112 + macro * 36 + (micro - 0.5) * 20 - groove * 34 - tieHole * 55 - grime * 34 - pit * 22;
      const p = idx * 4;
      data[p] = clamp(Math.round(shade * 0.98), 20, 220);
      data[p + 1] = clamp(Math.round(shade * 0.99), 22, 222);
      data[p + 2] = clamp(Math.round(shade * 1.01), 24, 226);
      data[p + 3] = 255;

      // Damp grime streaks are glossier
      rough[idx] = clamp(0.86 - grime * 0.35 + (micro - 0.5) * 0.12, 0.28, 0.96);
    }
  }
  ctx.putImageData(img, 0, 0);

  return new THREE.MeshStandardMaterial({
    map: makeCanvasTexture(albedoCanvas, true, 2, 1, maxAniso),
    normalMap: makeCanvasTexture(buildNormalCanvas(height, size, 3.6), false, 2, 1, maxAniso),
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughnessMap: makeCanvasTexture(buildGrayCanvas(rough, size), false, 2, 1, maxAniso),
    roughness: 1.0,
    metalness: 0.05,
    envMapIntensity: 1.0,
  });
}

function createCorrugatedMaterial(
  size: number,
  baseRGB: [number, number, number],
  seed: number,
  maxAniso: number
): THREE.MeshStandardMaterial {
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);
  const metal = new Float32Array(size * size);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;

      // Trapezoidal corrugation ribs (16 ribs across)
      const wave = Math.sin(u * Math.PI * 2 * 16);
      const rib = clamp(wave * 1.45, -1, 1) * 0.5 + 0.5;
      const ridgeEdge = 1.0 - Math.abs(wave);

      const wear = fbm(u, v, 8, 4, seed);
      const rustStreak = fbm(u, v * 0.25, 14, 3, seed + 17);
      const micro = fbm(u, v, 40, 2, seed + 41);

      const rustMask = clamp((rustStreak * 0.7 + wear * 0.5 - 0.66) * 4.0, 0, 1);
      const chipMask = clamp((wear + ridgeEdge * 0.28 - 0.86) * 6.5, 0, 1) * (1 - rustMask);

      height[idx] = clamp(0.18 + rib * 0.72 + (micro - 0.5) * 0.06 - rustMask * 0.06, 0, 1);

      // Painted metal vs rust vs bare galvanized steel chips
      const ao = 0.72 + rib * 0.28;
      let r = baseRGB[0] * ao * (0.88 + wear * 0.24);
      let g = baseRGB[1] * ao * (0.88 + wear * 0.24);
      let b = baseRGB[2] * ao * (0.88 + wear * 0.24);

      // Blend rust
      r = lerp(r, 118 + micro * 35, rustMask);
      g = lerp(g, 52 + micro * 18, rustMask);
      b = lerp(b, 26 + micro * 10, rustMask);

      // Blend bare steel chips
      r = lerp(r, 145, chipMask);
      g = lerp(g, 152, chipMask);
      b = lerp(b, 160, chipMask);

      const p = idx * 4;
      data[p] = clamp(Math.round(r), 10, 240);
      data[p + 1] = clamp(Math.round(g), 10, 240);
      data[p + 2] = clamp(Math.round(b), 10, 240);
      data[p + 3] = 255;

      rough[idx] = clamp(lerp(lerp(0.46, 0.92, rustMask), 0.24, chipMask) + (micro - 0.5) * 0.08, 0.16, 0.96);
      metal[idx] = clamp(lerp(lerp(0.42, 0.12, rustMask), 0.92, chipMask), 0.05, 0.98);
    }
  }
  ctx.putImageData(img, 0, 0);

  return new THREE.MeshStandardMaterial({
    map: makeCanvasTexture(albedoCanvas, true, 2, 1, maxAniso),
    normalMap: makeCanvasTexture(buildNormalCanvas(height, size, 5.2), false, 2, 1, maxAniso),
    normalScale: new THREE.Vector2(1.4, 1.4),
    roughnessMap: makeCanvasTexture(buildGrayCanvas(rough, size), false, 2, 1, maxAniso),
    metalnessMap: makeCanvasTexture(buildGrayCanvas(metal, size), false, 2, 1, maxAniso),
    roughness: 1.0,
    metalness: 1.0,
    envMapIntensity: 1.25,
  });
}

function createHazardConcreteMaterial(size: number, maxAniso: number): THREE.MeshStandardMaterial {
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const macro = fbm(u, v, 6, 4, 331);
      const grain = fbm(u, v, 36, 2, 347);
      height[idx] = clamp(0.4 + macro * 0.35 + grain * 0.25, 0, 1);

      const stripeZone = v > 0.28 && v < 0.62;
      const stripe = ((u * 8 + v * 4) % 1) < 0.5;
      const chipped = fbm(u, v, 14, 3, 359) > 0.64;

      let r = 98 + macro * 32;
      let g = 100 + macro * 32;
      let b = 104 + macro * 32;

      if (stripeZone && !chipped) {
        if (stripe) {
          r = 212 * (0.78 + macro * 0.22);
          g = 152 * (0.78 + macro * 0.22);
          b = 22;
        } else {
          r = 26 + macro * 12;
          g = 28 + macro * 12;
          b = 30 + macro * 12;
        }
      }

      const p = idx * 4;
      data[p] = clamp(Math.round(r), 12, 240);
      data[p + 1] = clamp(Math.round(g), 12, 240);
      data[p + 2] = clamp(Math.round(b), 12, 240);
      data[p + 3] = 255;

      rough[idx] = stripeZone && !chipped ? 0.55 + grain * 0.15 : 0.82 + grain * 0.14;
    }
  }
  ctx.putImageData(img, 0, 0);

  return new THREE.MeshStandardMaterial({
    map: makeCanvasTexture(albedoCanvas, true, 1, 1, maxAniso),
    normalMap: makeCanvasTexture(buildNormalCanvas(height, size, 3.2), false, 1, 1, maxAniso),
    roughnessMap: makeCanvasTexture(buildGrayCanvas(rough, size), false, 1, 1, maxAniso),
    roughness: 1.0,
    metalness: 0.05,
  });
}

function createDiamondPlateMaterial(size: number, maxAniso: number): THREE.MeshStandardMaterial {
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const cells = 12;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const gx = u * cells;
      const gy = v * cells;
      const ix = Math.floor(gx);
      const iy = Math.floor(gy);
      const fx = gx - ix - 0.5;
      const fy = gy - iy - 0.5;
      const alt = (ix + iy) % 2 === 0;
      const rx = alt ? (fx + fy) * 0.707 : (fx - fy) * 0.707;
      const ry = alt ? (fx - fy) * 0.707 : (fx + fy) * 0.707;
      const d = Math.hypot(rx * 2.2, ry * 6.0);
      const lug = d < 0.72 ? smoothstep(1 - d / 0.72) : 0;

      const grime = fbm(u, v, 8, 3, 501);
      height[idx] = clamp(0.25 + lug * 0.68 + (grime - 0.5) * 0.08, 0, 1);

      const base = 54 + lug * 52 + grime * 20;
      const p = idx * 4;
      data[p] = clamp(Math.round(base * 0.96), 15, 220);
      data[p + 1] = clamp(Math.round(base * 1.0), 15, 225);
      data[p + 2] = clamp(Math.round(base * 1.05), 15, 232);
      data[p + 3] = 255;

      rough[idx] = clamp(0.58 - lug * 0.34 + (grime - 0.5) * 0.16, 0.18, 0.82);
    }
  }
  ctx.putImageData(img, 0, 0);

  return new THREE.MeshStandardMaterial({
    map: makeCanvasTexture(albedoCanvas, true, 4, 2, maxAniso),
    normalMap: makeCanvasTexture(buildNormalCanvas(height, size, 4.4), false, 4, 2, maxAniso),
    roughnessMap: makeCanvasTexture(buildGrayCanvas(rough, size), false, 4, 2, maxAniso),
    roughness: 1.0,
    metalness: 0.86,
    envMapIntensity: 1.4,
  });
}

function createBrushedMetalMaterial(
  size: number,
  baseRGB: [number, number, number],
  metalnessVal: number,
  baseRoughness: number,
  seed: number,
  maxAniso: number
): THREE.MeshStandardMaterial {
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const streak = fbm(u * 0.18, v * 3.0, 16, 3, seed);
      const smudge = fbm(u, v, 5, 3, seed + 19);
      height[idx] = clamp(0.5 + (streak - 0.5) * 0.32 + (smudge - 0.5) * 0.12, 0, 1);

      const mul = 0.84 + streak * 0.24 + (smudge - 0.5) * 0.14;
      const p = idx * 4;
      data[p] = clamp(Math.round(baseRGB[0] * mul), 8, 245);
      data[p + 1] = clamp(Math.round(baseRGB[1] * mul), 8, 245);
      data[p + 2] = clamp(Math.round(baseRGB[2] * mul), 8, 245);
      data[p + 3] = 255;

      rough[idx] = clamp(baseRoughness + (smudge - 0.5) * 0.22 + (streak - 0.5) * 0.08, 0.1, 0.85);
    }
  }
  ctx.putImageData(img, 0, 0);

  return new THREE.MeshStandardMaterial({
    map: makeCanvasTexture(albedoCanvas, true, 1, 1, maxAniso),
    normalMap: makeCanvasTexture(buildNormalCanvas(height, size, 1.8), false, 1, 1, maxAniso),
    roughnessMap: makeCanvasTexture(buildGrayCanvas(rough, size), false, 1, 1, maxAniso),
    roughness: 1.0,
    metalness: metalnessVal,
    envMapIntensity: 1.35,
  });
}

function createPlywoodCrateMaterial(size: number, maxAniso: number): THREE.MeshStandardMaterial {
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;

      const border = u < 0.09 || u > 0.91 || v < 0.09 || v > 0.91;
      const plankSeam = !border && ((v * 5) % 1 < 0.025 || (v * 5) % 1 > 0.975);
      const grain = fbm(u * 0.35, v * 4.5, 10, 4, 601);
      const grime = fbm(u, v, 5, 3, 619);

      height[idx] = clamp(
        (border ? 0.72 : 0.45) + (grain - 0.5) * 0.18 - (plankSeam ? 0.35 : 0),
        0,
        1
      );

      const tone = (border ? 0.88 : 1.0) * (0.76 + grain * 0.34 - (plankSeam ? 0.32 : 0) - grime * 0.18);
      const p = idx * 4;
      data[p] = clamp(Math.round(138 * tone), 18, 220);
      data[p + 1] = clamp(Math.round(108 * tone), 16, 200);
      data[p + 2] = clamp(Math.round(74 * tone), 12, 160);
      data[p + 3] = 255;

      rough[idx] = clamp(0.76 + (grain - 0.5) * 0.16, 0.55, 0.95);
    }
  }
  ctx.putImageData(img, 0, 0);

  // Stencil tactical markings on crate
  ctx.fillStyle = 'rgba(20, 22, 24, 0.62)';
  ctx.font = 'bold 34px monospace';
  ctx.fillText('SEC-09 // NATO', 74, 150);
  ctx.font = 'bold 22px monospace';
  ctx.fillText('5.56x45MM BALLISTIC', 74, 195);
  ctx.fillRect(74, 215, 220, 6);
  ctx.fillStyle = 'rgba(205, 130, 30, 0.72)';
  ctx.fillRect(74, 232, 85, 20);

  return new THREE.MeshStandardMaterial({
    map: makeCanvasTexture(albedoCanvas, true, 1, 1, maxAniso),
    normalMap: makeCanvasTexture(buildNormalCanvas(height, size, 3.2), false, 1, 1, maxAniso),
    roughnessMap: makeCanvasTexture(buildGrayCanvas(rough, size), false, 1, 1, maxAniso),
    roughness: 1.0,
    metalness: 0.04,
  });
}

function createBarrelMaterial(size: number, maxAniso: number): THREE.MeshStandardMaterial {
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const wear = fbm(u, v, 8, 4, 801);
      const rib =
        Math.exp(-Math.pow((v - 0.33) * 32, 2)) + Math.exp(-Math.pow((v - 0.67) * 32, 2));
      height[idx] = clamp(0.4 + rib * 0.45 + (wear - 0.5) * 0.14, 0, 1);

      const band = v > 0.42 && v < 0.58;
      const rust = clamp((wear - 0.65) * 3.5, 0, 1);

      let r = band ? 215 : 148;
      let g = band ? 168 : 28;
      let b = band ? 34 : 26;
      r = lerp(r * (0.75 + wear * 0.3), 75, rust);
      g = lerp(g * (0.75 + wear * 0.3), 48, rust);
      b = lerp(b * (0.75 + wear * 0.3), 36, rust);

      const p = idx * 4;
      data[p] = clamp(Math.round(r), 12, 240);
      data[p + 1] = clamp(Math.round(g), 12, 240);
      data[p + 2] = clamp(Math.round(b), 12, 240);
      data[p + 3] = 255;

      rough[idx] = clamp(lerp(0.38, 0.88, rust), 0.25, 0.94);
    }
  }
  ctx.putImageData(img, 0, 0);

  ctx.fillStyle = 'rgba(18,18,18,0.85)';
  ctx.font = 'bold 28px monospace';
  ctx.fillText('FLAMMABLE // JP-8', 110, 265);

  return new THREE.MeshStandardMaterial({
    map: makeCanvasTexture(albedoCanvas, true, 1, 1, maxAniso),
    normalMap: makeCanvasTexture(buildNormalCanvas(height, size, 3.0), false, 1, 1, maxAniso),
    roughnessMap: makeCanvasTexture(buildGrayCanvas(rough, size), false, 1, 1, maxAniso),
    roughness: 1.0,
    metalness: 0.65,
    envMapIntensity: 1.3,
  });
}

function createCarbonPolymerMaterial(size: number, maxAniso: number): THREE.MeshStandardMaterial {
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const weave = ((Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 0 ? 1 : 0) *
        Math.sin((x % 4) * 0.78) +
        ((Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 1 ? 1 : 0) * Math.sin((y % 4) * 0.78);
      height[idx] = 0.5 + weave * 0.25;
      const v = Math.round(28 + weave * 14);
      const p = idx * 4;
      data[p] = v;
      data[p + 1] = v + 2;
      data[p + 2] = v + 4;
      data[p + 3] = 255;
      rough[idx] = 0.42 - weave * 0.1;
    }
  }
  ctx.putImageData(img, 0, 0);

  return new THREE.MeshStandardMaterial({
    map: makeCanvasTexture(albedoCanvas, true, 3, 3, maxAniso),
    normalMap: makeCanvasTexture(buildNormalCanvas(height, size, 2.2), false, 3, 3, maxAniso),
    roughnessMap: makeCanvasTexture(buildGrayCanvas(rough, size), false, 3, 3, maxAniso),
    roughness: 1.0,
    metalness: 0.22,
    envMapIntensity: 1.15,
  });
}

function createStippledGripMaterial(size: number, maxAniso: number): THREE.MeshStandardMaterial {
  const height = new Float32Array(size * size);
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const stipple = tileNoise(u, v, 64, 911);
      height[idx] = stipple;
      const c = Math.round(24 + stipple * 16);
      const p = idx * 4;
      data[p] = c;
      data[p + 1] = c;
      data[p + 2] = c + 2;
      data[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  return new THREE.MeshStandardMaterial({
    map: makeCanvasTexture(albedoCanvas, true, 2, 2, maxAniso),
    normalMap: makeCanvasTexture(buildNormalCanvas(height, size, 3.4), false, 2, 2, maxAniso),
    roughness: 0.78,
    metalness: 0.06,
  });
}

function createSandbagMaterial(size: number, maxAniso: number): THREE.MeshStandardMaterial {
  const height = new Float32Array(size * size);
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const weave = (Math.sin(u * 180) * Math.sin(v * 180)) * 0.5 + 0.5;
      const dirt = fbm(u, v, 6, 3, 941);
      height[idx] = 0.4 + weave * 0.25 + dirt * 0.25;
      const tone = 0.75 + dirt * 0.35 - weave * 0.08;
      const p = idx * 4;
      data[p] = clamp(Math.round(126 * tone), 20, 210);
      data[p + 1] = clamp(Math.round(112 * tone), 20, 195);
      data[p + 2] = clamp(Math.round(84 * tone), 15, 165);
      data[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  return new THREE.MeshStandardMaterial({
    map: makeCanvasTexture(albedoCanvas, true, 2, 2, maxAniso),
    normalMap: makeCanvasTexture(buildNormalCanvas(height, size, 2.5), false, 2, 2, maxAniso),
    roughness: 0.92,
    metalness: 0.0,
  });
}

function createTacticalMonitorMaterial(size: number, maxAniso: number): THREE.MeshStandardMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#051018';
  ctx.fillRect(0, 0, size, size);

  // Grid
  ctx.strokeStyle = 'rgba(45, 212, 191, 0.22)';
  ctx.lineWidth = 1;
  for (let i = 0; i < size; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  // Radar rings
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.7)';
  ctx.lineWidth = 2;
  for (const r of [60, 120, 180]) {
    ctx.beginPath();
    ctx.arc(256, 260, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Hostile blips
  ctx.fillStyle = '#ff3b45';
  for (const [bx, by] of [[210, 220], [318, 245], [275, 330], [188, 298]]) {
    ctx.beginPath();
    ctx.arc(bx, by, 7, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 22px monospace';
  ctx.fillText('BLACKSITE // SEC-09 LIDAR', 28, 44);
  ctx.fillStyle = '#fb923c';
  ctx.font = '18px monospace';
  ctx.fillText('BREACH PROTOCOL: ACTIVE', 28, 480);

  const tex = makeCanvasTexture(canvas, true, 1, 1, maxAniso);
  return new THREE.MeshStandardMaterial({
    map: tex,
    emissiveMap: tex,
    emissive: new THREE.Color(0x88eeff),
    emissiveIntensity: 1.4,
    roughness: 0.15,
    metalness: 0.1,
  });
}

function createBulletDecalMaterial(isMetal: boolean): THREE.MeshStandardMaterial {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const cx = size / 2;
  const cy = size / 2;

  // Outer dust/scorch halo
  const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, 56);
  grad.addColorStop(0, 'rgba(8, 8, 10, 0.98)');
  grad.addColorStop(0.24, isMetal ? 'rgba(180, 190, 200, 0.85)' : 'rgba(55, 52, 48, 0.85)');
  grad.addColorStop(0.45, 'rgba(20, 20, 22, 0.45)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, 56, 0, Math.PI * 2);
  ctx.fill();

  // Radial fractures
  ctx.strokeStyle = isMetal ? 'rgba(210, 220, 230, 0.7)' : 'rgba(18, 18, 20, 0.75)';
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + (i % 2) * 0.2;
    const len = 18 + (i * 13) % 26;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 6, cy + Math.sin(a) * 6);
    ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
    ctx.stroke();
  }

  // Deep hole center
  ctx.fillStyle = '#050507';
  ctx.beginPath();
  ctx.arc(cx, cy, 10, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    roughness: isMetal ? 0.35 : 0.9,
    metalness: isMetal ? 0.8 : 0.05,
  });
}

function createChainLinkMaterial(size: number, maxAniso: number): THREE.MeshStandardMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);
  ctx.strokeStyle = '#9aa4b0';
  ctx.lineWidth = 4;
  const step = 32;
  for (let i = -size; i < size * 2; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + size, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(i + size, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
  }
  const tex = makeCanvasTexture(canvas, true, 5, 2.5, maxAniso);
  return new THREE.MeshStandardMaterial({
    map: tex,
    alphaTest: 0.35,
    transparent: true,
    side: THREE.DoubleSide,
    roughness: 0.45,
    metalness: 0.82,
  });
}
