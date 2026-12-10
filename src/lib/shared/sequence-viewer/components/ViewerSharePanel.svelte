<!--
  ViewerSharePanel.svelte

  Share, as part of the viewer layout rather than a dialog over it. The panel
  takes the inspector track and the stage beside it keeps playing, so the
  person sees exactly what they are sharing while they decide where it goes.
  The rail picks what is shared (Card, 2D, Tunnel, Post Studio, ...); this
  panel only offers where: a link, a file, the OS share sheet, or a friend.

  Download leads: a file is the share most people want, so it is the one
  primary action. Link, the system share sheet, Publish and Send to a friend
  sit in a row under it, the same choices Create's share sheet offers.

  Send to a friend swaps the panel to the people list, with Back to return.
  Austen, 2026-10-21: the list was always open, boxed with its own scrollbar,
  and "we don't know if people want to do that." So nobody's conversations
  load until that button asks for them.

  On the 2D animation Download renders right here: the line under it says
  what it will make, Settings opens the Export page that decides that, and
  the button carries the render's progress. In 3D it hands over the film
  already recorded on the stage, or reads "Record a take" when there is none.
  On the card it hands over the card file at once. Other views still
  prepare their file in the share sheet.
-->
<script lang="ts">
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import PanelButton from "#lib/shared/components/panel/PanelButton.svelte";
  import type { SequenceSendSession } from "#lib/shared/inbox/state/send-sequence-state.svelte.js";
  import SendSequenceWorkspace from "./SendSequenceWorkspace.svelte";
  import { flyFade } from "#lib/shared/transitions/motion.js";
  import { DURATION } from "#lib/shared/transitions/transitions.js";
  import { tick } from "svelte";
  import { getUrlQRCodeGenerator } from "#lib/shared/qr/get-qr-code-generator.js";
  import {
    shareChoiceIn,
    shareChoicesFor,
  } from "#lib/shared/share/domain/share-choices.js";

  // The words, icons and order come from the list both Share menus read.
  const DOWNLOAD = shareChoiceIn("viewer", "download");
  const SHOW_QR = shareChoiceIn("viewer", "show-qr");

  interface Props {
    /** The view on stage, as the rail names it. */
    subject: { label: string; icon: string };
    /** What Download produces from that view, e.g. "Card image" or "Video". */
    downloadLabel: string;
    /** Replaces "Download <label>" when the primary action is something else,
     *  e.g. "Record a take" before a 3D film exists. */
    downloadText?: string;
    /** Font Awesome icon for that replacement; defaults to the download icon. */
    downloadIcon?: string;
    linkCopied: boolean;
    onCopyLink: () => void;
    /** The address Show QR code draws, read when it opens. Omitted while the
     *  sequence has no short code, which leaves the choice out. */
    getScanLink?: () => string | null;
    embedCopied: boolean;
    onCopyEmbed: () => void;
    onDownload: () => void;
    /** What Download makes, e.g. "1080p • 30 fps • ~1m 12s". */
    downloadDetail?: string;
    /** 0-1 while Download's render runs; null when idle. */
    downloadProgress?: number | null;
    downloadDisabled?: boolean;
    /** One small action on the detail line: Settings, or New take in 3D. */
    detailAction?: {
      label: string;
      icon: string;
      ariaLabel: string;
      onClick: () => void;
    };
    /** Omitted where the browser has no share sheet. */
    onNativeShare?: () => void;
    /** Omitted while social publishing is unavailable. */
    onPublish?: () => void;
    /** Null for a guest: the recipients need an account. */
    session: SequenceSendSession | null;
    getViewParams: () => string | undefined;
    onSent: (conversationIds: string[]) => void;
    onRequestAccount: () => void;
    onClose: () => void;
    /** Whether the people list replaces the share choices. */
    sending: boolean;
    onShowSend: (open: boolean) => void;
  }

  let {
    subject,
    downloadLabel,
    downloadText: downloadTextOverride,
    downloadIcon = DOWNLOAD.icon,
    linkCopied,
    onCopyLink,
    getScanLink,
    embedCopied,
    onCopyEmbed,
    onDownload,
    downloadDetail,
    downloadProgress = null,
    downloadDisabled = false,
    detailAction,
    onNativeShare,
    onPublish,
    session,
    getViewParams,
    onSent,
    onRequestAccount,
    onClose,
    sending,
    onShowSend,
  }: Props = $props();

  const headingId = $props.id();

  const downloadText = $derived(
    downloadTextOverride ??
      t(DOWNLOAD.label, { name: downloadLabel })
  );
  const rendering = $derived(downloadProgress !== null);

  // Download leads on its own; the rest of the viewer's choices sit in the
  // row under it, minus any this host cannot run right now.
  const rowChoices = $derived(
    shareChoicesFor("viewer", (id) => {
      if (id === "download") return false;
      if (id === "show-qr") return !!getScanLink;
      if (id === "other-apps") return !!onNativeShare;
      if (id === "publish") return !!onPublish;
      return true;
    })
  );
  const renderPercent = $derived(
    Math.round(Math.max(0, Math.min(1, downloadProgress ?? 0)) * 100)
  );

  let sendButton = $state<HTMLElement | null>(null);
  let qrButton = $state<HTMLElement | null>(null);
  let backButton = $state<HTMLButtonElement | null>(null);

  // Focus follows the swap, so a keyboard or screen reader lands on the
  // control that undoes it.
  async function showSend(open: boolean) {
    onShowSend(open);
    await tick();
    (open ? backButton : sendButton?.querySelector("button"))?.focus();
  }

  // Show QR code swaps the choices for a large code of the sequence's short
  // link, for someone standing next to you at a jam, as Create's sheet does. The
  // stage above keeps playing, so they see what the code opens.
  let showingQr = $state(false);
  let qrSrc = $state<string | null>(null);
  let qrFailed = $state(false);
  let qrLink: string | null = null;

  async function showQr(open: boolean) {
    showingQr = open;
    if (open) void drawQr();
    await tick();
    (open ? backButton : qrButton?.querySelector("button"))?.focus();
  }

  async function drawQr() {
    const link = getScanLink?.() ?? null;
    if (link && link === qrLink && qrSrc) return;
    qrLink = link;
    qrSrc = null;
    qrFailed = !link;
    if (!link) return;
    try {
      const image = await getUrlQRCodeGenerator().generateUrlAsImage(link, 768);
      if (qrLink === link) qrSrc = image.src;
    } catch (error) {
      console.warn("[ViewerSharePanel] Couldn't make the link QR:", error);
      if (qrLink === link) qrFailed = true;
    }
  }
