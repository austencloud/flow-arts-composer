import { describe, expect, it } from "vitest";
import {
  bandAllowance,
  choosePhoneStartForm,
  choosePhoneStepForm,
  EMPTY_BAND_LIMIT,
  headerFitsBeside,
  tallHeaderExtraHeight,
  wrappedHeaderHeight,
  wrappedLineCount,
  type SideHeader,
} from "../editor-layout";

// Top zones measured on Generate (8-step sequence), 2026-11-13. A step's top
// zone is the editor body less the 101px controls zone; the start has no
// controls zone, so it gets the whole body.
const STEP_ACTIONS = 36 + 6 + 72; // trash, gap, Done

describe("phone step editor arrangement", () => {
  it.each([
    // window, top zone, picture before this pass
    ["360x591", 360, 188, 140],
    ["360x640", 360, 190, 140],
    ["375x667", 375, 190, 155],
  ])("%s never shrinks the picture or leaves a band", (_, w, h, before) => {
    const choice = choosePhoneStepForm(w, h, STEP_ACTIONS);
    expect(choice.board).toBeGreaterThanOrEqual(before);
    expect(choice.band).toBeLessThanOrEqual(bandAllowance(choice.board));
  });

  it("never leaves an empty block beside a small picture", () => {
    // 360 x 591 measured exactly 16 of slack beside the column form.
    expect(
      choosePhoneStepForm(360, 188, STEP_ACTIONS).band
    ).toBeLessThanOrEqual(EMPTY_BAND_LIMIT);
  });

  // The tall arrangement is unchanged from the first pass; the chooser only
  // has to keep picking it where it already gave the biggest picture.
  it.each([
    ["360x780", 360, 330],
    ["412x915", 412, 443],
  ])("%s keeps the tall arrangement", (_, w, h) => {
    expect(choosePhoneStepForm(w, h, STEP_ACTIONS).form).toBe("tall");
  });

  // Measured in a browser: with Duration under the picture, 360 x 689 left a
  // 183 picture beside an empty block about 107 tall. Duration belongs in
  // that column, and the picture grows to 194.
  it("fills the column beside the picture at 360x689", () => {
    const choice = choosePhoneStepForm(360, 239, STEP_ACTIONS);
    expect(choice.form).toBe("column");
    expect(choice.board).toBeGreaterThanOrEqual(190);
  });

  // Measured in a browser: 375 x 667 gives a 211 top zone, and with the beta
  // chip a strict 16px band limit chose a 155 picture over a 185 one.
  it("takes the bigger picture at 375x667 with the beta chip", () => {
    const choice = choosePhoneStepForm(375, 211, STEP_ACTIONS + 62);
    expect(choice.form).toBe("column");
    expect(choice.board).toBeGreaterThanOrEqual(180);
  });

  it("keeps a wide beta-swap action row out of the picture's way", () => {
    const withBeta = choosePhoneStepForm(360, 188, STEP_ACTIONS + 56);
    expect(360 - 14 - withBeta.board).toBeGreaterThanOrEqual(STEP_ACTIONS + 56);
  });
});

// Measured at 360 x 689 in German, 2026-11-14: the tall header's text has
// 160px beside Delete and Done; "Schritt 5 wird bearbeitet" needs 176 and was
// cut with an ellipsis. The title's line is 18.4 (16px at 1.15), the red
// line's 14.4 (12px at 1.2).
const DE_TITLE = { titleWidth: 176, titleLine: 18.4, scopeLine: 14.4 };

describe("tall step header that wraps", () => {
  it("adds nothing when the words fit on one line", () => {
    expect(
      tallHeaderExtraHeight({
        textRoom: 160,
        titleWidth: 112,
        titleLine: 18.4,
        scopeWidth: 150,
        scopeLine: 14.4,
      })
    ).toBe(0);
  });

  it("grows by the German title's second line", () => {
    // 4 + 2 x 18.4 + 2 + 14.4 + 4 = 61.2, so 62 against the 44px row.
    expect(
      tallHeaderExtraHeight({ textRoom: 160, scopeWidth: 159, ...DE_TITLE })
    ).toBe(18);
  });

  it("grows by both second lines when the red line wraps too", () => {
    expect(
      tallHeaderExtraHeight({ textRoom: 150, scopeWidth: 159, ...DE_TITLE })
    ).toBe(32);
  });

  it("takes the taller header from the tall picture", () => {
    // 360 x 800: a 372px top zone.
    expect(choosePhoneStepForm(360, 372, 176)).toMatchObject({
      form: "tall",
      board: 272,
    });
    expect(choosePhoneStepForm(360, 372, 176, 18)).toMatchObject({
      form: "tall",
      board: 254,
    });
  });

  it("takes another arrangement once it gives the bigger picture", () => {
    // 360 x 689 in German: a 261px top zone. One-line, the tall picture was
    // 161 with the title cut; with the header 18px taller it would be 143,
    // and the picture beside the header (196) scores higher.
    expect(choosePhoneStepForm(360, 261, 176).form).toBe("tall");
    const wrapped = choosePhoneStepForm(360, 261, 176, 18);
    expect(wrapped.form).not.toBe("tall");
    expect(wrapped.board).toBeGreaterThan(161);
  });
});

