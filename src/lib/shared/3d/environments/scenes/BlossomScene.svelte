<script lang="ts">
  import { useTask, useThrelte } from "@threlte/core";
  import { userProportionsState } from "@austencloud/scene-3d";
  import { untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import type { Camera, Scene, WebGLRenderer } from "three";

  import { getErrorHandler } from "#lib/shared/application/get-error-handler.js";
  import { tryGetAdaptiveQualityContext } from "../../context/adaptive-quality-context";
  import { getSceneFeatureContext } from "../../scene-features/context/scene-feature-context";
  import type { BlossomSceneConfig } from "../domain/models/scene-configs";
  import {
    attachBlossomEnvironmentWorld,
    createLoadedBlossomEnvironmentWorld,
    type BlossomEnvironmentWorld,
  } from "../worlds/blossom/blossom-environment-world";
  import { detectBlossomQuality } from "./cherry-blossom/blossom-runtime";

  interface Props {
    config?: BlossomSceneConfig;
    stageWidth?: number;
    stageDepth?: number;
    stageZOffset?: number;
    /** Radius the cast needs; the terrace grows from it. */
    stageRadius?: number;
    stageRadiusGrowth?: number;
    showDirectionCues?: boolean;
  }

  let {
    config,
    stageWidth = 6,
    stageDepth = 6,
    stageZOffset = 0,
    stageRadius = 3,
    stageRadiusGrowth = 0,
    showDirectionCues = true,
  }: Props = $props();

  const { camera, renderer, scene } = useThrelte() as unknown as {
    camera: { current: Camera | null };
    renderer: WebGLRenderer;
    scene: Scene;
  };
  const adaptiveQuality = tryGetAdaptiveQualityContext();
  const sceneFeatures = getSceneFeatureContext();
  let reducedMotionQuery: MediaQuery | null = null;
  let world = $state.raw<BlossomEnvironmentWorld | null>(null);
  let generation = 0;
  const pasteProbeEnabled =
    import.meta.env.DEV &&
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("pasteProbe") === "1";

  function tracePasteProbe(
    event: string,
    request: number,
    details: string
  ): void {
    if (!pasteProbeEnabled) return;
    untrack(() =>
      window.dispatchEvent(
        new CustomEvent("tka:paste-probe", {
          detail: `blossom ${event} generation=${request} ${details}`,
        })
      )
    );
  }

  function getGpuRendererName(): string {
    const gl = renderer.getContext();
    const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
    return debugInfo
      ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL))
      : "";
  }

  function reducedMotion(): boolean {
    if (typeof window === "undefined") return false;
    reducedMotionQuery ??= new MediaQuery("(prefers-reduced-motion: reduce)");
    return reducedMotionQuery.current;
  }

  const qualityTier = $derived.by(
    () =>
      adaptiveQuality?.contentTier ??
      detectBlossomQuality({
        userAgent: typeof navigator === "undefined" ? "" : navigator.userAgent,
        hardwareConcurrency:
          typeof navigator === "undefined"
            ? 8
            : (navigator.hardwareConcurrency ?? 4),
        gpuRenderer: getGpuRendererName(),
      })
  );

  function reportFailure(error: unknown): void {
    const failure = error instanceof Error ? error : new Error(String(error));
    sceneFeatures?.reportProgress("environment", 1);
    sceneFeatures?.reportReady("environment");
    if (typeof window === "undefined") return;
    getErrorHandler().showUserError({
      message: "Blossom couldn't load. Try again or choose another background.",
      technicalDetails: `GLB load failed: ${failure.message}`,
      error: failure,
      severity: "error",
      context: {
        module: "3d",
        tab: "blossom",
        action: "loadEnvironment",
      },
    });
  }

  $effect(() => {
    const request = ++generation;
    const initialGroundY = untrack(() => userProportionsState.groundY);
    const prefersReducedMotion = reducedMotion();
    // Sampled per load: a tier step under frame pressure must not reload the
    // whole world (CelestialScene documents the flash that caused).
    const loadQualityTier = untrack(() => qualityTier);
    let cancelled = false;
    let mounted: BlossomEnvironmentWorld | null = null;
    let detach: (() => void) | null = null;
    let restoreGlobals: (() => void) | null = null;
    const initialLayout = untrack(() => ({
      stageWidth,
      stageDepth,
      stageZOffset,
      stageRadius,
      stageRadiusGrowth,
      showDirectionCues,
    }));
    const dimensions = `width=${initialLayout.stageWidth.toFixed(3)} depth=${initialLayout.stageDepth.toFixed(3)} z=${initialLayout.stageZOffset.toFixed(3)} quality=${loadQualityTier}`;
    tracePasteProbe("load-start", request, dimensions);
    sceneFeatures?.reportProgress("environment", 0);

    void createLoadedBlossomEnvironmentWorld({
      renderer,
      config,
      groundY: initialGroundY,
      ...initialLayout,
      qualityTier: loadQualityTier,
      reducedMotion: prefersReducedMotion,
      onProgress(fraction) {
        if (!cancelled && request === generation) {
          sceneFeatures?.reportProgress("environment", fraction * 0.9);
        }
      },
    })
      .then((next) => {
        if (cancelled || request !== generation) {
          tracePasteProbe("stale-load", request, dimensions);
          next.dispose();
          return;
        }
        mounted = next;
        detach = attachBlossomEnvironmentWorld(scene, next);
        const previousFog = scene.fog;
        const previousBackground = scene.background;
        scene.fog = next.fog;
        scene.background = next.background;
        restoreGlobals = () => {
          if (scene.fog === next.fog) scene.fog = previousFog;
          if (scene.background === next.background) {
            scene.background = previousBackground;
          }
        };
        world = next;
        tracePasteProbe("mount", request, dimensions);
        sceneFeatures?.reportProgress("environment", 1);
        sceneFeatures?.reportReady("environment");
      })
      .catch((error: unknown) => {
        tracePasteProbe("load-error", request, String(error));
        if (!cancelled) reportFailure(error);
      });

    return () => {
      tracePasteProbe(
        "cleanup",
        request,
        `${dimensions} mounted=${Boolean(mounted)}`
      );
      cancelled = true;
      if (world === mounted) world = null;
      restoreGlobals?.();
      detach?.();
      mounted?.dispose();
    };
  });

  $effect(() => {
    world?.setGroundY(userProportionsState.groundY);
  });

  $effect(() => {
    world?.setLayout(stageWidth, stageDepth, stageZOffset, showDirectionCues);
  });

  $effect(() => {
    world?.setStageRadius(stageRadius, stageRadiusGrowth);
  });

  $effect(() => {
    if (adaptiveQuality || typeof window === "undefined" || !world) return;
    const previousPixelRatio = renderer.getPixelRatio();
    renderer.setPixelRatio(
      Math.min(window.devicePixelRatio, world.maxPixelRatio)
    );
    return () => renderer.setPixelRatio(previousPixelRatio);
  });

  $effect(() => {
    if (world) return;
    const timer = setTimeout(() => {
      if (sceneFeatures && !sceneFeatures.isReady("environment")) {
        console.warn("[BlossomScene] loading timed out - lifting curtain");
        sceneFeatures.reportReady("environment");
      }
    }, 15_000);
    return () => clearTimeout(timer);
  });

  useTask((delta) => {
    const activeCamera = camera.current;
    if (!world || !activeCamera) return;
    world.update(delta, activeCamera);
  });
</script>
