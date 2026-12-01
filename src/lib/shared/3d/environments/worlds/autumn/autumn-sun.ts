import { Color, Vector3 } from "three";

/**
 * The last ten minutes of sun: 7 degrees up, 33 degrees right of straight back
 * from the default camera, so the performer gets a warm rim and a long shadow
 * toward the viewer, and the great tree's leaves stand between the camera and
 * the light. At 33 degrees the glimpse sits in the frame's right third, clear
 * of the band behind the performer's hands where the trails must read.
 * Points from the scene toward the sun.
 */
export const AUTUMN_SUN_ELEVATION_DEGREES = 7;
export const AUTUMN_SUN_AZIMUTH_DEGREES = 33;

export function autumnSunDirection(
  elevationDegrees = AUTUMN_SUN_ELEVATION_DEGREES,
  azimuthDegrees = AUTUMN_SUN_AZIMUTH_DEGREES
): Vector3 {
  const elevation = (elevationDegrees * Math.PI) / 180;
  const azimuth = (azimuthDegrees * Math.PI) / 180;
  return new Vector3(
    Math.sin(azimuth) * Math.cos(elevation),
    Math.sin(elevation),
    -Math.cos(azimuth) * Math.cos(elevation)
  ).normalize();
}

export const AUTUMN_SUN_COLOR = "#ffb06a";

/**
 * One vector owns the sun. Every reader (the key light, the sky's glow, the
 * leaf glow, the pond's glint) holds this exact uniform object, so a single
 * write moves all of them together and none can drift.
 */
export interface AutumnSun {
  readonly direction: { value: Vector3 };
  readonly color: { value: Color };
  setDirection(direction: Vector3): void;
  onChange(listener: (direction: Vector3) => void): () => void;
}

export function createAutumnSun(direction = autumnSunDirection()): AutumnSun {
  const uniform = { value: direction.clone().normalize() };
  const color = { value: new Color(AUTUMN_SUN_COLOR) };
  const listeners = new Set<(direction: Vector3) => void>();
  return {
    direction: uniform,
    color,
    setDirection(next) {
      uniform.value.copy(next).normalize();
      for (const listener of listeners) listener(uniform.value);
    },
    onChange(listener) {
      listeners.add(listener);
      listener(uniform.value);
      return () => listeners.delete(listener);
    },
  };
}