</script>

<section class="share-panel" aria-labelledby={headingId}>
  <header class="panel-head">
    {#if sending || showingQr}
      <button
        type="button"
        class="back"
        bind:this={backButton}
        onclick={() => (sending ? showSend(false) : showQr(false))}
        aria-label={t("share_back")}
        title={t("share_back")}
      >
        <i class="fa-solid fa-arrow-left" aria-hidden="true"></i>
      </button>
    {/if}
    <div class="title-group">
      <h2 id={headingId}>
        {sending
          ? t("viewer_ui_send_friend")
          : showingQr
            ? t(SHOW_QR.label)
            : t("viewer_share")}
      </h2>
      <p class="subject" aria-live="polite">
        <i class="fa-solid {subject.icon}" aria-hidden="true"></i>
        <span>{subject.label}</span>
      </p>
    </div>
    <button
      type="button"
      class="close"
      data-escape-shortcut
      data-escape-shortcut-label={t("viewer_share")}
      onclick={onClose}
      aria-label={t("viewer_ui_close_share")}
      title={t("viewer_ui_close_share")}
    >
      <i class="fa-solid fa-xmark" aria-hidden="true"></i>
    </button>
  </header>

  {#if !sending && !showingQr}
    <div
      class="main-view"
      in:flyFade={{ x: -12, y: 0, duration: DURATION.fast }}
    >
      <div class="primary-action">
        <PanelButton
          variant="primary"
          fullWidth
          onclick={onDownload}
          disabled={rendering || downloadDisabled}
          ariaBusy={rendering}
        >
          <!-- One cell for both labels, so the button keeps its width while the
           percentage counts up. -->
          <span class="download-label">
            <span
              class="label-state"
              class:shown={!rendering}
              aria-hidden={rendering}
            >
              <i class="fa-solid {downloadIcon}" aria-hidden="true"></i>
              {downloadText}
            </span>
            <span
              class="label-state"
              class:shown={rendering}
              aria-hidden={!rendering}
            >
              <i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i>
              {t("viewer_ui_rendering")}
              <span class="percent">{renderPercent}%</span>
            </span>
          </span>
        </PanelButton>
        {#if downloadDetail}
          <div class="download-detail">
            <span>{downloadDetail}</span>
            {#if detailAction}
              <button
                type="button"
                class="settings"
                onclick={detailAction.onClick}
                aria-label={detailAction.ariaLabel}
              >
                <i class="fa-solid {detailAction.icon}" aria-hidden="true"></i>
                {detailAction.label}
              </button>
            {/if}
          </div>
        {/if}
      </div>

      <div
        class="actions"
        role="group"
        aria-label={t("viewer_ui_other_share_ways")}
      >
        {#each rowChoices as choice (choice.id)}
          {#if choice.id === "copy-link"}
            <PanelButton onclick={onCopyLink}>
              <i
                class="fa-solid {linkCopied ? 'fa-check' : choice.icon}"
                aria-hidden="true"
              ></i>
              {linkCopied ? t("viewer_ui_link_copied") : t(choice.label)}
            </PanelButton>
          {:else if choice.id === "show-qr"}
            <span class="choice-slot" bind:this={qrButton}>
              <PanelButton fullWidth onclick={() => showQr(true)}>
                <i class="fa-solid {choice.icon}" aria-hidden="true"></i>
                {t(choice.label)}
              </PanelButton>
            </span>
          {:else if choice.id === "embed"}
            <PanelButton
              onclick={onCopyEmbed}
              ariaLabel={t("viewer_ui_copy_embed_code")}
            >
              <i
                class="fa-solid {embedCopied ? 'fa-check' : choice.icon}"
                aria-hidden="true"
              ></i>
              {embedCopied ? t("viewer_ui_code_copied") : t(choice.label)}
            </PanelButton>
          {:else if choice.id === "other-apps"}
            <PanelButton
              onclick={() => onNativeShare?.()}
              ariaLabel={t("viewer_ui_share_other_apps")}
            >
              <i class="fa-solid {choice.icon}" aria-hidden="true"></i>
              {t(choice.label)}
            </PanelButton>
          {:else if choice.id === "publish"}
            <PanelButton onclick={() => onPublish?.()}>
              <i class="fa-solid {choice.icon}" aria-hidden="true"></i>
              {t(choice.label)}
            </PanelButton>
          {:else if choice.id === "send-friend"}
            <span class="send-trigger" bind:this={sendButton}>
              <PanelButton fullWidth onclick={() => showSend(true)}>
                <i class="fa-solid {choice.icon}" aria-hidden="true"></i>
                {t(choice.label)}
              </PanelButton>
            </span>
          {/if}
        {/each}
      </div>
    </div>
  {:else if showingQr}
    <div
      class="scan-view"
      in:flyFade={{ x: 12, y: 0, duration: DURATION.fast }}
    >
      <!-- White behind the code whatever the theme: a camera reads dark on
           light. The square is held before the code arrives, so the caption
           under it never moves. -->
      <div class="scan-tile" aria-busy={!qrSrc && !qrFailed}>
        {#if qrSrc}
          <img src={qrSrc} alt={t("share_scan_qr_alt")} />
        {:else if !qrFailed}
          <i class="fa-solid fa-circle-notch fa-spin" aria-hidden="true"></i>
        {:else}
          <i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i>
        {/if}
      </div>
      <p class="scan-caption" role="status">
        {qrFailed ? t("share_scan_failed") : t("share_scan_hint")}
      </p>
    </div>
  {:else}
    <div
      class="recipients"
      in:flyFade={{ x: 12, y: 0, duration: DURATION.fast }}
    >
      {#if session}
        <!-- Keyed: a finished send hands over a fresh session, which clears the
           picked people and the note without closing the panel. -->
        {#key session}
          <SendSequenceWorkspace
            {session}
            {onSent}
            onCancel={onClose}
            {getViewParams}
          />
        {/key}
      {:else}
        <div class="guest-send">
          <p>{t("viewer_ui_friend_view_explanation")}</p>
          <PanelButton onclick={onRequestAccount}>
            <i class="fa-solid fa-paper-plane" aria-hidden="true"></i>
            {t("viewer_ui_sign_up_send")}
          </PanelButton>
        </div>
      {/if}
    </div>
  {/if}
</section>

<style>
  /* The header, then one view: the share choices, or the people list, which
     scrolls as the panel's only scroller with the note and Send docked at
     its foot. */
  .share-panel {
    container-type: inline-size;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: max-content minmax(0, 1fr);
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
  }

  .panel-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.75rem 0.75rem 0 1rem;
  }

  /* In a narrow side panel "Send to a friend" leaves no room for the subject;
     it drops to its own line under the title rather than breaking it. */
  .title-group {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    flex: 1;
    gap: 0.25rem 0.75rem;
    min-width: 0;
  }

  h2 {
    margin: 0;
    color: var(--theme-text);
    font-size: var(--font-size-lg, 1.125rem);
    font-weight: 800;
    white-space: nowrap;
  }

  /* Follows the rail live: switching views while the panel is open changes
     what the link, the file, and the message carry. */
  .subject {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
    margin: 0;
    color: var(--theme-text-dim);
    font-size: var(--font-size-sm, 0.875rem);
    font-weight: 600;
  }

  .subject span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .main-view {
    min-height: 0;
    padding-bottom: 1rem;
    overflow-y: auto;
  }

  .send-trigger,
  .choice-slot {
    display: grid;
  }

  /* The code is held up for someone else's camera: as large as the panel
     allows while the stage above it stays in view on a phone. The tile shrinks
     with the window's height, so the code and its caption fit without
     scrolling (measured from 360 x 591 to a sideways 667 x 375). */
  .scan-view {
    display: grid;
    justify-items: center;
    align-content: start;
    gap: 0.75rem;
    min-height: 0;
    padding: 0.75rem 1rem 1rem;
    text-align: center;
  }

  .scan-tile {
    display: grid;
    place-items: center;
    width: min(100%, 16rem, calc(var(--viewport-height, 100dvh) * 0.36));
    aspect-ratio: 1;
    border-radius: 1rem;
    background: #fff;
    color: #3a3a3a;
    font-size: var(--font-size-2xl);
  }

  .scan-tile img {
    box-sizing: border-box;
    width: 100%;
    height: 100%;
    padding: 0.75rem;
  }

  .scan-caption {
    margin: 0;
    max-width: 22rem;
    color: var(--theme-text-dim);
    font-size: var(--font-size-sm, 0.875rem);
  }

  .back,
  .close {
    display: grid;
    place-items: center;
    flex-shrink: 0;
    width: 44px;
    height: 44px;
    padding: 0;
    background: transparent;
    border: 1px solid transparent;
    border-radius: 0.75rem;
    color: var(--theme-text-dim);
    font-size: 1.05rem;
    cursor: pointer;
    transition:
      background var(--duration-fast) var(--ease-standard),
      color var(--duration-fast) var(--ease-standard);
  }

  .back {
    align-self: center;
    margin-left: -0.5rem;
  }

  .back:hover,
  .close:hover {
    background: var(--theme-card-bg);
    color: var(--theme-text);
  }

  .back:focus-visible,
  .close:focus-visible {
    outline: 2px solid var(--theme-accent, var(--semantic-info));
    outline-offset: 2px;
  }

  .primary-action {
    display: grid;
    gap: 0.375rem;
    padding: 0.75rem 1rem 0;
  }

  .download-label {
    display: inline-grid;
  }

  .label-state {
    grid-area: 1 / 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    visibility: hidden;
  }

  .label-state.shown {
    visibility: visible;
  }

  .percent {
    font-variant-numeric: tabular-nums;
  }

  .download-detail {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    min-width: 0;
    color: var(--theme-text-dim);
    font-size: var(--font-size-sm, 0.875rem);
  }

  .download-detail > span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .settings {
    display: inline-flex;
    align-items: center;
    flex-shrink: 0;
    gap: 0.4rem;
    min-height: 44px;
    padding: 0 0.75rem;
    background: transparent;
    border: 1px solid var(--theme-stroke);
    border-radius: 0.625rem;
    color: var(--theme-text);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
    transition:
      background var(--duration-fast) var(--ease-standard),
      border-color var(--duration-fast) var(--ease-standard);
  }

  .settings:hover {
    background: var(--theme-card-bg);
  }

  .settings:focus-visible {
    outline: 2px solid var(--theme-accent, var(--semantic-info));
    outline-offset: 2px;
  }

  /* Equal tracks, so "Copy link" becoming "Link copied" moves nothing. */
  .actions {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(7.5rem, 1fr));
    gap: 0.5rem;
    padding: 0.5rem 1rem 0;
  }

  /* All five on one row need about 64rem of panel before the longest
     labels ("Autres applications", "An Freunde senden") fit on one line; an
     upright tablet's sheet is about 42rem and wrapped them to two or three
     lines. Narrower, they pair up as on a phone, and an odd one out takes the
     whole row instead of sitting at half width. */
  @container (max-width: 63.999rem) {
    .actions {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .actions > :global(:last-child:nth-child(odd)) {
      grid-column: 1 / -1;
    }
  }

  .recipients {
    display: flex;
    min-width: 0;
    min-height: 0;
  }

  .guest-send {
    display: grid;
    align-content: start;
    justify-items: start;
    gap: 0.625rem;
    width: 100%;
    padding: 1.25rem 1rem 1rem;
  }

  .guest-send p {
    margin: 0 0 0.25rem;
    color: var(--theme-text-dim);
    font-size: var(--font-size-sm, 0.875rem);
  }

  @media (prefers-reduced-motion: reduce) {
    .back,
    .close,
    .settings {
      transition: none;
    }
  }
</style>
