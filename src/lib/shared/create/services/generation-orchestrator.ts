/**
 * Generation Orchestrator
 *
 * Delegates sequence generation to the shared SequenceBuilder from
 * @tka/sequence-engine. Both freeform and circular generation go through
 * the same beam-search pipeline with constraint composition.
 *
 * The orchestrator's job is thin:
 * 1. Map app-level GenerationOptions to the engine's BuildOptions
 * 2. Initialize the BrowserVariationProvider (CSV loading)
 * 3. Call SequenceBuilder.build()
 * 4. Convert the engine's BuildResult to the app's SequenceData via BuildResultTransformer
 */

import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import type { GenerationOptions } from "#lib/shared/foundation/domain/models/generation/generate-models.js";
import { GenerationMode } from "#lib/shared/foundation/domain/models/generation/generate-models.js";
import type { sequenceMetadataManager as SequenceMetadataManagerSingleton } from "#lib/shared/create/services/sequence-metadata-manager.js";
type SequenceMetadataManager = typeof SequenceMetadataManagerSingleton;
import {
  ConstraintType,
  GenerationInfeasibleError,
  SequenceBuilder,
} from "@tka/sequence-engine/generation";
import type {
  BuildOptions,
  BuildResult,
  ConstraintOptions,
  ConstraintReport,
  HandRelationshipOptions,
} from "@tka/sequence-engine/generation";
import {
  LOOPType,
  Period as EnginePeriod,
  loopSpecFromWire,
  type ReflectionAxis,
} from "@tka/sequence-engine/loop";
import {
  TransitionGraph as EngineTransitionGraph,
  setLetterTransitionGraph,
  type ISequenceDataProvider,
} from "@tka/sequence-engine";
import { BrowserDataProvider } from "#lib/shared/sequence-engine/data/browser-data-provider.js";
import { letterQueryHandler as globalLetterQueryHandler } from "#lib/shared/pictograph/tka-glyph/services/letter-query-handler.js";
import {
  expanderMultiplier,
  parseLoopComponents,
  specHasExpandInversion,
} from "#lib/shared/create/services/loop-type-utils.js";
import {
  handModeToEngine,
  propModeToEngine,
} from "#lib/shared/create/domain/hand-relationship.js";
import {
  assessStartFeasibility,
  type StartFeasibilityResult,
} from "#lib/shared/create/domain/start-feasibility.js";
import { GenerationRequestError } from "#lib/shared/create/domain/generation-request-error.js";
import { LOOPComponent } from "#lib/shared/foundation/domain/models/generation/generate-models.js";
import { getGridLocationsFromPlacement } from "#lib/shared/pictograph/grid/services/grid-placement-deriver.js";
import type { GridPlacement } from "#lib/shared/pictograph/grid/domain/enums/grid-enums.js";

// The engine's word-based generation path reads from a global transition
// graph singleton (mirrors mcp-server/src/shared/server-context.ts which
// initializes it during startup). Freeform length-based generation doesn't
// need it, but spell mode does. Register lazily on first spell call so
// startup cost is only paid when spell mode is actually used.
let engineTransitionGraphPromise: Promise<void> | null = null;

function ensureEngineTransitionGraph(): Promise<void> {
  if (engineTransitionGraphPromise) return engineTransitionGraphPromise;

  engineTransitionGraphPromise = (async () => {
    const dataProvider = new BrowserDataProvider(globalLetterQueryHandler);

    // BrowserDataProvider structurally matches the engine's SequenceDataProvider;
    // the nominal type mismatch comes from two separate type declarations that
    // will be reconciled when the app's shim is retired.
    const graph = new EngineTransitionGraph(
      dataProvider as unknown as ISequenceDataProvider
    );
    await graph.initialize();
    setLetterTransitionGraph(graph);
  })();

  return engineTransitionGraphPromise;
}

/**
 * The engine's end-placement goal, as placement strings.
 *
 * Until 2026-08-03 neither `endPlacement` nor `endPlacements` was passed to
 * `builder.build()` at all — the End Placement picker wrote to state, persisted,
 * and showed on the Customize card, and the constraint was silently dropped at
 * this boundary. Anything added to GenerationOptions has to be threaded through
 * here or it does nothing.
 *
 * `endPlacements` is the multi-select form. `endPlacement` is the legacy single
 * PictographData; its `.endPlacement` field carries the grid placement (a
 * start-placement pictograph is static, so start and end are the same value —
 * see start-placement-manager's createStartPlacement). Empty = unconstrained.
 */
