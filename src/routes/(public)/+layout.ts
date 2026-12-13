import { browser } from "$app/env";
import { localizedPageLocale } from "#lib/shared/i18n/seo-locales.js";
import type { LayoutLoad } from "./$types";

// Public routes are prerendered as static HTML at build time
export const prerender = true;
export const ssr = true;

// A localized page's HTML (/de/guide/...) is already in its language. Load
// that catalog before hydration so the first browser render matches it. Other
// public pages show the reader's own language, as app pages do. Neither is
// saved to the visitor's cookie.
//
// Only for the page the browser is showing. Links preload on hover, and this
// load then runs for a page nobody has opened yet; switching here turned the
// home page English under a German reader's pointer. Moves between pages set
// the language in the root layout's onNavigate instead.
const withoutSlash = (path: string) => path.replace(/\/+$/, "");

export const load: LayoutLoad = async ({ url }) => {
  if (!browser) return {};
  if (withoutSlash(url.pathname) !== withoutSlash(location.pathname)) {
    return {};
  }
  const { getInitialLocale, setPageLocale } =
    await import("#lib/shared/i18n/i18n.svelte.js");
  await setPageLocale(localizedPageLocale(url.pathname) ?? getInitialLocale());
  return {};
};
