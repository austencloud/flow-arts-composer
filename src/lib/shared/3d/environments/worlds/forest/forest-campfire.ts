import {
  Color,
  Group,
  Object3D,
  PointLight,
  SpotLight,
  Vector3,
} from "three";

import { QualityTier } from "../../../effects/types";
import { VolumetricFireMesh } from "../../../effects/fire/volumetric-fire-mesh";
import {
  createRainbowParticleField,
  type RainbowParticleField,
} from "../rainbow/rainbow-particle-field";
import { FOREST_FIRE_DIRECTION } from "./forest-clearing-layout";

/**
 * The campfire at the clearing's edge: live flames, a bed of embers, sparks
 * and a thin line of smoke, and the scene's warm key light.
 *
 * Two lights come from the flames. A spot light aimed at the stage centre is
 * the scene's one shadow-casting light, so the performer's shadow stretches
 * away from the fire across the floor. A point light without a shadow warms
 * the fire's own surroundings (its rocks, the benches, the nearest bark).
 * Both flicker together from one deterministic sample.
 *
 * The fire moves out with the rim. Its light is inverse-square, so at the
 * centre of a large stage it reads more weakly; it brightens a little and the
 * flames grow a little with the distance, and the lanterns carry the rest of
 * the fill there (see forest-lanterns.ts).
 */
export interface ForestCampfire {
  object: Group;
  /** The scene's one shadow-casting light. */
  keyLight: SpotLight;
  glowLight: PointLight;
  /** Current flicker multiplier, about 1. */
  readonly flicker: number;
  update(deltaSeconds: number): number;
  /** Moves the fire to its pit and re-aims its light at the stage centre. */
  place(firePit: { x: number; z: number }, stageCentre: { x: number; z: number }): void;
  setGroundY(groundY: number): void;
  setShadows(enabled: boolean): void;
  setMotionScale(scale: number): void;
  dispose(): void;
}

export const FOREST_FIRE_COLOR = "#ff8a3d";
/** Flame base height above the ground, sitting in the ember bed. */
const FLAME_BASE = 0.06;
/** The key light sits in the flames, low, so shadows run long. */
const KEY_HEIGHT = 0.75;
/** Candela at the solo distance; grows with distance (see place()). */
const KEY_INTENSITY = 42;
const GLOW_INTENSITY = 6;
const GLOW_HEIGHT = 1.7;
/** How far toward the stage the key sits from the pit's centre. */
export const FOREST_FIRE_KEY_FORWARD = 0.42;
const REFERENCE_DISTANCE = 5.3;

/**
 * Deterministic firelight flicker: a few incommensurate sines, so the light
 * breathes rather than strobes. Returns about 0.82 to 1.12.
 */
export function sampleForestFireFlicker(time: number): number {
  return (
    0.97 +
    0.07 * Math.sin(time * 7.3) +
    0.045 * Math.sin(time * 13.1 + 1.7) +
    0.03 * Math.sin(time * 23.7 + 0.4) +
    0.025 * Math.sin(time * 2.1 + 2.9)
  );
}

function configureFire(fire: VolumetricFireMesh): void {
  fire.name = "forest-campfire-flames";
  fire.setIntensity(1.3);
  fire.setTurbulence(1.1);
  fire.setScrollSpeed(1.25);
  fire.setWarp(0.9);
  fire.setErosion(0.42);
  fire.setEmission(3.0);
  fire.setFlameRadius(0.7);
}

