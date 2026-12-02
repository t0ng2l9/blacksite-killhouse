import * as THREE from 'three';
import './style.css';
import { createMaterialLibrary } from './textures/PBRTextures';
import { createEnvironment } from './engine/Environment';
import { PostPipeline } from './engine/PostProcessing';
import { buildKillhouseLevel } from './level/KillhouseLevel';
import { TacticalRifle } from './weapon/TacticalRifle';
import { SoundEngine } from './audio/SoundEngine';
import { EffectsSystem } from './effects/EffectsSystem';
import { CombatSystem, GameMode } from './enemies/CombatSystem';
import { HudController } from './ui/HudController';

class BlacksiteFPS {
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private post!: PostPipeline;
  private env!: ReturnType<typeof createEnvironment>;
  private level!: ReturnType<typeof buildKillhouseLevel>;
  private rifle!: TacticalRifle;
  private sound = new SoundEngine();
  private fx!: EffectsSystem;
  private combat!: CombatSystem;
  private hud = new HudController();

  // Game state
  private isPlaying = false;
  private selectedMode: GameMode = 'combat';
  private ultraQuality = true;
  private bodycamOn = false;
  private runElapsed = 0;

  // Player physics & tactical camera state
  private playerPos = new THREE.Vector3();
  private playerVel = new THREE.Vector3();
  private yaw = 0;
  private pitch = 0;
  private leanCurrent = 0;
  private eyeHeightCurrent = 1.66;
  private onGround = true;
  private hp = 100;
  private armor = 100;
  private timeSinceHurt = 99;
  private strideAccum = 0;
  private cameraShake = 0;
  private spreadBloom = 0;
  private grenadeCooldown = 0;

  // Inputs
  private keys = new Set<string>();
  private firing = false;
  private semiTriggerConsumed = false;
  private aiming = false;

  private raycaster = new THREE.Raycaster();
  private clock = new THREE.Clock();
  private elapsedTotal = 0;

  constructor() {
    this.initEngine();
    this.bindUI();
    this.bindControls();
    this.animate();
  }

  private initEngine(): void {
    const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false, // MSAA handled inside EffectComposer HalfFloat RT
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(74, window.innerWidth / window.innerHeight, 0.04, 240);
    this.scene.add(this.camera);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const mats = createMaterialLibrary(maxAniso);

    this.env = createEnvironment(this.renderer, this.scene);
    this.level = buildKillhouseLevel(this.scene, mats);
    this.post = new PostPipeline(this.renderer, this.scene, this.camera);
    this.rifle = new TacticalRifle(this.camera, this.scene, mats);
    this.fx = new EffectsSystem(this.scene, mats);
    this.combat = new CombatSystem(this.scene, mats, this.level);

    this.resetPlayer();
    this.combat.reset(this.selectedMode);

    const statusEl = document.getElementById('menu-status');
    if (statusEl) {
      statusEl.textContent = 'PBR Engine Ready // 100% Procedural Assets Loaded';
    }
  }

  private resetPlayer(): void {
    this.playerPos.copy(this.level.playerSpawn);
    this.playerVel.set(0, 0, 0);
    this.yaw = 0; // Facing North (-Z) into the killhouse courtyard
    this.pitch = 0;
    this.hp = 100;
    this.armor = 100;
    this.timeSinceHurt = 99;
    this.runElapsed = 0;
    this.rifle.state.mag = this.rifle.state.maxMag;
    this.rifle.state.reserve = 180;
    this.rifle.state.isReloading = false;
  }

