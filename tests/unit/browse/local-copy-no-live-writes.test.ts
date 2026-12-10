// @vitest-environment jsdom
// Card sana-91, Sana's rule of 2026-12-09: a dev-server copy of the app never
// writes to the three live shared picture stores, and never signs a guest in
// only to try. A real build keeps uploading exactly as before.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
import { THUMBNAIL_RENDERER_VERSION } from "#lib/shared/browse/services/thumbnail-key-deriver.js";

const mocks = vi.hoisted(() => {
  const auth = {
    authStateReady: vi.fn(),
    currentUser: { uid: "guest-1" } as { uid: string } | null,
  };
  return {
    writes: { live: false },
    auth,
    getAuthInstance: vi.fn(),
    ensureGuestIdentity: vi.fn(),
    getStorageInstance: vi.fn(),
    ref: vi.fn(),
    uploadBytes: vi.fn(),
    getDownloadURL: vi.fn(),
    fetch: vi.fn(),
  };
});

vi.mock("#lib/shared/environment/live-store-writes.js", () => ({
  writesToLiveSharedStores: () => mocks.writes.live,
}));
vi.mock("#lib/shared/auth/firebase.js", () => ({
  getAuthInstance: mocks.getAuthInstance,
  getStorageInstance: mocks.getStorageInstance,
}));
vi.mock("#lib/shared/auth/services/guest-identity.js", () => ({
  ensureGuestIdentity: mocks.ensureGuestIdentity,
}));
vi.mock("firebase/storage", () => ({
  ref: mocks.ref,
  uploadBytes: mocks.uploadBytes,
  getDownloadURL: mocks.getDownloadURL,
}));

import {
  clearMemoryCache,
  upload as uploadThumbnail,
  type CloudThumbnailKey,
} from "#lib/shared/browse/services/cloud-thumbnail-cache.js";
import {
  _resetForTest as resetCells,
  upload as uploadCell,
} from "#lib/shared/render/services/pictograph-cloud-cache.js";
import { PreparedQrCache } from "#lib/shared/qr/services/prepared-qr-cache.js";

const key: CloudThumbnailKey = {
  sequenceName: "AAAA",
  sequenceId: "sequence-1",
  propType: PropType.CLUB,
  lightMode: false,
  variant: "gallery",
  rendererVersion: THUMBNAIL_RENDERER_VERSION,
};
const webp = () => new Blob(["webp"], { type: "image/webp" });
const qr = { svg: "<svg/>", dataUrl: "", encodedUrl: "https://tka.run/x", shortCode: "ab12" };

beforeEach(() => {
  clearMemoryCache(true);
  resetCells();
  localStorage.clear();
  mocks.auth.currentUser = { uid: "guest-1" };
  mocks.auth.authStateReady.mockResolvedValue(undefined);
  mocks.ensureGuestIdentity.mockResolvedValue(undefined);
  mocks.getAuthInstance.mockResolvedValue(mocks.auth);
  mocks.getStorageInstance.mockResolvedValue({ bucket: "test" });
  mocks.ref.mockReturnValue({ fullPath: "picture" });
  mocks.uploadBytes.mockResolvedValue({});
  mocks.getDownloadURL.mockResolvedValue("https://storage.test/picture.webp");
  // An existence probe before the thumbnail upload answers "not there".
  mocks.fetch.mockResolvedValue(new Response(null, { status: 404 }));
  vi.stubGlobal("fetch", mocks.fetch);
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

function expectNothingSent() {
  expect(mocks.ensureGuestIdentity).not.toHaveBeenCalled();
  expect(mocks.getAuthInstance).not.toHaveBeenCalled();
  expect(mocks.getStorageInstance).not.toHaveBeenCalled();
  expect(mocks.uploadBytes).not.toHaveBeenCalled();
  expect(mocks.fetch).not.toHaveBeenCalled();
}

describe("a dev-server copy", () => {
  beforeEach(() => {
    mocks.writes.live = false;
  });

  it("stores no card thumbnail and makes no guest for it", async () => {
    expect(await uploadThumbnail(key, webp())).toBeNull();
    expectNothingSent();
  });

  it("stores no pictograph cell", async () => {
    expect(await uploadCell("cell-hash", webp())).toBeNull();
    expectNothingSent();
  });

  it("keeps a ready QR on this device but never shares it", async () => {
    const local = { get: vi.fn(), set: vi.fn().mockResolvedValue(undefined) };
    await new PreparedQrCache(local).set("qr-key", qr);
    expect(local.set).toHaveBeenCalledTimes(1);
    expectNothingSent();
  });
});

describe("a real build (live site, phone app, desktop app)", () => {
  beforeEach(() => {
    mocks.writes.live = true;
  });

  it("still makes the guest and stores the card thumbnail", async () => {
    expect(await uploadThumbnail(key, webp())).toBe("https://storage.test/picture.webp");
    expect(mocks.ensureGuestIdentity).toHaveBeenCalledWith("thumbnail_upload");
    expect(mocks.uploadBytes).toHaveBeenCalledTimes(1);
  });

  it("still stores the pictograph cell", async () => {
    expect(await uploadCell("cell-hash", webp())).toBe("https://storage.test/picture.webp");
    expect(mocks.uploadBytes).toHaveBeenCalledTimes(1);
  });

  it("still shares the ready QR", async () => {
    const local = { get: vi.fn(), set: vi.fn().mockResolvedValue(undefined) };
    await new PreparedQrCache(local).set("qr-key", qr);
    expect(local.set).toHaveBeenCalledTimes(1);
    expect(mocks.uploadBytes).toHaveBeenCalledTimes(1);
  });
});
