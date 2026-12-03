import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Points,
  ShaderMaterial,
} from "three";

/**
 * A thin string of bubbles rising from one spot (a giant clam at the plaza's
 * edge) to the surface. Positions are computed in the shader from a clock, so
 * the string costs one draw and no per-frame uploads.
 */

const COUNT = 36;

export interface OceanBubbles {
  object: Points<BufferGeometry, ShaderMaterial>;
  setSource(x: number, y: number, z: number): void;
  update(deltaSeconds: number, motionScale: number): void;
  dispose(): void;
}

export function createOceanBubbles(options: { rise: number }): OceanBubbles {
  const positions = new Float32Array(COUNT * 3);
  const phases = new Float32Array(COUNT);
  const sizes = new Float32Array(COUNT);
  for (let index = 0; index < COUNT; index += 1) {
    phases[index] = index / COUNT + ((index * 0.618) % 1) * 0.02;
    sizes[index] = 0.025 + ((index * 0.37) % 1) * 0.035;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("aPhase", new Float32BufferAttribute(phases, 1));
  geometry.setAttribute("aSize", new Float32BufferAttribute(sizes, 1));
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uRise: { value: options.rise },
      uColor: { value: new Color("#e6fbff") },
    },
    vertexShader: /* glsl */ `
      attribute float aPhase;
      attribute float aSize;
      uniform float uTime;
      uniform float uRise;
      varying float vFade;
      void main() {
        float t = fract(aPhase + uTime / 14.0);
        float y = t * uRise;
        float wobble = sin(uTime * 3.0 + aPhase * 40.0) * 0.04 * (0.3 + t);
        vec3 p = position + vec3(wobble, y, cos(uTime * 2.6 + aPhase * 31.0) * 0.04 * (0.3 + t));
        vFade = smoothstep(0.0, 0.04, t) * smoothstep(1.0, 0.85, t);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = aSize * (1.0 + t) * 900.0 / -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vFade;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r = length(c);
        // A ring with a bright fleck: a bubble catching the sun.
        float ring = smoothstep(0.5, 0.38, r) * smoothstep(0.18, 0.36, r);
        float fleck = smoothstep(0.14, 0.0, length(c - vec2(-0.12, -0.12)));
        float alpha = (ring * 0.55 + fleck) * vFade;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
  const object = new Points(geometry, material);
  object.name = "OceanBubbles";
  object.frustumCulled = false;

  return {
    object,
    setSource(x, y, z) {
      object.position.set(x, y, z);
    },
    update(deltaSeconds, motionScale) {
      material.uniforms.uTime!.value += deltaSeconds * Math.max(0, motionScale);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
