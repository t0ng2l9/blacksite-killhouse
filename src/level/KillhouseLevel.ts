import * as THREE from 'three';
import { MaterialLibrary } from '../textures/PBRTextures';
import { createVolumetricCone } from '../engine/Environment';

export interface RampCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  startY: number;
  endY: number;
  /** Direction along which height increases: 'z-' means height rises as z decreases */
  axis: 'z-' | 'z+' | 'x-' | 'x+';
}

export interface ExplosiveBarrel {
  id: number;
  mesh: THREE.Group;
  position: THREE.Vector3;
  hp: number;
  exploded: boolean;
}

export interface LevelData {
  group: THREE.Group;
  colliders: THREE.Box3[];
  walkables: THREE.Box3[];
  ramps: RampCollider[];
  shootables: THREE.Object3D[];
  barrels: ExplosiveBarrel[];
  playerSpawn: THREE.Vector3;
  enemySpawns: THREE.Vector3[];
  coverNodes: THREE.Vector3[];
  trialTargetSlots: { pos: THREE.Vector3; rotY: number }[];
  update: (elapsed: number) => void;
}

export function buildKillhouseLevel(
  scene: THREE.Scene,
  mats: MaterialLibrary
): LevelData {
  const group = new THREE.Group();
  const colliders: THREE.Box3[] = [];
  const walkables: THREE.Box3[] = [];
  const ramps: RampCollider[] = [];
  const shootables: THREE.Object3D[] = [];
  const barrels: ExplosiveBarrel[] = [];

  const blinkingLights: { mesh: THREE.Mesh; phase: number; speed: number }[] = [];
  const flickerLights: { light: THREE.PointLight; tube: THREE.Mesh; baseInt: number; seed: number }[] = [];

  const registerSolid = (
    mesh: THREE.Mesh,
    surface: 'concrete' | 'metal' | 'wood' | 'glass',
    addCollider = true,
    isWalkable = false
  ) => {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.surfaceType = surface;
    shootables.push(mesh);
    mesh.updateMatrixWorld(true);
    if (addCollider) {
      const box = new THREE.Box3().setFromObject(mesh);
      colliders.push(box);
      if (isWalkable) walkables.push(box);
    } else if (isWalkable) {
      walkables.push(new THREE.Box3().setFromObject(mesh));
    }
  };

  const addBox = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    surface: 'concrete' | 'metal' | 'wood' | 'glass',
    addCollider = true,
    isWalkable = false,
    rotY = 0
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    group.add(mesh);
    registerSolid(mesh, surface, addCollider, isWalkable);
    return mesh;
  };

  // =========================================================================
  // 1. RAIN-SLICKED COURTYARD FLOOR & DRAINAGE DETAILS
  // =========================================================================
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), mats.wetConcreteFloor);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  floor.userData.surfaceType = 'concrete';
  group.add(floor);
  shootables.push(floor);

  // Recessed steel drainage grates across courtyard center
  for (let i = -8; i <= 8; i += 4) {
    const grate = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.03, 3.6), mats.diamondPlate);
    grate.position.set(i, 0.015, 0);
    grate.receiveShadow = true;
    grate.userData.surfaceType = 'metal';
    group.add(grate);
    shootables.push(grate);
  }

  // Painted yellow tactical floor lane markings
  const laneMat = new THREE.MeshStandardMaterial({
    color: 0xd49a2a,
    roughness: 0.62,
    metalness: 0.05,
  });
  for (const zLine of [-4.5, 4.5]) {
    const line = new THREE.Mesh(new THREE.PlaneGeometry(24, 0.14), laneMat);
    line.rotation.x = -Math.PI / 2;
    line.position.set(0, 0.008, zLine);
    line.receiveShadow = true;
    group.add(line);
  }

  // =========================================================================
  // 2. BRUTALIST PERIMETER COMPOUND WALLS & ARCHITECTURAL PILASTERS
  // =========================================================================
  const wallH = 6.8;
  const wallT = 0.8;
  const half = 14;

  // North, South, West, East perimeter walls
  addBox(28.8, wallH, wallT, 0, wallH / 2, -half, mats.brutalistWall, 'concrete');
  addBox(28.8, wallH, wallT, 0, wallH / 2, half, mats.brutalistWall, 'concrete');
  addBox(wallT, wallH, 28.8, -half, wallH / 2, 0, mats.brutalistWall, 'concrete');
  addBox(wallT, wallH, 28.8, half, wallH / 2, 0, mats.brutalistWall, 'concrete');

  // Top coping ledges & recessed architectural concrete buttresses every 4.5m
  for (let i = -12; i <= 12; i += 4) {
    // North & South buttresses
    addBox(0.65, wallH + 0.3, 0.55, i, wallH / 2, -half + 0.5, mats.darkConcreteTrim, 'concrete', false);
    addBox(0.65, wallH + 0.3, 0.55, i, wallH / 2, half - 0.5, mats.darkConcreteTrim, 'concrete', false);
    // West & East buttresses
    addBox(0.55, wallH + 0.3, 0.65, -half + 0.5, wallH / 2, i, mats.darkConcreteTrim, 'concrete', false);
    addBox(0.55, wallH + 0.3, 0.65, half - 0.5, wallH / 2, i, mats.darkConcreteTrim, 'concrete', false);
  }

  // Upper security chain-link fence crown above perimeter walls
  const fenceH = 2.0;
  const fNorth = new THREE.Mesh(new THREE.PlaneGeometry(28, fenceH), mats.chainLink);
  fNorth.position.set(0, wallH + fenceH / 2, -half);
  group.add(fNorth);
  const fSouth = new THREE.Mesh(new THREE.PlaneGeometry(28, fenceH), mats.chainLink);
  fSouth.position.set(0, wallH + fenceH / 2, half);
  group.add(fSouth);
  const fWest = new THREE.Mesh(new THREE.PlaneGeometry(28, fenceH), mats.chainLink);
  fWest.rotation.y = Math.PI / 2;
  fWest.position.set(-half, wallH + fenceH / 2, 0);
  group.add(fWest);
  const fEast = new THREE.Mesh(new THREE.PlaneGeometry(28, fenceH), mats.chainLink);
  fEast.rotation.y = Math.PI / 2;
  fEast.position.set(half, wallH + fenceH / 2, 0);
  group.add(fEast);

  // =========================================================================
  // 3. NORTH INDUSTRIAL KILLHOUSE HANGAR & ELEVATED STEEL CATWALK
  // =========================================================================
  const catwalkY = 3.2;

  // North Steel Catwalk deck (walkable high ground!)
  addBox(24.5, 0.24, 3.4, 0, catwalkY, -11.6, mats.diamondPlate, 'metal', true, true);

  // West Catwalk wing deck
  addBox(3.4, 0.24, 9.0, -11.6, catwalkY, -5.6, mats.diamondPlate, 'metal', true, true);

  // Steel I-beam support pillars under catwalk
  for (const [px, pz] of [
    [-9.9, -10.0],
    [-4.5, -10.0],
    [1.5, -10.0],
    [7.5, -10.0],
    [12.0, -10.0],
    [-9.9, -5.0],
    [-9.9, -1.2],
  ]) {
    addBox(0.28, catwalkY, 0.28, px, catwalkY / 2, pz, mats.structuralSteel, 'metal', true);
  }

  // Catwalk safety guardrails (low enough to shoot over, high enough for tactical cover!)
  const addRailing = (x1: number, z1: number, x2: number, z2: number, yBase: number) => {
    const len = Math.hypot(x2 - x1, z2 - z1);
    const cx = (x1 + x2) / 2;
    const cz = (z1 + z2) / 2;
    const angle = Math.atan2(x2 - x1, z2 - z1);
    const railGroup = new THREE.Group();
    railGroup.position.set(cx, yBase, cz);
    railGroup.rotation.y = angle;

    const topBar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, len), mats.structuralSteel);
    topBar.position.y = 1.02;
    const midBar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, len), mats.structuralSteel);
    midBar.position.y = 0.54;
    const kickPlate = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.16, len), mats.hazardConcrete);
    kickPlate.position.y = 0.12;
    railGroup.add(topBar, midBar, kickPlate);

    const posts = Math.max(2, Math.round(len / 1.8));
    for (let i = 0; i <= posts; i++) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.05, 0.06), mats.structuralSteel);
      post.position.set(0, 0.525, -len / 2 + (i / posts) * len);
      railGroup.add(post);
    }
    group.add(railGroup);
  };

  addRailing(-9.8, -9.95, 12.1, -9.95, catwalkY + 0.12);
  addRailing(-9.95, -9.95, -9.95, -1.1, catwalkY + 0.12);

  // Climbable Steel Ramp from courtyard up to West Catwalk
  // Starts at z = +5.0 (y=0) and rises smoothly to z = -1.1 (y=3.2) along x in [-13.2, -10.0]
  const rampLen = Math.hypot(6.1, catwalkY);
  const rampAngle = Math.atan2(catwalkY, 6.1);
  const rampMesh = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.22, rampLen), mats.diamondPlate);
  rampMesh.position.set(-11.6, catwalkY * 0.5 - 0.05, 1.95);
  rampMesh.rotation.x = rampAngle;
  rampMesh.castShadow = true;
  rampMesh.receiveShadow = true;
  rampMesh.userData.surfaceType = 'metal';
  group.add(rampMesh);
  shootables.push(rampMesh);

  // Ramp handrails
  for (const rx of [-10.25, -12.95]) {
    const rRail = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, rampLen), mats.structuralSteel);
    rRail.position.set(rx, catwalkY * 0.5 + 0.9, 1.95);
    rRail.rotation.x = rampAngle;
    group.add(rRail);
  }

  ramps.push({
    minX: -13.1,
    maxX: -10.1,
    minZ: -1.3,
    maxZ: 5.2,
    startY: 0,
    endY: catwalkY + 0.12,
    axis: 'z-',
  });

  // Overhead Steel Hangar Canopy covering the North Wing (z = -14 to -6)
  for (let x = -12; x <= 12; x += 6) {
    // Roof truss beam
    addBox(0.32, 0.45, 8.8, x, 6.5, -9.6, mats.structuralSteel, 'metal', false);
    // Angled steel knee brace
    const brace = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 2.6), mats.structuralSteel);
    brace.position.set(x, 5.7, -12.8);
    brace.rotation.x = Math.PI / 4;
    group.add(brace);
  }
  // Longitudinal purlins + partial corrugated roof leaving atmospheric skylight slats
  addBox(27.6, 0.16, 3.2, 0, 6.82, -12.2, mats.containerOlive, 'metal', false);
  addBox(27.6, 0.16, 2.4, 0, 6.82, -7.2, mats.containerOlive, 'metal', false);

  // =========================================================================
  // 4. INTERIOR BREACH ROOM & TACTICAL COMMAND BAY (NE CORNER)
  // =========================================================================
  // Concrete killhouse partition walls forming a CQB breach room with doorway & window
  addBox(0.42, 3.1, 5.4, 4.2, 1.55, -10.8, mats.brutalistWall, 'concrete');
  addBox(3.6, 3.1, 0.42, 6.0, 1.55, -8.2, mats.brutalistWall, 'concrete');
  addBox(2.4, 3.1, 0.42, 12.2, 1.55, -8.2, mats.brutalistWall, 'concrete');
  // Doorway header above breach entrance (x = 7.8 to 11.0)
  addBox(3.4, 0.75, 0.46, 9.4, 2.75, -8.2, mats.darkConcreteTrim, 'concrete', false);

  // Tactical Command Desk + Glowing LIDAR Monitors inside breach bay
  addBox(2.6, 0.9, 0.9, 9.5, 0.45, -12.8, mats.structuralSteel, 'metal');
  const mon1 = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.65, 0.08), mats.tacticalMonitor);
  mon1.position.set(9.0, 1.35, -13.0);
  mon1.rotation.y = 0.14;
  mon1.userData.surfaceType = 'glass';
  group.add(mon1);
  shootables.push(mon1);

  const mon2 = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.58, 0.08), mats.tacticalMonitor);
  mon2.position.set(10.2, 1.32, -12.95);
  mon2.rotation.y = -0.18;
  mon2.userData.surfaceType = 'glass';
  group.add(mon2);
  shootables.push(mon2);

  // Server rack with glowing status LEDs
  addBox(0.85, 2.3, 0.85, 12.6, 1.15, -12.8, mats.structuralSteel, 'metal');
  const ledColors = [0x22ff99, 0x38bdf8, 0xffaa22, 0xff3344];
  for (let i = 0; i < 6; i++) {
    const ledMat = new THREE.MeshBasicMaterial({ color: ledColors[i % ledColors.length] });
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.03, 0.03), ledMat);
    led.position.set(12.6 - 0.25 + (i % 3) * 0.22, 0.7 + Math.floor(i / 3) * 0.65, -12.35);
    group.add(led);
    blinkingLights.push({ mesh: led, phase: i * 1.4, speed: 3 + i * 0.8 });
  }

  // =========================================================================
  // 5. SHIPPING CONTAINERS & TACTICAL COURTYARD COVER
  // =========================================================================
  const buildShippingContainer = (
    x: number,
    z: number,
    rotY: number,
    mat: THREE.Material,
    length = 6.0,
    width = 2.45,
    height = 2.65
  ) => {
    const cGroup = new THREE.Group();
    cGroup.position.set(x, 0, z);
    cGroup.rotation.y = rotY;

    const body = new THREE.Mesh(new THREE.BoxGeometry(width, height, length), mat);
    body.position.y = height / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    body.userData.surfaceType = 'metal';
    cGroup.add(body);
    shootables.push(body);

    // Heavy corner steel posts & top rails (gives crisp silhouette & specular highlights)
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, height + 0.06, 0.18), mats.structuralSteel);
        post.position.set(sx * (width / 2 - 0.04), height / 2, sz * (length / 2 - 0.04));
        post.castShadow = true;
        cGroup.add(post);
      }
      const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, length + 0.04), mats.structuralSteel);
      topRail.position.set(sx * (width / 2 - 0.04), height, 0);
      cGroup.add(topRail);
    }

    // End locking rods on front face
    for (const lx of [-0.55, -0.22, 0.22, 0.55]) {
      const rod = new THREE.Mesh(
        new THREE.CylinderGeometry(0.025, 0.025, height - 0.25, 8),
        mats.gunmetalChrome
      );
      rod.position.set(lx, height / 2, length / 2 + 0.04);
      cGroup.add(rod);
    }

    group.add(cGroup);
    cGroup.updateMatrixWorld(true);
    // Approximate solid collider box
    const box = new THREE.Box3().setFromObject(body);
    colliders.push(box);
    walkables.push(box);
  };

  // Three iconic angled containers framing central killzone lanes
  buildShippingContainer(-4.8, 0.8, 0.12, mats.containerTeal, 5.8, 2.45, 2.65);
  buildShippingContainer(5.6, -2.4, -0.18, mats.containerRust, 5.6, 2.45, 2.65);
  buildShippingContainer(8.5, 6.8, 1.48, mats.containerOlive, 5.2, 2.45, 2.65);

  // Angled Jersey Concrete Barriers with Hazard Stripes
  const buildJerseyBarrier = (x: number, z: number, rotY: number) => {
    const jGroup = new THREE.Group();
    jGroup.position.set(x, 0, z);
    jGroup.rotation.y = rotY;

    const base = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.42, 0.72), mats.hazardConcrete);
    base.position.y = 0.21;
    const upper = new THREE.Mesh(new THREE.BoxGeometry(2.56, 0.68, 0.42), mats.hazardConcrete);
    upper.position.y = 0.74;
    base.castShadow = upper.castShadow = true;
    base.receiveShadow = upper.receiveShadow = true;
    base.userData.surfaceType = upper.userData.surfaceType = 'concrete';
    jGroup.add(base, upper);
    group.add(jGroup);
    jGroup.updateMatrixWorld(true);

    shootables.push(base, upper);
    colliders.push(new THREE.Box3().setFromObject(jGroup));
  };

  buildJerseyBarrier(-0.5, 5.8, 0.08);
  buildJerseyBarrier(2.4, 5.5, -0.12);
  buildJerseyBarrier(-1.6, -4.6, 0.22);
  buildJerseyBarrier(1.8, -5.2, -0.2);
  buildJerseyBarrier(-8.2, 6.4, 0.45);
  buildJerseyBarrier(10.5, 1.8, -0.35);

  // Stacked Military Ordnance Crates & Pallets
  const buildCrateStack = (x: number, z: number, rotY: number, tall = false) => {
    addBox(1.25, 1.15, 1.25, x, 0.575, z, mats.plywoodCrate, 'wood', true, true, rotY);
    addBox(1.1, 1.0, 1.1, x + 1.32, 0.5, z + 0.15, mats.plywoodCrate, 'wood', true, true, rotY + 0.18);
    if (tall) {
      addBox(0.95, 0.9, 0.95, x + 0.42, 1.58, z + 0.08, mats.plywoodCrate, 'wood', true, true, rotY - 0.25);
    }
  };

  buildCrateStack(-5.2, 7.6, 0.2, true);
  buildCrateStack(0.6, -1.2, -0.15, false);
  buildCrateStack(-8.0, -7.8, 0.05, true);
  buildCrateStack(2.2, -11.8, 0.1, false);
  // Crates up on the catwalk for sniper cover
  addBox(1.05, 0.95, 1.05, -2.2, catwalkY + 0.6, -11.5, mats.plywoodCrate, 'wood', true, true, 0.12);
  addBox(1.05, 0.95, 1.05, 4.5, catwalkY + 0.6, -11.4, mats.plywoodCrate, 'wood', true, true, -0.15);

  // Sculpted Sandbag Emplacement near center lane
  const buildSandbagWall = (cx: number, cz: number, rotY: number) => {
    const sbGroup = new THREE.Group();
    sbGroup.position.set(cx, 0, cz);
    sbGroup.rotation.y = rotY;
    const bagGeo = new THREE.SphereGeometry(0.32, 10, 8);
    bagGeo.scale(1.55, 0.52, 0.85);
    for (let row = 0; row < 3; row++) {
      const count = 4 - (row % 2);
      for (let i = 0; i < count; i++) {
        const bag = new THREE.Mesh(bagGeo, mats.sandbagFabric);
        bag.position.set(
          (i - (count - 1) / 2) * 0.82,
          0.16 + row * 0.28,
          (row % 2) * 0.05
        );
        bag.castShadow = true;
        bag.receiveShadow = true;
        bag.userData.surfaceType = 'concrete';
        sbGroup.add(bag);
        shootables.push(bag);
      }
    }
    group.add(sbGroup);
    sbGroup.updateMatrixWorld(true);
    colliders.push(new THREE.Box3().setFromObject(sbGroup));
  };

  buildSandbagWall(-0.2, 1.4, 0.25);
  buildSandbagWall(4.4, 2.2, -0.4);

  // Reinforced Glass Tactical Observation Booth window on west wall
  addBox(0.25, 1.3, 3.2, -8.6, 0.65, -2.8, mats.darkConcreteTrim, 'concrete');
  const glassPane = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.35, 3.0), mats.glassReinforced);
  glassPane.position.set(-8.6, 1.98, -2.8);
  glassPane.userData.surfaceType = 'glass';
  group.add(glassPane);
  shootables.push(glassPane);
  colliders.push(new THREE.Box3().setFromObject(glassPane));

  // Overhead industrial HVAC piping & cable trays along walls
  const pipeGeo = new THREE.CylinderGeometry(0.16, 0.16, 26, 12);
  pipeGeo.rotateZ(Math.PI / 2);
  for (const py of [5.2, 5.65]) {
    const pipe = new THREE.Mesh(pipeGeo, mats.structuralSteel);
    pipe.position.set(0, py, -half + 0.72);
    group.add(pipe);
  }

  // =========================================================================
  // 6. EXPLOSIVE HAZARD FUEL BARRELS (INTERACTIVE DESTRUCTIBLES!)
  // =========================================================================
  const barrelPositions: [number, number, number][] = [
    [-2.1, 0, -0.8],
    [3.4, 0, -4.1],
    [6.4, 0, 2.4],
    [-6.6, 0, -5.2],
    [0.8, 0, 3.5],
    [7.4, 0, -6.2],
  ];

  barrelPositions.forEach(([bx, by, bz], idx) => {
    const bGroup = new THREE.Group();
    bGroup.position.set(bx, by, bz);

    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 1.05, 18), mats.hazardBarrel);
    cyl.position.y = 0.525;
    cyl.castShadow = true;
    cyl.receiveShadow = true;
    cyl.userData.surfaceType = 'metal';
    cyl.userData.barrelId = idx;
    bGroup.add(cyl);

    // Top & bottom rolled steel rims
    const rimGeo = new THREE.TorusGeometry(0.355, 0.022, 8, 20);
    rimGeo.rotateX(Math.PI / 2);
    const topRim = new THREE.Mesh(rimGeo, mats.structuralSteel);
    topRim.position.y = 1.03;
    const botRim = new THREE.Mesh(rimGeo, mats.structuralSteel);
    botRim.position.y = 0.03;
    bGroup.add(topRim, botRim);

    group.add(bGroup);
    bGroup.updateMatrixWorld(true);
    shootables.push(cyl);

    barrels.push({
      id: idx,
      mesh: bGroup,
      position: new THREE.Vector3(bx, by + 0.55, bz),
      hp: 45,
      exploded: false,
    });
  });

  // =========================================================================
  // 7. DRAMATIC CINEMATIC INDUSTRIAL FLOODLIGHTS & VOLUMETRIC GOD-RAYS
  // =========================================================================
  const addLightTower = (
    x: number,
    z: number,
    aimX: number,
    aimZ: number,
    colorHex: number,
    intensity: number,
    coneIntensity: number
  ) => {
    const poleH = 6.4;
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.12, poleH, 10),
      mats.structuralSteel
    );
    pole.position.set(x, poleH / 2, z);
    pole.castShadow = true;
    group.add(pole);

    // Lamp housing + glowing emissive lens
    const head = new THREE.Group();
    head.position.set(x, poleH, z);
    head.lookAt(aimX, 0.5, aimZ);

    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.34, 0.28), mats.structuralSteel);
    const lensMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colorHex).multiplyScalar(2.6),
    });
    const lens = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.24), lensMat);
    lens.position.z = 0.15;
    head.add(housing, lens);
    group.add(head);

    // Real dynamic light illuminating wet puddles & metallic surfaces
    const pt = new THREE.PointLight(colorHex, intensity, 22, 1.55);
    pt.position.set(x, poleH - 0.35, z);
    group.add(pt);

    // Volumetric atmospheric beam cone angled toward aim target
    const cone = createVolumetricCone(0.32, 3.8, 8.2, colorHex, coneIntensity);
    cone.position.set(x, poleH - 0.1, z);
    const dir = new THREE.Vector3(aimX - x, -poleH + 0.5, aimZ - z).normalize();
    const down = new THREE.Vector3(0, -1, 0);
    cone.quaternion.setFromUnitVectors(down, dir);
    group.add(cone);
  };

  // Warm sodium-vapor floodlights vs cool cyan tactical halogen lights!
  addLightTower(-12.6, 11.8, -4.0, 2.5, 0xff9438, 42, 0.16);
  addLightTower(12.6, 11.8, 4.5, 2.0, 0x56c8ff, 34, 0.14);
  addLightTower(12.6, -12.4, 3.0, -5.0, 0xff8a2b, 38, 0.15);
  addLightTower(-12.6, -12.4, -3.5, -5.5, 0x45d0ff, 34, 0.14);

  // Flickering overhead fluorescent tube lights inside the North Killhouse Bay
  const addTubeFixture = (x: number, y: number, z: number, colorHex: number, seed: number) => {
    const casing = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.08, 0.22), mats.structuralSteel);
    casing.position.set(x, y, z);
    const tubeMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colorHex).multiplyScalar(2.4),
    });
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 1.65, 8), tubeMat);
    tube.rotation.z = Math.PI / 2;
    tube.position.set(x, y - 0.06, z);
    group.add(casing, tube);

    const light = new THREE.PointLight(colorHex, 16, 11, 1.7);
    light.position.set(x, y - 0.25, z);
    group.add(light);
    flickerLights.push({ light, tube, baseInt: 16, seed });
  };

  addTubeFixture(8.8, 3.05, -10.8, 0xd0f4ff, 1.3);
  addTubeFixture(-1.5, 6.2, -10.2, 0xffcfa0, 4.7);
  addTubeFixture(-11.4, 6.1, -6.2, 0xa8e8ff, 8.2);

  // =========================================================================
  // 8. DISTANT INDUSTRIAL SKYLINE SILHOUETTES WITH LIT WINDOWS & ANTENNA MASTS
  // =========================================================================
  const skyCanvas = document.createElement('canvas');
  skyCanvas.width = 256;
  skyCanvas.height = 512;
  const sctx = skyCanvas.getContext('2d')!;
  sctx.fillStyle = '#0c1118';
  sctx.fillRect(0, 0, 256, 512);
  // Subtle concrete panel bands
  sctx.fillStyle = '#121923';
  for (let y = 0; y < 512; y += 24) {
    sctx.fillRect(0, y, 256, 3);
  }
  // Scattered dimly lit warm/cool industrial office & facility windows
  const emCanvas = document.createElement('canvas');
  emCanvas.width = 256;
  emCanvas.height = 512;
  const ectx = emCanvas.getContext('2d')!;
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, 256, 512);
  for (let row = 2; row < 28; row++) {
    for (let col = 1; col < 14; col++) {
      const h = Math.sin(row * 37.2 + col * 19.7) * 43758.5453;
      const r = h - Math.floor(h);
      if (r > 0.78) {
        const warm = r > 0.87;
        const color = warm ? '#ffb86b' : '#7dd3fc';
        sctx.fillStyle = color;
        sctx.fillRect(col * 18, row * 17, 10, 7);
        ectx.fillStyle = warm ? '#c87e38' : '#4a8eb8';
        ectx.fillRect(col * 18, row * 17, 10, 7);
      }
    }
  }
  const skyTex = new THREE.CanvasTexture(skyCanvas);
  skyTex.colorSpace = THREE.SRGBColorSpace;
  const skyEmTex = new THREE.CanvasTexture(emCanvas);
  skyEmTex.colorSpace = THREE.SRGBColorSpace;

  const silhouetteMat = new THREE.MeshStandardMaterial({
    map: skyTex,
    emissiveMap: skyEmTex,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.75,
    roughness: 0.88,
    metalness: 0.25,
  });
  const skylineSpecs: [number, number, number, number, number][] = [
    [-34, 15, -42, 14, 30],
    [-12, 19, -48, 18, 38],
    [18, 13, -44, 16, 26],
    [42, 22, -32, 14, 44],
    [46, 14, 10, 18, 28],
    [-44, 17, 14, 16, 34],
    [-26, 12, 44, 20, 24],
    [22, 16, 46, 18, 32],
  ];
  for (const [sx, sy, sz, sw, sh] of skylineSpecs) {
    const bldg = new THREE.Mesh(new THREE.BoxGeometry(sw, sh, sw * 0.75), silhouetteMat);
    bldg.position.set(sx, sy - 2, sz);
    group.add(bldg);

    // Rooftop industrial penthouse / HVAC box + radio mast with aviation beacon
    const roofBox = new THREE.Mesh(
      new THREE.BoxGeometry(sw * 0.42, 2.8, sw * 0.35),
      mats.darkConcreteTrim
    );
    roofBox.position.set(sx - sw * 0.15, sh - 1.5, sz);
    group.add(roofBox);

    if (sh >= 28) {
      const mastH = 7.5;
      const mast = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.22, mastH, 6),
        mats.structuralSteel
      );
      mast.position.set(sx + sw * 0.2, sh - 2 + mastH / 2, sz);
      group.add(mast);

      const beacon = new THREE.Mesh(
        new THREE.SphereGeometry(0.35, 8, 8),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(4.5, 0.25, 0.2) })
      );
      beacon.position.set(sx + sw * 0.2, sh - 2 + mastH, sz);
      group.add(beacon);
      blinkingLights.push({ mesh: beacon, phase: sx * 0.2, speed: 2.2 });
    }
  }

  scene.add(group);

  // Spawn & tactical AI navigation points
  const playerSpawn = new THREE.Vector3(0, 0, 11.4);

  const enemySpawns = [
    new THREE.Vector3(-8.2, 0, -9.2),
    new THREE.Vector3(8.8, 0, -10.5),
    new THREE.Vector3(1.2, 0, -8.5),
    new THREE.Vector3(-6.5, catwalkY + 0.12, -11.4),
    new THREE.Vector3(5.8, catwalkY + 0.12, -11.4),
    new THREE.Vector3(10.8, 0, -1.5),
    new THREE.Vector3(-9.0, 0, -1.8),
    new THREE.Vector3(-1.5, 0, -3.5),
  ];

  const coverNodes = [
    new THREE.Vector3(-2.0, 0, 4.5),
    new THREE.Vector3(3.0, 0, 4.0),
    new THREE.Vector3(-1.5, 0, -3.6),
    new THREE.Vector3(2.2, 0, -4.2),
    new THREE.Vector3(8.5, 0, -5.8),
    new THREE.Vector3(-7.6, 0, -5.5),
    new THREE.Vector3(9.8, 0, 1.0),
    new THREE.Vector3(-8.2, 0, 4.8),
    new THREE.Vector3(-4.0, catwalkY + 0.12, -11.2),
    new THREE.Vector3(3.5, catwalkY + 0.12, -11.2),
  ];

  const trialTargetSlots = [
    { pos: new THREE.Vector3(-1.8, 0, 3.2), rotY: 0.15 },
    { pos: new THREE.Vector3(3.2, 0, 2.8), rotY: -0.25 },
    { pos: new THREE.Vector3(-7.6, 0, 2.6), rotY: 0.4 },
    { pos: new THREE.Vector3(-1.2, 0, -2.8), rotY: 0.05 },
    { pos: new THREE.Vector3(2.5, 0, -6.4), rotY: -0.1 },
    { pos: new THREE.Vector3(8.8, 0, -9.8), rotY: -0.3 },
    { pos: new THREE.Vector3(-6.2, 0, -8.5), rotY: 0.3 },
    { pos: new THREE.Vector3(0.4, catwalkY + 0.12, -10.8), rotY: 0 },
    { pos: new THREE.Vector3(-6.8, catwalkY + 0.12, -10.8), rotY: 0.2 },
    { pos: new THREE.Vector3(9.8, 0, 2.4), rotY: -0.45 },
  ];

  const update = (elapsed: number) => {
    for (const b of blinkingLights) {
      b.mesh.visible = Math.sin(elapsed * b.speed + b.phase) > 0.15;
    }
    for (const f of flickerLights) {
      const wave = Math.sin(elapsed * 23 + f.seed) * Math.sin(elapsed * 7.3 + f.seed * 2);
      const dip = wave > 0.86 ? 0.35 : 1.0;
      f.light.intensity = f.baseInt * dip;
      f.tube.visible = dip > 0.5;
    }
  };

  return {
    group,
    colliders,
    walkables,
    ramps,
    shootables,
    barrels,
    playerSpawn,
    enemySpawns,
    coverNodes,
    trialTargetSlots,
    update,
  };
}
