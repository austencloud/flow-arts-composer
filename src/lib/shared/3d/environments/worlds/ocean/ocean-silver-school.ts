import {
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  ShaderMaterial,
  Vector2,
  Vector3,
} from "three";
import { OCEAN_WATER_GLSL, oceanWaterUniforms } from "./ocean-water-colour";

/**
 * One school of small silver fish that sweeps round behind the performer,
 * turning together and flashing as their flanks catch the sun.
 *
 * The school follows a long loop on the far side of the plaza from the
 * camera, so from any view it crosses behind the performer, about once
 * every twenty seconds, then swings away into the haze and comes back. The
 * loop's frame follows the camera slowly, so an orbit carries it round
 * without a jump. Fish further back in the school are where the leaders
 * were a moment before, so the school bends through each turn as one.
 * Nothing in the school comes within two metres of the line between the
 * camera and the performer.
 *
 * The whole school is one instanced draw. Every fish is placed in the
 * vertex shader from the loop's time; reduced motion holds the clock, so
 * the school hangs still.
 */

export const OCEAN_SILVER_SCHOOL_PERIOD = 20;
/** How far the loop's centre sits behind the performer, and its half-sizes. */
const LOOP_DISTANCE = 11;
const LOOP_ACROSS = 9.5;
const LOOP_DEPTH = 5.5;
const LOOP_HEIGHT = 3.4;
/** Clear space round the camera-to-performer line, metres. */
export const OCEAN_SCHOOL_CORRIDOR = 2;

/** A small fish, 15 cm before uFishScale, nose along +z, flank facing +x. */
function fishGeometry(): BufferGeometry {
  // Cross sections along the body: [z, half height, half width].
  const rings: [number, number, number][] = [
    [0.075, 0.0, 0.0],
    [0.06, 0.012, 0.006],
    [0.03, 0.022, 0.009],
    [0.0, 0.024, 0.009],
    [-0.035, 0.017, 0.006],
    [-0.06, 0.007, 0.003],
  ];
  const sides = 8;
  const positions: number[] = [];
  const normals: number[] = [];
  const along: number[] = [];
  const index: number[] = [];
  for (const [z, h, w] of rings) {
    for (let i = 0; i < sides; i += 1) {
      const a = (i / sides) * Math.PI * 2;
      const x = Math.cos(a) * w;
      const y = Math.sin(a) * h;
      positions.push(x, y, z);
      const n = new Vector3(Math.cos(a) / Math.max(w, 1e-3), Math.sin(a) / Math.max(h, 1e-3), 0).normalize();
      normals.push(n.x, n.y, n.z);
      along.push(z);
    }
  }
  for (let r = 0; r < rings.length - 1; r += 1) {
    for (let i = 0; i < sides; i += 1) {
      const a = r * sides + i;
      const b = r * sides + ((i + 1) % sides);
      const c = (r + 1) * sides + i;
      const d = (r + 1) * sides + ((i + 1) % sides);
      index.push(a, c, b, b, c, d);
    }
  }
  // The tail: a thin fork behind the last ring.
  const base = positions.length / 3;
  const tail: [number, number, number][] = [
    [0, 0, -0.058],
    [0, 0.028, -0.092],
    [0, -0.028, -0.092],
    [0, 0, -0.078],
  ];
  for (const [x, y, z] of tail) {
    positions.push(x, y, z);
    normals.push(1, 0, 0);
    along.push(z);
  }
  index.push(base, base + 1, base + 3, base, base + 3, base + 2);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  geometry.setAttribute("aAlong", new Float32BufferAttribute(along, 1));
  geometry.setIndex(index);
  return geometry;
}

