import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { describe, expect, it, vi } from "vitest";
import DurationControl from "./DurationControl.svelte";

const valueButton = () =>
  page.getByRole("button", { name: "Edit duration value" });

describe("DurationControl", () => {
  // Typing a duration swaps the value for a box and back. Focus used to fall
  // to the page when the box went away, so the next Tab started over.
  it("keeps keyboard focus on the duration after Enter", async () => {
    const onDurationChange = vi.fn();
    render(DurationControl, { props: { duration: 1, onDurationChange } });

    // The value is read with the button, and the box is named "Duration".
    await expect.element(valueButton()).toHaveAccessibleDescription("1×");
    await valueButton().click();
    const input = page.getByRole("spinbutton", { name: "Duration" });
    await input.fill("2");
    await userEvent.keyboard("{Enter}");

    await expect.element(valueButton()).toHaveFocus();
    expect(onDurationChange).toHaveBeenCalledTimes(1);
    expect(onDurationChange).toHaveBeenCalledWith(2);
  });

  it("cancels on Escape, commits nothing and keeps focus on the duration", async () => {
    const onDurationChange = vi.fn();
    render(DurationControl, { props: { duration: 1, onDurationChange } });

    await valueButton().click();
    await page.getByRole("spinbutton").fill("3");
    await userEvent.keyboard("{Escape}");

    await expect.element(valueButton()).toHaveFocus();
    expect(onDurationChange).not.toHaveBeenCalled();
  });
});
