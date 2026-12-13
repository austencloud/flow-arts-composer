<script lang="ts">
  /**
   * CreateMethodPreview
   *
   * The live preview in a Create front door method card. Spec:
   * docs/superpowers/specs/2026-10-06-create-method-previews-design.md
   *
   * The box is reserved from first paint and shows the method's tint. Once
   * the board is open and idle and any route morph has finished, the
   * method's scene loads and draws its finished picture in the hidden layer.
   * When the scene reports ready and the front door reveals the card (the
   * cards arrive together, in board order), the box crossfades from the tint
   * to the scene, so nothing around it moves. Turns arrive from the front
   * door's coordinator as `playing` and `turn`, and the scene's runs report
   * back through `onrun`, so a slow run can finish instead of being cut.
   *
   * On a first visit the box may start from a still of the scene's finished
   * picture instead of the tint (method-preview-stills.ts). The scene then
   * draws at the still's own box size, and the two are scaled together to
   * fit this box, so the scene replaces the still with no visible change.
   * A box that later changes shape (its card takes or leaves the board's top
   * place, or the window turns) draws its scene at its own size again.
   * The board also says when the scene may load (`loadAllowed`), so after
   * the opening screen the scenes load one at a time.
   *
   * The box is decorative: inert and hidden from assistive technology, so
   * the card stays one native button with its own name. The host gives it a
   * positioned, sized slot; it fills that slot and is the size container its
   * scene measures against.
   */
  import { onDestroy } from "svelte";
  import DualSourceCrossfade from "#lib/shared/components/DualSourceCrossfade.svelte";
  import LazyMount from "#lib/shared/components/LazyMount.svelte";
  import {
    METHOD_PREVIEW_TIMING,
    provideSceneRuns,
  } from "../../state/method-preview-turns.svelte";
  import { bootScreenCovers } from "#lib/shared/application/services/boot-screen.js";
  import { awaitAccountSettings } from "#lib/shared/settings/state/account-settings-ready.js";
  import { runAfterNamedRouteMorphIdle } from "#lib/shared/transitions/named-route-morph-state.svelte.js";
  import { classifyPreviewShape, stillFitsBox } from "./method-preview-layout";
  import {
    METHOD_PREVIEW_SCENES,
    type MethodPreviewSceneModule,
  } from "./method-preview-scenes";
  import type { MethodPreviewStill } from "./method-preview-stills";

  let {
    methodId,
    color,
    open = true,
    revealed = true,
    instant = false,
    playing = false,
    turn = 0,
    onrun,
    onready,
    onfailed,
    loader,
    loadBehindBootScreen = false,
    still = null,
    loadAllowed = true,
    loadNow = false,
  }: {
    /**
     * A CREATE_TABS id. Fixed for the box's life: hosts key the box by
     * method id.
     */
    methodId: string;
    /** The method's color: the tint, and the scene's accent. */
    color: string;
    /**
     * Whether the board is open. The front door stays mounted behind a
     * workspace, so a box mounted on a board that closes before its idle
     * wait waits to load until the board opens again.
     */
    open?: boolean;
    /**
     * Whether the front door lets this card arrive. A ready scene stays
     * behind the tint until then, so the cards fade in together.
     */
    revealed?: boolean;
    /**
     * The card arrives behind the boot screen: the scene replaces the tint
     * with no fade, so the page is whole when the screen leaves.
     */
    instant?: boolean;
    /** True while it is this card's turn. */
    playing?: boolean;
    /** The coordinator's turn number. */
    turn?: number;
    /** The scene began a run; the function returned hears it end. */
    onrun?: (methodId: string) => () => void;
    /** Fires once, when the scene has drawn its finished picture. */
    onready?: (methodId: string) => void;
    /** Fires once, when the scene's code could not load. */
    onfailed?: (methodId: string) => void;
    /**
     * The scene to load. Defaults to the method's registered scene; boards
     * outside Create (the Browse home) pass their own, and tests use it too.
     */
    loader?: () => Promise<MethodPreviewSceneModule>;
    /**
     * While the boot screen covers the page there is no first paint to
     * protect, so the scene loads as soon as account settings are ready,
     * without the idle wait. Off by default: Create's board keeps its wait.
     */
    loadBehindBootScreen?: boolean;
    /**
     * A still of the scene's finished picture, shown in place of the tint
     * until the scene is ready. A box that starts from a still keeps
     * drawing its scene at the still's size while that fits the box.
     */
    still?: MethodPreviewStill | null;
    /** Whether the scene may load yet. The board orders the loads. */
    loadAllowed?: boolean;
    /**
     * The board orders the loads itself, one at a time with a yield between
     * them, so an allowed scene loads at once instead of waiting for an idle
     * moment (which never comes while the other scenes play).
     */
    loadNow?: boolean;
  } = $props();

  const sceneLoader = $derived(loader ?? METHOD_PREVIEW_SCENES[methodId]);

  provideSceneRuns(() => onrun?.(methodId) ?? (() => {}));

  let box = $state<HTMLElement | null>(null);
  let width = $state(0);
  let height = $state(0);
  let load = $state(false);
  let ready = $state(false);
  // A renderer can report from a promise after the box has gone.
  let destroyed = false;

  // The still this box started from keeps its geometry, so the scene draws
  // the same picture the still shows, until the box no longer fits it.
  let frame = $state<MethodPreviewStill | null>(null);
  let outgrown = $state(false);
  $effect.pre(() => {
    if (still && !frame && !ready && !outgrown) frame = still;
  });
  $effect.pre(() => {
    if (!frame || width <= 0 || height <= 0) return;
    if (stillFitsBox(frame, { width, height })) return;
    outgrown = true;
    frame = null;
  });
  const sceneWidth = $derived(frame?.width ?? width);
  const sceneHeight = $derived(frame?.height ?? height);
  const fitScale = $derived(
    frame && width > 0 && height > 0
      ? Math.min(width / frame.width, height / frame.height)
      : 1
  );
  const shape = $derived(classifyPreviewShape(sceneWidth, sceneHeight));
  const shown = $derived(ready && revealed);

  // A scene draws for its box. A zero-size report (the board hidden for a
  // moment) keeps the last real size, so a loaded scene is never torn down.
  $effect(() => {
    const node = box;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[entries.length - 1]?.contentRect;
      if (!rect) return;
      const nextWidth = Math.floor(rect.width);
      const nextHeight = Math.floor(rect.height);
      if (nextWidth <= 0 || nextHeight <= 0) return;
      width = nextWidth;
      height = nextHeight;
    });
    observer.observe(node);
    return () => observer.disconnect();
  });

  // Scene code stays out of first paint. It loads once the board is idle
  // and any route morph has finished (spec: Performance), and only while
  // the board is open: a method picked during the wait would otherwise load
  // every scene behind its workspace. A loaded scene stays.
  //
  // It also waits for the signed-in account's settings. Before they arrive
  // the pictographs would draw this browser's saved props, then swap to the
  // account's props while the scene plays. The tint covers the wait.
  let accountSettingsReady = $state(false);
  void awaitAccountSettings().then(() => {
    accountSettingsReady = true;
  });

  //
  // A host that opts in (loadBehindBootScreen) skips the idle wait while the
  // boot screen still covers the page: nothing is painted yet to protect.
  $effect(() => {
    if (!open || load || !accountSettingsReady || !loadAllowed) return;
    if (loadNow || (loadBehindBootScreen && bootScreenCovers())) {
      load = true;
      return;
    }
    return runAfterNamedRouteMorphIdle(() => {
      load = true;
    });
  });

  onDestroy(() => {
    destroyed = true;
  });

  // Boot timing marks, read by scripts/startup-waterfall.mjs: when each
  // card's scene code arrived and when its finished picture was drawn. On a
  // first visit the boot screen waits for the last of these.
  function mark(step: string): void {
    try {
      performance.mark(`create:preview:${methodId}:${step}`);
    } catch {
      // Marks are timing only.
    }
  }

  function handleReady(): void {
    if (destroyed || ready) return;
    ready = true;
    mark("ready");
    onready?.(methodId);
  }

  function handleStatus(status: "loading" | "loaded" | "error"): void {
    if (status === "loaded") mark("loaded");
    if (status === "error" && !destroyed && !ready) onfailed?.(methodId);
  }
