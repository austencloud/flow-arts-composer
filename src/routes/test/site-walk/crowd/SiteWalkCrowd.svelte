<script lang="ts">
  /**
   * The audience when this PC keeps its own people: dressed for the weather,
   * some on blankets and chairs along the front, the rest standing, watching,
   * and clapping now and then.
   */
  import { onDestroy } from "svelte";
  import { T, useTask, useThrelte } from "@threlte/core";
  import type { Camera, Vector3, WebGLRenderer } from "three";
  import type { Audience } from "./audience-plan";
  import { fetchPerson } from "./crowd-cast";
  import { WalkCrowd } from "./crowd-figures";
  import { AudienceSeats } from "./crowd-seats";

  interface Props {
    audience: Audience;
    /** The ground's height, so blankets lie on it. */
    floor?: (p: { x: number; z: number }) => number;
    /** Toward the light that casts their shadows. */
    sun: Vector3;
    /** Where the show is. */
    watch: { x: number; y: number; z: number } | null;
    /** Goes up by one each time there is something to clap for. */
    applause?: number;
    /** Everyone who was asked for has arrived. */
    onArrived?: () => void;
  }
  const props: Props = $props();

  const { renderer, camera } = useThrelte() as unknown as { renderer: WebGLRenderer; camera: { current: Camera } };
  const crowd = new WalkCrowd(renderer, fetchPerson);
  const seats = new AudienceSeats();

  $effect(() => crowd.setSun(props.sun));
  $effect(() => {
    crowd.watch = props.watch;
  });
  $effect(() => {
    const { audience } = props;
    seats.set(audience.chairs, audience.blankets, props.floor);
    void crowd.show(audience.figures).then(() => props.onArrived?.());
  });
  let heard = 0;
  $effect(() => {
    const count = props.applause ?? 0;
    if (count > heard) crowd.applaud(0.95);
    heard = count;
  });

  useTask((delta) => {
    crowd.update(delta, camera.current);
  });

  onDestroy(() => {
    crowd.dispose();
    seats.dispose();
  });
</script>

<T is={crowd.group} />
<T is={seats.group} />
