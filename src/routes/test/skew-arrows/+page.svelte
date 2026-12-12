<!--
  Skewed-step arrows through the production pictograph. Cells come from the
  `cells` query: `label:left|right` where a hand is `type,start,end,dir[,turns[,ori]]`,
  cells split by `;`. `fields=1` adds the skew fields a table row carries.
-->
<script lang="ts">
  import { page } from "$app/state";
  import { handSkew } from "@tka/render-core";
  import PictographContainer from "#lib/shared/pictograph/shared/components/PictographContainer.svelte";
  import { createMotionData } from "#lib/shared/pictograph/shared/domain/models/motion-data.js";
  import { createPictographData } from "#lib/shared/pictograph/shared/domain/factories/create-pictograph-data.js";
  import { calculateEndOrientation } from "#lib/shared/pictograph/prop/services/orientation-calculator.js";
  import { deriveGridMode } from "#lib/shared/pictograph/grid/services/grid-mode-deriver.js";
  import {
    HandSide,
    Orientation,
  } from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";

  const DEFAULT_CELLS =
    "A‡:pro,s,nw,cw|pro,n,se,cw;B‡:anti,s,nw,ccw|anti,n,se,ccw;A=:pro,s,sw,cw|pro,n,ne,cw;B=:anti,s,sw,ccw|anti,n,ne,ccw;A+:pro,s,w,cw|pro,n,se,cw;A:pro,s,w,cw|pro,n,e,cw;B:anti,s,w,ccw|anti,n,e,ccw";

  const query = $derived(page.url.searchParams);
  const size = $derived(Number(query.get("size") ?? 300));
  const withFields = $derived(query.get("fields") === "1");

  function motion(text: string, hand: HandSide) {
    const [type, start, end, dir, turns = "0", ori = "in"] = text.split(",");
    const travel =
      type === "pro"
        ? dir
        : type === "anti"
          ? dir === "cw"
            ? "ccw"
            : "cw"
          : "static";
    const skew = withFields ? handSkew(start!, end!, travel as never) : null;
    const base = {
      motionType: type as never,
      rotationDirection: dir as never,
      startLocation: start as never,
      endLocation: end as never,
      turns: turns === "fl" ? ("fl" as const) : Number(turns),
      startOrientation: ori as Orientation,
      hand,
      ...(skew && { skewSteps: skew.steps, skewDir: skew.direction as never }),
    };
    const draft = createMotionData(base);
    return createMotionData({
      ...base,
      endOrientation: calculateEndOrientation(draft, hand),
    });
  }

  const cells = $derived(
    (query.get("cells") ?? DEFAULT_CELLS).split(";").map((cell) => {
      const [label, hands] = cell.split(":");
      const [l, r] = hands!.split("|");
      const left = motion(l!, HandSide.LEFT);
      const right = motion(r!, HandSide.RIGHT);
      const gridMode = deriveGridMode(left, right);
      return {
        label: label!,
        pictograph: createPictographData({
          letter: (label!.match(/^[A-Z]/)?.[0] ?? null) as never,
          gridMode,
          motions: {
            left: { ...left, gridMode },
            right: { ...right, gridMode },
          },
        }),
      };
    })
  );
</script>

<div class="cells">
  {#each cells as cell, i (i)}
    <figure style:width="{size}px">
      <div style:height="{size}px">
        <PictographContainer pictographData={cell.pictograph} />
      </div>
      <figcaption>{cell.label}</figcaption>
    </figure>
  {/each}
</div>

<style>
  .cells {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    padding: 12px;
    background: white;
  }

  figure {
    margin: 0;
  }

  figcaption {
    color: black;
    text-align: center;
  }
</style>
