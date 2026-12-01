/** Rainbow environment configuration and production defaults. */

import type {
  FogConfig,
  HemisphereLightConfig,
  PrismPlatformConfig,
} from "./shared-scene-config";

export interface RainbowSceneConfig {
  fog: FogConfig;
  hemisphereLight: HemisphereLightConfig;
  platform: PrismPlatformConfig;
}

export function createDefaultRainbowConfig(): RainbowSceneConfig {
  return {
    // Blue hour over the lake: the fog matches the sky low over the water.
    fog: { color: "#0d1834", density: 0.0035 },
    hemisphereLight: {
      skyColor: "#4a6aa8",
      groundColor: "#1a1420",
      intensity: 0.35,
    },
    platform: {
      enabled: true,
      // The authored solo deck of the Pride lakeside; it grows with the cast.
      radius: 4.2,
      height: 0.4,
      glowIntensity: 1,
      spectrumSpeed: 1,
    },
  };
}
