/**
 * Asset-path resolution coverage (Opus batch 2026-09-12 read-only audit).
 *
 * The renderers build asset URLs from motion and prop data. When a resolver
 * emits a path that has no file behind it the fetch 404s, the loader rejects,
 * and the pictograph simply renders without that arrow or prop. No console
 * error reaches the user. These checks walk the resolvers' real output domain
 * and compare it against the files actually on disk.
 *
 * Read-only: nothing here edits an asset or a runtime module. Failures are
 * written up in docs/reports/opus-batch-2026-09-12/svg-asset-contract-audit.md.
 */

import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { resolveFullArrowAssetPath, skewArrowArc } from "@tka/render-core";
import { HALF_ASSET_TURNS } from "#lib/shared/pictograph/arrow/rendering/services/half-asset-manifest.js";
import { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
import { propArtworkStem } from "#lib/shared/pictograph/prop/domain/prop-look.js";
import { REPO_ROOT } from "./svg-corpus";

const exists = (assetPath: string) =>
  fs.existsSync(path.join(REPO_ROOT, "static", assetPath.replace(/^\//, "")));

/** Every orientation the asset resolver can be handed. */
const ORIENTATIONS = [
  "in",
  "out",
  "clock",
  "counter",
  "clockIn",
  "clockOut",
  "counterIn",
  "counterOut",
  "centerN",
  "centerNE",
  "centerE",
  "centerSE",
  "centerS",
  "centerSW",
  "centerW",
  "centerNW",
] as const;

const FULL_MOTION_TYPES = ["pro", "anti", "static", "dash"] as const;
const TURNS = [0, 0.25, 0.5, 1, 1.5, 2, 2.5, 3] as const;

type Combo = {
  motionType: (typeof FULL_MOTION_TYPES)[number];
  startOrientation: (typeof ORIENTATIONS)[number];
  turns: (typeof TURNS)[number];
  skewArc?: "arc45" | "arc135" | null;
};

function resolvedPaths(combos: Combo[]): Map<string, Combo[]> {
  const byPath = new Map<string, Combo[]>();
  for (const combo of combos) {
    const resolved = `/${resolveFullArrowAssetPath(combo as never)}`;
    const bucket = byPath.get(resolved) ?? [];
    bucket.push(combo);
    byPath.set(resolved, bucket);
  }
  return byPath;
}

function describeCombo(combo: Combo): string {
  const skew = combo.skewArc ? ` ${combo.skewArc}` : "";
  return `${combo.motionType}/${combo.startOrientation}/${combo.turns}${skew}`;
}

const PLAIN_COMBOS: Combo[] = FULL_MOTION_TYPES.flatMap((motionType) =>
  ORIENTATIONS.flatMap((startOrientation) =>
    TURNS.map((turns) => ({ motionType, startOrientation, turns }))
  )
);

/** Every skewed shift from north, as the renderers hand it to the resolver. */
const SKEW_COMBOS: Combo[] = (["pro", "anti"] as const).flatMap((motionType) =>
  ORIENTATIONS.flatMap((startOrientation) =>
    TURNS.flatMap((turns) =>
      ["ne", "se"].map((endLocation) => ({
        motionType,
        startOrientation,
        turns,
        skewArc: skewArrowArc({
          motionType,
          startOrientation,
          turns,
          startLocation: "n",
          endLocation,
          rotationDirection: motionType === "pro" ? "cw" : "ccw",
          hand: "left",
        }),
      }))
    )
  )
);

describe("full-motion arrow asset resolution", () => {
  const plain = resolvedPaths(PLAIN_COMBOS);

  it("covers the whole resolver output domain", () => {
    expect(plain.size).toBeGreaterThan(80);
  });

  it("resolves every non-skew combination to a file on disk", () => {
    const missing = [...plain]
      .filter(([assetPath]) => !exists(assetPath))
      .map(
        ([assetPath, combos]) =>
          `${assetPath} <- ${combos.length} combos, e.g. ${describeCombo(combos[0]!)}`
      );
    expect(missing).toEqual([]);
  });

  it("resolves every skewed combination to a file on disk", () => {
    // Was audit finding F2: skewed shifts asked for art nobody had drawn, so
    // the arrow vanished. The guide's arcs cover zero turns from in or out;
    // every other skewed shift keeps the ordinary arrow.
    const skewed = resolvedPaths(SKEW_COMBOS);
    const missing = [...skewed.keys()].filter((asset) => !exists(asset));
    expect(missing).toEqual([]);
    expect(
      [...skewed.keys()].filter((asset) => asset.includes("_arc"))
    ).toEqual([
      "/images/arrows/pro/from_radial/pro_0.0_arc45.svg",
      "/images/arrows/pro/from_radial/pro_0.0_arc135.svg",
      "/images/arrows/anti/from_radial/anti_0.0_arc45.svg",
      "/images/arrows/anti/from_radial/anti_0.0_arc135.svg",
    ]);
  });

  it("routes float motions to the one shipped float glyph", () => {
    expect(resolveFullArrowAssetPath({ motionType: "float" } as never)).toBe(
      "images/arrows/float.svg"
    );
    expect(
      resolveFullArrowAssetPath({ motionType: "pro", turns: "fl" } as never)
    ).toBe("images/arrows/float.svg");
    expect(exists("/images/arrows/float.svg")).toBe(true);
  });
});

describe("halved-motion arrow asset resolution", () => {
  it("backs every manifest entry with a file on disk", () => {
    const missing: string[] = [];
    for (const [motionType, turnsSet] of Object.entries(HALF_ASSET_TURNS)) {
      for (const turns of turnsSet) {
        const suffix =
          turns === "fl" ? "_fl" : `_${(turns as number).toFixed(1)}`;
        const assetPath = `/images/arrows/${motionType}_half/from_radial/${motionType}_half${suffix}.svg`;
        if (!exists(assetPath)) missing.push(assetPath);
      }
    }
    expect(missing).toEqual([]);
  });

  it("backs the bare fallback glyph for every half motion type", () => {
    // halfArrowPath() drops the turns suffix for anything the manifest does not
    // cover, so the bare file is the last stop for those motions.
    const missing = Object.keys(HALF_ASSET_TURNS)
      .map(
        (motionType) =>
          `/images/arrows/${motionType}_half/from_radial/${motionType}_half.svg`
      )
      .filter((assetPath) => !exists(assetPath));
    expect(missing).toEqual([]);
  });
});

describe("prop artwork resolution", () => {
  const propTypes = Object.values(PropType);

  /** Mirrors isAnimatedOnlyProp() in animation-engine/services/svg-generator.ts. */
  const animatedOnly = (propType: string) =>
    propType === "torch" ||
    propType === "bigtorch" ||
    propType === "triquetra2" ||
    propType.startsWith("sword-");

  it("enumerates the shipped prop types", () => {
    expect(propTypes.length).toBeGreaterThan(30);
  });

  it("gives every prop type the pictograph artwork the loader fetches", () => {
    // PropSvgLoader builds `/images/props/pictograph/{propType}.svg` for every
    // non-fan prop on the default (pictograph) path.
    const missing = propTypes
      .map((propType) => `/images/props/pictograph/${propType}.svg`)
      .filter((assetPath) => !exists(assetPath));
    expect(missing).toEqual([]);
  });

  it("gives every prop type the right-hand pictograph artwork the loader fetches", () => {
    // Props whose hands hold different objects (stick) have a -right file.
    const missing = propTypes
      .map(
        (propType) =>
          `/images/props/pictograph/${propArtworkStem(propType, "right")}.svg`
      )
      .filter((assetPath) => !exists(assetPath));
    expect(missing).toEqual([]);
  });

  it("gives every animated-only prop its animated artwork", () => {
    // resolvePropSvgPath() sends exactly this set to /images/props/animated/.
    const missing = propTypes
      .filter(animatedOnly)
      .map((propType) => `/images/props/animated/${propType}.svg`)
      .filter((assetPath) => !exists(assetPath));
    expect(missing).toEqual([]);
  });

  it.fails(
    "gives every prop enum value a same-named animated artwork file",
    () => {
      // AUDIT INVENTORY (finding F3). Four prop enum values have no same-named
      // animated file: capsule_baton, fire_double_staff, pen and stick. PropPlane2D
      // is the only production requester established by the source trace; the
      // report classifies other possible consumers as latent or unreferenced.
      // Its one caller, Viewer2DScene, mounts only in UnifiedViewerCanvas,
      // which nothing imports, so the stick and pen ship pictograph artwork only.
      const missing = propTypes
        .map((propType) => `/images/props/animated/${propType}.svg`)
        .filter((assetPath) => !exists(assetPath));
      expect(missing).toEqual([]);
    }
  );

  it("names exactly the four animated-artwork gaps that exist today", () => {
    const missing = propTypes
      .map((propType) => `/images/props/animated/${propType}.svg`)
      .filter((assetPath) => !exists(assetPath))
      .sort();
    expect(missing).toEqual([
      "/images/props/animated/capsule_baton.svg",
      "/images/props/animated/fire_double_staff.svg",
      "/images/props/animated/pen.svg",
      "/images/props/animated/stick.svg",
    ]);
  });
});
