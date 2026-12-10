<script lang="ts">
  import { actionIconClass } from "#lib/shared/ui/icons/action-icons.js";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import type { Snippet } from "svelte";
  import PanelButton from "#lib/shared/components/panel/PanelButton.svelte";
  import PanelState from "#lib/shared/components/panel/PanelState.svelte";
  import SmartCollectionRuleSummary from "#lib/features/library/components/SmartCollectionRuleSummary.svelte";
  import type { SmartFilterSpec } from "#lib/shared/library/domain/models/collection.js";
  import BrowseHeaderSlot from "#lib/features/browse/shared/components/BrowseHeaderSlot.svelte";
  import { tryGetBrowseHeaderContext } from "#lib/shared/browse/context/browse-header-context.js";
  import { tryGetBrowseQueryContext } from "#lib/shared/browse/state/browse-query-state.svelte.js";

  interface Props {
    name?: string;
    description?: string;
    icon?: string;
    color?: string;
    spec?: SmartFilterSpec | null;
    matchCount?: number | null;
    contentFirst?: boolean;
    backLabel?: string;
    loading?: boolean;
    error?: boolean;
    readOnly?: boolean;
    showBack?: boolean;
    /**
     * A side-by-side layout shows this surface beside its list, so it keeps
     * its own head instead of handing the name and actions to the Browse bar.
     */
    embedded?: boolean;
    editing?: boolean;
    onBack?: () => void;
    onEdit?: () => void;
    onOptions?: (event: MouseEvent) => void;
    onRetry?: () => void;
    titleEditor?: Snippet;
    children?: Snippet;
  }

  let {
    name = t("browse_verified_smart_collection"),
    description,
    icon = "fa-wand-magic-sparkles",
    color = "var(--theme-accent, #8b6cff)",
    spec = null,
    matchCount = null,
    contentFirst = false,
    backLabel = t("tab_library_collections"),
    loading = false,
    error = false,
    readOnly = false,
    showBack = true,
    embedded = false,
    editing = false,
    onBack,
    onEdit,
    onOptions,
    onRetry,
    titleEditor,
    children,
  }: Props = $props();

  const sourceLabel = $derived(
    spec?.source === "my-library"
      ? t("browse_verified_my_library")
      : t("browse_audit_community")
  );
  const empty = $derived(!loading && !error && matchCount === 0);
  // The scope bar's words narrow the matches too; when they empty the list,
  // say so rather than blaming the rule.
  const browseQuery = tryGetBrowseQueryContext();
  const searchText = $derived(browseQuery?.search.trim() ?? "");
  // Inside Browse the bar owns the name, the title editor and the actions.
  const header = tryGetBrowseHeaderContext();
  const inBar = $derived(!!header && !embedded);
</script>