</script>

<span
  class="method-preview"
  bind:this={box}
  inert
  aria-hidden="true"
  style:--method-color={color}
>
  <span
    class="frame"
    class:fitted={frame !== null}
    style:width={frame ? `${frame.width}px` : null}
    style:height={frame ? `${frame.height}px` : null}
    style:--fit-scale={fitScale}
  >
    <DualSourceCrossfade
      active={shown ? "second" : "first"}
      duration={instant ? 0 : METHOD_PREVIEW_TIMING.revealFadeMs}
    >
      {#snippet first()}
        {#if still}
          <img
            class="still"
            src={still.src}
            alt=""
            width={still.width}
            height={still.height}
            decoding="sync"
            draggable="false"
          />
        {:else}
          <span class="tint"></span>
        {/if}
      {/snippet}
      {#snippet second()}
        {#if sceneLoader && sceneWidth > 0 && sceneHeight > 0}
          <LazyMount
            loader={sceneLoader}
            active={load}
            debugName={`create method preview ${methodId}`}
            onStatusChange={handleStatus}
            props={{
              playing: playing && shown,
              turn,
              shape,
              width: sceneWidth,
              height: sceneHeight,
              accent: color,
              onready: handleReady,
            }}
          />
        {/if}
      {/snippet}
    </DualSourceCrossfade>
  </span>
</span>

<style>
  .method-preview {
    position: absolute;
    inset: 0;
    display: block;
    overflow: hidden;
    border-radius: inherit;
    container-type: size;
  }

  .tint {
    position: absolute;
    inset: 0;
    background: color-mix(in srgb, var(--method-color) 14%, transparent);
  }

  /* The size container the scene measures against. */
  .frame {
    position: absolute;
    inset: 0;
    display: block;
    container-type: size;
  }

  /* A box that started from a still: the still's own size, scaled to fit
     and centered. The still and the scene share this frame. */
  .frame.fitted {
    inset: auto;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%) scale(var(--fit-scale, 1));
  }

  .still {
    position: absolute;
    inset: 0;
    display: block;
    width: 100%;
    height: 100%;
    /* In a box that outgrew it, the still keeps its proportions. */
    object-fit: contain;
  }
</style>
