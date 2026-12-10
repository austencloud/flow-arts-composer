import { render } from "vitest-browser-svelte";
import { createRawSnippet } from "svelte";
import { describe, expect, it } from "vitest";
import LinkChip from "./LinkChip.svelte";

const label = (text: string) =>
  createRawSnippet(() => ({ render: () => `<span>${text}</span>` }));

describe("LinkChip", () => {
  it("opens another site in a new tab and says so to screen readers", async () => {
    const screen = render(LinkChip, {
      href: "https://example.com/matrix",
      children: label("Shape Matrix"),
      newTabLabel: "(neuer Tab)",
    });

    const link = screen.getByRole("link").element() as HTMLAnchorElement;
    expect(link.target).toBe("_blank");
    expect(link.rel).toBe("noopener noreferrer");
    expect(link.textContent).toContain("(neuer Tab)");
  });

  it("stays in the tab for a page on this site", async () => {
    const screen = render(LinkChip, {
      href: "/guide/ratios",
      children: label("Spin ratios"),
    });

    const link = screen.getByRole("link").element() as HTMLAnchorElement;
    expect(link.target).toBe("");
    expect(link.rel).toBe("");
    expect(link.textContent?.trim()).toBe("Spin ratios");
  });

  // In Arabic the page reads right to left, so an arrow to another page or
  // site turns around. A place further down this page stays pointing down.
  it("turns the way-to-go arrow around in right to left, never the down arrow", async () => {
    const page = render(LinkChip, {
      href: "/guide/ratios",
      children: label("Spin ratios"),
    });
    const site = render(LinkChip, {
      href: "https://example.com/matrix",
      children: label("Shape Matrix"),
    });
    const below = render(LinkChip, {
      href: "#sources",
      children: label("Sources"),
    });

    const icon = (s: typeof page) => s.container.querySelector("a i")!;
    expect(icon(page).classList.contains("icon-mirror-rtl")).toBe(true);
    expect(icon(site).classList.contains("icon-mirror-rtl")).toBe(true);
    expect(icon(below).classList.contains("icon-mirror-rtl")).toBe(false);
  });
});
