import {
  AdditiveBlending,
  BackSide,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  Mesh,
  Points,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  type Camera,
} from "three";

import {
  EMBER_LAVA_LIGHT_DIRECTION,
  EMBER_SUMMIT,
  EMBER_WIND_DIRECTION,
} from "./ember-shelf-layout";

/** The night palette, shared by the sky, the fog and the far ridges. */
export const EMBER_NIGHT = Object.freeze({
  zenith: "#040a1a",
  upper: "#0c1a36",
  /** Lit haze low over the valley the river runs down into. */
  hazeLit: "#4a2416",
  /** Haze on the cold side, away from the lava and the crater. */
  hazeCold: "#18233d",
  fog: "#1d120f",
  ridge: "#080506",
});

export interface EmberSkyElement {
  object: Group;
  update(deltaSeconds: number, elapsedSeconds: number, camera: Camera): void;
  dispose(): void;
}

/** Seconds between the crater's bursts of sparks, and one burst's length. */
export const EMBER_BURST_PERIOD = 13;
export const EMBER_BURST_LENGTH = 7;

/** 0 to 1: how strongly the crater is flaring at `seconds`. */
export function emberBurstLevel(seconds: number, motionScale: number): number {
  if (motionScale <= 0) return 0;
  const phase = seconds % EMBER_BURST_PERIOD;
  if (phase > EMBER_BURST_LENGTH) return 0;
  const t = phase / EMBER_BURST_LENGTH;
  return Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.6)), 2) * (1 - t * 0.6);
}

const SKY_RADIUS = 4800;

function summitDirection(): Vector3 {
  return new Vector3(EMBER_SUMMIT.x, EMBER_SUMMIT.rimHeight, EMBER_SUMMIT.z).normalize();
}

/**
 * Night sky over the volcano: deep blue above, lit haze low over the valley, an
 * ash plume rising from the summit crater with its underside lit red-orange,
 * stars through the gaps and a clear band of dark sky away from the plume. All
 * in one dome shader that follows the camera; the plume churns slowly.
 */
