/**
 * The two upload callables build the object key on the server: the stored
 * name's extension follows the declared type on both paths, and a key with a
 * `.`, `..` or empty segment is refused before anything is signed. R2 itself is
 * mocked; nothing leaves the process.
 */

const createMultipartUpload = jest.fn(async () => "upload-1");
const getPresignedPutUrl = jest.fn(async () => "https://signed.example/put");

jest.mock("./r2-client", () => ({
  getR2Client: jest.fn(() => ({})),
  getPresignedPutUrl,
  createMultipartUpload,
  getMultipartPartUrl: jest.fn(),
  completeMultipartUpload: jest.fn(),
  abortMultipartUpload: jest.fn(),
  listMultipartParts: jest.fn(),
  deleteObject: jest.fn(),
  deleteByPrefix: jest.fn(),
  PRESIGN_EXPIRES_SINGLE: 600,
  PRESIGN_EXPIRES_MULTIPART: 3600,
  MAX_VIDEO_FILE_SIZE: 500 * 1024 * 1024,
  MAX_THUMBNAIL_FILE_SIZE: 10 * 1024 * 1024,
}));

jest.mock("firebase-functions/params", () => ({
  defineSecret: (name: string) => ({ name, value: () => `test-${name}` }),
}));

import { r2MultipartStart, r2PresignUrl } from "./index";

type Callable = { run: (request: unknown) => Promise<{ key: string }> };
const start = r2MultipartStart as unknown as Callable;
const presign = r2PresignUrl as unknown as Callable;

const uid = "uid-me";
function request(data: Record<string, unknown>) {
  return { auth: { uid }, data: { userId: uid, category: "recordings", ...data } };
}

beforeEach(() => {
  createMultipartUpload.mockClear();
  getPresignedPutUrl.mockClear();
});

describe("r2MultipartStart", () => {
  it("names the object after the declared type, like r2PresignUrl", async () => {
    const result = await start.run(
      request({ fileName: "123.mp4", contentType: "video/webm", sequenceId: "seq-1" })
    );
    expect(result.key).toBe("users/uid-me/recordings/seq-1/123.webm");
  });

  it("refuses a parent-step or empty sequence id before starting an upload", async () => {
    await expect(
      start.run(request({ fileName: "a.mp4", contentType: "video/mp4", sequenceId: ".." }))
    ).rejects.toMatchObject({ code: "invalid-argument" });
    await expect(
      start.run(request({ fileName: "a.mp4", contentType: "video/mp4", sequenceId: "動き" }))
    ).rejects.toMatchObject({ code: "invalid-argument" });
    expect(createMultipartUpload).not.toHaveBeenCalled();
  });
});

describe("r2PresignUrl", () => {
  it("refuses a `.` category before signing", async () => {
    await expect(
      presign.run(
        request({
          fileName: "a.png",
          contentType: "image/png",
          contentLength: 10,
          category: ".",
          sequenceId: "seq-1",
        })
      )
    ).rejects.toMatchObject({ code: "invalid-argument" });
    expect(getPresignedPutUrl).not.toHaveBeenCalled();
  });

  it("still signs an ordinary upload", async () => {
    const result = await presign.run(
      request({
        fileName: "thumbnail.png",
        contentType: "image/png",
        contentLength: 10,
        category: "thumbnails",
        sequenceId: "seq-1",
      })
    );
    expect(result.key).toBe("users/uid-me/thumbnails/seq-1/thumbnail.png");
  });
});
