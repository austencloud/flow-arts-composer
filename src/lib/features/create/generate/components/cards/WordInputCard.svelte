<!--
WordInputCard.svelte - Compact word input card for the generator grid
Empty = random generation. Typed word = spell that word.
Replaces the old GenerationModeCard (Freeform/Spell toggle).
-->
<script lang="ts">
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { getGreekSymbol } from "#lib/shared/keyboard/services/greek-key-mapper.js";
  import { onMount } from "svelte";
  import CardHeader from "./shared/CardHeader.svelte";
  import {
    uppercasePreservingGreek,
    insertAtCursor,
  } from "#lib/shared/keyboard/domain/greek-input-helpers.js";

  let {
    wordValue = "",
    onWordChange,
    onWordSubmit,
    disabled = false,
    color = "linear-gradient(135deg, #8b5cf6 0%, #7c3aed 50%, #6d28d9 100%)",
    shadowColor = "270deg 70% 55%",
    gridColumnSpan = 2,
    cardIndex = 0,
    headerFontSize = "var(--font-size-compact, 12px)",
    isMobile = false,
    onOpenOverlay,
  } = $props<{
    wordValue?: string;
    onWordChange?: (value: string) => void;
    onWordSubmit?: () => void;
    disabled?: boolean;
    color?: string;
    shadowColor?: string;
    gridColumnSpan?: number;
    cardIndex?: number;
    headerFontSize?: string;
    isMobile?: boolean;
    onOpenOverlay?: () => void;
  }>();

  onMount(() => {});

  const hasWord = $derived(wordValue.trim().length > 0);

  function handleInput(event: Event) {
    const target = event.target as HTMLInputElement;
    const uppercased = uppercasePreservingGreek(target.value);
    if (target.value !== uppercased) {
      target.value = uppercased;
    }
    onWordChange?.(uppercased);
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.key === "Enter" && wordValue.trim()) {
      event.preventDefault();
      onWordSubmit?.();
      return;
    }

    if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey)
      return;
    if (event.code.startsWith("Numpad") && !event.getModifierState("NumLock"))
      return;

    const symbol = getGreekSymbol(event.code);
    if (!symbol) return;

    event.preventDefault();
    const input = event.target as HTMLInputElement;
    const cursor = input.selectionStart ?? wordValue.length;
    const result = insertAtCursor(wordValue, symbol, cursor);
    const uppercased = uppercasePreservingGreek(result.value);

    input.value = uppercased;
    input.setSelectionRange(result.cursor, result.cursor);
    onWordChange?.(uppercased);
  }
</script>

<div
  class="word-input-card"
  class:has-word={hasWord}
  class:mobile={isMobile}
  style="
    --card-bg: {color};
    --card-shadow-color: {shadowColor};
    animation-delay: {cardIndex * 60}ms;
  "
>
  <CardHeader title={t("create_ui_word")} {headerFontSize} />

  <div class="input-row">
    {#if isMobile && onOpenOverlay}
      <!-- Phones type in the overlay, so the card holds one real button that
           opens it. Its tap area stretches over the whole card. -->
      <button
        type="button"
        class="word-field word-button"
        onclick={onOpenOverlay}
        aria-label={t("create_deep_enter_word_aria")}
        {disabled}
      >
        {#if hasWord}
          {wordValue}
        {:else}
          <span class="word-placeholder" aria-hidden="true">A-Z</span>
        {/if}
      </button>
    {:else}
      <input
        name="generation-word"
        type="text"
        class="word-field"
        placeholder="A-Z"
        value={wordValue}
        oninput={handleInput}
        onkeydown={handleKeydown}
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        {disabled}
      />
    {/if}
  </div>
</div>

<style>
  .word-input-card {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    justify-content: center;
    width: 100%;
    height: 100%;
    background: var(--card-bg);
    border-radius: 20px;
    padding: 6px 8px 8px;
    gap: 2px;
    position: relative;
    overflow: hidden;
    transition: box-shadow var(--duration-emphasis) var(--ease-standard);
  }

  .word-input-card.mobile {
    cursor: pointer;
  }

  .word-button {
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    white-space: nowrap;
    cursor: pointer;
  }

  /* The whole card takes the tap, as it did before the button. */
  .word-button::after {
    content: "";
    position: absolute;
    inset: 0;
  }

  .word-placeholder {
    color: rgba(255, 255, 255, 0.35);
    font-weight: 500;
    letter-spacing: 2px;
  }

  .input-row {
    display: flex;
    align-items: center;
    flex: 1;
    min-height: 0;
  }

  .word-field {
    flex: 1;
    min-width: 0;
    background: rgba(0, 0, 0, 0.2);
    border: 1.5px solid var(--theme-stroke-strong, rgba(255, 255, 255, 0.2));
    border-radius: 10px;
    color: white;
    font-size: var(--card-text-size, clamp(14px, 2vmin, 22px));
    font-weight: 700;
    letter-spacing: 1.5px;
    text-align: center;
    padding: 2px 6px;
    height: 100%;
    font-family: inherit;
    transition: border-color var(--duration-fast) var(--ease-standard);
  }

  .word-field:focus:not(:focus-visible) {
    outline: none;
  }

  .word-field::placeholder {
    color: rgba(255, 255, 255, 0.35);
    font-weight: 500;
    letter-spacing: 2px;
  }

  .word-field:focus {
    border-color: var(--theme-stroke-strong, rgba(255, 255, 255, 0.5));
    background: rgba(0, 0, 0, 0.3);
  }

  .word-field:focus-visible {
    border-color: var(--theme-stroke-strong, rgba(255, 255, 255, 0.5));
    outline: 2px solid white;
    outline-offset: 1px;
  }

  .word-field:disabled {
    opacity: 0.5;
  }

  /* A short phone with a sequence showing leaves this card about 40px tall:
     the title's 14px line and the 32px button stacked into each other. Under
     64px the title sits beside the field, as it does on a wide panel. */
  @container generate-card (height < 64px) {
    .word-input-card {
      flex-direction: row;
      align-items: center;
      gap: 0.375rem;
    }

    /* The header is an inline-size container with no content width of its
       own, so it gets room for its one word, as on the wide panel. */
    .word-input-card :global(.card-header-container) {
      flex: 0 0 3.5rem;
      width: 3.5rem;
    }

    /* Spanish and Portuguese titles need about 53px; the header's side
       padding would leave them 44 and cut "PALABRA" short. */
    .word-input-card :global(.card-header) {
      padding-inline: 0;
    }

    .input-row {
      flex: 1 1 auto;
      align-self: stretch;
      min-width: 0;
    }

    .word-field {
      height: auto;
      min-height: 0;
      align-self: stretch;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .word-input-card,
    .word-field {
      transition: none;
    }
  }
</style>
