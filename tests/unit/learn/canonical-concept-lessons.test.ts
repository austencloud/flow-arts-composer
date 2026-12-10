import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { Letter } from "../../../src/lib/shared/foundation/domain/models/letter";
import { LetterType } from "../../../src/lib/shared/foundation/domain/models/letter-type";
import { LETTER_TYPE_COLORS } from "../../../src/lib/shared/pictograph/shared/domain/constants/pictograph-constants";
import {
  ROTATION_DIRECTION_LESSON,
  ROTATION_DIRECTION_QUESTIONS,
  TYPE1_ACCENTS,
  TYPE1_LESSON_LETTERS,
  TYPE1_QUESTIONS,
} from "../../../src/lib/features/learn/components/interactive/shared/canonical-lesson-content";
import {
  ALPHA_BETA_MODES,
  GAMMA_MODES,
} from "../../../src/lib/features/learn/components/interactive/foundations/pictograph-foundation-content";
import {
  HAND_MOTIONS_STAGE_SCHEMA_VERSION,
  migrateHandMotionsSavedStep,
} from "../../../src/lib/features/learn/components/interactive/motions/hand-motions-stage";
import { toMessageSegments } from "../../../src/lib/shared/i18n/message-markup";

const readSource = (path: string) =>
  readFileSync(resolve(process.cwd(), path), "utf8");

const readMessages = (locale: string) =>
  JSON.parse(readSource(`messages/${locale}.json`)) as Record<string, string>;

const emphasisShape = (message: string) =>
  toMessageSegments(message).map((segment) =>
    segment.kind === "break" ? "break" : [segment.strong, segment.em]
  );

describe("canonical concept lesson content", () => {
  it("restarts saves from before the motions chart at the chart", () => {
    expect(HAND_MOTIONS_STAGE_SCHEMA_VERSION).toBe(4);
    expect(migrateHandMotionsSavedStep(5, 2)).toBe(1);
    expect(migrateHandMotionsSavedStep(2, 1)).toBe(1);
    // Schema 3 began at the map, now stage 2.
    expect(migrateHandMotionsSavedStep(2, 3)).toBe(1);
    expect(migrateHandMotionsSavedStep(3, 4)).toBe(3);
    expect(migrateHandMotionsSavedStep(9, 4)).toBe(4);
    expect(migrateHandMotionsSavedStep(0, 4)).toBe(1);
  });

  it("orders all six timing/direction modes before the letter lessons", () => {
    expect(ALPHA_BETA_MODES.map((mode) => mode.id)).toEqual([
      "ss",
      "ts",
      "so",
      "to",
    ]);
    expect(GAMMA_MODES.map((mode) => mode.id)).toEqual(["qo", "qs"]);
    expect(
      [...ALPHA_BETA_MODES, ...GAMMA_MODES].map((mode) => [
        mode.timing,
        mode.direction,
      ])
    ).toEqual([
      ["Split", "Same"],
      ["Together", "Same"],
      ["Split", "Opposite"],
      ["Together", "Opposite"],
      ["Quarter", "Opposite"],
      ["Quarter", "Same"],
    ]);
  });

  it("isolates pro and anti with canonical A/B pictographs", () => {
    expect(ROTATION_DIRECTION_LESSON.map((item) => item.id)).toEqual([
      "pro",
      "anti",
    ]);
    expect(ROTATION_DIRECTION_LESSON.map((item) => item.letter)).toEqual([
      Letter.A,
      Letter.B,
    ]);
    expect(
      ROTATION_DIRECTION_QUESTIONS.map((question) => question.answer)
    ).toEqual(["pro", "anti"]);
  });

  it("keeps the published Type 1 lesson scoped to A/B/C and G/H/I", () => {
    expect(TYPE1_LESSON_LETTERS.map((item) => item.letter)).toEqual([
      Letter.A,
      Letter.B,
      Letter.C,
      Letter.G,
      Letter.H,
      Letter.I,
    ]);
    expect(TYPE1_LESSON_LETTERS.map((item) => item.pattern)).toEqual([
      "pro-pro",
      "anti-anti",
      "hybrid",
      "pro-pro",
      "anti-anti",
      "hybrid",
    ]);
    expect(TYPE1_ACCENTS).toBe(LETTER_TYPE_COLORS[LetterType.TYPE1]);
    expect(
      TYPE1_QUESTIONS.every((question) =>
        question.choices.includes(question.answer)
      )
    ).toBe(true);
  });
});

