import * as THREE from 'three';
import { MaterialLibrary } from '../textures/PBRTextures';

interface Tracer {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  gravity: number;
  life: number;
  maxLife: number;
  scaleGrow: number;
  bounce: number;
}

interface FlashLightFX {
  light: THREE.PointLight;
  life: number;
  maxLife: number;
  startIntensity: number;
}

export interface ActiveGrenade {
  mesh: THREE.Group;
  vel: THREE.Vector3;
  fuse: number;
  exploded: boolean;
}

export class EffectsSystem {
  private scene: THREE.Scene;
  private mats: MaterialLibrary;
  private tracers: Tracer[] = [];
  private particles: Particle[] = [];
  private decals: THREE.Mesh[] = [];
  private flashLights: FlashLightFX[] = [];
  public grenades: ActiveGrenade[] = [];

  private readonly maxDecals = 90;

  // Shared geometries/materials for zero-GC-spike runtime performance
  private tracerGeo = new THREE.CylinderGeometry(0.008, 0.008, 1.35, 5);
  private playerTracerMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(4.5, 2.8, 0.85),
    transparent: true,
    opacity: 0.92,
  });
  private enemyTracerMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(4.8, 0.35, 0.25),
    transparent: true,
    opacity: 0.95,
  });

  private shellGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.024, 6);
  private shellMat = new THREE.MeshStandardMaterial({
    color: 0xe6b850,
    roughness: 0.24,
    metalness: 0.95,
  });

  private sparkGeo = new THREE.BoxGeometry(0.018, 0.018, 0.09);
  private sparkMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(5.0, 2.5, 0.6),
  });

  private debrisGeo = new THREE.BoxGeometry(0.05, 0.05, 0.05);
  private dustGeo = new THREE.SphereGeometry(0.11, 6, 6);
  private decalGeo = new THREE.PlaneGeometry(0.16, 0.16);

  constructor(scene: THREE.Scene, mats: MaterialLibrary) {
    this.scene = scene;
    this.mats = mats;
    this.tracerGeo.rotateX(Math.PI / 2);
  }

  public spawnTracer(start: THREE.Vector3, end: THREE.Vector3, isEnemy = false): void {
    const dir = new THREE.Vector3().subVectors(end, start);
    const dist = dir.length();
    if (dist < 0.4) return;
    dir.normalize();

    const mesh = new THREE.Mesh(
      this.tracerGeo,
      isEnemy ? this.enemyTracerMat : this.playerTracerMat
    );
    mesh.position.copy(start).addScaledVector(dir, 0.7);
    mesh.lookAt(end);
    this.scene.add(mesh);

    const speed = isEnemy ? 65 : 155;
    const maxLife = Math.min(0.45, dist / speed);
    this.tracers.push({
      mesh,
      vel: dir.multiplyScalar(speed),
      life: maxLife,
      maxLife,
    });
  }

  public spawnShellCasing(
    origin: THREE.Vector3,
    cameraQuat: THREE.Quaternion
  ): void {
    const mesh = new THREE.Mesh(this.shellGeo, this.shellMat);
    mesh.position.copy(origin);
    mesh.quaternion.copy(cameraQuat);
    this.scene.add(mesh);

    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cameraQuat);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cameraQuat);
    const back = new THREE.Vector3(0, 0, 1).applyQuaternion(cameraQuat);

    const vel = new THREE.Vector3()
      .addScaledVector(right, 1.5 + Math.random() * 0.85)
      .addScaledVector(up, 0.9 + Math.random() * 0.5)
      .addScaledVector(back, 0.25 + Math.random() * 0.35);

    this.particles.push({
      mesh,
      vel,
      rotVel: new THREE.Vector3(14 + Math.random() * 12, 10 + Math.random() * 8, 16),
      gravity: 9.8,
      life: 2.2,
      maxLife: 2.2,
      scaleGrow: 0,
      bounce: 0.42,
    });
  }

  public spawnBulletImpact(
    point: THREE.Vector3,
    normal: THREE.Vector3,
    surface: 'concrete' | 'metal' | 'wood' | 'glass',
    addDecal = true
  ): void {
    // Persistent surface-aligned bullet hole decal
    if (addDecal && surface !== 'glass') {
      const decalMat =
        surface === 'metal' ? this.mats.bulletDecalMetal : this.mats.bulletDecalConcrete;
      const decal = new THREE.Mesh(this.decalGeo, decalMat);
      decal.position.copy(point).addScaledVector(normal, 0.008);
      decal.lookAt(point.clone().add(normal));
      decal.rotateZ(Math.random() * Math.PI * 2);
      const s = 0.75 + Math.random() * 0.55;
      decal.scale.setScalar(s);
      this.scene.add(decal);
      this.decals.push(decal);
      if (this.decals.length > this.maxDecals) {
        const old = this.decals.shift()!;
        this.scene.remove(old);
      }
    }

    // Sparks for metal or brief orange impact flash
    if (surface === 'metal') {
      this.spawnFlashLight(point, 0xffaa44, 10, 5, 0.07);
      for (let i = 0; i < 12; i++) {
        const spark = new THREE.Mesh(this.sparkGeo, this.sparkMat);
        spark.position.copy(point).addScaledVector(normal, 0.03);
        const vel = normal
          .clone()
          .multiplyScalar(2.5 + Math.random() * 4.5)
          .add(
            new THREE.Vector3(
              (Math.random() - 0.5) * 5.2,
              Math.random() * 3.8,
              (Math.random() - 0.5) * 5.2
            )
          );
        spark.lookAt(spark.position.clone().add(vel));
        this.scene.add(spark);
        this.particles.push({
          mesh: spark,
          vel,
          rotVel: new THREE.Vector3(0, 0, 0),
          gravity: 12.0,
          life: 0.28 + Math.random() * 0.25,
          maxLife: 0.53,
          scaleGrow: -1.1,
          bounce: 0.45,
        });
      }
    } else {
      // Concrete dust / wood splinters / glass shards
      const color =
        surface === 'wood' ? 0x8f6b45 : surface === 'glass' ? 0xbce8ff : 0x7c828a;
      const chunkMat = new THREE.MeshStandardMaterial({
        color,
        roughness: surface === 'glass' ? 0.1 : 0.9,
        metalness: surface === 'glass' ? 0.2 : 0.0,
      });

      for (let i = 0; i < 7; i++) {
        const chunk = new THREE.Mesh(this.debrisGeo, chunkMat);
        chunk.scale.setScalar(0.45 + Math.random() * 0.7);
        chunk.position.copy(point).addScaledVector(normal, 0.03);
        const vel = normal
          .clone()
          .multiplyScalar(1.6 + Math.random() * 3.0)
          .add(
            new THREE.Vector3(
              (Math.random() - 0.5) * 3.2,
              0.8 + Math.random() * 2.5,
              (Math.random() - 0.5) * 3.2
            )
          );
        this.scene.add(chunk);
        this.particles.push({
          mesh: chunk,
          vel,
          rotVel: new THREE.Vector3(8, 10, 9),
          gravity: 11,
          life: 0.45 + Math.random() * 0.35,
          maxLife: 0.8,
          scaleGrow: -0.5,
          bounce: 0.25,
        });
      }

      // Billowing impact dust puff
      const puffMat = new THREE.MeshBasicMaterial({
        color: surface === 'wood' ? 0x9b866d : 0x8e959e,
        transparent: true,
        opacity: 0.38,
        depthWrite: false,
      });
      for (let i = 0; i < 3; i++) {
        const puff = new THREE.Mesh(this.dustGeo, puffMat);
        puff.position.copy(point).addScaledVector(normal, 0.06);
        const vel = normal
          .clone()
          .multiplyScalar(0.6 + Math.random() * 0.7)
          .add(new THREE.Vector3((Math.random() - 0.5) * 0.7, 0.4, (Math.random() - 0.5) * 0.7));
        this.scene.add(puff);
        this.particles.push({
          mesh: puff,
          vel,
          rotVel: new THREE.Vector3(0, 0, 0),
          gravity: -0.4,
          life: 0.55,
          maxLife: 0.55,
          scaleGrow: 3.4,
          bounce: 0,
        });
      }
    }
  }

  public spawnExplosion(center: THREE.Vector3, radius = 5.5): void {
    // Blinding dynamic explosion light flash
    this.spawnFlashLight(center.clone().add(new THREE.Vector3(0, 0.6, 0)), 0xff7b24, 95, 24, 0.36);

    // Core incandescent fireball expanding spheres
    for (let i = 0; i < 8; i++) {
      const fireMat = new THREE.MeshBasicMaterial({
        color: i < 3 ? new THREE.Color(5.5, 2.8, 0.6) : new THREE.Color(3.5, 0.9, 0.15),
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
      });
      const fire = new THREE.Mesh(this.dustGeo, fireMat);
      fire.scale.setScalar(1.8 + Math.random() * 1.4);
      fire.position.copy(center).add(
        new THREE.Vector3((Math.random() - 0.5) * 0.7, Math.random() * 0.6, (Math.random() - 0.5) * 0.7)
      );
      this.scene.add(fire);
      this.particles.push({
        mesh: fire,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 3.8,
          1.5 + Math.random() * 3.5,
          (Math.random() - 0.5) * 3.8
        ),
        rotVel: new THREE.Vector3(0, 0, 0),
        gravity: -1.6,
        life: 0.42 + Math.random() * 0.25,
        maxLife: 0.67,
        scaleGrow: 8.0,
        bounce: 0,
      });
    }

    // Thick dark blast smoke plume
    for (let i = 0; i < 10; i++) {
      const smokeMat = new THREE.MeshBasicMaterial({
        color: 0x1a1e24,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
      });
      const smoke = new THREE.Mesh(this.dustGeo, smokeMat);
      smoke.scale.setScalar(2.4 + Math.random() * 1.8);
      smoke.position.copy(center).add(
        new THREE.Vector3((Math.random() - 0.5) * 1.2, 0.3 + Math.random() * 0.8, (Math.random() - 0.5) * 1.2)
      );
      this.scene.add(smoke);
      this.particles.push({
        mesh: smoke,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 2.5,
          2.0 + Math.random() * 2.5,
          (Math.random() - 0.5) * 2.5
        ),
        rotVel: new THREE.Vector3(0, 0, 0),
        gravity: -0.9,
        life: 1.4 + Math.random() * 0.7,
        maxLife: 2.1,
        scaleGrow: 6.0,
        bounce: 0,
      });
    }

    // Blazing shrapnel sparks & flying charred steel chunks
    for (let i = 0; i < 24; i++) {
      const spark = new THREE.Mesh(this.sparkGeo, this.sparkMat);
      spark.scale.setScalar(1.6);
      spark.position.copy(center);
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * radius * 3.2,
        3.5 + Math.random() * radius * 1.8,
        (Math.random() - 0.5) * radius * 3.2
      );
      spark.lookAt(center.clone().add(vel));
      this.scene.add(spark);
      this.particles.push({
        mesh: spark,
        vel,
        rotVel: new THREE.Vector3(10, 12, 8),
        gravity: 14,
        life: 0.65 + Math.random() * 0.55,
        maxLife: 1.2,
        scaleGrow: -0.4,
        bounce: 0.45,
      });
    }
  }

  public spawnMetalShatter(center: THREE.Vector3): void {
    this.spawnFlashLight(center, 0xff5522, 28, 12, 0.16);
    const armorMat = new THREE.MeshStandardMaterial({
      color: 0x262c34,
      roughness: 0.4,
      metalness: 0.85,
    });
    for (let i = 0; i < 16; i++) {
      const isSpark = i < 9;
      const mesh = new THREE.Mesh(
        isSpark ? this.sparkGeo : this.debrisGeo,
        isSpark ? this.sparkMat : armorMat
      );
      if (!isSpark) mesh.scale.set(2.2, 0.8, 1.8);
      mesh.position.copy(center);
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 8.5,
        2.0 + Math.random() * 5.2,
        (Math.random() - 0.5) * 8.5
      );
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vel,
        rotVel: new THREE.Vector3(9, 13, 11),
        gravity: 13.5,
        life: isSpark ? 0.55 : 1.4,
        maxLife: isSpark ? 0.55 : 1.4,
        scaleGrow: isSpark ? -0.8 : 0,
        bounce: 0.35,
      });
    }
  }

  public throwGrenade(origin: THREE.Vector3, dir: THREE.Vector3): void {
    const g = new THREE.Group();
    g.position.copy(origin);
    const body = new THREE.Mesh(
      new THREE.SphereGeometry(0.068, 10, 10),
      new THREE.MeshStandardMaterial({ color: 0x3b4834, roughness: 0.6, metalness: 0.4 })
    );
    const blink = new THREE.Mesh(
      new THREE.SphereGeometry(0.024, 6, 6),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(4.5, 0.2, 0.2) })
    );
    blink.position.y = 0.075;
    g.add(body, blink);
    this.scene.add(g);

    const vel = dir.clone().multiplyScalar(15.5);
    vel.y += 3.2;

    this.grenades.push({
      mesh: g,
      vel,
      fuse: 2.1,
      exploded: false,
    });
  }

  private spawnFlashLight(
    pos: THREE.Vector3,
    colorHex: number,
    intensity: number,
    distance: number,
    duration: number
  ): void {
    const light = new THREE.PointLight(colorHex, intensity, distance, 1.8);
    light.position.copy(pos);
    this.scene.add(light);
    this.flashLights.push({
      light,
      life: duration,
      maxLife: duration,
      startIntensity: intensity,
    });
  }

  public update(
    dt: number,
    colliders: THREE.Box3[],
    onGrenadeExplode: (pos: THREE.Vector3) => void
  ): void {
    // Tracers
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.mesh.position.addScaledVector(t.vel, dt);
      t.life -= dt;
      if (t.life <= 0) {
        this.scene.remove(t.mesh);
        this.tracers.splice(i, 1);
      }
    }

    // Particles (sparks, dust, brass shells, debris)
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        this.particles.splice(i, 1);
        continue;
      }

      p.vel.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += p.rotVel.x * dt;
      p.mesh.rotation.y += p.rotVel.y * dt;
      p.mesh.rotation.z += p.rotVel.z * dt;

      if (p.bounce > 0 && p.mesh.position.y < 0.025) {
        p.mesh.position.y = 0.025;
        p.vel.y = -p.vel.y * p.bounce;
        p.vel.x *= 0.72;
        p.vel.z *= 0.72;
        p.rotVel.multiplyScalar(0.65);
      }

      if (p.scaleGrow !== 0) {
        const s = Math.max(0.05, p.mesh.scale.x + p.scaleGrow * dt);
        p.mesh.scale.setScalar(s);
      }

      const mat = p.mesh.material;
      if (mat instanceof THREE.MeshBasicMaterial && mat.transparent) {
        mat.opacity = Math.max(0, (p.life / p.maxLife) * 0.72);
      }
    }

    // Dynamic transient lights
    for (let i = this.flashLights.length - 1; i >= 0; i--) {
      const f = this.flashLights[i];
      f.life -= dt;
      if (f.life <= 0) {
        this.scene.remove(f.light);
        this.flashLights.splice(i, 1);
      } else {
        f.light.intensity = f.startIntensity * (f.life / f.maxLife);
      }
    }

    // Active thrown frag grenades
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const gr = this.grenades[i];
      gr.fuse -= dt;
      gr.vel.y -= 16.5 * dt;
      const nextPos = gr.mesh.position.clone().addScaledVector(gr.vel, dt);

      // Floor bounce
      if (nextPos.y < 0.08) {
        nextPos.y = 0.08;
        gr.vel.y = -gr.vel.y * 0.42;
        gr.vel.x *= 0.74;
        gr.vel.z *= 0.74;
      }

      // Simple wall/box bounce
      for (const box of colliders) {
        if (box.containsPoint(nextPos)) {
          gr.vel.x *= -0.45;
          gr.vel.z *= -0.45;
          nextPos.copy(gr.mesh.position).addScaledVector(gr.vel, dt);
          break;
        }
      }

      gr.mesh.position.copy(nextPos);
      gr.mesh.rotation.x += dt * 7;
      gr.mesh.rotation.z += dt * 5;

      if (gr.fuse <= 0 && !gr.exploded) {
        gr.exploded = true;
        const pos = gr.mesh.position.clone();
        this.scene.remove(gr.mesh);
        this.grenades.splice(i, 1);
        this.spawnExplosion(pos, 6.2);
        onGrenadeExplode(pos);
      }
    }
  }
}
