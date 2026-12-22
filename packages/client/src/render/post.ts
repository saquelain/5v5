// B16a: the "High" image: HDR scene → bloom → colour grade → filmic tone mapping → vignette + grain → SMAA.
// pmndrs postprocessing merges the effects into one shader pass (TECH.md "Look B16a"). "Low" skips all of this.
import * as THREE from "three";
import {
  BlendFunction,
  BloomEffect,
  ClearPass,
  Effect,
  EffectComposer,
  EffectPass,
  NoiseEffect,
  RenderPass,
  SMAAEffect,
  SMAAPreset,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from "postprocessing";

/** Look tuning (B16a). Bloom only takes what is brighter than white: lamps, light strips, the reactor, flashes. */
export const LOOK = {
  exposure: 1.0,
  bloom: { threshold: 0.95, smoothing: 0.25, intensity: 1.1, radius: 0.72 },
  /** Split toning: shadows lean blue-teal, highlights lean warm (sodium), the GDD palette. */
  shadowTint: [0.9, 0.98, 1.1] as const,
  highlightTint: [1.08, 1.0, 0.9] as const,
  saturation: 1.08,
  contrast: 1.06,
  vignette: { offset: 0.32, darkness: 0.62 },
  grain: 0.16,
};

const GRADE = /* glsl */ `
uniform float exposure;
uniform vec3 shadowTint;
uniform vec3 highlightTint;
uniform float saturation;
uniform float contrast;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 c = inputColor.rgb * exposure;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c *= mix(shadowTint, highlightTint, smoothstep(0.02, 0.9, l));
  l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = max(mix(vec3(l), c, saturation), 0.0);
  // contrast around a dark mid-grey, in linear light (keeps blacks black, lifts the lit areas)
  c = pow(c / 0.18, vec3(contrast)) * 0.18;
  outputColor = vec4(c, inputColor.a);
}`;

class GradeEffect extends Effect {
  constructor() {
    super("GradeEffect", GRADE, {
      uniforms: new Map<string, THREE.Uniform>([
        ["exposure", new THREE.Uniform(LOOK.exposure)],
        ["shadowTint", new THREE.Uniform(new THREE.Vector3(...LOOK.shadowTint))],
        ["highlightTint", new THREE.Uniform(new THREE.Vector3(...LOOK.highlightTint))],
        ["saturation", new THREE.Uniform(LOOK.saturation)],
        ["contrast", new THREE.Uniform(LOOK.contrast)],
      ]),
    });
  }
}

export class Post {
  private readonly composer: EffectComposer;
  private readonly vmClear: ClearPass;
  private readonly vmPass: RenderPass;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, vmScene: THREE.Scene, vmCamera: THREE.Camera) {
    this.composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
    this.composer.addPass(new RenderPass(scene, camera));
    // the weapon: drawn over the world (depth cleared), inside the same graded image
    this.vmClear = new ClearPass(false, true, false);
    this.vmPass = new RenderPass(vmScene, vmCamera);
    this.vmPass.clearPass.enabled = false;
    this.composer.addPass(this.vmClear);
    this.composer.addPass(this.vmPass);
    const bloom = new BloomEffect({
      mipmapBlur: true,
      luminanceThreshold: LOOK.bloom.threshold,
      luminanceSmoothing: LOOK.bloom.smoothing,
      intensity: LOOK.bloom.intensity,
      radius: LOOK.bloom.radius,
    });
    const noise = new NoiseEffect({ premultiply: true, blendFunction: BlendFunction.SCREEN });
    noise.blendMode.opacity.value = LOOK.grain;
    this.composer.addPass(
      new EffectPass(
        camera,
        bloom,
        new GradeEffect(),
        // ACES keeps the teal and sodium colours saturated in the highlights (AgX greyed the reactor to white)
        new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }),
        new VignetteEffect({ offset: LOOK.vignette.offset, darkness: LOOK.vignette.darkness }),
        noise,
      ),
    );
    this.composer.addPass(new EffectPass(camera, new SMAAEffect({ preset: SMAAPreset.MEDIUM })));
  }

  /** The weapon pass on or off (off while peeking a teammate or dead). */
  setViewmodel(on: boolean): void {
    this.vmClear.enabled = on;
    this.vmPass.enabled = on;
  }

  setSize(w: number, h: number): void {
    this.composer.setSize(w, h);
  }

  render(dt: number): void {
    this.composer.render(dt);
  }

  dispose(): void {
    this.composer.dispose();
  }
}
