/**
 * Which first visits get stills on Create's board, which stills, and whether
 * the stills still match the scenes they were captured from
 * (docs/superpowers/specs/2026-12-09-create-stills-design.md).
 */
import { describe, expect, it } from "vitest";
import { fitStill } from "#lib/features/create/shared/components/method-previews/method-preview-layout.js";
import {
  chooseStills,
  previewLookSignature,
  STILLS_MANIFEST,
  type MethodPreviewStillsManifest,
  type PreviewLookSources,
} from "#lib/features/create/shared/components/method-previews/method-preview-stills.js";
import { stillsSourceHash } from "../../../scripts/capture-create-stills.mjs";

const DEFAULT_SETTINGS = {
  propType: "staff",
  leftPropType: "staff",
  rightPropType: "staff",
  primaryPropColors: { left: "#2E3192", right: "#ED1C24" },
  reducedMotion: false,
};

function lookFor(
  settings: Record<string, unknown>,
  theme = "rgba(255, 255, 255, 0.1)"
): string {
  const sources: PreviewLookSources = {
    settings: () => settings,
    darkMode: () => true,
    themeVar: () => theme,
  };
  return previewLookSignature(sources);
}

const LOOK = lookFor(DEFAULT_SETTINGS);

const MANIFEST: MethodPreviewStillsManifest = {
  sourceHash: "test",
  references: [
    {
      top: "construct",
      viewport: { width: 412, height: 860 },
      density: 3,
      look: LOOK,
      boxes: {
        construct: { width: 62, height: 62, file: "construct-62x62.webp" },
        generate: { width: 162, height: 70, file: "generate-162x70.webp" },
      },
    },
    {
      top: "construct",
      viewport: { width: 412, height: 800 },
      density: 3,
      look: LOOK,
      boxes: {
        construct: { width: 62, height: 62, file: "construct-62x62.webp" },
        generate: { width: 162, height: 60, file: "generate-162x60.webp" },
      },
    },
    {
      top: "construct",
      viewport: { width: 1440, height: 900 },
      density: 2,
      look: LOOK,
      boxes: {
        construct: { width: 120, height: 120, file: "construct-120x120.webp" },
        generate: {
          width: 300,
          height: 120,
          locales: {
            en: "generate-300x120-en.webp",
            de: "generate-300x120-de.webp",
          },
        },
      },
    },
  ],
};

const choose = (
  boxes: Record<string, { width: number; height: number }>,
  options: {
    top?: string;
    look?: string;
    locale?: string;
    density?: number;
  } = {}
) =>
  chooseStills(boxes, {
    manifest: MANIFEST,
    top: options.top ?? "construct",
    look: options.look ?? LOOK,
    locale: options.locale ?? "en",
    density: options.density ?? 3,
  });

