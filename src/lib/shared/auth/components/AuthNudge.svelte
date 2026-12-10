<script lang="ts">
  import type { AuthNudgeTrigger } from "../domain/auth-nudge-trigger";
  import { authNudgeCopy } from "../domain/auth-prompt-copy";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import PanelButton from "#lib/shared/components/panel/PanelButton.svelte";

  interface Props {
    trigger: AuthNudgeTrigger;
    /** Overrides the trigger's default copy (e.g. a per-config lock reason). */
    text?: string;
    /** Stable id for a modal wrapper's aria-labelledby relationship. */
    textId?: string;
    onCreateAccount: () => void;
    onLogin: () => void;
    onDismiss: () => void;
  }

  let {
    trigger,
    text: textOverride,
    textId,
    onCreateAccount,
    onLogin,
    onDismiss,
  }: Props = $props();

  const text = $derived(textOverride ?? authNudgeCopy(trigger));
</script>

<div class="auth-nudge" role="alert">
  <span class="auth-nudge-glyph" aria-hidden="true">
    <i class="fa-solid fa-wand-magic-sparkles"></i>
  </span>

  <p id={textId} class="auth-nudge-text">{text}</p>

  <!-- The same panel buttons and the same "Sign in" word as the Settings
       guest card and the side bar, so a guest meets one account prompt. -->
  <div class="auth-nudge-actions">
    <PanelButton variant="primary" onclick={onCreateAccount}>
      {t("auth_nudge_create_account")}
    </PanelButton>
    <PanelButton variant="secondary" onclick={onLogin}>
      {t("nav_ui_sign_in")}
    </PanelButton>
  </div>
  <PanelButton variant="quiet" size="compact" onclick={onDismiss}>
    {t("auth_nudge_not_now")}
  </PanelButton>
</div>

<style>
  /*
    The card owns NO backdrop. It renders identically as a centered modal
    (wrapped in BaseModal at the 3 overlay sites) and inline inside
    .module-gate (ModuleRenderer). Stable width + a reserved glyph slot keep
    it from reflowing as the trigger text / CTA label changes.
  */
  .auth-nudge {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 16px;

    width: min(384px, 100%);
    max-width: 384px;
    padding: 28px 24px 20px;
    margin: 0 auto;

    background: var(--theme-panel-bg, rgba(22, 24, 32, 0.82));
    border: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.12));
    border-radius: var(--radius-xl, 20px);
  }

  /* Leading accent glyph — "unlock more". Fixed box, no layout shift. */
  .auth-nudge-glyph {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 48px;
    height: 48px;
    flex: 0 0 48px;
    border-radius: 50%;
    font-size: 20px;
    color: var(--theme-accent, #6366f1);
    background: color-mix(
      in srgb,
      var(--theme-accent, #6366f1) 16%,
      transparent
    );
    border: 1px solid
      color-mix(in srgb, var(--theme-accent, #6366f1) 32%, transparent);
  }

  .auth-nudge-text {
    color: var(--theme-text, #ffffff);
    font-size: var(--font-size-min, 14px);
    line-height: 1.55;
    margin: 0;
    text-wrap: balance;
  }

  .auth-nudge-actions {
    display: flex;
    align-items: stretch;
    justify-content: center;
    gap: 10px;
    width: 100%;
    margin-top: 4px;
  }

  /* Equal-width pair so the row reads as two peer choices. */
  .auth-nudge-actions > :global(*) {
    flex: 1 1 0;
    min-width: 0;
  }
</style>
