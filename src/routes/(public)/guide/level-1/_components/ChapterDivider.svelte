<script lang="ts">
  /**
   * Chapter divider sheet for the printed book (originals 6, 18 and 30,
   * restored 2026-12-01). The original framed the chapter number and its
   * topics with two rows of four motion emblems; here those emblems are drawn
   * by the renderer (SequenceMandala, the same forms as the cover) in the
   * hands' own blue and red, never hand-drawn.
   */
  import SequenceMandala from "#lib/shared/mandala/components/SequenceMandala.svelte";
  import type { GuideGroup } from "../_data/guide-manifest";

  let { group }: { group: GuideGroup } = $props();

  // Topic lines per chapter (the original's, with CAPs renamed LOOPs).
  const TOPICS: Record<GuideGroup, string[]> = {
    "1.0": ["Positions", "Motions"],
    "1.1": ["Letters"],
    "1.2": ["Words", "LOOPs", "Reversals"],
  };

  const m = (mt: string, rd: string, sl: string, el: string, so: string, eo: string) => ({
    motionType: mt,
    rotationDirection: rd,
    startLocation: sl,
    endLocation: el,
    startOrientation: so,
    endOrientation: eo,
  });
  const step = (left: ReturnType<typeof m>, right: ReturnType<typeof m>) => ({
    motions: { left, right },
  });
  const seq = (steps: ReturnType<typeof step>[]) => ({
    leftPropType: "staff",
    rightPropType: "staff",
    steps,
  });
  type Mo = ReturnType<typeof m>;
  // One hand's four steps round the grid. `rd` is the prop's spin; an anti
  // prop spins against its hand path.
  const ring = (mt: "pro" | "anti", rd: "cw" | "ccw", from: string): Mo[] => {
    const pathCw = mt === "pro" ? rd === "cw" : rd === "ccw";
    const cw = ["n", "e", "s", "w"];
    const order = pathCw ? cw : [...cw].reverse();
    const at = order.indexOf(from);
    return [0, 1, 2, 3].map((k) => {
      const loc = order[(at + k) % 4]!;
      const next = order[(at + k + 1) % 4]!;
      const [so, eo] = mt === "anti" ? (k % 2 === 0 ? ["in", "out"] : ["out", "in"]) : ["in", "in"];
      return m(mt, rd, loc, next, so!, eo!);
    });
  };
  // One hand dashing across and back, twice.
  const dash = (from: string): Mo[] => {
    const opp: Record<string, string> = { n: "s", e: "w", s: "n", w: "e" };
    return [0, 1, 2, 3].map((k) => {
      const loc = k % 2 === 0 ? from : opp[from]!;
      const [so, eo] = k % 2 === 0 ? ["in", "out"] : ["out", "in"];
      return m("dash", "noRotation", loc, opp[loc]!, so!, eo!);
    });
  };
  // Each emblem pairs two different motion types, so the blue and red hand
  // paths stay apart and read in their own colours.
  const pair = (left: Mo[], right: Mo[]) => seq(left.map((l, i) => step(l, right[i]!)));
  const TOP = [
    pair(ring("pro", "cw", "n"), dash("w")),
    pair(ring("anti", "ccw", "n"), ring("pro", "ccw", "s")),
    pair(dash("n"), ring("anti", "cw", "s")),
    pair(ring("pro", "ccw", "e"), ring("anti", "cw", "w")),
  ];
  const BOTTOM = [
    pair(ring("anti", "cw", "n"), ring("pro", "cw", "s")),
    pair(dash("w"), ring("pro", "ccw", "n")),
    pair(ring("pro", "cw", "w"), ring("anti", "ccw", "e")),
    pair(ring("anti", "ccw", "e"), dash("n")),
  ];
  // The hands' own colours (blue left, red right); purple where they meet.
  const PALETTE = {
    leftStroke: "#2e3192",
    leftFill: "#2e319210",
    rightStroke: "#ed1c24",
    rightFill: "#ed1c2410",
    purpleStroke: "#6d28d9",
    purpleFill: "#6d28d910",
  };
  const SIZE = 96;
  // Sheet type is fixed paper size (px on the 816px sheet), set inline like
  // the other print pages.
  const NUM_PX = 60;
  const TOPIC_PX = 76;
</script>

{#snippet emblems(row: ReturnType<typeof seq>[])}
  <div class="emblems" aria-hidden="true">
    {#each row as s, i (i)}
      <SequenceMandala
        sequence={s}
        size={SIZE}
        darkMode={false}
        palette={PALETTE}
        leftPropType="staff"
        rightPropType="staff"
        pathShape="arc"
        strokeWidth={4}
      />
    {/each}
  </div>
{/snippet}

<div class="divider">
  {@render emblems(TOP)}
  <div class="num" style="font-size:{NUM_PX}px">{group}</div>
  <div class="stem"></div>
  <div class="topics" style="font-size:calc({TOPIC_PX}px * var(--guide-script-scale, 1))">
    {#each TOPICS[group] as t (t)}<span>{t}</span>{/each}
  </div>
  <div class="stem"></div>
  {@render emblems(BOTTOM)}
</div>

<style>
  .divider {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: space-between;
    padding: 0.2in 0 0.3in;
    color: #1a1a1a;
  }
  .emblems {
    display: flex;
    gap: 6px;
  }
  .num {
    font-family: "Fraunces", Georgia, serif;
    font-style: normal;
    font-variation-settings: "opsz" 144, "wght" 600, "WONK" 0;
    line-height: 1;
    margin-top: 0.2in;
  }
  .stem {
    flex: 1 1 0;
    min-height: 0.6in;
    width: 2px;
    background: #1a1a1a;
    margin: 0.25in 0;
  }
  .topics {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.06in;
    font-family: var(--guide-script);
    font-style: italic;
    font-weight: var(--guide-script-weight, 400);
    line-height: 1.05;
  }
</style>
