import { buildR2Key, isOwnedKey } from "./ownership";

describe("buildR2Key", () => {
  it("builds a plain key and drops odd characters", () => {
    expect(buildR2Key("uid-me", "recordings", "tunnel:abc", "1.mp4")).toBe(
      "users/uid-me/recordings/tunnelabc/1.mp4"
    );
    expect(buildR2Key("uid-me", "videos", "seq-1", "clip..v2.mp4")).toBe(
      "users/uid-me/videos/seq-1/clip..v2.mp4"
    );
  });

  it("refuses a `.`, `..` or empty segment", () => {
    expect(buildR2Key("uid-me", "..", "seq-1", "a.mp4")).toBeNull();
    expect(buildR2Key("uid-me", "videos", ".", "a.mp4")).toBeNull();
    expect(buildR2Key("uid-me", "videos", "", "a.mp4")).toBeNull();
    expect(buildR2Key("uid-me", "videos", "動き", "a.mp4")).toBeNull();
    expect(buildR2Key("uid-me", "videos", "seq-1", "..")).toBeNull();
  });
});

describe("isOwnedKey", () => {
  const me = "uid-me";

  it("accepts a key inside the caller's folder", () => {
    expect(isOwnedKey(me, "users/uid-me/videos/seq-1/clip.mp4")).toBe(true);
    expect(isOwnedKey(me, "users/uid-me/thumbnails/seq-1/thumb.v2.webp")).toBe(true);
  });

  it("refuses another user's folder and a look-alike uid", () => {
    expect(isOwnedKey(me, "users/uid-them/videos/seq-1/clip.mp4")).toBe(false);
    expect(isOwnedKey(me, "users/uid-me-too/videos/seq-1/clip.mp4")).toBe(false);
  });

  it("refuses a parent step, even inside the caller's prefix", () => {
    expect(isOwnedKey(me, "users/uid-me/../uid-them/videos/a/clip.mp4")).toBe(false);
    expect(isOwnedKey(me, "users/uid-me/videos/..")).toBe(false);
    expect(isOwnedKey(me, "users/uid-me/./videos/a/clip.mp4")).toBe(false);
  });

  it("accepts two dots inside a file name", () => {
    expect(isOwnedKey(me, "users/uid-me/videos/seq-1/clip..v2.mp4")).toBe(true);
    expect(isOwnedKey(me, "users/uid-me/videos/seq-1/..hidden.mp4")).toBe(true);
  });

  it("refuses a trailing slash (empty last segment)", () => {
    expect(isOwnedKey(me, "users/uid-me/videos/")).toBe(false);
  });

  it("refuses an empty segment, a backslash and a leading slash", () => {
    expect(isOwnedKey(me, "users/uid-me//videos/a/clip.mp4")).toBe(false);
    expect(isOwnedKey(me, "users/uid-me/videos\\..\\clip.mp4")).toBe(false);
    expect(isOwnedKey(me, "/users/uid-me/videos/a/clip.mp4")).toBe(false);
  });

  it("refuses an empty key", () => {
    expect(isOwnedKey(me, "")).toBe(false);
  });
});
