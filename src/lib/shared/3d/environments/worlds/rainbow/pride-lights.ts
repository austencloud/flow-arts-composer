import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Points,
  Quaternion,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  type Camera,
  type IUniform,
  type Object3D,
} from "three";
import { createPrideHaloMaterial } from "./pride-materials";
import {
  getPrideCanopyScale,
  getPrideMastBase,
  getPrideSailCorners,
  prideAzimuthDirection,
  prideRimPoint,
  PRIDE_CAMP_LIGHTS,
  PRIDE_DECK_TOP,
  PRIDE_FESTOON_MAST_HEIGHT,
  PRIDE_FLOATING_LANTERNS,
  PRIDE_FLOATING_LANTERN_OFFSETS,
  PRIDE_RIM_POST_AZIMUTHS,
  PRIDE_RIM_POST_HEIGHT,
  PRIDE_RIM_POST_OFFSET,
  PRIDE_SAIL_AZIMUTHS,
  PRIDE_SAIL_COLORS,
} from "./pride-lakeside-layout";

/**
 * The scene's small lights, each with a visible source: festoon bulbs strung
 * between the masts and the rim posts, the sails' up-light beams, camp lights
 * on the far shore with their streaks on the water, floating lanterns and
 * fireflies. Positions are in the stage group's metres.
 */

type Uniform<T> = IUniform<T>;

const BULB_SPACING = 0.6;
const WARM_BULB = new Color(2.6, 1.55, 0.62);
const WARM_HALO = new Color(1.0, 0.62, 0.28);

function hash(n: number): number {
  const x = Math.sin(n * 91.7 + 17.3) * 43758.5453;
  return x - Math.floor(x);
}

interface Span {
  from: Vector3;
  to: Vector3;
  sag: number;
  /** Strung along the rim rail between two posts rather than straight
   * across, so it never hangs in over the deck. */
  arc?: { from: number; to: number; radius: number };
}

interface Bulb {
  base: Vector3;
  swingAxis: Vector3;
  swing: number;
  phase: number;
}

/** Where a mast carries its festoon, for a deck radius. */
export function getPrideFestoonMastPoint(index: number, deckRadius: number) {
  return getPrideMastBase(index, deckRadius).setY(
    PRIDE_FESTOON_MAST_HEIGHT * getPrideCanopyScale(deckRadius).vertical
  );
}

/** The hook on top of a rim post. */
export function getPrideRimPostHook(index: number, deckRadius: number) {
  return prideRimPoint(
    PRIDE_RIM_POST_AZIMUTHS[index] ?? 0,
    deckRadius,
    PRIDE_RIM_POST_OFFSET
  ).setY(PRIDE_DECK_TOP + PRIDE_RIM_POST_HEIGHT);
}

function nearestRimPost(azimuth: number): number {
  let best = 0;
  PRIDE_RIM_POST_AZIMUTHS.forEach((candidate, index) => {
    if (
      Math.abs(candidate - azimuth) <
      Math.abs((PRIDE_RIM_POST_AZIMUTHS[best] ?? 0) - azimuth)
    )
      best = index;
  });
  return best;
}

export interface PrideFestoons {
  group: Group;
  bulbs: InstancedMesh;
  setRadius(radius: number): void;
  update(time: number): void;
  dispose(): void;
}