// The French title at 16px semibold, word by word ("Modification", "de",
// "l'étape", "2"), and the red line at 12px ("Les étapes suivantes aussi").
// Beside β⇄, "Supprimer 2–4" and "Terminer" a 360-wide phone left the words
// 37 px, and the title broke a letter or two a line.
const FR_TITLE = { words: [100, 18, 52, 10], space: 4.4 };
const FR_SCOPE = { words: [22, 44, 62, 34], space: 3.3 };

describe("one-row header that keeps its words whole", () => {
  it("counts lines the way the browser fills them", () => {
    expect(wrappedLineCount(FR_TITLE.words, FR_TITLE.space, 200)).toBe(1);
    // "Modification de" is 122.4, so "de l'étape 2" starts the second line.
    expect(wrappedLineCount(FR_TITLE.words, FR_TITLE.space, 120)).toBe(2);
    expect(wrappedLineCount(FR_TITLE.words, FR_TITLE.space, 37)).toBe(
      Infinity
    );
    expect(wrappedLineCount([], 4, 37)).toBe(0);
  });

  it("keeps the buttons beside words that fit in two lines", () => {
    // English beta at 360: "Editing step 2" and "Later steps go too" in 98.
    expect(
      headerFitsBeside({
        room: 98,
        title: { words: [55, 34, 9], space: 4.4 },
        scope: { words: [30, 34, 18, 24], space: 3.3 },
        maxLines: 2,
      })
    ).toBe(true);
    expect(
      headerFitsBeside({
        room: 120,
        title: FR_TITLE,
        scope: FR_SCOPE,
        maxLines: 2,
      })
    ).toBe(true);
  });

  it("moves the buttons under words that would break", () => {
    expect(
      headerFitsBeside({
        room: 37,
        title: FR_TITLE,
        scope: FR_SCOPE,
        maxLines: 2,
      })
    ).toBe(false);
    // The red line alone can push the buttons down: three lines in 70.
    expect(
      headerFitsBeside({
        room: 70,
        title: { words: [55], space: 4.4 },
        scope: FR_SCOPE,
        maxLines: 2,
      })
    ).toBe(false);
    // A sideways title with no red line stays on one line.
    expect(
      headerFitsBeside({
        room: 150,
        title: FR_TITLE,
        scope: null,
        maxLines: 1,
      })
    ).toBe(false);
  });

  it("counts the button row under the words in the tall header", () => {
    // 4 + 18.4 + 2 + 14.4 + (4 + 36) + 4 = 82.8, so 83 against the 44 row.
    const extra = tallHeaderExtraHeight({
      textRoom: 336,
      titleWidth: 193,
      titleLine: 18.4,
      scopeWidth: 172,
      scopeLine: 14.4,
      actionsBelow: 40,
    });
    expect(extra).toBe(39);
    // French beta at 360 x 740 (a 316 top zone): the tall picture is 177,
    // where the words broken beside the buttons left it 82.
    const choice = choosePhoneStepForm(360, 316, 290, extra);
    expect(choice).toMatchObject({ form: "tall", board: 177 });
  });
});

// Measured in a browser, 2026-12-06: Delete and Done side by side are 183
// wide in English and 194 in German, wider than the below form's 150 title
// column. They wrap there (Done under Delete); before, Done ran past the
// column's edge and was cut ("Fertig" at 375 x 700 in German).
const DE_ACTION_ROW = 194;

