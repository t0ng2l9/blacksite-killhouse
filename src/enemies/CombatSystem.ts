import * as THREE from 'three';
import { MaterialLibrary } from '../textures/PBRTextures';
import { LevelData } from '../level/KillhouseLevel';
import { EffectsSystem } from '../effects/EffectsSystem';
import { SoundEngine } from '../audio/SoundEngine';

export type GameMode = 'combat' | 'trial';

export interface CombatTarget {
  id: number;
  kind: 'sentinel' | 'drone' | 'steel_target';
  group: THREE.Group;
  hp: number;
  maxHp: number;
  alive: boolean;
  hitMeshes: THREE.Mesh[];
  position: THREE.Vector3;
  // AI fields
  targetNode: THREE.Vector3;
  fireCooldown: number;
  strafeDir: number;
  strafeTimer: number;
  hoverBaseY: number;
  rotors?: THREE.Mesh[];
  visorMat?: THREE.MeshBasicMaterial;
  hitFlashTimer: number;
  knockAngle: number;
}

export class CombatSystem {
  public targets: CombatTarget[] = [];
  public wave = 1;
  public score = 0;
  public mode: GameMode = 'combat';
  public trialComplete = false;

  private scene: THREE.Scene;
  private mats: MaterialLibrary;
  private level: LevelData;
  private nextId = 1;
  private waveClearDelay = 0;
  private raycaster = new THREE.Raycaster();

  constructor(scene: THREE.Scene, mats: MaterialLibrary, level: LevelData) {
    this.scene = scene;
    this.mats = mats;
    this.level = level;
  }

  public getAllHitMeshes(): THREE.Object3D[] {
    const list: THREE.Object3D[] = [];
    for (const t of this.targets) {
      if (t.alive) {
        for (const m of t.hitMeshes) list.push(m);
      }
    }
    return list;
  }

  public getAliveCount(): number {
    return this.targets.filter((t) => t.alive).length;
  }

  public reset(mode: GameMode): void {
    this.clearAll();
    this.mode = mode;
    this.wave = 1;
    this.score = 0;
    this.trialComplete = false;
    this.waveClearDelay = 0;

    if (mode === 'combat') {
      this.spawnCombatWave(1);
    } else {
      this.spawnKillhouseTrialTargets();
    }
  }

  private clearAll(): void {
    for (const t of this.targets) {
      this.scene.remove(t.group);
    }
    this.targets = [];
  }

  private spawnCombatWave(waveNum: number): void {
    const sentinelCount = Math.min(6, 3 + waveNum);
    const droneCount = Math.min(3, Math.floor((waveNum + 1) / 2));

    const spawns = [...this.level.enemySpawns].sort(() => Math.random() - 0.5);

    for (let i = 0; i < sentinelCount; i++) {
      const sp = spawns[i % spawns.length].clone();
      sp.x += (Math.random() - 0.5) * 1.4;
      sp.z += (Math.random() - 0.5) * 1.4;
      this.spawnSentinel(sp, 95 + waveNum * 18);
    }

    for (let i = 0; i < droneCount; i++) {
      const angle = (i / Math.max(1, droneCount)) * Math.PI * 2;
      const pos = new THREE.Vector3(Math.cos(angle) * 7.5, 4.6 + (i % 2) * 1.1, -3.5 + Math.sin(angle) * 5.0);
      this.spawnDrone(pos, 65 + waveNum * 12);
    }
  }

