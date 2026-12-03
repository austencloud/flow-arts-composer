import {
  FUSE_STAGE_CHROME_FALLBACK,
  type FuseStageChrome,
} from "../services/fuse-side-by-side";

/**
 * What the result's stage spends on everything but the result: its padding,
 * heading and control row. The stage publishes it once it is on screen and
 * FuseLayout reads it to tell how big the result would be if the paths moved
 * beside it.
 */
export const fuseStageChrome = $state<FuseStageChrome>({
  ...FUSE_STAGE_CHROME_FALLBACK,
});