const VERTEX = /* glsl */ `
  attribute float aAlong;
  attribute vec3 aSlot;   // lateral offset, vertical offset, lag (seconds)
  attribute float aPhase;
  uniform float uTime;
  uniform float uPeriod;
  uniform vec3 uLoopCentre;
  uniform vec2 uLoopAcross;  // unit, ground plane
  uniform vec2 uLoopDepth;   // unit, ground plane, away from the camera
  uniform vec3 uLoopSize;    // across, depth, height
  uniform vec3 uCorridorA;
  uniform vec3 uCorridorB;
  uniform float uCorridor;
  uniform float uFishScale;
  varying vec3 vNormal;
  varying vec3 vWorld;
  varying float vBelly;

  vec3 loopAt(float t) {
    float u = 6.28318530718 * t / uPeriod;
    // Slower on the near side, where it crosses behind the performer.
    float s = u - 0.38 * cos(u);
    vec2 ground = uLoopAcross * (uLoopSize.x * cos(s)) + uLoopDepth * (uLoopSize.y * sin(s));
    float rise = uLoopSize.z + 0.6 * sin(s * 2.0 + 1.0);
    return uLoopCentre + vec3(ground.x, rise, ground.y);
  }

  void main() {
    float t = uTime - aSlot.z;
    vec3 here = loopAt(t);
    vec3 ahead = loopAt(t + 0.15);
    vec3 forward = normalize(ahead - here);
    vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), forward));
    vec3 up = cross(forward, side);
    // Each fish holds its place in the school, breathing a little.
    float breathe = 1.0 + 0.12 * sin(uTime * 0.7 + aPhase);
    vec3 centre = here + side * aSlot.x * breathe + up * aSlot.y * breathe
      + vec3(sin(uTime * 1.3 + aPhase * 3.0), cos(uTime * 1.1 + aPhase * 2.0), 0.0) * 0.08;

    // Keep clear of the camera's line to the performer.
    vec3 ab = uCorridorB - uCorridorA;
    float k = clamp(dot(centre - uCorridorA, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
    vec3 off = centre - (uCorridorA + ab * k);
    float gap = length(off);
    if (gap < uCorridor) {
      vec3 away = gap > 1e-3 ? off / gap : up;
      centre += away * (uCorridor - gap);
    }

    // Swim: the tail sweeps, more towards the back of the body.
    vec3 p = position;
    float back = clamp(-aAlong / 0.09, 0.0, 1.0);
    p.x += sin(uTime * 13.0 + aPhase * 6.0 - aAlong * 40.0) * 0.012 * back * back;
    p *= uFishScale;
    // A slow roll of each fish, and one the whole school shares, passed
    // back through it by the lag: as the school turns, a wave of flanks
    // swings into the sun and flashes.
    float roll = sin(uTime * 0.9 + aPhase * 2.4) * 0.2 + sin(t * 0.63) * 0.55;
    float cr = cos(roll);
    float sr = sin(roll);
    vec3 rp = vec3(p.x * cr - p.y * sr, p.x * sr + p.y * cr, p.z);
    vec3 rn = vec3(normal.x * cr - normal.y * sr, normal.x * sr + normal.y * cr, normal.z);
    mat3 basis = mat3(side, up, forward);
    vec4 world = modelMatrix * vec4(centre + basis * rp, 1.0);
    vNormal = normalize(mat3(modelMatrix) * (basis * rn));
    vBelly = clamp(-rn.y, 0.0, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform vec3 uBack;
  uniform vec3 uFlank;
  uniform vec3 uSun;
  uniform float uFlash;
  varying vec3 vNormal;
  varying vec3 vWorld;
  varying float vBelly;
  ${OCEAN_WATER_GLSL}
  void main() {
    vec3 n = normalize(vNormal);
    if (!gl_FrontFacing) n = -n;
    vec3 v = normalize(cameraPosition - vWorld);
    float top = clamp(n.y, 0.0, 1.0);
    // Silver flanks are mirrors: they show the water they face, much
    // brighter, over a pale silver of their own, so the school reads as
    // bright fish in the blue and never as dark specks. Only a thin line
    // along the backs is darker.
    vec3 mirrored = oceanWaterColour(reflect(-v, n)) * uFlank * 1.7;
    vec3 silver = mix(mirrored, uFlank, 0.35);
    float back = smoothstep(0.55, 0.95, top);
    float light = 0.8 + 0.4 * max(dot(n, uSun), 0.0);
    vec3 colour = mix(silver, uBack * light, back * 0.8);
    colour = mix(colour, silver * 1.15, vBelly * 0.4);
    // The flash: the sun glancing off a flank towards the eye, wide enough
    // that a turning school lights up in a wave.
    vec3 r = reflect(-uSun, n);
    float glint = pow(max(dot(r, v), 0.0), 8.0);
    colour += vec3(0.9, 0.97, 1.0) * glint * uFlash;
    colour = oceanWaterApply(colour, vWorld);
    gl_FragColor = vec4(colour, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface OceanSilverSchool {
  object: InstancedMesh;
  readonly count: number;
  /**
   * Advance the loop, follow the camera's side, and keep the corridor clear.
   * Both points are in the coordinates of the group the school sits in.
   */
  update(deltaSeconds: number, motionScale: number, cameraGround: Vector3, performerGround: Vector3): void;
  dispose(): void;
}

export function createOceanSilverSchool(options: {
  count: number;
  sunDirection: Readonly<Vector3>;
  random?: () => number;
}): OceanSilverSchool {
  const random = options.random ?? Math.random;
  const count = options.count;
  const geometry = fishGeometry();
  const slots = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    // A loose lens of fish, longer than it is wide, packed towards the middle.
    const a = random() * Math.PI * 2;
    const r = Math.sqrt(random());
    slots[i * 3] = Math.cos(a) * r * 2.1;
    slots[i * 3 + 1] = Math.sin(a) * r * 0.95;
    slots[i * 3 + 2] = (random() - 0.5) * 2.2 + (random() - 0.5) * 0.8;
    phases[i] = random() * Math.PI * 2;
  }
  geometry.setAttribute("aSlot", new InstancedBufferAttribute(slots, 3));
  geometry.setAttribute("aPhase", new InstancedBufferAttribute(phases, 1));

  const uniforms = {
    ...oceanWaterUniforms,
    uTime: { value: 0 },
    uPeriod: { value: OCEAN_SILVER_SCHOOL_PERIOD },
    uLoopCentre: { value: new Vector3(0, 0, -LOOP_DISTANCE) },
    uLoopAcross: { value: new Vector2(1, 0) },
    uLoopDepth: { value: new Vector2(0, -1) },
    uLoopSize: { value: new Vector3(LOOP_ACROSS, LOOP_DEPTH, LOOP_HEIGHT) },
    uCorridorA: { value: new Vector3() },
    uCorridorB: { value: new Vector3() },
    uCorridor: { value: OCEAN_SCHOOL_CORRIDOR },
    // Scad-sized, about thirty centimetres: big enough to read as fish,
    // not specks, from the far side of the plaza.
    uFishScale: { value: 2.1 },
    uBack: { value: new Color("#5f8496") },
    uFlank: { value: new Color("#eef5f7") },
    uSun: { value: options.sunDirection.clone() },
    uFlash: { value: 1.6 },
  };
  const material = new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms,
    side: DoubleSide,
  });
  const mesh = new InstancedMesh(geometry, material, count);
  mesh.name = "OceanSilverSchool";
  // Placed in the vertex shader: the instance matrices stay identity.
  const identity = new Matrix4();
  for (let i = 0; i < count; i += 1) mesh.setMatrixAt(i, identity);
  mesh.frustumCulled = false;

  let bearing: number | null = null;
  const across = uniforms.uLoopAcross.value;
  const depth = uniforms.uLoopDepth.value;

  return {
    object: mesh,
    count,
    update(deltaSeconds, motionScale, cameraGround, performerGround) {
      uniforms.uTime.value += deltaSeconds * Math.max(0, motionScale);
      // The loop sits on the far side of the performer from the camera; its
      // frame turns after the camera over a few seconds.
      const target = Math.atan2(cameraGround.x - performerGround.x, cameraGround.z - performerGround.z) + Math.PI;
      if (bearing === null) bearing = target;
      let turn = target - bearing;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      bearing += turn * Math.min(1, deltaSeconds * 0.6);
      const dx = Math.sin(bearing);
      const dz = Math.cos(bearing);
      depth.x = dx;
      depth.y = dz;
      across.x = dz;
      across.y = -dx;
      uniforms.uLoopCentre.value.set(
        performerGround.x + dx * LOOP_DISTANCE,
        performerGround.y,
        performerGround.z + dz * LOOP_DISTANCE
      );
      uniforms.uCorridorA.value.copy(cameraGround);
      uniforms.uCorridorB.value.copy(performerGround).setY(performerGround.y + 1.2);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      mesh.dispose();
    },
  };
}
