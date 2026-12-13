import { isConstructWorkbench } from "./construct-workbench";

/**
 * The Create tabs whose Play runs the quick preview in place of the card.
 * Assemble's Complete starts the same preview (assemble-complete-playback.ts),
 * and the full viewer stays one tap away on the Viewer button beside Play.
 * Fuse, Tunnel and Shape own their whole workspace, so a preview left running
 * there would have nowhere to go once the save view closes.
 */
export function playsInWorkspace(tab: string | null | undefined): boolean {
  return isConstructWorkbench(tab) || tab === "generate" || tab === "assemble";
}
