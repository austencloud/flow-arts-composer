<script lang="ts">
  /**
   * Thin Threlte lifecycle adapter around the shared Ocean world: the sunken
   * plaza (worlds/ocean/ocean-environment-world.ts). The worker renderer wraps
   * the same owner (worker-renderer/worlds/ocean-prototype-world.ts).
   */
  import { useParentObject3D, useTask, useThrelte } from "@threlte/core";
  import { onMount, untrack } from "svelte";
  import { get } from "svelte/store";
  import { Vector3, type Camera, type Scene, type WebGLRenderer } from "three";
  import { userProportionsState } from "@austencloud/scene-3d";
  import { detectOceanQuality } from "./quality/ocean-quality";
  import { oceanQualityOverride } from "./quality/ocean-quality-override.svelte";
  import { tryGetAdaptiveQualityContext } from "../../../context/adaptive-quality-context";
  import { getSceneFeatureContext } from "../../../scene-features/context/scene-feature-context";
  import { getAddedPerformerStageGrowth } from "../../domain/performer-stage-bounds";
  import {
    prefersReducedMotion,
    resolveMotionScale,
  } from "../../primitives/motion-preference";
  import { requireRegisteredEnvironment } from "../../registry/environment-registry";
  import type { RegisteredEnvironmentProps } from "../../registry/environment-runtimes";
  import {
    createOceanEnvironmentWorld,
    type OceanEnvironmentWorld,
  } from "../../worlds/ocean/ocean-environment-world";
  import OceanInteraction from "./runtime/interaction/OceanInteraction.svelte";
  import { createJellyfishChime } from "./runtime/fauna/jellyfish/jellyfish-chime";

  type Props = Partial<RegisteredEnvironmentProps>;

  let {
    environment = requireRegisteredEnvironment("ocean"),
    performerCount = 1,
    stageWidth = 6,
    stageDepth = 6,
    worldYOffset = 0,
    active = true,
  }: Props = $props();

  const { scene, renderer, camera } = useThrelte() as unknown as {
    scene: Scene;
    renderer: WebGLRenderer;
    camera: { current: Camera | null };
  };
  // The host's group for this world: it lifts the world by the stage
  // frame's offset (worldYOffset) so the plaza's slabs meet the performers'
  // soles, as the worker renderer's frame does. Added to the scene instead,
  // the plaza sat a deck height under the cast's feet.
  const parent = useParentObject3D();
  const adaptiveQuality = tryGetAdaptiveQualityContext();
  const sceneFeatures = getSceneFeatureContext();
  const featureKey = untrack(() => environment.featureKey);

  const tier = $derived(
    oceanQualityOverride.tier !== "auto"
      ? oceanQualityOverride.tier
      : adaptiveQuality
        ? adaptiveQuality.contentTier === "high"
          ? "ultra"
          : adaptiveQuality.contentTier
        : detectOceanQuality(renderer)
  );
  const motionScale = $derived(resolveMotionScale(prefersReducedMotion()));
  // The plaza is round: it covers the wider side of the cast's bounds, and
  // grows a little more with each added performer, as the other stages do.
  const stageRadius = $derived(Math.max(stageWidth, stageDepth) / 2);
  const stageGrowth = $derived(getAddedPerformerStageGrowth(performerCount));

  let world = $state.raw<OceanEnvironmentWorld | null>(null);
  let cursorRay = $state({
    origin: new Vector3(),
    dir: new Vector3(0, 0, -1),
    active: false,
  });

  $effect(() => {
    if (!active) return;
    const nextTier = tier;
    const nextMotionScale = motionScale;
    let cancelled = false;
    let attached: OceanEnvironmentWorld | null = null;
    const previous = { fog: scene.fog, background: scene.background };

    void createOceanEnvironmentWorld({
      renderer,
      groundY: untrack(() => userProportionsState.groundY),
      worldYOffset: untrack(() => worldYOffset),
      stageRadius: untrack(() => stageRadius),
      stageRadiusGrowth: untrack(() => stageGrowth),
      motionScale: nextMotionScale,
      tier: nextTier,
      onAssetProgress: (fraction) => {
        if (!cancelled) sceneFeatures?.reportProgress(featureKey, fraction * 0.95);
      },
    })
      .then((next) => {
        if (cancelled) {
          next.dispose();
          return;
        }
        attached = next;
        world = next;
        next.setGroundY(userProportionsState.groundY);
        (get(parent) ?? scene).add(next.root);
        scene.fog = next.fog;
        scene.background = next.fog.color;
        sceneFeatures?.reportProgress(featureKey, 1);
        sceneFeatures?.reportReady(featureKey);
      })
      .catch((error) => {
        if (cancelled) return;
        console.error("[OceanScene] environment failed to load", error);
        sceneFeatures?.reportFailed(featureKey, "The Ocean couldn't load.");
      });

    return () => {
      cancelled = true;
      if (!attached) return;
      if (world === attached) world = null;
      attached.root.removeFromParent();
      if (scene.fog === attached.fog) scene.fog = previous.fog;
      if (scene.background === attached.fog.color) {
        scene.background = previous.background;
      }
      attached.dispose();
    };
  });

  $effect(() => {
    world?.setGroundY(userProportionsState.groundY);
  });
  $effect(() => {
    world?.setStageBounds(stageRadius, stageGrowth);
  });
  $effect(() => {
    world?.setCursorRay(cursorRay);
  });

  useTask((delta) => {
    const activeWorld = world;
    const activeCamera = camera.current;
    if (!activeWorld || !activeCamera) return;
    activeWorld.update(delta, activeCamera);
  });

  // ── Jellyfish: hover shows a pointer, a tap rings its note.
  const chime = createJellyfishChime();
  let cursorElement: HTMLCanvasElement | null = null;
  let cursorSet = false;

  function eventNdc(event: PointerEvent): { x: number; y: number } | null {
    const element = renderer.domElement;
    if (!element || event.target !== element) return null;
    const rect = element.getBoundingClientRect();
    cursorElement = element;
    return {
      x: ((event.clientX - rect.left) / rect.width) * 2 - 1,
      y: -((event.clientY - rect.top) / rect.height) * 2 + 1,
    };
  }

  function setHoverCursor(on: boolean): void {
    if (on === cursorSet) return;
    cursorSet = on;
    if (cursorElement) cursorElement.style.cursor = on ? "pointer" : "";
  }

  function onPointerMove(event: PointerEvent): void {
    const point = eventNdc(event);
    const swarm = world?.jellyfish;
    if (!point || !swarm || !camera.current) {
      setHoverCursor(false);
      return;
    }
    setHoverCursor(swarm.hoverAt(point.x, point.y, camera.current));
  }

  function onPointerDown(event: PointerEvent): void {
    const point = eventNdc(event);
    const swarm = world?.jellyfish;
    if (!point || !swarm || !camera.current) return;
    const hit = swarm.interactAt(point.x, point.y, camera.current);
    if (hit) chime.play(hit.frequencyHz, hit.pan);
  }

  onMount(() => {
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    const timer = setTimeout(() => {
      if (sceneFeatures && !sceneFeatures.isReady(featureKey)) {
        console.warn("[OceanScene] asset loading timed out; lifting curtain");
        sceneFeatures.reportReady(featureKey);
      }
    }, 15_000);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      setHoverCursor(false);
      chime.dispose();
    };
  });
</script>

<OceanInteraction bind:cursorRay />