export function createPrideFestoons(time: Uniform<number>): PrideFestoons {
  const group = new Group();
  group.name = "rainbow-festoons";
  const bulbGeometry = new SphereGeometry(0.05, 8, 6);
  const bulbMaterial = new MeshBasicMaterial({ color: WARM_BULB });
  bulbMaterial.name = "PR_FestoonBulb";
  capPrideBulbSize(bulbMaterial);
  let bulbs = new InstancedMesh(bulbGeometry, bulbMaterial, 256);
  bulbs.name = "rainbow-festoon-bulbs";
  bulbs.frustumCulled = false;
  group.add(bulbs);
  const haloGeometry = new BufferGeometry();
  const halos = new Points(
    haloGeometry,
    createPrideHaloMaterial(WARM_HALO, 0.34, time)
  );
  halos.name = "rainbow-festoon-halos";
  halos.frustumCulled = false;
  group.add(halos);
  const wireGeometry = new BufferGeometry();
  const wires = new LineSegments(
    wireGeometry,
    new LineBasicMaterial({ color: "#16110d" })
  );
  wires.name = "rainbow-festoon-wires";
  wires.frustumCulled = false;
  group.add(wires);

  let bulbList: Bulb[] = [];
  let spans: Span[] = [];
  const wireSteps = 14;
  const matrix = new Matrix4();
  const at = new Vector3();

  function across(span: Span, t: number): Vector3 {
    if (span.arc)
      return prideAzimuthDirection(
        span.arc.from + (span.arc.to - span.arc.from) * t
      );
    return new Vector3(
      span.to.z - span.from.z,
      0,
      span.from.x - span.to.x
    ).normalize();
  }

  function point(span: Span, t: number, swing: number, out: Vector3) {
    const drop = 4 * t * (1 - t);
    if (span.arc) {
      out
        .copy(across(span, t))
        .multiplyScalar(span.arc.radius)
        .setY(span.from.y + (span.to.y - span.from.y) * t);
    } else {
      out.lerpVectors(span.from, span.to, t);
    }
    out.y -= span.sag * drop;
    out.addScaledVector(across(span, t), swing * drop);
    return out;
  }

  function swingOf(span: Span, length: number): number {
    return span.arc ? 0.02 : 0.035 + 0.01 * Math.min(length, 12);
  }

  function setRadius(radius: number) {
    spans = [];
    const masts = PRIDE_SAIL_AZIMUTHS.map((_, index) =>
      getPrideFestoonMastPoint(index, radius)
    );
    const posts = PRIDE_RIM_POST_AZIMUTHS.map((_, index) =>
      getPrideRimPostHook(index, radius)
    );
    for (let index = 1; index < masts.length; index += 1) {
      const length = masts[index]!.distanceTo(masts[index - 1]!);
      spans.push({
        from: masts[index - 1]!,
        to: masts[index]!,
        sag: 0.06 * length + 0.12,
      });
    }
    PRIDE_SAIL_AZIMUTHS.forEach((azimuth, index) => {
      const post = posts[nearestRimPost(azimuth)]!;
      const length = masts[index]!.distanceTo(post);
      spans.push({ from: masts[index]!, to: post, sag: 0.04 * length + 0.1 });
    });
    for (let index = 1; index < posts.length; index += 1) {
      const length = posts[index]!.distanceTo(posts[index - 1]!);
      spans.push({
        from: posts[index - 1]!,
        to: posts[index]!,
        sag: Math.min(0.05 * length + 0.04, 0.3),
        arc: {
          from: PRIDE_RIM_POST_AZIMUTHS[index - 1]!,
          to: PRIDE_RIM_POST_AZIMUTHS[index]!,
          radius: radius + PRIDE_RIM_POST_OFFSET,
        },
      });
    }
    bulbList = [];
    spans.forEach((span, spanIndex) => {
      const length = span.from.distanceTo(span.to);
      const count = Math.max(2, Math.floor(length / BULB_SPACING));
      for (let index = 0; index < count; index += 1) {
        const t = (index + 0.5) / count;
        bulbList.push({
          base: point(span, t, 0, new Vector3()).add(new Vector3(0, -0.06, 0)),
          swingAxis: across(span, t),
          swing: 4 * t * (1 - t) * swingOf(span, length),
          phase: spanIndex * 1.7 + hash(spanIndex) * 6,
        });
      }
    });
    if (bulbList.length > bulbs.instanceMatrix.count) {
      group.remove(bulbs);
      bulbs.dispose();
      bulbs = new InstancedMesh(
        bulbGeometry,
        bulbMaterial,
        Math.ceil(bulbList.length * 1.25)
      );
      bulbs.name = "rainbow-festoon-bulbs";
      bulbs.frustumCulled = false;
      group.add(bulbs);
    }
    bulbs.count = bulbList.length;
    haloGeometry.setAttribute(
      "position",
      new BufferAttribute(new Float32Array(bulbList.length * 3), 3)
    );
    haloGeometry.setAttribute(
      "aPhase",
      new BufferAttribute(new Float32Array(bulbList.length).fill(-1), 1)
    );
    wireGeometry.setAttribute(
      "position",
      new BufferAttribute(new Float32Array(spans.length * wireSteps * 6), 3)
    );
    update(time.value);
  }

  function update(seconds: number) {
    const halo = haloGeometry.attributes.position as BufferAttribute | undefined;
    bulbList.forEach((bulb, index) => {
      const sway = Math.sin(seconds * 0.8 + bulb.phase) * bulb.swing;
      at.copy(bulb.base).addScaledVector(bulb.swingAxis, sway);
      matrix.makeTranslation(at.x, at.y, at.z);
      bulbs.setMatrixAt(index, matrix);
      halo?.setXYZ(index, at.x, at.y, at.z);
    });
    bulbs.instanceMatrix.needsUpdate = true;
    if (halo) halo.needsUpdate = true;
    const wire = wireGeometry.attributes.position as BufferAttribute | undefined;
    if (!wire) return;
    const a = new Vector3();
    const b = new Vector3();
    spans.forEach((span, spanIndex) => {
      const length = span.from.distanceTo(span.to);
      const amplitude = swingOf(span, length);
      const phase = spanIndex * 1.7 + hash(spanIndex) * 6;
      const sway = Math.sin(seconds * 0.8 + phase) * amplitude;
      for (let step = 0; step < wireSteps; step += 1) {
        point(span, step / wireSteps, sway, a);
        point(span, (step + 1) / wireSteps, sway, b);
        const offset = (spanIndex * wireSteps + step) * 2;
        wire.setXYZ(offset, a.x, a.y, a.z);
        wire.setXYZ(offset + 1, b.x, b.y, b.z);
      }
    });
    wire.needsUpdate = true;
  }

  return {
    group,
    get bulbs() {
      return bulbs;
    },
    setRadius,
    update,
    dispose() {
      bulbs.dispose();
      bulbGeometry.dispose();
      bulbMaterial.dispose();
      haloGeometry.dispose();
      (halos.material as ShaderMaterial).dispose();
      wireGeometry.dispose();
      (wires.material as LineBasicMaterial).dispose();
      group.clear();
    },
  };
}

