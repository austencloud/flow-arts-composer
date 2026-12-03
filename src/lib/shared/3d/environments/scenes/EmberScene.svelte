<script lang="ts">
  import {
    resolveThrelteScene,
    resolveThrelteRenderer,
  } from "../../scene-boot/threlte-handles";
  import { useTask, useThrelte } from "@threlte/core";
  import { userProportionsState } from "@austencloud/scene-3d";
  import { onMount, untrack } from "svelte";
  import { tryGetAdaptiveQualityContext } from "../../context/adaptive-quality-context";
  import { getSceneFeatureContext } from "../../scene-features/context/scene-feature-context";
  import type { EmberSceneConfig } from "../domain/models/scene-configs";
  import { prefersReducedMotion } from "../primitives/motion-preference";
  import {
    createLoadedEmberEnvironmentWorld,
    type EmberEnvironmentWorld,
  } from "../worlds/ember/ember-environment-world";

  interface Props {
    /**
     * The Scene Lab still passes its Ember knobs. The lifted basalt shelf
     * (2026-12-02) is authored rather than configured, so they no longer apply.
     */
    config?: EmberSceneConfig;
    stageRadius?: number;
    stageRadiusGrowth?: number;
  }

  let { stageRadius = 3, stageRadiusGrowth = 0 }: Props = $props();

  const { camera, renderer: rendererValue, scene: sceneValue } = useThrelte();
  const scene = resolveThrelteScene(sceneValue);
  const renderer = resolveThrelteRenderer(rendererValue);
  const adaptiveQuality = tryGetAdaptiveQualityContext();
  let sceneFeatures: ReturnType<typeof getSceneFeatureContext> | null = null;
  try {
    sceneFeatures = getSceneFeatureContext();
  } catch {
    // Ember can render in isolated scene harnesses without the boot curtain.
  }
  let world: EmberEnvironmentWorld | null = $state.raw(null);
  let elapsed = 0;

  $effect(() => {
    const nextGroundY = untrack(() => userProportionsState.groundY);
    let cancelled = false;
    let attached: EmberEnvironmentWorld | null = null;
    const previousFog = scene.fog;
    const previousBackground = scene.background;

    void createLoadedEmberEnvironmentWorld({
      renderer,
      groundY: nextGroundY,
      // The shelf regrows in place when the cast changes (below); a new cast
      // must not reload the whole world.
      stageRadius: untrack(() => stageRadius),
      stageRadiusGrowth: untrack(() => stageRadiusGrowth),
      // Sampled per load: a tier step under frame pressure must not reload
      // the whole world (CelestialScene documents the flash that caused).
      qualityTier: untrack(() => adaptiveQuality?.contentTier),
      shadows: untrack(() => adaptiveQuality?.config.enableShadows ?? true),
      reducedMotion: prefersReducedMotion(),
      onProgress: (fraction) => {
        if (!cancelled) {
          sceneFeatures?.reportProgress("environment", fraction);
        }
      },
    })
      .then((next) => {
        if (cancelled) {
          next.dispose();
          return;
        }
        attached = next;
        elapsed = 0;
        next.setGroundY(userProportionsState.groundY);
        scene.add(next.root);
        scene.fog = next.fog;
        scene.background = next.background;
        world = next;
        sceneFeatures?.reportProgress("environment", 1);
        sceneFeatures?.reportReady("environment");
      })
      .catch((error) => {
        if (cancelled) return;
        console.error("[EmberScene] environment failed to load", error);
        sceneFeatures?.reportFailed(
          "environment",
          "The Ember environment could not load."
        );
      });

    return () => {
      cancelled = true;
      if (!attached) return;
      if (untrack(() => world) === attached) world = null;
      scene.remove(attached.root);
      if (scene.fog === attached.fog) scene.fog = previousFog;
      if (scene.background === attached.background) {
        scene.background = previousBackground;
      }
      attached.dispose();
    };
  });

  $effect(() => {
    world?.setGroundY(userProportionsState.groundY);
  });

  $effect(() => {
    world?.setStageBounds(stageRadius, stageRadiusGrowth);
  });

  useTask((delta) => {
    const activeWorld = world;
    const activeCamera = camera.current;
    if (!activeWorld || !activeCamera) return;
    elapsed += delta;
    activeWorld.update(delta, elapsed, activeCamera);
  });

  onMount(() => {
    const timer = setTimeout(() => {
      if (sceneFeatures && !sceneFeatures.isReady("environment")) {
        console.warn("[EmberScene] GLB loading timed out - lifting curtain");
        sceneFeatures.reportReady("environment");
      }
    }, 15_000);
    return () => clearTimeout(timer);
  });
</script>
