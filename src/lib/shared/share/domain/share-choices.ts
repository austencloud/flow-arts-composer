/**
 * The share choices, kept in one list that both Share menus read: the viewer's
 * Share panel, where every shared link and card scan opens, and Create's share
 * sheet. Each choice's words, its picture and the menus that offer it live
 * here once, so a choice added, renamed or moved lands in both menus. Each menu
 * keeps its own layout, its own handlers and its own live states (Link copied,
 * a render's progress, the Download that names the view on stage).
 *
 * The two menus had drifted apart: Show QR code only in Create, Embed and
 * Other apps only in the viewer, and one job under two names. Austen tapped
 * Fix it on that finding on Dec 7, 2026. This list keeps every difference that
 * stood that day, so moving the menus onto it changed nothing on screen; each
 * difference is now one line here instead of a copy in each menu.
 */
import type { TranslationKey } from "#lib/shared/i18n/i18n-types.js";

export type ShareMenu = "viewer" | "create";

export type ShareChoiceId =
  | "download"
  | "copy-link"
  | "show-qr"
  | "embed"
  | "other-apps"
  | "publish"
  | "send-friend";

export interface ShareChoice {
  readonly id: ShareChoiceId;
  /** Each menu's words. Both hold the same key once the names match. */
  readonly label: Readonly<Record<ShareMenu, TranslationKey>>;
  /** Each menu's Font Awesome icon, the same way. */
  readonly icon: Readonly<Record<ShareMenu, string>>;
}

const CHOICES: Readonly<Record<ShareChoiceId, ShareChoice>> = {
  // The viewer's Download names the view on stage ("Download Card image").
  download: {
    id: "download",
    label: { viewer: "viewer_ui_download_named", create: "share_download_file" },
    icon: { viewer: "fa-download", create: "fa-download" },
  },
  "copy-link": {
    id: "copy-link",
    label: { viewer: "viewer_ui_copy_link", create: "share_copy_link" },
    icon: { viewer: "fa-link", create: "fa-link" },
  },
  "show-qr": {
    id: "show-qr",
    label: { viewer: "share_show_qr", create: "share_show_qr" },
    icon: { viewer: "fa-qrcode", create: "fa-qrcode" },
  },
  embed: {
    id: "embed",
    label: { viewer: "viewer_ui_embed", create: "viewer_ui_embed" },
    icon: { viewer: "fa-code", create: "fa-code" },
  },
  "other-apps": {
    id: "other-apps",
    label: { viewer: "viewer_ui_other_apps", create: "viewer_ui_other_apps" },
    icon: {
      viewer: "fa-arrow-up-from-bracket",
      create: "fa-arrow-up-from-bracket",
    },
  },
  publish: {
    id: "publish",
    label: { viewer: "viewer_ui_publish", create: "share_publish_socially" },
    icon: { viewer: "fa-bullhorn", create: "fa-paper-plane" },
  },
  "send-friend": {
    id: "send-friend",
    label: { viewer: "viewer_ui_send_friend", create: "share_send_friend" },
    icon: { viewer: "fa-user-group", create: "fa-user-group" },
  },
};

/**
 * What each menu offers, in its order. The viewer's first choice is its one
 * primary action; the rest sit in the row under it. A menu still leaves out a
 * choice its host cannot run at the moment: Other apps without a system share
 * sheet, Publish while social posting is off, Send to a friend in Create for
 * someone signed out.
 */
const MENUS: Readonly<Record<ShareMenu, readonly ShareChoiceId[]>> = {
  viewer: [
    "download",
    "copy-link",
    "show-qr",
    "embed",
    "other-apps",
    "publish",
    "send-friend",
  ],
  create: ["copy-link", "show-qr", "send-friend", "download", "publish"],
};

export interface MenuShareChoice {
  readonly id: ShareChoiceId;
  readonly label: TranslationKey;
  readonly icon: string;
}

/**
 * One menu's choices in order, each with that menu's words and icon.
 * `available` drops the ones the host cannot run right now.
 */
export function shareChoicesFor(
  menu: ShareMenu,
  available: (id: ShareChoiceId) => boolean = () => true
): MenuShareChoice[] {
  return MENUS[menu]
    .filter((id) => available(id))
    .map((id) => ({
      id,
      label: CHOICES[id].label[menu],
      icon: CHOICES[id].icon[menu],
    }));
}

/** One choice's words and icon in one menu, for a button outside the row. */
export function shareChoiceIn(
  menu: ShareMenu,
  id: ShareChoiceId
): MenuShareChoice {
  return { id, label: CHOICES[id].label[menu], icon: CHOICES[id].icon[menu] };
}
