import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Browse signs every visitor in as an anonymous guest, so "signed in" is true
// for people with no account. A gallery card that asks that question sends
// each guest card down the background QR queue: both card themes warmed, a
// second drawing pass and a short-link save the database refuses, on the
// guest's phone, for every card scrolled past. A printed-card or word-card
// preview that asks it goes further: it asks for a QR with no policy, so it
// warms, tries the refused save and skips the cache on every view. Nothing
// on screen shows either, so this pins the one question both decisions read.
// Until Dec 9 it pinned only the policy, and the render input kept asking
// "signed in?" beside it.
const read = (path: string) =>
  readFileSync(resolve(process.cwd(), path), "utf8");

const thumbnail = read(
  "src/lib/shared/browse/components/PropAwareThumbnail.svelte"
);
const authState = read("src/lib/shared/auth/state/auth-state.svelte.ts");

describe("gallery QR for visitors without an account", () => {
  it("answers whether this view may save a short link from a full account", () => {
    expect(thumbnail).toMatch(
      /function mayMintQr\(\): boolean \{\s*return loadedAuthState\.isFullAccount;\s*\}/
    );
    expect(thumbnail).not.toMatch(/loadedAuthState\.isAuthenticated/);
  });

  it("feeds that one answer to the render input and the QR policy", () => {
    expect(thumbnail).toMatch(
      /buildGalleryRenderInput\(\{[^}]*isAuthenticated:\s*mayMintQr\(\),[^}]*\}\)/
    );
    expect(thumbnail).toMatch(
      /galleryQrPolicy\(\{[^}]*isAuthenticated:\s*mayMintQr\(\),[^}]*\}\)/
    );
  });

  it("reports an anonymous guest as no full account", () => {
    expect(authState).toMatch(
      /registerLoadedAuthState\(\{[\s\S]*?isFullAccount:\s*\(\)\s*=>\s*isFullAccountUser\(\s*_state\.user !== null,\s*_state\.user\?\.isAnonymous \?\? false\s*\)/
    );
  });
});
