// The card and the animation beside the save view draw the props being
// saved, and go back to the account's props the moment the view closes. A
// wrong answer here is quiet: the card just shows the wrong prop.
import { describe, expect, it } from "vitest";
import { createPanelCoordinationState } from "#lib/shared/create/state/panel-coordination-state.svelte.js";
import { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
import type { ResolvedPropConfig } from "#lib/shared/foundation/services/recorded-prop-intent.js";

const ledBatons: ResolvedPropConfig = {
  leftPropType: PropType.CAPSULE_BATON,
  rightPropType: PropType.CAPSULE_BATON,
  catDogMode: false,
};

function openState() {
  const panelState = createPanelCoordinationState();
  panelState.closeSaveToLibraryPanel();
  panelState.openSaveToLibraryPanel();
  return panelState;
}

describe("save preview props", () => {
  it("gives the save view's pair while it is open", () => {
    const panelState = openState();
    panelState.setSavePreviewProps(ledBatons);
    expect(panelState.savePreviewProps).toEqual(ledBatons);
  });

  it("goes back to the account's props when the view closes", () => {
    const panelState = openState();
    panelState.setSavePreviewProps(ledBatons);
    panelState.closeSaveToLibraryPanel();
    expect(panelState.savePreviewProps).toBeNull();
  });

  it("does not show the last save's pick when the view opens again", () => {
    const panelState = openState();
    panelState.setSavePreviewProps(ledBatons);
    panelState.closeSaveToLibraryPanel();
    panelState.openSaveToLibraryPanel();
    expect(panelState.savePreviewProps).toBeNull();
  });

  it("is ignored while the view is closed", () => {
    const panelState = createPanelCoordinationState();
    panelState.closeSaveToLibraryPanel();
    panelState.setSavePreviewProps(ledBatons);
    expect(panelState.savePreviewProps).toBeNull();
  });
});
