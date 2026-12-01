import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  createDefaultAutumnConfig,
  createDefaultBlossomConfig,
  createDefaultCelestialConfig,
  createDefaultCosmicAuroraConfig,
  createDefaultCosmicNightConfig,
  createDefaultEmberConfig,
  createDefaultForestAutumnConfig,
  createDefaultForestFireflyConfig,
  createDefaultOceanAbyssConfig,
  createDefaultOceanCinematicConfig,
  createDefaultOceanMysticalConfig,
  createDefaultOceanReefConfig,
  createDefaultRainbowConfig,
  createDefaultVoidConfig,
  createDefaultWinterConfig,
} from "#lib/shared/3d/environments/domain/models/scene-configs.js";

const factories = {
  createDefaultAutumnConfig,
  createDefaultBlossomConfig,
  createDefaultCelestialConfig,
  createDefaultCosmicAuroraConfig,
  createDefaultCosmicNightConfig,
  createDefaultEmberConfig,
  createDefaultForestAutumnConfig,
  createDefaultForestFireflyConfig,
  createDefaultOceanAbyssConfig,
  createDefaultOceanCinematicConfig,
  createDefaultOceanMysticalConfig,
  createDefaultOceanReefConfig,
  createDefaultRainbowConfig,
  createDefaultVoidConfig,
  createDefaultWinterConfig,
};

const expectedHashes: Record<keyof typeof factories, string> = {
  // Re-baselined 2026-11-24: cosmic night only, for the Moon outpost (black
  // sky #000000 / #010102 / #020203 and fog density 0: there is no air).
  // Re-baselined 2026-10-31: winter only, for the mountain pass (lighter sky
  // mid band #344e68 -> #4a6b92 and the new mountainHaze colour).
  // Re-baselined 2026-09-07: blossom and celestial were rebuilt after the
  // 2026-09-05 re-stamp below and left this guard stale again. Blossom moved
  // in d6879d45aa (lantern garden + opening composition: sky/fog retune,
  // hemisphere 0.85 -> 0.58, moonlight 4.1 -> 3.4 at [14, 21, 72]). Celestial
  // moved in 75cc9f0976 (Dawn Observatory) and e6b55c9f79 (sky citadel +
  // volumetric clouds: cloud dome on, sun re-authored to the citadel layout).
  // Only these two moved; every other hash is unchanged.
  // Re-baselined 2026-09-05: blossom (moonlit cherry amphitheatre rebuild),
  // rainbow (spectrum-commons world) and winter all changed deliberately and
  // left this guard stale. Only these three moved; every other hash is
  // unchanged from the 2026-09-01 baseline.
  // Re-baselined 2026-09-01 by 9ba0e1c614 (fix(autumn): preserve distant
  // ground through haze) after the approved fog and horizon-colour retune.
  // Re-baselined 2026-11-25 for the Autumn lift: last-sun amber, peach and
  // teal sky with matching fog, and no stars.
  createDefaultAutumnConfig:
    "76653b3371b0c1c575e0b616f9fc6c95a88a6e766c131b3e30721e64ecbe2bd9",
  createDefaultBlossomConfig:
    "5c298691285086c1dfbd4480bd306f2ff0cb51e7e2e2c0db9e400e7314780074",
  createDefaultCelestialConfig:
    "9fe4b09cb0b548835f6750b532cf3cac8c8298091b7dc60bf249040ffa36a42e",
  createDefaultCosmicAuroraConfig:
    "0bd38acd71a42d1944bcdf0d61b9998b5bbed1800bc4f5cc0fe7e30a6d5763b4",
  createDefaultCosmicNightConfig:
    "0ac3ef94b7b1018428917bb75d9bb5d493d047cfea2564e1e1c5115bc0039f39",
  // Re-baselined 2026-08-30 by the four-lane field-audit fix queue (river
  // drape/source/terminus, plume rebuild, upcountry detail reach, sky depth).
  // Re-baselined 2026-09-02 for the plume coverage lift that finally made the
  // vents read at the orbit and ground cameras (field-audit follow-up N5).
  createDefaultEmberConfig:
    "6009dc461e7959117d30dfb7c02e09e3eadf2a1dd8e1e70d1f717618423e1031",
  createDefaultForestAutumnConfig:
    "5429d3c565a020b03582d6fe83b48e2a430f160e7f533363d4d6ebe689f70a8e",
  createDefaultForestFireflyConfig:
    "cf1c3bb1de132b2d8cc79c70271a1affa94ce3e3ae62dcec739342ea035a329d",
  createDefaultOceanAbyssConfig:
    "eae14dd630091ff87a777a0b7bd540c2af79b37b84e340bedc4487eec4f38981",
  createDefaultOceanCinematicConfig:
    "eae14dd630091ff87a777a0b7bd540c2af79b37b84e340bedc4487eec4f38981",
  createDefaultOceanMysticalConfig:
    "eae14dd630091ff87a777a0b7bd540c2af79b37b84e340bedc4487eec4f38981",
  createDefaultOceanReefConfig:
    "eae14dd630091ff87a777a0b7bd540c2af79b37b84e340bedc4487eec4f38981",
  // Re-baselined 2026-11-25 for the Pride lift: the lakeside at blue hour
  // (fog #0d1834 at 0.0035, cooler hemisphere 0.35), the 4.2 m solo deck and
  // full-speed motion.
  createDefaultRainbowConfig:
    "addd2658c9ade1dc0a581c84563c43d0213bb6acd29ffebf6e94f61cec5cf058",
  createDefaultVoidConfig:
    "b10ed0531f8504ea86366957b22e713b80aeb1b03a6b4f33fd485e395d6b42b2",
  createDefaultWinterConfig:
    "46cd3d0b55743fbbd910a0b3d725580a8f7c3b15b08089afbe1446afafdb2317",
};

describe("scene configuration defaults", () => {
  for (const name of Object.keys(factories) as Array<keyof typeof factories>) {
    it(`preserves ${name}`, () => {
      const serialized = JSON.stringify(factories[name]());
      const hash = createHash("sha256").update(serialized).digest("hex");

      expect(hash).toBe(expectedHashes[name]);
    });
  }
});
