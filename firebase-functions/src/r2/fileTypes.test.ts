import { EXTENSIONS_BY_TYPE, fileNameForType } from "./fileTypes";
import { getPresignedPutUrl, getR2Client } from "./r2-client";

describe("fileNameForType", () => {
  it("keeps a name whose extension agrees, any case", () => {
    expect(fileNameForType("thumbnail.png", "image/png")).toBe("thumbnail.png");
    expect(fileNameForType("12_thumb.jpg", "image/jpeg")).toBe("12_thumb.jpg");
    expect(fileNameForType("thumbnail.jpeg", "image/jpeg")).toBe("thumbnail.jpeg");
    expect(fileNameForType("clip.MOV", "video/quicktime")).toBe("clip.MOV");
  });

  it("replaces a disagreeing extension with the type's own", () => {
    expect(fileNameForType("123.mp4", "video/webm")).toBe("123.webm");
    expect(fileNameForType("payload.html", "video/mp4")).toBe("payload.mp4");
    expect(fileNameForType("card.png", "image/jpeg")).toBe("card.jpg");
  });

  it("adds the type's extension to a name without one", () => {
    expect(fileNameForType("clip", "video/mp4")).toBe("clip.mp4");
    expect(fileNameForType(".hidden", "image/png")).toBe(".hidden.png");
  });

  it("has no answer for a type outside the list", () => {
    expect(fileNameForType("page.html", "text/html")).toBeNull();
  });

  it("covers exactly the types the upload callables allow", () => {
    expect(Object.keys(EXTENSIONS_BY_TYPE).sort()).toEqual(
      [
        "video/mp4",
        "video/webm",
        "video/quicktime",
        "video/x-matroska",
        "image/png",
        "image/jpeg",
        "image/webp",
        "image/gif",
      ].sort()
    );
  });
});

describe("presigned PUT URL", () => {
  it("signs the Content-Type header, so another type is refused", async () => {
    // Offline: presigning is local signing with dummy credentials, no request.
    const client = getR2Client("account", "AKIDEXAMPLE", "secret-example");
    const url = new URL(
      await getPresignedPutUrl(client, "bucket", "users/u/videos/s/clip.mp4", "video/mp4")
    );
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toBe("content-type;host");
  });
});
