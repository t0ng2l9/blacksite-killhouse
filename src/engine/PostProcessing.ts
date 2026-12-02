import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

const CinematicPostShader = {
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(1920, 1080) },
    uTime: { value: 0 },
    uChromatic: { value: 0.0009 },
    uSharpen: { value: 0.24 },
    uVignette: { value: 0.36 },
    uGrain: { value: 0.028 },
    uBodycam: { value: 0.0 },
    uFlash: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uTime;
    uniform float uChromatic;
    uniform float uSharpen;
    uniform float uVignette;
    uniform float uGrain;
    uniform float uBodycam;
    uniform float uFlash;
    varying vec2 vUv;

    float rand(vec2 co) {
      return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453);
    }

    vec2 barrelDistort(vec2 uv, float k) {
      vec2 c = uv * 2.0 - 1.0;
      float r2 = dot(c, c);
      c *= (0.86 + k * r2);
      return c * 0.5 + 0.5;
    }

    void main() {
      // Optional bodycam wide-angle lens barrel distortion (full-frame GoPro/Axon optics)
      vec2 uv = mix(vUv, barrelDistort(vUv, 0.16), uBodycam);
      if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
        gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
        return;
      }

      vec2 texel = 1.0 / uResolution;
      vec2 centered = uv - 0.5;
      float dist = length(centered);

      // Subtle optical radial chromatic aberration
      float ca = (uChromatic + uBodycam * 0.0022) * (0.35 + dist * 1.65);
      vec2 dir = centered * ca;
      float r = texture2D(tDiffuse, uv + dir).r;
      float g = texture2D(tDiffuse, uv).g;
      float b = texture2D(tDiffuse, uv - dir).b;
      vec3 col = vec3(r, g, b);

      // Contrast-adaptive micro-sharpen (brings out PBR normal detail & gunmetal edges)
      vec3 n = texture2D(tDiffuse, uv + vec2(0.0, texel.y)).rgb;
      vec3 s = texture2D(tDiffuse, uv - vec2(0.0, texel.y)).rgb;
      vec3 e = texture2D(tDiffuse, uv + vec2(texel.x, 0.0)).rgb;
      vec3 w = texture2D(tDiffuse, uv - vec2(texel.x, 0.0)).rgb;
      vec3 blur = (n + s + e + w) * 0.25;
      float sharpAmt = uSharpen + uBodycam * 0.28;
      col = col + (col - blur) * sharpAmt;

      // Subtle cinematic S-curve + cool shadow / warm highlight split tone
      vec3 shadowsTint = vec3(0.95, 0.99, 1.05);
      vec3 highTint = vec3(1.03, 1.0, 0.96);
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col *= mix(shadowsTint, highTint, smoothstep(0.18, 0.82, lum));

      // Bodycam slightly desaturated tactical camera profile + faint scanlines
      if (uBodycam > 0.01) {
        vec3 gray = vec3(dot(col, vec3(0.299, 0.587, 0.114)));
        vec3 bcCol = mix(col, gray, 0.24) * vec3(0.96, 1.01, 1.04);
        float scan = sin(uv.y * uResolution.y * 1.15) * 0.018;
        bcCol -= scan;
        col = mix(col, bcCol, uBodycam);
      }

      // Explosion / muzzle shock flash
      col += vec3(1.0, 0.85, 0.65) * uFlash * 0.35;

      // Photographic vignette
      float vigStrength = uVignette + uBodycam * 0.32;
      float vig = 1.0 - smoothstep(0.42, 1.08, dist * (1.2 + vigStrength));
      col *= mix(1.0 - vigStrength, 1.0, vig);

      // Fine organic film grain
      float gAmt = uGrain + uBodycam * 0.032;
      float grain = (rand(uv * uResolution * 0.5 + fract(uTime) * 113.0) - 0.5) * gAmt;
      col += grain;

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

export class PostPipeline {
  public composer: EffectComposer;
  private bloomPass: UnrealBloomPass;
  private cinematicPass: ShaderPass;
  private bodycamTarget = 0;
  private bodycamCurrent = 0;
  private shockChromatic = 0;
  private shockFlash = 0;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera
  ) {
    const width = window.innerWidth;
    const height = window.innerHeight;

    const rt = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
      samples: 4,
    });

    this.composer = new EffectComposer(renderer, rt);
    this.composer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.composer.setSize(width, height);

    const renderPass = new RenderPass(scene, camera);
    this.composer.addPass(renderPass);

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      0.38, // subtle photorealistic bloom strength
      0.52, // soft radius
      0.86  // high threshold so only bright lights/muzzle/sparks/speculars bloom
    );
    this.composer.addPass(this.bloomPass);

    // Converts linear HDR to ACES Filmic sRGB
    const outputPass = new OutputPass();
    this.composer.addPass(outputPass);

    // Final photographic clarity, CA, grain, vignette, and optional bodycam optics
    this.cinematicPass = new ShaderPass(CinematicPostShader);
    this.cinematicPass.uniforms.uResolution.value.set(width, height);
    this.composer.addPass(this.cinematicPass);
  }

  public setBodycam(enabled: boolean): void {
    this.bodycamTarget = enabled ? 1 : 0;
  }

  public triggerShock(intensity = 1.0): void {
    this.shockChromatic = Math.min(0.014, this.shockChromatic + 0.008 * intensity);
    this.shockFlash = Math.min(1.0, this.shockFlash + 0.65 * intensity);
  }

  public setQuality(ultra: boolean, renderer: THREE.WebGLRenderer): void {
    const pr = ultra ? Math.min(window.devicePixelRatio, 2) : Math.min(window.devicePixelRatio, 1.25);
    renderer.setPixelRatio(pr);
    this.composer.setPixelRatio(pr);
    this.bloomPass.strength = ultra ? 0.38 : 0.28;
  }

  public resize(width: number, height: number): void {
    this.composer.setSize(width, height);
    this.bloomPass.setSize(width, height);
    this.cinematicPass.uniforms.uResolution.value.set(width, height);
  }

  public render(dt: number, elapsed: number): void {
    this.bodycamCurrent += (this.bodycamTarget - this.bodycamCurrent) * Math.min(1, dt * 8);
    this.shockChromatic = Math.max(0, this.shockChromatic - dt * 0.025);
    this.shockFlash = Math.max(0, this.shockFlash - dt * 3.8);

    const u = this.cinematicPass.uniforms;
    u.uTime.value = elapsed;
    u.uBodycam.value = this.bodycamCurrent;
    u.uChromatic.value = 0.00085 + this.shockChromatic;
    u.uFlash.value = this.shockFlash;

    this.composer.render();
  }
}
