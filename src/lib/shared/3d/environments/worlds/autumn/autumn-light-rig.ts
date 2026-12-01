import {
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Object3D,
  PointLight,
  Vector3,
} from "three";

import type { AutumnQualityConfig } from "../../scenes/autumn/quality/autumn-quality";
import type { AutumnSun } from "./autumn-sun";

/**
 * The clearing's light: the low sun (the scene's only shadow caster), a sky
 * fill, and the porch lamp just coming on. The lantern string's warm fill
 * lives with the lanterns (autumn-lanterns.ts).
 */
export interface AutumnLightRig {
  object: Group;
  sun: DirectionalLight;
  setGroundY(groundY: number): void;
  setPorchLamp(position: Vector3 | null): void;
  setQuality(quality: AutumnQualityConfig): void;
  setActive(active: boolean): void;
  setFlicker(flicker: number): void;
  dispose(): void;
}

const SUN_DISTANCE = 70;
const SHADOW_HALF_SPAN = 24;
/** The shadow box centres on the clearing, a little behind the floor. */
const SHADOW_CENTRE = new Vector3(0, 0, -3);

export function createAutumnLightRig(options: {
  sun: AutumnSun;
  quality: AutumnQualityConfig;
  groundY: number;
}): AutumnLightRig {
  const object = new Group();
  object.name = "autumn-lighting";
  let groundY = options.groundY;
  let quality = options.quality;
  let active = true;

  const key = new DirectionalLight(options.sun.color.value, 3.1);
  key.name = "autumn-sun-key";
  const target = new Object3D();
  target.name = "autumn-sun-target";
  key.target = target;
  const shadow = key.shadow;
  shadow.camera.left = -SHADOW_HALF_SPAN;
  shadow.camera.right = SHADOW_HALF_SPAN;
  shadow.camera.top = SHADOW_HALF_SPAN;
  shadow.camera.bottom = -SHADOW_HALF_SPAN;
  shadow.camera.near = 1;
  shadow.camera.far = SUN_DISTANCE * 2;
  shadow.bias = -0.0004;
  shadow.normalBias = 0.035;
  shadow.radius = 3;

  // Clear teal sky above, warm leaf-litter bounce below.
  const sky = new HemisphereLight(
    new Color("#a9c4c8"),
    new Color("#5a3218"),
    0.95
  );
  sky.name = "autumn-sky-fill";

  const porch = new PointLight(new Color("#ffb366"), 5, 10, 2);
  porch.name = "autumn-porch-light";
  porch.visible = false;
  const porchLocal = new Vector3();

  object.add(key, target, sky, porch);

  function place(): void {
    target.position.set(SHADOW_CENTRE.x, groundY, SHADOW_CENTRE.z);
    key.position
      .copy(options.sun.direction.value)
      .multiplyScalar(SUN_DISTANCE)
      .add(target.position);
    porch.position.set(porchLocal.x, groundY + porchLocal.y, porchLocal.z);
  }
  const stop = options.sun.onChange(place);

  function applyShadows(): void {
    key.castShadow = active && quality.shadows;
    if (shadow.mapSize.x !== quality.shadowMapSize) {
      shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize);
      shadow.map?.dispose();
      shadow.map = null;
    }
  }
  applyShadows();

  return {
    object,
    sun: key,
    setGroundY(next) {
      groundY = next;
      place();
    },
    setPorchLamp(position) {
      porch.visible = position !== null;
      if (position) porchLocal.copy(position);
      place();
    },
    setQuality(next) {
      quality = next;
      applyShadows();
    },
    setActive(next) {
      active = next;
      applyShadows();
    },
    setFlicker(flicker) {
      porch.intensity = 5 * flicker;
    },
    dispose() {
      stop();
      shadow.map?.dispose();
      key.dispose();
      sky.dispose();
      porch.dispose();
      object.clear();
    },
  };
}