describe("picture beside the title, Duration below", () => {
  it("keeps the big picture in German at 375x700", () => {
    // A 267px top zone; the tall header wraps by 18 in German.
    expect(choosePhoneStepForm(375, 267, DE_ACTION_ROW, 18)).toMatchObject({
      form: "below",
      board: 211,
    });
  });

  it("is offered only where its column holds Done under Delete", () => {
    for (const width of [320, 360, 375, 390, 412]) {
      for (let height = 150; height <= 420; height += 2) {
        for (const extra of [0, 18, 32]) {
          const choice = choosePhoneStepForm(
            width,
            height,
            DE_ACTION_ROW,
            extra
          );
          if (choice.form === "below") {
            expect(height - 56).toBeGreaterThanOrEqual(176);
          }
        }
      }
    }
  });

  it("gives a short German zone the column, wide enough for the row", () => {
    // 230 tall: the below column would have 174 for a 176 header.
    const choice = choosePhoneStepForm(360, 230, DE_ACTION_ROW, 18);
    expect(choice.form).toBe("column");
    expect(360 - 14 - choice.board).toBeGreaterThanOrEqual(DE_ACTION_ROW);
  });
});

// Measured in a browser, 2026-12-08, Generate at 360 x 591 on a touch phone
// (top zone 165): the dice, Delete and Done wrapped to two lines under the
// title, and Duration lay over Done's bottom ("Terminer" half hidden).
describe("side form counts its header's lines", () => {
  const header = (
    infoWidth: number,
    items: number[],
    subtitle = true
  ): SideHeader => ({
    infoWidth,
    infoHeight: subtitle ? 34.8 : 18.4,
    items,
    itemHeight: 36,
    gap: 6,
    rowGap: 4,
  });
  const english = header(100, [43, 117, 60]);
  const french = header(182, [43, 142, 82]);
  const frenchBeta = header(182, [56, 43, 142, 82]);
  const fits = (height: number, h: SideHeader, board: number) =>
    wrappedHeaderHeight(360 - 18 - board, h) + 64 <= height + 0.5;

  it("puts a button beside the title when it fits, then fills lines", () => {
    // Dice beside "Editing step 2", Delete and Done under it.
    expect(wrappedHeaderHeight(202, english)).toBe(36 + 4 + 36);
    // French: the dice and Delete, then Done on a third line.
    expect(wrappedHeaderHeight(202, french)).toBeCloseTo(34.8 + 4 + 36 + 4 + 36);
    // A button wider than the column cannot be placed whole.
    expect(wrappedHeaderHeight(100, french)).toBe(Infinity);
  });

  it("keeps the 140 picture in English with the dice at 360x591", () => {
    const choice = choosePhoneStepForm(360, 165, 230, 0, english);
    expect(choice).toMatchObject({ form: "side", board: 140 });
  });

  it("steps the picture down until Done clears Duration in French", () => {
    expect(choosePhoneStepForm(360, 165, 278).board).toBe(140);
    const choice = choosePhoneStepForm(360, 165, 278, 0, french);
    expect(choice.form).toBe("side");
    expect(choice.board).toBe(111);
    expect(fits(165, french, choice.board)).toBe(true);
    expect(fits(165, french, choice.board + 1)).toBe(false);
  });

  it("keeps everything on screen with the β⇄ chip too", () => {
    const choice = choosePhoneStepForm(360, 165, 340, 39, frenchBeta);
    if (choice.form === "side") {
      expect(fits(165, frenchBeta, choice.board)).toBe(true);
    }
    expect(choice.board).toBeGreaterThan(0);
  });

  it("changes nothing where the header already fits", () => {
    expect(choosePhoneStepForm(360, 214, 230, 0, english)).toEqual(
      choosePhoneStepForm(360, 214, 230)
    );
  });
});

describe("phone start editor arrangement", () => {
  it("stacks at 360x689 with a board of at least 180", () => {
    const choice = choosePhoneStartForm(360, 340);
    expect(choice.form).toBe("stack");
    expect(choice.board).toBeGreaterThanOrEqual(180);
    expect(choice.twoUp).toBe(true);
  });

  it.each([
    ["360x591", 360, 289],
    ["360x640", 360, 291],
    ["375x667", 375, 291],
  ])("%s keeps whichever form gives the bigger board", (_, w, h) => {
    const choice = choosePhoneStartForm(w, h);
    expect(choice.form).toBe("side");
    expect(choice.board).toBeGreaterThanOrEqual(162);
  });
});
