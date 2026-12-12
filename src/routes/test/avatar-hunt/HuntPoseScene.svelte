<script lang="ts">
  /**
   * Inside the pose stage's canvas: load the candidate through the production
   * rig, hold both hands on the five fixed stress targets, and keep a staff in
   * each achieved grip. Adapted from the retired avatar bake-off stage.
   */
  import { onDestroy, onMount } from "svelte";
  import { T, useTask } from "@threlte/core";
  import { Quaternion, Vector3 } from "three";
  import type { Mesh, Object3D } from "three";
  import { createAvatarServices, GripType, Plane } from "@austencloud/scene-3d";
  import type { PropState3D } from "@austencloud/scene-3d";
  import { STRESS_POSE_TARGETS, type StressPoseId } from "./avatar-hunt-data";

  interface Props {
    modelUrl: string;
    pose: StressPoseId;
    /** Performer height in metres; the production viewer defaults to 1.905. */
    heightMeters: number;
    onHandError: (errors: {
      left: number | null;
      right: number | null;
    }) => void;
    onLoadError: (message: string) => void;
  }

  let { modelUrl, pose, heightMeters, onHandError, onLoadError }: Props =
    $props();

  // The target table is authored for a 1.8 m body; scale it to the stage height.
  const TARGET_REFERENCE_HEIGHT = 1.8;
  const SETTLE_FRAMES = 120;

  let root = $state<Object3D | null>(null);
  let feetOffset = $state(0);
  let services: ReturnType<typeof createAvatarServices> | null = null;
  let leftStaff = $state.raw<Mesh | undefined>();
  let rightStaff = $state.raw<Mesh | undefined>();
  let settledFor: StressPoseId | null = null;
  let lastReport = 0;
  const palm = new Vector3();
  const knuckle = new Vector3();
  const shaftPinkyAxis = new Vector3(0, -1, 0);

  function propState(): PropState3D {
    return {
      centerPathAngle: 0,
      staffRotationAngle: 0,
      plane: Plane.WALL,
      worldPosition: new Vector3(),
      worldRotation: new Quaternion(),
      gripType: GripType.SQUARE,
    };
  }

  const leftProp = propState();
  const rightProp = propState();
  const orientations = {
    blue: leftProp.worldRotation,
    red: rightProp.worldRotation,
  };

  // Retarget in place when the pose changes; the rig stays loaded.
  $effect(() => {
    const targets = STRESS_POSE_TARGETS[pose];
    const scale = heightMeters / TARGET_REFERENCE_HEIGHT;
    leftProp.worldPosition.set(...targets.left).multiplyScalar(scale);
    rightProp.worldPosition.set(...targets.right).multiplyScalar(scale);
    settledFor = null;
  });

  onMount(async () => {
    try {
      services = createAvatarServices({
        enableLocomotion: false,
        enableRootMotion: false,
        enableFootPlanting: false,
      });
      await services.skeleton.loadModel(modelUrl);
      const loaded = services.skeleton.getRoot();
      if (!loaded) throw new Error("The loader returned no scene root.");
      services.skeleton.setHeight(heightMeters);
      feetOffset = services.skeleton.getFeetOffset();
      loaded.traverse((child) => {
        if ((child as Mesh).isMesh) child.castShadow = true;
      });
      const state = services.skeleton.getState();
      if (state.fingerChains) {
        services.fingers.initialize(state.fingerChains);
        services.fingers.setGrips(GripType.SQUARE, GripType.SQUARE);
      }
      root = loaded;
    } catch (error) {
      onLoadError(error instanceof Error ? error.message : String(error));
    }
  });

  onDestroy(() => {
    services?.fingers.dispose();
    services?.skeleton.dispose();
  });

  useTask((delta) => {
    if (!services || !root) return;
    root.updateMatrixWorld(true);
    if (settledFor !== pose) {
      // Settle in a fixed number of steps so every screenshot is the same pose
      // even when the browser throttles this tab.
      for (let frame = 0; frame < SETTLE_FRAMES; frame += 1) {
        services.animator.setPropsAndBlend(
          leftProp,
          rightProp,
          undefined,
          orientations
        );
        services.animator.update(1 / 60);
        services.fingers.update(1 / 60);
        services.skeleton.updateMatrices();
      }
      settledFor = pose;
    } else {
      services.animator.update(delta);
      services.fingers.update(delta);
      services.skeleton.updateMatrices();
    }

    let leftError: number | null = null;
    let rightError: number | null = null;
    for (const side of ["left", "right"] as const) {
      const staff = side === "left" ? leftStaff : rightStaff;
      const prop = side === "left" ? leftProp : rightProp;
      const point = services.animator.getPalmWorldPoint(side, palm);
      if (!point) continue;
      const error = point.distanceTo(prop.worldPosition);
      if (side === "left") leftError = error;
      else rightError = error;
      if (!staff) continue;
      staff.position.copy(point);
      const axis = services.animator.getKnuckleLineWorld(side, knuckle);
      if (axis) staff.quaternion.setFromUnitVectors(shaftPinkyAxis, axis);
    }
    const now = performance.now();
    if (now - lastReport > 250) {
      lastReport = now;
      onHandError({ left: leftError, right: rightError });
    }
  });
</script>

{#if root}
  <T.Group position.y={-feetOffset}>
    <T is={root} />
  </T.Group>
  <T.Mesh bind:ref={leftStaff} castShadow>
    <T.CylinderGeometry args={[0.016, 0.016, 0.92, 16]} />
    <T.MeshStandardMaterial color="#3b82f6" roughness={0.34} />
  </T.Mesh>
  <T.Mesh bind:ref={rightStaff} castShadow>
    <T.CylinderGeometry args={[0.016, 0.016, 0.92, 16]} />
    <T.MeshStandardMaterial color="#ef4444" roughness={0.34} />
  </T.Mesh>
{/if}