describe("canonical concept lesson composition", () => {
  it("renders foundation motion and letter examples through production paths", () => {
    const stage = readSource(
      "src/lib/features/learn/components/interactive/shared/LessonPictographStage.svelte"
    );
    const motions = readSource(
      "src/lib/features/learn/components/interactive/motions/MotionsConceptExperience.svelte"
    );
    const placementsSrc = readSource(
      "src/lib/features/learn/components/interactive/placements/PlacementsConceptExperience.svelte"
    );
    const placementSlots = readSource(
      "src/lib/features/learn/components/interactive/placements/PlacementSlots.svelte"
    );
    const handPlayer = readSource(
      "src/lib/features/learn/components/interactive/foundations/HandMotionPlayer.svelte"
    );
    const inlinePlayer = readSource(
      "src/lib/features/browse/sequences/display/components/media-viewer/InlineAnimationPlayer.svelte"
    );
    const timingBoard = readSource(
      "src/lib/features/learn/components/interactive/motions/TimingDirectionBoard.svelte"
    );
    const timingIntro = readSource(
      "src/lib/features/learn/components/interactive/motions/TimingDirectionIntro.svelte"
    );
    const handMotionsTopic = readSource(
      "src/lib/shared/guide-topics/hand-motions-topic.ts"
    );
    const type1 = readSource(
      "src/lib/features/learn/components/interactive/letters/type1/Type1ConceptExperience.svelte"
    );
    const rotation = readSource(
      "src/lib/features/learn/components/interactive/rotation/RotationDirectionConceptExperience.svelte"
    );

    expect(stage).toContain("PictographContainer");
    expect(stage).toContain("startPlacementDeriver");
    expect(stage).toContain("PropType.STAFF");
    // Hand Motions is four stages: the book's chart of the three motions,
    // the motion map, two hands finding the six combinations, then the six
    // on one board (2026-10 rebuild; the chart came first on 2026-10-12).
    expect(motions).toContain("HandMotionsIntroStage");
    expect(motions).toContain("HandMotionsMapStage");
    expect(motions).toContain("HandPairsStage");
    expect(motions).toContain("HandCombinationBoard");
    expect(motions).toContain('getExperiencePersistence("hand-motions-intro")');
    expect(motions).toContain("migrateHandMotionsSavedStep");
    expect(motions).toContain('"mapMoves"');
    expect(motions).toContain('"pairsFound"');
    // Next opens only once a stage is done; on the two-hands stage it stays
    // reachable while locked (aria-disabled), counting what is found
    // (2026-12-05).
    expect(motions).toContain("actionDisabled={!stageDone && !pairsLocked}");
    expect(motions).toContain("actionLocked={pairsLocked}");
    // Continue leads on only while Timing and Direction is published.
    expect(motions).toContain(
      'isConceptExperienceAvailable("timing-and-direction")'
    );
    expect(motions).toContain("onComplete?.(nextConceptId)");
    expect(motions).toContain('t("learn_ui_continue_timing_direction")');
    expect(motions).toContain(
      'viewMode === "scroll" ? BOARD_STAGE : savedStep - 1'
    );
    // e75cd2cb80 dropped the map-place count as a lesson ordinal; the
    // heading reads the shared level label instead.
    expect(motions).not.toContain("getConceptPlacesByLevel");
    expect(motions).toContain('tDynamic("learn_ui_level_one")');
    expect(motions).toContain("LessonStageFrame");
    expect(motions).not.toContain("HandMotionPlayer");
    expect(motions).not.toContain("TimingDirectionBoard");
    expect(motions).not.toContain("TimingDirectionIntro");
    expect(motions).not.toContain("timingDirectionOnly");
    expect(motions).not.toContain("letterQueryHandler");
    expect(motions).not.toContain("LessonPictographStage");
    expect(placementsSrc).toContain('const NEXT_LESSON = "hand-motions-intro"');
    expect(placementsSrc).toContain("onComplete?.(NEXT_LESSON)");
    expect(placementsSrc).toContain("PropPlacementGrid");
    expect(placementSlots).toContain("PictographContainer");
    expect(placementsSrc).toContain("leftPropType={PropType.HAND}");
    expect(placementsSrc).toContain("rightPropType={PropType.HAND}");
    // The readout and every slot name the placement. The canonical
    // pictograph already draws the glyph, so a second decorative one beside it
    // would print the same fact twice.
    expect(placementsSrc).toContain("PLACEMENT_TYPE_INFO[shownBuilt].label");
    expect(placementSlots).toContain("PLACEMENT_TYPE_INFO[slot.kind]");
    expect(placementSlots).toContain("{info.label}");
    expect(placementsSrc).not.toContain("TKAWordGlyph");
    expect(placementsSrc).not.toContain("focusPhase");
    expect(placementsSrc).not.toContain("Try it");
    expect(handPlayer).toContain("InlineAnimationPlayer");
    // The player took a `neutralMarkers` prop in b7c50b7ea1 so the timing and
    // direction lessons can show unlabeled motion points. Hands stay the
    // default; assert the fallback rather than a literal that now only holds
    // for one branch.
    expect(handPlayer).toContain("neutralMarkers");
    expect(handPlayer).toMatch(
      /leftPropType=\{neutralMarkers\s*\?\s*"[^"]+"[\s\S]*?:\s*"hand"\}/
    );
    expect(handPlayer).toMatch(
      /rightPropType=\{neutralMarkers\s*\?\s*"[^"]+"[\s\S]*?:\s*"hand"\}/
    );
    expect(handPlayer).toContain("hideTkaGlyph");
    expect(handPlayer).toContain("elementalGlyph: showElementalGlyph");
    expect(handPlayer).toContain("{onStepChange}");
    expect(handPlayer).toContain("{onSeekRef}");
    // The player hands its seek to whichever ref the lesson supplied, and
    // clears the previous ref when that prop changes.
    expect(inlinePlayer).toContain("publishedSeekRef = nextSeekRef;");
    expect(inlinePlayer).toContain("nextSeekRef?.(handleSeek);");
    expect(timingBoard).toContain("createLayoutMotion");
    expect(timingBoard).toContain("ChoreoCard");
    expect(timingBoard).toContain("handPathMode");
    expect(timingBoard).toContain("showWord={false}");
    expect(timingBoard).toContain("includeStartPlacement");
    expect(timingBoard).not.toContain("includeStartPlacement={false}");
    expect(timingBoard).not.toContain("startPlacementLayoutOverride");
    expect(timingBoard).not.toContain("clickableStart");
    expect(timingBoard).toContain("customTitleText={mode.element.name}");
    expect(timingBoard).toContain("customNotesText={definitionFor(mode)}");
    expect(timingBoard).toContain("frameColors={{");
    expect(timingBoard).toContain("CARD_SIZES.poker.widthInches");
    expect(timingBoard).toContain("cardAspectRatio={pokerCardAspectRatio}");
    expect(timingBoard).toContain("columnCount={2}");
    expect(timingBoard).not.toContain("choreo-card-artifact");
    expect(timingBoard).toContain("dark: mode.element.darkComplement");
    expect(timingBoard).not.toContain("card-identity");
    expect(timingBoard).toContain("onStepClick={seekToCardStep}");
    expect(timingBoard).toContain("onStepChange={syncFocusedStep}");
    expect(timingBoard).toContain("showElementalGlyph");
    expect(timingBoard).toContain("externalPlaying={playing}");
    expect(timingBoard).toContain(
      'ariaLabel={tDynamic("learn_timing_board_back_all_aria")}'
    );
    expect(timingBoard).toContain("mode.id.toUpperCase()");
    expect(timingBoard).not.toContain("mode.element.element");
    expect(timingBoard).not.toMatch(
      /border-(left|right|top|bottom):\s*[2-9]\d*px/
    );
    // 2d3b8d4e86 rewrote the combined timing/direction panel into three
    // independent examples (placement, timing, direction), dropping the old
    // timing-heading/direction-heading ids and the timingMode/directionMode
    // state names along with it. Assert the current structure instead.
    // 245d999978 moved each section's heading, which doubles as its label,
    // into the catalog.
    expect(timingIntro.replace(/\s+/g, " ")).toContain(
      'aria-label={tDynamic("learn_timing_intro_timing_heading")} use:renderGateTarget={gate} >'
    );
    expect(timingIntro).toContain(
      '<h3>{tDynamic("learn_timing_intro_timing_heading")}</h3>'
    );
    expect(timingIntro.replace(/\s+/g, " ")).toContain(
      'aria-label={tDynamic("learn_timing_intro_direction_heading")} >'
    );
    expect(timingIntro).toContain(
      '<h3>{tDynamic("learn_timing_intro_direction_heading")}</h3>'
    );
    expect(timingIntro).toContain("SegmentedControl");
    expect(timingIntro).toContain('semantics="radiogroup"');
    expect(timingIntro).toContain(
      'let timing = $state<TimingMode>("together");'
    );
    expect(timingIntro).toContain(
      'rotations[0] === rotations[1] ? "same" : "opposite"'
    );
    // Static diagrams delegate their selection transitions to the reduced-motion-aware owner.
    expect(timingIntro).toContain(
      'import { Crossfade } from "#lib/shared/transitions/motion.js"'
    );
    expect(timingIntro).not.toContain("timing-bounce");
    expect(timingIntro).not.toContain("bounce-stage");
    expect(timingIntro).not.toContain("example-bay");
    expect(timingIntro).not.toContain("axis-join");
    expect(timingIntro).not.toMatch(
      /border-(left|right|top|bottom):\s*[2-9]\d*px/
    );
    expect(handMotionsTopic).toContain("PropType.HAND");
    expect(rotation).toContain("letterQueryHandler");
    expect(rotation).toContain("LessonPictographStage");
    expect(type1).toContain("letterQueryHandler");
    expect(type1).toContain("LessonPictographStage");

    expect(motions).not.toContain("MotionVisualizer");
    expect(motions).not.toContain("MOTIONS_INFO");
    expect(motions).not.toContain("MotionTypePage");
    // Guards against the rotation lesson pulling in the staff visualizer
    // from the older lesson pattern; renamed with the position->placement
    // rename (16bc0acb4f), not removed, so the assertion follows the rename.
    expect(rotation).not.toContain("StaffPlacementVisualizer");
    expect(type1).not.toContain("TYPE1_ALPHABET");
    expect(type1).not.toContain("Type1ProspinPage");
  });

  it("runs Timing and Direction as its own lesson", () => {
    const timing = readSource(
      "src/lib/features/learn/components/interactive/motions/TimingDirectionConceptExperience.svelte"
    );

    expect(timing).toContain("TimingDirectionExamples");
    expect(timing).toContain("TimingDirectionBoard");
    expect(timing).toContain("TND_ELEMENTS");
    expect(timing).toContain(
      'getExperiencePersistence("timing-and-direction")'
    );
    expect(timing).toContain("migrateTimingLessonSavedStep");
    expect(timing).toContain('onComplete?.("reading-choreo-cards")');
    expect(timing).toContain('viewMode === "scroll"\n      ? comparisonIndex');
    expect(timing).toContain("LessonStageFrame");
    expect(timing).not.toContain("MotionsConceptExperience");
    expect(timing).not.toContain("HandMotionPlayer");
    expect(timing).not.toContain("HAND_PATH_STEPS");
  });

  // Anatomy and the letter lessons are withdrawn; their components stay in
  // the codebase, so their content checks remain while only the three
  // confident lessons keep their curriculum order in the registry.
  it("publishes grid, placements and motions in curriculum order", () => {
    const registry = readSource(
      "src/lib/features/learn/domain/concept-experience-registry.ts"
    );
    const anatomy = readSource(
      "src/lib/features/learn/components/interactive/foundations/PictographAnatomyConceptExperience.svelte"
    );
    const order = ["grid", "hand-placements", "hand-motions-intro"].map((id) =>
      registry.indexOf(`conceptId: "${id}"`)
    );

    expect(order.every((index) => index >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(anatomy).toContain("ArtifactRegionSpotlight");
    expect(anatomy).toContain("PictographContainer");
    // 09622f6cb2 moved the anatomy copy into the message catalog. The lesson
    // renders each step through tDynamic, and the English is unchanged.
    expect(anatomy).toContain("<p>{tDynamic(current.text)}</p>");
    const english = readMessages("en");
    const anatomyCopy = {
      learn_anatomy_number_text: "Top left: the step number.",
      learn_anatomy_hands_text: "Bottom right: the hands’ time and direction.",
      learn_anatomy_props_text: "Top right: the props’ time and direction.",
    };
    for (const [key, text] of Object.entries(anatomyCopy)) {
      expect(anatomy).toContain(`text: "${key}"`);
      expect(english[key]).toBe(text);
    }
  });

  it("walks the guide's six words step by step before a six-word recap", () => {
    const words = readSource(
      "src/lib/features/learn/components/interactive/words/WordsConceptExperience.svelte"
    );
    const progress = readSource(
      "src/lib/features/learn/components/interactive/words/learning-letters-progress.ts"
    );

    // Step machinery: hand-held one-word-at-a-time flow (grid-lesson pattern),
    // in the guide's Alpha/Beta Words order.
    expect(words).toContain("LessonStageControls");
    expect(words).toContain("LEARNING_LETTERS_TOTAL_STEPS");
    expect(words).toContain("recapStepIndex");
    expect(progress).toContain(
      '"AAAA",\n  "BBBB",\n  "CCCC",\n  "GGGG",\n  "HHHH",\n  "IIII",'
    );

    // Connective copy is the guide's own prose, verbatim (lt1-abc-ghi) —
    // approved via docs/learn/copy-reviews/words-alpha-beta.md, including the
    // line break and the bold-italic clause. The i18n pass once flattened both
    // to plain text, so the catalog's markup is pinned here, not just its words.
    const english = readMessages("en");
    const german = readMessages("de");
    expect(words).toMatch(
      /<MessageMarkup\s+text=\{t\("learn_ui_first_words_instruction"\)\}\s*\/>/
    );
    expect(words).toMatch(
      /<strong>\{t\("learn_ui_six_words_practice_instruction"\)\}<\/strong/
    );
    expect(toMessageSegments(english.learn_ui_first_words_instruction)).toEqual(
      [
        {
          kind: "text",
          text: "The first words we will learn correspond to VTG’s 1:1 motions.",
          strong: false,
          em: false,
        },
        { kind: "break" },
        { kind: "text", text: "To execute these, ", strong: false, em: false },
        {
          kind: "text",
          text: "you’ll need to use body turns and/or negative space",
          strong: true,
          em: true,
        },
        { kind: "text", text: ".", strong: false, em: false },
      ]
    );
    expect(emphasisShape(german.learn_ui_first_words_instruction)).toEqual(
      emphasisShape(english.learn_ui_first_words_instruction)
    );
    expect(english.learn_ui_six_words_practice_instruction).toBe(
      "Practice each word once in both directions, then again starting with thumbs out."
    );
  });

  it("keeps the grid lesson's bold terms in its translated sentences", () => {
    // The same i18n pass flattened these too. Each bold term names what the
    // learner should find on the grid at that step.
    const english = readMessages("en");
    // The intro, two-modes line and point definitions come from the shared
    // Grid topic record (Austen's guide wording, src/lib/shared/guide-topics).
    const boldTerms = {
      verified_level1_grid_intro: [],
      guide_topic_grid_two_modes: [],
      learn_ui_diamond_directions: ["Diamond"],
      learn_ui_box_directions: ["Box"],
      learn_ui_merged_grid_intro: ["Diamond + Box"],
      guide_topic_grid_center_point: ["center point"],
      guide_topic_grid_hand_points: ["hand points"],
      guide_topic_grid_outer_points: ["outer points"],
      learn_ui_point_types_intro: ["center, hand, and outer"],
    };

    expect(
      Object.fromEntries(
        Object.keys(boldTerms).map((key) => [
          key,
          toMessageSegments(english[key] ?? "").flatMap((segment) =>
            segment.kind === "text" && segment.strong ? [segment.text] : []
          ),
        ])
      )
    ).toEqual(boldTerms);
  });

  it("keeps video, animation, card, and notes together without revealing the full deck", () => {
    const stage = readSource(
      "src/lib/features/learn/components/interactive/words/LearningWordStage.svelte"
    );
    const words = readSource(
      "src/lib/features/learn/components/interactive/words/WordsConceptExperience.svelte"
    );
    const content = readSource(
      "src/lib/features/learn/components/interactive/words/learning-letter-teaching-content.ts"
    );
    const detail = readSource(
      "src/lib/features/learn/components/ConceptDetailView.svelte"
    );

    expect(words).toContain("loadFoundingCollectionSequences");
    expect(words).toContain("TKAWordGlyph");
    expect(words).toContain("LearningWordStage");
    expect(words).toContain("recap-families");
    expect(words).not.toContain("ChoreoCardThumbnail");
    expect(words).not.toContain("SegmentedControl");
    expect(words).not.toContain("word-choices");
    expect(words).not.toContain("selected-workspace");
    expect(words).not.toContain("visitedSequenceIds");
    expect(stage).toContain("InlineAnimationPlayer");
    expect(stage).toContain("ChoreoCard");
    expect(stage).toContain("PanelGroup");
    expect(stage).toContain('tDynamic("learn_word_stage_performance_video")');
    expect(stage).toContain('tDynamic("learn_word_stage_guide_notes")');
    expect(stage).toContain("showWordHeader={false}");
    expect(stage).toContain("showWord={false}");
    expect(stage).toContain("hideTkaGlyph");
    expect(stage).toContain("derivePropElementalType");
    expect(stage).toContain("visibilityManagerOverride={lessonVisibility}");
    expect(stage).not.toContain("disableContextMenu");
    expect(stage).toContain('id: "performance"');
    expect(stage).toContain('id: "stage"');
    expect(stage).toContain("includeStartPlacement={false}");
    expect(content).toContain("LEARNING_LETTERS_DECK_WORDS");
    expect(content).toContain("video: null");
    expect(content).toContain("explanation: null");
    expect(detail).toContain("background: transparent");

    // Big-screen tiers use the 1680/2600 seams — a 2200 seam is dead on
    // 4K@200% (4k-native-layout.md).
    expect(words).not.toContain("min-width: 2200px");
    expect(stage).not.toContain("min-width: 2200px");

    expect(words).not.toContain("getWordSequenceGenerator");
    expect(words).not.toContain("WORD_LESSON_EXAMPLES");
    expect(words).not.toContain("WORD_QUESTIONS");
    expect(words).not.toContain('"AABB"');
    expect(words).not.toContain("CanonicalWordStage");
    expect(words).not.toContain("answer-grid");
    expect(words).not.toContain("challengeFamilyIndex");
    expect(words).not.toContain("summary-families");
    expect(words).not.toContain("letter-train");
    expect(words).not.toContain('.split("")');
    expect(words).not.toContain("<strong>{word}</strong>");
    expect(words).not.toMatch(/box-shadow:\s*inset\s+0\s+-?\d+px/);
    expect(words).not.toMatch(/border-(left|right|top|bottom):\s*[2-9]\d*px/);
    expect(words).not.toContain("WordVisualizer");
    expect(words).not.toContain("AABBDemoPage");
    expect(words).not.toContain("MorePatternsPage");
  });

  it("keeps rejected concept copy out of the live lesson", () => {
    const words = readSource(
      "src/lib/features/learn/components/interactive/words/WordsConceptExperience.svelte"
    );
    const review = readSource("docs/learn/copy-reviews/words-alpha-beta.md");
    const rejectedSection = review
      .split("## Rejected Copy")[1]
      ?.split("## Grounded Evidence Collected")[0];
    const rejectedCopy = [
      ...(rejectedSection ?? "").matchAll(/^> (.+)$/gm),
    ].map(([, copy]) => copy);

    expect(rejectedCopy.length).toBeGreaterThan(0);
    for (const copy of rejectedCopy) {
      expect(words).not.toContain(copy);
    }
  });
});

describe("concept visual grounding workflow", () => {
  it("requires component ownership evidence before lesson UI changes", () => {
    const skill = readSource(".claude/skills/concepts/SKILL.md");
    const gate = readSource(".claude/skills/concepts/visual-grounding-gate.md");

    expect(skill).toContain("visual-grounding-gate.md");
    expect(gate).toContain("| Capability");
    expect(gate).toContain("no-left-edge-accent-bar.md");
    expect(gate).toContain("TKAWordGlyph");
    expect(gate).toContain("inspectable before selection");
    expect(gate).toContain("simultaneous split/stack contract");
  });
});
