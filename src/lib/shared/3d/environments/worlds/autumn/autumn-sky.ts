import {
  BackSide,
  Color,
  Mesh,
  ShaderMaterial,
  SphereGeometry,
  type Camera,
} from "three";

import type { SkyGradientConfig } from "../../domain/models/environment-models";
import type { AutumnSun } from "./autumn-sun";

export interface AutumnSky {
  object: Mesh;
  update(camera: Camera, elapsedSeconds: number): void;
  setColors(colors: SkyGradientConfig): void;
  dispose(): void;
}

const VERTEX = /* glsl */ `
  varying vec3 vDirection;
  void main() {
    vDirection = normalize(position);
    vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = clip.xyww;
  }
`;

// Amber at the tree line, through peach, to a clear teal-blue overhead. The
// sun's glow, its disc and the thin high clouds all read the shared sun
// uniform, so the sky can never disagree with the light.
const FRAGMENT = /* glsl */ `
  uniform vec3 uSunDirection;
  uniform vec3 uHorizon;
  uniform vec3 uMid;
  uniform vec3 uZenith;
  uniform vec3 uSunColor;
  uniform float uTime;
  varying vec3 vDirection;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float total = 0.0;
    float amplitude = 0.5;
    for (int i = 0; i < 5; i++) {
      total += valueNoise(p) * amplitude;
      p *= 2.07;
      amplitude *= 0.5;
    }
    return total;
  }

  void main() {
    vec3 direction = normalize(vDirection);
    float height = clamp(direction.y, -0.2, 1.0);
    float up = max(height, 0.0);
    vec3 color = mix(uHorizon, uMid, smoothstep(0.0, 0.16, up));
    color = mix(color, uZenith, smoothstep(0.12, 0.62, up));
    // Below the horizon the sky continues as the hazy amber the far hills sit in.
    color = mix(color, uHorizon * 0.92, smoothstep(0.0, -0.08, height));

    float toSun = max(dot(direction, uSunDirection), 0.0);
    // Warm the whole half of the sky facing the sun, then a tighter halo.
    float side = pow(toSun, 3.0);
    color = mix(color, color * vec3(1.18, 1.0, 0.78) + uSunColor * 0.12, side * (1.0 - smoothstep(0.0, 0.5, up)));
    color += uSunColor * (pow(toSun, 48.0) * 0.9 + pow(toSun, 320.0) * 2.5);
    float disc = smoothstep(0.99955, 0.99975, toSun);
    color = mix(color, vec3(1.0, 0.93, 0.78) * 3.2, disc);

    // A few thin high clouds, streaked along the wind, lit pink and gold.
    vec2 cloudPlane = direction.xz / max(direction.y + 0.12, 0.08);
    vec2 streak = vec2(cloudPlane.x * 0.55 + cloudPlane.y * 0.2, cloudPlane.y * 2.4);
    streak.x += uTime * 0.004;
    float cloud = fbm(streak * 0.6);
    cloud = smoothstep(0.56, 0.78, cloud) * smoothstep(0.03, 0.14, up) * (1.0 - smoothstep(0.5, 0.85, up));
    vec3 lit = mix(vec3(0.98, 0.62, 0.62), vec3(1.0, 0.8, 0.5), side);
    color = mix(color, lit * (0.85 + side * 0.6), cloud * 0.55);

    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createAutumnSky(
  colors: SkyGradientConfig,
  sun: AutumnSun
): AutumnSky {
  const geometry = new SphereGeometry(900, 48, 24);
  const material = new ShaderMaterial({
    name: "Autumn Sky",
    uniforms: {
      uSunDirection: sun.direction,
      uSunColor: sun.color,
      uHorizon: { value: new Color(colors.bottomColor) },
      uMid: { value: new Color(colors.midColor ?? colors.bottomColor) },
      uZenith: { value: new Color(colors.topColor) },
      uTime: { value: 0 },
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    side: BackSide,
    depthWrite: false,
    fog: false,
  });
  const object = new Mesh(geometry, material);
  object.name = "autumn-sky";
  object.frustumCulled = false;
  object.renderOrder = -1000;

  return {
    object,
    update(camera, elapsedSeconds) {
      object.position.copy(camera.position);
      material.uniforms.uTime!.value = elapsedSeconds;
    },
    setColors(next) {
      (material.uniforms.uHorizon!.value as Color).set(next.bottomColor);
      (material.uniforms.uMid!.value as Color).set(next.midColor ?? next.bottomColor);
      (material.uniforms.uZenith!.value as Color).set(next.topColor);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