/** Soft light shafts from each mast's up-light onto its sail. */
export interface PrideBeams {
  group: Group;
  setRadius(radius: number): void;
  dispose(): void;
}

export function createPrideBeams(): PrideBeams {
  const group = new Group();
  group.name = "rainbow-up-light-beams";
  const geometry = new CylinderGeometry(1, 0.08, 1, 20, 1, true);
  geometry.translate(0, 0.5, 0);
  const meshes = PRIDE_SAIL_COLORS.map((colour, index) => {
    const material = new ShaderMaterial({
      name: `PR_UpBeam_${index}`,
      uniforms: { uColour: { value: new Color(colour) } },
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: AdditiveBlending,
      vertexShader: /* glsl */ `
        varying float vAlong;
        varying vec3 vNormalWorld;
        varying vec3 vWorld;
        void main() {
          vAlong = uv.y;
          vec4 world = modelMatrix * vec4(position, 1.0);
          vWorld = world.xyz;
          vNormalWorld = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColour;
        varying float vAlong;
        varying vec3 vNormalWorld;
        varying vec3 vWorld;
        void main() {
          vec3 view = normalize(cameraPosition - vWorld);
          float facing = abs(dot(normalize(vNormalWorld), view));
          float along = pow(1.0 - vAlong, 1.6);
          float a = along * pow(facing, 2.0) * 0.07;
          gl_FragColor = vec4(uColour * a, 1.0);
        }
      `,
    });
    const mesh = new Mesh(geometry, material);
    mesh.name = `rainbow-up-light-beam-${index}`;
    mesh.frustumCulled = false;
    group.add(mesh);
    return mesh;
  });
  const up = new Vector3(0, 1, 0);
  const quaternion = new Quaternion();
  return {
    group,
    setRadius(radius) {
      const { horizontal } = getPrideCanopyScale(radius);
      meshes.forEach((mesh, index) => {
        const corners = getPrideSailCorners(index, radius);
        const toSail = corners.glowCentre.clone().sub(corners.upLight);
        const length = toSail.length();
        quaternion.setFromUnitVectors(up, toSail.normalize());
        mesh.position.copy(corners.upLight);
        mesh.quaternion.copy(quaternion);
        mesh.scale.set(1.3 * horizontal, length, 1.3 * horizontal);
      });
    },
    dispose() {
      geometry.dispose();
      for (const mesh of meshes) (mesh.material as ShaderMaterial).dispose();
      group.clear();
    },
  };
}

/** Camp lights on the far shore, each with its streak on the water. */
export interface PrideCampLights {
  group: Group;
  update(camera: Camera, waterWorldY: number, time: number): void;
  dispose(): void;
}