function resolveEndPlacements(
  options: GenerationOptions
): string[] | undefined {
  const ends = new Set<string>();
  for (const p of options.endPlacements ?? []) {
    if (p) ends.add(String(p));
  }
  const legacy =
    options.endPlacement?.endPlacement ?? options.endPlacement?.startPlacement;
  if (legacy) ends.add(String(legacy));
  return ends.size > 0 ? [...ends] : undefined;
}

/**
 * The engine's pinned start placement.
 *
 * `startPlacementId` is the direct form. `startPlacement` is the legacy
 * PictographData whose `.startPlacement` field carries the same grid placement;
 * a start-placement pictograph is static, so its start and end are one value.
 */
function resolveStartPlacement(options: GenerationOptions): string | undefined {
  if (options.startPlacementId) return String(options.startPlacementId);
  return options.startPlacement?.startPlacement
    ? String(options.startPlacement.startPlacement)
    : undefined;
}

/**
 * Grid locations of the pinned start, or null when the start is free or the
 * placement is not one the grid knows. handModeToEngine uses them to pick
 * the quarter sense that fits the start.
 */
function startLocations(
  options: GenerationOptions
): { left: string; right: string } | null {
  const placement = resolveStartPlacement(options);
  if (!placement) return null;
  try {
    const [left, right] = getGridLocationsFromPlacement(
      placement as GridPlacement
    );
    return { left, right };
  } catch {
    return null;
  }
}

/** The reflection axis of a mirrored or flipped LOOP, or null. */
function loopReflectionAxis(options: GenerationOptions): ReflectionAxis | null {
  if (options.mode !== GenerationMode.CIRCULAR) return null;
  const components = parseLoopComponents(options.loopType);
  if (
    !components.has(LOOPComponent.MIRRORED) &&
    !components.has(LOOPComponent.FLIPPED)
  ) {
    return null;
  }
  return options.loopRhythm?.reflectionAxis ?? null;
}

function joinAlternatives(items: string[]): string {
  if (items.length <= 2) return items.join(" or ");
  return `${items.slice(0, -1).join(", ")}, or ${items.at(-1)}`;
}

/**
 * The engine's sentence when it names the exact reason a spelled word cannot
 * form the LOOP, or undefined. Those checks (a word that cannot close, a swap
 * that changes nothing) open with the quoted word; the others describe the
 * search in terms people never see, so the notice keeps its own text.
 */
export function infeasibleReasonForPeople(
  error: GenerationInfeasibleError
): string | undefined {
  const message = error.message.trim();
  if (!message.startsWith('"')) return undefined;
  return /[.!?]$/.test(message) ? message : `${message}.`;
}

/**
 * Turn the engine's proof that no path exists into a notice naming the
 * settings that block it. Each change listed opens a path on its own, so the
 * user can pick whichever matters least to them.
 */
export function describeInfeasibleRequest(
  error: GenerationInfeasibleError,
  options: GenerationOptions
): string {
  const changes: string[] = [];
  for (const relaxation of error.relaxations) {
    switch (relaxation) {
      case ConstraintType.MOTION_TYPE:
        changes.push(
          options.motionTypeFilter === "no-dash"
            ? "allow dashes"
            : "loosen the motion type filter"
        );
        break;
      case ConstraintType.PROP_RELATIONSHIP:
        changes.push(
          options.propRelationship && options.propRelationship !== "free"
            ? `choose a prop relationship other than ${options.propRelationship}`
            : "change the prop relationship"
        );
        break;
      case ConstraintType.HAND_RELATIONSHIP:
        changes.push(
          options.handRelationship && options.handRelationship !== "free"
            ? `choose a hand relationship other than ${options.handRelationship}`
            : "change the hand relationship"
        );
        break;
      case "staticSteps":
        changes.push(
          (options.turnIntensity ?? 0) > 0
            ? "choose level 2 or higher"
            : "choose level 2 or higher with turns"
        );
        break;
      case "inversionHalfway":
        changes.push("invert at halfway instead of every quarter");
        break;
      case "inversionAddsLength":
        changes.push("let the inversion add length");
        break;
    }
  }

  const subject =
    options.mode === GenerationMode.CIRCULAR && options.loopType
      ? `${options.length}-step ${String(options.loopType).replaceAll("_", " ")} LOOP`
      : `${options.length}-step sequence`;
  if (changes.length === 0) {
    return `No ${subject} fits these settings together. Try another length, start or motion setting.`;
  }
  const lead =
    changes.length === 1
      ? "To open a path"
      : "To open a path, try one of these";
  return `No ${subject} fits these settings together. ${lead}: ${joinAlternatives(changes)}.`;
}

