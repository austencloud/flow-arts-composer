import { beforeEach, describe, expect, it, vi } from "vitest";

// A guest is signed in too (an anonymous account), but the database takes a
// video record only from a full account. The film must stop before its file is
// uploaded, or the guest's tap leaves a file behind with nothing pointing at it.
const mocks = vi.hoisted(() => ({
  currentUser: null as null | { uid: string; isAnonymous: boolean },
  uploadAssociatedVideo: vi.fn(),
  saveSequenceVideo: vi.fn(),
}));

vi.mock("#lib/shared/auth/firebase.js", () => ({
  getAuthSync: () => ({ currentUser: mocks.currentUser }),
}));
vi.mock("#lib/shared/share/get-video-uploader.js", () => ({
  getVideoUploader: () => ({
    uploadAssociatedVideo: mocks.uploadAssociatedVideo,
  }),
}));
vi.mock(
  "#lib/shared/video-collaboration/state/sequence-videos-store.svelte",
  () => ({ saveSequenceVideo: mocks.saveSequenceVideo })
);
vi.mock(
  "#lib/shared/library/services/sequence-revision-reader.js",
  () => ({ getCurrentSequenceRevisionRef: vi.fn(async () => null) })
);

import { uploadRenderedFilm } from "#lib/shared/video-collaboration/services/upload-rendered-film.js";

const input = {
  sequence: { id: "seq-1", name: "Alpha", word: "ALPHA" } as never,
  blob: new Blob(["film"], { type: "video/mp4" }),
  durationSeconds: 4,
};

describe("uploadRenderedFilm for someone who is not a full account", () => {
  beforeEach(() => {
    mocks.uploadAssociatedVideo.mockReset();
    mocks.saveSequenceVideo.mockReset();
  });

  it("refuses a guest before anything is uploaded", async () => {
    mocks.currentUser = { uid: "guest-1", isAnonymous: true };
    await expect(uploadRenderedFilm(input)).rejects.toThrow(
      "Sign in to save a film to this sequence."
    );
    expect(mocks.uploadAssociatedVideo).not.toHaveBeenCalled();
    expect(mocks.saveSequenceVideo).not.toHaveBeenCalled();
  });

  it("refuses when nobody is signed in", async () => {
    mocks.currentUser = null;
    await expect(uploadRenderedFilm(input)).rejects.toThrow();
    expect(mocks.uploadAssociatedVideo).not.toHaveBeenCalled();
  });
});
