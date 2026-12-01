export type AutumnBootAsset = "environment" | "pondNormals";
export type AutumnBootStatus = "pending" | "ready" | "failed";

export type AutumnBootState = Record<AutumnBootAsset, AutumnBootStatus>;

export const AUTUMN_BOOT_ASSETS: readonly AutumnBootAsset[] = [
  "environment",
  "pondNormals",
];

export function createAutumnBootState(): AutumnBootState {
  return {
    environment: "pending",
    pondNormals: "pending",
  };
}

export function setAutumnBootAsset(
  state: AutumnBootState,
  asset: AutumnBootAsset,
  status: AutumnBootStatus
): AutumnBootState {
  if (state[asset] === status) return state;
  return { ...state, [asset]: status };
}

/**
 * Delivers a synchronous runtime result after the current Svelte effect flush,
 * so a parent boot-ledger reset cannot erase the child status on first mount.
 */
export function scheduleAutumnBootStatus(
  report: (status: AutumnBootStatus) => void,
  status: AutumnBootStatus,
  isCancelled: () => boolean
): void {
  queueMicrotask(() => {
    if (!isCancelled()) report(status);
  });
}

export function getAutumnBootProgress(state: AutumnBootState): number {
  const settled = AUTUMN_BOOT_ASSETS.filter(
    (asset) => state[asset] !== "pending"
  ).length;
  return settled / AUTUMN_BOOT_ASSETS.length;
}

export function isAutumnBootReady(state: AutumnBootState): boolean {
  return (
    state.environment === "ready" && state.pondNormals !== "pending"
  );
}

/** The Blender-built clearing (scripts/build-autumn-clearing.py). */
export const AUTUMN_CLEARING_URL = "/models/autumn/autumn-clearing.glb" as const;

export function getAutumnEnvironmentUrl(retryRequest: number): string {
  const retry = Math.max(0, Math.floor(retryRequest));
  return retry === 0 ? AUTUMN_CLEARING_URL : `${AUTUMN_CLEARING_URL}?retry=${retry}`;
}
