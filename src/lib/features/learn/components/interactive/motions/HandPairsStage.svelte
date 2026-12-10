<!--
  Hand Motions, stage 2: two hands find the six combinations. Each hand has
  its own grid, side by side, blue starting at West and red at East. It is one
  hand's turn at a time: its grid is framed in its colour, while the other
  grid dims and waits. A press picks the point the hand will move to: its
  arrow and a ring mark it, the hand stays put, and the pick holds for the
  round. Blue picks first, then red. Once both have picked, the two grids
  glide together and grow into one larger picture, and each arrow settles
  where the combination's own pictograph draws it. Only then, with the
  picture still, do both hands follow their arrows. The combination is named
  and its board cell fills; a pair with the hands swapped lands on the cell
  it already filled. After a short hold the picture splits back into the two
  grids, and the next round starts where the hands ended. A tap or Enter ends
  the hold early. Reduced motion swaps the grids for the picture with the
  hands already moved.

  Austen, 2026-10-11: two grids that fuse into one picture, like Fuse,
  instead of one grid where a hand's arrow could lie over the other hand.
  Then: a pick stays picked, only the hand whose turn it is is lit, and the
  grids move together and resize. Then: a pick shows only its arrow, and the
  hands move once the grids have fused, never while they fuse.
  Then (2026-10-12): learners could not tell what the six were, so an unfound
  cell, or its bar on a phone, can be tapped for a hint. It becomes the goal:
  its rule shows in the readout, and dashed rings mark the points on the
  current hand's grid that would make it. The goal clears once it is found.
  Then (2026-12-05, Lupe's visitors stopped here): a tap on the waiting grid
  makes the grid whose turn it is pulse its frame once. The hand whose turn
  it is can be dragged to a point, which picks it as a tap there does: the
  hand stays where it is, and while the finger moves the arrow and ring show
  the point it would pick. On a small grid the press targets grow to 44px
  while the rings keep their size, and on a phone the six hints are named
  tiles that fill the room under the grids. The host's `nudge` makes the
  ones not found yet pulse (a tap on the locked Next).
  Spec: docs/superpowers/specs/2026-10-10-hand-motions-rebuild-design.md
-->
<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { Crossfade } from "#lib/shared/transitions/motion.js";
  import { handGlides } from "#lib/features/create/shared/components/method-previews/method-preview-glide.js";
  import HandCombinationBoard from "#lib/shared/guide-topics/HandCombinationBoard.svelte";
  import MotionMapArrows from "#lib/shared/guide-topics/MotionMapArrows.svelte";
  import {
    HAND_COMBINATIONS,
    combinationFor,
    handPairLetter,
    handPairPictographData,
    plainTopicText,
    type HandCombination,
    type HandCombinationId,
  } from "#lib/shared/guide-topics/hand-motions-topic.js";
  import PropPlacementGrid from "#lib/shared/pictograph/grid/components/PropPlacementGrid.svelte";
  import {
    GridLocation,
    GridMode,
  } from "#lib/shared/pictograph/grid/domain/enums/grid-enums.js";
  import { getPlacementGridPoints } from "#lib/shared/pictograph/grid/services/placement-grid-points.js";
  import type { PlacementMotionMove } from "#lib/shared/pictograph/grid/state/prop-placement-motion.svelte.js";
  import { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
  import PictographContainer from "#lib/shared/pictograph/shared/components/PictographContainer.svelte";
  import { LETTER_TYPE_COLORS } from "#lib/shared/pictograph/shared/domain/constants/pictograph-constants.js";
  import { HandSide } from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";
  import type { PictographData } from "#lib/shared/pictograph/shared/domain/models/pictograph-data.js";
  import {
    BUILD_BEAT_PAUSE_MS,
    createBuildSequence,
  } from "#lib/shared/transitions/build-sequence.js";
  import {
    EASE_STANDARD,
    reducedMotion,
  } from "#lib/shared/transitions/motion.js";
  import { DURATION } from "#lib/shared/transitions/transitions.js";
  import {
    POINT_RADIUS,
    dragAim,
    pairsHitRadius,
    waitingBoardAnswer,
  } from "./hand-pairs-step";
  import {
    goalPoints,
    isMirrorPair,
    placeHand,
    roundHands,
    roundPair,
    roundTravel,
    startRound,
    type HandPair,
    type PairRound,
  } from "./hand-pairs-round";

  interface Props {
    /** Each combination found so far, with the pair that first made it. */
    found: Partial<Record<HandCombinationId, HandPair>>;
    onFind?: (id: HandCombinationId, pair: HandPair) => void;
    /** On a one-screen Guide page: the grids shrink with the host's --fit
     *  below 1 too, past the window-height floors (2026-11-03: 361 px in a
     *  358 px screen at 960x412). The lesson leaves it off. */
    fitted?: boolean;
    /** Each change makes the combinations not found yet pulse once. */
    nudge?: number;
  }

  let { found, onFind, fitted = false, nudge = 0 }: Props = $props();

  type Spots = Record<HandSide, GridLocation>;
  const BLUE = HandSide.LEFT;
  const RED = HandSide.RIGHT;
  const HANDS = [BLUE, RED] as const;
  const START: Spots = {
    [BLUE]: GridLocation.WEST,
    [RED]: GridLocation.EAST,
  };
  const POINTS = getPlacementGridPoints(GridMode.DIAMOND);
  /** Red's arrow shows, so both picks are seen before they play. */
  const LAND_MS = DURATION.dramatic;
  /**
   * How far, in grid widths, an arrow moves when the picture draws it on the
   * other side of the grid; a nudge moves it far less.
   */
  const SIDE_CHANGE = 0.1;
  /** The longest the grids wait for the picture to lay out a new pair. */
  const LAYOUT_WAIT_MS = DURATION.scene;
  /**
   * The grids glide together and grow, and each arrow settles where the
   * combination's picture draws it.
   */
  const FLIGHT_MS = DURATION.scene;
  /** The picture takes over from the two grids laid on each other. */
  const MERGE_MS = DURATION.fast;
  /** The fused picture holds still a moment before the hands move. */
  const STILL_MS = DURATION.dramatic;
  /** Both hands follow their arrows. */
  const MOVE_MS = DURATION.scene;
  /** The picture splits back into the two grids. */
  const SPLIT_MS = DURATION.scene;
  /** The same easing as the hands' travel (cubicInOut). */
  const IN_OUT = "cubic-bezier(0.65, 0, 0.35, 1)";
  const EASE = "cubic-bezier(0.4, 0, 0.2, 1)";

  interface Arrow {
    from: GridLocation;
    to: GridLocation | null;
  }

  let stage: HTMLDivElement;
  let duo: HTMLDivElement;
  let halvesBox: HTMLDivElement;
  /** The frame that pulses on each grid when the other grid is tapped. */
  const turnPulses: Partial<Record<HandSide, HTMLSpanElement>> = {};
  /** Each grid's width on screen, which sizes its press targets. */
  let halfWidth = $state<Record<HandSide, number>>({
    [BLUE]: 0,
    [RED]: 0,
  });
  /** A drag on the hand whose turn it is, and the point it would pick now. */
  let aim = $state<{
    hand: HandSide;
    to: GridLocation;
    ring: GridLocation | null;
  } | null>(null);
  let fusedFrame: HTMLDivElement;
  const halves: Partial<Record<HandSide, HTMLDivElement>> = {};
  const backdrops: Partial<Record<HandSide, HTMLDivElement>> = {};

  /** Whose pick it is; null while the two hands play together. */
  let turn = $state<HandSide | null>(BLUE);
  let round = $state<PairRound>(startRound(START[BLUE], START[RED]));
  /**
   * Where each grid's hand stands: the round's start, then, once the grids
   * are hidden under the picture, where the hand ends.
   */
  let rest = $state<Spots>({ ...START });
  let arrows = $state<Record<HandSide, Arrow>>({
    [BLUE]: { from: START[BLUE], to: null },
    [RED]: { from: START[RED], to: null },
  });
  /** The grids are gliding together, and stay laid on each other until the split. */
  let flying = $state(false);
  /** The two grids are one picture. */
  let together = $state(false);
  /** Where the picture's hands stand: the round's start until they move. */
  let fusedAt = $state<Spots>({ ...START });
  /** Both hands' moves, played on the picture once it has fused. */
  let fusedMove = $state<PlacementMotionMove | null>(null);
  /** The picture's static hands, which have a halo instead of an arrow. */
  let stillHands = $state<HandSide[]>([]);
  let pairData = $state<PictographData | null>(null);
  /** Asks the picture to report once it has laid out the new pair. */
  let pairEpoch = $state(0);
  let pairLaidOut: (() => void) | null = null;
  /** Counts fusions, so a pair laid out after the stage moved on is dropped. */
  let fusion = 0;
  let shown = $state<{
    combination: HandCombination;
    mirror: boolean;
    key: number;
    /** The learner found the combination they asked a hint for. */
    fromGoal: boolean;
  } | null>(null);
  let lit = $state<HandCombinationId | null>(null);
  /** The combination the learner asked a hint for, until it is found. */
  let goal = $state<HandCombinationId | null>(null);
  let announcement = $state("");
  let pending = $state.raw<{
    combination: HandCombination;
    pair: HandPair;
  } | null>(null);
  let holding = false;
  /** The hands have moved and the pair is named; a tap may end the hold. */
  let landed = false;
  let travelEpoch = 0;
  let stillHold: ReturnType<typeof setTimeout> | undefined;
  let flight: Animation[] = [];

  const hold = createBuildSequence();
  const foundIds = $derived(new Set(Object.keys(found) as HandCombinationId[]));
  const strip = HAND_COMBINATIONS.map((combination) => ({
    id: combination.id,
    name: plainTopicText(combination.name),
    tones: LETTER_TYPE_COLORS[combination.letterType],
  }));
  const goalCombination = $derived(
    HAND_COMBINATIONS.find((combination) => combination.id === goal) ?? null
  );
  /**
   * The readout: the goal while the learner picks and while the grids fuse,
   * else the last find. Holding the goal through the fusion keeps the last
   * find from flashing back before the new one is named. Finding the goal
   * keeps its key, so the name stays put and only the lightbulb turns into a
   * check (Austen, 2026-10-13).
   */
  const readout = $derived(
    goalCombination && (turn !== null || pending !== null)
      ? {
          combination: goalCombination,
          mirror: false,
          key: `goal-${goalCombination.id}` as string | number,
          icon: "hint" as "hint" | "found" | null,
        }
      : shown
        ? {
            combination: shown.combination,
            mirror: shown.mirror,
            key: shown.fromGoal ? `goal-${shown.combination.id}` : shown.key,
            icon: shown.fromGoal ? ("found" as const) : null,
          }
        : null
  );

  /** The points on `hand`'s grid that would make the goal, on its turn. */
  function hintsFor(hand: HandSide): GridLocation[] {
    if (!goal || turn !== hand) return [];
    return goalPoints(
      round,
      hand,
      goal,
      POINTS.map((point) => point.location)
    );
  }

  /** Asks for a hint toward a combination; asking again puts it away. */
  function toggleGoal(id: HandCombinationId) {
    goal = goal === id ? null : id;
    if (!goalCombination) return;
    announcement = t("learn_motion_path_aria", {
      name: plainTopicText(goalCombination.name),
      caption: plainTopicText(goalCombination.description),
    });
  }

  function hintLabel(name: string) {
    return t("learn_motion_pairs_hint", { name });
  }

  function setArrow(hand: HandSide, arrow: Arrow) {
    arrows = { ...arrows, [hand]: arrow };
  }

  /** The point a hand picked this round, unless it stays where it is. */
  function pickedPoint(hand: HandSide): GridLocation | null {
    const to = round.moves[hand]?.to ?? null;
    return to === round.start[hand] ? null : to;
  }

  /** The ring on `hand`'s grid: the point a drag aims at, else its pick. */
  function ringPoint(hand: HandSide): GridLocation | null {
    return aim?.hand === hand ? aim.ring : pickedPoint(hand);
  }

  /**
   * While the hand whose turn it is is dragged, its arrow and ring show the
   * point a drop would pick; the hand itself stays where it is, as after a
   * pick. A drop picks that point through the grid's own pick, as a tap does.
   */
  function aimed(hand: HandSide, target: GridLocation | null) {
    const next = dragAim(turn, hand, round.start[hand], target);
    if (next) {
      aim = { hand, ...next };
      setArrow(hand, { from: round.start[hand], to: next.to });
      return;
    }
    // The drag ended without a pick (or the pick already took the turn on).
    if (aim?.hand !== hand) return;
    aim = null;
    if (turn === hand) setArrow(hand, { from: round.start[hand], to: null });
  }

  /** One short pulse, or under reduced motion the same without the movement. */
  function pulse(element: Element, moving: Keyframe[], still: Keyframe[]) {
    element.animate(reducedMotion() ? still : moving, {
      duration: DURATION.dramatic,
      easing: EASE_STANDARD,
    });
  }

  /** A tap on the waiting grid: the grid whose turn it is answers. */
  function answerWaiting(tapped: HandSide) {
    const hand = waitingBoardAnswer(turn, tapped);
    const frame = hand === null ? undefined : turnPulses[hand];
    if (!frame) return;
    pulse(
      frame,
      [
        { opacity: 0, transform: "scale(1)" },
        { opacity: 1, transform: "scale(1.04)", offset: 0.35 },
        { opacity: 0, transform: "scale(1.08)" },
      ],
      [{ opacity: 0 }, { opacity: 1, offset: 0.35 }, { opacity: 0 }]
    );
  }

  /** The combinations not found yet pulse once, on the board and the tiles. */
  function pulseUnfound() {
    for (const cell of stage.querySelectorAll(
      ".board-slot .cell:not(.found), .found-strip li:not(.found)"
    )) {
      pulse(
        cell,
        [
          { transform: "scale(1)", filter: "brightness(1)" },
          {
            transform: "scale(1.06)",
            filter: "brightness(1.7)",
            offset: 0.4,
          },
          { transform: "scale(1)", filter: "brightness(1)" },
        ],
        [
          { filter: "brightness(1)" },
          { filter: "brightness(1.7)", offset: 0.4 },
          { filter: "brightness(1)" },
        ]
      );
    }
  }

  let lastNudge = untrack(() => nudge);
  $effect(() => {
    const asked = nudge;
    if (asked === lastNudge) return;
    lastNudge = asked;
    untrack(pulseUnfound);
  });

  function reveal() {
    if (!pending) return;
    const { combination, pair } = pending;
    pending = null;
    const first = found[combination.id];
    const mirror = !!first && isMirrorPair(first, pair);
    const fromGoal = combination.id === goal;
    shown = { combination, mirror, key: (shown?.key ?? 0) + 1, fromGoal };
    lit = combination.id;
    if (fromGoal) goal = null;
    if (!first) onFind?.(combination.id, pair);
    const named = t("learn_motion_path_aria", {
      name: plainTopicText(combination.name),
      caption: plainTopicText(combination.description),
    });
    announcement = mirror
      ? `${named} ${t("learn_motion_pairs_mirror")}`
      : named;
  }

  function cancelFlight() {
    for (const animation of flight) animation.cancel();
    flight = [];
  }

  /** From a grid's own place to the picture's: centred on it, at its size. */
  function landingFor(half: HTMLElement): string | null {
    const picture = fusedFrame.getBoundingClientRect();
    const place = half.getBoundingClientRect();
    if (!place.width) return null;
    // A zoomed lesson measures in screen pixels but moves in its own.
    const zoom = place.width / (half.offsetWidth || place.width);
    const dx =
      (picture.left + picture.width / 2 - (place.left + place.width / 2)) /
      zoom;
    const dy =
      (picture.top + picture.height / 2 - (place.top + place.height / 2)) /
      zoom;
    return `translate(${dx}px, ${dy}px) scale(${picture.width / place.width})`;
  }

  /** A grid and the backdrop under it, which travel as one. */
  function gridLayers(hand: HandSide): HTMLElement[] {
    return [halves[hand], backdrops[hand]].filter(
      (layer): layer is HTMLDivElement => layer !== undefined
    );
  }

  /** Both grids glide onto the picture, the hands where they started. */
  function flyTogether() {
    cancelFlight();
    for (const hand of HANDS) {
      for (const layer of gridLayers(hand)) {
        const met = landingFor(layer);
        if (!met) continue;
        flight.push(
          layer.animate([{ transform: "none" }, { transform: met }], {
            duration: FLIGHT_MS,
            easing: IN_OUT,
            fill: "forwards",
          })
        );
      }
    }
  }

  /** Where an element sits in a frame, in frame widths from its centre. */
  function spotIn(element: Element, frame: Element): [number, number] {
    const box = element.getBoundingClientRect();
    const area = frame.getBoundingClientRect();
    return [
      (box.left + box.width / 2 - area.left - area.width / 2) / area.width,
      (box.top + box.height / 2 - area.top - area.height / 2) / area.width,
    ];
  }

  /**
   * An arrow the picture draws across its grid's centre from where it lies
   * alone, as a Cross-Shift's dash moving off the other hand's end point. A
   * glide there would sweep it over both hands.
   */
  function crossesOver(arrow: Element, target: Element, half: Element) {
    const [x0, y0] = spotIn(arrow, half);
    const [x1, y1] = spotIn(target, fusedFrame);
    return Math.hypot(x1 - x0, y1 - y0) > SIDE_CHANGE;
  }

  /**
   * A grid lays its one hand out alone, and the picture lays the pair out by
   * the combination's own placement: an arrow on the other side of its
   * point, a hand nudged off the other hand's on a shared point. Each glides
   * there while the grids fly, so the picture takes over without a jump. An
   * arrow that changes sides fades out and back in on its new side instead.
   */
  function settleIntoPicture() {
    for (const hand of HANDS) {
      const half = halves[hand];
      if (!half) continue;
      const pairs = [
        [
          half.querySelector(".pictograph-layer"),
          fusedFrame.querySelector(".pictograph-layer"),
        ],
        [
          half.querySelector(".motion-map-arrows .layer.shown"),
          fusedFrame.querySelector(".pair-arrows"),
        ],
      ];
      for (const [from, to] of pairs) {
        if (!from || !to) continue;
        const arrow = `.${hand}-arrow-svg`;
        const target = to.querySelector(arrow);
        for (const { element, keyframes } of handGlides(from, to, hand)) {
          if (
            target &&
            element.matches(arrow) &&
            crossesOver(element, target, half)
          ) {
            const [start, end] = keyframes;
            flight.push(
              element.animate(
                [
                  { ...start, opacity: 1, offset: 0, easing: EASE },
                  { ...start, opacity: 0, offset: 0.35 },
                  { ...end, opacity: 0, offset: 0.5, easing: EASE },
                  { ...end, opacity: 1, offset: 0.85 },
                  { ...end, opacity: 1, offset: 1 },
                ],
                { duration: FLIGHT_MS, fill: "forwards" }
              )
            );
            continue;
          }
          flight.push(
            element.animate(keyframes, {
              duration: FLIGHT_MS,
              easing: IN_OUT,
              fill: "forwards",
            })
          );
        }
      }
    }
  }

  /** The picture fades in over the two grids, which now match it. */
  function merge() {
    flight.push(
      fusedFrame.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: MERGE_MS,
        easing: "ease-out",
        fill: "forwards",
      })
    );
  }

  /** The picture splits back into the two grids, which slide to their places. */
  function flyApart() {
    cancelFlight();
    if (reducedMotion()) return;
    for (const hand of HANDS) {
      for (const layer of gridLayers(hand)) {
        const met = landingFor(layer);
        if (!met) continue;
        flight.push(
          layer.animate(
            [
              { transform: met, opacity: 0, offset: 0 },
              { transform: met, opacity: 0, offset: 0.2 },
              { transform: met, opacity: 1, offset: 0.5, easing: EASE },
              { transform: "none", opacity: 1, offset: 1 },
            ],
            SPLIT_MS
          )
        );
      }
    }
    flight.push(
      fusedFrame.animate(
        [
          { opacity: 1, offset: 0 },
          { opacity: 1, offset: 0.15 },
          { opacity: 0, offset: 0.55 },
          { opacity: 0, offset: 1 },
        ],
        SPLIT_MS
      )
    );
  }

  async function focusGrid(hand: HandSide) {
    await tick();
    halves[hand]
      ?.querySelector<HTMLElement>('button, [role="button"][tabindex="0"]')
      ?.focus({ preventScroll: true });
  }

  /**
   * The grids go inert while they are one picture, so a keyboard user's focus
   * waits on the picture and comes back to blue's grid after the split.
   */
  function join() {
    if (halvesBox.contains(document.activeElement))
      duo.focus({ preventScroll: true });
    together = true;
  }

  function part() {
    const refocus = document.activeElement === duo;
    together = false;
    if (refocus) void focusGrid(BLUE);
  }

  /** Resolves once the picture has laid out its new pair, or after a wait. */
  function layOutPair(data: PictographData): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(giveUp);
        pairLaidOut = null;
        resolve();
      };
      const giveUp = setTimeout(done, LAYOUT_WAIT_MS);
      pairLaidOut = done;
      pairData = data;
      pairEpoch += 1;
    });
  }

  /**
   * The picture draws the pair by its letter, which only the second pick
   * settles: alone, blue's dash takes its usual side, and the letter can put
   * it on the other, clear of where red's hand ends (a Cross-Shift). The
   * letter and the picture's layout come first, so the glide carries each
   * arrow to where the picture draws it.
   */
  function fuse() {
    const pair = roundPair(round);
    const hands = roundHands(round);
    if (!pair || !hands) return;
    pending = { combination: combinationFor(pair.blue, pair.red), pair };
    holding = true;
    turn = null;
    stillHands = HANDS.filter((hand) => round.moves[hand]?.move === "static");
    const ends: Spots = { [BLUE]: hands.left.to, [RED]: hands.right.to };
    const current = ++fusion;
    const picked = performance.now();
    void handPairLetter(hands.left, hands.right).then(async (letter) => {
      if (current !== fusion) return;
      await layOutPair(handPairPictographData(hands.left, hands.right, letter));
      if (current !== fusion) return;
      playFusion(ends, Math.max(0, LAND_MS - (performance.now() - picked)));
    });
  }

  /**
   * After red's arrow has shown for `landMs`, the grids glide together, the
   * picture takes over, and then both hands follow their arrows.
   */
  function playFusion(ends: Spots, landMs: number) {
    if (reducedMotion()) {
      fusedAt = ends;
      rest = ends;
      join();
      landed = true;
      reveal();
      stillHold = setTimeout(split, BUILD_BEAT_PAUSE_MS * 3);
      return;
    }
    hold.play(
      [
        { pause: landMs },
        {
          act: () => {
            flying = true;
            flyTogether();
            settleIntoPicture();
          },
        },
        { pause: FLIGHT_MS },
        { act: merge },
        { pause: MERGE_MS },
        {
          act: () => {
            join();
            // The grids are hidden now, so their hands can stand where the
            // round ends, ready for the split.
            rest = ends;
          },
        },
        { pause: STILL_MS },
        {
          act: () => {
            // The hands travel from the round's start while the picture's
            // spots move to the end, so they stay there when the travel ends.
            fusedMove = roundTravel(round, ++travelEpoch, MOVE_MS);
            fusedAt = ends;
          },
        },
        { pause: MOVE_MS },
        {
          act: () => {
            landed = true;
            reveal();
          },
        },
        { pause: BUILD_BEAT_PAUSE_MS * 2 },
      ],
      split
    );
  }

  /** Back to two grids; the next round starts where the hands ended. */
  function split() {
    if (!holding) return;
    holding = false;
    landed = false;
    hold.cancel();
    clearTimeout(stillHold);
    reveal();
    rest = { ...fusedAt };
    round = startRound(fusedAt[BLUE], fusedAt[RED]);
    for (const hand of HANDS) setArrow(hand, { from: fusedAt[hand], to: null });
    aim = null;
    flying = false;
    turn = BLUE;
    part();
    flyApart();
  }

  /** Once the hands have moved, a tap or Enter ends the hold at once. */
  function takeOver() {
    if (holding && landed) split();
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.key === "Enter" || event.key === " ") takeOver();
  }

  /** A hand's pick holds for the round; blue's passes the turn to red. */
  function pick(hand: HandSide, to: GridLocation) {
    if (turn !== hand) return;
    const next = placeHand(round, hand, to);
    if (!next.moves[hand]) return;
    round = next;
    aim = null;
    setArrow(hand, { from: round.start[hand], to });
    if (hand === RED) {
      fuse();
      return;
    }
    const refocus = halves[BLUE]?.contains(document.activeElement) ?? false;
    turn = RED;
    if (refocus) void focusGrid(RED);
  }

  onMount(() => {
    duo.addEventListener("pointerdown", takeOver, { capture: true });
    duo.addEventListener("keydown", handleKeydown, { capture: true });
    return () => {
      duo.removeEventListener("pointerdown", takeOver, { capture: true });
      duo.removeEventListener("keydown", handleKeydown, { capture: true });
      fusion += 1;
      hold.cancel();
      clearTimeout(stillHold);
      cancelFlight();
    };
  });