/**
 * Observers a caller can attach to one generation. The engine always returns
 * its best sequence; the report says how well it met the soft constraints, and
 * the generate action turns a prop-timing shortfall into a toast.
 */
export interface GenerationHooks {
  onConstraintReport?: (report: ConstraintReport) => void;
}

/** Where a replacement step must start and end, and how the props start. */
export interface StepGap {
  startPlacement: string;
  endPlacement: string;
  leftStartOrientation?: string;
  rightStartOrientation?: string;
}

export class GenerationOrchestrator {
  constructor(
    private readonly variationProvider: BrowserVariationProvider,
    private readonly transformer: BuildResultTransformer,
    private readonly metadataManager: SequenceMetadataManager
  ) {}

  /**
   * Generate complete sequence - routes to appropriate mode
   */
  async generateSequence(
    options: GenerationOptions,
    hooks?: GenerationHooks
  ): Promise<SequenceData> {
    if (options.mode === GenerationMode.CIRCULAR) {
      return this.generateCircularSequence(options, hooks);
    }
    return this.generateFreeformSequence(options, hooks);
  }

  /**
   * Checks only for a conclusive first-step impossibility using the same CSV
   * rows and hard relationship constraints as generation. A feasible result
   * intentionally does not promise that the later search can close a LOOP.
   */
  async checkStartFeasibility(
    options: GenerationOptions
  ): Promise<StartFeasibilityResult> {
    const variations = await this.variationProvider.getAllVariationsForGrid(
      String(options.gridMode)
    );
    return assessStartFeasibility({
      variations,
      handRelationship: options.handRelationship,
      propRelationship: options.propRelationship,
      blockedStartPlacements: options.blockedStartPlacements?.map(String),
      startPlacement: resolveStartPlacement(options),
      loopAxis: loopReflectionAxis(options),
      startLocations: startLocations(options),
    });
  }

  /**
   * One new step that fits a fixed gap in a sequence: it starts where the
   * step before it ended, ends where the step after it starts, and is chosen
   * under the same settings as the whole sequence (level, turns, motion and
   * hand and prop rules). Reroll uses it to change one step and keep the
   * rest. Null when no step fits the gap under these settings.
   *
   * The settings stay as they are, LOOP included, so a mirrored or flipped
   * LOOP's hand rule still reads its axis; only the length, the start, the
   * end and the start orientations are pinned to the gap. Per-step turn
   * lanes describe the whole sequence, so a single step rolls its own turns.
   */
  async generateStepForGap(
    options: GenerationOptions,
    gap: StepGap
  ): Promise<SequenceData | null> {
    const gapOptions: GenerationOptions = {
      ...options,
      length: 1,
      word: undefined,
      startPlacementId: gap.startPlacement as GenerationOptions["startPlacementId"],
      startPlacement: undefined,
      endPlacement: undefined,
      endPlacements: [gap.endPlacement] as GenerationOptions["endPlacements"],
      blockedStartPlacements: undefined,
      mustContainLetters: undefined,
      turnPattern: undefined,
      leftStartOrientation: gap.leftStartOrientation,
      rightStartOrientation: gap.rightStartOrientation,
    };
    try {
      return await this.generateFreeformSequence(gapOptions);
    } catch (error) {
      if (error instanceof GenerationRequestError) return null;
      throw error;
    }
  }

  /**
   * Generate a freeform (non-looping) sequence via the shared engine.
   */
  private async generateFreeformSequence(
    options: GenerationOptions,
    hooks?: GenerationHooks
  ): Promise<SequenceData> {
    const feasibility = await this.checkStartFeasibility(options);
    this.throwIfStartImpossible(feasibility);
    await this.variationProvider.initialize(String(options.gridMode));
    if (options.word) {
      await ensureEngineTransitionGraph();
    }
    const builder = new SequenceBuilder(this.variationProvider);
    const level = this.metadataManager.mapDifficultyToLevel(options.difficulty);

    const result = this.buildOrExplain(builder, options, {
      // Word wins over length: spell mode passes an expanded word string;
      // freeform passes length. The engine handles both paths identically
      // after parsing letters.
      ...(options.word ? { word: options.word } : { length: options.length }),
      gridMode: String(options.gridMode),
      level,
      constraintOptions: this.mapConstraints(
        options,
        this.chooseViableHandRelationship(feasibility)
      ),
      startPlacement: resolveStartPlacement(options),
      blockedStartPlacements: options.blockedStartPlacements?.map(String),
      endPlacements: resolveEndPlacements(options),
      mustContainLetters: options.mustContainLetters?.map(String),
      mustNotContainLetters: options.mustNotContainLetters?.map(String),
      maxTurnIntensity: options.turnIntensity,
      matchHandTurns: options.matchHandTurns === true,
      turnPattern: options.turnPattern,
      leftStartOrientation: options.leftStartOrientation,
      rightStartOrientation: options.rightStartOrientation,
    });

    hooks?.onConstraintReport?.(result.constraintReport);

    return this.transformer.convertToSequenceData(result, options);
  }