export function createForestCampfire(options: {
  groundY: number;
  shadows: boolean;
  motionScale?: number;
  random?: () => number;
}): ForestCampfire {
  const object = new Group();
  object.name = "forest-campfire";
  let groundY = options.groundY;
  let motionScale = Math.max(0, options.motionScale ?? 1);
  let elapsed = 0;
  let flicker = 1;
  let growth = 1;
  let keyBase = KEY_INTENSITY;
  const pit = new Vector3();

  const fireSize = new Vector3(0.95, 1.7, 0.95);
  const flames = new VolumetricFireMesh({
    preset: "classic",
    qualityTier: QualityTier.MEDIUM,
    boxScale: fireSize,
  });
  configureFire(flames);
  object.add(flames);

  // Sparks: a few dozen embers lifting off the fire and winking out.
  const sparks: RainbowParticleField = createRainbowParticleField({
    type: "embers",
    count: 46,
    area: { width: 0.7, height: 4.2, depth: 0.7 },
    speed: 0.5,
    colors: ["#ffb347", "#ff8a3d", "#ffd27a", "#ff6a20"],
    sizeRange: [0.03, 0.07],
    spin: false,
    buoyant: true,
    emissionShape: "ellipse",
    motionScale,
    random: options.random,
  });
  sparks.points.name = "forest-campfire-sparks";
  object.add(sparks.points);

  // A thin line of smoke above the flames, dark against the moonlit mist.
  const smoke: RainbowParticleField = createRainbowParticleField({
    type: "smoke",
    count: 26,
    area: { width: 0.5, height: 5.5, depth: 0.5 },
    speed: 0.05,
    colors: ["#3a3c44", "#2c2e36", "#24262d"],
    sizeRange: [0.18, 0.42],
    spin: false,
    opacity: 0.4,
    motionScale,
    random: options.random,
  });
  smoke.points.name = "forest-campfire-smoke";
  object.add(smoke.points);

  const keyLight = new SpotLight(
    new Color(FOREST_FIRE_COLOR),
    KEY_INTENSITY,
    0,
    Math.PI / 4,
    0.85,
    2
  );
  keyLight.name = "forest-campfire-key";
  keyLight.castShadow = options.shadows;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 0.3;
  keyLight.shadow.camera.far = 40;
  keyLight.shadow.bias = -0.0008;
  keyLight.shadow.normalBias = 0.03;
  keyLight.shadow.radius = 4;
  const keyTarget = new Object3D();
  keyTarget.name = "forest-campfire-key-target";
  keyLight.target = keyTarget;
  object.add(keyLight, keyTarget);

  const glowLight = new PointLight(new Color("#ff9a4a"), GLOW_INTENSITY, 0, 2);
  glowLight.name = "forest-campfire-glow";
  glowLight.castShadow = false;
  object.add(glowLight);

  const stageCentre = new Vector3();

  function layout(): void {
    const flameHeight = fireSize.y * growth;
    flames.scale.set(fireSize.x * growth, flameHeight, fireSize.z * growth);
    flames.position.set(pit.x, groundY + FLAME_BASE + flameHeight / 2, pit.z);
    sparks.points.position.set(pit.x, groundY + 0.5 + 2.1, pit.z);
    smoke.points.position.set(pit.x, groundY + flameHeight + 2.6, pit.z);
    // The key sits at the front of the flames, toward the stage, so the logs
    // under it fall outside its cone instead of glaring at point-blank range.
    const toStage = new Vector3(stageCentre.x - pit.x, 0, stageCentre.z - pit.z);
    if (toStage.lengthSq() > 1e-6) toStage.normalize();
    keyLight.position.set(
      pit.x + toStage.x * FOREST_FIRE_KEY_FORWARD,
      groundY + KEY_HEIGHT * growth,
      pit.z + toStage.z * FOREST_FIRE_KEY_FORWARD
    );
    keyTarget.position.set(stageCentre.x, groundY + 0.9, stageCentre.z);
    keyTarget.updateMatrixWorld();
    // The cone covers the whole stage seen from the fire.
    const reach = pit.distanceTo(new Vector3(stageCentre.x, pit.y, stageCentre.z));
    keyLight.angle = Math.min(1.25, Math.max(0.55, Math.atan2(reach * 1.05, reach)));
    keyLight.shadow.camera.far = reach * 2.6 + 6;
    keyLight.shadow.camera.updateProjectionMatrix();
    // The glow hangs above the flame tips: it warms the ring and benches
    // without blowing out the logs a hand's width away.
    glowLight.position.set(pit.x, groundY + GLOW_HEIGHT * growth, pit.z);
  }

  return {
    object,
    keyLight,
    glowLight,
    get flicker() {
      return flicker;
    },
    update(deltaSeconds) {
      const step = Math.min(Math.max(deltaSeconds, 0), 1 / 15);
      elapsed += step * Math.max(0.15, motionScale);
      flames.setTime(elapsed);
      sparks.update(deltaSeconds);
      smoke.update(deltaSeconds);
      // Reduced motion keeps the warmth and drops the flicker.
      flicker = motionScale > 0 ? 1 + (sampleForestFireFlicker(elapsed) - 1) * motionScale : 1;
      keyLight.intensity = keyBase * flicker;
      glowLight.intensity = GLOW_INTENSITY * growth * flicker;
      return flicker;
    },
    place(firePit, centre) {
      pit.set(firePit.x, 0, firePit.z);
      stageCentre.set(centre.x, 0, centre.z);
      const distance = Math.hypot(firePit.x - centre.x, firePit.z - centre.z);
      // A bigger crowd gets a bigger fire: the flames grow a little and the
      // light gains back part, not all, of what distance takes away.
      growth = Math.min(1.45, Math.max(1, Math.sqrt(distance / REFERENCE_DISTANCE)));
      keyBase =
        KEY_INTENSITY * Math.min(3.2, Math.max(1, (distance / REFERENCE_DISTANCE) ** 1.2));
      layout();
    },
    setGroundY(next) {
      groundY = next;
      layout();
    },
    setShadows(enabled) {
      keyLight.castShadow = enabled;
    },
    setMotionScale(next) {
      motionScale = Math.max(0, next);
    },
    dispose() {
      flames.dispose();
      sparks.dispose();
      smoke.dispose();
      keyLight.dispose();
      glowLight.dispose();
      object.clear();
    },
  };
}

/** The fire's direction from the stage centre, for readers that need it. */
export function forestFireDirection(): Readonly<Vector3> {
  return FOREST_FIRE_DIRECTION;
}