export function createPrideCampLights(time: Uniform<number>): PrideCampLights {
  const group = new Group();
  group.name = "rainbow-camp-lights";
  const positions = PRIDE_CAMP_LIGHTS.map(([azimuth, distance, height]) =>
    prideAzimuthDirection(azimuth).multiplyScalar(distance).setY(height)
  );
  const pointGeometry = new BufferGeometry();
  pointGeometry.setAttribute(
    "position",
    new BufferAttribute(
      new Float32Array(positions.flatMap((p) => [p.x, p.y, p.z])),
      3
    )
  );
  pointGeometry.setAttribute(
    "aPhase",
    new BufferAttribute(new Float32Array(positions.length).fill(-1), 1)
  );
  const pointMaterial = createPrideHaloMaterial(
    new Color(1.0, 0.55, 0.2),
    1.1,
    time
  );
  pointMaterial.fog = false;
  const points = new Points(pointGeometry, pointMaterial);
  points.name = "rainbow-camp-light-points";
  points.frustumCulled = false;
  group.add(points);
  const streakGeometry = new PlaneGeometry(1, 1);
  streakGeometry.rotateX(-Math.PI / 2);
  streakGeometry.translate(0, 0, 0.5);
  const streakMaterial = new ShaderMaterial({
    name: "PR_CampStreak",
    uniforms: { uTime: time, uColour: { value: new Color(1.0, 0.5, 0.18) } },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColour;
      varying vec2 vUv;
      void main() {
        float along = 1.0 - vUv.y;
        float across = abs(vUv.x - 0.5) * 2.0;
        float ripple = 0.6 + 0.4 * sin(along * 140.0 - uTime * 1.6)
          * sin(along * 37.0 + uTime * 0.7);
        float a = exp(-along * 4.0) * (1.0 - across * across) * ripple * 0.32;
        gl_FragColor = vec4(uColour * a, 1.0);
      }
    `,
  });
  const streaks = positions.map((position, index) => {
    const streak = new Mesh(streakGeometry, streakMaterial);
    streak.name = `rainbow-camp-streak-${index}`;
    streak.position.set(position.x, 0.02, position.z);
    streak.frustumCulled = false;
    group.add(streak);
    return streak;
  });
  const cameraLocal = new Vector3();
  return {
    group,
    update(camera) {
      group.updateWorldMatrix(true, false);
      group.worldToLocal(camera.getWorldPosition(cameraLocal));
      streaks.forEach((streak, index) => {
        const source = positions[index]!;
        const dx = cameraLocal.x - source.x;
        const dz = cameraLocal.z - source.z;
        const reach = Math.hypot(dx, dz);
        streak.rotation.y = Math.atan2(dx, dz);
        // Longer for higher lights; never more than a fifth of the way in.
        streak.scale.set(0.9, 1, Math.min(reach * 0.22, 9 + source.y * 9));
      });
    },
    dispose() {
      pointGeometry.dispose();
      pointMaterial.dispose();
      streakGeometry.dispose();
      streakMaterial.dispose();
      group.clear();
    },
  };
}

/** Floating paper lanterns drifting just outside the rim, behind the cast. */
export interface PrideFloatingLanterns {
  group: Group;
  lanterns: Object3D[];
  setRadius(radius: number): void;
  update(time: number): void;
  dispose(): void;
}

/**
 * Bulbs stay small glows however close the camera comes: each instance shrinks
 * about its own centre so it never draws wider than BULB_CAP_PX across, and
 * its edge fades towards the silhouette instead of ending in a hard disc.
 */
const BULB_CAP_PX = 7;
export function capPrideBulbSize(material: MeshBasicMaterial): void {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying float vBulbFacing;"
      )
      .replace(
        "#include <project_vertex>",
        /* glsl */ `#include <project_vertex>
        {
          vec4 bulbCentre = vec4(0.0, 0.0, 0.0, 1.0);
          #ifdef USE_INSTANCING
            bulbCentre = instanceMatrix * bulbCentre;
          #endif
          bulbCentre = modelViewMatrix * bulbCentre;
          vec3 fromCentre = mvPosition.xyz - bulbCentre.xyz;
          float depth = max(-bulbCentre.z, 0.01);
          // Radius in pixels at a 1000-pixel-tall view; close enough to cap.
          float radiusPx = length(fromCentre) * projectionMatrix[1][1] * 500.0 / depth;
          float shrink = min(1.0, ${(BULB_CAP_PX / 2).toFixed(1)} / max(radiusPx, 1e-4));
          mvPosition.xyz = bulbCentre.xyz + fromCentre * shrink;
          gl_Position = projectionMatrix * mvPosition;
          vBulbFacing = abs(dot(normalize(fromCentre), normalize(-mvPosition.xyz)));
        }`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying float vBulbFacing;"
      )
      .replace(
        "#include <opaque_fragment>",
        /* glsl */ `outgoingLight *= mix(0.25, 1.0, smoothstep(0.05, 0.75, vBulbFacing));
        #include <opaque_fragment>`
      );
  };
  material.customProgramCacheKey = () => "pride-bulb-cap-v1";
}

