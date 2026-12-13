import { render } from "vitest-browser-svelte";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { StepData } from "#lib/shared/foundation/domain/models/step-data.js";
import { decodeSequenceWithCompression } from "#lib/shared/navigation/services/sequence-encoder.js";
import { LAYOUT_MOTION_DURATION_MS } from "#lib/shared/transitions/layout-flip.js";

import StepGrid from "./StepGrid.svelte";

/**
 * Which cells of the step grid fade in, seen in a real browser. A cell that
 * fades when it should not flickers, and one that pops in at full strength
 * while the rest of the grid is still moving reads as a dark slab; neither
 * shows up in a picture of where things end.
 */

const ABC = decodeSequenceWithCompression(
  "d1:y8wMDq4pzi_OrzCwysvPA1JAXnlqMoiXmphsUFOempdfamCVmlgMpGpAgkAeRAkA"
);

/** As many steps as asked for, each its own step, drawn from ABC's three. */
function steps(count: number): StepData[] {
  return Array.from({ length: count }, (_, index) => ({
    ...ABC.steps[index % ABC.steps.length]!,
    id: `step-${index + 1}`,
    stepNumber: index + 1,
  }));
}

let host: HTMLDivElement;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
});

afterEach(() => {
  host.remove();
});

function sized(width: number, height: number): void {
  host.style.cssText = `width:${width}px;height:${height}px;display:flex`;
}

/** The fades Svelte is running on a cell, a fade held back by a delay too. */
function fadesOn(element: Element): Animation[] {
  return element.getAnimations().filter((animation) => {
    if (animation instanceof CSSAnimation) return false;
    if (animation instanceof CSSTransition) return false;
    const effect = animation.effect as KeyframeEffect | null;
    return effect?.getKeyframes().some((frame) => "opacity" in frame) ?? false;
  });
}

const stepCell = (stepNumber: number) =>
  host.querySelector<HTMLElement>(
    `.timeline-rows [data-step-number="${stepNumber}"]`
  );

const rowOf = (stepNumber: number) =>
  Array.from(host.querySelectorAll(".timeline-rows .timeline-row")).findIndex(
    (row) => row.contains(stepCell(stepNumber))
  );

const rowCount = () =>
  host.querySelectorAll(".timeline-rows .timeline-row").length;

/** The left column's cells under the start, one per row after the first. */
const columnCells = () =>
  Array.from(
    host.querySelectorAll<HTMLElement>(
      ".timeline-start-column [data-layout-mandala-key]"
    )
  );

/** Svelte starts an intro a microtask after the cell is drawn. */
const frame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

async function drawn(stepCount: number): Promise<void> {
  await expect.poll(() => stepCell(stepCount) !== null).toBe(true);
}

describe("a step's fade on the timeline", () => {
  // Every step that joins the grid takes part in its fade here, so only the
  // row it lands in decides whether it fades.
  const props = (stepList: StepData[]) => ({
    steps: stepList,
    startPlacement: ABC.startPlacement ?? null,
    isTimelineMode: true,
    partLength: 4,
    stepIdentityMode: "slot" as const,
  });

  beforeEach(() => sized(900, 600));

  it("plays for no cell of a grid that mounts", async () => {
    render(StepGrid, { target: host, props: props(steps(7)) });
    await drawn(7);
    await frame();

    const cells = host.querySelectorAll(".timeline-cell");
    expect(cells.length).toBeGreaterThan(7);
    expect(Array.from(cells).filter((cell) => fadesOn(cell).length)).toEqual(
      []
    );
  });

  it("is skipped by a step that starts a new row, which comes in with it", async () => {
    const { rerender } = render(StepGrid, {
      target: host,
      props: props(steps(4)),
    });
    await drawn(4);
    const rowsBefore = rowCount();

    await rerender(props(steps(5)));
    await drawn(5);
    await frame();

    expect(rowOf(5)).toBe(rowsBefore);
    expect(fadesOn(stepCell(5)!)).toEqual([]);
  });

  it("plays for a step added to a row on screen", async () => {
    const { rerender } = render(StepGrid, {
      target: host,
      props: props(steps(3)),
    });
    await drawn(3);
    const rowsBefore = rowCount();

    await rerender(props(steps(4)));
    await drawn(4);
    await frame();

    expect(rowOf(4)).toBeLessThan(rowsBefore);
    expect(fadesOn(stepCell(4)!).length).toBe(1);
  });
});

describe("a folded LOOP opening", () => {
  const all = steps(16);
  // As the LOOP tab draws it: four steps a pass, folded to the first.
  const props = (shown: number, openedFrom: number | null) => ({
    steps: all.slice(0, shown),
    startPlacement: ABC.startPlacement ?? null,
    isTimelineMode: true,
    activeMode: "loop" as const,
    partLength: 4,
    openedFrom,
  });

  it("holds every opened cell, the left column's too, until the first pass has shrunk", async () => {
    sized(900, 600);
    const { rerender } = render(StepGrid, {
      target: host,
      props: props(4, null),
    });
    await drawn(4);
    const columnBefore = columnCells().length;

    await rerender(props(16, 4));
    await drawn(16);
    await frame();

    // On the first frame after opening nothing new shows yet.
    const opened = Array.from(
      { length: 12 },
      (_, index) => stepCell(index + 5)!
    );
    const column = columnCells().slice(columnBefore);
    expect(column.length).toBeGreaterThan(0);
    for (const cell of [...opened, ...column]) {
      expect(Number(getComputedStyle(cell).opacity)).toBeLessThan(0.05);
      expect(fadesOn(cell).length).toBe(1);
    }

    // Each pass waits for the first pass's move, then one after another.
    const heldFor = (cell: Element) =>
      Number(fadesOn(cell)[0]!.effect!.getTiming().duration);
    const passes = [5, 9, 13].map((stepNumber) =>
      heldFor(stepCell(stepNumber)!)
    );
    expect(passes[0]).toBeGreaterThanOrEqual(LAYOUT_MOTION_DURATION_MS);
    expect(passes[1]).toBeGreaterThan(passes[0]!);
    expect(passes[2]).toBeGreaterThan(passes[1]!);

    // The pass that was there all along does not fade.
    for (const stepNumber of [1, 2, 3, 4]) {
      expect(fadesOn(stepCell(stepNumber)!)).toEqual([]);
    }
  });

  it("leaves the steps where they were in a grid that scrolls", async () => {
    sized(360, 220);
    const { rerender } = render(StepGrid, {
      target: host,
      props: props(4, null),
    });
    await drawn(4);
    // A grid that mounts shows its end a moment later (a draft back after a
    // reload); the person opens the runs line well after that.
    await new Promise((resolve) => setTimeout(resolve, 600));
    const scroller = host.querySelector<HTMLElement>(".scroll-wrapper")!;
    const before = scroller.scrollTop;

    await rerender(props(16, 4));
    await drawn(16);
    expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight + 40);

    // The grid's own follow waits a moment and then scrolls smoothly.
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(scroller.scrollTop).toBe(before);
  });
});
