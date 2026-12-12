/**
 * The card badge describes what is drawn, not the generation setting that
 * happened to produce it. Keep this deliberately small so the app and both
 * MCP adapters can supply their own motion models.
 *
 * Levels follow packages/domain/src/curriculum/level-constraints.ts. This goes
 * as far as Level 5. The center point (6) and joined grids (7) are not counted
 * yet: a sequence that touches the center keeps its 1 to 3 number.
 */
export type DifficultyTrigger =
  | "none"
  | "turns"
  | "nonRadial"
  | "interradial"
  | "skewed";

export type SequenceLevel = 1 | 2 | 3 | 4 | 5;

export interface DifficultyAnalysis {
  readonly level: SequenceLevel;
  readonly trigger: DifficultyTrigger;
}

export interface DifficultyMotion {
  readonly turns?: number | "fl" | null;
  readonly startOrientation?: string | null;
  readonly endOrientation?: string | null;
}

/**
 * Where the hands go. This package knows nothing about the grid, so callers
 * work these out with `beatUsesSkewedGrid` and `beatTouchesCenter` from render-core.
 */
export interface DifficultyPlaces {
  readonly skewed?: boolean;
  readonly center?: boolean;
}

const INTERRADIAL = new Set(["clockin", "clockout", "counterin", "counterout"]);

export function analyzeDifficultyMotions(
  motions: Iterable<DifficultyMotion | null | undefined>,
  places: DifficultyPlaces = {}
): DifficultyAnalysis {
  let hasTurns = false;
  let hasNonRadial = false;
  let hasInterradial = false;

  for (const motion of motions) {
    if (!motion) continue;
    const orientations = [motion.startOrientation, motion.endOrientation];
    if (orientations.some(isNonRadial)) hasNonRadial = true;
    if (orientations.some(isInterradial) || isQuarterTurn(motion.turns)) {
      hasInterradial = true;
    }
    if (hasMotionTurns(motion)) hasTurns = true;
  }

  if (!places.center) {
    if (places.skewed) return { level: 5, trigger: "skewed" };
    if (hasInterradial) return { level: 4, trigger: "interradial" };
  }
  if (hasNonRadial) return { level: 3, trigger: "nonRadial" };
  return hasTurns
    ? { level: 2, trigger: "turns" }
    : { level: 1, trigger: "none" };
}

export function calculateDifficultyLevelFromMotions(
  motions: Iterable<DifficultyMotion | null | undefined>,
  places?: DifficultyPlaces
): SequenceLevel {
  return analyzeDifficultyMotions(motions, places).level;
}

/** One of the four orientations halfway between in, out, clock and counter. */
export function isInterradial(orientation: string | null | undefined): boolean {
  return INTERRADIAL.has(orientation?.toLowerCase() ?? "");
}

/** 0.25 and 0.75 and so on, never a whole, a half or a float. */
export function isQuarterTurn(
  turns: number | "fl" | null | undefined
): boolean {
  return (
    typeof turns === "number" &&
    Number.isInteger(turns * 4) &&
    !Number.isInteger(turns * 2)
  );
}

function isNonRadial(orientation: string | null | undefined): boolean {
  const normalized = orientation?.toLowerCase();
  return normalized === "clock" || normalized === "counter";
}

function hasMotionTurns(motion: DifficultyMotion): boolean {
  return (
    motion.turns === "fl" ||
    (typeof motion.turns === "number" && motion.turns > 0)
  );
}