  private spawnSentinel(pos: THREE.Vector3, maxHp: number): void {
    const id = this.nextId++;
    const g = new THREE.Group();
    g.position.copy(pos);

    const armorDark = this.mats.gunmetalAnodized;
    const armorTrim = this.mats.structuralSteel;
    const kevlar = this.mats.carbonPolymer;
    const visorMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(4.2, 0.25, 0.18),
    });

    const hitMeshes: THREE.Mesh[] = [];
    const tagHit = (mesh: THREE.Mesh, zone: 'head' | 'body') => {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.targetId = id;
      mesh.userData.hitZone = zone;
      mesh.userData.surfaceType = 'metal';
      hitMeshes.push(mesh);
    };

    // Armored legs
    for (const sx of [-0.17, 0.17]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.82, 0.2), kevlar);
      leg.position.set(sx, 0.42, 0);
      tagHit(leg, 'body');
      g.add(leg);

      const knee = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.16, 0.24), armorTrim);
      knee.position.set(sx, 0.48, 0.02);
      g.add(knee);
    }

    // Tactical armored torso + chest plate carrier
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.64, 0.3), armorDark);
    torso.position.set(0, 1.15, 0);
    tagHit(torso, 'body');
    g.add(torso);

    const chestPlate = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.44, 0.36), kevlar);
    chestPlate.position.set(0, 1.18, 0.02);
    g.add(chestPlate);

    // Shoulder pauldrons
    for (const sx of [-0.34, 0.34]) {
      const sh = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.24, 0.24), armorTrim);
      sh.position.set(sx, 1.36, 0);
      tagHit(sh, 'body');
      g.add(sh);
    }

    // Armored ballistic helmet + glowing red optical visor (HEAD CRIT HITBOX!)
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.3, 0.3), armorDark);
    head.position.set(0, 1.66, 0);
    tagHit(head, 'head');
    g.add(head);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 0.04), visorMat);
    visor.position.set(0, 1.67, 0.155);
    g.add(visor);

    // Sentinel tactical rifle held forward
    const rifle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.68), armorTrim);
    rifle.position.set(0.24, 1.22, 0.36);
    g.add(rifle);

    this.scene.add(g);

    this.targets.push({
      id,
      kind: 'sentinel',
      group: g,
      hp: maxHp,
      maxHp,
      alive: true,
      hitMeshes,
      position: g.position,
      targetNode: pos.clone(),
      fireCooldown: 1.0 + Math.random() * 1.4,
      strafeDir: Math.random() < 0.5 ? -1 : 1,
      strafeTimer: 1.5 + Math.random() * 2.0,
      hoverBaseY: pos.y,
      visorMat,
      hitFlashTimer: 0,
      knockAngle: 0,
    });
  }

  private spawnDrone(pos: THREE.Vector3, maxHp: number): void {
    const id = this.nextId++;
    const g = new THREE.Group();
    g.position.copy(pos);

    const hitMeshes: THREE.Mesh[] = [];
    const hull = new THREE.Mesh(new THREE.OctahedronGeometry(0.36, 1), this.mats.gunmetalAnodized);
    hull.scale.set(1.25, 0.65, 1.3);
    hull.castShadow = true;
    hull.userData.targetId = id;
    hull.userData.hitZone = 'head';
    hull.userData.surfaceType = 'metal';
    hitMeshes.push(hull);
    g.add(hull);

    const visorMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.5, 3.8, 4.8),
    });
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), visorMat);
    eye.position.set(0, -0.02, 0.34);
    g.add(eye);

    // 4 quad-rotor arms + spinning blades
    const rotors: THREE.Mesh[] = [];
    const rotorMat = new THREE.MeshStandardMaterial({
      color: 0x1a1e24,
      roughness: 0.4,
      metalness: 0.8,
    });
    for (const [ax, az] of [[-0.52, -0.45], [0.52, -0.45], [-0.52, 0.45], [0.52, 0.45]]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.58), this.mats.structuralSteel);
      arm.position.set(ax * 0.5, 0.08, az * 0.5);
      arm.rotation.y = Math.atan2(ax, az);
      g.add(arm);

      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.015, 0.055), rotorMat);
      blade.position.set(ax, 0.14, az);
      g.add(blade);
      rotors.push(blade);
    }

    this.scene.add(g);

    this.targets.push({
      id,
      kind: 'drone',
      group: g,
      hp: maxHp,
      maxHp,
      alive: true,
      hitMeshes,
      position: g.position,
      targetNode: pos.clone(),
      fireCooldown: 1.5 + Math.random() * 1.5,
      strafeDir: Math.random() < 0.5 ? -1 : 1,
      strafeTimer: 2.2,
      hoverBaseY: pos.y,
      rotors,
      visorMat,
      hitFlashTimer: 0,
      knockAngle: 0,
    });
  }

  private spawnKillhouseTrialTargets(): void {
    // Painted steel silhouette target texture
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#d4d8de';
    ctx.fillRect(0, 0, 256, 512);
    ctx.strokeStyle = '#181c22';
    ctx.lineWidth = 10;
    ctx.strokeRect(18, 18, 220, 476);
    // Orange tactical center A-zone
    ctx.fillStyle = '#e85d22';
    ctx.fillRect(72, 165, 112, 165);
    ctx.strokeStyle = '#14171d';
    ctx.lineWidth = 6;
    ctx.strokeRect(72, 165, 112, 165);
    ctx.fillStyle = '#111';
    ctx.font = 'bold 34px monospace';
    ctx.fillText('HOSTILE', 56, 420);

    const targetTex = new THREE.CanvasTexture(canvas);
    targetTex.colorSpace = THREE.SRGBColorSpace;
    const plateMat = new THREE.MeshStandardMaterial({
      map: targetTex,
      roughness: 0.45,
      metalness: 0.72,
    });

    for (const slot of this.level.trialTargetSlots) {
      const id = this.nextId++;
      const g = new THREE.Group();
      g.position.copy(slot.pos);
      g.rotation.y = slot.rotY;

      const base = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.12, 0.5), this.mats.structuralSteel);
      base.position.y = 0.06;
      g.add(base);

      const hinge = new THREE.Group();
      hinge.position.y = 0.12;
      g.add(hinge);

      const stand = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.72, 0.08), this.mats.structuralSteel);
      stand.position.y = 0.36;
      hinge.add(stand);

      const bodyPlate = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.92, 0.05), plateMat);
      bodyPlate.position.y = 1.12;
      bodyPlate.castShadow = true;
      bodyPlate.userData.targetId = id;
      bodyPlate.userData.hitZone = 'body';
      bodyPlate.userData.surfaceType = 'metal';

      const headPlate = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 0.055), plateMat);
      headPlate.position.y = 1.72;
      headPlate.castShadow = true;
      headPlate.userData.targetId = id;
      headPlate.userData.hitZone = 'head';
      headPlate.userData.surfaceType = 'metal';

      hinge.add(bodyPlate, headPlate);
      // Store hinge reference on group userData for knockback swing
      g.userData.hinge = hinge;

      this.scene.add(g);
      this.targets.push({
        id,
        kind: 'steel_target',
        group: g,
        hp: 45,
        maxHp: 45,
        alive: true,
        hitMeshes: [bodyPlate, headPlate],
        position: g.position,
        targetNode: slot.pos.clone(),
        fireCooldown: 99,
        strafeDir: 1,
        strafeTimer: 99,
        hoverBaseY: slot.pos.y,
        hitFlashTimer: 0,
        knockAngle: 0,
      });
    }
  }

  public applyDamage(
    targetId: number,
    damage: number,
    isHeadshot: boolean,
    fx: EffectsSystem,
    sound: SoundEngine
  ): { killed: boolean; kind: CombatTarget['kind']; points: number } | null {
    const t = this.targets.find((item) => item.id === targetId);
    if (!t || !t.alive) return null;

    const finalDmg = isHeadshot ? damage * 2.4 : damage;
    t.hp -= finalDmg;
    t.hitFlashTimer = 0.14;

    if (t.hp <= 0) {
      t.alive = false;
      const pts =
        t.kind === 'steel_target'
          ? isHeadshot
            ? 250
            : 150
          : t.kind === 'drone'
          ? 200
          : isHeadshot
          ? 300
          : 150;
      this.score += pts;

      if (t.kind === 'steel_target') {
        sound.playImpact('metal', 3);
      } else {
        const blastPos = t.position.clone().add(new THREE.Vector3(0, t.kind === 'drone' ? 0 : 1.1, 0));
        fx.spawnMetalShatter(blastPos);
        sound.playExplosion(8);
        this.scene.remove(t.group);
      }

      return { killed: true, kind: t.kind, points: pts };
    }

    return { killed: false, kind: t.kind, points: 0 };
  }

  public applyExplosionDamage(
    center: THREE.Vector3,
    radius: number,
    fx: EffectsSystem,
    sound: SoundEngine,
    onKill: (label: string, crit: boolean) => void
  ): void {
    for (const t of this.targets) {
      if (!t.alive) continue;
      const tPos = t.position.clone().add(new THREE.Vector3(0, t.kind === 'drone' ? 0 : 1.0, 0));
      const dist = tPos.distanceTo(center);
      if (dist < radius) {
        const dmg = (1 - dist / radius) * 240;
        const res = this.applyDamage(t.id, dmg, false, fx, sound);
        if (res?.killed) {
          onKill(`${t.kind.toUpperCase()} BLAST KILL +${res.points}`, true);
        }
      }
    }
  }

  public update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    fx: EffectsSystem,
    sound: SoundEngine,
    onPlayerHit: (damage: number) => void,
    onWaveAdvance: (newWave: number) => void,
    onTrialFinish: () => void
  ): void {
    const aliveTargets = this.targets.filter((t) => t.alive);

    // Check wave completion or trial completion
    if (aliveTargets.length === 0) {
      if (this.mode === 'trial') {
        if (!this.trialComplete) {
          this.trialComplete = true;
          onTrialFinish();
        }
      } else {
        this.waveClearDelay += dt;
        if (this.waveClearDelay > 2.8) {
          this.waveClearDelay = 0;
          this.wave++;
          this.spawnCombatWave(this.wave);
          onWaveAdvance(this.wave);
        }
      }
    }

    for (const t of this.targets) {
      // Animate knocked-down steel targets smoothly falling backward
      if (t.kind === 'steel_target') {
        const hinge = t.group.userData.hinge as THREE.Group | undefined;
        if (hinge && !t.alive && t.knockAngle < Math.PI / 2) {
          t.knockAngle = Math.min(Math.PI / 2, t.knockAngle + dt * 9.5);
          hinge.rotation.x = -t.knockAngle;
        }
        continue;
      }

      if (!t.alive) continue;

      // Hit flash feedback on optical visor
      if (t.hitFlashTimer > 0) {
        t.hitFlashTimer -= dt;
        if (t.visorMat) {
          t.visorMat.color.setRGB(6.0, 6.0, 6.0);
        }
      } else if (t.visorMat) {
        if (t.kind === 'drone') {
          t.visorMat.color.setRGB(0.5, 3.8, 4.8);
        } else {
          t.visorMat.color.setRGB(4.2, 0.25, 0.18);
        }
      }

      const toPlayer = new THREE.Vector3().subVectors(playerPos, t.position);
      const horizDist = Math.hypot(toPlayer.x, toPlayer.z);

      // Face player smoothly
      const targetYaw = Math.atan2(toPlayer.x, toPlayer.z);
      t.group.rotation.y = targetYaw;

      if (t.kind === 'drone') {
        // Spin quad-rotors & hover bob
        if (t.rotors) {
          for (const r of t.rotors) r.rotation.y += dt * 38;
        }
        t.position.y = t.hoverBaseY + Math.sin(elapsed * 2.6 + t.id) * 0.35;
        // Orbit gently around courtyard
        const strafeVec = new THREE.Vector3(-toPlayer.z, 0, toPlayer.x).normalize();
        t.position.addScaledVector(strafeVec, t.strafeDir * dt * 2.3);
        t.position.x = THREE.MathUtils.clamp(t.position.x, -11.5, 11.5);
        t.position.z = THREE.MathUtils.clamp(t.position.z, -11.5, 9.5);
      } else {
        // Ground Sentinel tactical strafing
        t.strafeTimer -= dt;
        if (t.strafeTimer <= 0) {
          t.strafeDir *= -1;
          t.strafeTimer = 1.6 + Math.random() * 2.0;
        }
        // Only strafe if on ground (y < 1) so catwalk snipers don't walk off the ledge!
        if (t.position.y < 1.0) {
          const strafeVec = new THREE.Vector3(-toPlayer.z, 0, toPlayer.x).normalize();
          const step = strafeVec.multiplyScalar(t.strafeDir * dt * 1.65);
          const candidate = t.position.clone().add(step);
          candidate.x = THREE.MathUtils.clamp(candidate.x, -12, 12);
          candidate.z = THREE.MathUtils.clamp(candidate.z, -12, 10);

          const testBox = new THREE.Box3(
            new THREE.Vector3(candidate.x - 0.4, candidate.y + 0.2, candidate.z - 0.4),
            new THREE.Vector3(candidate.x + 0.4, candidate.y + 1.8, candidate.z + 0.4)
          );
          let blocked = false;
          for (const c of this.level.colliders) {
            if (c.intersectsBox(testBox)) {
              blocked = true;
              break;
            }
          }
          if (!blocked) {
            t.position.copy(candidate);
          } else {
            t.strafeDir *= -1;
          }
        }
      }

      // Line-of-sight check & enemy fire
      t.fireCooldown -= dt;
      if (t.fireCooldown <= 0 && horizDist < 28) {
        const muzzlePos = t.position.clone().add(new THREE.Vector3(0, t.kind === 'drone' ? -0.1 : 1.35, 0));
        const eyeTarget = playerPos.clone().add(new THREE.Vector3(0, 1.45, 0));
        const aimDir = new THREE.Vector3().subVectors(eyeTarget, muzzlePos);
        const dist = aimDir.length();
        aimDir.normalize();

        this.raycaster.set(muzzlePos, aimDir);
        this.raycaster.far = dist - 0.45;
        const blockers = this.raycaster.intersectObjects(this.level.shootables, false);

        if (blockers.length === 0) {
          // Clear line of sight — fire burst tracer!
          const spread = 0.085;
          const shotDir = aimDir
            .clone()
            .add(
              new THREE.Vector3(
                (Math.random() - 0.5) * spread,
                (Math.random() - 0.5) * spread,
                (Math.random() - 0.5) * spread
              )
            )
            .normalize();
          const endPoint = muzzlePos.clone().addScaledVector(shotDir, dist + 1.5);
          fx.spawnTracer(muzzlePos, endPoint, true);
          sound.playEnemyShot(dist);

          // Accuracy roll scaled by distance (fair & intense)
          const hitChance = THREE.MathUtils.clamp(0.58 - dist * 0.015, 0.16, 0.52);
          if (Math.random() < hitChance) {
            onPlayerHit(t.kind === 'drone' ? 7 : 10);
          }
          t.fireCooldown = Math.max(0.65, 1.55 - this.wave * 0.08) + Math.random() * 0.7;
        } else {
          t.fireCooldown = 0.45;
        }
      }
    }
  }
}