export function createEmberShelfSky(options: {
  motionScale: number;
  starDensity: number;
}): EmberSkyElement {
  const object = new Group();
  object.name = "EmberSky";
  const geometry = new SphereGeometry(SKY_RADIUS, 48, 24);
  const summit = summitDirection();
  const windSide = new Vector3(EMBER_WIND_DIRECTION.x, 0, EMBER_WIND_DIRECTION.z).normalize();
  const material = new ShaderMaterial({
    name: "EmberSkyMaterial",
    side: BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uBurst: { value: 0 },
      uZenith: { value: new Color(EMBER_NIGHT.zenith) },
      uUpper: { value: new Color(EMBER_NIGHT.upper) },
      uHazeLit: { value: new Color(EMBER_NIGHT.hazeLit) },
      uHazeCold: { value: new Color(EMBER_NIGHT.hazeCold) },
      uSummit: { value: summit },
      uWind: { value: windSide },
      uLava: { value: new Vector3().copy(EMBER_LAVA_LIGHT_DIRECTION).setY(0).normalize() },
      uStarDensity: { value: options.starDensity },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDirection;
      void main() {
        vDirection = normalize((modelMatrix * vec4(position, 1.0)).xyz - cameraPosition);
        vec4 clip = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
        gl_Position = clip.xyww;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uBurst;
      uniform vec3 uZenith;
      uniform vec3 uUpper;
      uniform vec3 uHazeLit;
      uniform vec3 uHazeCold;
      uniform vec3 uSummit;
      uniform vec3 uWind;
      uniform vec3 uLava;
      uniform float uStarDensity;
      varying vec3 vDirection;

      float hash(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }
      float hash3(vec3 p) {
        p = fract(p * 0.1031);
        p += dot(p, p.zyx + 31.32);
        return fract((p.x + p.y) * p.z);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                   mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 5; i++) {
          v += a * noise(p);
          p = r * p * 2.02 + vec2(13.0, 7.0);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vDirection);
        float h = d.y;
        vec2 flat2 = normalize(d.xz + vec2(1e-5));

        // Base night: deep blue up high, haze low down.
        vec3 sky = mix(uUpper, uZenith, smoothstep(0.05, 0.75, h));
        // The haze is lit where the lava and the valley lie, cold elsewhere.
        float lavaSide = 0.5 + 0.5 * dot(flat2, normalize(uLava.xz));
        float summitSide = 0.5 + 0.5 * dot(flat2, normalize(uSummit.xz));
        // Warm only towards the lava and the summit; the rest of the sky stays a
        // clear moonlit blue band, so the scene has a cool side.
        vec3 haze = mix(uHazeCold, uHazeLit, smoothstep(0.62, 1.0, max(lavaSide * 0.92, summitSide)));
        float hazeBand = exp(-max(h + 0.02, 0.0) * 9.0);
        sky = mix(sky, haze, clamp(hazeBand, 0.0, 1.0));

        // Plume coordinates: across (towards the wind side) and up from the crater.
        vec2 summitFlat = normalize(uSummit.xz);
        float summitUp = uSummit.y;
        float across = (flat2.x * summitFlat.y - flat2.y * summitFlat.x);
        // Positive "across" is to the right of the summit seen from the stage.
        float windAcross = sign(uWind.x * summitFlat.y - uWind.z * summitFlat.x);
        float facing = dot(flat2, summitFlat);
        float up = h - summitUp;
        float plume = 0.0;
        float billow = 0.5;
        float lit = 0.0;
        if (facing > 0.0 && up > -0.03) {
          float t = max(up, 0.0);
          // The column rises from the crater, then folds over with the wind and
          // spreads into a sheet: a slow lean low down, a strong one higher up.
          float centre = windAcross * (0.18 * t + 1.6 * t * t);
          float width = 0.03 + 0.22 * t + 0.7 * t * t;
          float churn = fbm(vec2(across * 7.0 - uTime * 0.004 * windAcross, up * 6.0 - uTime * 0.01));
          billow = fbm(vec2(across * 19.0 + 4.0, up * 16.0 - uTime * 0.018));
          // Warp the edge so it boils instead of running straight.
          float offset = (across - centre) / width + (churn - 0.5) * 1.6 + (billow - 0.5) * 0.7;
          float body = exp(-offset * offset * 1.1) * smoothstep(-0.03, 0.012, up);
          body *= smoothstep(0.6, 0.22, t);
          plume = smoothstep(0.2, 0.85, body * (0.45 + churn * 0.9 + billow * 0.45));
          plume *= 0.92;
          // Lit from below by the crater: strongest low, on the underside.
          lit = exp(-t * 34.0) * (0.7 + 0.5 * billow);
          lit += (1.0 - smoothstep(-0.2, 0.6, offset * windAcross)) * exp(-t * 12.0) * 0.08 * billow;
          lit *= 1.0 + min(uBurst, 1.0) * 0.6;
        }
        vec3 ash = vec3(0.016, 0.014, 0.016);
        vec3 glowColour = vec3(0.95, 0.27, 0.06);
        vec3 plumeColour = ash * (0.6 + billow * 0.8) + glowColour * clamp(lit, 0.0, 1.0) * 0.5;

        // Stars, hidden by haze and plume.
        vec3 cell = floor(d * 420.0);
        float star = hash3(cell);
        float starLight = smoothstep(1.0 - 0.0035 * uStarDensity, 1.0, star);
        vec3 local = fract(d * 420.0) - 0.5;
        starLight *= smoothstep(0.5, 0.05, length(local));
        float twinkle = 0.75 + 0.25 * sin(uTime * (1.3 + star * 3.0) + star * 40.0);
        starLight *= twinkle * smoothstep(0.04, 0.22, h) * (1.0 - plume);
        sky += vec3(0.85, 0.88, 1.0) * starLight * 1.6;

        sky = mix(sky, plumeColour, plume);

        // The crater's own glow on the horizon, flaring with each burst.
        float craterAngle = acos(clamp(dot(d, normalize(uSummit)), -1.0, 1.0));
        float crater = exp(-craterAngle * craterAngle * 1400.0) * (0.55 + uBurst * 1.2);
        crater += exp(-craterAngle * 38.0) * 0.06 * (1.0 + uBurst);
        sky += glowColour * crater;

        gl_FragColor = vec4(sky, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const dome = new Mesh(geometry, material);
  dome.name = "EmberSkyDome";
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  object.add(dome);

  // ---- Crater bursts: slow sparks thrown up out of the summit, far away.
  const burst = createCraterBurst(options.motionScale);
  object.add(burst.object);

  let clock = 0;
  return {
    object,
    update(deltaSeconds, _elapsedSeconds, camera) {
      clock += deltaSeconds * options.motionScale;
      dome.position.copy(camera.position);
      material.uniforms.uTime!.value = clock;
      const level = emberBurstLevel(clock, options.motionScale);
      material.uniforms.uBurst!.value = level;
      burst.update(clock);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      burst.dispose();
      object.clear();
    },
  };
}

function createCraterBurst(motionScale: number) {
  const count = 140;
  const seeds = new Float32Array(count * 4);
  const positions = new Float32Array(count * 3);
  for (let index = 0; index < count; index += 1) {
    const a = Math.sin(index * 12.9898) * 43758.5453;
    const b = Math.sin(index * 78.233) * 12345.6789;
    const c = Math.sin(index * 39.425) * 24634.6345;
    seeds.set(
      [a - Math.floor(a), b - Math.floor(b), c - Math.floor(c), (a + b - Math.floor(a + b))],
      index * 4
    );
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("aSeed", new Float32BufferAttribute(seeds, 4));
  const material = new ShaderMaterial({
    name: "EmberCraterBurst",
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uPeriod: { value: EMBER_BURST_PERIOD },
      uLength: { value: EMBER_BURST_LENGTH },
      uCrater: {
        value: new Vector3(EMBER_SUMMIT.x, EMBER_SUMMIT.rimHeight - 18, EMBER_SUMMIT.z),
      },
      uOn: { value: motionScale > 0 ? 1 : 0 },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime;
      uniform float uPeriod;
      uniform float uLength;
      uniform vec3 uCrater;
      uniform float uOn;
      varying float vHeat;
      void main() {
        float phase = mod(uTime, uPeriod) - aSeed.w * 1.2;
        float t = phase / (uLength - 1.2);
        float alive = step(0.0, t) * step(t, 1.0) * uOn;
        float angle = aSeed.x * 6.2831853;
        float spread = 0.25 + aSeed.y * 0.65;
        vec3 velocity = vec3(cos(angle) * spread, 1.0, sin(angle) * spread) * (32.0 + aSeed.z * 36.0);
        float seconds = clamp(t, 0.0, 1.0) * (uLength - 1.2);
        vec3 p = uCrater + velocity * seconds + vec3(0.0, -24.0, 0.0) * seconds * seconds;
        vHeat = alive * (1.0 - clamp(t, 0.0, 1.0));
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = alive * (2.6 + aSeed.y * 2.8);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vHeat;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float a = smoothstep(0.5, 0.0, length(c)) * vHeat;
        gl_FragColor = vec4(vec3(1.0, 0.5, 0.14) * a * 2.4, a);
      }
    `,
  });
  const object = new Points(geometry, material);
  object.name = "EmberCraterBurst";
  object.frustumCulled = false;
  return {
    object,
    update(clock: number) {
      material.uniforms.uTime!.value = clock;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
