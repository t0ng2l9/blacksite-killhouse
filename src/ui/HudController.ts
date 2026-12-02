import { WeaponState } from '../weapon/TacticalRifle';
import { GameMode } from '../enemies/CombatSystem';

export class HudController {
  private hudEl = document.getElementById('hud')!;
  private menuEl = document.getElementById('menu-overlay')!;
  private bodycamEl = document.getElementById('bodycam-overlay')!;
  private bcTimestamp = document.getElementById('bc-timestamp')!;
  private damageOverlay = document.getElementById('damage-overlay')!;

  private modeLabel = document.getElementById('hud-mode-label')!;
  private waveLabel = document.getElementById('hud-wave-label')!;
  private hostilesLabel = document.getElementById('hud-hostiles-label')!;
  private scoreEl = document.getElementById('hud-score')!;
  private timerEl = document.getElementById('hud-timer')!;
  private compassTape = document.getElementById('compass-tape')!;
  private compassDeg = document.getElementById('compass-deg')!;

  private crosshairEl = document.getElementById('crosshair')!;
  private hitmarkerEl = document.getElementById('hitmarker')!;
  private killFeedEl = document.getElementById('kill-feed')!;
  private centerBanner = document.getElementById('center-banner')!;
  private reloadPrompt = document.getElementById('reload-prompt')!;

  private stanceEl = document.getElementById('hud-stance')!;
  private fpsEl = document.getElementById('hud-fps')!;
  private hpVal = document.getElementById('hud-hp-val')!;
  private hpBar = document.getElementById('hud-hp-bar')!;
  private armorVal = document.getElementById('hud-armor-val')!;
  private armorBar = document.getElementById('hud-armor-bar')!;

  private fireModeEl = document.getElementById('hud-fire-mode')!;
  private magEl = document.getElementById('hud-ammo-mag')!;
  private resEl = document.getElementById('hud-ammo-res')!;

  private attSup = document.getElementById('att-sup')!;
  private attLas = document.getElementById('att-las')!;
  private attFl = document.getElementById('att-fl')!;
  private attBc = document.getElementById('att-bc')!;

  private hitmarkerTimer = 0;
  private bannerTimer = 0;
  private damageFlash = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;

  constructor() {
    this.buildCompassTape();
  }

  private buildCompassTape(): void {
    // 3 full 360° cycles in 15° steps so wrapping is completely seamless
    const labels: Record<number, string> = {
      0: 'N',
      45: 'NE',
      90: 'E',
      135: 'SE',
      180: 'S',
      225: 'SW',
      270: 'W',
      315: 'NW',
    };
    let html = '';
    for (let cycle = 0; cycle < 3; cycle++) {
      for (let deg = 0; deg < 360; deg += 15) {
        const lbl = labels[deg] ?? `${deg}`;
        const isCard = deg % 45 === 0;
        html += `<span class="compass-tick${isCard ? ' cardinal' : ''}">${lbl}</span>`;
      }
    }
    this.compassTape.innerHTML = html;
  }

  public setPlaying(playing: boolean): void {
    this.hudEl.classList.toggle('hidden', !playing);
    this.menuEl.classList.toggle('hidden', playing);
  }

  public setBodycamVisible(visible: boolean): void {
    this.bodycamEl.classList.toggle('hidden', !visible);
    this.attBc.classList.toggle('active', visible);
  }

  public triggerHitmarker(crit: boolean): void {
    this.hitmarkerTimer = 0.16;
    this.hitmarkerEl.classList.add('show');
    this.hitmarkerEl.classList.toggle('crit', crit);
  }

  public triggerDamageFlash(intensity = 0.85): void {
    this.damageFlash = Math.min(1, Math.max(this.damageFlash, intensity));
  }

  public pushKillFeed(text: string, crit = false): void {
    const item = document.createElement('div');
    item.className = `kf-item${crit ? ' crit' : ''}`;
    item.textContent = text;
    this.killFeedEl.prepend(item);
    while (this.killFeedEl.children.length > 5) {
      this.killFeedEl.lastChild?.remove();
    }
    setTimeout(() => {
      item.style.opacity = '0';
      item.style.transition = 'opacity 0.35s ease';
      setTimeout(() => item.remove(), 360);
    }, 3400);
  }

  public showBanner(text: string, duration = 2.6): void {
    this.centerBanner.textContent = text;
    this.centerBanner.classList.remove('hidden');
    this.bannerTimer = duration;
  }

