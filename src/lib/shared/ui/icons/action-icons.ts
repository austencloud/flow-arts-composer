/**
 * One picture per action. A screen asks for "back" or "delete" and gets the
 * picture chosen here, so the same button looks the same everywhere and a
 * change of picture is one line. Visual canon, section 8, "One picture per
 * action".
 *
 * Two kinds of arrow, kept apart on purpose:
 * - Navigation (back, forward, undo, redo, leave the app) follows the way
 *   the page reads, so it turns around in a right-to-left language.
 *   `mirrorRtl` marks those.
 * - Arrows that point somewhere in space (a prop moving west, the camera's
 *   left view, a spin) never come from this map, so nothing flips them by
 *   mistake. Screens keep typing those by hand.
 *
 * Names are Font Awesome 7 free solid names as the app serves them
 * (static/fonts/css); a test checks each one exists, because a wrong name
 * draws nothing and says nothing.
 */

export interface ActionIconSpec {
  /** Font Awesome class, without the style class. */
  readonly fa: `fa-${string}`;
  /** Turn it around under right to left (`:dir(rtl)`). */
  readonly mirrorRtl: boolean;
  /** Names to retire for this action: other pictures screens use for it
   *  today, and old names that draw the chosen one. */
  readonly replaces: readonly string[];
}

export const ACTION_ICONS = {
  // Navigation: follows the reading direction.
  back: {
    fa: "fa-chevron-left",
    mirrorRtl: true,
    replaces: ["fa-arrow-left", "fa-angle-left", "fa-caret-left"],
  },
  forward: {
    fa: "fa-chevron-right",
    mirrorRtl: true,
    replaces: ["fa-arrow-right", "fa-angle-right", "fa-caret-right"],
  },
  /** The curved undo arrow. The round rotate-left picture stays free for
   *  spins and turns, which are directions in space. */
  undo: { fa: "fa-arrow-rotate-left", mirrorRtl: true, replaces: ["fa-undo"] },
  redo: {
    fa: "fa-arrow-rotate-right",
    mirrorRtl: true,
    replaces: ["fa-redo"],
  },
  /** Leaves the app (a link that opens another site). */
  external: {
    fa: "fa-up-right-from-square",
    mirrorRtl: true,
    replaces: ["fa-external-link-alt", "fa-arrow-up-right-from-square"],
  },

  // Everything else: the same picture in every language.
  close: { fa: "fa-xmark", mirrorRtl: false, replaces: ["fa-times"] },
  delete: {
    fa: "fa-trash",
    mirrorRtl: false,
    replaces: ["fa-trash-can", "fa-trash-alt"],
  },
  share: {
    fa: "fa-share-nodes",
    mirrorRtl: false,
    replaces: ["fa-share-alt", "fa-arrow-up-from-bracket", "fa-share"],
  },
  /** App and screen settings. */
  settings: { fa: "fa-gear", mirrorRtl: false, replaces: ["fa-cog"] },
  /** Tune what is on screen (customize, display options). */
  adjust: { fa: "fa-sliders", mirrorRtl: false, replaces: ["fa-sliders-h"] },
  more: {
    fa: "fa-ellipsis",
    mirrorRtl: false,
    replaces: ["fa-ellipsis-vertical", "fa-ellipsis-h", "fa-ellipsis-v"],
  },
  add: { fa: "fa-plus", mirrorRtl: false, replaces: ["fa-circle-plus"] },
  edit: {
    fa: "fa-pen",
    mirrorRtl: false,
    replaces: ["fa-pen-to-square", "fa-edit", "fa-pencil-alt"],
  },
  /** Save to the library. */
  save: { fa: "fa-bookmark", mirrorRtl: false, replaces: ["fa-save"] },
  download: {
    fa: "fa-download",
    mirrorRtl: false,
    replaces: ["fa-file-arrow-down"],
  },
  copy: { fa: "fa-copy", mirrorRtl: false, replaces: ["fa-clone"] },
  link: { fa: "fa-link", mirrorRtl: false, replaces: [] },
  search: {
    fa: "fa-magnifying-glass",
    mirrorRtl: false,
    replaces: ["fa-search"],
  },
  info: { fa: "fa-circle-info", mirrorRtl: false, replaces: ["fa-info-circle"] },
  help: {
    fa: "fa-circle-question",
    mirrorRtl: false,
    replaces: ["fa-question-circle"],
  },
  done: { fa: "fa-check", mirrorRtl: false, replaces: [] },
  play: { fa: "fa-play", mirrorRtl: false, replaces: [] },
  pause: { fa: "fa-pause", mirrorRtl: false, replaces: [] },
  /** The language picker. The globe means public, not language. */
  language: { fa: "fa-language", mirrorRtl: false, replaces: [] },
  /** Seen by everyone (a public sequence or collection). */
  public: { fa: "fa-globe", mirrorRtl: false, replaces: [] },
  fullscreen: {
    fa: "fa-expand",
    mirrorRtl: false,
    replaces: ["fa-maximize"],
  },
  exitFullscreen: {
    fa: "fa-compress",
    mirrorRtl: false,
    replaces: ["fa-minimize"],
  },
} as const satisfies Record<string, ActionIconSpec>;

export type ActionIconName = keyof typeof ACTION_ICONS;

/** The global class that turns a picture around under right to left
 *  (app.css). Kept here so a screen that hands an icon class to another
 *  component as a string still gets the flip. */
export const MIRROR_RTL_CLASS = "icon-mirror-rtl";

/**
 * The full class string for an action, for components that take an icon as
 * a class string (FilterChipBase, menu items): "fa-solid fa-chevron-left
 * icon-mirror-rtl".
 */
export function actionIconClass(name: ActionIconName): string {
  const spec: ActionIconSpec = ACTION_ICONS[name];
  return spec.mirrorRtl
    ? `fa-solid ${spec.fa} ${MIRROR_RTL_CLASS}`
    : `fa-solid ${spec.fa}`;
}
