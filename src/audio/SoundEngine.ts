/**
 * Procedural AAA Tactical Web Audio Engine.
 * Zero external sound files: synthesizes punchy layered gunshots, concrete courtyard
 * convolution reverb, brass shell clinks, footsteps, reload foley, explosions, and rain ambience.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private reverb!: ConvolverNode;
  private reverbGain!: GainNode;
  private noiseBuf!: AudioBuffer;
  private rainGain: GainNode | null = null;
  private initialized = false;

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new AudioCtx();

    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.knee.value = 12;
    comp.ratio.value = 6;
    comp.attack.value = 0.002;
    comp.release.value = 0.14;

    this.master = this.ctx.createGain();
    this.master.gain.value = 0.72;
    this.master.connect(comp);
    comp.connect(this.ctx.destination);

    // Build shared 2s white noise buffer
    const sr = this.ctx.sampleRate;
    this.noiseBuf = this.ctx.createBuffer(1, sr * 2, sr);
    const nd = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < nd.length; i++) {
      nd[i] = Math.random() * 2 - 1;
    }

    // Build concrete courtyard impulse response for authentic gunshot tails
    this.reverb = this.ctx.createConvolver();
    const irLen = Math.floor(sr * 1.45);
    const ir = this.ctx.createBuffer(2, irLen, sr);
    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      for (let i = 0; i < irLen; i++) {
        const t = i / sr;
        const decay = Math.exp(-t * 4.2);
        // Early slapback concrete reflections at ~40ms & ~95ms
        const slap =
          (Math.abs(t - 0.042) < 0.005 ? 0.85 : 0) +
          (Math.abs(t - 0.094) < 0.007 ? 0.55 : 0);
        data[i] = (Math.random() * 2 - 1) * (decay * 0.45 + slap * 0.5);
      }
    }
    this.reverb.buffer = ir;
    this.reverbGain = this.ctx.createGain();
    this.reverbGain.gain.value = 0.42;
    this.reverb.connect(this.reverbGain);
    this.reverbGain.connect(this.master);

    this.startRainAmbience();
    this.initialized = true;
  }

  private startRainAmbience(): void {
    if (!this.ctx) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;

    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 950;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 4800;

    this.rainGain = this.ctx.createGain();
    this.rainGain.gain.value = 0.048;

    src.connect(hp);
    hp.connect(lp);
    lp.connect(this.rainGain);
    this.rainGain.connect(this.master);
    src.start();
  }

  public playGunshot(suppressed: boolean): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;

    // 1. Sub-bass chest punch
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(suppressed ? 155 : 190, now);
    osc.frequency.exponentialRampToValueAtTime(suppressed ? 44 : 36, now + (suppressed ? 0.065 : 0.13));
    oscGain.gain.setValueAtTime(suppressed ? 0.48 : 0.92, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + (suppressed ? 0.075 : 0.16));
    osc.connect(oscGain);
    oscGain.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.18);

    // 2. Supersonic crack / gas blast noise burst
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = suppressed ? 'bandpass' : 'lowpass';
    bp.frequency.setValueAtTime(suppressed ? 1850 : 4200, now);
    bp.frequency.exponentialRampToValueAtTime(suppressed ? 620 : 420, now + (suppressed ? 0.07 : 0.18));
    bp.Q.value = suppressed ? 1.8 : 0.7;

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(suppressed ? 0.42 : 1.0, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + (suppressed ? 0.08 : 0.22));

    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(this.master);
    if (!suppressed) {
      nGain.connect(this.reverb);
    }
    noise.start(now, Math.random() * 0.8, 0.25);

    // 3. Crisp mechanical bolt carrier clack
    const bolt = this.ctx.createOscillator();
    const bGain = this.ctx.createGain();
    bolt.type = 'square';
    bolt.frequency.setValueAtTime(2600 + Math.random() * 350, now + 0.014);
    bolt.frequency.exponentialRampToValueAtTime(980, now + 0.042);
    bGain.gain.setValueAtTime(suppressed ? 0.14 : 0.08, now + 0.014);
    bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    bolt.connect(bGain);
    bGain.connect(this.master);
    bolt.start(now + 0.014);
    bolt.stop(now + 0.05);

    // 4. Delayed brass casing clink on wet concrete
    this.scheduleShellClink(0.36 + Math.random() * 0.18);
  }

  private scheduleShellClink(delay: number): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    for (let bounce = 0; bounce < 2; bounce++) {
      const bt = t + bounce * (0.09 + Math.random() * 0.05);
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      const freq = 5200 + Math.random() * 1400;
      osc.frequency.setValueAtTime(freq, bt);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.92, bt + 0.032);
      g.gain.setValueAtTime(bounce === 0 ? 0.042 : 0.022, bt);
      g.gain.exponentialRampToValueAtTime(0.0005, bt + 0.036);
      osc.connect(g);
      g.connect(this.master);
      osc.start(bt);
      osc.stop(bt + 0.04);
    }
  }

  public playDryFire(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1750, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.025);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.035);
  }

  public playReloadStage(stage: 'magOut' | 'magIn' | 'boltSlap'): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = stage === 'boltSlap' ? 'sawtooth' : 'triangle';

    if (stage === 'magOut') {
      osc.frequency.setValueAtTime(620, now);
      osc.frequency.exponentialRampToValueAtTime(210, now + 0.07);
      g.gain.setValueAtTime(0.16, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    } else if (stage === 'magIn') {
      osc.frequency.setValueAtTime(260, now);
      osc.frequency.exponentialRampToValueAtTime(840, now + 0.055);
      g.gain.setValueAtTime(0.22, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    } else {
      osc.frequency.setValueAtTime(1400, now);
      osc.frequency.exponentialRampToValueAtTime(340, now + 0.065);
      g.gain.setValueAtTime(0.24, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    }

    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public playHitmarker(crit: boolean): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = crit ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(crit ? 2650 : 1450, now);
    osc.frequency.exponentialRampToValueAtTime(crit ? 1850 : 620, now + (crit ? 0.065 : 0.04));
    g.gain.setValueAtTime(crit ? 0.28 : 0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (crit ? 0.075 : 0.045));
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  public playImpact(surface: 'concrete' | 'metal' | 'wood' | 'glass', dist: number): void {
    if (!this.ctx) return;
    const att = Math.max(0.08, 1 - dist / 45);
    const now = this.ctx.currentTime;

    if (surface === 'metal') {
      // Metallic ping + subtle ricochet harmonic
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      const f = 1900 + Math.random() * 1200;
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.78, now + 0.14);
      g.gain.setValueAtTime(0.22 * att, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(g);
      g.connect(this.master);
      osc.start(now);
      osc.stop(now + 0.17);
    } else {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuf;
      const f = this.ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = surface === 'glass' ? 4600 : surface === 'wood' ? 950 : 1400;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.22 * att, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + (surface === 'glass' ? 0.14 : 0.07));
      noise.connect(f);
      f.connect(g);
      g.connect(this.master);
      noise.start(now, Math.random(), 0.16);
    }
  }

  public playFootstep(onMetal: boolean, sprint: boolean): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuf;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = onMetal ? 1100 + Math.random() * 250 : 340 + Math.random() * 120;
    filter.Q.value = onMetal ? 4.2 : 1.4;

    const g = this.ctx.createGain();
    const vol = (sprint ? 0.16 : 0.095) * (onMetal ? 1.15 : 1.0);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (onMetal ? 0.095 : 0.065));

    noise.connect(filter);
    filter.connect(g);
    g.connect(this.master);
    noise.start(now, Math.random(), 0.12);
  }

  public playExplosion(dist: number): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const att = Math.max(0.2, 1 - dist / 40);

    // Massive sub-bass boom
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(92, now);
    osc.frequency.exponentialRampToValueAtTime(22, now + 0.65);
    og.gain.setValueAtTime(1.1 * att, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.8);
    osc.connect(og);
    og.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.85);

    // Blast debris roar
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuf;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1400, now);
    lp.frequency.exponentialRampToValueAtTime(160, now + 1.1);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.95 * att, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 1.15);
    noise.connect(lp);
    lp.connect(ng);
    ng.connect(this.master);
    ng.connect(this.reverb);
    noise.start(now, 0, 1.2);
  }

  public playEnemyShot(dist: number): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const att = Math.max(0.08, 1 - dist / 35);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(125, now + 0.085);
    g.gain.setValueAtTime(0.24 * att, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  public playPlayerHurt(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.16);
    g.gain.setValueAtTime(0.45, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  public playToggleClick(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(2200, now);
    osc.frequency.exponentialRampToValueAtTime(1100, now + 0.025);
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.032);
  }
}
