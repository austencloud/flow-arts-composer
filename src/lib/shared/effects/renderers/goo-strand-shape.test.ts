import { describe, expect, it } from "vitest";
import {
  DROP_FADE_FROM,
  DROP_FADE_TO,
  dropShown,
  neckRadius,
  taperTornEnd,
  tornTailLength,
} from "./goo-strand-shape";

describe("neckRadius", () => {
  const pinch = 0.01;

  it("rises with the radius and never reaches zero", () => {
    let last = 0;
    for (let radius = pinch * 0.05; radius < pinch * 3; radius += pinch * 0.01) {
      const drawn = neckRadius(radius, pinch);
      expect(drawn).toBeGreaterThan(last);
      last = drawn;
    }
  });

  it("is drawn thinner than the physics near the snap size, fuller well above it", () => {
    expect(neckRadius(pinch, pinch)).toBeLessThan(pinch * 0.5);
    expect(neckRadius(pinch * 3, pinch)).toBeGreaterThan(pinch * 3);
  });

  it("survives a pinch of zero", () => {
    const drawn = neckRadius(0.02, 0);
    expect(drawn).toBeGreaterThan(0);
    expect(Number.isFinite(drawn)).toBe(true);
  });
});

describe("taperTornEnd", () => {
  function line(rings: number) {
    const X = new Float32Array(rings);
    const Y = new Float32Array(rings);
    const R = new Float32Array(rings).fill(1);
    for (let i = 0; i < rings; i++) Y[i] = i * 0.01;
    return { X, Y, R, rings };
  }

  it("is pointed at the torn end and full by the end of the tail", () => {
    const { X, Y, R, rings } = line(60);
    const nozzle = 0.05;
    taperTornEnd(X, Y, R, rings, nozzle, 0);
    expect(R[0]).toBeCloseTo(0.2, 5);
    for (let i = 1; i < 10; i++) expect(R[i]!).toBeGreaterThanOrEqual(R[i - 1]!);
    const tail = tornTailLength(nozzle, 0);
    const past = Math.ceil(tail / 0.01) + 1;
    expect(R[past]).toBe(1);
  });

  it("fades away as the piece ages", () => {
    const young = line(60);
    const old = line(60);
    taperTornEnd(young.X, young.Y, young.R, young.rings, 0.05, 0);
    taperTornEnd(old.X, old.Y, old.R, old.rings, 0.05, 1);
    const lost = (r: Float32Array) => r.reduce((sum, v) => sum + (1 - v), 0);
    expect(lost(old.R)).toBeLessThan(lost(young.R) * 0.3);
  });
});

describe("dropShown", () => {
  it("is full before half a second and gone by 1.6 seconds", () => {
    expect(dropShown(0)).toBe(1);
    expect(dropShown(DROP_FADE_FROM)).toBe(1);
    expect(dropShown(1.0)).toBeGreaterThan(0);
    expect(dropShown(1.0)).toBeLessThan(1);
    expect(dropShown(DROP_FADE_TO)).toBe(0);
    expect(dropShown(5)).toBe(0);
  });
});
