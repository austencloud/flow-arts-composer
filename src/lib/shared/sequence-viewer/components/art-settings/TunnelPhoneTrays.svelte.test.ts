import { render } from "vitest-browser-svelte";
import { page } from "vitest/browser";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
import { TunnelViewController } from "../../tunnel/tunnel-view-controller.svelte";
import TunnelArtSettings from "./TunnelArtSettings.svelte";

// The Tunnel trays on a phone (Vy, vy-112). Each tray fits the box the dock
// gives it, so the parts a person cannot see by looking are pinned here: which
// screen gets the taller tray, that the drill comes back to its boxes, and
// that Tempo is left to the playback bar.

// The controller runs effects of its own, so it is made inside an effect
// root, as a host component would make it.
let stopController: (() => void) | undefined;
afterEach(() => stopController?.());

function renderPanel(layout: "bottom" | "sidebar") {
  let controller!: TunnelViewController;
  stopController = $effect.root(() => {
    controller = new TunnelViewController({
      getSequence: () => null,
      persistViewState: false,
    });
  });
  render(TunnelArtSettings, {
    controller,
    layout,
    onExport: vi.fn(),
    showExport: false,
    onSaveTunnel: vi.fn(),
    bpm: 60,
    playbackMode: "continuous",
    isPlaying: false,
    onBpmChange: vi.fn(),
    onPlaybackModeChange: vi.fn(),
    onPlaybackToggle: vi.fn(),
    leftPropType: PropType.STAFF,
    exporting: false,
    reduceMotion: true,
  });
}

const trayCap = () =>
  (document.querySelector(".dock") as HTMLElement).style.getPropertyValue(
    "--dock-tray-max"
  );

describe("Tunnel phone trays", () => {
  beforeEach(async () => {
    await page.viewport(360, 640);
    document.body.style.margin = "0";
  });

  it("gives the group screens the taller tray, and comes back to the boxes", async () => {
    renderPanel("bottom");
    const formationTab = page.getByRole("button", {
      name: "Formation",
      exact: true,
    });
    await formationTab.click();
    await expect
      .element(page.getByRole("button", { name: /^Tunnel colors/ }))
      .toBeVisible();
    expect(trayCap()).toBe("min(33vh, 250px)");

    await page.getByRole("button", { name: /^Formation\b.+/ }).click();
    await expect
      .element(page.getByRole("heading", { name: "Formation" }))
      .toBeVisible();
    expect(trayCap()).toBe("min(54vh, 360px)");

    await page.getByRole("button", { name: "Back to all settings" }).click();
    await expect
      .element(page.getByRole("button", { name: /^Tunnel colors/ }))
      .toBeVisible();
    expect(trayCap()).toBe("min(33vh, 250px)");

    // Closing the tray on a screen and opening it again lands on the boxes.
    await page.getByRole("button", { name: /^Tunnel colors/ }).click();
    await expect
      .element(page.getByRole("heading", { name: "Tunnel colors" }))
      .toBeVisible();
    expect(trayCap()).toBe("min(54vh, 360px)");
    await page.getByRole("button", { name: "Hide controls" }).click();
    await formationTab.click();
    await expect
      .element(page.getByRole("button", { name: /^Tunnel colors/ }))
      .toBeVisible();
    expect(trayCap()).toBe("min(33vh, 250px)");
  });

  it("leaves Tempo to the playback bar on a phone", async () => {
    renderPanel("bottom");
    await page.getByRole("button", { name: "Playback", exact: true }).click();
    await expect.element(page.getByText("Motion paths", { exact: true })).toBeVisible();
    await expect.element(page.getByText("Tempo")).not.toBeInTheDocument();
  });
});
