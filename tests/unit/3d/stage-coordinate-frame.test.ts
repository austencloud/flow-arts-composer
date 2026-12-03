import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BackgroundType } from "@austencloud/backgrounds";
import { STAGE } from "@austencloud/scene-3d";
import {
  CANONICAL_PERFORMER_ANCHOR_Y,
  getNativeStageSurfaceY,
  getStageCoordinateFrame,
  isRenderable3DEnvironment,
} from "#lib/shared/3d/environments/domain/stage-coordinate-frame.js";
import { MOON_APRON_HEIGHT } from "#lib/shared/3d/environments/worlds/cosmic/moon-outpost-layout.js";
import { OCEAN_PLAZA_TOP } from "#lib/shared/3d/environments/worlds/ocean/ocean-plaza-layout.js";
import { AUTUMN_FLOOR_TOP } from "#lib/shared/3d/environments/worlds/autumn/autumn-floor.js";
import { FOREST_FLOOR_TOP } from "#lib/shared/3d/environments/worlds/forest/forest-clearing-floor.js";
import { createBlossomStageTransform } from "#lib/shared/3d/environments/scenes/cherry-blossom/blossom-runtime.js";

const BACKGROUNDS = [
  BackgroundType.FOREST,
  BackgroundType.AUTUMN,
  BackgroundType.COSMIC,
  BackgroundType.WINTER,
  BackgroundType.OCEAN,
  BackgroundType.EMBER,
  BackgroundType.BLOSSOM,
  BackgroundType.PRIDE,
  BackgroundType.CELESTIAL,
  BackgroundType.VOID,
] as const;

