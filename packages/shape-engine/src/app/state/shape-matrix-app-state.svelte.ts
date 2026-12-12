import { applyFilter, buildShapeMatrixAxis } from "@tka/shape-domain";
import {
  matrixFiltersForTurns,
  clampMatrixTurnToLevel,
  matrixTurnsForLevel,
  type MatrixLabelMode,
} from "@tka/shape-domain";
import {
  flowerKey,
  type Flower,
} from "@tka/shape-domain";
import {
  flowerAtTurn,
  semanticVariant,
  type SemanticVariant,
} from "@tka/shape-domain";
import type {
  TurnLevel,
  TurnValue,
} from "#lib/shared/create/services/level-turn-values.js";
import type { ShapeMatrixData } from "../../services/shape-matrix-flowers.js";
import {
  MODE_ORDER,
  type VtgMode,
} from "../../services/shape-matrix-realizations.js";
import type { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
import {
  foldUntraceablePropPair,
  propPairFromLegacy,
  type ShapeMatrixPropHand,
  type ShapeMatrixPropPair,
} from "../../services/prop-pair.js";
import { requestShapeMatrixTransition } from "../../debug/shape-matrix-transition-recorder.js";
import { spinRatioEquals, type SpinRatio } from "@vtg/domain";
import {
  buildTheoryAxis,
  theoryFlowerKey,
  type TheoryFlower,
} from "@tka/shape-domain";
import {
  DEFAULT_THEORY_RATIO,
  THEORY_RATIO_MAX_PART,
  theoryRatioFromParts,
  theoryRatioLabel,
} from "@tka/shape-domain";
import type { ModeRealization } from "../../services/build-mode-realizations.js";
import {
  createShapeEngineMadeTracker,
  SHAPE_STILL_BUILDING,
  type ShapeEngineMade,
  type ShapeEngineMadeSurface,
  type ShapeEngineNow,
} from "../services/shape-engine-made.js";

/** A part of the About modal a reader can be sent straight to. */
export type ShapeMatrixAboutFocus = "levels" | null;

export type ShapeMatrixAppView = "matrix" | "detail";
export type ShapeMatrixSurface = "matrix" | "theory";
export interface ShapeMatrixCompactFocusRequest {
  id: number;
  target: ShapeMatrixAppView;
}
export type ShapeMatrixAxisTarget = "left" | "both" | "right";
/** Which hands the stage plays: both, or one hand of the pair alone. */
export type ShapeMatrixHandsOnStage = "both" | "left" | "right";

export interface ShapeMatrixSelectPairOptions {
  /**
   * False records the selection without moving a compact layout to the
   * detail pane. The host then navigates itself (through the shared-element
   * morph), which needs the clicked tile to be the selection BEFORE the
   * view flips so the morph starts from that tile.
   */
  navigate?: boolean;
}

export interface ShapeMatrixSurpriseOptions {
  /** Let the shell defer compact navigation until its shared-element handoff. */
  navigate?: boolean;
}

export interface ShapeMatrixSetTurnOptions {
  /**
   * Keep the compact layout on the detail pane after a turn or level edit.
   * The matrix ribbon returns to the matrix (existing navigation); the detail
   * pane's own popover stays put so the animator restages under the user's
   * eyes.
   */
  stayOnDetail?: boolean;
}

export interface ShapeMatrixAppSnapshot {
  surface: ShapeMatrixSurface;
  /** Theory rows: the blue hand's prop-to-hand ratio. */
  theoryLeftRatio: SpinRatio;
  /** Theory columns: the red hand's prop-to-hand ratio. */
  theoryRightRatio: SpinRatio;
  /** When true, either ratio editor moves both axes together. */
  theoryRatiosLinked?: boolean;
  /**
   * The timing-and-direction pairing on the Theory surface, named by the same
   * six VTG modes (and the same six elements) a Matrix realization carries.
   */
  theoryMode: VtgMode;
  theoryPair: { left: TheoryFlower; right: TheoryFlower } | null;
  /**
   * The Theory surface's own solo: one ratio from its header, played by its
   * own prop alone. Optional because saved snapshots predate it; absent is
   * the pair.
   */
  theorySolo?: "left" | "right" | null;
  level: TurnLevel;
  leftTurn: TurnValue;
  rightTurn: TurnValue;
  activeAxis: ShapeMatrixAxisTarget;
  labelMode: MatrixLabelMode;
  leftPropType: PropType;
  rightPropType: PropType;
  /**
   * Snapshots saved before the pair existed carry one prop. It is read into
   * both hands and never written again.
   */
  propType?: PropType;
  pair: { left: Flower; right: Flower } | null;
  mode: VtgMode | null;
  propMode: VtgMode | null;
  /**
   * The one hand on stage, when a row or column header was chosen instead of
   * a cell: that axis item alone, played by its own prop. Null is the pair.
   */
  solo: "left" | "right" | null;
}

export interface ShapeMatrixAppPersistence {
  restore: () => ShapeMatrixAppSnapshot | null;
  persist: (state: ShapeMatrixAppSnapshot) => void;
  /**
   * The address that would restore this snapshot, for sharing. The host owns
   * the route, so only a host that persists to one can answer; an embedded
   * host without a route leaves it out and the app offers no link.
   */
  link?: (state: ShapeMatrixAppSnapshot) => string;
}

/**
 * A host that owns the prop pair elsewhere (the Create module's Shape tab
 * mirrors settings). The engine adopts what the source says and reports its
 * own picks back; the standalone route passes none and keeps the pair in its
 * URL.
 */
export interface ShapeMatrixPropSource {
  readonly left: PropType;
  readonly right: PropType;
  readonly catDog: boolean;
  set(pair: { left: PropType; right: PropType; catDog: boolean }): void;
}

interface ShapeMatrixAppDependencies {
  loadMatrix: (props: ShapeMatrixPropPair) => Promise<ShapeMatrixData>;
  syncState: (state: ShapeMatrixAppSnapshot) => void;
  link?: (state: ShapeMatrixAppSnapshot) => string;
  /**
   * A pick made inside the engine (a prop, or the cat dog chip), for a host
   * that mirrors the pair somewhere else. Adopted pairs never come back out,
   * and a superseded load never fires this at all.
   */
  onPropPairChange?: (pair: ShapeMatrixPropPair, catDog: boolean) => void;
  /**
   * A shape the visitor's own choice produced, once the choice has settled.
   * Never for what opening or restoring shows. Absent, nothing is counted.
   */
  onMade?: (made: ShapeEngineMade) => void;
}

const LEVEL_LANDING_TURN: Record<TurnLevel, TurnValue> = {
  1: 0,
  2: 1,
  3: 0.5,
  4: 0.25,
};

/**
 * Carry a selection across a ratio change instead of dropping it.
 *
 * The user picked prospin-out in the top-left corner; changing the ratio is a
 * request to see THAT variant at the new ratio, the same way the Matrix keeps
 * a cell's style and orientation when its turn value moves. The endpoints have
 * fewer variants, so the axis is asked what actually survives.
 */
function theoryFlowerAt(
  ratio: SpinRatio,
  remembered: TheoryFlower | null
): TheoryFlower {
  const axis = buildTheoryAxis(ratio);
  const match = remembered
    ? axis.find(
        (candidate) =>
          candidate.style === remembered.style &&
          candidate.ori === remembered.ori
      )
    : undefined;
  return match ?? (axis[0] as TheoryFlower);
}

function supportsTimedPropRelationship(
  pair: { left: Flower; right: Flower } | null
): boolean {
  return (
    pair !== null &&
    pair.left.turns !== "fl" &&
    pair.right.turns !== "fl" &&
    pair.left.turns === pair.right.turns
  );
}

function randomPairFromAxes<T>(
  rows: readonly T[],
  columns: readonly T[],
  current: { left: T; right: T } | null,
  keyOf: (value: T) => string,
  random: () => number
): { left: T; right: T } | null {
  const pairs = rows.flatMap((left) =>
    columns.map((right) => ({ left, right }))
  );
  if (pairs.length === 0) return null;

  const pairKey = ({ left, right }: { left: T; right: T }) =>
    `${keyOf(left)}|${keyOf(right)}`;
  const currentKey = current ? pairKey(current) : null;
  const choices =
    pairs.length > 1
      ? pairs.filter((candidate) => pairKey(candidate) !== currentKey)
      : pairs;
  const unit = Math.min(0.999999, Math.max(0, random()));
  return choices[Math.floor(unit * choices.length)] ?? null;
}

function randomItem<T>(items: readonly T[], random: () => number): T | null {
  if (items.length === 0) return null;
  const unit = Math.min(0.999999, Math.max(0, random()));
  return items[Math.floor(unit * items.length)] ?? null;
}

/**
 * Random theory grids should sample the ratios the playground can actually
 * display, not over-weight reducible spellings such as 2:4 and 3:6.
 */
const THEORY_RANDOM_RATIOS = (() => {
  const unique = new Map<string, SpinRatio>();
  for (
    let handCycles = 0;
    handCycles <= THEORY_RATIO_MAX_PART;
    handCycles += 1
  ) {
    for (
      let propRotations = 0;
      propRotations <= THEORY_RATIO_MAX_PART;
      propRotations += 1
    ) {
      const ratio = theoryRatioFromParts(propRotations, handCycles);
      // A stationary hand intentionally collapses to one axis entry. The
      // playground still accepts it when typed, but a "new 4×4" roll should
      // only choose ratios that keep four distinct row/column choices.
      if (!ratio || buildTheoryAxis(ratio).length !== 4) continue;
      unique.set(`${ratio.propRotations}:${ratio.handCycles}`, ratio);
    }
  }
  return [...unique.values()];
})();

/** The axis the grid lays out with before the paths load. */
const PRELOAD_AXIS = buildShapeMatrixAxis();

export function createShapeMatrixAppState(
  dependencies: ShapeMatrixAppDependencies,
  initial: ShapeMatrixAppSnapshot,
  initialCompact: boolean
) {
  let surface = $state<ShapeMatrixSurface>(initial.surface);
  let theoryLeftRatio = $state(
    theoryRatioFromParts(
      initial.theoryLeftRatio.propRotations,
      initial.theoryLeftRatio.handCycles
    ) ?? DEFAULT_THEORY_RATIO
  );
  let theoryRightRatio = $state(
    theoryRatioFromParts(
      initial.theoryRightRatio.propRotations,
      initial.theoryRightRatio.handCycles
    ) ?? DEFAULT_THEORY_RATIO
  );
  let theoryRatiosLinked = $state(
    Boolean(initial.theoryRatiosLinked) &&
      spinRatioEquals(theoryLeftRatio, theoryRightRatio)
  );
  let theoryMode = $state<VtgMode>(initial.theoryMode);
  let theoryPair = $state(initial.theoryPair);
  /* The Theory surface keeps its own solo, as it keeps its own pair: the two
     grids are two selections, and leaving one for the other does not change
     what the other was showing. */
  let theorySoloHand = $state<"left" | "right" | null>(
    initial.theoryPair ? (initial.theorySolo ?? null) : null
  );
  let level = $state(initial.level);
  let leftTurn = $state<TurnValue>(
    clampMatrixTurnToLevel(initial.leftTurn, initial.level)
  );
  let rightTurn = $state<TurnValue>(
    clampMatrixTurnToLevel(initial.rightTurn, initial.level)
  );
  let activeAxis = $state<ShapeMatrixAxisTarget>(initial.activeAxis);
  let labelMode = $state(initial.labelMode);
  const initialPair = propPairFromLegacy(initial);
  let leftPropType = $state(initialPair.left);
  let rightPropType = $state(initialPair.right);
  /** Whether the hand segments show; starts on when the restored pair differs. */
  let catDog = $state(initialPair.left !== initialPair.right);
  /** The hand the picker addresses while cat dog is on. */
  let propHand = $state<ShapeMatrixPropHand>("left");
  /* A load is a request for one pair; a later request supersedes it. */
  let loadToken = 0;
  /**
   * The pair the most recent load was asked for, updated the instant that
   * load is requested rather than when it resolves. A no-op check compares
   * against this, not against `leftPropType`/`rightPropType`, so a re-pick
   * made while an earlier one is still in flight is judged against what was
   * just asked for and never against a value that has not landed yet.
   */
  let requestedPropPair: ShapeMatrixPropPair = {
    left: initialPair.left,
    right: initialPair.right,
  };
  let selectedPair = $state(initial.pair);
  let rememberedVariants = $state<{
    left: SemanticVariant;
    right: SemanticVariant;
  }>({
    left: initial.pair ? semanticVariant(initial.pair.left) : 0,
    right: initial.pair ? semanticVariant(initial.pair.right) : 2,
  });
  /* A header choice, not a cell: one hand is on stage and the other is not
     drawn. The pair underneath is still whole — a realization needs both
     hands, and every legal one traces this hand's own flower — so soloing is
     a matter of what is shown, never of what is solved. */
  let soloHand = $state<"left" | "right" | null>(
    initial.pair ? initial.solo : null
  );
  let selectedMode = $state<VtgMode | null>(
    initial.pair ? (initial.mode ?? MODE_ORDER[0] ?? null) : null
  );
  let selectedPropMode = $state<VtgMode | null>(
    supportsTimedPropRelationship(initial.pair) ? initial.propMode : null
  );
  let data = $state<ShapeMatrixData | null>(null);
  let loading = $state(false);
  let loadError = $state<string | null>(null);
  let compact = $state(initialCompact);
  let shortPhone = $state(false);
  let sideways = $state(false);
  let activeView = $state<ShapeMatrixAppView>(
    initialCompact && initial.pair ? "detail" : "matrix"
  );
  let compactFocusRequest = $state<ShapeMatrixCompactFocusRequest | null>(null);
  let aboutOpen = $state(false);
  /* Which part of About the reader asked for. The modal scrolls to it on
     open; null is the top, which is what the header's own About button
     wants. */
  let aboutFocus = $state<ShapeMatrixAboutFocus>(null);
  let propPickerOpen = $state(false);
  let mandalaHandoff = $state(false);
  /**
   * Bumped once per Surprise roll. The panes key their reveal choreography on
   * it, so the animation belongs to the roll and never to an ordinary edit.
   */
  let revealToken = $state(0);
  /**
   * The sequence the Levels stage plays, as the drill reports it: what a
   * visitor's Levels pick made once it has built. Only the count reads it.
   */
  let shownRealization: ModeRealization | null = null;

  const availableTurns = $derived(matrixTurnsForLevel(level));
  const theoryRowAxis = $derived(buildTheoryAxis(theoryLeftRatio));
  const theoryColAxis = $derived(buildTheoryAxis(theoryRightRatio));
  const filters = $derived(matrixFiltersForTurns(leftTurn, rightTurn));
  /* The axis is pure, so the grid's real headers and tiles are laid out from
     the first frame (the server's included) and the flowers draw into them
     when the paths arrive. */
  const rowAxis = $derived(
    applyFilter(data?.axis ?? PRELOAD_AXIS, filters.left, false)
  );
  const colAxis = $derived(
    applyFilter(data?.axis ?? PRELOAD_AXIS, filters.right, false)
  );

  /**
   * Resolves true only when this call's pair is the one that landed: this
   * token was still current when the fetch came back, and it came back
   * clean. False covers both a superseded request and a failed one, so a
   * caller can treat "not the winner" as a single case.
   *
   * `nextPair` is the user's raw choice and stays raw everywhere in this
   * state -- `requestedPropPair`, `leftPropType`/`rightPropType`, and every
   * announcement to the host all carry exactly what was asked for. Folding
   * happens once, right here, only for the value handed to `loadMatrix`: a
   * prop the engine cannot trace a path for (a bare hand, a single contact
   * ball) draws as staff instead of leaving the matrix stuck on its error
   * state, while the raw pick is never overwritten in state or echoed back
   * into settings as staff.
   */
  async function load(
    nextPair: ShapeMatrixPropPair = { left: leftPropType, right: rightPropType }
  ): Promise<boolean> {
    const token = ++loadToken;
    requestedPropPair = nextPair;
    loading = true;
    loadError = null;
    try {
      const nextData = await dependencies.loadMatrix(
        foldUntraceablePropPair(nextPair)
      );
      if (token !== loadToken) return false;
      data = nextData;
      leftPropType = nextPair.left;
      rightPropType = nextPair.right;
      return true;
    } catch (error) {
      if (token !== loadToken) return false;
      // The failed pair never became real, so the "most recently requested"
      // pointer falls back to what is actually on screen. Left stale at the
      // failed target, a re-pick of that same target would read as a no-op,
      // and a mixed pair's cat dog fold would judge itself against a hand
      // that never landed.
      requestedPropPair = { left: leftPropType, right: rightPropType };
      loadError = error instanceof Error ? error.message : String(error);
      return false;
    } finally {
      if (token === loadToken) loading = false;
    }
  }

  function updateSelectedPairTurns(
    nextLeftTurn: TurnValue,
    nextRightTurn: TurnValue
  ): void {
    if (!selectedPair) return;
    selectedPair = {
      left: flowerAtTurn(nextLeftTurn, rememberedVariants.left),
      right: flowerAtTurn(nextRightTurn, rememberedVariants.right),
    };
  }

  function setLevel(
    nextLevel: TurnLevel,
    options: ShapeMatrixSetTurnOptions = {}
  ): void {
    if (level === nextLevel) return;
    level = nextLevel;

    const landingTurn = LEVEL_LANDING_TURN[level];
    // A higher level should change the picture, not merely add quiet options
    // around the current Level 1 matrix. Move the edited axis into the new
    // vocabulary while preserving the other axis whenever it remains legal.
    const nextLeftTurn =
      activeAxis === "right"
        ? clampMatrixTurnToLevel(leftTurn, level)
        : landingTurn;
    const nextRightTurn =
      activeAxis === "left"
        ? clampMatrixTurnToLevel(rightTurn, level)
        : landingTurn;
    if (
      selectedPair &&
      (nextLeftTurn !== leftTurn || nextRightTurn !== rightTurn)
    ) {
      requestShapeMatrixTransition(
        `level:${level}:${String(nextLeftTurn)}:${String(nextRightTurn)}`
      );
    }
    updateSelectedPairTurns(nextLeftTurn, nextRightTurn);
    if (nextLeftTurn === "fl" || nextLeftTurn !== nextRightTurn) {
      selectedPropMode = null;
    }
    leftTurn = nextLeftTurn;
    rightTurn = nextRightTurn;
    if (compact && !options.stayOnDetail) activeView = "matrix";
    syncState();
  }

  function commitTurns(
    nextLeftTurn: TurnValue,
    nextRightTurn: TurnValue,
    transitionLabel: string,
    options: ShapeMatrixSetTurnOptions
  ): void {
    if (selectedPair) {
      rememberedVariants = {
        left: semanticVariant(selectedPair.left),
        right: semanticVariant(selectedPair.right),
      };
    }
    if (nextLeftTurn === leftTurn && nextRightTurn === rightTurn) return;

    if (selectedPair) {
      requestShapeMatrixTransition(
        `turn:${transitionLabel}:${String(nextLeftTurn)}:${String(nextRightTurn)}`
      );
    }
    updateSelectedPairTurns(nextLeftTurn, nextRightTurn);
    if (nextLeftTurn === "fl" || nextLeftTurn !== nextRightTurn) {
      selectedPropMode = null;
    }
    leftTurn = nextLeftTurn;
    rightTurn = nextRightTurn;
    if (compact && !options.stayOnDetail) activeView = "matrix";
    syncState();
  }

  /** Edit the axis the Apply-to target names (kept for restored links). */
  function setTurn(
    nextTurn: TurnValue,
    options: ShapeMatrixSetTurnOptions = {}
  ): void {
    if (!availableTurns.includes(nextTurn)) return;
    commitTurns(
      activeAxis === "right" ? leftTurn : nextTurn,
      activeAxis === "left" ? rightTurn : nextTurn,
      activeAxis,
      options
    );
  }

  /**
   * Edit one named axis directly. The recipe bar above the grid gives rows
   * and columns their own stepper, so no Apply-to mode stands between the
   * user and the axis they mean.
   */
  function setTurnFor(
    hand: "left" | "right",
    nextTurn: TurnValue,
    options: ShapeMatrixSetTurnOptions = {}
  ): void {
    if (!availableTurns.includes(nextTurn)) return;
    commitTurns(
      hand === "left" ? nextTurn : leftTurn,
      hand === "right" ? nextTurn : rightTurn,
      hand,
      options
    );
  }

  function setActiveAxis(nextAxis: ShapeMatrixAxisTarget): void {
    if (activeAxis === nextAxis) return;
    activeAxis = nextAxis;
    syncState();
  }

  function setLabelMode(nextMode: MatrixLabelMode): void {
    if (labelMode === nextMode) return;
    labelMode = nextMode;
    syncState();
  }

  function setSurface(nextSurface: ShapeMatrixSurface): void {
    if (surface === nextSurface) return;
    surface = nextSurface;
    settleCompactView();
    syncState();
  }

  /** Whether the current surface has a chosen cell for the detail view to play. */
  function surfaceHasPair(): boolean {
    return Boolean(surface === "theory" ? theoryPair : selectedPair);
  }

  /**
   * A compact host's detail view is the animation of the current surface's
   * chosen cell. Each surface keeps its own pair while the view is shared, so
   * switching surface (or restoring a snapshot) can leave the detail view up
   * with nothing chosen behind it: an empty stage whose only way out is a back
   * arrow. With no pair to play, the grid is the screen with something to do.
   * Focus stays where it is: the surface control that was just used.
   */
  function settleCompactView(): void {
    if (compact && activeView === "detail" && !surfaceHasPair()) {
      activeView = "matrix";
    }
  }

  function applyTheoryRatios(nextLeft: SpinRatio, nextRight: SpinRatio): void {
    const moved =
      !spinRatioEquals(nextLeft, theoryLeftRatio) ||
      !spinRatioEquals(nextRight, theoryRightRatio);
    if (!moved) return;
    theoryLeftRatio = nextLeft;
    theoryRightRatio = nextRight;
    if (theoryPair) {
      theoryPair = {
        left: theoryFlowerAt(nextLeft, theoryPair.left),
        right: theoryFlowerAt(nextRight, theoryPair.right),
      };
    }
  }

  /** One named axis, for the live tuners that edit a specific hand. */
  function setTheoryRatioFor(
    hand: "left" | "right",
    nextRatio: SpinRatio
  ): void {
    const allowed = theoryRatioFromParts(
      nextRatio.propRotations,
      nextRatio.handCycles
    );
    if (!allowed) return;
    if (theoryRatiosLinked) {
      applyTheoryRatios(allowed, allowed);
      syncState();
      return;
    }
    applyTheoryRatios(
      hand === "left" ? allowed : theoryLeftRatio,
      hand === "right" ? allowed : theoryRightRatio
    );
    syncState();
  }

  function linkTheoryRatios(source: "left" | "right"): void {
    const kept = source === "left" ? theoryLeftRatio : theoryRightRatio;
    theoryRatiosLinked = true;
    applyTheoryRatios(kept, kept);
    syncState();
  }

  function unlinkTheoryRatios(): void {
    if (!theoryRatiosLinked) return;
    theoryRatiosLinked = false;
    syncState();
  }

  /** Two visible editors commit together when one ratio is copied across. */
  function setTheoryRatios(
    nextLeftRatio: SpinRatio,
    nextRightRatio: SpinRatio
  ): void {
    const allowedLeft = theoryRatioFromParts(
      nextLeftRatio.propRotations,
      nextLeftRatio.handCycles
    );
    const allowedRight = theoryRatioFromParts(
      nextRightRatio.propRotations,
      nextRightRatio.handCycles
    );
    if (!allowedLeft || !allowedRight) return;
    if (theoryRatiosLinked && !spinRatioEquals(allowedLeft, allowedRight)) {
      theoryRatiosLinked = false;
    }
    applyTheoryRatios(allowedLeft, allowedRight);
    syncState();
  }

  function setTheoryMode(nextMode: VtgMode): void {
    if (theoryMode === nextMode) return;
    theoryMode = nextMode;
    syncState();
  }

  function selectTheoryPair(
    pair: { left: TheoryFlower; right: TheoryFlower },
    options: ShapeMatrixSelectPairOptions = {}
  ): void {
    // A cell is both hands; choosing one leaves any solo behind.
    theorySoloHand = null;
    theoryPair = pair;
    if (compact && options.navigate !== false) {
      activeView = "detail";
      requestCompactFocus("detail");
    }
    syncState();
  }

  /**
   * One ratio alone, from its own header: the Theory surface's answer to the
   * Matrix's header solo. The other hand keeps whatever it was set to (its
   * axis's first flower otherwise), so the pair underneath stays whole and a
   * cell picked afterwards resumes with both hands.
   */
  function selectTheorySolo(
    hand: "left" | "right",
    flower: TheoryFlower,
    options: ShapeMatrixSelectPairOptions = {}
  ): void {
    const pair =
      hand === "left"
        ? {
            left: flower,
            right: theoryPair?.right ?? theoryFlowerAt(theoryRightRatio, null),
          }
        : {
            left: theoryPair?.left ?? theoryFlowerAt(theoryLeftRatio, null),
            right: flower,
          };
    selectTheoryPair(pair, options);
    theorySoloHand = hand;
    syncState();
  }

  /**
   * The stage's Both / Left / Right switch on Ratios. Left and Right are the
   * two hands of the pair already on stage, so the switch only changes what
   * plays, never what either hand does, and never leaves the stage.
   */
  function showTheoryHands(hands: ShapeMatrixHandsOnStage): void {
    if (!theoryPair) return;
    if (hands === "both") selectTheoryPair(theoryPair, { navigate: false });
    else selectTheorySolo(hands, theoryPair[hands], { navigate: false });
  }

  /**
   * Roll the whole experience in one state transition: a new 4×4, one of its
   * crossings, and one hand relationship for the resulting animation.
   */
  function surpriseMe(
    random: () => number = Math.random,
    options: ShapeMatrixSurpriseOptions = {}
  ): void {
    if (surface === "theory") {
      const nextLeft = randomItem(THEORY_RANDOM_RATIOS, random);
      const nextRight = randomItem(THEORY_RANDOM_RATIOS, random);
      if (!nextLeft || !nextRight) return;

      // A surprise always opens a different grid. Advance one axis if the two
      // independent rolls happened to reproduce the current pair exactly.
      let resolvedLeft = nextLeft;
      if (
        spinRatioEquals(nextLeft, theoryLeftRatio) &&
        spinRatioEquals(nextRight, theoryRightRatio)
      ) {
        const currentIndex = THEORY_RANDOM_RATIOS.indexOf(nextLeft);
        resolvedLeft =
          THEORY_RANDOM_RATIOS[
            (currentIndex + 1) % THEORY_RANDOM_RATIOS.length
          ] ?? nextLeft;
      }

      const nextRows = buildTheoryAxis(resolvedLeft);
      const nextColumns = buildTheoryAxis(nextRight);
      const nextPair = randomPairFromAxes(
        nextRows,
        nextColumns,
        null,
        theoryFlowerKey,
        random
      );
      const nextMode = randomItem(MODE_ORDER, random);
      if (!nextPair || !nextMode) return;

      theoryLeftRatio = resolvedLeft;
      theoryRightRatio = nextRight;
      theoryRatiosLinked = false;
      theoryPair = nextPair;
      theorySoloHand = null;
      theoryMode = nextMode;
    } else {
      if (!data) return;
      const turnPairs = availableTurns.flatMap((nextLeftTurn) =>
        availableTurns.map((nextRightTurn) => ({
          left: nextLeftTurn,
          right: nextRightTurn,
        }))
      );
      const differentTurnPairs = turnPairs.filter(
        (turns) => turns.left !== leftTurn || turns.right !== rightTurn
      );
      const nextTurns = randomItem(
        differentTurnPairs.length > 0 ? differentTurnPairs : turnPairs,
        random
      );
      if (!nextTurns) return;

      const nextFilters = matrixFiltersForTurns(
        nextTurns.left,
        nextTurns.right
      );
      const nextRows = applyFilter(data.axis, nextFilters.left, false);
      const nextColumns = applyFilter(data.axis, nextFilters.right, false);
      const nextPair = randomPairFromAxes(
        nextRows,
        nextColumns,
        null,
        flowerKey,
        random
      );
      const nextMode = randomItem(MODE_ORDER, random);
      if (!nextPair || !nextMode) return;

      if (selectedPair) {
        requestShapeMatrixTransition(
          `surprise:${String(nextTurns.left)}:${String(nextTurns.right)}`
        );
      }
      leftTurn = nextTurns.left;
      rightTurn = nextTurns.right;
      selectedPair = nextPair;
      rememberedVariants = {
        left: semanticVariant(nextPair.left),
        right: semanticVariant(nextPair.right),
      };
      selectedMode = nextMode;
      // The hand relationship is the roll; let the drill resolve its matching
      // prop relationship instead of carrying a stale explicit choice across.
      selectedPropMode = null;
    }

    revealToken += 1;
    if (compact && options.navigate !== false) {
      activeView = "detail";
      requestCompactFocus("detail");
    }
    syncState();
  }

  /*
   * The picker stays open. It sits beside the animation rather than over it,
   * so a choice is meant to be watched: pick a prop, see the shape traced by
   * it, pick the next one. Closing is its own action.
   */
  async function setPropType(
    prop: PropType,
    hand: ShapeMatrixPropHand | "both" = catDog ? propHand : "both"
  ): Promise<void> {
    const next = {
      left: hand === "right" ? requestedPropPair.left : prop,
      right: hand === "left" ? requestedPropPair.right : prop,
    };
    if (
      next.left === requestedPropPair.left &&
      next.right === requestedPropPair.right
    )
      return;
    if (!(await load(next))) return;
    syncState();
    dependencies.onPropPairChange?.(
      { left: leftPropType, right: rightPropType },
      catDog
    );
  }

  function setPropHand(hand: ShapeMatrixPropHand): void {
    propHand = hand;
  }

  /**
   * Leaving cat dog folds the right hand onto the left, the same collapse
   * Settings performs; entering it changes nothing until a hand is picked.
   */
  async function toggleCatDog(): Promise<void> {
    if (catDog && requestedPropPair.right !== requestedPropPair.left) {
      const target = requestedPropPair.left;
      if (!(await load({ left: target, right: target }))) return;
      syncState();
    }
    catDog = !catDog;
    if (!catDog) propHand = "left";
    dependencies.onPropPairChange?.(
      { left: leftPropType, right: rightPropType },
      catDog
    );
  }

  /**
   * The host's pair, taken as the truth: recorded at once, reloaded when the
   * matrix is already up, and never synced or announced back to the host.
   *
   * Checked against `requestedPropPair` and the live `catDog`, not against
   * the committed `leftPropType`/`rightPropType`: a pick in flight has
   * already moved the requested target away from what is on screen, and
   * comparing against the still-landed pair would read a settings change
   * that happens to match it as a no-op, dropping it. Adopting instead
   * bumps the load token, so the pick's own in-flight load resolves
   * superseded and never overwrites what settings just asked for.
   *
   * The incoming pair is stored and compared exactly as settings gave it:
   * this is the value `load()` echoes back through `onPropPairChange`, so
   * settings must see its own value again, never a folded stand-in. A prop
   * the engine cannot trace a path for (a bare hand, a single contact ball)
   * is only folded to staff where `load()` hands the pair to `loadMatrix`,
   * which is what keeps the matrix drawing without touching the saved
   * choice.
   */
  function adoptPropPair(pair: ShapeMatrixPropPair, nextCatDog: boolean): void {
    if (
      pair.left === requestedPropPair.left &&
      pair.right === requestedPropPair.right &&
      nextCatDog === catDog
    )
      return;
    catDog = nextCatDog;
    if (!nextCatDog) propHand = "left";
    leftPropType = pair.left;
    rightPropType = pair.right;
    requestedPropPair = pair;
    if (data || loading) void load();
  }

  /**
   * The host that owns this state is going away (the Shape tab unmounts).
   * Bumps the load token so any load already in flight -- a pick's own, or
   * one an adopt fired in the background -- resolves as superseded instead
   * of writing a dead instance's pair into state or settings once it lands,
   * and clears `loading` so nothing keeps reading it as still in progress.
   */
  function dispose(): void {
    loadToken += 1;
    loading = false;
    made?.dispose();
  }

  /** What each surface shows now, for the count of what visitors make. */
  function shownOn(on: ShapeEngineMadeSurface): ShapeEngineNow {
    if (on === "ratios") {
      if (!theoryPair) return null;
      return {
        key: [
          theoryFlowerKey(theoryPair.left),
          theoryFlowerKey(theoryPair.right),
          theoryMode,
          theorySoloHand ?? "both",
        ].join("|"),
        made: {
          mode: "ratios",
          leftRatio: theoryRatioLabel(theoryLeftRatio),
          rightRatio: theoryRatioLabel(theoryRightRatio),
          relationship: theoryMode,
        },
      };
    }
    if (!selectedPair) return null;
    const realization = shownRealization;
    if (!realization) return SHAPE_STILL_BUILDING;
    return {
      key: `${realization.seq.id}|${realization.propMode ?? "auto"}`,
      made: {
        mode: "levels",
        level,
        relationship: realization.mode,
        word: realization.word,
        sequenceId: realization.seq.id,
        sequenceLength: realization.seq.steps.length,
      },
    };
  }

  const made = dependencies.onMade
    ? createShapeEngineMadeTracker(dependencies.onMade, shownOn)
    : null;

  /**
   * One of the visitor's own choices that can change a surface's shape. Only
   * the actions handed out below are wrapped, so a restore, or one action
   * calling another, is never taken for a choice.
   */
  function chosen<Args extends unknown[], Result>(
    on: ShapeEngineMadeSurface | (() => ShapeEngineMadeSurface),
    act: (...args: Args) => Result
  ): (...args: Args) => Result {
    return (...args) => {
      made?.chose(typeof on === "function" ? on() : on);
      return act(...args);
    };
  }

  /** The drill's report of the sequence the Levels stage now plays. */
  function showRealization(realization: ModeRealization | null): void {
    shownRealization = realization;
    made?.changed();
  }

  function restoreState(
    snapshot: ShapeMatrixAppSnapshot,
    options: { keepPropPair?: boolean } = {}
  ): void {
    // A restore is a fresh state, not a continuation of whatever was in
    // flight before it. Bumping the token makes any pending load's own
    // check fail when it lands, so it can never overwrite what is restored
    // here; clearing loading and the error is what stops that dropped load
    // from leaving the banner stuck on. A load was in flight for a reason,
    // though, so once the restored pair is in place the state asks again.
    const cancelled = loading;
    loadToken += 1;
    loading = false;
    loadError = null;
    surface = snapshot.surface ?? "matrix";
    level = snapshot.level;
    const restoredLeftRatio = snapshot.theoryLeftRatio ?? DEFAULT_THEORY_RATIO;
    const restoredRightRatio =
      snapshot.theoryRightRatio ?? DEFAULT_THEORY_RATIO;
    theoryLeftRatio =
      theoryRatioFromParts(
        restoredLeftRatio.propRotations,
        restoredLeftRatio.handCycles
      ) ?? DEFAULT_THEORY_RATIO;
    theoryRightRatio =
      theoryRatioFromParts(
        restoredRightRatio.propRotations,
        restoredRightRatio.handCycles
      ) ?? DEFAULT_THEORY_RATIO;
    theoryRatiosLinked =
      Boolean(snapshot.theoryRatiosLinked) &&
      spinRatioEquals(theoryLeftRatio, theoryRightRatio);
    theoryMode = snapshot.theoryMode ?? "SS";
    theoryPair = snapshot.theoryPair
      ? {
          left: theoryFlowerAt(theoryLeftRatio, snapshot.theoryPair.left),
          right: theoryFlowerAt(theoryRightRatio, snapshot.theoryPair.right),
        }
      : null;
    theorySoloHand = theoryPair ? (snapshot.theorySolo ?? null) : null;
    leftTurn = clampMatrixTurnToLevel(snapshot.leftTurn, snapshot.level);
    rightTurn = clampMatrixTurnToLevel(snapshot.rightTurn, snapshot.level);
    activeAxis = snapshot.activeAxis;
    labelMode = snapshot.labelMode;
    if (!options.keepPropPair) {
      const pair = propPairFromLegacy(snapshot);
      leftPropType = pair.left;
      rightPropType = pair.right;
      catDog = pair.left !== pair.right;
      propHand = "left";
    }
    requestedPropPair = { left: leftPropType, right: rightPropType };
    if (snapshot.pair) {
      rememberedVariants = {
        left: semanticVariant(snapshot.pair.left),
        right: semanticVariant(snapshot.pair.right),
      };
    }
    selectedPair = snapshot.pair
      ? {
          left: flowerAtTurn(leftTurn, rememberedVariants.left),
          right: flowerAtTurn(rightTurn, rememberedVariants.right),
        }
      : null;
    selectedMode = selectedPair
      ? (snapshot.mode ?? MODE_ORDER[0] ?? null)
      : null;
    selectedPropMode = supportsTimedPropRelationship(selectedPair)
      ? snapshot.propMode
      : null;
    soloHand = selectedPair ? snapshot.solo : null;
    settleCompactView();
    if (cancelled) void load();
  }

  function selectPair(
    pair: { left: Flower; right: Flower },
    options: ShapeMatrixSelectPairOptions = {}
  ): void {
    // A cell is both hands; choosing one leaves any solo behind.
    soloHand = null;
    selectedPair = pair;
    rememberedVariants = {
      left: semanticVariant(pair.left),
      right: semanticVariant(pair.right),
    };
    selectedMode ??= MODE_ORDER[0] ?? null;
    if (!supportsTimedPropRelationship(pair)) selectedPropMode = null;
    if (compact && options.navigate !== false) {
      activeView = "detail";
      requestCompactFocus("detail");
    }
    syncState();
  }

  /**
   * One axis item alone, from its own header. The other hand keeps whatever
   * it was already set to (its turn value decides it otherwise), so the pair
   * stays solvable and returning to a cell resumes where it left off.
   */
  function selectSolo(
    hand: "left" | "right",
    flower: Flower,
    options: ShapeMatrixSelectPairOptions = {}
  ): void {
    const pair =
      hand === "left"
        ? {
            left: flower,
            right:
              selectedPair?.right ??
              flowerAtTurn(rightTurn, rememberedVariants.right),
          }
        : {
            left:
              selectedPair?.left ??
              flowerAtTurn(leftTurn, rememberedVariants.left),
            right: flower,
          };
    selectPair(pair, options);
    soloHand = hand;
    syncState();
  }

  /** The same switch on Levels. */
  function showHands(hands: ShapeMatrixHandsOnStage): void {
    if (!selectedPair) return;
    if (hands === "both") selectPair(selectedPair, { navigate: false });
    else selectSolo(hands, selectedPair[hands], { navigate: false });
  }

  function setMode(mode: VtgMode | null): void {
    selectedMode = selectedPair
      ? (mode ?? selectedMode ?? MODE_ORDER[0] ?? null)
      : null;
    syncState();
  }

  function setPropMode(mode: VtgMode | null): void {
    selectedPropMode = supportsTimedPropRelationship(selectedPair)
      ? mode
      : null;
    syncState();
  }

  function showMatrix(): void {
    activeView = "matrix";
    if (compact) requestCompactFocus("matrix");
  }
  function showDetail(): void {
    if (surfaceHasPair()) {
      activeView = "detail";
      if (compact) requestCompactFocus("detail");
    }
  }
  function requestCompactFocus(target: ShapeMatrixAppView): void {
    compactFocusRequest = {
      id: (compactFocusRequest?.id ?? 0) + 1,
      target,
    };
  }
  function setCompact(nextCompact: boolean): void {
    if (compact === nextCompact) return;
    compact = nextCompact;
    if (compact) {
      activeView = surfaceHasPair() ? "detail" : "matrix";
    }
  }
  function setShortPhone(next: boolean): void {
    shortPhone = next;
  }
  function setSideways(next: boolean): void {
    sideways = next;
  }
  function openAbout(focus: ShapeMatrixAboutFocus = null): void {
    aboutFocus = focus;
    aboutOpen = true;
  }
  function closeAbout(): void {
    aboutOpen = false;
    aboutFocus = null;
  }
  /**
   * One entry point. The Props pill under the animation opens the catalogue
   * over the grid pane (a sheet on compact hosts) and shows pressed until it
   * closes. The pill, the catalogue's close button, Escape and a click
   * elsewhere in the app all put it away.
   */
  function togglePropPicker(): void {
    propPickerOpen = !propPickerOpen;
  }
  /** The catalogue's own exits: close button, Escape, click-away, sheet. */
  function closePropPicker(): void {
    propPickerOpen = false;
  }
  /** A tile-to-hero shared-element transition is capturing or animating. */
  function beginMandalaHandoff(): void {
    mandalaHandoff = true;
  }
  function endMandalaHandoff(): void {
    mandalaHandoff = false;
  }

  function snapshot(): ShapeMatrixAppSnapshot {
    return {
      surface,
      theoryLeftRatio,
      theoryRightRatio,
      theoryRatiosLinked,
      theoryMode,
      theoryPair,
      theorySolo: theorySoloHand,
      level,
      leftTurn,
      rightTurn,
      activeAxis,
      labelMode,
      leftPropType,
      rightPropType,
      pair: selectedPair,
      mode: selectedMode,
      propMode: selectedPropMode,
      solo: soloHand,
    };
  }

  function syncState(): void {
    dependencies.syncState(snapshot());
  }

  /* A link to the view on screen, exactly as it stands — the notation
     included, so switching the header before copying is what sends the other
     one. Null when the host has no route. */
  function shareLink(): string | null {
    return dependencies.link?.(snapshot()) ?? null;
  }

  return {
    get surface() {
      return surface;
    },
    get theoryLeftRatio() {
      return theoryLeftRatio;
    },
    get theoryRightRatio() {
      return theoryRightRatio;
    },
    get theoryRatiosLinked() {
      return theoryRatiosLinked;
    },
    get theoryMode() {
      return theoryMode;
    },
    get theoryPair() {
      return theoryPair;
    },
    get theoryRowAxis() {
      return theoryRowAxis;
    },
    get theoryColAxis() {
      return theoryColAxis;
    },
    get level() {
      return level;
    },
    get leftTurn() {
      return leftTurn;
    },
    get rightTurn() {
      return rightTurn;
    },
    get activeAxis() {
      return activeAxis;
    },
    get activeTurn() {
      return activeAxis === "right" ? rightTurn : leftTurn;
    },
    get labelMode() {
      return labelMode;
    },
    get leftPropType() {
      return leftPropType;
    },
    get rightPropType() {
      return rightPropType;
    },
    get catDog() {
      return catDog;
    },
    get propHand() {
      return propHand;
    },
    /** The prop the picker addresses: the chosen hand under cat dog, else left. */
    get addressedPropType() {
      return catDog && propHand === "right" ? rightPropType : leftPropType;
    },
    /** The hand chip and segments every engine AnimationPanel shows. */
    get handProps() {
      return {
        catDog,
        hand: propHand,
        leftPropType,
        rightPropType,
        onToggleCatDog: () => void toggleCatDog(),
        onHandChange: setPropHand,
      };
    },
    get availableTurns() {
      return availableTurns;
    },
    get selectedPair() {
      return selectedPair;
    },
    get selectedMode() {
      return selectedMode;
    },
    get selectedPropMode() {
      return selectedPropMode;
    },
    get soloHand() {
      return soloHand;
    },
    get theorySoloHand() {
      return theorySoloHand;
    },
    get data() {
      return data;
    },
    get loading() {
      return loading;
    },
    get loadError() {
      return loadError;
    },
    get compact() {
      return compact;
    },
    /** A phone, either way up, whose height limits the animation. */
    get shortPhone() {
      return shortPhone;
    },
    /** A short, wide host: a phone on its side. */
    get sideways() {
      return sideways;
    },
    get activeView() {
      return activeView;
    },
    get compactFocusRequest() {
      return compactFocusRequest;
    },
    get aboutFocus() {
      return aboutFocus;
    },
    get aboutOpen() {
      return aboutOpen;
    },
    get propPickerOpen() {
      return propPickerOpen;
    },
    get mandalaHandoff() {
      return mandalaHandoff;
    },
    get revealToken() {
      return revealToken;
    },
    get rowAxis() {
      return rowAxis;
    },
    get colAxis() {
      return colAxis;
    },
    load,
    restoreState,
    setLevel: chosen("levels", setLevel),
    setTurn: chosen("levels", setTurn),
    setTurnFor: chosen("levels", setTurnFor),
    setActiveAxis,
    setLabelMode,
    setSurface,
    setTheoryRatioFor: chosen("ratios", setTheoryRatioFor),
    setTheoryRatios: chosen("ratios", setTheoryRatios),
    linkTheoryRatios: chosen("ratios", linkTheoryRatios),
    unlinkTheoryRatios,
    setTheoryMode: chosen("ratios", setTheoryMode),
    selectTheoryPair: chosen("ratios", selectTheoryPair),
    selectTheorySolo: chosen("ratios", selectTheorySolo),
    showTheoryHands,
    surpriseMe: chosen(
      () => (surface === "theory" ? "ratios" : "levels"),
      surpriseMe
    ),
    setPropType,
    setPropHand,
    toggleCatDog,
    adoptPropPair,
    dispose,
    selectPair: chosen("levels", selectPair),
    /**
     * `settle` is the drill matching the selection to what it could build,
     * not the visitor choosing; it is not counted as a choice.
     */
    setMode: (mode: VtgMode | null, how: "pick" | "settle" = "pick") => {
      if (how === "pick") made?.chose("levels");
      setMode(mode);
    },
    setPropMode: (mode: VtgMode | null, how: "pick" | "settle" = "pick") => {
      if (how === "pick") made?.chose("levels");
      setPropMode(mode);
    },
    selectSolo: chosen("levels", selectSolo),
    showHands,
    showRealization,
    showMatrix,
    showDetail,
    setCompact,
    setShortPhone,
    setSideways,
    openAbout,
    closeAbout,
    togglePropPicker,
    closePropPicker,
    beginMandalaHandoff,
    endMandalaHandoff,
    get canShare() {
      return dependencies.link !== undefined;
    },
    shareLink,
  };
}

export type ShapeMatrixAppState = ReturnType<typeof createShapeMatrixAppState>;