{#snippet headActions()}
  {#if !readOnly && !editing}
    <div class="head-actions" style:--smart-color={color}>
      {#if onEdit}
        <PanelButton
          variant="secondary"
          ariaLabel={t("browse_verified_edit_smart_rule")}
          onclick={onEdit}
        >
          <i class="fas fa-sliders" aria-hidden="true"></i>
          <span class="edit-label">{t("browse_ui_edit_rule")}</span>
        </PanelButton>
      {/if}
      {#if onOptions}
        <button
          type="button"
          class="icon-button"
          aria-label={t("browse_ui_smart_collection_options")}
          onclick={onOptions}
        >
          <i class={actionIconClass("more")} aria-hidden="true"></i>
        </button>
      {/if}
    </div>
  {/if}
{/snippet}

{#if inBar}
  <BrowseHeaderSlot
    leaf={name}
    leafContent={editing && titleEditor ? titleEditor : null}
    actions={headActions}
    accent={color}
  />
{/if}

<section
  class="smart-detail"
  class:content-first={contentFirst}
  style:--smart-color={color}
  aria-label={name}
>
  {#if contentFirst}
    {#if !inBar && showBack && onBack}
      <div class="content-first-back">
        <button
          type="button"
          class="icon-button back-button"
          aria-label={t("browse_verified_back_to", { destination: backLabel })}
          onclick={onBack}
        >
          <i class={actionIconClass("back")} aria-hidden="true"></i>
          <span>{backLabel}</span>
        </button>
      </div>
    {/if}
  {:else if inBar}
    <div class="detail-meta">
      <span class="collection-icon" aria-hidden="true">
        <i class={`fas ${icon}`}></i>
      </span>
      <div class="title-block">
        {#if readOnly}
          <span class="built-in-badge">
            <i class="fas fa-lock" aria-hidden="true"></i>
            {t("browse_audit_built_in")}
          </span>
        {/if}
        <p>
          {description ??
            (readOnly
              ? t("browse_verified_builtin_smart_description")
              : t("browse_verified_smart_description"))}
        </p>
      </div>
    </div>
  {:else}
    <header class="detail-head">
      {#if showBack && onBack}
        <button
          type="button"
          class="icon-button back-button"
          aria-label={t("browse_ui_back_to_collections")}
          onclick={onBack}
        >
          <i class={actionIconClass("back")} aria-hidden="true"></i>
          <span>{backLabel}</span>
        </button>
      {/if}

      <span class="collection-icon" aria-hidden="true">
        <i class={`fas ${icon}`}></i>
      </span>

      {#if editing && titleEditor}
        <div class="title-editor">
          {@render titleEditor()}
        </div>
      {:else}
        <div class="title-block">
          <div class="title-line">
            <h2>{name}</h2>
            {#if readOnly}
              <span class="built-in-badge">
                <i class="fas fa-lock" aria-hidden="true"></i>
                {t("browse_audit_built_in")}
              </span>
            {/if}
          </div>
          <p>
            {description ??
              (readOnly
                ? t("browse_verified_builtin_smart_description")
                : t("browse_verified_smart_description"))}
          </p>
        </div>
      {/if}

      {@render headActions()}
    </header>
  {/if}

  {#if spec && !contentFirst}
    <div class="rule-wrap">
      <SmartCollectionRuleSummary
        {spec}
        {matchCount}
        builtIn={readOnly}
        countUnavailable={error}
      />
    </div>
  {/if}

  <div class="detail-body">
    {#if error}
      <PanelState
        type="error"
        title={t("browse_ui_couldn_t_load_this_smart_collection")}
        message={t("browse_verified_check_connection")}
        onretry={onRetry}
      />
    {:else if loading}
      <PanelState
        type="loading"
        title={t("browse_ui_checking_the_saved_rule")}
        message={t("browse_verified_looking_for_matches", {
          source: sourceLabel,
        })}
      />
    {:else if empty}
      {#if searchText}
        <PanelState
          type="empty"
          icon="fa-magnifying-glass"
          title={t("browse_scope_no_search_matches", { query: searchText })}
        >
          {#snippet actions()}
            <PanelButton
              variant="secondary"
              onclick={() => browseQuery?.setSearch("")}
            >
              {t("browse_clear_search")}
            </PanelButton>
          {/snippet}
        </PanelState>
      {:else if !readOnly && onEdit}
        <PanelState
          type="empty"
          icon="fa-wand-magic-sparkles"
          title={t("browse_ui_no_sequences_match_this_rule")}
          message={t("browse_verified_rule_no_matches")}
        >
          {#snippet actions()}
            <PanelButton variant="primary" onclick={onEdit}>
              <i class="fas fa-sliders" aria-hidden="true"></i>
              {t("browse_ui_edit_rule")}
            </PanelButton>
          {/snippet}
        </PanelState>
      {:else}
        <PanelState
          type="empty"
          icon="fa-wand-magic-sparkles"
          title={t("browse_ui_no_sequences_match_this_rule")}
          message={t("browse_verified_builtin_rule_no_matches")}
        />
      {/if}
    {:else if children}
      {@render children()}
    {/if}
  </div>
</section>

<style>
  .smart-detail {
    container: smart-detail / inline-size;
    display: flex;
    width: 100%;
    height: 100%;
    min-height: 0;
    flex-direction: column;
    background:
      radial-gradient(
        circle at 92% 0%,
        color-mix(in srgb, var(--smart-color) 8%, transparent),
        transparent 30cqi
      ),
      var(--theme-bg, transparent);
  }

  .detail-head {
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    gap: 12px;
    padding: clamp(12px, 2cqi, 20px);
  }

  /* With the Browse bar carrying the name and actions, the first row of the
     content keeps the icon, the built-in badge and the description. */
  .detail-meta {
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    gap: 12px;
    padding: clamp(10px, 1.6cqi, 16px) clamp(12px, 2cqi, 20px) 0;
  }

  .detail-meta .title-block {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .detail-meta .title-block p {
    margin: 0;
  }

  @container browse-header (max-width: 560px) {
    .edit-label {
      display: none;
    }

    .head-actions :global(.panel-btn) {
      width: 44px;
      padding: 0;
    }
  }

  .icon-button {
    display: inline-flex;
    width: 44px;
    height: 44px;
    min-width: 44px;
    min-height: 44px;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    border: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.12));
    border-radius: 12px;
    background: var(--theme-card-bg, rgba(255, 255, 255, 0.05));
    color: var(--theme-text, white);
    cursor: pointer;
  }

  .icon-button:hover {
    border-color: color-mix(in srgb, var(--smart-color) 45%, transparent);
    background: color-mix(
      in srgb,
      var(--smart-color) 10%,
      var(--theme-card-bg, transparent)
    );
  }

  .icon-button:focus-visible {
    outline: 2px solid var(--smart-color);
    outline-offset: 2px;
  }

  .collection-icon {
    display: inline-flex;
    width: 48px;
    height: 48px;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    border: 1px solid color-mix(in srgb, var(--smart-color) 35%, transparent);
    border-radius: 14px;
    background: color-mix(in srgb, var(--smart-color) 18%, transparent);
    color: color-mix(in srgb, var(--smart-color) 78%, white);
    font-size: 18px;
  }

  .title-block,
  .title-editor {
    min-width: 0;
    flex: 1;
  }

  .title-line {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 8px;
  }

  .title-block h2 {
    min-width: 0;
    margin: 0;
    overflow: hidden;
    color: var(--theme-text, white);
    font-size: clamp(18px, 3cqi, 26px);
    font-weight: 750;
    letter-spacing: -0.015em;
    line-height: 1.15;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* Two lines, not one: the Arabic and German sentences run longer than the
     English and were cut off mid-word on a phone. A long typed description
     still stops after the second line. */
  .title-block p {
    display: -webkit-box;
    margin: 4px 0 0;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.64));
    font-size: var(--font-size-sm, 14px);
    line-height: 1.35;
  }

  .built-in-badge {
    display: inline-flex;
    min-height: 28px;
    flex-shrink: 0;
    align-items: center;
    gap: 6px;
    padding: 5px 9px;
    border: 1px solid color-mix(in srgb, var(--smart-color) 30%, transparent);
    border-radius: 999px;
    background: color-mix(in srgb, var(--smart-color) 11%, transparent);
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.78));
    font-size: var(--font-size-compact, 12px);
    font-weight: 600;
    white-space: nowrap;
  }

  .head-actions {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 8px;
  }

  .rule-wrap {
    flex: 0 0 auto;
    padding: 0 clamp(12px, 2cqi, 20px) clamp(12px, 2cqi, 18px);
  }

  .detail-body {
    flex: 1;
    min-height: 0;
    overflow: hidden;
    border-top: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.08));
  }

  .content-first .detail-body {
    border-top: 0;
  }

  .content-first-back {
    flex: 0 0 auto;
    padding: 8px 12px;
    border-bottom: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.08));
  }

  .content-first-back .back-button {
    width: auto;
    gap: 8px;
    padding: 0 12px;
    font-family: inherit;
    font-size: var(--font-size-sm, 14px);
    font-weight: 650;
  }

  .detail-head .back-button {
    width: auto;
    gap: 7px;
    padding: 0 12px;
    font-size: var(--font-size-sm, 14px);
    font-weight: 650;
  }

  @container smart-detail (max-width: 560px) {
    .detail-head {
      gap: 8px;
      padding: 10px;
    }

    .content-first-back {
      padding: 6px 10px;
    }

    .collection-icon {
      width: 44px;
      height: 44px;
      border-radius: 12px;
      font-size: 16px;
    }

    /* The one-line description survives on phones — hiding it left built-in
       collections explained by nothing but a padlock (audit X-18). */
    .title-block p {
      font-size: var(--font-size-compact, 12px);
    }

    .built-in-badge {
      min-height: 24px;
      padding: 4px 7px;
    }

    .edit-label {
      display: none;
    }

    .head-actions :global(.panel-btn) {
      width: 44px;
      padding: 0;
    }

    .rule-wrap {
      padding: 0 10px 10px;
    }
  }

  @container smart-detail (max-width: 520px) {
    .detail-head .back-button {
      width: 44px;
      padding: 0;
    }

    .detail-head .back-button span {
      display: none;
    }
  }

  @container smart-detail (max-width: 410px) {
    .collection-icon {
      display: none;
    }

    /* Keep the words: a lone padlock with clipped transparent text was an
       unlabeled glyph on phones (audit X-18). */
    .built-in-badge {
      min-height: 22px;
      gap: 4px;
      padding: 3px 6px;
      font-size: 11px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .icon-button {
      transition: none;
    }
  }
</style>