describe("Create board stills", () => {
  it("picks the reference whose boxes fit the board's best", () => {
    const stills = choose({
      construct: { width: 62, height: 62 },
      generate: { width: 162, height: 62 },
    });
    expect(stills?.generate).toEqual({
      src: "/images/create-stills/generate-162x60.webp",
      width: 162,
      height: 60,
    });
    expect(stills?.construct?.src).toBe(
      "/images/create-stills/construct-62x62.webp"
    );
  });

  it("a board only takes stills captured with its own top card", () => {
    const boxes = {
      construct: { width: 62, height: 62 },
      generate: { width: 162, height: 60 },
    };
    expect(choose(boxes)).not.toBeNull();
    expect(choose(boxes, { top: "generate" })).toBeNull();
  });

  it("there are stills for a first visit's board and for Construct's, at the same windows", () => {
    const windows = (top: string) =>
      STILLS_MANIFEST.references
        .filter((reference) => reference.top === top)
        .map(({ viewport, density }) => [
          viewport.width,
          viewport.height,
          density,
        ]);
    expect(windows("assemble").length).toBeGreaterThan(0);
    expect(windows("assemble")).toEqual(windows("construct"));
  });

  it("a visitor with a changed prop gets no stills", () => {
    const changed = lookFor({
      ...DEFAULT_SETTINGS,
      leftPropType: "club",
      rightPropType: "club",
    });
    expect(changed).not.toBe(LOOK);
    expect(
      choose(
        {
          construct: { width: 62, height: 62 },
          generate: { width: 162, height: 60 },
        },
        { look: changed }
      )
    ).toBeNull();
  });

  it("changed prop colors or another theme get no stills", () => {
    expect(
      lookFor({
        ...DEFAULT_SETTINGS,
        primaryPropColors: { left: "#000000", right: "#ED1C24" },
      })
    ).not.toBe(LOOK);
    expect(lookFor(DEFAULT_SETTINGS, "rgba(0, 0, 0, 0.1)")).not.toBe(LOOK);
  });

  it("a screen with one device pixel per CSS pixel only takes stills captured for it", () => {
    const boxes = { construct: { width: 62, height: 62 } };
    const still = { width: 62, height: 62 };
    const reference = {
      top: "construct",
      viewport: { width: 1440, height: 900 },
      look: LOOK,
    };
    const manifest: MethodPreviewStillsManifest = {
      sourceHash: "test",
      references: [
        {
          ...reference,
          density: 2,
          boxes: { construct: { ...still, file: "dense.webp" } },
        },
        {
          ...reference,
          density: 1,
          boxes: { construct: { ...still, file: "plain.webp" } },
        },
      ],
    };
    const at = (density: number) =>
      chooseStills(boxes, {
        manifest,
        top: "construct",
        look: LOOK,
        locale: "en",
        density,
      })?.construct?.src;
    expect(at(1)).toBe("/images/create-stills/plain.webp");
    expect(at(2)).toBe("/images/create-stills/dense.webp");
    expect(choose(boxes, { density: 1 })).toBeNull();
  });

  it("a reference captured in another look is skipped", () => {
    const desktopLook = lookFor(DEFAULT_SETTINGS, "rgba(0, 0, 0, 0.2)");
    const manifest: MethodPreviewStillsManifest = {
      ...MANIFEST,
      references: MANIFEST.references.map((reference, index) =>
        index === 1 ? { ...reference, look: desktopLook } : reference
      ),
    };
    const boxes = {
      construct: { width: 62, height: 62 },
      generate: { width: 162, height: 65 },
    };
    // The closest reference is in the other look, so the next closest wins.
    expect(
      chooseStills(boxes, {
        manifest,
        top: "construct",
        look: LOOK,
        locale: "en",
        density: 3,
      })?.generate?.height
    ).toBe(70);
    expect(
      chooseStills(boxes, {
        manifest,
        top: "construct",
        look: desktopLook,
        locale: "en",
        density: 3,
      })?.generate?.height
    ).toBe(60);
  });

  it("a setting the scenes do not draw leaves the look alone", () => {
    expect(lookFor({ ...DEFAULT_SETTINGS, reducedMotion: true })).toBe(LOOK);
  });

  it("no reference close enough means no stills", () => {
    // Far wider and taller than any captured board.
    expect(
      choose({
        construct: { width: 62, height: 62 },
        generate: { width: 240, height: 110 },
      })
    ).toBeNull();
  });

  it("a box in another shape than its still means no stills", () => {
    // 99 by 62 fits a 100 by 62 still closely, but it composes as a square.
    const manifest: MethodPreviewStillsManifest = {
      ...MANIFEST,
      references: [
        {
          top: "construct",
          viewport: { width: 400, height: 700 },
          density: 3,
          look: LOOK,
          boxes: {
            generate: { width: 100, height: 62, file: "generate-100x62.webp" },
          },
        },
      ],
    };
    const pick = (width: number) =>
      chooseStills(
        { generate: { width, height: 62 } },
        { manifest, top: "construct", look: LOOK, locale: "en", density: 3 }
      );
    expect(pick(100)).not.toBeNull();
    expect(pick(99)).toBeNull();
  });

  it("a card without a captured still means no stills", () => {
    expect(
      choose({
        construct: { width: 62, height: 62 },
        generate: { width: 162, height: 60 },
        loop: { width: 162, height: 60 },
      })
    ).toBeNull();
  });

  it("a box whose picture holds a word takes the visitor's language, or none", () => {
    const boxes = {
      construct: { width: 120, height: 120 },
      generate: { width: 300, height: 120 },
    };
    expect(choose(boxes, { locale: "de" })?.generate?.src).toBe(
      "/images/create-stills/generate-300x120-de.webp"
    );
    expect(choose(boxes, { locale: "ja" })).toBeNull();
  });

  it("fits a still by its tighter side and reports the empty share", () => {
    expect(
      fitStill({ width: 160, height: 60 }, { width: 160, height: 66 })
    ).toEqual({
      scale: 1,
      slack: expect.closeTo(6 / 66, 5),
    });
  });

  it("the stills were captured from the scenes as they are now", () => {
    // A change to any scene source needs new stills:
    // scripts/create-stills-d2.ps1 (see the scene contract in method-preview-scenes.ts).
    expect(STILLS_MANIFEST.references.length).toBeGreaterThan(0);
    expect(STILLS_MANIFEST.sourceHash).toBe(stillsSourceHash());
  });
});
