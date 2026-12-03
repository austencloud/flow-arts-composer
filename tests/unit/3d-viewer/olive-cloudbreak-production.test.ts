import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { createDefaultCelestialConfig } from "../../../src/lib/shared/3d/environments/domain/models/scene-configs/celestial-scene-config";
import {
  CLOUDBREAK_LAYOUT,
  CLOUDBREAK_SKY_SUN,
} from "../../../src/lib/shared/3d/environments/scenes/celestial/cloudbreak-layout";

const sceneSource = readFileSync(
  resolve("src/lib/shared/3d/environments/scenes/CelestialScene.svelte"),
  "utf8"
);
// CelestialScene loads the shared world and runs its lifecycle. Since the
// 2026-12-02 lift the world is the sky terrace, built from its own modules.
const worldSource = readFileSync(
  resolve(
    "src/lib/shared/3d/environments/worlds/celestial/celestial-environment-world.ts"
  ),
  "utf8"
);
// Only the review page at /test/celestial-asset-catalog renders these. The
// live scene stopped using them when it moved to the shared world.
const sunSource = readFileSync(
  resolve(
    "src/lib/shared/3d/environments/scenes/celestial/CelestialSun.svelte"
  ),
  "utf8"
);
const sliceSource = readFileSync(
  resolve(
    "src/lib/shared/3d/environments/scenes/celestial/OliveCloudbreakSlice.svelte"
  ),
  "utf8"
);
const spatialSource = readFileSync(
  resolve(
    "src/lib/shared/3d/environments/scenes/celestial/CloudbreakSpatialStudy.svelte"
  ),
  "utf8"
);

function normalized([x, y, z]: [number, number, number]): [
  number,
  number,
  number,
] {
  const length = Math.hypot(x, y, z);
  return [x / length, y / length, z / length];
}

describe("Celestial runtime terrace contract", () => {
  it("makes the shared terrace world the sole celestial geometry owner", () => {
    expect(worldSource).toContain("root.add(skyDome.object, ground, sky)");
    expect(worldSource).not.toContain("createCelestialCloudbreakWorld");
    expect(sceneSource).not.toContain("CelestialSanctuaries");
    expect(sceneSource).not.toContain("celestial-environment.glb");
  });

  it("keeps the review slice's sun aligned with its authored layout", () => {
    // The review page still renders the Cloudbreak slice from this config.
    expect(createDefaultCelestialConfig().sunLight?.position).toEqual(
      CLOUDBREAK_LAYOUT.sun.lightPosition
    );
    expect(CLOUDBREAK_LAYOUT.sun.lightPosition).toEqual([-70, 85, 10]);
    expect(CLOUDBREAK_SKY_SUN.direction).toEqual(
      normalized(CLOUDBREAK_LAYOUT.sun.position)
    );
    expect(worldSource).toContain("const sunDirection = CELESTIAL_SUN_DIRECTION");
    expect(sceneSource).not.toContain("<T.PointLight");
  });

  it("does not offset the terrace when the shared performer stage expands", () => {
    expect(worldSource).not.toContain("stageZOffset");
  });
});

describe("Olive Cloudbreak review slice contract", () => {
  it("assembles the olive slice from its GLB, pool, assets, and waterfalls", () => {
    expect(sliceSource).toContain(
      "/models/celestial/olive-cloudbreak-production-slice.glb"
    );
    expect(sliceSource).toContain("<ReflectivePool");
    expect(sliceSource).toContain("<CloudbreakAsset");
    expect(sliceSource).toContain("<CloudbreakWaterfall");
  });

  it("keeps the review sun angular and camera-relative", () => {
    expect(sunSource).toContain("activeCamera.position");
    expect(sunSource).toContain("angularDiameterDegrees");
    expect(sunSource).not.toContain("position = [0, 14, -115]");
  });

  it("keeps the slice fixed when the shared performer stage expands", () => {
    expect(sliceSource).not.toContain("position.z={stageZOffset}");
  });

  it("anchors the authored terrace to the avatar feet plane", () => {
    expect(sliceSource).toContain(
      'import { userProportionsState } from "@austencloud/scene-3d"'
    );
    expect(sliceSource).toContain("groundY = userProportionsState.groundY");
    expect(sliceSource).toContain("position.y={groundY}");

    // `ba5f762e3d` moved the terrace's ground plane out of these literals and
    // into the authored layout, so the study now reads centerXZ instead of
    // repeating [0, -1]. Assert both halves: the study defers to the constant,
    // and the constant still resolves to the anchored spot. Checking only the
    // expression would let the layout drift the terrace off the feet plane
    // without a single test noticing.
    expect(spatialSource).toContain(
      "terraceCenter = CLOUDBREAK_LAYOUT.performanceTerrace.centerXZ"
    );
    expect(spatialSource).toContain(
      "position={[terraceCenter[0], 0.225, terraceCenter[1]]}"
    );
    expect(spatialSource).toContain(
      "position={[terraceCenter[0], 0.11, terraceCenter[1]]}"
    );
    expect(CLOUDBREAK_LAYOUT.performanceTerrace.centerXZ).toEqual([0, -1]);
  });
});
