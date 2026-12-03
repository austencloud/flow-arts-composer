import {
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Object3D,
} from "three";
import { WINTER_KEY_DIRECTION } from "./winter-pond-layout";
import { WINTER_KEY_COLOR } from "./winter-ground-light";

/**
 * Blue hour's light. The warm key stands where the lodge's windows and the
 * fire baskets are, low and from the left of the opening view; it is the
 * scene's only shadow caster and it reads WINTER_KEY_DIRECTION, the same
 * vector the snow sparkle and the ice glints read. The sky gives a cool blue
 * fill to everything, and a faint cold light from the other side keeps the
 * performer's shadow side blue rather than black.
 */
export interface WinterLightRig {
  object: Group;
  key: DirectionalLight;
  sky: HemisphereLight;
  fill: DirectionalLight;
  setGroundY(groundY: number): void;
  /** Keeps the shadow box round the whole pond as it grows. */
  setRim(rimRadius: number): void;
  setFlicker(flicker: number): void;
  dispose(): void;
}

const KEY_DISTANCE = 60;
export const WINTER_KEY_INTENSITY = 2.1;

export function createWinterLightRig(options: {
  groundY: number;
  rimRadius: number;
  shadows: boolean;
  keyColor?: string;
  keyIntensity?: number;
  skyColor?: string;
  groundColor?: string;
  skyIntensity?: number;
}): WinterLightRig {
  const object = new Group();
  object.name = "winter-lighting";
  let groundY = options.groundY;
  const keyIntensity = options.keyIntensity ?? WINTER_KEY_INTENSITY;

  const key = new DirectionalLight(
    new Color(options.keyColor ?? WINTER_KEY_COLOR),
    keyIntensity
  );
  key.name = "winter-warm-key";
  const target = new Object3D();
  target.name = "winter-warm-key-target";
  key.target = target;
  key.castShadow = options.shadows;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.near = 1;
  key.shadow.camera.far = KEY_DISTANCE * 2.2;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.04;
  key.shadow.radius = 4;

  const sky = new HemisphereLight(
    new Color(options.skyColor ?? "#6b8cc8"),
    new Color(options.groundColor ?? "#1d2740"),
    options.skyIntensity ?? 1.05
  );
  sky.name = "winter-sky-fill";

  const fill = new DirectionalLight(new Color("#7f9fe0"), 0.32);
  fill.name = "winter-cold-fill";
  fill.position.set(
    -WINTER_KEY_DIRECTION.x * 40,
    25,
    -WINTER_KEY_DIRECTION.z * 40 + 20
  );

  object.add(key, target, sky, fill);

  function place(): void {
    target.position.set(0, groundY, 0);
    key.position
      .copy(WINTER_KEY_DIRECTION)
      .multiplyScalar(KEY_DISTANCE)
      .add(target.position);
  }
  place();

  function setRim(rim: number): void {
    // The pines' long shadows reach in from about 30 m; the box covers them
    // and the whole pond at any size.
    const half = Math.max(34, rim + 22);
    const camera = key.shadow.camera;
    camera.left = -half;
    camera.right = half;
    camera.top = half;
    camera.bottom = -half;
    camera.updateProjectionMatrix();
  }
  setRim(options.rimRadius);

  return {
    object,
    key,
    sky,
    fill,
    setGroundY(next) {
      groundY = next;
      place();
    },
    setRim,
    setFlicker(flicker) {
      key.intensity = keyIntensity * (0.94 + 0.06 * flicker);
    },
    dispose() {
      key.shadow.map?.dispose();
      key.dispose();
      sky.dispose();
      fill.dispose();
      object.clear();
    },
  };
}
