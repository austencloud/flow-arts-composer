/**
 * Step editor composition thresholds.
 *
 * The editor recomposes by the width of the drawer it lives in, not by the
 * viewport: a tablet sheet and a desktop side panel can both be wide enough
 * for two hand cards, and a landscape phone's side panel can be too narrow.
 * Both the persistent controls zone and the top panel measure themselves and
 * compare against the same numbers so they agree on one layout.
 */

/** Below this drawer width one hand card shows at a time behind a picker. */
export const NARROW_EDITOR_WIDTH = 480;

/** Hand cards stop growing past this so wide drawers show two compact cards. */
export const MAX_HAND_CARD_WIDTH = 320;

/** A top panel this short (landscape phone) puts the preview beside its controls. */
export const SHORT_EDITOR_HEIGHT = 520;

/*
 * Phone (upright) arrangements of the step editor's top zone.
 *
 * The picture is what the person needs to see, so the top zone takes the
 * arrangement that gives it the biggest square, less half of any empty space
 * (under the picture or in the column beside it) past the band allowance.
 * The choice is a size, not a state: it
 * changes only when the drawer is resized, so it does not animate.
 *
 * All sizes are CSS px. Controls are the 36px phone size (layout law).
 *
 * A step:
 *   tall   - header 44 over the picture over Duration 44 (6px x 8px around
 *            the picture): min(width - 16, height - 100). A title or red
 *            scope line too long for one line wraps (two lines at most) and
 *            the header grows by tallHeaderExtra, which the picture gives.
 *   side   - picture at the left, title, actions and the five-across Duration
 *            in a column about 202 wide beside it (6px padding and gap):
 *            min(height - 12, width - 220). The buttons wrap beside the
 *            title; where that makes the header too tall for the column,
 *            the picture steps down and the column widens until it fits.
 *   column - picture at the left, the column beside it holds the title, the
 *            actions and Duration as fine pair over coarse pair (84 tall,
 *            about 144 wide), 4px padding: min(height - 8, width - 14 -
 *            column). The column needs 76 + 4 + 84 = 164 of height.
 *   below  - picture at the left of the title and actions, Duration as the
 *            full-width "DURATION << - 1x + >>" row under both:
 *            min(height - 56, width - 14 - 150). Delete and Done wrap in
 *            the 150 column (Done under Delete), so the form is offered only
 *            where height - 56 holds that header (176).
 * The start:
 *   side   - board in a full-height column at the left (its prompt line,
 *            23, above it), title, hand picker and the stacked Location and
 *            Orientation fields beside it (208 tall, 186 wide):
 *            min(width - 198, height - 35).
 *   stack  - title, hand picker and Done in one row (42), the prompt and the
 *            board, then Location beside Orientation in one card (66):
 *            min(width - 8, height - 147). Under 340px of inner width the two
 *            fields stack and the card grows by 62.
 */

export type PhoneStepForm = "tall" | "side" | "column" | "below";
export type PhoneStartForm = "side" | "stack";

export interface PhoneFormChoice<F extends string> {
  form: F;
  /** The picture (or board) square, px. */
  board: number;
  /** The empty height left beside the square in its own column, px. */
  band: number;
}

/** The tallest empty band the editor may leave under the picture. */
export const EMPTY_BAND_LIMIT = 16;

/** The band allowed beside a square: 16, or an eighth of a big square. */
export function bandAllowance(board: number): number {
  return Math.max(EMPTY_BAND_LIMIT, Math.round(board * 0.125));
}

/** Width of the title column when Duration is not in it. */
const TITLE_COLUMN_WIDTH = 150;
/** Width of Duration as fine pair over coarse pair in its card. */
const STACKED_DURATION_WIDTH = 152;
/** Height the column form needs: header 76, gap 4, Duration 84. */
const COLUMN_FORM_HEIGHT = 164;
/** Height the start's side column needs: header, picker, two fields. */
const START_SIDE_HEIGHT = 208;
/** Inner width that fits Location beside Orientation in one card. */
const START_TWO_UP_WIDTH = 340;

/** Height of the title and action rows beside the picture. */
const HEADER_HEIGHT = 76;

/**
 * The side form around its header: 6px padding top and bottom, two 4px row
 * gaps, and the five-across Duration (43.3, measured in a browser,
 * 2026-12-08, 360 x 591).
 */
const SIDE_FORM_CHROME = 12 + 8 + 44;

