<script lang="ts">
  /**
   * LOOP tab root. The tab is Construct with a LOOP goal on top: Construct's
   * own sequence, pickers, step editor, undo and Play, with a bar that names
   * the kind of LOOP, says whether the steps can become it, and makes it.
   */
  import { browser } from "$app/env";
  import { getCreateModuleContext } from "#lib/features/create/shared/context/create-module-context.js";
  import { UndoOperationType } from "#lib/features/create/shared/services/undo-manager.js";
  import { getErrorHandler } from "#lib/shared/application/get-error-handler.js";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { showToast } from "#lib/shared/toast/state/toast-state.svelte.js";
  import type {
    LoopGoalDisplay,
    RunsFold,
  } from "#lib/shared/create/domain/loop-goal-display.js";
  import { onDestroy, type Snippet } from "svelte";
  import LoopWorkbench from "./components/LoopWorkbench.svelte";
  import { setLoopBuilderContext } from "./context/loop-builder-context";
  import { recipeLook } from "./domain/loop-families";
  import { getLoopStepWorkshop } from "./get-loop-step-workshop";
  import { createLoopTabMemory } from "./services/loop-tab-memory";
  import {
    createLoopGoalState,
    type LoopGoalState,
  } from "./state/loop-goal-state.svelte";

  let { tools }: { tools: Snippet<[boolean]> } = $props();

  const {
    CreateModuleState: createModuleState,
    panelState,
    handlers,
  } = getCreateModuleContext();

  /** What the step grid shows of the LOOP being built. */
  function goalOnGrid(loop: LoopGoalState): LoopGoalDisplay {
    const pending = $derived.by(() => {
      if (loop.stepCount === 0 || loop.made) return null;
      const ready = loop.stage === "ready";
      const info = recipeLook(loop.recipe, ready ? loop.form : null);
      return {
        count: loop.stepCount,
        steps: loop.nextPart,
        ready,
        maker: {
          label: t("create_loop_make"),
          icon: info.icon,
          color: info.color,
          ink: info.ink,
          enabled: ready ? !loop.preparing : loop.marks && !loop.noneClose,
          asking: loop.closing,
          press: loop.make,
        },
      };
    });
    const fold = $derived.by((): RunsFold | null => {
      const folded = loop.fold;
      if (!folded) return null;
      return {
        shown: folded.shown,
        total: folded.total,
        open: folded.open,
        line: t("create_loop_runs_line", { count: folded.runs }),
        count: t("shared_controls_step_count", { count: folded.total }),
        toggle: loop.toggleFold,
      };
    });
    return {
      get pending() {
        return pending;
      },
      get partLength() {
        return loop.made?.partLength ?? null;
      },
      get fold() {
        return fold;
      },
      get openedFrom() {
        return loop.openedFrom;
      },
    };
  }

  function init(): "ready" | "waiting" | "failed" {
    if (!browser) return "waiting";
    try {
      const workshop = getLoopStepWorkshop();
      // Looked up on every use: Construct's state can arrive after this tab.
      const shared = () => createModuleState.getSequenceStateForTab("loop");
      const state = createLoopGoalState({
        workshop,
        memory: createLoopTabMemory(),
        source: {
          get sequence() {
            return shared().currentSequence;
          },
          apply(next) {
            const sequenceState = shared();
            createModuleState.pushUndoSnapshotForSequenceState(
              UndoOperationType.EXTEND_SEQUENCE,
              sequenceState
            );
            sequenceState.setCurrentSequence(next);
          },
          replace(next) {
            shared().setCurrentSequence(next);
          },
          startOver() {
            handlers.requestClearSequence();
          },
          get picked() {
            const sequenceState = shared();
            const one = sequenceState.selectedStepNumber;
            const many = [...sequenceState.selectedStepNumbers];
            return one === null ? many : [one, ...many];
          },
          clearSelection() {
            const sequenceState = shared();
            // Picking several steps keeps them in a list of their own.
            if (sequenceState.isMultiSelectMode) {
              sequenceState.exitMultiSelectMode();
            }
            sequenceState.clearSelection();
          },
        },
        onFailure(_what, error) {
          showToast(t("create_loop_cannot_make"), error ? "error" : "info");
          if (error) console.error("[LOOP tab]", error);
        },
      });
      setLoopBuilderContext({ state, workshop });
      panelState.setLoopGoal(goalOnGrid(state));
      return "ready";
    } catch (err) {
      const failure = err instanceof Error ? err : new Error(String(err));
      getErrorHandler().showUserError({
        message: t("create_loop_start_failed"),
        technicalDetails: failure.message,
        error: failure,
        severity: "error",
        context: { module: "create", tab: "loop", action: "initialize" },
      });
      return "failed";
    }
  }

  const status = init();
  onDestroy(() => panelState.setLoopGoal(null));
</script>

{#if status === "ready"}
  <LoopWorkbench {tools} />
{:else if status === "failed"}
  <p class="failed" role="alert">{t("create_loop_start_failed")}</p>
{/if}

<style>
  .failed {
    display: grid;
    height: 100%;
    margin: 0;
    padding: 1.5rem;
    place-items: center;
    color: var(--theme-text-dim);
    text-align: center;
  }
</style>
