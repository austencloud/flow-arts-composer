<script lang="ts">
  /** One stress-pose stage: its own canvas, fixed camera, fixed lights, round floor. */
  import { Canvas, T } from "@threlte/core";
  import { AgXToneMapping, Color, PCFSoftShadowMap } from "three";
  import OrbitControls from "#lib/shared/3d/components/OrbitControls.svelte";
  import HuntPoseScene from "./HuntPoseScene.svelte";
  import { FRAME, type StressPoseId } from "./avatar-hunt-data";

  interface Props {
    modelUrl: string;
    pose: StressPoseId;
    heightMeters: number;
    onHandError: (errors: {
      left: number | null;
      right: number | null;
    }) => void;
    onLoadError: (message: string) => void;
  }

  let { modelUrl, pose, heightMeters, onHandError, onLoadError }: Props =
    $props();
  const background = new Color("#171a20");
</script>

<div class="pose-stage" data-testid="hunt-pose-stage">
  <Canvas dpr={1} shadows={PCFSoftShadowMap} toneMapping={AgXToneMapping}>
    <T is={background} attach="background" />
    <T.PerspectiveCamera
      makeDefault
      position={[0, FRAME.cameraHeight, FRAME.cameraDistance]}
      fov={FRAME.fov}
    >
      <OrbitControls
        target={[0, FRAME.targetHeight, 0]}
        minDistance={1.8}
        maxDistance={9}
        minPolarAngle={0.3}
        maxPolarAngle={Math.PI * 0.72}
        enableDamping
        enablePan={false}
      />
    </T.PerspectiveCamera>
    <T.HemisphereLight color="#ffffff" groundColor="#3a414d" intensity={1.8} />
    <T.DirectionalLight position={[3.5, 5.5, 4]} intensity={2.8} castShadow />
    <T.DirectionalLight
      position={[-4, 3, 2]}
      intensity={1.55}
      color="#dbeafe"
    />
    <T.DirectionalLight position={[0, 3, -4]} intensity={1.6} color="#fef3c7" />
    <HuntPoseScene
      {modelUrl}
      {pose}
      {heightMeters}
      {onHandError}
      {onLoadError}
    />
    <T.Mesh rotation.x={-Math.PI / 2} receiveShadow>
      <T.CircleGeometry args={[2.15, 72]} />
      <T.MeshStandardMaterial color="#272c35" roughness={0.82} />
    </T.Mesh>
  </Canvas>
</div>

<style>
  .pose-stage {
    position: absolute;
    inset: 0;
  }

  .pose-stage :global(canvas) {
    display: block;
    width: 100% !important;
    height: 100% !important;
  }
</style>