/**
 * A placeable copy of a model template. The optimiser quantises each mesh and
 * keeps the undo of that in the template node's own translation and scale, so
 * the copy goes inside a holder: callers move the holder and the template's
 * offset stays intact.
 */
export function placePrideTemplate(template: Object3D | undefined): Group {
  const holder = new Group();
  if (template) holder.add(template.clone());
  return holder;
}

export function createPrideFloatingLanterns(
  template: Object3D | undefined,
  time: Uniform<number>
): PrideFloatingLanterns {
  const group = new Group();
  group.name = "rainbow-floating-lanterns";
  const lanterns: Object3D[] = [];
  for (let index = 0; index < PRIDE_FLOATING_LANTERNS; index += 1) {
    const lantern = placePrideTemplate(template);
    lantern.name = `rainbow-floating-lantern-${index}`;
    lantern.position.set(0, 0, 0);
    lanterns.push(lantern);
    group.add(lantern);
  }
  const haloGeometry = new BufferGeometry();
  haloGeometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array(lanterns.length * 3), 3)
  );
  haloGeometry.setAttribute(
    "aPhase",
    new BufferAttribute(new Float32Array(lanterns.length).fill(-1), 1)
  );
  const haloMaterial = createPrideHaloMaterial(
    new Color(1.0, 0.6, 0.25),
    0.7,
    time
  );
  const halos = new Points(haloGeometry, haloMaterial);
  halos.name = "rainbow-floating-lantern-halos";
  halos.frustumCulled = false;
  group.add(halos);
  let radius = 4.2;
  const [near, far] = PRIDE_FLOATING_LANTERN_OFFSETS;
  function update(seconds: number) {
    const halo = haloGeometry.attributes.position as BufferAttribute;
    lanterns.forEach((lantern, index) => {
      // Each drifts in its own stretch of the back half, clear of the
      // landing, the spit and the reeds.
      const azimuth =
        -42 + index * 24 + 7 * Math.sin(seconds * 0.045 + index * 2.1);
      const band = 0.5 + 0.5 * Math.sin(seconds * 0.06 + index * 1.3);
      const out = near + (far - near) * band;
      const at = prideAzimuthDirection(azimuth).multiplyScalar(radius + out);
      lantern.position.set(at.x, 0.01 * Math.sin(seconds * 0.9 + index), at.z);
      lantern.rotation.y = seconds * 0.05 + index;
      halo.setXYZ(index, at.x, 0.24, at.z);
    });
    halo.needsUpdate = true;
  }
  return {
    group,
    lanterns,
    setRadius(next) {
      radius = next;
      update(time.value);
    },
    update,
    dispose() {
      haloGeometry.dispose();
      haloMaterial.dispose();
      group.clear();
    },
  };
}

/** Fireflies over the reeds and the bank's edge. */
export interface PrideFireflies {
  group: Group;
  setAnchors(anchors: Vector3[]): void;
  update(time: number): void;
  dispose(): void;
}

export function createPrideFireflies(
  count: number,
  time: Uniform<number>
): PrideFireflies {
  const group = new Group();
  group.name = "rainbow-fireflies";
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array(count * 3), 3)
  );
  geometry.setAttribute(
    "aPhase",
    new BufferAttribute(
      new Float32Array(Array.from({ length: count }, (_, i) => hash(i) * 6.28)),
      1
    )
  );
  const material = createPrideHaloMaterial(
    new Color(0.75, 1.0, 0.35),
    0.16,
    time
  );
  const points = new Points(geometry, material);
  points.name = "rainbow-firefly-points";
  points.frustumCulled = false;
  group.add(points);
  let anchors: Vector3[] = [new Vector3()];
  function update(seconds: number) {
    const position = geometry.attributes.position as BufferAttribute;
    for (let index = 0; index < count; index += 1) {
      const anchor = anchors[index % anchors.length]!;
      const s = seconds * (0.12 + hash(index * 3.3) * 0.1) + hash(index) * 40;
      position.setXYZ(
        index,
        anchor.x + Math.sin(s * 1.3) * 1.4 + Math.sin(s * 0.37 + index) * 0.6,
        anchor.y + 0.55 + 0.5 * Math.sin(s * 0.9 + index * 0.7) + hash(index) * 0.7,
        anchor.z + Math.cos(s * 1.1) * 1.4 + Math.cos(s * 0.41 + index) * 0.6
      );
    }
    position.needsUpdate = true;
  }
  return {
    group,
    setAnchors(next) {
      anchors = next.length ? next : [new Vector3()];
      update(time.value);
    },
    update,
    dispose() {
      geometry.dispose();
      material.dispose();
      group.clear();
    },
  };
}
