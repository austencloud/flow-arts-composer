/**
 * Generation Actions State - Reactive wrapper for generation orchestration
 *
 * Delegates complex generation logic to GenerationOrchestrator.
 * Manages reactive state and workbench animation updates.
 */

import { getErrorHandler } from "#lib/shared/application/get-error-handler.js";
import type { SequenceState } from "#lib/features/create/shared/state/sequence-state-orchestrator.svelte.js";
import { setPendingGenerationAnimation } from "#lib/features/create/shared/workspace-panel/sequence-display/state/step-grid-display-state.svelte.js";
import { snapNextPictographEdits } from "#lib/shared/pictograph/shared/state/pictograph-edit-motion.svelte.js";
import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import { deriveWordFromBeats } from "#lib/shared/foundation/services/word-deriver.js";
import type { GenerationOptions } from "../shared/domain/models/generate-models";
import { GenerationMode } from "../shared/domain/models/generate-models";
import type { GenerationOrchestrator } from "#lib/shared/create/services/generation-orchestrator.js";
import { generationOrchestrator } from "#lib/shared/create/services/generation-orchestrator.js";
import { captureGenerationErrorContext } from "#lib/shared/create/utils/generation-error-context.js";
import { GenerationRequestError } from "#lib/shared/create/domain/generation-request-error.js";
import {
  levelToDifficulty,
  uiConfigToGenerationOptions,
  type UIGenerationConfig,
} from "../shared/utils/config-mapper";
import {
  getTemplateById,
  templateToPattern,
} from "#lib/features/create/shared/domain/templates/duration-templates.js";
import type { SpellModeState } from "./spell-mode-state.svelte";
import type { UndoMetadata } from "../../shared/services/undo-manager";
import type { UndoOperationType } from "../../shared/services/undo-manager";
import { UndoOperationType as UndoOp } from "../../shared/services/undo-manager";
import type { VariationExplorationOrchestrator } from "../../spell/services/variation-exploration-orchestrator";
import * as spellServiceLoaderModule from "#lib/features/create/spell/services/spell-service-loader.js";
import type { GridMode } from "#lib/shared/pictograph/grid/domain/enums/grid-enums.js";
import { sequenceExtender } from "#lib/features/create/shared/services/sequence-extender.js";
import { t } from "#lib/shared/i18n/i18n.svelte.js";
import { generateLoopName } from "#lib/shared/create/services/loop-name.js";
import {
  LOOP_TYPE_LABELS,
  LOOPType,
  Period,
  periodToNumber,
} from "#lib/shared/foundation/domain/models/generation/circular-models.js";
import {
  planSpellRelaxations,
  spellSettingsConstrain,
  type SpellRelaxation,
} from "./spell-constraint-relaxation";
import { loopViabilityService } from "#lib/features/create/generate/shared/services/loop-viability-service.js";
import { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
import {
  resolveAccessTier,
  getMaxSteps,
} from "#lib/shared/auth/domain/access-tier.js";
import { authState } from "#lib/shared/auth/state/auth-state.svelte.js";
import {
  showToast,
  toast,
} from "#lib/shared/toast/state/toast-state.svelte.js";
import {
  ConstraintType,
  type ConstraintReport,
} from "@tka/sequence-engine/generation";
import { isPremiumOrAbove } from "#lib/shared/auth/domain/models/user-role.js";
import { logSequenceAction } from "#lib/shared/analytics/services/posthog-activity-logger.js";
import type { Letter } from "#lib/shared/foundation/domain/models/letter.js";
import {
  describeGenerateChoices,
  type GenerateChoiceDetails,
  type GeneratePlacementChoices,
} from "./generate-event-details";

import { applyPattern as dpApplyPattern } from "#lib/features/create/shared/services/duration-pattern-manager.js";
import { getVariationExplorationOrchestrator } from "#lib/features/create/spell/get-variation-exploration-orchestrator.js";
import { getPropUnlockManager } from "#lib/shared/gamification/get-prop-unlock-manager.js";
import {
  stepReroller,
  type RerollOutcome,
} from "#lib/features/create/generate/shared/services/step-reroller.js";

export interface GenerationAnimationTarget {
  clear(): void;
  prepare(stepCount: number, isSequential: boolean): void;
}

// Letters with dash motions (Type 3, 4, and 5)
const DASH_LETTERS: Set<string> = new Set([
  "W-",
  "X-",
  "Y-",
  "Z-",
  "Σ-",
  "Δ-",
  "Θ-",
  "Ω-",
  "Φ",
  "Ψ",
  "Λ",
  "Φ-",
  "Ψ-",
  "Λ-",
]);

export const PROP_CONSTRAINT_SHORTFALL_TEXT =
  "Props timing could not hold on every beat. A pinned start position is the usual cause.";

/** Shown when a typed word could not keep a setting, so the word won. */
const SPELL_RELAXED_KEY = {
  hands: "generator_spell_relaxed_hands",
  props: "generator_spell_relaxed_props",
  handsAndProps: "generator_spell_relaxed_hands_and_props",
  matchHandTurns: "generator_spell_relaxed_match_turns",
} as const satisfies Record<SpellRelaxation, string>;

export function spellRelaxedText(relaxed: SpellRelaxation): string {
  return t(SPELL_RELAXED_KEY[relaxed]);
}

/** One LOOP-not-applied notice, named after the LOOP Extend tried to run. */
export function spellLoopNotAppliedText(
  loopType: LOOPType,
  period: Period
): string {
  return LOOP_TYPE_LABELS[loopType]
    ? t("generator_spell_loop_not_applied_named", {
        name: generateLoopName(loopType, period, undefined, true),
      })
    : t("generator_spell_loop_not_applied");
}

const SPELL_NOTICE_MS = 8000;

/**
 * The engine always returns its best sequence. When the requested prop timing
 * could not be held on every beat, the report's propRelationship detail scores
 * below 1; say so once, the same way a LOOP shortfall is surfaced.
 *
 * This should be rare. The timing is a statement about the two start
 * orientations, and config-mapper releases the left one so the engine can
 * derive it; what is left is a start position pinned to a placement whose two
 * hand locations cannot host the requested phase.
 */
function reportPropShortfall(report: ConstraintReport | undefined): void {
  const prop = report?.details.find(
    (detail) => detail.constraint === ConstraintType.PROP_RELATIONSHIP
  );
  if (prop && prop.score < 1) {
    toast.info(PROP_CONSTRAINT_SHORTFALL_TEXT, 6000);
  }
}

/**
 * Settings that cannot make a sequence are not bugs. Their message already
 * says what to change, so show it as a notice and keep the bug-report dialog
 * for real failures. Returns false for anything else.
 */
// How long the impossible-request notice stays up; long enough to read the
// engine's reason line under the headline.
const IMPOSSIBLE_REQUEST_NOTICE_MS = 8000;

function noticeForImpossibleRequest(error: unknown): boolean {
  if (!(error instanceof GenerationRequestError)) return false;
  showToast({
    message: error.message,
    detail: error.detail,
    type: "info",
    duration: IMPOSSIBLE_REQUEST_NOTICE_MS,
  });
  return true;
}

/** Settings for the generate event; never throws, so logging can't block a build. */
function choiceDetails(
  config: UIGenerationConfig | undefined,
  placements?: GeneratePlacementChoices
): GenerateChoiceDetails {
  if (!config) return {};
  try {
    return describeGenerateChoices(config, placements);
  } catch {
    return {};
  }
}

export function createGenerationActionsState(
  getSequenceState?: () => SequenceState | undefined,
  getIsSequential?: () => boolean,
  getConfig?: () => UIGenerationConfig | undefined,
  getSpellState?: () => SpellModeState | undefined,
  pushUndoSnapshot?: (type: UndoOperationType, metadata?: UndoMetadata) => void,
  getAnimationTarget?: () => GenerationAnimationTarget | null | undefined
) {
  let isGenerating = $state(false);
  let lastGeneratedSequence = $state<SequenceData | null>(null);
  let lastGeneratedConfig = $state<UIGenerationConfig | null>(null);
  // The exact options that made lastGeneratedSequence, for Reroll. A spelled
  // word has none: rerolling a step would change the word.
  let lastGeneratedOptions = $state.raw<GenerationOptions | null>(null);
  let isRerolling = $state(false);
  let generationError = $state<string | null>(null);
  let orchestrationService: GenerationOrchestrator | null = null;

  async function onGenerateClicked(options: GenerationOptions) {
    if (isGenerating) return;

    isGenerating = true;
    generationError = null;
    let errorContext: Record<string, unknown> = {};

    try {
      errorContext = captureGenerationErrorContext(options, getConfig?.());
      // Pre-flight viability check. Rejects combos that the LOOP algebra
      // forbids (e.g. quartered mirrored), preventing silent period-2
      // downgrade. See docs/superpowers/specs/2026-04-19-loop-period-viability-design.md.
      if (options.loopType) {
        const period = periodToNumber(options.period);
        const viability = loopViabilityService.check({
          loopType: options.loopType,
          period,
          gridMode: options.gridMode,
        });
        if (!viability.viable) {
          const fullMessage = viability.suggestion
            ? `${viability.reason} ${viability.suggestion}`
            : (viability.reason ?? "LOOP configuration is not viable.");
          generationError = fullMessage;
          const errorService = getErrorHandler();
          errorService?.showUserError({
            message: "This LOOP combination isn't supported",
            technicalDetails: fullMessage,
            error: new Error(fullMessage),
            severity: "warning",
            context: {
              module: "create",
              tab: "generate",
              action: "generateSequence",
              additionalData: errorContext,
            },
          });
          isGenerating = false;
          return;
        }
      }

      if (!orchestrationService) {
        orchestrationService = generationOrchestrator;
      }

      let generatedSequence = await orchestrationService.generateSequence(
        options,
        { onConstraintReport: reportPropShortfall }
      );

      // Apply duration rhythm template if configured
      const config = getConfig?.();
      if (config?.durationTemplateId) {
        const template = getTemplateById(config.durationTemplateId);
        if (template) {
          try {
            const pattern = templateToPattern(
              template,
              "system",
              generatedSequence.steps.length
            );
            const result = dpApplyPattern(pattern, generatedSequence);
            if (result.success && result.sequence) {
              generatedSequence = result.sequence;
            } else {
              console.warn(
                "Duration template application failed:",
                result.error
              );
            }
          } catch (err) {
            console.warn("Duration template application error:", err);
          }
        }
      }

      // Enforce the 64-step engine ceiling post-generation - handles words
      // with bridge letters that push the sequence past it.
      const tier = resolveAccessTier(
        authState.isAuthenticated,
        authState.isAnonymous,
        isPremiumOrAbove(authState.role)
      );
      const maxSteps = getMaxSteps(tier);
      if (generatedSequence.steps.length > maxSteps) {
        generatedSequence = {
          ...generatedSequence,
          steps: generatedSequence.steps.slice(0, maxSteps),
        };
        // Truncation lost steps the user's word implied. Every tier shares
        // the 64 ceiling, so it's a neutral note with no upsell.
        toast.info("Capped to 64 steps.", 5000);
      }

      // Snapshot current state before replacing so the user can undo back to it
      pushUndoSnapshot?.(UndoOp.GENERATE_SEQUENCE, {
        description: "Generate sequence",
      });

      lastGeneratedSequence = generatedSequence;
      lastGeneratedOptions = options;
      const currentConfig = getConfig?.();
      lastGeneratedConfig = currentConfig ? { ...currentConfig } : null;
      await updateWorkbenchWithSequence(generatedSequence);
      void getPropUnlockManager().recordCreation("generate");

      // Log successful AI generation for analytics (non-critical)
      try {
        void logSequenceAction("generate", generatedSequence.id, {
          sequenceWord: generatedSequence.word,
          sequenceLength: generatedSequence.steps.length,
          generationType: options.mode,
          ...choiceDetails(currentConfig, options),
        });
      } catch {
        // Silently fail - activity logging is non-critical
      }
    } catch (error) {
      if (noticeForImpossibleRequest(error)) return;
      generationError =
        error instanceof Error ? error.message : "Unknown generation error";

      // Show user-facing error with bug report option
      const errorService = getErrorHandler();
      if (errorService) {
        errorService.showUserError({
          message: "Sequence generation failed",
          technicalDetails: generationError,
          error: error instanceof Error ? error : new Error(generationError),
          severity: "error",
          context: {
            module: "create",
            tab: "generate",
            action: "generateSequence",
            additionalData: errorContext,
          },
        });
      }

      console.error("Generation failed:", error);
    } finally {
      isGenerating = false;
    }
  }

  // Lazy-resolved spell services - used only for word parsing (Greek aliases,
  // bridge-letter expansion, target-length padding). The actual sequence
  // generation goes through generationOrchestrator (same path as freeform + MCP).
  let spellOrchestrator: VariationExplorationOrchestrator | null = null;

  async function onSpellGenerate() {
    const spellState = getSpellState?.();
    if (!spellState?.inputWord.trim()) return;
    if (isGenerating) return;

    isGenerating = true;
    spellState.setGenerating(true);
    spellState.clearError();
    generationError = null;
    let errorContext: Record<string, unknown> = {};

    try {
      const config = getConfig?.();
      errorContext = captureGenerationErrorContext(
        { word: spellState.inputWord },
        config
      );
      // Lazy-resolve services
      if (!spellOrchestrator) {
        spellOrchestrator =
          getVariationExplorationOrchestrator() as VariationExplorationOrchestrator;
      }

      // Parse word with bridge letters
      const parseResult = await spellOrchestrator.parseWord(
        spellState.inputWord,
        {
          preferences: {
            constraintPreset: config?.constraintPreset ?? "smooth",
            handPathMode: config?.handPathMode ?? "mixed",
            motionTypeFilter: config?.motionTypeFilter ?? null,
            highContinuity: config?.constraintPreset === "smooth",
            makeCircular: false,
            selectedLOOPType: null,
            targetStepCount: null,
            maxReversals: null,
          },
        }
      );

      if (!parseResult.success || !parseResult.expandedLetters) {
        spellState.setError(parseResult.error || "Could not parse word");
        return;
      }

      let finalLetters = parseResult.expandedLetters;
      let finalLetterSources = parseResult.letterSources ?? [];

      // If user requested a longer sequence, append extra bridge letters at the end
      const spellTarget = config?.spellTargetLength;
      if (spellTarget !== null && spellTarget !== undefined && config) {
        const extraBridgesNeeded = Math.max(
          0,
          spellTarget - finalLetters.length
        );

        if (extraBridgesNeeded > 0) {
          const graph = await spellServiceLoaderModule.getTransitionGraph();
          const preferDash = config.motionTypeFilter === "prefer-dash";
          const avoidDash = config.motionTypeFilter === "no-dash";

          const extendedLetters = [...finalLetters];
          const extendedSources = [...finalLetterSources];

          for (let i = 0; i < extraBridgesNeeded; i++) {
            const lastLetter = extendedLetters[extendedLetters.length - 1];
            if (!lastLetter) break;

            const successors = graph.getValidSuccessors(lastLetter);
            if (successors.length === 0) break;

            let bridgeLetter: Letter;
            if (preferDash) {
              const dashOpts = successors.filter((b) => DASH_LETTERS.has(b));
              const pool = dashOpts.length > 0 ? dashOpts : successors;
              bridgeLetter = pool[Math.floor(Math.random() * pool.length)]!;
            } else if (avoidDash) {
              const nonDashOpts = successors.filter(
                (b) => !DASH_LETTERS.has(b)
              );
              const pool = nonDashOpts.length > 0 ? nonDashOpts : successors;
              bridgeLetter = pool[Math.floor(Math.random() * pool.length)]!;
            } else {
              bridgeLetter =
                successors[Math.floor(Math.random() * successors.length)]!;
            }

            extendedLetters.push(bridgeLetter);
            extendedSources.push({
              letter: bridgeLetter,
              isOriginal: false,
              stepIndex: extendedLetters.length,
            });
          }

          finalLetters = extendedLetters;
          finalLetterSources = extendedSources;
        }
      }

      spellState.setExpandedWord(finalLetters.join("") || spellState.inputWord);

      if (finalLetterSources.length > 0) {
        spellState.setLetterSources(finalLetterSources);
      }

      // ── Unified generation path ────────────────────────────────────────────
      // Spell and freeform both route through generationOrchestrator →
      // SequenceBuilder → BeamSearch. The engine parses letters, allocates
      // turns, resolves rotation directions for static/dash+turns steps,
      // applies LOOP extension, and runs orientation propagation - identical
      // to what MCP does. The spell-only pre-step is word parsing + target-
      // length bridge extension (finalLetters above); post-step is spellData
      // metadata attachment.
      const expandedWord = finalLetters.join("") || spellState.inputWord;
      const isLoop = !!config?.loopEnabled;

      const loopType =
        (config?.loopType as LOOPType) || LOOPType.STRICT_REWOUND;
      const period = (config?.period as Period) || Period.HALVED;

      // The legacy post-hoc extender can add unconstrained bridge motions.
      // Keep constrained spells in the engine for the entire LOOP so their
      // bridges and extensions obey the same relationship and turn settings.
      // One attempt with the settings as chosen, then the word-wins retries
      // from planSpellRelaxations. The saved config is never changed.
      type SpellAttempt = {
        attemptConfig: typeof config;
        relaxed: SpellRelaxation | null;
      };
      const attempts: SpellAttempt[] = [
        { attemptConfig: config, relaxed: null },
        ...planSpellRelaxations(config).map((step) => ({
          attemptConfig: { ...config!, ...step.overrides },
          relaxed: step.relaxed,
        })),
      ];

      let generatedSequence!: SequenceData;
      let relaxedNotice: string | null = null;
      let loopApplied = true;

      for (let i = 0; i < attempts.length; i++) {
        const { attemptConfig, relaxed } = attempts[i]!;
        // The legacy post-hoc extender can add unconstrained bridge motions.
        // Keep constrained spells in the engine for the entire LOOP so their
        // bridges and extensions obey the same relationship and turn settings.
        const constrainHands = spellSettingsConstrain(attemptConfig);
        const generationOptions: GenerationOptions = attemptConfig
          ? {
              ...uiConfigToGenerationOptions(
                {
                  ...attemptConfig,
                  loopEnabled: isLoop && constrainHands,
                },
                PropType.STAFF
              ),
              length: finalLetters.length,
              word: expandedWord,
            }
          : {
              mode: GenerationMode.FREEFORM,
              length: finalLetters.length, // Ignored when word is set, but required by the type
              word: expandedWord,
              gridMode: "diamond" as GridMode,
              propType: PropType.STAFF,
              difficulty: levelToDifficulty(2),
              turnIntensity: 1.0,
              constraintPreset: "smooth",
              handPathMode: "mixed",
              motionTypeFilter: null,
            };
        if (i === 0) {
          errorContext = {
            ...captureGenerationErrorContext(generationOptions),
            inputWord: errorContext.word,
            uiConfig: errorContext.uiConfig,
          };
        }

        try {
          generatedSequence = await generationOrchestrator.generateSequence(
            generationOptions,
            { onConstraintReport: reportPropShortfall }
          );
        } catch (attemptError) {
          // A plain failure may just mean this word cannot hold the pinned
          // settings; try the next relaxation. Impossible-request notices and
          // the last failure keep their existing path.
          if (
            attemptError instanceof GenerationRequestError ||
            i === attempts.length - 1
          ) {
            throw attemptError;
          }
          console.warn(
            "[SpellGenerate] Retrying with relaxed settings:",
            attemptError
          );
          continue;
        }

        if (relaxed) relaxedNotice = spellRelaxedText(relaxed);

        // If LOOP is requested, apply it post-hoc via the bridge-aware extender.
        // This path can add a single bridge letter to make the sequence land at
        // a LOOP-compatible end placement when the word itself doesn't.
        if (isLoop && !constrainHands) {
          const looped = await applySpellLoopExtension(
            generatedSequence,
            loopType,
            period,
            finalLetterSources
          );
          generatedSequence = looped.sequence;
          loopApplied = looped.applied;
        }
        break;
      }

      // One notice per generate: a relaxed setting outranks a missing LOOP.
      if (relaxedNotice) {
        toast.info(relaxedNotice, SPELL_NOTICE_MS);
      } else if (isLoop && !loopApplied) {
        toast.info(spellLoopNotAppliedText(loopType, period), SPELL_NOTICE_MS);
      }

      // Attach spell metadata so the UI can highlight bridge letters and
      // downstream persistence can round-trip the user's original word.
      let loopedSequence: SequenceData = {
        ...generatedSequence,
        name: spellState.inputWord,
        word: expandedWord,
        metadata: {
          ...generatedSequence.metadata,
          spellData: {
            expandedWord,
            letterSources: finalLetterSources,
          },
        },
      };

      // Apply duration rhythm template if configured
      if (config?.durationTemplateId) {
        const template = getTemplateById(config.durationTemplateId);
        if (template) {
          try {
            const pattern = templateToPattern(
              template,
              "system",
              loopedSequence.steps.length
            );
            const result = dpApplyPattern(pattern, loopedSequence);
            if (result.success && result.sequence) {
              Object.assign(loopedSequence, result.sequence);
            }
          } catch {
            // Duration application failed, use sequence as-is
          }
        }
      }

      // Enforce the 64-step engine ceiling post-generation - spell sequences
      // with bridge letters can exceed it.
      const spellTier = resolveAccessTier(
        authState.isAuthenticated,
        authState.isAnonymous,
        isPremiumOrAbove(authState.role)
      );
      const spellMaxSteps = getMaxSteps(spellTier);
      if (loopedSequence.steps.length > spellMaxSteps) {
        loopedSequence = {
          ...loopedSequence,
          steps: loopedSequence.steps.slice(0, spellMaxSteps),
        };
        // Truncation lost steps the spelled word implied. Every tier shares
        // the 64 ceiling, so it's a neutral note with no upsell. Mirrors the
        // identical block in onGenerateClicked above.
        toast.info("Capped to 64 steps.", 5000);
      }

      // Snapshot current state before replacing so the user can undo back to it
      pushUndoSnapshot?.(UndoOp.SPELL_GENERATE, {
        description: `Spell generate: ${spellState.inputWord}`,
      });

      lastGeneratedSequence = loopedSequence;
      lastGeneratedOptions = null;
      const currentConfig = getConfig?.();
      lastGeneratedConfig = currentConfig ? { ...currentConfig } : null;
      await updateWorkbenchWithSequence(loopedSequence);
      void getPropUnlockManager().recordCreation("generate");

      // Log successful AI generation for analytics (non-critical)
      try {
        void logSequenceAction("generate", loopedSequence.id, {
          sequenceWord: loopedSequence.word,
          sequenceLength: loopedSequence.steps.length,
          generationType: "spell",
          ...choiceDetails(currentConfig),
        });
      } catch {
        // Silently fail - activity logging is non-critical
      }
    } catch (error) {
      if (noticeForImpossibleRequest(error)) return;
      generationError =
        error instanceof Error ? error.message : "Spell generation failed";
      spellState.setError(generationError);

      const errorService = getErrorHandler();
      if (errorService) {
        errorService.showUserError({
          message: "Spell generation failed",
          technicalDetails: generationError,
          error: error instanceof Error ? error : new Error(generationError),
          severity: "error",
          context: {
            module: "create",
            tab: "generate",
            action: "spellGenerate",
            additionalData: errorContext,
          },
        });
      }
    } finally {
      isGenerating = false;
      spellState?.setGenerating(false);
    }
  }

  /**
   * Apply LOOP extension to a spell-generated sequence.
   * 1. Try direct extension (sequence already ends at LOOP-compatible placement)
   * 2. If not, find bridge letters and auto-insert the first viable option
   * 3. Update letterSources and spell metadata accordingly
   *
   * Required for word-based LOOP because the engine's buildByWord can't
   * auto-append bridge letters to reach LOOP-compatible end placements -
   * the word's letters are fixed.
   */
  async function applySpellLoopExtension(
    sequence: SequenceData,
    loopType: LOOPType,
    period: Period,
    letterSources?: Array<{
      letter: Letter;
      isOriginal: boolean;
      stepIndex: number;
    }>
  ): Promise<{ sequence: SequenceData; applied: boolean }> {
    try {
      // Path A: Try direct extension (sequence already ends at LOOP-compatible placement)
      const analysis = sequenceExtender.analyzeSequence(sequence);
      if (analysis.canExtend) {
        try {
          const extended = await sequenceExtender.extendSequence(sequence, {
            loopType,
            period,
          });
          if (extended) {
            return {
              sequence: updateLoopMetadata(extended, sequence, letterSources),
              applied: true,
            };
          }
        } catch {
          // Direct extension failed - fall through to bridge-finding
        }
      }

      // Path B: Not directly extendable - find a bridge letter to make it LOOP-compatible
      const circularizationOptions =
        await sequenceExtender.getCircularizationOptions(sequence);
      const extensionOptions =
        await sequenceExtender.getAllExtensionOptions(sequence);
      const allBridgeOptions = [...circularizationOptions, ...extensionOptions];

      if (allBridgeOptions.length === 0) {
        console.warn(
          "[SpellGenerate] No bridge options found for LOOP extension"
        );
        return { sequence, applied: false };
      }

      const expectedRotation = period === Period.QUARTERED ? "quarter" : "half";
      const compatibleBridges = allBridgeOptions.filter((opt) => {
        const hasLoopType = opt.availableLOOPs.some(
          (l) => l.loopType === loopType
        );
        if (!hasLoopType) return false;
        if (opt.rotationRelation) {
          return opt.rotationRelation === expectedRotation;
        }
        return true;
      });

      if (compatibleBridges.length === 0) {
        console.warn(
          "[SpellGenerate] No bridge options compatible with",
          loopType,
          period
        );
        return { sequence, applied: false };
      }

      const bestBridge = compatibleBridges[0]!;
      const bridgeLetter = bestBridge.bridgeLetters[0];
      if (!bridgeLetter) return { sequence, applied: false };

      const extended = await sequenceExtender.extendWithBridge(
        sequence,
        bridgeLetter,
        loopType,
        bestBridge.pictographData,
        period
      );

      if (!extended) return { sequence, applied: false };

      const updatedSources = [
        ...(letterSources ?? []),
        {
          letter: bridgeLetter,
          isOriginal: false,
          stepIndex: (sequence.steps?.length ?? 0) + 1,
        },
      ];

      return {
        sequence: updateLoopMetadata(extended, sequence, updatedSources),
        applied: true,
      };
    } catch (error) {
      console.warn("[SpellGenerate] LOOP extension failed:", error);
      return { sequence, applied: false };
    }
  }

  function updateLoopMetadata(
    extended: SequenceData,
    original: SequenceData,
    letterSources?: Array<{
      letter: Letter;
      isOriginal: boolean;
      stepIndex: number;
    }>
  ): SequenceData {
    const originalStepCount = original.steps?.length ?? 0;
    const extendedSources =
      extended.steps?.map((step, index) => {
        if (index < originalStepCount && letterSources?.[index]) {
          return {
            letter: (step.letter || "") as Letter,
            isOriginal: letterSources[index]!.isOriginal,
            stepIndex: index + 1,
          };
        }
        return {
          letter: (step.letter || "") as Letter,
          isOriginal: false,
          stepIndex: index + 1,
        };
      }) ?? [];

    const extendedWord =
      extended.word || deriveWordFromBeats(extended.steps ?? []);

    return {
      ...extended,
      word: extendedWord,
      metadata: {
        ...extended.metadata,
        spellData: {
          originalWord: original.word || "",
          expandedWord: extendedWord,
          letterSources: extendedSources,
        },
      },
    };
  }

  async function updateWorkbenchWithSequence(sequence: SequenceData) {
    try {
      const sequenceState = getSequenceState?.();
      if (!sequenceState) return;

      const animationTarget = getAnimationTarget?.();
      const hasExistingSequence = sequenceState.getCurrentSteps().length > 0;

      // An occupied grid fades out first so the reveal always starts from an
      // empty stage — the wave reads as the new sequence arriving, not as the
      // old one being overwritten.
      if (hasExistingSequence) {
        if (animationTarget) {
          animationTarget.clear();
        } else {
          window.dispatchEvent(new CustomEvent("clear-sequence-animation"));
        }
        await new Promise((resolve) => setTimeout(resolve, 300));
      }

      // The incoming steps arrive at their own places; a reused slot (the
      // start tile) must not travel from the old sequence's spots.
      snapNextPictographEdits();

      const isSequential = getIsSequential?.() ?? false;

      if (animationTarget) {
        animationTarget.prepare(sequence.steps.length, isSequential);
      } else {
        // The module workbench may not be mounted yet on a first generation.
        setPendingGenerationAnimation(true);
        window.dispatchEvent(
          new CustomEvent("prepare-sequence-animation", {
            detail: {
              isSequential,
              stepCount: sequence.steps.length,
            },
          })
        );
      }

      // Small delay to ensure the prepare event is processed before updating sequence
      // This allows the StepGrid to set up animation state before receiving new steps
      await new Promise((resolve) => setTimeout(resolve, 10));

      sequenceState.setCurrentSequence(sequence);
    } catch (error) {
      throw new Error(
        `Workbench update failed: ${error instanceof Error ? error.message : "Unknown error"}`
      );
    }
  }

  /**
   * Whether this sequence is the one Generate made (possibly rerolled or
   * edited since), so one of its steps can be rerolled under the options
   * that made it.
   */
  function canRerollStep(sequence: SequenceData | null | undefined): boolean {
    return (
      !!sequence &&
      !!lastGeneratedOptions &&
      lastGeneratedSequence?.id === sequence.id &&
      sequence.steps.length > 0
    );
  }

  /**
   * Give one step a new move that fits between its neighbours and keep the
   * rest. In a LOOP the step changes in every repeat. One undo step.
   */
  async function rerollStep(stepNumber: number): Promise<RerollOutcome["kind"] | null> {
    const sequenceState = getSequenceState?.();
    const sequence = sequenceState?.currentSequence;
    const options = lastGeneratedOptions;
    if (!sequenceState || !sequence || !options || isRerolling) return null;
    if (!canRerollStep(sequence)) return null;

    isRerolling = true;
    try {
      const outcome = await stepReroller.rerollStep(sequence, stepNumber, options);
      if (outcome.kind === "no-other-step") {
        toast.info(t("generator_reroll_step_none"), 4000);
        return outcome.kind;
      }
      if (outcome.kind === "unsupported") {
        toast.info(t("generator_reroll_step_unsupported"), 4000);
        return outcome.kind;
      }
      pushUndoSnapshot?.(UndoOp.UPDATE_BEAT, {
        description: `Reroll step ${stepNumber}`,
      });
      lastGeneratedSequence = outcome.sequence;
      sequenceState.setCurrentSequence(outcome.sequence);
      return outcome.kind;
    } catch (error) {
      console.error("Step reroll failed:", error);
      toast.info(t("generator_reroll_step_unsupported"), 4000);
      return null;
    } finally {
      isRerolling = false;
    }
  }

  function clearError() {
    generationError = null;
  }

  function getGenerationSummary() {
    return {
      isGenerating,
      hasLastGenerated: lastGeneratedSequence !== null,
      lastGeneratedName: lastGeneratedSequence?.name || null,
      lastGeneratedSteps: lastGeneratedSequence?.steps.length || 0,
      hasError: generationError !== null,
      errorMessage: generationError,
    };
  }

  return {
    get isGenerating() {
      return isGenerating;
    },
    get lastGeneratedSequence() {
      return lastGeneratedSequence;
    },
    get lastGeneratedConfig() {
      return lastGeneratedConfig;
    },
    get generationError() {
      return generationError;
    },
    get isRerolling() {
      return isRerolling;
    },
    onGenerateClicked,
    onSpellGenerate,
    canRerollStep,
    rerollStep,
    clearError,
    getGenerationSummary,
  };
}