/**
 * The side form's header as the page measures it, for wrappedHeaderHeight:
 * the title block (title and red line, never wrapped there) and each item
 * after it in order (the β⇄ chip, then the action buttons: admin inspect,
 * Generate's dice, Delete, Done), each at its own one-line width.
 */
export interface SideHeader {
  infoWidth: number;
  infoHeight: number;
  items: readonly number[];
  itemHeight: number;
  /** The header's column gap and row gap, px. */
  gap: number;
  rowGap: number;
}

/**
 * How tall the side form's header gets in a column `room` wide. The title
 * block and the buttons fill lines the way flex-wrap does: an item joins a
 * line when it fits beside what is there, or starts the next one. A button
 * wider than the column cannot be placed whole, so the height is Infinity.
 */
export function wrappedHeaderHeight(room: number, header: SideHeader): number {
  const fits = room + 0.5;
  let total = 0;
  let lines = 0;
  let lineWidth = Math.min(header.infoWidth, room);
  let lineHeight = header.infoHeight;
  for (const width of header.items) {
    if (width > fits) return Infinity;
    if (lineWidth + header.gap + width <= fits) {
      lineWidth += header.gap + width;
      lineHeight = Math.max(lineHeight, header.itemHeight);
    } else {
      total += lineHeight;
      lines += 1;
      lineWidth = width;
      lineHeight = header.itemHeight;
    }
  }
  return total + lineHeight + lines * header.rowGap;
}

/**
 * Height the below form's title column needs at most: Delete and Done side by
 * side are wider than its 150px, so Done wraps under Delete. Title on two
 * lines 37, red line 16, beta swap 36, Delete 36, Done 36, gaps 15.
 */
const BELOW_COLUMN_HEIGHT = 176;

/*
 * Each form scores its picture less half of any empty space past the band
 * allowance. A strict filter chose badly both ways: at 375 x 667 with the
 * beta chip it gave up a 185 picture (band 18) for a 155 one, and at 360 x 689
 * it kept a 183 picture with an empty block beside it over a 194 one.
 */
function score(c: PhoneFormChoice<string>): number {
  return c.board - Math.max(0, c.band - bandAllowance(c.board)) / 2;
}

function pick<F extends string>(
  candidates: PhoneFormChoice<F>[]
): PhoneFormChoice<F> {
  return [...candidates].sort(
    (a, b) => score(b) - score(a) || b.board - a.board
  )[0]!;
}

function square(availableHeight: number, availableWidth: number) {
  const board = Math.max(
    0,
    Math.floor(Math.min(availableHeight, availableWidth))
  );
  return { board, band: Math.max(0, Math.floor(availableHeight) - board) };
}

/**
 * @param actionsWidth the header's widest line: the action row (Delete,
 *   Done, and the beta swap or admin inspect when shown) or the title or the
 *   red scope line, whichever is wider in the current language, so the column
 *   form never cuts it or squeezes it onto a second line it has no height for.
 * @param tallHeaderExtra how much taller than 44 the tall form's header is in
 *   the current language, once its title and red line wrap
 *   (tallHeaderExtraHeight). The tall picture gives that height, so its
 *   score stays honest and another form wins where it is now bigger.
 * @param sideHeader the side form's header as measured. With it, the side
 *   picture is the biggest whose column holds the header and Duration;
 *   without it, the column is assumed to hold them.
 */
export function choosePhoneStepForm(
  width: number,
  height: number,
  actionsWidth: number,
  tallHeaderExtra = 0,
  sideHeader?: SideHeader
): PhoneFormChoice<PhoneStepForm> {
  const candidates: PhoneFormChoice<PhoneStepForm>[] = [
    { form: "tall", ...square(height - 100 - tallHeaderExtra, width - 16) },
  ];
  // Side: the picture steps down until the header beside it fits over
  // Duration. At 360 x 591 a third line of buttons put Done under Duration.
  const side = square(height - 12, width - 220);
  if (sideHeader) {
    while (
      side.board > 0 &&
      wrappedHeaderHeight(width - 18 - side.board, sideHeader) +
        SIDE_FORM_CHROME >
        height + 0.5
    ) {
      side.board -= 1;
      side.band += 1;
    }
  }
  if (side.board > 0) candidates.push({ form: "side", ...side });
  // Below: the title column beside the picture holds only the header, so the
  // rest of its height is empty too.
  // Only where the column beside the picture (height - 56) holds the header
  // with Done wrapped under Delete; shorter, the header would be clipped.
  if (height - 56 >= BELOW_COLUMN_HEIGHT) {
    const below = square(height - 56, width - 14 - TITLE_COLUMN_WIDTH);
    candidates.push({
      form: "below",
      board: below.board,
      band: Math.max(below.band, below.board - HEADER_HEIGHT),
    });
  }
  if (height - 8 >= COLUMN_FORM_HEIGHT) {
    // Column: whatever the header and Duration leave of the column is empty.
    const column = square(
      height - 8,
      width - 14 - Math.max(STACKED_DURATION_WIDTH, actionsWidth)
    );
    candidates.push({
      form: "column",
      board: column.board,
      band: Math.max(column.band, height - 8 - COLUMN_FORM_HEIGHT),
    });
  }
  return pick(candidates);
}

