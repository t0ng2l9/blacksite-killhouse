import * as THREE from 'three';
import { MaterialLibrary } from '../textures/PBRTextures';
import { SoundEngine } from '../audio/SoundEngine';

export interface WeaponState {
  mag: number;
  maxMag: number;
  reserve: number;
  fireMode: 'AUTO' | 'SEMI';
  suppressed: boolean;
  laserOn: boolean;
  flashlightOn: boolean;
  isReloading: boolean;
  adsFactor: number;
}

/**
 * AAA-detail MK-18 MOD-X Tactical Carbine viewmodel.
 * Built from 50+ precision PBR sub-meshes with animated bolt blowback, EXPS-3 glowing
 * holographic reticle, toggleable suppressor, live PEQ-15 world-raycast laser dot,
 * weapon-mounted LED spotlight, procedural spring recoil, ADS, reload, and inspect.
 */
export class TacticalRifle {
  public readonly root = new THREE.Group();
  public readonly weaponPivot = new THREE.Group();
  public readonly state: WeaponState = {
    mag: 30,
    maxMag: 30,
    reserve: 180,
    fireMode: 'AUTO',
    suppressed: true,
    laserOn: true,
    flashlightOn: false,
    isReloading: false,
    adsFactor: 0,
  };

  private boltMesh!: THREE.Mesh;
  private magGroup!: THREE.Group;
  private suppressorGroup!: THREE.Group;
  private muzzleFlashGroup!: THREE.Group;
  private muzzleLight!: THREE.PointLight;
  private flashlight!: THREE.SpotLight;
  private flashlightTarget!: THREE.Object3D;
  private laserBeamMesh!: THREE.Mesh;
  private laserDotMesh!: THREE.Mesh;
  private laserOriginLocal = new THREE.Vector3(0.032, 0.048, -0.34);
  private muzzleOriginLocal = new THREE.Vector3(0, 0.024, -0.62);
  private ejectionPortLocal = new THREE.Vector3(0.025, 0.032, -0.04);

  // Procedural spring-damper animation states
  private recoilPos = new THREE.Vector3();
  private recoilVel = new THREE.Vector3();
  private recoilRot = new THREE.Vector3();
  private recoilRotVel = new THREE.Vector3();
  private sway = new THREE.Vector2();
  private bobPhase = 0;
  private boltKick = 0;
  private muzzleFlashTimer = 0;
  private fireCooldown = 0;
  private reloadTimer = 0;
  private reloadDuration = 1.85;
  private reloadStageTriggered = 0;
  private inspectTimer = 0;
  private sprintBlend = 0;

  // Hip-fire vs true Aim-Down-Sights offsets
  // Sight reticle sits at local (0, 0.095, -0.06), so ADS places pivot at (0, -0.095, -0.175)
  private readonly hipPos = new THREE.Vector3(0.185, -0.175, -0.33);
  private readonly adsPos = new THREE.Vector3(0.0, -0.096, -0.22);

  constructor(
    camera: THREE.PerspectiveCamera,
    scene: THREE.Scene,
    mats: MaterialLibrary
  ) {
    this.root.add(this.weaponPivot);
    camera.add(this.root);

    this.buildRifleGeometry(mats);
    this.buildLaserAndFlashlight(scene);
    this.weaponPivot.position.copy(this.hipPos);
  }

