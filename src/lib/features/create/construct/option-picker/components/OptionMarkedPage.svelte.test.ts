import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { describe, expect, it, vi } from "vitest";
import type { PictographData } from "#lib/shared/pictograph/shared/domain/models/pictograph-data.js";

vi.mock("./OptionCard.svelte", async () => ({
  default: (await import("./DoubleFloatOptionRowsPreviewTestStub.svelte"))
    .default,
}));

import Harness from "./OptionMarkedPageHarness.svelte";

function step(letter: string): PictographData {
  return {
    id: `step-${letter}`,
    letter,
    motions: {},
  } as unknown as PictographData;
}

const steps = ["A", "B", "C", "D", "E", "F", "G", "H"].map(step);
const markedIds = ["step-B", "step-D", "step-E"];

const places = () => [...document.querySelectorAll<HTMLElement>(".place")];
const listTile = (id: string) =>
  document.querySelector<HTMLElement>(`[data-option-key="${id}"]`)!;
const cover = () =>
  document.querySelector<HTMLElement>(".stage")!.dataset["cover"];

/** Every glide and fade on screen has run its course. */
function settled(): Promise<unknown> {
  return Promise.allSettled(
    document.getAnimations().map((animation) => animation.finished)
  );
}

async function showPage(props: Record<string, unknown> = {}) {
  const screen = await render(Harness, {
    props: { steps, markedIds, asked: true, ...props },
  });
  await vi.waitFor(() => expect(places()).toHaveLength(3));
  await settled();
  return screen;
}

describe("OptionMarkedPage", () => {
  it("shows every marked step together, larger, with the way back", async () => {
    const onSelect = vi.fn();
    const onShowAll = vi.fn();
    await showPage({ onSelect, onShowAll });

    await expect
      .element(page.getByRole("heading", { name: "3 close it" }))
      .toBeVisible();
    const stage = document.querySelector(".stage")!.getBoundingClientRect();
    for (const place of places()) {
      const box = place.getBoundingClientRect();
      expect(box.width).toBeGreaterThan(60);
      expect(box.left).toBeGreaterThanOrEqual(stage.left);
      expect(box.right).toBeLessThanOrEqual(stage.right);
    }
    expect(cover()).toBe("over");

    await page.getByRole("button", { name: /Add D/ }).click();
    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({ id: "step-D" })
    );
    await page.getByRole("button", { name: "Show all steps" }).click();
    expect(onShowAll).toHaveBeenCalledOnce();
  });

  it("starts each tile at its own place in the list", async () => {
    const screen = await render(Harness, { props: { steps, markedIds } });
    expect(places()).toHaveLength(0);

    await screen.rerender({ asked: true });
    await vi.waitFor(() => {
      expect(places()).toHaveLength(3);
      expect(
        places().every((place) => place.getAnimations().length === 1)
      ).toBe(true);
    });
    for (const place of places()) {
      const glide = place.getAnimations()[0]!;
      glide.pause();
      glide.currentTime = 0;
    }
    places().forEach((place, index) => {
      const from = listTile(markedIds[index]!).getBoundingClientRect();
      const box = place.getBoundingClientRect();
      expect(Math.abs(box.left - from.left)).toBeLessThan(1);
      expect(Math.abs(box.top - from.top)).toBeLessThan(1);
      expect(Math.abs(box.width - from.width)).toBeLessThan(1);
    });
  });

  it("hands the list back and gives it the keyboard when the page closes", async () => {
    const screen = await showPage();
    page.getByRole("button", { name: "Show all steps" }).element().focus();

    await screen.rerender({ asked: false });
    await vi.waitFor(() => expect(cover()).toBe("returning"));
    await vi.waitFor(() => expect(cover()).toBe("none"));
    await vi.waitFor(() => expect(places()).toHaveLength(0));
    expect(document.activeElement?.classList.contains("list")).toBe(true);
  });

  it("comes back if it is asked for again on the way home", async () => {
    const screen = await showPage();

    await screen.rerender({ asked: false });
    await vi.waitFor(() => expect(cover()).toBe("returning"));
    await screen.rerender({ asked: true });
    await vi.waitFor(() => expect(cover()).toBe("over"));
    await settled();
    expect(cover()).toBe("over");
    expect(places()).toHaveLength(3);
  });

  it("cannot be pressed while the list loads other steps", async () => {
    const screen = await showPage();
    const root = document.querySelector<HTMLElement>(".marked-page")!;

    await screen.rerender({ steps: [] });
    await vi.waitFor(() => expect(root.inert).toBe(true));
    expect(places()).toHaveLength(3);

    await screen.rerender({
      steps: ["J", "K"].map(step),
      markedIds: ["step-J", "step-K"],
    });
    await vi.waitFor(() => expect(root.inert).toBe(false));
    await vi.waitFor(() => expect(places()).toHaveLength(2));
  });

  it("has no heading where the tab says it", async () => {
    await showPage({ titled: false });
    expect(page.getByRole("heading").elements()).toHaveLength(0);
    expect(
      document.querySelector(".marked-page")!.getAttribute("aria-label")
    ).toBe("Closes");
  });
});
