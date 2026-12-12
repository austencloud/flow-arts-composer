<script lang="ts">
  /**
   * One sequence stage: the production 3D viewer on its own seeded state, so it
   * reads and writes none of the real viewer's saved settings. Playback comes
   * from the page, which keeps every stage on the same beat.
   */
  import { onDestroy, onMount, untrack } from "svelte";
  import { Plane } from "@austencloud/scene-3d";
  import type { AvatarId } from "@austencloud/scene-3d";
  import Viewer3DCanvas from "#lib/shared/3d/components/Viewer3DCanvas.svelte";
  import { createViewer3DState } from "#lib/shared/3d/state/viewer-3d-state.svelte.js";
  import { setViewer3DContext } from "#lib/shared/3d/context/viewer-3d-context.js";
  import { setCharacterCatalogContext } from "#lib/shared/3d/context/character-catalog-context.js";
  import { CHARACTER_DEFINITIONS } from "#lib/shared/3d/domain/character-model.js";
  import { SceneEnvironmentId } from "#lib/shared/3d/environments/domain/scene-environment.js";
  import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
  import { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
  import { FRAME } from "./avatar-hunt-data";

  interface Props {
    characterId: string;
    sequence: SequenceData;
    prop: PropType;
    currentStep: number;
    isPlaying: boolean;
    bpm: number;
  }

  let { characterId, sequence, prop, currentStep, isPlaying, bpm }: Props =
    $props();

  // Candidates are registered on the shared definitions before any stage mounts.
  setCharacterCatalogContext(() => CHARACTER_DEFINITIONS);

  const viewer = createViewer3DState({
    renderMode: "3d",
    environmentId: SceneEnvironmentId.VOID,
    performers: [],
    selectedPerformerIndex: 0,
    selectedPerformerIndices: [0],
    camera: null,
    navMode: "orbit",
    defaultProp: PropType.FIRE_DOUBLE_STAFF,
    visiblePlanes: [Plane.WALL],
    showGridLabels: false,
    effectToggles: { fire: false, led: false, trails: false },
    sceneFeatures: { environment: true, stage: true, audience: false },
  });
  setViewer3DContext(viewer);

  let mounted = $state(false);
  let ready = $state(false);

  function frameCamera(): void {
    viewer.snapCameraTo(
      { x: 0, y: FRAME.sequenceCameraHeight, z: FRAME.cameraDistance },
      { x: 0, y: FRAME.sequenceTargetHeight, z: 0 },
      undefined,
      false
    );
  }

  onMount(() => {
    viewer.enter3D(sequence);
    viewer.setCharacterScoped(characterId as AvatarId);
    viewer.setPropScoped(prop);
    mounted = true;
  });

  $effect(() => {
    const next = prop;
    if (mounted) untrack(() => viewer.setPropScoped(next));
  });
  $effect(() => {
    if (ready) untrack(frameCamera);
  });

  onDestroy(() => viewer.dispose());
</script>

<div
  class="sequence-stage"
  data-testid="hunt-sequence-stage"
  data-ready={ready}
>
  {#if mounted}
    <Viewer3DCanvas
      sequenceData={sequence}
      {currentStep}
      {isPlaying}
      {bpm}
      leftPropType={prop}
      rightPropType={prop}
      hideOverlays
      hideSceneMarkers
      hidePerformerBadges
      hideOrientationHelpers
      weldPerformerGrip
      enablePerformerLocomotion={false}
      enableEffects={false}
      rendererHandleRequired
      initialRevealMode="streaming"
      cameraFov={FRAME.fov}
      onSceneReadyChange={(value) => (ready = value)}
    />
  {/if}
</div>

<style>
  .sequence-stage {
    position: absolute;
    inset: 0;
  }
</style>
