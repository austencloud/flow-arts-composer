<script lang="ts">
  /**
   * Compound Words - print-book sheet after Compound Letters, rebuilt from the
   * original book's page 24 (2026-12-01). Print only: it is not in the
   * manifest, so the website's Guide navigation never lists it.
   *
   * The three compound words DJ, EK and FL, each written twice (DJDJ, EKEK,
   * FLFL) from one β start, in both handpath modes:
   *   Tog-Opp   - hands together at β S, apart through α W/E, together at β N,
   *               apart again through α E/W, home at β S. Each hand keeps
   *               circling (blue S→W→N→E→S, red S→E→N→W→S), so the arms cross:
   *               "cross your arms or body turn".
   *   Split-Opp - hands together at β W, split to α S/N, together at β E,
   *               split to α N/S, home at β W (blue W→S→E→N→W, red the mirror).
   * Columns follow Compound Letters: DJ dual-pro, EK dual-anti, FL blue-anti
   * + red-pro. Anti hands flip the thumb every step. Reversal dots are derived
   * by bakeReversals, never authored here.
   */
  import PictographContainer from "#lib/shared/pictograph/shared/components/PictographContainer.svelte";
  import { createMotionData } from "#lib/shared/pictograph/shared/domain/models/motion-data.js";
  import {
    MotionType,
    HandSide,
    Orientation,
    RotationDirection,
  } from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";
  import {
    GridMode,
    GridLocation,
  } from "#lib/shared/pictograph/grid/domain/enums/grid-enums.js";
  import { getGridPlacementFromLocations } from "#lib/shared/pictograph/grid/services/grid-placement-deriver.js";
  import { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
  import { Letter } from "#lib/shared/foundation/domain/models/letter.js";
  import type { StepData } from "#lib/shared/foundation/domain/models/step-data.js";
  import { bakeReversals } from "../_data/guide-sequence-adapter";

  const S = 816 / 612; // pt → px (4/3)
  const { NORTH: N, EAST: E, SOUTH: SO_, WEST: W } = GridLocation;
  const { IN, OUT } = Orientation;
  const CW = RotationDirection.CLOCKWISE;
  const CCW = RotationDirection.COUNTER_CLOCKWISE;

  const HP_CW = new Set(["s-w", "w-n", "n-e", "e-s"]);
  const hpDir = (from: GridLocation, to: GridLocation) =>
    HP_CW.has(`${from}-${to}`) ? CW : CCW;

  const shift = (
    color: HandSide,
    from: GridLocation,
    to: GridLocation,
    anti: boolean,
    so: Orientation
  ) => {
    const dir = hpDir(from, to);
    return createMotionData({
      motionType: anti ? MotionType.ANTI : MotionType.PRO,
      rotationDirection: anti ? (dir === CW ? CCW : CW) : dir,
      startLocation: from,
      endLocation: to,
      startOrientation: so,
      endOrientation: anti ? (so === IN ? OUT : IN) : so,
      turns: 0,
      color,
      propType: PropType.STAFF,
      gridMode: GridMode.DIAMOND,
    });
  };
  const hold = (color: HandSide, loc: GridLocation) =>
    createMotionData({
      motionType: MotionType.STATIC,
      startLocation: loc,
      endLocation: loc,
      startOrientation: IN,
      endOrientation: IN,
      color,
      propType: PropType.STAFF,
      gridMode: GridMode.DIAMOND,
    });

  // A mode = each hand's five stops (start + four steps).
  type Mode = { key: string; label: string; blue: GridLocation[]; red: GridLocation[] };
  const MODES: Mode[] = [
    { key: "tog", label: "Tog-Opp", blue: [SO_, W, N, E, SO_], red: [SO_, E, N, W, SO_] },
    { key: "split", label: "Split-Opp", blue: [W, SO_, E, N, W], red: [W, N, E, SO_, W] },
  ];
  // A word = its two letters + which hands run anti.
  type Word = { name: string; letters: [Letter, Letter]; blueAnti: boolean; redAnti: boolean };
  const WORDS: Word[] = [
    { name: "DJ", letters: [Letter.D, Letter.J], blueAnti: false, redAnti: false },
    { name: "EK", letters: [Letter.E, Letter.K], blueAnti: true, redAnti: true },
    { name: "FL", letters: [Letter.F, Letter.L], blueAnti: true, redAnti: false },
  ];

  const startBox = (m: Mode): StepData =>
    ({
      id: `cw-${m.key}-start`,
      letter: Letter.BETA,
      gridMode: GridMode.DIAMOND,
      stepNumber: 0,
      startPlacement: getGridPlacementFromLocations(m.blue[0]!, m.red[0]!),
      endPlacement: getGridPlacementFromLocations(m.blue[0]!, m.red[0]!),
      motions: {
        left: hold(HandSide.LEFT, m.blue[0]!),
        right: hold(HandSide.RIGHT, m.red[0]!),
      },
    }) as unknown as StepData;

  const wordSteps = (m: Mode, w: Word): StepData[] => {
    let blueO: Orientation = IN;
    let redO: Orientation = IN;
    const steps: StepData[] = [];
    for (let i = 0; i < 4; i++) {
      const left = shift(HandSide.LEFT, m.blue[i]!, m.blue[i + 1]!, w.blueAnti, blueO);
      const right = shift(HandSide.RIGHT, m.red[i]!, m.red[i + 1]!, w.redAnti, redO);
      blueO = left.endOrientation;
      redO = right.endOrientation;
      steps.push({
        id: `cw-${m.key}-${w.name}-${i + 1}`,
        letter: w.letters[i % 2],
        gridMode: GridMode.DIAMOND,
        startPlacement: getGridPlacementFromLocations(m.blue[i]!, m.red[i]!),
        endPlacement: getGridPlacementFromLocations(m.blue[i + 1]!, m.red[i + 1]!),
        stepNumber: i + 1,
        motions: { left, right },
      } as unknown as StepData);
    }
    return bakeReversals(steps);
  };

  // ── Geometry (pt) ──────────────────────────────────────────────────────────
  const CELL = 90; // 120px
  const LABEL_X = 24;
  const START_X = 114;
  const ROW_X = START_X + CELL;
  const BLOCK_Y = [150, 440];
  const RULE_Y = 422;

  const PARA =
    "These are the simplest words that use the compound letters DJ, EK, and FL.<br>" +
    "For <em>Tog-Opp</em>, cross your arms or body turn to use the plane behind you.<br>" +
    "For <em>Split-Opp</em>, either body turn or use negative space.<br>" +
    "Both versions are equally valid. Try them yourself!";

  const PICTO_FLAGS = {
    showGrid: true,
    showTKA: true,
    showPlacements: false,
    showReversals: true,
    showTnD: false,
    showElemental: false,
    showNonRadialPoints: false,
    showHandPoints: true,
    darkMode: false,
    printMode: true,
    disableTransitions: true,
  } as const;
</script>

<div class="compound-words">
  <p class="para" style="top:{60 * S}px; font-size:{15 * S}px; line-height:{20 * S}px">
    {@html PARA}
  </p>

  <div class="rule" style="left:{40 * S}px; top:{RULE_Y * S}px; width:{532 * S}px"></div>

  {#each MODES as m, mi (m.key)}
    {@const y0 = BLOCK_Y[mi]!}
    <span
      class="mode"
      style="left:{LABEL_X * S}px; top:{(y0 + CELL * 0.4) * S}px; width:{(START_X - LABEL_X - 8) *
        S}px; font-size:{14 * S}px">{m.label}</span
    >
    <div
      class="mini"
      style="left:{START_X * S}px; top:{y0 * S}px; width:{CELL * S}px; height:{CELL * S}px"
    >
      <PictographContainer
        pictographData={startBox(m)}
        gridMode={GridMode.DIAMOND}
        leftPropTypeOverride={PropType.STAFF}
        rightPropTypeOverride={PropType.STAFF}
        stepNumberOverride={true}
        {...PICTO_FLAGS}
      />
    </div>
    {#each WORDS as w, wi (w.name)}
      {#each wordSteps(m, w) as sd, i (sd.id)}
        <div
          class="mini"
          style="left:{(ROW_X + i * CELL) * S}px; top:{(y0 + wi * CELL) *
            S}px; width:{CELL * S}px; height:{CELL * S}px"
        >
          <PictographContainer
            pictographData={sd}
            gridMode={GridMode.DIAMOND}
            leftPropTypeOverride={PropType.STAFF}
            rightPropTypeOverride={PropType.STAFF}
            stepNumberOverride={true}
            {...PICTO_FLAGS}
          />
        </div>
      {/each}
    {/each}
  {/each}
</div>

<style>
  /* Absolute layer over the whole GuidePage sheet; coords map straight to pt×S. */
  .compound-words {
    position: absolute;
    inset: 0;
    color: #141414;
  }

  .para {
    position: absolute;
    left: 0;
    right: 0;
    margin: 0;
    text-align: center;
    font-family: "Cambria", Georgia, "Times New Roman", serif;
  }

  .rule {
    position: absolute;
    height: 2.5px;
    background: #141414;
  }

  .mode {
    position: absolute;
    font-family: "Cambria", Georgia, "Times New Roman", serif;
    font-style: italic;
    text-align: center;
    line-height: 1;
    white-space: nowrap;
  }

  .mini {
    position: absolute;
    border: 1px solid #c4c4cc;
    box-sizing: border-box;
  }
</style>