/**
 * How much taller than its 44px row the tall form's header gets when the
 * title and the red scope line wrap in `textRoom` px (the header less its
 * 12px padding each side, the 6px gap and the action row). Each wraps to two
 * lines at most; the row has 4px of padding top and bottom and 2px between
 * the lines. A language whose words fit on one line gets 0. When the actions
 * sit under the title (headerFitsBeside is false), `textRoom` is the whole
 * row and `actionsBelow` is their row and its gap.
 */
export function tallHeaderExtraHeight(params: {
  textRoom: number;
  titleWidth: number;
  titleLine: number;
  scopeWidth: number;
  scopeLine: number;
  actionsBelow?: number;
}): number {
  const { textRoom, titleWidth, titleLine, scopeWidth, scopeLine } = params;
  if (textRoom <= 0) return 0;
  const lines = (w: number) => (w > textRoom + 0.5 ? 2 : 1);
  const content =
    4 +
    lines(titleWidth) * titleLine +
    (scopeWidth > 0 ? 2 + lines(scopeWidth) * scopeLine : 0) +
    (params.actionsBelow ?? 0) +
    4;
  const oneLine = 4 + titleLine + (scopeWidth > 0 ? 2 + scopeLine : 0) + 4;
  return Math.max(0, Math.ceil(content) - Math.max(44, Math.ceil(oneLine)));
}

/**
 * Lines a text takes in `room` px when it may break only between words, the
 * way the browser fills a line (balanced wrapping keeps the same count).
 * `words` are the words' own widths and `space` one space. A word wider than
 * the room cannot be placed whole, so the count is Infinity.
 */
export function wrappedLineCount(
  words: readonly number[],
  space: number,
  room: number
): number {
  if (words.length === 0) return 0;
  let lines = 1;
  let line = 0;
  for (const word of words) {
    if (word > room + 0.5) return Infinity;
    const next = line === 0 ? word : line + space + word;
    if (next <= room + 0.5) {
      line = next;
    } else {
      lines += 1;
      line = word;
    }
  }
  return lines;
}

export interface HeaderText {
  /** Each word's own width, px. */
  words: readonly number[];
  /** One space, px. */
  space: number;
}

/**
 * Whether the step editor's one-row header keeps its actions beside the
 * title: the title and the red scope line each fit the room left of them in
 * `maxLines` lines without breaking a word. Otherwise the actions take a row
 * of their own under the title, and the words get the whole row. In French
 * on a 360-wide phone, β⇄, "Supprimer 2–4" and "Terminer" left the title
 * 37 px, and it broke a letter or two a line.
 */
export function headerFitsBeside(params: {
  room: number;
  title: HeaderText;
  scope: HeaderText | null;
  maxLines: number;
}): boolean {
  const { room, title, scope, maxLines } = params;
  if (wrappedLineCount(title.words, title.space, room) > maxLines) return false;
  return (
    !scope || wrappedLineCount(scope.words, scope.space, room) <= maxLines
  );
}

/** The start keeps whichever arrangement gives the bigger board. */
export function choosePhoneStartForm(
  width: number,
  height: number
): PhoneFormChoice<PhoneStartForm> & { twoUp: boolean } {
  const twoUp = width - 8 >= START_TWO_UP_WIDTH;
  const stack = {
    form: "stack" as const,
    ...square(height - 147 - (twoUp ? 0 : 62), width - 8),
  };
  if (height - 12 < START_SIDE_HEIGHT) return { ...stack, twoUp };
  const side = { form: "side" as const, ...square(height - 35, width - 198) };
  return { ...(side.board > stack.board ? side : stack), twoUp };
}