  private buildRifleGeometry(mats: MaterialLibrary): void {
    const gun = this.weaponPivot;

    // Materials
    const darkMetal = mats.gunmetalAnodized;
    const chrome = mats.gunmetalChrome;
    const polymer = mats.carbonPolymer;
    const gripMat = mats.rubberGrip;
    const fdeMat = new THREE.MeshStandardMaterial({
      color: 0x6f5e48, // Flat Dark Earth tactical accents
      roughness: 0.56,
      metalness: 0.18,
      envMapIntensity: 1.1,
    });
    const gloveMat = new THREE.MeshStandardMaterial({
      color: 0x26292d,
      roughness: 0.85,
      metalness: 0.04,
    });
    const sleeveMat = new THREE.MeshStandardMaterial({
      color: 0x30373c,
      roughness: 0.9,
      metalness: 0.02,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd9a84e,
      roughness: 0.25,
      metalness: 0.92,
    });

    // --- 1. UPPER & LOWER FORGED RECEIVER ---
    const upperRec = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.046, 0.22), darkMetal);
    upperRec.position.set(0, 0.025, -0.04);
    gun.add(upperRec);

    const lowerRec = new THREE.Mesh(new THREE.BoxGeometry(0.041, 0.042, 0.175), darkMetal);
    lowerRec.position.set(0, -0.015, -0.025);
    gun.add(lowerRec);

    // Flared magwell bevel
    const magwell = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.044, 0.072), darkMetal);
    magwell.position.set(0, -0.026, -0.088);
    gun.add(magwell);

    // Brass deflector & forward assist on right side
    const deflector = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.022, 0.018), darkMetal);
    deflector.position.set(0.026, 0.026, 0.018);
    const fwdAssist = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.009, 0.026, 10), darkMetal);
    fwdAssist.rotation.x = Math.PI / 2;
    fwdAssist.rotation.z = -0.35;
    fwdAssist.position.set(0.026, 0.018, 0.045);
    gun.add(deflector, fwdAssist);

    // Animated reciprocating Bolt Carrier Group (chrome steel visible inside ejection port)
    this.boltMesh = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.018, 0.078), chrome);
    this.boltMesh.position.set(0.021, 0.026, -0.036);
    gun.add(this.boltMesh);

    // Charging handle T-latch
    const chHandle = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.011, 0.018), darkMetal);
    chHandle.position.set(0, 0.046, 0.074);
    gun.add(chHandle);

    // Trigger guard & curved trigger
    const trigGuard = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.005, 0.055), darkMetal);
    trigGuard.position.set(0, -0.054, -0.02);
    const trigger = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.022, 0.008), chrome);
    trigger.position.set(0, -0.042, -0.018);
    trigger.rotation.x = 0.25;
    gun.add(trigGuard, trigger);

    // Fire selector switch (left side, visible to player!)
    const selector = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.008, 0.022), fdeMat);
    selector.position.set(-0.024, -0.014, 0.02);
    selector.rotation.x = 0.4;
    gun.add(selector);

    // --- 2. FREE-FLOAT M-LOK / QUAD-RAIL HANDGUARD ---
    const hgLength = 0.285;
    const handguard = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.052, hgLength), fdeMat);
    handguard.position.set(0, 0.024, -0.295);
    gun.add(handguard);

    // Top Picatinny continuous rail with machined notches
    const railBase = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.01, 0.49), darkMetal);
    railBase.position.set(0, 0.053, -0.19);
    gun.add(railBase);

    for (let i = 0; i < 22; i++) {
      const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.006, 0.011), darkMetal);
      tooth.position.set(0, 0.058, 0.04 - i * 0.021);
      gun.add(tooth);
    }

    // M-LOK dark cooling vent slots along left & right handguard faces
    const ventMat = new THREE.MeshBasicMaterial({ color: 0x090b0e });
    for (let i = 0; i < 5; i++) {
      for (const side of [-1, 1]) {
        const vent = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.011, 0.036), ventMat);
        vent.position.set(side * 0.0245, 0.024, -0.19 - i * 0.05);
        gun.add(vent);
      }
    }

    // Rubberized carbon rail cover panels
    for (const side of [-1, 1]) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.022, 0.14), polymer);
      panel.position.set(side * 0.026, 0.024, -0.26);
      gun.add(panel);
    }

    // Angled Foregrip under handguard
    const afg = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.032, 0.11), gripMat);
    afg.position.set(0, -0.016, -0.28);
    afg.rotation.x = 0.22;
    gun.add(afg);

    // --- 3. FLUTED BARREL, FLASH HIDER & DETACHABLE SUPPRESSOR ---
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.012, 0.21, 14), darkMetal);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.024, -0.49);
    gun.add(barrel);

    // Gas block + stainless steel gas tube
    const gasBlock = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.036, 0.03), darkMetal);
    gasBlock.position.set(0, 0.032, -0.42);
    gun.add(gasBlock);

    // Slotted tactical muzzle brake
    const brake = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.013, 0.055, 12), chrome);
    brake.rotation.x = Math.PI / 2;
    brake.position.set(0, 0.024, -0.595);
    gun.add(brake);

    // QDC Tactical Suppressor (toggleable with V)
    this.suppressorGroup = new THREE.Group();
    const supBody = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.165, 18), darkMetal);
    supBody.rotation.x = Math.PI / 2;
    supBody.position.set(0, 0.024, -0.65);
    const supCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.0235, 0.0235, 0.028, 16), fdeMat);
    supCollar.rotation.x = Math.PI / 2;
    supCollar.position.set(0, 0.024, -0.578);
    const supCap = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.021, 0.014, 16), chrome);
    supCap.rotation.x = Math.PI / 2;
    supCap.position.set(0, 0.024, -0.736);
    this.suppressorGroup.add(supBody, supCollar, supCap);
    gun.add(this.suppressorGroup);

    // --- 4. EXPS-3 HOLOGRAPHIC OPTIC WITH GLOWING RETICLE ---
    const opticGroup = new THREE.Group();
    opticGroup.position.set(0, 0.062, -0.06);

    const optBase = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.016, 0.088), fdeMat);
    optBase.position.set(0, 0.008, 0);
    opticGroup.add(optBase);

    // Protective outer hood (left, right, top — leaves clean unobstructed glass sight window!)
    const hoodLeft = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.044, 0.056), fdeMat);
    hoodLeft.position.set(-0.021, 0.036, 0.004);
    const hoodRight = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.044, 0.056), fdeMat);
    hoodRight.position.set(0.021, 0.036, 0.004);
    const hoodTop = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.006, 0.056), fdeMat);
    hoodTop.position.set(0, 0.058, 0.004);
    const batteryPod = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.038, 12), darkMetal);
    batteryPod.rotation.z = Math.PI / 2;
    batteryPod.position.set(0, 0.017, -0.032);
    opticGroup.add(hoodLeft, hoodRight, hoodTop, batteryPod);

    // Anti-reflective holographic optic glass lens
    const lensMat = new THREE.MeshPhysicalMaterial({
      color: 0x88d4ff,
      roughness: 0.06,
      metalness: 0.1,
      transparent: true,
      opacity: 0.16,
      envMapIntensity: 2.0,
      depthWrite: false,
    });
    const lens = new THREE.Mesh(new THREE.PlaneGeometry(0.036, 0.038), lensMat);
    lens.position.set(0, 0.035, 0.004);
    opticGroup.add(lens);

    // Crisp glowing EOTech 65-MOA circle-dot reticle (drawn on crisp canvas texture)
    const retTex = this.createHoloReticleTexture();
    const retMat = new THREE.MeshBasicMaterial({
      map: retTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      color: new THREE.Color(3.2, 0.25, 0.22), // HDR emissive red so it blooms gently!
    });
    const reticle = new THREE.Mesh(new THREE.PlaneGeometry(0.024, 0.024), retMat);
    reticle.position.set(0, 0.034, -0.012);
    opticGroup.add(reticle);
    gun.add(opticGroup);

    // --- 5. PEQ-15 TACTICAL LASER BOX & SIDE LED FLASHLIGHT ---
    const peq = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.022, 0.072), fdeMat);
    peq.position.set(0.006, 0.068, -0.34);
    const peqEmitter = new THREE.Mesh(
      new THREE.CylinderGeometry(0.004, 0.004, 0.008, 8),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(3.5, 0.1, 0.1) })
    );
    peqEmitter.rotation.x = Math.PI / 2;
    peqEmitter.position.set(0.02, 0.068, -0.378);
    gun.add(peq, peqEmitter);

    // Side tactical flashlight housing on right rail
    const flBody = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.011, 0.11, 12), darkMetal);
    flBody.rotation.x = Math.PI / 2;
    flBody.position.set(0.036, 0.024, -0.36);
    const flBezel = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.013, 0.024, 12), chrome);
    flBezel.rotation.x = Math.PI / 2;
    flBezel.position.set(0.036, 0.024, -0.422);
    gun.add(flBody, flBezel);

    // --- 6. CURVED PMAG 30-RD MAGAZINE WITH BRASS AMMO WINDOW ---
    this.magGroup = new THREE.Group();
    this.magGroup.position.set(0, -0.085, -0.092);

    const magUpper = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.08, 0.06), polymer);
    const magLower = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.085, 0.06), polymer);
    magLower.position.set(0, -0.072, -0.012);
    magLower.rotation.x = -0.18;
    const magBase = new THREE.Mesh(new THREE.BoxGeometry(0.033, 0.014, 0.066), fdeMat);
    magBase.position.set(0, -0.115, -0.02);
    magBase.rotation.x = -0.18;
    // Translucent window with brass cartridges visible
    const ammoStrip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.044, 0.018), brassMat);
    ammoStrip.position.set(0, -0.05, -0.008);
    this.magGroup.add(magUpper, magLower, magBase, ammoStrip);
    gun.add(this.magGroup);

    // --- 7. ERGONOMIC PISTOL GRIP & SOPMOD BUTTSTOCK ---
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.11, 0.046), gripMat);
    grip.position.set(0, -0.08, 0.04);
    grip.rotation.x = -0.32;
    gun.add(grip);

    const bufferTube = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.2, 12), darkMetal);
    bufferTube.rotation.x = Math.PI / 2;
    bufferTube.position.set(0, 0.022, 0.16);
    const stockBody = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.105, 0.16), fdeMat);
    stockBody.position.set(0, -0.005, 0.22);
    gun.add(bufferTube, stockBody);

    // --- 8. TACTICAL GLOVED HANDS & OPERATOR FOREARM SLEEVES ---
    // Support hand C-clamping the handguard cleanly with wrist cuff & long forearm extending off-screen
    const leftPalm = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.056, 0.078), gloveMat);
    leftPalm.position.set(-0.016, -0.016, -0.278);
    leftPalm.rotation.z = 0.22;
    const leftThumb = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.054), gloveMat);
    leftThumb.position.set(-0.026, 0.032, -0.268);
    leftThumb.rotation.z = -0.32;
    const leftWrist = new THREE.Mesh(new THREE.SphereGeometry(0.038, 12, 10), gloveMat);
    leftWrist.position.set(-0.042, -0.045, -0.245);
    const leftArm = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.054, 0.62, 14), sleeveMat);
    // Align cylinder cleanly from wrist back toward operator's left shoulder
    const wristPt = new THREE.Vector3(-0.042, -0.045, -0.245);
    const shoulderPt = new THREE.Vector3(-0.34, -0.34, 0.22);
    leftArm.position.copy(wristPt).lerp(shoulderPt, 0.5);
    leftArm.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3().subVectors(wristPt, shoulderPt).normalize()
    );
    gun.add(leftPalm, leftThumb, leftWrist, leftArm);

    // Firing hand gripping pistol grip + forearm extending naturally to right shoulder
    const rightPalm = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.074, 0.064), gloveMat);
    rightPalm.position.set(0.008, -0.078, 0.042);
    rightPalm.rotation.x = -0.3;
    const rightWrist = new THREE.Mesh(new THREE.SphereGeometry(0.038, 12, 10), gloveMat);
    rightWrist.position.set(0.016, -0.102, 0.082);
    const rightArm = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.054, 0.55, 14), sleeveMat);
    const rWristPt = new THREE.Vector3(0.016, -0.102, 0.082);
    const rShoulderPt = new THREE.Vector3(0.24, -0.32, 0.48);
    rightArm.position.copy(rWristPt).lerp(rShoulderPt, 0.5);
    rightArm.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3().subVectors(rWristPt, rShoulderPt).normalize()
    );
    gun.add(rightPalm, rightWrist, rightArm);

    // --- 9. 3D VOLUMETRIC MUZZLE FLASH + DYNAMIC LIGHT ---
    this.muzzleFlashGroup = new THREE.Group();
    this.muzzleFlashGroup.position.copy(this.muzzleOriginLocal);
    const flashTex = this.createMuzzleFlashTexture();
    const flashMat = new THREE.MeshBasicMaterial({
      map: flashTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      color: new THREE.Color(3.5, 2.2, 0.9),
    });
    for (let i = 0; i < 3; i++) {
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.26), flashMat);
      plane.rotation.z = (i * Math.PI) / 3;
      plane.rotation.y = i === 2 ? 0 : Math.PI / 2;
      plane.position.z = i === 2 ? -0.04 : -0.11;
      this.muzzleFlashGroup.add(plane);
    }
    this.muzzleFlashGroup.visible = false;
    gun.add(this.muzzleFlashGroup);

    this.muzzleLight = new THREE.PointLight(0xffb055, 0, 12, 1.8);
    this.muzzleLight.position.set(0, 0.03, -0.78);
    gun.add(this.muzzleLight);
  }

  private buildLaserAndFlashlight(scene: THREE.Scene): void {
    // High-lumen tactical flashlight
    this.flashlight = new THREE.SpotLight(0xeef6ff, 0, 32, Math.PI / 6.2, 0.48, 1.4);
    this.flashlight.position.set(0.036, 0.024, -0.44);
    this.flashlightTarget = new THREE.Object3D();
    this.flashlightTarget.position.set(0.036, 0.024, -10);
    this.weaponPivot.add(this.flashlight, this.flashlightTarget);
    this.flashlight.target = this.flashlightTarget;

    // Volumetric red laser beam cylinder extending from PEQ-15
    const beamGeo = new THREE.CylinderGeometry(0.0014, 0.0014, 1, 6, 1, true);
    beamGeo.rotateX(Math.PI / 2);
    beamGeo.translate(0, 0, -0.5);
    const beamMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.5, 0.08, 0.08),
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.laserBeamMesh = new THREE.Mesh(beamGeo, beamMat);
    this.laserBeamMesh.position.set(0.02, 0.068, -0.38);
    this.weaponPivot.add(this.laserBeamMesh);

    // Bright blooming laser dot placed directly on world impact surface
    const dotMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(4.5, 0.18, 0.18),
      transparent: true,
      opacity: 0.95,
      depthTest: true,
    });
    this.laserDotMesh = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 8), dotMat);
    this.laserDotMesh.visible = false;
    scene.add(this.laserDotMesh);
  }

  private createHoloReticleTexture(): THREE.CanvasTexture {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, size, size);

    const c = size / 2;
    ctx.strokeStyle = '#ff3838';
    ctx.fillStyle = '#ff4444';
    ctx.lineWidth = 5;

    // Outer 65-MOA EOTech ring
    ctx.beginPath();
    ctx.arc(c, c, 72, 0, Math.PI * 2);
    ctx.stroke();

    // 4 cardinal stadia ticks
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      ctx.beginPath();
      ctx.moveTo(c + dx * 56, c + dy * 56);
      ctx.lineTo(c + dx * 92, c + dy * 92);
      ctx.stroke();
    }

    // Precision 1-MOA center dot
    ctx.beginPath();
    ctx.arc(c, c, 6, 0, Math.PI * 2);
    ctx.fill();

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createMuzzleFlashTexture(): THREE.CanvasTexture {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const c = size / 2;

    const grad = ctx.createRadialGradient(c, c, 4, c, c, c);
    grad.addColorStop(0, 'rgba(255, 252, 235, 1)');
    grad.addColorStop(0.22, 'rgba(255, 196, 95, 0.92)');
    grad.addColorStop(0.55, 'rgba(255, 108, 30, 0.35)');
    grad.addColorStop(1, 'rgba(255, 60, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    // Sharp supersonic gas spikes
    ctx.fillStyle = 'rgba(255, 230, 170, 0.75)';
    for (let i = 0; i < 6; i++) {
      ctx.save();
      ctx.translate(c, c);
      ctx.rotate((i * Math.PI) / 3);
      ctx.beginPath();
      ctx.moveTo(0, -12);
      ctx.lineTo(118, 0);
      ctx.lineTo(0, 12);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  public addLookSway(dx: number, dy: number): void {
    const mult = 1 - this.state.adsFactor * 0.72;
    this.sway.x = THREE.MathUtils.clamp(this.sway.x - dx * 0.00028 * mult, -0.04, 0.04);
    this.sway.y = THREE.MathUtils.clamp(this.sway.y + dy * 0.00028 * mult, -0.035, 0.035);
  }

  public toggleSuppressor(sound: SoundEngine): void {
    this.state.suppressed = !this.state.suppressed;
    this.suppressorGroup.visible = this.state.suppressed;
    sound.playToggleClick();
  }

  public toggleLaser(sound: SoundEngine): void {
    this.state.laserOn = !this.state.laserOn;
    sound.playToggleClick();
  }

  public toggleFlashlight(sound: SoundEngine): void {
    this.state.flashlightOn = !this.state.flashlightOn;
    this.flashlight.intensity = this.state.flashlightOn ? 48 : 0;
    sound.playToggleClick();
  }

  public toggleFireMode(sound: SoundEngine): void {
    this.state.fireMode = this.state.fireMode === 'AUTO' ? 'SEMI' : 'AUTO';
    sound.playToggleClick();
  }

  public startInspect(): void {
    if (!this.state.isReloading && this.inspectTimer <= 0) {
      this.inspectTimer = 2.6;
    }
  }

  public startReload(sound: SoundEngine): boolean {
    if (this.state.isReloading || this.state.mag >= this.state.maxMag || this.state.reserve <= 0) {
      return false;
    }
    this.state.isReloading = true;
    this.reloadTimer = 0;
    this.reloadStageTriggered = 0;
    this.inspectTimer = 0;
    sound.playReloadStage('magOut');
    return true;
  }

  public canFire(): boolean {
    return !this.state.isReloading && this.fireCooldown <= 0;
  }

  /**
   * Fires a round if possible. Returns recoil pitch/yaw kicks to apply to the camera,
   * or null if unable to fire.
   */
  public triggerShot(sound: SoundEngine): { pitchKick: number; yawKick: number; muzzleWorld: THREE.Vector3; ejectWorld: THREE.Vector3 } | null {
    if (!this.canFire()) return null;

    if (this.state.mag <= 0) {
      this.fireCooldown = 0.22;
      sound.playDryFire();
      return null;
    }

    this.state.mag--;
    this.fireCooldown = 0.092; // ~650 RPM authentic MK-18 cadence
    this.inspectTimer = 0;

    // Weapon visual recoil impulse
    const adsMod = 1 - this.state.adsFactor * 0.45;
    const supMod = this.state.suppressed ? 0.85 : 1.0;
    this.recoilVel.z += 0.58 * adsMod * supMod;
    this.recoilVel.y += 0.08 * adsMod;
    this.recoilRotVel.x += 2.6 * adsMod * supMod;
    this.recoilRotVel.z += (Math.random() - 0.5) * 2.4 * adsMod;

    // Bolt cycle & muzzle flash
    this.boltKick = 1.0;
    this.muzzleFlashTimer = this.state.suppressed ? 0.028 : 0.048;
    this.muzzleFlashGroup.visible = true;
    const flashScale = this.state.suppressed ? 0.42 : 1.0 + Math.random() * 0.35;
    this.muzzleFlashGroup.scale.setScalar(flashScale);
    this.muzzleFlashGroup.rotation.z = Math.random() * Math.PI * 2;
    this.muzzleFlashGroup.position.z = this.state.suppressed ? -0.74 : -0.62;
    this.muzzleLight.intensity = this.state.suppressed ? 6.5 : 22;

    sound.playGunshot(this.state.suppressed);

    // Compute world muzzle & ejection port positions for tracers + brass shell casings
    this.weaponPivot.updateMatrixWorld(true);
    const muzzleWorld = this.muzzleOriginLocal
      .clone()
      .setZ(this.state.suppressed ? -0.75 : -0.62)
      .applyMatrix4(this.weaponPivot.matrixWorld);
    const ejectWorld = this.ejectionPortLocal
      .clone()
      .applyMatrix4(this.weaponPivot.matrixWorld);

    return {
      pitchKick: (0.014 + Math.random() * 0.005) * adsMod * supMod,
      yawKick: (Math.random() - 0.5) * 0.009 * adsMod * supMod,
      muzzleWorld,
      ejectWorld,
    };
  }

  public update(
    dt: number,
    elapsed: number,
    isAiming: boolean,
    isMoving: boolean,
    isSprinting: boolean,
    sound: SoundEngine,
    laserRayTargets: THREE.Object3D[],
    raycaster: THREE.Raycaster
  ): void {
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);

    // Smooth ADS transition (cancels sprint & inspect)
    const targetAds = isAiming && !this.state.isReloading && !isSprinting ? 1 : 0;
    this.state.adsFactor += (targetAds - this.state.adsFactor) * Math.min(1, dt * 15);
    if (targetAds > 0.5) this.inspectTimer = 0;

    // Sprint low-ready cant blend
    const targetSprint = isSprinting && !this.state.isReloading ? 1 : 0;
    this.sprintBlend += (targetSprint - this.sprintBlend) * Math.min(1, dt * 10);

    // Spring-damper recoil recovery
    const stiffness = 190;
    const damping = 18;
    this.recoilVel.addScaledVector(this.recoilPos, -stiffness * dt);
    this.recoilVel.multiplyScalar(Math.exp(-damping * dt));
    this.recoilPos.addScaledVector(this.recoilVel, dt);

    this.recoilRotVel.addScaledVector(this.recoilRot, -stiffness * dt);
    this.recoilRotVel.multiplyScalar(Math.exp(-damping * dt));
    this.recoilRot.addScaledVector(this.recoilRotVel, dt);

    // Bolt return animation
    this.boltKick = Math.max(0, this.boltKick - dt * 16);
    this.boltMesh.position.z = -0.036 + this.boltKick * 0.052;

    // Muzzle flash decay
    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer -= dt;
      if (this.muzzleFlashTimer <= 0) {
        this.muzzleFlashGroup.visible = false;
        this.muzzleLight.intensity = 0;
      }
    }

    // Mouse look sway spring back to 0
    this.sway.multiplyScalar(Math.exp(-dt * 11));

    // Walk/sprint/breath bobbing
    const bobSpeed = isSprinting ? 13.5 : isMoving ? 9.2 : 1.6;
    this.bobPhase += dt * bobSpeed;
    const bobScale = (isSprinting ? 0.015 : isMoving ? 0.0085 : 0.0018) * (1 - this.state.adsFactor * 0.82);
    const bobX = Math.cos(this.bobPhase) * bobScale;
    const bobY = Math.abs(Math.sin(this.bobPhase)) * bobScale * 1.15;

    // Base interpolated position between hip and ADS
    const basePos = new THREE.Vector3().lerpVectors(this.hipPos, this.adsPos, this.state.adsFactor);
    basePos.x += this.sway.x + bobX + this.recoilPos.x;
    basePos.y += this.sway.y - bobY + this.recoilPos.y;
    basePos.z += this.recoilPos.z;

    let rotX = this.recoilRot.x + this.sway.y * 1.1;
    let rotY = -this.sway.x * 1.3;
    let rotZ = this.recoilRot.z - this.sway.x * 2.2;

    // Apply tactical sprint low-ready cant
    basePos.x -= this.sprintBlend * 0.07;
    basePos.y -= this.sprintBlend * 0.065;
    rotX -= this.sprintBlend * 0.24;
    rotY += this.sprintBlend * 0.48;
    rotZ += this.sprintBlend * 0.16;

    // Reload multi-stage animation
    this.magGroup.position.set(0, -0.085, -0.092);
    if (this.state.isReloading) {
      this.reloadTimer += dt;
      const t = this.reloadTimer / this.reloadDuration;
      const tilt = Math.sin(Math.min(1, t * 1.15) * Math.PI);
      basePos.y -= tilt * 0.05;
      rotZ += tilt * 0.48;
      rotX += tilt * 0.22;

      if (t < 0.38) {
        // Pull old mag out
        const p = t / 0.38;
        this.magGroup.position.y = -0.085 - p * 0.26;
      } else if (t < 0.72) {
        // Insert fresh mag
        const p = (t - 0.38) / 0.34;
        this.magGroup.position.y = -0.345 + p * 0.26;
        if (this.reloadStageTriggered < 1 && t > 0.65) {
          this.reloadStageTriggered = 1;
          sound.playReloadStage('magIn');
        }
      } else {
        // Bolt release slap!
        if (this.reloadStageTriggered < 2 && t > 0.78) {
          this.reloadStageTriggered = 2;
          sound.playReloadStage('boltSlap');
          this.boltKick = 0.85;
        }
      }

      if (this.reloadTimer >= this.reloadDuration) {
        const needed = this.state.maxMag - this.state.mag;
        const load = Math.min(needed, this.state.reserve);
        this.state.mag += load;
        this.state.reserve -= load;
        this.state.isReloading = false;
      }
    } else if (this.inspectTimer > 0) {
      // Smooth AAA Weapon Inspect Showcase animation (T key)
      this.inspectTimer = Math.max(0, this.inspectTimer - dt);
      const u = 1 - this.inspectTimer / 2.6;
      const env = Math.sin(u * Math.PI);
      const twist = Math.sin(u * Math.PI * 2) * 0.45;
      basePos.x -= env * 0.07;
      basePos.y += env * 0.03;
      basePos.z += env * 0.05;
      rotY += env * 0.75 + twist * 0.3;
      rotZ -= env * 0.42 - twist * 0.4;
      rotX += env * 0.14;
    }

    this.weaponPivot.position.copy(basePos);
    this.weaponPivot.rotation.set(rotX, rotY, rotZ);

    // Live PEQ-15 tactical laser world raycast!
    if (this.state.laserOn && !this.state.isReloading && this.sprintBlend < 0.4) {
      this.weaponPivot.updateMatrixWorld(true);
      const start = this.laserOriginLocal.clone().applyMatrix4(this.weaponPivot.matrixWorld);
      const forward = new THREE.Vector3(0, 0, -1)
        .applyQuaternion(this.weaponPivot.getWorldQuaternion(new THREE.Quaternion()))
        .normalize();

      raycaster.set(start, forward);
      raycaster.far = 45;
      const hits = raycaster.intersectObjects(laserRayTargets, false);
      const dist = hits.length > 0 ? hits[0].distance : 40;

      this.laserBeamMesh.visible = true;
      this.laserBeamMesh.scale.set(1, 1, Math.max(0.1, dist));

      if (hits.length > 0) {
        this.laserDotMesh.visible = true;
        this.laserDotMesh.position.copy(hits[0].point).addScaledVector(forward, -0.015);
        const pulse = 0.9 + Math.sin(elapsed * 22) * 0.12;
        this.laserDotMesh.scale.setScalar(pulse);
      } else {
        this.laserDotMesh.visible = false;
      }
    } else {
      this.laserBeamMesh.visible = false;
      this.laserDotMesh.visible = false;
    }
  }
}
