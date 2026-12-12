import { describe, expect, it } from "vitest";
import {
  MAX_STAGES,
  buildHuntCandidates,
  licenseLine,
  parseCandidateParam,
  parseStressPoseId,
  selectStageIds,
} from "./avatar-hunt-data";

const PRODUCTION_URL = "https://assets.example/ch01.glb.bin";

function record(id: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    candidateId: `intake-${id}`,
    label: `Label ${id}`,
    source: "Somewhere",
    file: `intake-${id}.glb`,
    bytes: 1_000_000,
    sha256: "a".repeat(64),
    note: "",
    rig: { mappedBodyBoneCount: 22, fingerChains: true },
    ...extra,
  };
}

const manifest = {
  schemaVersion: 1,
  candidates: [
    record("kate"),
    record("mpfb-962266499-quality"),
    record("hunt-rocketbox-01", {
      note: "22/22 body bones · License: Microsoft Rocketbox MIT",
    }),
    record("hunt-renderpeople-02", { rig: { fingerChains: false } }),
    record("hunt-bad", { file: "../escape.glb" }),
  ],
};

describe("buildHuntCandidates", () => {
  it("puts production first, then MPFB, MetaPerson, then hunt entries", () => {
    const ids = buildHuntCandidates(manifest, PRODUCTION_URL).map(
      ({ id }) => id
    );
    expect(ids).toEqual([
      "ch01",
      "intake-mpfb-962266499-quality",
      "personal-metaperson",
      "intake-hunt-rocketbox-01",
      "intake-hunt-renderpeople-02",
    ]);
  });

  it("filters other intake entries and drops records with unsafe files", () => {
    const ids = buildHuntCandidates(manifest, PRODUCTION_URL).map(
      ({ id }) => id
    );
    expect(ids).not.toContain("intake-kate");
    expect(ids).not.toContain("intake-hunt-bad");
  });

  it("keeps a hunt entry whose fingers failed so the page can show why", () => {
    const ids = buildHuntCandidates(manifest, PRODUCTION_URL).map(
      ({ id }) => id
    );
    expect(ids).toContain("intake-hunt-renderpeople-02");
  });

  it("gives production a local fallback and the manifest hash in staged URLs", () => {
    const [production, mpfb] = buildHuntCandidates(manifest, PRODUCTION_URL);
    expect(production!.fallbackUrl).toBe("/models/avatars/_optimized/ch01.glb");
    expect(mpfb!.modelUrl).toContain("intake-mpfb-962266499-quality.glb?v=");
  });

  it.each([null, undefined, "nope", {}, { candidates: "x" }])(
    "tolerates a missing or broken manifest (%j)",
    (broken) => {
      const ids = buildHuntCandidates(broken, PRODUCTION_URL).map(
        ({ id }) => id
      );
      expect(ids).toEqual(["ch01", "personal-metaperson"]);
    }
  );

  it("carries the license wording from the note", () => {
    const hunt = buildHuntCandidates(manifest, PRODUCTION_URL).find(
      ({ id }) => id === "intake-hunt-rocketbox-01"
    );
    expect(hunt!.license).toContain("Rocketbox MIT");
    expect(hunt!.license).not.toContain("body bones");
  });
});

describe("licenseLine", () => {
  it("is empty when the note names no license", () => {
    expect(licenseLine("22/22 body bones · fingers complete")).toBe("");
  });
});

describe("selectStageIds", () => {
  const available = buildHuntCandidates(manifest, PRODUCTION_URL);

  it("defaults to the first MAX_STAGES candidates", () => {
    expect(selectStageIds(available, [])).toHaveLength(
      Math.min(MAX_STAGES, available.length)
    );
  });

  it("keeps requested order, accepts unprefixed names and drops unknown ones", () => {
    expect(
      selectStageIds(available, [
        "hunt-rocketbox-01",
        "nonsense",
        "ch01",
        "ch01",
      ])
    ).toEqual(["intake-hunt-rocketbox-01", "ch01"]);
  });
});

describe("parameters", () => {
  it("splits and trims the candidate list", () => {
    expect(parseCandidateParam(" a, b ,,c")).toEqual(["a", "b", "c"]);
    expect(parseCandidateParam(null)).toEqual([]);
  });

  it("falls back to the neutral pose", () => {
    expect(parseStressPoseId("overhead")).toBe("overhead");
    expect(parseStressPoseId("zzz")).toBe("neutral");
  });
});
