import { describe, expect, it } from "vitest";
import { fitMarkedPage, markedPageBoxes } from "./marked-page-layout";

const desktop = { width: 566, height: 500, gap: 8, maxSize: 180 };
const shortPhone = { width: 336, height: 134, gap: 8, maxSize: 160 };

describe("fitMarkedPage", () => {
  it.each([
    [1, 1],
    [2, 2],
    [4, 2],
    [6, 3],
    [8, 4],
    [9, 3],
  ])(
    "puts %i steps in even rows of %i on a desktop panel",
    (count, columns) => {
      const fit = fitMarkedPage({ count, ...desktop });
      expect(fit.columns).toBe(columns);
      expect(count % fit.columns).toBe(0);
    }
  );

  it("takes a last row one short when no even rows come close", () => {
    expect(fitMarkedPage({ count: 5, ...desktop }).columns).toBe(3);
    expect(fitMarkedPage({ count: 7, ...desktop }).columns).toBe(4);
    expect(fitMarkedPage({ count: 9, ...shortPhone }).columns).toBe(5);
  });

  it("stays inside the room it is given", () => {
    for (let count = 1; count <= 18; count++) {
      for (const room of [desktop, shortPhone]) {
        const fit = fitMarkedPage({ count, ...room });
        expect(fit.width).toBeLessThanOrEqual(room.width);
        expect(fit.height).toBeLessThanOrEqual(room.height);
        expect(fit.size).toBeLessThanOrEqual(room.maxSize);
      }
    }
  });
});

describe("fitMarkedPage, with tiles that come from the list", () => {
  const list = { size: 118, pitch: 126 };
  const rows = (...counts: number[]) =>
    counts.flatMap((count, row) =>
      Array.from({ length: count }, (_, column) => ({
        left: column * list.pitch,
        top: row * list.pitch,
        size: list.size,
      }))
    );
  const columns = (
    from: ReturnType<typeof rows>,
    count = from.length,
    room = { width: 660, height: 700, gap: 8, maxSize: 198 }
  ) => fitMarkedPage({ count, ...room, from }).columns;

  it("keeps the list's own rows, so no tile crosses another", () => {
    expect(columns(rows(4, 4))).toBe(4);
    expect(columns(rows(4, 2))).toBe(4);
    expect(columns(rows(4))).toBe(4);
    expect(columns(rows(2, 2))).toBe(2);
  });

  it("puts a step from another page of the list after them", () => {
    expect(columns(rows(4, 4), 9)).toBe(4);
  });

  it("takes other rows where the list's would leave the tiles small", () => {
    const { columns: own, size } = fitMarkedPage({
      count: 9,
      ...shortPhone,
      from: rows(4, 4),
    });
    expect(own).toBe(5);
    expect(size).toBe(fitMarkedPage({ count: 9, ...shortPhone }).size);
  });

  it("leaves no step alone under a long row", () => {
    const wideRows = Array.from({ length: 9 }, (_, index) => ({
      left: (index % 8) * 86,
      top: Math.floor(index / 8) * 86,
      size: 78,
    }));
    const fold = { width: 673, height: 194, gap: 8, maxSize: 160 };
    expect(columns(wideRows, 9, fold)).toBeLessThanOrEqual(6);
  });

  it("never gives up size for that on a phone with little room", () => {
    const tightPhone = { width: 336, height: 183, gap: 8, maxSize: 160 };
    const from = Array.from({ length: 9 }, (_, index) => ({
      left: (index % 6) * 58,
      top: Math.floor(index / 6) * 58,
      size: 50,
    }));
    expect(fitMarkedPage({ count: 9, ...tightPhone, from }).columns).toBe(5);
  });

  it("lets the tiles grow on a screen with plenty of room", () => {
    const from = Array.from({ length: 9 }, (_, index) => ({
      left: (index % 9) * 208,
      top: 0,
      size: 200,
    }));
    const wide = { width: 1870, height: 1840, gap: 9, maxSize: 340 };
    expect(fitMarkedPage({ count: 9, ...wide, from }).size).toBeGreaterThan(
      260
    );
  });
});

describe("a list that starts its rows at the right", () => {
  const room = { count: 5, width: 660, height: 700, gap: 8, maxSize: 198 };

  it("gets a page that does too", () => {
    const fit = fitMarkedPage({ ...room, fromRight: true });
    const place = { count: 5, left: 10, top: 20, gap: 8 };
    const boxes = markedPageBoxes(fit, { ...place, fromRight: true });
    const plain = markedPageBoxes(fit, place);
    expect(fit.columns).toBe(3);
    expect(boxes.map((box) => box.left)).toEqual(
      [2, 1, 0, 4, 3].map((index) => plain[index]!.left)
    );
    expect(boxes.map((box) => box.top)).toEqual(plain.map((box) => box.top));
  });

  it("keeps the rows its tiles come from", () => {
    const from = Array.from({ length: 8 }, (_, index) => ({
      left: (3 - (index % 4)) * 126,
      top: Math.floor(index / 4) * 126,
      size: 118,
    }));
    const fit = fitMarkedPage({ ...room, count: 8, from, fromRight: true });
    expect(fit.columns).toBe(4);
  });
});

describe("markedPageBoxes", () => {
  it("centres a short last row under the full ones", () => {
    const fit = { size: 100, columns: 3, width: 316, height: 208 };
    const boxes = markedPageBoxes(fit, { count: 5, left: 10, top: 20, gap: 8 });
    expect(boxes.map(({ left, top }) => [left, top])).toEqual([
      [10, 20],
      [118, 20],
      [226, 20],
      [64, 128],
      [172, 128],
    ]);
  });
});
