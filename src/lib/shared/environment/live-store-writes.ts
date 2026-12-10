/**
 * May this copy of the app write to the live shared picture stores?
 *
 * Three stores are shared by every visitor and filled by their browsers: card
 * thumbnails (`thumbnails/`), pictograph cells (`pictograph-cells/`) and ready
 * QR pictures (`prepared-qrs/`). A copy served by a dev server (5173 or any
 * worktree preview) runs drawing code that has not shipped, so what it draws
 * must never land where live visitors read from, and it must not sign a guest
 * in only to be allowed to try (card sana-91, Sana's rule of 2026-12-09).
 *
 * The test is the build itself, never the host name: the phone app is served
 * from a `localhost` origin and the desktop app from `tauri.localhost`, and
 * both are real builds that keep uploading. There is deliberately no URL,
 * cookie or storage override. Tests that need the upload path mock this
 * module.
 *
 * Reads are not affected, and neither are guests made on purpose (saving,
 * favouriting): those callers never ask this.
 */
export function writesToLiveSharedStores(): boolean {
  return !import.meta.env.DEV;
}
