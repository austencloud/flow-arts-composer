import { describe, expect, it, vi } from "vitest";
import { DEFAULT_EFFECTS_CONFIG } from "../domain/defaults";
import { resolveGoo2D } from "../translators/canvas2d-translator";
import type { EmitterTip } from "./emitter-tip";
import { GOO_PIECE_FLOATS, hexToLinear } from "./goo-liquid-gl";
import { Goo2DRenderer } from "./goo-2d-renderer";

// No OffscreenCanvas or document here, so the renderer builds its pieces and
// stops before drawing; the pieces are what these tests read.
function makeCtx(): CanvasRenderingContext2D {
  return {
    canvas: { width: 800, height: 600 },
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    save: vi.fn(),
    restore: vi.fn(),
    setTransform: vi.fn(),
    globalCompositeOperation: "source-over",
    globalAlpha: 1,
  } as unknown as CanvasRenderingContext2D;
}

const BLUE = "#2050e0";
const RED = "#e02020";

function tip(propIndex: number, x: number, y: number, color: string): EmitterTip {
  return { x, y, propIndex, tipIndex: 0, end: "A", color, onlyTip: true };
}

function params(palette: "classic" | "acid" = "classic") {
  return resolveGoo2D({ ...DEFAULT_EFFECTS_CONFIG.goo, palette, trackingMode: "both_ends" });
}

/** Distinct piece colors drawn, as rounded linear triples. */
function colorsDrawn(goo: Goo2DRenderer): Set<string> {
  const out = new Set<string>();
  const { data, count } = goo.drawn;
  for (let i = 0; i < count; i++) {
    const o = i * GOO_PIECE_FLOATS;
    out.add([data[o + 9]!, data[o + 10]!, data[o + 11]!].map((v) => v.toFixed(3)).join(","));
  }
  return out;
}

function key(hex: string): string {
  return hexToLinear(hex).map((v) => Math.fround(v).toFixed(3)).join(",");
}

describe("Goo2DRenderer", () => {
  it("keeps each prop's liquid in its own color", () => {
    const goo = new Goo2DRenderer();
    const ctx = makeCtx();
    const p = params();
    for (let frame = 0; frame < 90; frame++) {
      const x = 200 + frame * 3;
      goo.render(ctx, p, [tip(0, x, 150, BLUE), tip(1, x, 400, RED)], 1 / 60);
    }
    expect(goo.propCount).toBe(2);
    expect(colorsDrawn(goo)).toEqual(new Set([key(BLUE), key(RED)]));
  });

  it("wears the palette core on every look but Classic", () => {
    const goo = new Goo2DRenderer();
    const p = params("acid");
    for (let frame = 0; frame < 60; frame++) {
      goo.render(makeCtx(), p, [tip(0, 300 + frame * 3, 150, BLUE), tip(1, 300, 400, RED)], 1 / 60);
    }
    expect(colorsDrawn(goo)).toEqual(new Set([key(p.resolvedPalette.core)]));
  });

  it("lets a stopped prop's liquid finish, then drops its sim", () => {
    const goo = new Goo2DRenderer();
    const ctx = makeCtx();
    const p = params();
    for (let frame = 0; frame < 90; frame++) {
      goo.render(ctx, p, [tip(0, 200 + frame * 3, 150, BLUE), tip(1, 200, 400, RED)], 1 / 60);
    }
    // Prop 0 leaves; prop 1 stays.
    let frames = 0;
    goo.render(ctx, p, [tip(1, 200, 400, RED)], 1 / 60);
    expect(goo.propCount).toBe(2);
    expect(colorsDrawn(goo)).toContain(key(BLUE));
    while (goo.propCount > 1 && frames++ < 60 * 20) {
      goo.render(ctx, p, [tip(1, 200, 400, RED)], 1 / 60);
    }
    expect(goo.propCount).toBe(1);
    expect(colorsDrawn(goo)).toEqual(new Set([key(RED)]));
  });

  it("clears everything on dispose", () => {
    const goo = new Goo2DRenderer();
    goo.render(makeCtx(), params(), [tip(0, 200, 150, BLUE)], 1 / 60);
    goo.dispose();
    expect(goo.propCount).toBe(0);
    expect(goo.strandCount + goo.dropCount).toBe(0);
  });
});
