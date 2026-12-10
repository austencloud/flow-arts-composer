import { describe, expect, it } from "vitest";
import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import { fusePathSpokenName } from "#lib/features/fuse/domain/fuse-path-spoken-name.js";

const path = (fields: Partial<SequenceData>): SequenceData =>
  ({
    id: "seq_8f2a91",
    name: "",
    word: "",
    steps: [],
    ...fields,
  }) as SequenceData;

describe("fusePathSpokenName", () => {
  it("says the path's word", () => {
    expect(fusePathSpokenName(path({ displayName: "BLOOM" }))).toBe("BLOOM");
  });

  it("never reads the internal id aloud, and tries the next name instead", () => {
    expect(
      fusePathSpokenName(path({ displayName: "seq_8f2a91", word: "AB" }))
    ).toBe("AB");
    expect(fusePathSpokenName(path({ displayName: "seq_8f2a91" }))).toBe("");
  });

  it("says nothing for a missing path", () => {
    expect(fusePathSpokenName(null)).toBe("");
  });
});
