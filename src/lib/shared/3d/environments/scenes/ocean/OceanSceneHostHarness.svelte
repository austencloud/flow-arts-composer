<script lang="ts">
  /**
   * Test harness: the Ocean scene inside a group lifted the way the
   * environment host (Environment3D.svelte) lifts every registered world.
   */
  import { Canvas, T } from "@threlte/core";
  import type { Group } from "three";
  import OceanScene from "./OceanScene.svelte";

  let { lift, onHost }: { lift: number; onHost: (group: Group) => void } = $props();
</script>

<div style="width: 320px; height: 200px;">
  <Canvas>
    <T.Group name="OceanHostFrame" position.y={lift} oncreate={(group) => onHost(group)}>
      <OceanScene worldYOffset={lift} />
    </T.Group>
  </Canvas>
</div>