  /**
   * Generate a circular (LOOP) sequence via the shared engine.
   *
   * The engine's SequenceBuilder handles LOOP extension internally -
   * it generates the seed sequence, then applies the LOOP executor to
   * produce the full circular sequence.
   */
  private async generateCircularSequence(
    options: GenerationOptions,
    hooks?: GenerationHooks
  ): Promise<SequenceData> {
    const feasibility = await this.checkStartFeasibility(options);
    this.throwIfStartImpossible(feasibility);
    await this.variationProvider.initialize(String(options.gridMode));
    if (options.word) {
      await ensureEngineTransitionGraph();
    }
    const builder = new SequenceBuilder(this.variationProvider);
    const level = this.metadataManager.mapDifficultyToLevel(options.difficulty);

    // Map app's LOOPType enum values to engine's. Both use the same string
    // values for most types, but the app has "strict_rewound" while the
    // engine uses "rewound".
    const engineLoopType = this.mapLoopTypeToEngine(options.loopType);
    const period = this.mapPeriod(options.period);

    // The UI's length is the total output length. The seed is a fraction.
    // the engine extends it back to the full length. Legacy path (no
    // loopSpecWire): halved = length / 2, quartered = length / 4. Spec path:
    // the fraction is the spec's expanderMultiplier (per-component periods,
    // fused-stage rules; see loop-type-utils.expanderMultiplier). For
    // word-based spell-LOOP, the word itself is the seed. No length
    // division is applied because the user's word IS the pattern.
    const wire = options.loopSpecWire;
    const multiplier = wire
      ? expanderMultiplier(wire)
      : period === EnginePeriod.QUARTERED
        ? 4
        : 2;

    if (!options.word && wire && options.length % multiplier !== 0) {
      throw new GenerationRequestError(
        `A ${options.length}-step sequence can't be split evenly into this LOOP's ${multiplier} repeats. ` +
          `Choose a length that is a multiple of ${multiplier}.`
      );
    }

    const seedLength = Math.max(1, Math.floor(options.length / multiplier));

    if (
      !options.word &&
      wire &&
      specHasExpandInversion(wire) &&
      seedLength < 2
    ) {
      // A one-step seed is dash-only, so its inversion would be invisible.
      throw new GenerationRequestError(
        `This inverted LOOP needs at least ${multiplier * 2} steps for the inversion to show. ` +
          "Choose a longer length."
      );
    }

    const result = this.buildOrExplain(builder, options, {
      ...(options.word ? { word: options.word } : { length: seedLength }),
      gridMode: String(options.gridMode),
      level,
      constraintOptions: this.mapConstraints(
        options,
        this.chooseViableHandRelationship(feasibility)
      ),
      startPlacement: resolveStartPlacement(options),
      blockedStartPlacements: options.blockedStartPlacements?.map(String),
      endPlacements: resolveEndPlacements(options),
      mustContainLetters: options.mustContainLetters?.map(String),
      mustNotContainLetters: options.mustNotContainLetters?.map(String),
      maxTurnIntensity: options.turnIntensity,
      matchHandTurns: options.matchHandTurns === true,
      turnPattern: options.turnPattern,
      leftStartOrientation: options.leftStartOrientation,
      rightStartOrientation: options.rightStartOrientation,
      loop: {
        type: engineLoopType,
        period,
        useTargetedGeneration: true,
        ...(wire ? { loopSpec: loopSpecFromWire(wire) } : {}),
        ...(!options.word ? { requestedTotalLength: options.length } : {}),
      },
    });

    hooks?.onConstraintReport?.(result.constraintReport);

    return this.transformer.convertToSequenceData(result, options);
  }

