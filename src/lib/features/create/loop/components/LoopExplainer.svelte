<!-- LoopExplainer - "What is a LOOP?" Opens by itself on a first visit and
     behind the question mark after that. Its one way on, "Build a LOOP",
     stands under the lesson in the dialog's footer, so it shows on every
     screen; on a short one the lesson's card gives up the height. -->
<script lang="ts">
  import BaseModal from "#lib/shared/foundation/ui/modal/BaseModal.svelte";
  import ModalFooter from "#lib/shared/foundation/ui/modal/ModalFooter.svelte";
  import ModalHeader from "#lib/shared/foundation/ui/modal/ModalHeader.svelte";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { getLoopBuilderContext } from "../context/loop-builder-context";
  import LoopLesson from "./LoopLesson.svelte";

  const { state: loop } = getLoopBuilderContext();
</script>

<BaseModal
  open={loop.explaining}
  onclose={loop.closeExplainer}
  size="fit"
  class="loop-explainer"
  labelledBy="loop-explain-dialog-title"
>
  {#snippet header()}
    <ModalHeader
      id="loop-explain-dialog-title"
      title={t("create_loop_explain_title")}
      iconColor="var(--loop-tab)"
      onClose={loop.closeExplainer}
    />
  {/snippet}
  <div class="dialog-body">
    <div class="dialog-room"><LoopLesson /></div>
    <p class="stands">{t("create_loop_explain_stands")}</p>
  </div>
  {#snippet footer()}
    <ModalFooter noBorder>
      <button type="button" class="go" onclick={loop.closeExplainer}>
        <i class="fas fa-repeat" aria-hidden="true"></i>
        <span>{t("create_loop_explain_go")}</span>
      </button>
    </ModalFooter>
  {/snippet}
</BaseModal>

<style>
  .go {
    display: inline-flex;
    flex: none;
    align-self: center;
    align-items: center;
    gap: 0.5rem;
    height: 2.75rem;
    padding: 0 1.5rem;
    border: 1px solid color-mix(in srgb, var(--loop-tab) 60%, transparent);
    border-radius: 1.375rem;
    background: color-mix(in srgb, var(--loop-tab) 25%, transparent);
    color: var(--theme-text);
    font: inherit;
    font-size: var(--font-size-base, 16px);
    font-weight: 600;
    cursor: pointer;
    transition: background-color var(--duration-fast) var(--ease-out);
  }

  .go i {
    color: var(--loop-tab);
  }

  .go:focus-visible {
    outline: 2px solid var(--theme-accent);
    outline-offset: 2px;
  }

  @media (hover: hover) {
    .go:hover {
      background: color-mix(in srgb, var(--loop-tab) 35%, transparent);
    }
  }

  /* The body never scrolls: it hands its height down to the lesson, which
     shrinks to what is left once the title, the line under it and the
     button have their room. */
  :global(dialog.loop-explainer .modal-body) {
    display: flex;
    flex-direction: column;
  }

  .dialog-body {
    display: flex;
    flex: 0 1 auto;
    flex-direction: column;
    gap: 0.75rem;
    min-height: 0;
    padding: 1.25rem 1.25rem 0;
  }

  .dialog-room {
    display: flex;
    flex: 0 1 min(28rem, 56dvh);
    flex-direction: column;
  }

  /* A landscape phone has little height: the frame around the lesson draws in
     so the card keeps its readable size and the button stays in view. */
  @media (max-height: 26rem) {
    :global(dialog.loop-explainer .modal-header) {
      padding-block: 0.5rem;
    }

    :global(dialog.loop-explainer .modal-footer) {
      padding-block: 0.5rem;
    }

    .dialog-body {
      gap: 0.5rem;
      padding-top: 0.5rem;
    }
  }

  .stands {
    margin: 0;
    color: var(--theme-text-dim);
    font-size: var(--font-size-min, 14px);
    text-align: center;
    text-wrap: balance;
  }
</style>
