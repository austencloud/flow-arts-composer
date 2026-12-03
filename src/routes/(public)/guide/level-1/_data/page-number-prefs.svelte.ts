/**
 * Reactive singleton for the guide's page-number visibility.
 *
 * `show` drives the website's on-screen pages (reader, topic pages): off.
 * `print` drives the printed book (`/guide/level-1/print`): on, so the sheets
 * carry the numbers the Contents lists. The print route's dev bar toggles
 * `print` only, so the website never changes with it.
 */
export const pageNumberPrefs = $state({ show: false, print: true });