  /**
   * Map the app's 3-axis constraint system to the engine's ConstraintOptions.
   *
   * constraintPreset: smooth/mixed/choppy → prop spin continuity
   * handPathMode: smooth/mixed/choppy → hand path continuity
   * motionTypeFilter: no-dash/prefer-dash/null → motion family exclusion
   */
  private mapConstraints(
    options: GenerationOptions,
    resolvedHandRelationship?: ConstraintOptions["handRelationship"]
  ): ConstraintOptions {
    const result: ConstraintOptions = {};

    // Prop continuity (constraintPreset axis)
    const propAxis = options.constraintPreset ?? "smooth";
    switch (propAxis) {
      case "smooth":
        result.propContinuity = "maximize";
        break;
      case "choppy":
        result.propContinuity = "force-reversals";
        break;
      case "mixed":
        result.propContinuity = "allow-reversals";
        break;
    }

    // Hand path continuity (handPathMode axis)
    const handAxis = options.handPathMode ?? "smooth";
    switch (handAxis) {
      case "smooth":
        result.handPathContinuity = "maximize";
        break;
      case "choppy":
        result.handPathContinuity = "force-reversals";
        break;
      case "mixed":
        result.handPathContinuity = "allow-reversals";
        break;
    }

    // Motion type filter (motionTypeFilter axis)
    // no-dash = hard exclude; prefer-dash = soft maximize (weighted to
    // dominate other soft constraints, but closure/hard filters can still
    // force non-dash picks on specific steps).
    if (options.motionTypeFilter === "no-dash") {
      result.motionFamily = { exclude: ["dash"] };
    } else if (options.motionTypeFilter === "prefer-dash") {
      result.dashPreference = "maximize";
    }

    // Hand and prop timing/direction: hard per-step constraints. Anything
    // added to GenerationOptions has to be threaded here or it does nothing
    // (see the endPlacements note at the top of this file).
    const prop = options.propRelationship ?? "free";
    const propRelationship = propModeToEngine(prop);
    if (propRelationship) {
      result.propRelationship = propRelationship;
    }
    const handRelationship =
      resolvedHandRelationship ??
      handModeToEngine(options.handRelationship ?? "free", {
        prop,
        loopAxis: loopReflectionAxis(options),
        startLocations: startLocations(options),
      });
    if (handRelationship) {
      result.handRelationship = handRelationship;
    }

    return result;
  }

  /**
   * An infeasible request is a settings conflict, not a bug: hand it to the
   * Generate panel as a notice that says what to change.
   */
  private buildOrExplain(
    builder: SequenceBuilder,
    options: GenerationOptions,
    buildOptions: BuildOptions
  ): BuildResult {
    try {
      return builder.build(buildOptions);
    } catch (error) {
      if (error instanceof GenerationInfeasibleError) {
        throw new GenerationRequestError(
          describeInfeasibleRequest(error, options),
          infeasibleReasonForPeople(error)
        );
      }
      throw error;
    }
  }

  private throwIfStartImpossible(result: StartFeasibilityResult): void {
    if (!result.feasible) throw new GenerationRequestError(result.reason!);
  }

  private chooseViableHandRelationship(
    result: StartFeasibilityResult
  ): HandRelationshipOptions | undefined {
    const choices = result.viableHandRelationships;
    if (choices.length === 0) return undefined;
    return choices[Math.floor(Math.random() * choices.length)];
  }

  /**
   * Map the app's LOOPType enum to the engine's LOOPType enum.
   *
   * The two enums share most string values. The main difference is the
   * app uses "strict_rewound" while the engine uses "rewound".
   */
  private mapLoopTypeToEngine(appLoopType?: string): LOOPType {
    if (!appLoopType) return LOOPType.ROTATED;

    // Handle the naming difference for rewound
    if (appLoopType === "strict_rewound") {
      return LOOPType.REWOUND;
    }

    // All other values match between app and engine enums
    const engineType = Object.values(LOOPType).find((v) => v === appLoopType);
    return engineType ?? LOOPType.ROTATED;
  }

  /**
   * Map the app's Period to the engine's Period.
   * Both use identical string values.
   */
  private mapPeriod(appPeriod?: string): EnginePeriod {
    if (appPeriod === "quartered") return EnginePeriod.QUARTERED;
    return EnginePeriod.HALVED;
  }
}

import { letterQueryHandler } from "#lib/shared/pictograph/tka-glyph/services/letter-query-handler.js";
import { BrowserVariationProvider } from "#lib/shared/create/services/browser-variation-provider.js";
import { BuildResultTransformer } from "#lib/shared/create/services/build-result-transformer.js";
import { sequenceMetadataManager } from "#lib/shared/create/services/sequence-metadata-manager.js";
import { reversalDetector } from "#lib/shared/create/services/reversal-detector.js";

const browserVariationProvider = new BrowserVariationProvider(
  letterQueryHandler
);

const buildResultTransformer = new BuildResultTransformer(
  sequenceMetadataManager,
  reversalDetector
);

export const generationOrchestrator = new GenerationOrchestrator(
  browserVariationProvider,
  buildResultTransformer,
  sequenceMetadataManager
);
