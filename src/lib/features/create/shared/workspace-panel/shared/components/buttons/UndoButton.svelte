<script lang="ts">
  import { tick } from "svelte";
  import { getLocale, t } from "#lib/shared/i18n/i18n.svelte.js";
  import { getHapticFeedback } from "#lib/shared/application/get-haptic-feedback.js";
  import { UndoOperationType } from "../../../../services/undo-manager";
  import { undoTypeDescriptions as typeDescriptions } from "../../../../services/undo-descriptions";
  import type { createCreateModuleState } from "#lib/features/create/shared/state/create-module-state.svelte.js";
  import { navigationState } from "#lib/shared/navigation/state/navigation-state.svelte.js";
  import { WORKSPACE_BUTTON_ICON } from "../../workspace-button-layout";
  import UndoGlyph from "./UndoGlyph.svelte";

  type ModuleState = ReturnType<typeof createCreateModuleState>;
  type CreateModuleState = Pick<
    ModuleState,
    "canUndo" | "canRedo" | "undo" | "redo"
  > &
    Partial<Pick<ModuleState, "assembleTabState" | "undoController">>;

  // Props
  let {
    CreateModuleState,
    direction = "undo",
    onAction = () => {},
    quiet = false,
  }: {
    CreateModuleState: CreateModuleState;
    direction?: "undo" | "redo";
    onAction?: () => void;
    /** Plain surface for the phone Assemble rail, where the pictures lead. */
    quiet?: boolean;
  } = $props();

  // Resolve haptic feedback service
  const hapticService = getHapticFeedback();

  const isAssembleTab = $derived(navigationState.activeTab === "assemble");

  // Derived state for button text/tooltip
  const canAct = $derived(
    direction === "undo" ? CreateModuleState.canUndo : CreateModuleState.canRedo
  );

  const historyAction = $derived.by(() => {
    if (isAssembleTab) {
      const builder = CreateModuleState.assembleTabState?.assembleBuilderState;
      const label =
        direction === "undo" ? builder?.undoLabel : builder?.redoLabel;
      return getLocale() === "en" && label
        ? label
        : t("create_workspace_history_last_action");
    }

    const entry =
      direction === "undo"
        ? CreateModuleState.undoController?.nextUndoEntry
        : CreateModuleState.undoController?.nextRedoEntry;
    const type = entry?.type as UndoOperationType | undefined;
    if (getLocale() === "en" && entry?.metadata?.description) {
      return entry.metadata.description;
    }
    return type && typeDescriptions[type]
      ? typeDescriptions[type]()
      : t("create_workspace_history_last_action");
  });

  const historyButtonText = $derived(
    !canAct
      ? t(
          direction === "undo"
            ? "create_workspace_nothing_to_undo"
            : "create_workspace_nothing_to_redo"
        )
      : t(
          direction === "undo"
            ? "create_workspace_undo_named"
            : "create_workspace_redo_named",
          { action: historyAction }
        )
  );
  const historyTooltip = $derived(
    !canAct
      ? t(
          direction === "undo"
            ? "create_workspace_no_actions_to_undo"
            : "create_workspace_no_actions_to_redo"
        )
      : historyButtonText
  );

  // A focused button that runs out of history goes disabled, and the browser
  // drops focus to the page: the next Tab started over at the skip link. So
  // focus moves on as it goes: to the other button of the pair if that one
  // can act, else to the last step on the grid, else to the main content.
  let buttonElement = $state<HTMLButtonElement | null>(null);
  $effect.pre(() => {
    if (canAct || !buttonElement) return;
    if (document.activeElement !== buttonElement) return;
    const from = buttonElement;
    void tick().then(() => moveFocusOnFrom(from));
  });

  function moveFocusOnFrom(from: HTMLElement) {
    const active = document.activeElement;
    if (active && active !== document.body && active !== from) return;
    const partner = from.parentElement?.querySelector<HTMLButtonElement>(
      direction === "undo" ? "[data-redo-shortcut]" : "[data-undo-shortcut]"
    );
    if (partner && !partner.disabled) {
      partner.focus();
      return;
    }
    const cells = (
      from.closest(".layout-wrapper") ?? document
    ).querySelectorAll<HTMLElement>(
      ".workspace-container .step-cell:not(.invisible)"
    );
    const lastCell = cells[cells.length - 1];
    if (lastCell) {
      lastCell.focus();
      return;
    }
    const main = document.getElementById("main-content");
    if (!main) return;
    if (!main.hasAttribute("tabindex")) main.setAttribute("tabindex", "-1");
    main.focus({ preventScroll: true });
  }

  // Simple click handler
  function handleAction() {
    hapticService?.trigger("selection");
    // Only a button that held focus hands it on. Ctrl+Z with focus on the
    // page also runs this, and must leave focus where it was.
    const hadFocus =
      !!buttonElement && document.activeElement === buttonElement;
    const success =
      direction === "undo"
        ? CreateModuleState.undo()
        : CreateModuleState.redo();
    if (success) {
      onAction();
      if (hadFocus) handOnFocusIfRemoved(buttonElement);
    }
  }

  // Undo back to an empty sequence swaps the workspace for the start screen,
  // which hides or removes these buttons instead of disabling them, so focus
  // fell to the page. For a moment after the press, if focus lands on the
  // page, it goes to the same button in its new place (so Enter on Redo
  // keeps redoing), else the other button of the pair, else the first start
  // tile.
  function handOnFocusIfRemoved(from: HTMLElement | null) {
    if (!from) return;
    const deadline = performance.now() + 2500;
    const shown = (element: HTMLElement) =>
      element.isConnected &&
      !element.closest("[inert]") &&
      element.getClientRects().length > 0;
    const attempt = () => {
      const active = document.activeElement as HTMLElement | null;
      const lost =
        !active ||
        active === document.body ||
        (active === from && !shown(from));
      if (!lost) {
        if (performance.now() < deadline) requestAnimationFrame(attempt);
        return;
      }
      const usable = (selector: string) =>
        Array.from(document.querySelectorAll<HTMLButtonElement>(selector)).find(
          (button) => button !== from && !button.disabled && shown(button)
        );
      const same = usable(
        direction === "undo" ? "[data-undo-shortcut]" : "[data-redo-shortcut]"
      );
      const partner = usable(
        direction === "undo" ? "[data-redo-shortcut]" : "[data-undo-shortcut]"
      );
      const target =
        same ??
        partner ??
        Array.from(
          document.querySelectorAll<HTMLElement>(
            '[data-testid="start-placement-picker"] [data-start-morph-tile]'
          )
        ).find(shown);
      if (target) {
        target.focus();
        return;
      }
      if (performance.now() < deadline) requestAnimationFrame(attempt);
    };
    requestAnimationFrame(attempt);
  }