  public update(params: {
    dt: number;
    yawRad: number;
    hp: number;
    armor: number;
    stance: string;
    weapon: WeaponState;
    mode: GameMode;
    wave: number;
    hostiles: number;
    score: number;
    elapsedRun: number;
    spreadPx: number;
    bodycamOn: boolean;
  }): void {
    const { dt, yawRad, hp, armor, stance, weapon, mode, wave, hostiles, score, elapsedRun, spreadPx, bodycamOn } = params;

    // FPS counter (updated twice per second)
    this.fpsAccum += dt;
    this.fpsFrames++;
    if (this.fpsAccum >= 0.45) {
      const fps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsEl.textContent = `${fps} FPS`;
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    // Compass heading (0° = North/-Z, 90° = East/+X)
    let deg = ((-yawRad * 180) / Math.PI) % 360;
    if (deg < 0) deg += 360;
    this.compassDeg.textContent = `${Math.round(deg).toString().padStart(3, '0')}°`;
    const pxPerDeg = 32 / 15;
    const centerCycleOffset = 360 * pxPerDeg; // middle cycle
    const shift = -(centerCycleOffset + deg * pxPerDeg) + 140 - 16;
    this.compassTape.style.transform = `translateX(${shift.toFixed(1)}px)`;

    // Mission strip
    this.modeLabel.textContent = mode === 'combat' ? 'LIVE BREACH' : 'KILLHOUSE TRIAL';
    this.waveLabel.textContent = mode === 'combat' ? `WAVE ${wave.toString().padStart(2, '0')}` : 'TIMED COURSE';
    this.hostilesLabel.textContent =
      mode === 'combat'
        ? `HOSTILES: ${hostiles.toString().padStart(2, '0')}`
        : `TARGETS: ${hostiles.toString().padStart(2, '0')}`;
    this.scoreEl.textContent = score.toString().padStart(4, '0');

    const mins = Math.floor(elapsedRun / 60);
    const secs = (elapsedRun % 60).toFixed(1).padStart(4, '0');
    this.timerEl.textContent = `${mins.toString().padStart(2, '0')}:${secs}`;

    // Health & Armor
    this.stanceEl.textContent = stance;
    const hpClamped = Math.max(0, Math.round(hp));
    const arClamped = Math.max(0, Math.round(armor));
    this.hpVal.textContent = `${hpClamped}`;
    this.hpBar.style.width = `${hpClamped}%`;
    this.armorVal.textContent = `${arClamped}`;
    this.armorBar.style.width = `${arClamped}%`;

    // Weapon status
    this.fireModeEl.textContent = weapon.fireMode;
    this.magEl.textContent = weapon.mag.toString().padStart(2, '0');
    this.magEl.classList.toggle('low', weapon.mag <= 7);
    this.resEl.textContent = `${weapon.reserve}`;
    this.reloadPrompt.classList.toggle('hidden', weapon.mag > 6 || weapon.isReloading);

    this.attSup.classList.toggle('active', weapon.suppressed);
    this.attLas.classList.toggle('active', weapon.laserOn);
    this.attFl.classList.toggle('active', weapon.flashlightOn);

    // Crosshair hides cleanly during ADS so player aims through glowing holographic optic
    const chOpacity = Math.max(0, 1 - weapon.adsFactor * 1.5);
    this.crosshairEl.style.opacity = chOpacity.toFixed(2);
    this.crosshairEl.style.setProperty('--ch-gap', `${Math.round(spreadPx)}px`);

    // Hitmarker decay
    if (this.hitmarkerTimer > 0) {
      this.hitmarkerTimer -= dt;
      if (this.hitmarkerTimer <= 0) {
        this.hitmarkerEl.classList.remove('show');
      }
    }

    // Center banner decay
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) {
        this.centerBanner.classList.add('hidden');
      }
    }

    // Damage flash decay (plus persistent low-HP pulse)
    this.damageFlash = Math.max(0, this.damageFlash - dt * 2.2);
    const lowHpPulse = hp < 35 ? (0.35 - hp / 100) * (0.7 + 0.3 * Math.sin(performance.now() * 0.008)) : 0;
    this.damageOverlay.style.opacity = Math.min(0.9, this.damageFlash + lowHpPulse).toFixed(2);

    // Live bodycam clock
    if (bodycamOn) {
      const now = new Date();
      const pad = (n: number) => n.toString().padStart(2, '0');
      this.bcTimestamp.textContent =
        `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ` +
        `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())} -0500`;
    }
  }
}
