<script lang="ts">
  import {
    resolveThrelteScene,
    resolveThrelteRenderer,
  } from "../../../scene-boot/threlte-handles";
  import { useTask, useThrelte } from "@threlte/core";
  import { useDraco, useGltf, useMeshopt, useTexture } from "@threlte/extras";
  import { userProportionsState } from "@austencloud/scene-3d";
  import { onMount, untrack } from "svelte";
  import { tryGetAdaptiveQualityContext } from "../../../context/adaptive-quality-context";
  import { QualityTier } from "../../../effects/types";
  import { getSceneFeatureContext } from "../../../scene-features/context/scene-feature-context";
  import { getStageDirectionCuesShown } from "../../../context/stage-direction-cues-context";
  import { setStageDirectionCueVisibility } from "../../domain/stage-direction-cues";
  import { createDefaultForestFireflyConfig } from "../../domain/models/scene-configs";
  import {
    prefersReducedMotion,
    resolveMotionScale,
  } from "../../primitives/motion-preference";
  import {
    createForestEnvironmentWorld,
    FOREST_ENVIRONMENT_ASSET_URLS,
    type ForestEnvironmentWorld,
  } from "../../worlds/forest/forest-environment-world";

  interface Props {
    stageWidth?: number;
    stageDepth?: number;
    stageZOffset?: number;
    /** Production Forest always has its clearing floor (ForestScene routes). */
    showStage?: boolean;
    /** Widened hub layouts use ForestConfigurableScene instead. */
    clearingRadius?: number;
    active?: boolean;
  }

  let {
    stageWidth = 6,
    stageDepth = 4.5,
    stageZOffset = 0,
    active = true,
  }: Props = $props();

  const { camera, renderer: rendererValue, scene: sceneValue } = useThrelte();
  const scene = resolveThrelteScene(sceneValue);
  const renderer = resolveThrelteRenderer(rendererValue);
  const adaptiveQuality = tryGetAdaptiveQualityContext();
  let sceneFeatures: ReturnType<typeof getSceneFeatureContext> | null = null;
  try {
    sceneFeatures = getSceneFeatureContext();
  } catch {
    // Standalone Forest consumers render the complete production world.
  }

  const environment = useGltf(FOREST_ENVIRONMENT_ASSET_URLS.environment, {
    dracoLoader: useDraco("/draco/"),
    meshoptDecoder: useMeshopt(),
  });
  const clearing = useGltf(FOREST_ENVIRONMENT_ASSET_URLS.clearing, {
    meshoptDecoder: useMeshopt(),
  });
  const moonTexture = useTexture(FOREST_ENVIRONMENT_ASSET_URLS.moon);
  const clearingError = clearing.error;
  const config = createDefaultForestFireflyConfig();
  let world: ForestEnvironmentWorld | null = null;
  // The clearing floor carries its own direction cues; a recording hides them.
  const directionCuesShown = getStageDirectionCuesShown();
  let clearingFailureReported = false;

  const showCampfire = $derived(
    config.campfire?.enabled && (sceneFeatures?.isEnabled("campfire") ?? true)
  );
  const groundY = $derived(userProportionsState.groundY);

  $effect(() => {
    const environmentRoot = $environment?.scene;
    const clearingRoot = $clearing?.scene;
    const failedClearing = $clearingError;
    if (!environmentRoot) return;
    if (!clearingRoot && !failedClearing) return;

    if (failedClearing && !clearingFailureReported) {
      clearingFailureReported = true;
      console.warn("[ForestScene] Forest clearing failed to load", failedClearing);
    }

    const next = createForestEnvironmentWorld({
      assets: {
        environmentRoot,
        clearingRoot: failedClearing ? null : clearingRoot,
        moonTexture: untrack(() => $moonTexture ?? null),
      },
      renderer,
      config,
      groundY: untrack(() => groundY),
      stageWidth: untrack(() => stageWidth),
      stageDepth: untrack(() => stageDepth),
      stageZOffset: untrack(() => stageZOffset),
      showCampfire,
      showDirectionCues: untrack(directionCuesShown),
      shadowsEnabled: adaptiveQuality?.config.enableShadows ?? true,
      qualityTier: adaptiveQuality?.tier ?? QualityTier.MEDIUM,
      motionScale: resolveMotionScale(prefersReducedMotion()),
    });
    setStageDirectionCueVisibility(next.root, untrack(directionCuesShown));
    scene.add(next.root);
    world = next;
    return () => {
      if (world === next) world = null;
      scene.remove(next.root);
      next.dispose();
    };
  });

  // The clearing grows with the cast without rebuilding the world.
  $effect(() => {
    world?.setStage(stageWidth, stageDepth, stageZOffset);
  });

  $effect(() => {
    world?.setGroundY(groundY);
  });

  $effect(() => {
    const shown = directionCuesShown();
    if (world) setStageDirectionCueVisibility(world.root, shown);
  });

  $effect(() => {
    world?.setMoonTexture($moonTexture ?? null);
  });

  $effect(() => {
    const activeWorld = world;
    if (!active || !activeWorld) return;
    const previousFog = scene.fog;
    scene.fog = activeWorld.fog;
    return () => {
      if (scene.fog === activeWorld.fog) scene.fog = previousFog;
    };
  });

  $effect(() => {
    if (!active || !sceneFeatures) return;
    const required = [$environment, $clearing || $clearingError];
    const loaded = required.filter(Boolean).length;
    sceneFeatures.reportProgress("environment", loaded / required.length);
    if (loaded === required.length && world) {
      sceneFeatures.reportReady("environment");
    }
  });

  useTask((delta) => {
    const activeCamera = camera.current;
    if (world && activeCamera) world.update(delta, activeCamera);
  });

  onMount(() => {
    const timer = setTimeout(() => {
      if (sceneFeatures && !sceneFeatures.isReady("environment")) {
        console.warn("[ForestScene] GLB loading timed out - lifting curtain");
        sceneFeatures.reportReady("environment");
      }
    }, 15_000);
    return () => clearTimeout(timer);
  });
</script>