</script>

<div class="pairs-stage" class:fitted bind:this={stage}>
  <div class="pairs-layout">
    <div class="duo" class:together class:flying bind:this={duo} tabindex="-1">
      <!-- The grids draw no backdrop of their own: these lie under both, so
           while the grids glide onto each other each shows the other's hand. -->
      <div class="backdrops" aria-hidden="true">
        {#each HANDS as hand (hand)}
          <div
            class="backdrop"
            class:waiting={turn !== null && turn !== hand}
            data-hand-grid={hand === RED ? "red-backdrop" : "blue-backdrop"}
            bind:this={backdrops[hand]}
          ></div>
        {/each}
      </div>
      <div class="halves" inert={together} bind:this={halvesBox}>
        {#each HANDS as hand (hand)}
          {@const red = hand === RED}
          {@const picked = ringPoint(hand)}
          {@const hints = hintsFor(hand)}
          {@const hitRadius = pairsHitRadius(halfWidth[hand])}
          {@const wideHits = hitRadius > POINT_RADIUS}
          <!-- A tap on the waiting grid is answered by the other grid's
               frame; the grid's points stay a pointer's and keyboard's own. -->
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div
            class="half"
            class:red
            data-hand-grid={red ? "red" : "blue"}
            class:turn={turn === hand}
            class:waiting={turn !== null && turn !== hand}
            class:wide-hits={wideHits}
            bind:this={halves[hand]}
            bind:clientWidth={halfWidth[hand]}
            onpointerdown={() => answerWaiting(hand)}
          >
            <span
              class="turn-pulse"
              aria-hidden="true"
              bind:this={turnPulses[hand]}
            ></span>
            <PropPlacementGrid
              gridMode={GridMode.DIAMOND}
              hands={red ? "right" : "left"}
              leftPropType={PropType.HAND}
              rightPropType={PropType.HAND}
              leftNoun={t("pictograph_placement_noun_blue_hand")}
              rightNoun={t("pictograph_placement_noun_red_hand")}
              promptText=""
              renderTray={false}
              showUndo={false}
              initialLeftLocation={red ? null : rest[BLUE]}
              initialRightLocation={red ? rest[RED] : null}
              disabled={turn !== hand}
              editAfterCompletion={true}
              tapToMove={true}
              dragLocations={true}
              hitTargetRadius={hitRadius}
              onPick={pick}
              onDragTarget={(target) => aimed(hand, target)}
              transparentBackground={true}
              animateContent={true}
            >
              {#snippet figureLayer()}
                {#if wideHits}
                  <!-- The press targets outgrew the drawing; the rings keep
                       the grid's own size. -->
                  <svg class="targets" viewBox="0 0 950 950" aria-hidden="true">
                    {#each POINTS as point (point.location)}
                      <circle
                        cx={point.x}
                        cy={point.y}
                        r={POINT_RADIUS}
                        class:shown={turn === hand && aim === null}
                      />
                    {/each}
                  </svg>
                {/if}
                <MotionMapArrows
                  from={arrows[hand].from}
                  to={arrows[hand].to}
                  {hand}
                />
                <svg class="picked" viewBox="0 0 950 950" aria-hidden="true">
                  {#each POINTS as point (point.location)}
                    <circle
                      cx={point.x}
                      cy={point.y}
                      r="75"
                      class:shown={point.location === picked && !flying}
                    />
                  {/each}
                </svg>
                <svg class="hints" viewBox="0 0 950 950" aria-hidden="true">
                  {#each POINTS as point (point.location)}
                    <circle
                      cx={point.x}
                      cy={point.y}
                      r="95"
                      class:shown={hints.includes(point.location)}
                    />
                  {/each}
                </svg>
              {/snippet}
            </PropPlacementGrid>
          </div>
        {/each}
      </div>

      <div class="fused" bind:this={fusedFrame} inert>
        <PropPlacementGrid
          gridMode={GridMode.DIAMOND}
          leftPropType={PropType.HAND}
          rightPropType={PropType.HAND}
          leftNoun={t("pictograph_placement_noun_blue_hand")}
          rightNoun={t("pictograph_placement_noun_red_hand")}
          promptText=""
          renderTray={false}
          showUndo={false}
          initialLeftLocation={fusedAt[BLUE]}
          initialRightLocation={fusedAt[RED]}
          editAfterCompletion={false}
          dragLocations={false}
          motionMove={fusedMove}
          animateContent={true}
        >
          {#snippet figureLayer()}
            {#if pairData}
              <div class="pair-arrows">
                <PictographContainer
                  pictographData={pairData}
                  readyEpoch={pairEpoch}
                  onReady={() => pairLaidOut?.()}
                  gridMode={GridMode.DIAMOND}
                  leftPropTypeOverride={PropType.HAND}
                  rightPropTypeOverride={PropType.HAND}
                  showGrid={false}
                  showProps={false}
                  transparentBackground={true}
                  showTKA={false}
                  showReversals={false}
                  showTnD={false}
                  showElemental={false}
                  showPlacements={false}
                  showNonRadialPoints={false}
                  showHandPoints={false}
                  stepNumberOverride={false}
                />
              </div>
            {/if}
            {#each stillHands as hand (hand)}
              <MotionMapArrows from={fusedAt[hand]} to={fusedAt[hand]} {hand} />
            {/each}
          {/snippet}
        </PropPlacementGrid>
      </div>
    </div>

    <div class="results" data-hand-side="pairs">
      <div class="readout" aria-hidden="true">
        {#if readout}
          {@const tones = LETTER_TYPE_COLORS[readout.combination.letterType]}
          <Crossfade key={readout.key}>
            <div
              class="readout-copy"
              class:mirrored={readout.mirror}
              style:--tone-a={tones[0]}
              style:--tone-b={tones[1]}
            >
              <span class="readout-name">
                {#if readout.icon}
                  <span
                    class="goal-icon"
                    class:found={readout.icon === "found"}
                  >
                    <Crossfade key={readout.icon}>
                      <i
                        class="fa-solid"
                        class:fa-lightbulb={readout.icon === "hint"}
                        class:fa-check={readout.icon === "found"}
                      ></i>
                    </Crossfade>
                  </span>
                {/if}
                {plainTopicText(readout.combination.name)}
              </span>
              <span class="bar"></span>
              <span class="readout-description"
                >{plainTopicText(readout.combination.description)}</span
              >
              {#if readout.mirror}
                <span class="mirror">{t("learn_motion_pairs_mirror")}</span>
              {/if}
            </div>
          </Crossfade>
        {/if}
      </div>
      <div class="board-slot">
        <HandCombinationBoard
          found={foundIds}
          {lit}
          {goal}
          onHint={toggleGoal}
          {hintLabel}
          namesOnlyWhenNarrow
        />
      </div>
      <!-- Stacked on a phone, the board would fall under the lesson controls;
           six named tiles stand in for it and fill the room under the grids
           (2026-12-05: six thin bars in an empty half were not read as
           anything to tap). A one-screen Guide page keeps the row of bars
           its fit was sized for. -->
      <ul class="found-strip" class:tiles={!fitted}>
        {#each strip as { id, name, tones } (id)}
          {@const isFound = foundIds.has(id)}
          <li
            class:found={isFound}
            class:lit={lit === id}
            class:goal={!isFound && goal === id}
            style:--tone-a={tones[0]}
            style:--tone-b={tones[1]}
          >
            {#if fitted}
              {#if isFound}
                <span class="strip-bar" aria-hidden="true"></span>
                <span class="sr-only">{name}</span>
              {:else}
                <button
                  type="button"
                  class="strip-hint"
                  aria-pressed={goal === id}
                  aria-label={hintLabel(name)}
                  onclick={() => toggleGoal(id)}
                >
                  <span class="strip-bar"></span>
                </button>
              {/if}
            {:else if isFound}
              <span class="tile">
                <span class="tile-name">{name}</span>
                <span class="tile-bar" aria-hidden="true"></span>
                <i class="fa-solid fa-check tile-check" aria-hidden="true"></i>
              </span>
            {:else}
              <button
                type="button"
                class="tile tile-hint"
                aria-pressed={goal === id}
                aria-label={hintLabel(name)}
                onclick={() => toggleGoal(id)}
              >
                <span class="tile-name" aria-hidden="true">{name}</span>
                <span class="tile-bar" aria-hidden="true"></span>
              </button>
            {/if}
          </li>
        {/each}
      </ul>
    </div>
  </div>
  <span class="sr-only" aria-live="polite">{announcement}</span>
</div>

<style>
  .pairs-stage {
    container: hand-pairs / inline-size;
    width: 100%;
  }
  .pairs-stage.fitted {
    --fit-shrink: min(var(--fit, 1), 1);
  }
  /* The result board's cells follow its width, so on a one-screen page the
     width follows the fit, down to the column's own floor. */
  .pairs-stage.fitted .results {
    width: min(100%, max(18rem, calc(30rem * var(--fit-shrink, 1))));
    justify-self: center;
  }

  /* Two grids side by side, and the larger picture they fuse into: 1.4 times
     a grid. Stacked, the result line and the bars sit under the grids and the
     lesson controls are taller, so the picture gives up more of the window's
     height. */
  .pairs-layout {
    --pairs-gap: clamp(1rem, 2.5vw, 2.5rem);
    --half-gap: clamp(0.75rem, 2cqi, 1.5rem);
    --room: 100cqi;
    --tall: calc(
      max(17rem, calc(100 * var(--lesson-vh, 1svh) - 30rem)) *
        var(--fit-shrink, 1)
    );
    --half: min(
      calc((var(--room) - var(--half-gap)) / 2),
      calc(var(--tall) / 1.4),
      40rem
    );
    --fused: min(calc(var(--half) * 1.4), var(--room));
    display: grid;
    justify-items: center;
    align-items: center;
    gap: var(--pairs-gap);
    width: 100%;
  }

  .duo {
    position: relative;
    display: grid;
    place-items: center;
    width: calc(2 * var(--half) + var(--half-gap));
    height: var(--fused);
    outline: none;
  }

  .halves,
  .backdrops {
    grid-area: 1 / 1;
    display: grid;
    grid-template-columns: repeat(2, var(--half));
    gap: var(--half-gap);
  }

  .backdrop {
    width: var(--half);
    aspect-ratio: 1;
    border-radius: 12px;
    background: var(--dm-pictograph-bg, #0a0a0f);
    transform-origin: center;
    transition: opacity var(--transition-normal);
  }

  .half {
    --hand: var(--dm-motion-blue, var(--prop-blue, #3b82f6));
    position: relative;
    width: var(--half);
    aspect-ratio: 1;
    transform-origin: center;
    transition: opacity var(--transition-normal);
  }

  .half.red {
    --hand: var(--dm-motion-red, var(--prop-red, #ef4444));
  }

  /* Whose turn it is: a frame and a glow in the hand's colour. */
  .half::after {
    content: "";
    position: absolute;
    inset: -0.35rem;
    border: 2px solid var(--hand);
    border-radius: 1rem;
    box-shadow: 0 0 1.25rem color-mix(in srgb, var(--hand) 45%, transparent);
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--transition-normal);
  }

  .half.turn::after {
    opacity: 1;
  }

  .half.waiting,
  .backdrop.waiting {
    opacity: 0.45;
  }

  /* The halves dim themselves; the grid's own disabled fade would stack. */
  .half :global(.placement-grid.disabled) {
    opacity: 1;
  }

  .picked {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }

  .picked circle {
    fill: color-mix(in srgb, var(--hand) 22%, transparent);
    stroke: var(--hand);
    stroke-width: 2.5;
    vector-effect: non-scaling-stroke;
    opacity: 0;
    transition: opacity var(--transition-normal);
  }

  .picked circle.shown {
    opacity: 1;
  }

  /* A hint's points: dashed rings, wider than a pick's, so a pick inside one
     still reads as the pick. */
  .hints {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }

  .hints circle {
    fill: color-mix(in srgb, var(--hand) 10%, transparent);
    stroke: var(--hand);
    stroke-width: 2;
    stroke-dasharray: 5 5;
    vector-effect: non-scaling-stroke;
    opacity: 0;
    transition: opacity var(--transition-normal);
  }

  .hints circle.shown {
    opacity: 1;
  }

  /* A tap on the waiting grid: the frame of the grid whose turn it is
     swells and fades once (HandPairsStage pulse()). */
  .turn-pulse {
    position: absolute;
    inset: -0.35rem;
    border: 2px solid var(--hand);
    border-radius: 1rem;
    box-shadow: 0 0 1.75rem color-mix(in srgb, var(--hand) 70%, transparent);
    opacity: 0;
    pointer-events: none;
  }

  /* While the hand whose turn it is is dragged it stays where it is, as
     after a pick; the arrow and ring show where it would go. */
  .half :global(.dragging-left .left-prop-svg),
  .half :global(.dragging-right .right-prop-svg) {
    translate: none;
  }

  /* On a small grid the press targets are wider than the rings drawn for
     them, so the targets go clear and these rings keep the grid's own size
     (the same look as the grid's rings). */
  .half.wide-hits :global(.click-target.ring),
  .half.wide-hits :global(.click-target.ring.tappable:hover) {
    fill: transparent;
    stroke: transparent;
  }

  .half.wide-hits :global(.click-target.ring:focus-visible) {
    stroke: var(--theme-accent);
  }

  .targets {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }

  .targets circle {
    fill: color-mix(in srgb, var(--hand) 8%, transparent);
    stroke: color-mix(in srgb, var(--hand) 50%, transparent);
    stroke-width: 2;
    vector-effect: non-scaling-stroke;
    opacity: 0;
  }

  .targets circle.shown {
    opacity: 1;
  }

  .fused {
    position: absolute;
    top: 50%;
    left: 50%;
    width: var(--fused);
    aspect-ratio: 1;
    translate: -50% -50%;
    opacity: 0;
    pointer-events: none;
  }

  .together .halves,
  .together .backdrops {
    opacity: 0;
  }

  .together .fused {
    opacity: 1;
  }

  .pair-arrows {
    position: absolute;
    inset: 0;
  }

  .results {
    display: grid;
    gap: 0.6rem;
    align-content: center;
    width: 100%;
    min-width: 0;
  }

  .readout {
    min-height: 4.4rem;
  }

  .readout-copy {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    grid-template-areas:
      "name bar"
      "description description"
      "mirror mirror";
    align-items: center;
    justify-items: start;
    gap: 0.25rem 0.6rem;
  }

  /* No room for both lines stacked: a mirrored pair's note replaces the
     description it already showed. */
  .readout-copy.mirrored .readout-description {
    display: none;
  }

  .board-slot {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    /* The strip stands in for it, buttons and all. */
    visibility: hidden;
  }

  .found-strip {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 0.4rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  /* Each bar sits in a tap-sized slot, so an unfound one can ask for a
     hint. */
  .found-strip li {
    display: grid;
    align-items: center;
    min-height: 2.75rem;
  }

  .strip-hint {
    display: grid;
    align-items: center;
    width: 100%;
    height: 100%;
    padding: 0;
    border: 0;
    background: transparent;
    cursor: pointer;
  }

  .strip-hint:focus-visible {
    outline: 2px solid var(--theme-accent);
    outline-offset: 2px;
    border-radius: 0.4rem;
  }

  .strip-bar {
    display: block;
    height: 0.4rem;
    border-radius: 999px;
    background: linear-gradient(
      90deg,
      var(--tone-a) 0 50%,
      var(--tone-b) 50% 100%
    );
    opacity: 0.2;
    transition:
      opacity var(--transition-normal),
      box-shadow var(--transition-normal);
  }

  .found .strip-bar,
  .goal .strip-bar {
    opacity: 1;
  }

  .lit .strip-bar,
  .goal .strip-bar {
    box-shadow: 0 0 0 0.2rem color-mix(in srgb, var(--tone-a) 35%, transparent);
  }

  /* The lesson's tiles: three across, each its name over a bar in its
     colours, as the board's cells are; a found one is filled and checked. */
  .found-strip.tiles {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .found-strip.tiles li {
    align-items: stretch;
  }

  .tile {
    position: relative;
    display: grid;
    align-content: center;
    justify-items: center;
    gap: 0.3rem;
    box-sizing: border-box;
    width: 100%;
    height: 100%;
    min-height: 2.75rem;
    padding: 0.35rem 0.5rem;
    border: 1px solid color-mix(in srgb, var(--theme-text) 16%, transparent);
    border-radius: 0.75rem;
    background: transparent;
    color: var(--theme-text);
    font: inherit;
    transition:
      background-color var(--transition-normal),
      border-color var(--transition-normal),
      box-shadow var(--transition-normal);
  }

  .tile-hint {
    cursor: pointer;
  }

  .tile-hint:focus-visible {
    outline: 2px solid var(--theme-accent);
    outline-offset: 2px;
  }

  .tile-name {
    font-size: var(--font-size-min, 0.875rem);
    font-weight: 700;
    line-height: 1.15;
    text-align: center;
    overflow-wrap: anywhere;
    opacity: 0.6;
    transition: opacity var(--transition-normal);
  }

  .tile-bar {
    width: min(3.5rem, 70%);
    height: 0.3rem;
    border-radius: 999px;
    background: linear-gradient(
      90deg,
      var(--tone-a) 0 50%,
      var(--tone-b) 50% 100%
    );
    opacity: 0.35;
    transition: opacity var(--transition-normal);
  }

  .found .tile-name,
  .goal .tile-name,
  .found .tile-bar,
  .goal .tile-bar {
    opacity: 1;
  }

  .found .tile {
    border-color: color-mix(in srgb, var(--theme-text) 30%, transparent);
    background: color-mix(in srgb, var(--theme-text) 7%, transparent);
  }

  .goal .tile {
    border-style: dashed;
    border-color: var(--theme-text);
  }

  .lit .tile {
    border-color: var(--theme-text);
    box-shadow:
      inset 0 0 0 1px var(--theme-text),
      0 0 1rem color-mix(in srgb, var(--theme-text) 30%, transparent);
  }

  /* In the short-window row a tile is one line tall and its name reaches the
     corner, so the check sits low, beside the bar. Phone tiles are taller and
     put it back in the top corner. The phone layout of this stage lives with
     the lesson's other phone rules, in MotionsConceptExperience. */
  .tile-check {
    position: absolute;
    bottom: 0.3rem;
    right: 0.3rem;
    color: var(--theme-text);
    font-size: var(--font-size-compact);
  }

  @container hand-pairs (min-width: 52rem) {
    .pairs-layout {
      /* The grids take their full size first; the results get what is left. */
      --room: calc(100cqi - 18rem - var(--pairs-gap));
      --tall: calc(
        max(
            20rem,
            min(
              calc(100 * var(--lesson-vh, 1svh) - 25rem),
              calc(74 * var(--lesson-vh, 1svh))
            )
          ) *
          var(--fit-shrink, 1)
      );
      grid-template-columns: auto minmax(18rem, 30rem);
      justify-content: center;
    }

    .results {
      gap: 1rem;
    }

    .readout {
      min-height: 5.75rem;
    }

    .readout-copy {
      grid-template-columns: minmax(0, 1fr);
      grid-template-areas:
        "name"
        "bar"
        "description"
        "mirror";
      gap: 0.35rem;
    }

    .readout-copy.mirrored .readout-description {
      display: block;
    }

    .board-slot {
      position: static;
      width: auto;
      height: auto;
      overflow: visible;
      clip: auto;
      white-space: normal;
      visibility: visible;
    }

    .found-strip {
      display: none;
    }
  }

  /* A phone on its side has the width for the board but not the height: it
     keeps the strip, as a phone held upright does, so the grids stay in
     view. */
  @media (max-height: 35rem) {
    @container hand-pairs (min-width: 52rem) {
      .board-slot {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0, 0, 0, 0);
        white-space: nowrap;
        visibility: hidden;
      }

      .found-strip {
        display: grid;
      }
    }
  }

  .readout-name {
    display: flex;
    align-items: center;
    grid-area: name;
    color: var(--theme-text);
    font-size: clamp(1.25rem, 1.8vw, 1.6rem);
    font-weight: 800;
    line-height: 1.1;
  }

  .bar {
    grid-area: bar;
    width: 3.5rem;
    height: 0.3rem;
    border-radius: 999px;
    background: linear-gradient(
      90deg,
      var(--tone-a) 0 50%,
      var(--tone-b) 50% 100%
    );
  }

  .goal-icon {
    margin-inline-end: 0.35rem;
    color: var(--theme-text-dim);
    font-size: 0.8em;
  }

  .goal-icon.found {
    color: var(--tone-a);
  }

  .readout-description {
    grid-area: description;
    color: var(--theme-text-dim);
    line-height: 1.4;
    text-wrap: pretty;
  }

  .mirror {
    grid-area: mirror;
    color: var(--theme-text);
    font-weight: 600;
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }
</style>