</script>

<button
  bind:this={buttonElement}
  type="button"
  data-undo-shortcut={direction === "undo" ? "" : undefined}
  data-redo-shortcut={direction === "redo" ? "" : undefined}
  data-undo-shortcut-label={direction === "undo" ? historyAction : undefined}
  data-redo-shortcut-label={direction === "redo" ? historyAction : undefined}
  class="undo-button"
  class:quiet
  class:disabled={!canAct}
  onclick={handleAction}
  disabled={!canAct}
  title={historyTooltip}
  aria-label={historyButtonText}
  data-ghost={direction === "undo" && canAct ? "safe" : undefined}
  data-ghost-kind={direction === "undo" ? "undo" : undefined}
  data-ghost-label={direction === "undo"
    ? t("create_workspace_undo")
    : undefined}
>
  <UndoGlyph size={20} {direction} />
  <span class="workspace-action-label" aria-hidden="true">
    {WORKSPACE_BUTTON_ICON[direction].visibleLabel}
  </span>
</button>

<style>
  .undo-button {
    display: flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    width: var(--workspace-action-width, var(--min-touch-target));
    min-width: var(--min-touch-target);
    height: var(--min-touch-target);
    gap: var(--workspace-action-gap, 0);
    padding-inline: var(--workspace-action-padding-inline, 0);
    border: none;
    border-radius: var(--workspace-action-radius, 50%);
    cursor: pointer;
    transition:
      transform var(--duration-emphasis) var(--ease-standard),
      background var(--duration-fast) var(--ease-standard),
      border-color var(--duration-fast) var(--ease-standard),
      box-shadow var(--duration-fast) var(--ease-standard),
      var(--transition-control-shape);
    font-size: var(--font-size-lg);
    color: var(--theme-text);

    /* Purple gradient matching SaveToLibraryButton */
    background: linear-gradient(
      135deg,
      var(--theme-accent-strong) 0%,
      color-mix(
          in srgb,
          var(--theme-accent-strong) 85%,
          var(--theme-accent-strong)
        )
        100%
    );
    border: 1px solid
      color-mix(in srgb, var(--theme-accent-strong) 30%, transparent);
    box-shadow: 0 4px 12px
      color-mix(in srgb, var(--theme-accent-strong) 40%, transparent);
  }

  .workspace-action-label {
    display: var(--workspace-action-label-display, none);
    font-size: var(--font-size-min, 14px);
    font-weight: 650;
    line-height: 1;
    white-space: nowrap;
    opacity: 0;
    transition: var(--transition-control-label);

    @starting-style {
      opacity: 0;
    }
  }

  @container create-workspace (min-width: 768px) {
    .undo-button {
      width: auto;
      gap: 8px;
      padding-inline: 16px;
      border-radius: 999px;
    }

    .workspace-action-label {
      display: inline;
      opacity: 1;
    }
  }

  .undo-button:hover:not(:disabled) {
    transform: scale(1.05);
    background: linear-gradient(
      135deg,
      color-mix(
          in srgb,
          var(--theme-accent-strong) 85%,
          var(--theme-accent-strong)
        )
        0%,
      color-mix(
          in srgb,
          var(--theme-accent-strong) 70%,
          var(--theme-accent-strong)
        )
        100%
    );
    box-shadow: 0 6px 16px
      color-mix(in srgb, var(--theme-accent-strong) 60%, transparent);
  }

  .undo-button.quiet {
    background: var(--theme-card-bg);
    border: 1px solid var(--theme-stroke);
    box-shadow: none;
  }

  .undo-button.quiet:hover:not(:disabled) {
    background: var(--theme-card-hover-bg);
    box-shadow: none;
  }

  /* Quiet keeps the familiar purple on the icon only. */
  .undo-button.quiet :global(.undo-glyph) {
    color: color-mix(in srgb, var(--theme-accent-strong) 62%, white);
  }

  .undo-button:active:not(:disabled) {
    transform: scale(0.95);
    transition-duration: var(--duration-instant);
  }

  .undo-button:focus-visible {
    outline: 2px solid var(--theme-accent);
    outline-offset: 2px;
  }

  /* With nothing to act on, the button sits pressed flat and keeps its slot,
     like the step editor's steppers at a limit. A faded purple disc read as a
     softer live button on phones. A tap lands on it and does nothing instead
     of falling through to whatever is underneath. The same look covers the
     pair while a preview plays, when its wrapper is inert. */
  .undo-button:disabled,
  .undo-button.disabled,
  :global([inert]) .undo-button {
    background: transparent;
    border-color: var(--theme-stroke);
    box-shadow: none;
    color: var(--theme-text-dim);
    cursor: default;
  }

  .undo-button:disabled :global(.undo-glyph),
  .undo-button.disabled :global(.undo-glyph),
  :global([inert]) .undo-button :global(.undo-glyph) {
    color: var(--theme-text-dim);
  }

  @media (prefers-reduced-motion: reduce) {
    .undo-button {
      transition: none;
    }
  }
</style>