describe("stage coordinate frame", () => {
  it.each(BACKGROUNDS)(
    "keeps the performer anchor fixed in %s",
    (backgroundType) => {
      for (const stageEnabled of [false, true]) {
        const frame = getStageCoordinateFrame(backgroundType, stageEnabled);
        expect(frame.performerAnchorY).toBe(CANONICAL_PERFORMER_ANCHOR_Y);
        expect(frame.nativeSurfaceY + frame.environmentYOffset).toBeCloseTo(
          CANONICAL_PERFORMER_ANCHOR_Y
        );
      }
    }
  );

  it("puts the Ocean plaza's slabs under the performers' soles", () => {
    // The plaza is the floor itself, with or without the stage feature. The
    // old dais height would stand the cast 2.5 m above the slabs.
    for (const stageEnabled of [false, true]) {
      expect(getNativeStageSurfaceY(BackgroundType.OCEAN, stageEnabled)).toBe(
        OCEAN_PLAZA_TOP
      );
    }
    const withStage = getStageCoordinateFrame(BackgroundType.OCEAN, true);
    const withoutStage = getStageCoordinateFrame(BackgroundType.OCEAN, false);
    expect(withStage.environmentYOffset).toBeCloseTo(withoutStage.environmentYOffset);
    expect(withStage.performerAnchorY).toBe(withoutStage.performerAnchorY);
  });

  it("puts the Moon's landing pad top under the performers' soles", () => {
    // The pad is the Moon's performer surface; a stale platform height floats
    // the cast above it and detaches their sun shadows from their feet.
    for (const stageEnabled of [false, true]) {
      expect(getNativeStageSurfaceY(BackgroundType.COSMIC, stageEnabled)).toBe(
        MOON_APRON_HEIGHT
      );
    }
  });

  it("puts Autumn's flush boarded floor under the performers' soles", () => {
    // The clearing's floor is set flush into the ground, so its top sits just
    // above the terrain's zero. The old raised deck height would float the
    // cast half a metre above the boards, the way the Moon's pad once did.
    for (const stageEnabled of [false, true]) {
      expect(getNativeStageSurfaceY(BackgroundType.AUTUMN, stageEnabled)).toBe(
        AUTUMN_FLOOR_TOP
      );
    }
    const frame = getStageCoordinateFrame(BackgroundType.AUTUMN, true);
    expect(frame.nativeSurfaceY + frame.environmentYOffset).toBeCloseTo(
      CANONICAL_PERFORMER_ANCHOR_Y
    );
  });

  it("puts Forest's packed-earth floor under the performers' soles", () => {
    // No deck since the 2026-12-02 clearing: the earth is the floor.
    for (const stageEnabled of [false, true]) {
      expect(getNativeStageSurfaceY(BackgroundType.FOREST, stageEnabled)).toBe(
        FOREST_FLOOR_TOP
      );
    }
    const frame = getStageCoordinateFrame(BackgroundType.FOREST, true);
    expect(frame.nativeSurfaceY + frame.environmentYOffset).toBeCloseTo(
      CANONICAL_PERFORMER_ANCHOR_Y
    );
  });

  describe("scenes building the canonical stage deck", () => {
    // A scene that builds the canonical deck without overriding its height
    // gets a deck top at STAGE.STAGE_DECK_HEIGHT. If it declares any other
    // native surface, the difference offsets the entire environment and the
    // performers' feet end up inside the deck. Blossom shipped 0.35 here and
    // sank feet by 0.20 m.
    //
    // The 2026-09-04 worker-renderer refactors moved Blossom's deck out of its
    // Svelte scene into an imperative `worlds/*-stage.ts` builder, so both
    // kinds of owner are enumerated. Autumn's 2026-11-25 clearing has its own
    // flush floor and declares that surface instead. Discovery stays broad —
    // any file under `environments/` that mounts <Stage3D> or so much as names
    // the canonical deck height — so that a new file has to be classified here
    // before this suite goes green. `domain/` is excluded because it defines
    // that height rather than standing performers on it.
    const ENVIRONMENTS_DIR = "src/lib/shared/3d/environments";
    const DECK_OWNER_BACKGROUNDS: Record<string, BackgroundType> = {
      "worlds/blossom/blossom-stage.ts": BackgroundType.BLOSSOM,
    };
    // Scenes whose background declares a lower native floor but which still
    // build the canonical deck in an older composition. Forest's 2026-12-02
    // clearing stands performers on packed earth; the configurable scene (lab
    // and edited configs) keeps its deck by sinking it by the difference.
    const SUNKEN_DECK_OWNERS: Record<string, BackgroundType> = {
      "scenes/forest/ForestConfigurableScene.svelte": BackgroundType.FOREST,
    };
    // Files that read the canonical anchor to sit *on* the deck rather than to
    // build it. `d6879d45aa` made `blossom-runtime.ts` one of these: it used to
    // hardcode `AUTHORING_STAGE_TOP_Y = 0.35`, the exact 0.20 m foot-sinking
    // this suite was written to catch, and now derives it from the constant.
    // That is the fix, not a violation — but the file still has to be named
    // here, and its behaviour is asserted below instead of by regex.
    const ANCHOR_CONSUMERS = ["scenes/cherry-blossom/blossom-runtime.ts"];

    function collectFiles(relativeDir: string): string[] {
      return readdirSync(join(ENVIRONMENTS_DIR, relativeDir), {
        withFileTypes: true,
      }).flatMap((entry) => {
        const relativePath = relativeDir
          ? `${relativeDir}/${entry.name}`
          : entry.name;
        return entry.isDirectory() ? collectFiles(relativePath) : relativePath;
      });
    }

    const environmentFiles = collectFiles("").filter(
      (file) =>
        (file.endsWith(".svelte") || file.endsWith(".ts")) &&
        !file.includes(".test.")
    );

    const deckOwners = environmentFiles
      .filter((file) => !file.startsWith("domain/"))
      .filter((file) => {
        const source = readFileSync(join(ENVIRONMENTS_DIR, file), "utf8");
        return (
          /<Stage3D[\s/>]/.test(source) ||
          /STAGE_DECK_HEIGHT|CANONICAL_PERFORMER_ANCHOR_Y/.test(source)
        );
      });

    it("has a known background mapping for each one", () => {
      expect(deckOwners.sort()).toEqual(
        [
          ...Object.keys(DECK_OWNER_BACKGROUNDS),
          ...Object.keys(SUNKEN_DECK_OWNERS),
          ...ANCHOR_CONSUMERS,
        ].sort()
      );
    });

    it.each(Object.entries(SUNKEN_DECK_OWNERS))(
      "sinks the deck in %s so its top stays on the performer anchor",
      (file, backgroundType) => {
        const source = readFileSync(join(ENVIRONMENTS_DIR, file), "utf8");
        const surface = getNativeStageSurfaceY(backgroundType, true);
        expect(surface).toBeLessThan(STAGE.STAGE_DECK_HEIGHT);
        // The environment is lifted by the frame offset; the deck is lowered
        // by the same amount, so its top lands on the anchor.
        expect(
          getStageCoordinateFrame(backgroundType, true).environmentYOffset
        ).toBeCloseTo(STAGE.STAGE_DECK_HEIGHT - surface);
        expect(source).toMatch(
          /STAGE\.STAGE_DECK_HEIGHT - getNativeStageSurfaceY\(BackgroundType\.\w+, true\)/
        );
        for (const tag of source.match(/<(Stage3D|ForestStage)[^>]*>/g) ?? []) {
          expect(tag).toMatch(/deckGroundY/);
        }
      }
    );

    it("stands the Blossom garden transform on the canonical anchor", () => {
      // The regex checks below describe deck builders. This consumer is worth
      // asserting directly: whatever it names its constant, the stage top it
      // hands the runtime must land on the anchor, never 0.35 again.
      const transform = createBlossomStageTransform({
        stageWidth: 6,
        stageDepth: 4,
        stageZOffset: -2,
        groundY: 1.5,
      });

      expect(transform.stageTopY).toBeCloseTo(
        1.5 + CANONICAL_PERFORMER_ANCHOR_Y
      );
      expect(transform.position).toEqual([0, 1.5, -2]);
    });

    const deckBuilders = deckOwners.filter(
      (file) => !ANCHOR_CONSUMERS.includes(file) && !(file in SUNKEN_DECK_OWNERS)
    );

    it.each(deckBuilders)("declares the deck top for %s", (file) => {
      const source = readFileSync(join(ENVIRONMENTS_DIR, file), "utf8");

      if (file.endsWith(".svelte")) {
        const tag = source.match(/<Stage3D[^>]*>/)?.[0] ?? "";
        // A scene passing its own height would need its own declared surface.
        expect(tag).toContain("<Stage3D");
        expect(tag).not.toMatch(/\bheight=/);
      } else {
        // The imperative builders take their deck top from the canonical
        // constant. Where one accepts a height override, that override is only
        // safe while nothing passes it, so every call site is checked too.
        const deckTopSource = source.match(/deckTop\s*=\s*(\w+)/)?.[1];
        expect(deckTopSource).toBeDefined();
        if (deckTopSource !== "CANONICAL_PERFORMER_ANCHOR_Y") {
          expect(source).toMatch(
            new RegExp(
              `${deckTopSource}\\s*=\\s*options\\.height \\?\\? STAGE\\.STAGE_DECK_HEIGHT`
            )
          );
        }

        const creator = source.match(/export function (create\w*Stage)\(/)?.[1];
        expect(creator).toBeDefined();
        const callSites = environmentFiles
          .filter((candidate) => candidate !== file)
          .flatMap(
            (candidate) =>
              readFileSync(join(ENVIRONMENTS_DIR, candidate), "utf8").match(
                new RegExp(`${creator}\\(\\{[^}]*\\}`, "g")
              ) ?? []
          );
        expect(callSites.length).toBeGreaterThan(0);
        for (const callSite of callSites) {
          expect(callSite).not.toMatch(/\bheight\s*:/);
        }
      }

      const backgroundType = DECK_OWNER_BACKGROUNDS[file];
      expect(getNativeStageSurfaceY(backgroundType, true)).toBe(
        STAGE.STAGE_DECK_HEIGHT
      );
      expect(
        getStageCoordinateFrame(backgroundType, true).environmentYOffset
      ).toBe(0);
    });
  });

  it("moves Cloudbreak's raised terrace under the fixed performer anchor", () => {
    const frame = getStageCoordinateFrame(BackgroundType.CELESTIAL, true);

    expect(frame.nativeSurfaceY).toBe(0.225);
    expect(frame.nativeSurfaceY + frame.environmentYOffset).toBeCloseTo(
      CANONICAL_PERFORMER_ANCHOR_Y
    );
  });

  it.each(BACKGROUNDS)(
    "recognizes %s as a 3D environment",
    (backgroundType) => {
      expect(isRenderable3DEnvironment(backgroundType)).toBe(true);
    }
  );
});