  private bindUI(): void {
    const btnCombat = document.getElementById('btn-mode-combat')!;
    const btnTrial = document.getElementById('btn-mode-trial')!;
    const btnDeploy = document.getElementById('btn-deploy')!;

    btnCombat.addEventListener('click', () => {
      this.selectedMode = 'combat';
      btnCombat.classList.add('active');
      btnTrial.classList.remove('active');
      this.combat.reset('combat');
    });

    btnTrial.addEventListener('click', () => {
      this.selectedMode = 'trial';
      btnTrial.classList.add('active');
      btnCombat.classList.remove('active');
      this.combat.reset('trial');
    });

    document.querySelectorAll<HTMLButtonElement>('[data-quality]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-quality]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.ultraQuality = btn.dataset.quality === 'ultra';
        this.env.setShadowQuality(this.ultraQuality);
        this.post.setQuality(this.ultraQuality, this.renderer);
      });
    });

    document.querySelectorAll<HTMLButtonElement>('[data-cam]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-cam]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.setBodycam(btn.dataset.cam === 'bodycam');
      });
    });

    btnDeploy.addEventListener('click', () => {
      this.sound.unlock();
      if (this.hp <= 0 || this.combat.trialComplete) {
        this.resetPlayer();
        this.combat.reset(this.selectedMode);
      }
      this.enterGame();
    });

    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === this.renderer.domElement;
      this.isPlaying = locked;
      this.hud.setPlaying(locked);
      this.rifle.root.visible = locked;
      if (!locked) {
        this.firing = false;
        this.aiming = false;
        this.keys.clear();
        const deployBtn = document.getElementById('btn-deploy');
        if (deployBtn) {
          deployBtn.textContent = this.hp <= 0 ? 'REDEPLOY INTO SECTOR' : 'RESUME OPERATION';
        }
      }
    });

    window.addEventListener('resize', () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
      this.post.resize(w, h);
    });
  }

  private enterGame(): void {
    this.isPlaying = true;
    this.hud.setPlaying(true);
    this.rifle.root.visible = true;
    try {
      const lockResult = this.renderer.domElement.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (lockResult && typeof lockResult.catch === 'function') {
        lockResult.catch(() => {
          // Graceful fallback in embedded webviews where pointer lock is restricted
        });
      }
    } catch {
      // Ignore pointer lock rejection
    }
    this.hud.showBanner(
      this.selectedMode === 'combat' ? 'SECTOR 09 // LIVE BREACH' : 'KILLHOUSE TIME TRIAL // GO',
      2.2
    );
  }

  private setBodycam(enabled: boolean): void {
    this.bodycamOn = enabled;
    this.post.setBodycam(enabled);
    this.hud.setBodycamVisible(enabled);
  }

  private bindControls(): void {
    window.addEventListener('keydown', (e) => {
      if (!this.isPlaying) return;
      this.keys.add(e.code);

      if (e.code === 'KeyR') {
        this.rifle.startReload(this.sound);
      } else if (e.code === 'KeyV') {
        this.rifle.toggleSuppressor(this.sound);
      } else if (e.code === 'KeyL') {
        this.rifle.toggleLaser(this.sound);
      } else if (e.code === 'KeyF') {
        this.rifle.toggleFlashlight(this.sound);
      } else if (e.code === 'KeyX') {
        this.rifle.toggleFireMode(this.sound);
      } else if (e.code === 'KeyT') {
        this.rifle.startInspect();
      } else if (e.code === 'KeyB') {
        this.setBodycam(!this.bodycamOn);
        this.sound.playToggleClick();
      } else if (e.code === 'KeyG') {
        this.tryThrowGrenade();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('mousedown', (e) => {
      if (!this.isPlaying) return;
      this.sound.unlock();
      if (e.button === 0) {
        this.firing = true;
        this.semiTriggerConsumed = false;
      } else if (e.button === 2) {
        this.aiming = true;
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) {
        this.firing = false;
        this.semiTriggerConsumed = false;
      } else if (e.button === 2) {
        this.aiming = false;
      }
    });

    window.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('mousemove', (e) => {
      if (!this.isPlaying) return;
      const sens = this.aiming ? 0.00125 : 0.0021;
      this.yaw -= e.movementX * sens;
      this.pitch = THREE.MathUtils.clamp(this.pitch - e.movementY * sens, -1.42, 1.42);
      this.rifle.addLookSway(e.movementX, e.movementY);
    });
  }

  private tryThrowGrenade(): void {
    if (this.grenadeCooldown > 0) return;
    this.grenadeCooldown = 4.0;
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    const origin = this.camera.position.clone().addScaledVector(dir, 0.55);
    this.fx.throwGrenade(origin, dir);
    this.sound.playToggleClick();
    this.hud.pushKillFeed('M67 FRAG OUT!');
  }

  private handleFire(): void {
    if (!this.firing) return;
    if (this.rifle.state.fireMode === 'SEMI' && this.semiTriggerConsumed) return;

    const shot = this.rifle.triggerShot(this.sound);
    if (!shot) return;
    this.semiTriggerConsumed = true;

    // Apply crisp camera recoil kick
    this.pitch = THREE.MathUtils.clamp(this.pitch + shot.pitchKick, -1.42, 1.42);
    this.yaw += shot.yawKick;
    this.spreadBloom = Math.min(24, this.spreadBloom + (this.aiming ? 1.8 : 5.2));
    this.cameraShake = Math.min(0.025, this.cameraShake + 0.004);

    // Eject spinning metallic brass casing
    this.fx.spawnShellCasing(shot.ejectWorld, this.camera.quaternion);

    // Ballistic raycast with dynamic spread
    const spreadRad = this.aiming ? 0.0018 : 0.011 + this.spreadBloom * 0.0008;
    const dir = new THREE.Vector3(
      (Math.random() - 0.5) * spreadRad,
      (Math.random() - 0.5) * spreadRad,
      -1
    )
      .normalize()
      .applyQuaternion(this.camera.quaternion);

    this.raycaster.set(this.camera.position, dir);
    this.raycaster.far = 110;

    const hitCandidates: THREE.Object3D[] = [
      ...this.combat.getAllHitMeshes(),
      ...this.level.shootables,
    ];
    const hits = this.raycaster.intersectObjects(hitCandidates, false);

    if (hits.length > 0) {
      const hit = hits[0];
      const obj = hit.object;
      const normal = hit.face
        ? hit.face.normal.clone().transformDirection(obj.matrixWorld).normalize()
        : dir.clone().negate();
      const surface = (obj.userData.surfaceType || 'concrete') as 'concrete' | 'metal' | 'wood' | 'glass';

      this.fx.spawnTracer(shot.muzzleWorld, hit.point, false);

      // 1. Check enemy / steel target hit
      if (obj.userData.targetId !== undefined) {
        const isHead = obj.userData.hitZone === 'head';
        const res = this.combat.applyDamage(obj.userData.targetId, 34, isHead, this.fx, this.sound);
        this.fx.spawnBulletImpact(hit.point, normal, 'metal', false);
        this.sound.playHitmarker(isHead);
        this.hud.triggerHitmarker(isHead);

        if (res?.killed) {
          const name =
            res.kind === 'steel_target'
              ? 'TARGET'
              : res.kind === 'drone'
              ? 'RECON DRONE'
              : 'SENTINEL';
          this.hud.pushKillFeed(
            `${name} ${isHead ? 'HEADSHOT' : 'NEUTRALIZED'} +${res.points}`,
            isHead
          );
        }
      } else if (obj.userData.barrelId !== undefined) {
        // 2. Check explosive hazard barrel hit
        const barrel = this.level.barrels[obj.userData.barrelId];
        this.fx.spawnBulletImpact(hit.point, normal, 'metal', true);
        this.sound.playImpact('metal', hit.distance);
        this.hud.triggerHitmarker(false);
        if (barrel && !barrel.exploded) {
          barrel.hp -= 26;
          if (barrel.hp <= 0) {
            this.detonateBarrel(barrel.id);
          }
        }
      } else {
        // 3. Environment impact (concrete / metal / wood / glass)
        this.fx.spawnBulletImpact(hit.point, normal, surface, true);
        this.sound.playImpact(surface, hit.distance);
      }
    } else {
      const farPt = this.camera.position.clone().addScaledVector(dir, 65);
      this.fx.spawnTracer(shot.muzzleWorld, farPt, false);
    }
  }

  private detonateBarrel(barrelId: number): void {
    const b = this.level.barrels[barrelId];
    if (!b || b.exploded) return;
    b.exploded = true;
    b.mesh.visible = false;
    this.handleExplosionAt(b.position.clone(), 6.8);
    this.hud.pushKillFeed('JP-8 FUEL BARREL DETONATED', true);
  }

  private handleExplosionAt(center: THREE.Vector3, radius: number): void {
    this.fx.spawnExplosion(center, radius);
    const distToPlayer = this.playerPos.distanceTo(center);
    this.sound.playExplosion(distToPlayer);

    const shake = Math.max(0, 1 - distToPlayer / 18) * 0.22;
    this.cameraShake = Math.max(this.cameraShake, shake);
    this.post.triggerShock(Math.max(0.25, 1 - distToPlayer / 18));

    // Damage enemies in blast radius
    this.combat.applyExplosionDamage(center, radius, this.fx, this.sound, (label, crit) => {
      this.hud.pushKillFeed(label, crit);
    });

    // Chain-detonate nearby fuel barrels
    for (const other of this.level.barrels) {
      if (!other.exploded && other.position.distanceTo(center) < radius * 0.85) {
        setTimeout(() => this.detonateBarrel(other.id), 140);
      }
    }

    // Splash damage to player if standing right next to blast
    if (distToPlayer < radius * 0.72) {
      const selfDmg = Math.round((1 - distToPlayer / (radius * 0.72)) * 38);
      this.damagePlayer(selfDmg);
    }
  }

  private damagePlayer(amount: number): void {
    if (this.hp <= 0) return;
    this.timeSinceHurt = 0;
    const armorAbsorb = Math.min(this.armor, amount * 0.65);
    this.armor -= armorAbsorb;
    this.hp = Math.max(0, this.hp - (amount - armorAbsorb));

    this.sound.playPlayerHurt();
    this.hud.triggerDamageFlash(0.82);
    this.cameraShake = Math.max(this.cameraShake, 0.055);
    this.post.triggerShock(0.45);

    if (this.hp <= 0) {
      this.hud.showBanner('OPERATOR DOWN // MISSION FAILED', 4.0);
      document.exitPointerLock?.();
    }
  }

  private updatePlayerPhysics(dt: number): { isMoving: boolean; isSprinting: boolean; stance: string } {
    const crouch = this.keys.has('KeyC') || this.keys.has('ControlLeft');
    const wantSprint = this.keys.has('ShiftLeft') && !crouch && !this.aiming && this.keys.has('KeyW');

    // Movement basis on XZ plane
    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const moveDir = new THREE.Vector3();

    if (this.keys.has('KeyW')) moveDir.add(forward);
    if (this.keys.has('KeyS')) moveDir.sub(forward);
    if (this.keys.has('KeyD')) moveDir.add(right);
    if (this.keys.has('KeyA')) moveDir.sub(right);

    const isMoving = moveDir.lengthSq() > 0.001;
    if (isMoving) moveDir.normalize();

    const maxSpeed = crouch ? 3.0 : this.aiming ? 3.4 : wantSprint ? 7.6 : 5.2;
    const targetVx = moveDir.x * maxSpeed;
    const targetVz = moveDir.z * maxSpeed;

    const accel = this.onGround ? 14 : 4;
    this.playerVel.x += (targetVx - this.playerVel.x) * Math.min(1, dt * accel);
    this.playerVel.z += (targetVz - this.playerVel.z) * Math.min(1, dt * accel);

    // Jump
    if (this.keys.has('Space') && this.onGround && !crouch) {
      this.playerVel.y = 6.2;
      this.onGround = false;
    }

    // Gravity
    this.playerVel.y -= 18.5 * dt;

    const radius = 0.36;
    const playerH = crouch ? 1.15 : 1.75;

    // Resolve X axis movement
    const nextX = this.playerPos.x + this.playerVel.x * dt;
    if (!this.collidesWorld(nextX, this.playerPos.y, this.playerPos.z, radius, playerH)) {
      this.playerPos.x = nextX;
    } else {
      this.playerVel.x = 0;
    }

    // Resolve Z axis movement
    const nextZ = this.playerPos.z + this.playerVel.z * dt;
    if (!this.collidesWorld(this.playerPos.x, this.playerPos.y, nextZ, radius, playerH)) {
      this.playerPos.z = nextZ;
    } else {
      this.playerVel.z = 0;
    }

    // Compute ground/ramp/catwalk floor height beneath player
    const floorY = this.getFloorHeightAt(this.playerPos.x, this.playerPos.y, this.playerPos.z);

    this.playerPos.y += this.playerVel.y * dt;
    if (this.playerPos.y <= floorY) {
      this.playerPos.y = floorY;
      this.playerVel.y = 0;
      this.onGround = true;
    } else if (this.playerPos.y - floorY < 0.25 && this.playerVel.y <= 0 && this.onGround) {
      // Smoothly stick to downward ramp slope
      this.playerPos.y = floorY;
      this.playerVel.y = 0;
    } else {
      this.onGround = false;
    }

    // Keep within outer compound bounds
    this.playerPos.x = THREE.MathUtils.clamp(this.playerPos.x, -13.2, 13.2);
    this.playerPos.z = THREE.MathUtils.clamp(this.playerPos.z, -13.2, 13.2);

    // Tactical lean (Q / E)
    const leanTarget = (this.keys.has('KeyE') ? 1 : 0) - (this.keys.has('KeyQ') ? 1 : 0);
    this.leanCurrent += (leanTarget - this.leanCurrent) * Math.min(1, dt * 11);

    // Smooth crouch eye height
    const targetEye = crouch ? 1.06 : 1.66;
    this.eyeHeightCurrent += (targetEye - this.eyeHeightCurrent) * Math.min(1, dt * 12);

    // Footstep cadence synced to actual horizontal distance traveled
    const horizSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
    if (this.onGround && horizSpeed > 0.6) {
      this.strideAccum += horizSpeed * dt;
      const stepDist = wantSprint ? 2.3 : crouch ? 1.55 : 1.95;
      if (this.strideAccum >= stepDist) {
        this.strideAccum = 0;
        const onMetal = this.playerPos.y > 0.35;
        this.sound.playFootstep(onMetal, wantSprint);
      }
    }

    // Position & orient camera with tactical lean + subtle camera shake
    const leanOffset = right.clone().multiplyScalar(this.leanCurrent * 0.36);
    const shakeX = (Math.random() - 0.5) * this.cameraShake;
    const shakeY = (Math.random() - 0.5) * this.cameraShake;
    this.cameraShake = Math.max(0, this.cameraShake - dt * 0.55);

    this.camera.position.set(
      this.playerPos.x + leanOffset.x + shakeX,
      this.playerPos.y + this.eyeHeightCurrent + shakeY,
      this.playerPos.z + leanOffset.z
    );

    const euler = new THREE.Euler(
      this.pitch + shakeY * 0.4,
      this.yaw + shakeX * 0.4,
      -this.leanCurrent * 0.14,
      'YXZ'
    );
    this.camera.quaternion.setFromEuler(euler);

    // Smooth dynamic FOV (Bodycam wide-angle vs ADS zoom vs Sprint surge)
    const baseFov = this.bodycamOn ? 92 : 74;
    const targetFov = this.aiming
      ? this.bodycamOn
        ? 64
        : 52
      : wantSprint && isMoving
      ? baseFov + 6
      : baseFov;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 12);
      this.camera.updateProjectionMatrix();
    }

    const stance = crouch ? 'CROUCH' : wantSprint && isMoving ? 'SPRINT' : this.leanCurrent !== 0 ? 'LEAN' : 'STAND';
    return { isMoving: isMoving && horizSpeed > 0.5, isSprinting: wantSprint && isMoving, stance };
  }

  private getFloorHeightAt(x: number, currentY: number, z: number): number {
    let bestY = 0;

    // Check steel ramp height
    for (const r of this.level.ramps) {
      if (x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ) {
        let t = 0;
        if (r.axis === 'z-') {
          t = (r.maxZ - z) / (r.maxZ - r.minZ);
        } else if (r.axis === 'z+') {
          t = (z - r.minZ) / (r.maxZ - r.minZ);
        }
        const ry = THREE.MathUtils.lerp(r.startY, r.endY, THREE.MathUtils.clamp(t, 0, 1));
        if (ry <= currentY + 0.75) {
          bestY = Math.max(bestY, ry);
        }
      }
    }

    // Check elevated walkable decks & crates (catwalk, containers, crates)
    for (const w of this.level.walkables) {
      if (x >= w.min.x - 0.25 && x <= w.max.x + 0.25 && z >= w.min.z - 0.25 && z <= w.max.z + 0.25) {
        if (w.max.y <= currentY + 0.52) {
          bestY = Math.max(bestY, w.max.y);
        }
      }
    }

    return bestY;
  }

  private collidesWorld(x: number, y: number, z: number, radius: number, height: number): boolean {
    const pBox = new THREE.Box3(
      new THREE.Vector3(x - radius, y + 0.36, z - radius),
      new THREE.Vector3(x + radius, y + height, z + radius)
    );
    for (const box of this.level.colliders) {
      if (box.intersectsBox(pBox)) {
        return true;
      }
    }
    return false;
  }

  private animate = (): void => {
    requestAnimationFrame(this.animate);
    const dt = Math.min(0.05, this.clock.getDelta());
    this.elapsedTotal += dt;

    this.level.update(this.elapsedTotal);

    if (this.isPlaying) {
      this.runElapsed += dt;
      this.grenadeCooldown = Math.max(0, this.grenadeCooldown - dt);
      this.spreadBloom = Math.max(0, this.spreadBloom - dt * 28);

      // Tactical health regen after 5 seconds out of fire
      this.timeSinceHurt += dt;
      if (this.timeSinceHurt > 5.0 && this.hp > 0 && this.hp < 100) {
        this.hp = Math.min(100, this.hp + dt * 10);
      }

      const { isMoving, isSprinting, stance } = this.updatePlayerPhysics(dt);
      this.handleFire();

      const laserTargets = [...this.combat.getAllHitMeshes(), ...this.level.shootables];
      this.rifle.update(
        dt,
        this.elapsedTotal,
        this.aiming,
        isMoving,
        isSprinting,
        this.sound,
        laserTargets,
        this.raycaster
      );

      this.combat.update(
        dt,
        this.elapsedTotal,
        this.playerPos,
        this.fx,
        this.sound,
        (dmg) => this.damagePlayer(dmg),
        (newWave) => {
          this.rifle.state.reserve = Math.min(240, this.rifle.state.reserve + 90);
          this.armor = Math.min(100, this.armor + 45);
          this.hud.showBanner(`WAVE ${newWave.toString().padStart(2, '0')} // HOSTILES INBOUND`, 2.8);
          this.hud.pushKillFeed('AMMO & ARMOR RESUPPLIED');
        },
        () => {
          const timeStr = this.runElapsed.toFixed(2);
          this.hud.showBanner(`COURSE CLEARED // ${timeStr}s`, 4.5);
          this.hud.pushKillFeed(`KILLHOUSE TRIAL COMPLETE: ${timeStr}s`, true);
        }
      );

      this.fx.update(dt, this.level.colliders, (pos) => this.handleExplosionAt(pos, 6.2));
      this.env.update(dt, this.elapsedTotal, this.playerPos);

      const moveSpread = isSprinting ? 14 : isMoving ? 6 : 0;
      this.hud.update({
        dt,
        yawRad: this.yaw,
        hp: this.hp,
        armor: this.armor,
        stance,
        weapon: this.rifle.state,
        mode: this.combat.mode,
        wave: this.combat.wave,
        hostiles: this.combat.getAliveCount(),
        score: this.combat.score,
        elapsedRun: this.runElapsed,
        spreadPx: 7 + moveSpread + this.spreadBloom,
        bodycamOn: this.bodycamOn,
      });
    } else {
      // Slow sweeping cinematic menu vista camera gliding across the rain-lit compound
      this.rifle.root.visible = false;
      const t = this.elapsedTotal * 0.16;
      const camPos = new THREE.Vector3(Math.sin(t) * 9.5, 4.1 + Math.sin(t * 1.7) * 0.65, 9.8 + Math.cos(t) * 2.2);
      this.camera.position.copy(camPos);
      this.camera.lookAt(0, 1.8, -4.5);
      this.env.update(dt, this.elapsedTotal, camPos);
    }

    this.post.render(dt, this.elapsedTotal);
  };
}

new BlacksiteFPS();
