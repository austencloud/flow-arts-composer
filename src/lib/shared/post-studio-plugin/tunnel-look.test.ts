import { describe, expect, it } from "vitest";
import type { PostProject } from "@austencloud/video-editor/core";
import { tunnelLookClips, tunnelLookFor } from "./tunnel-look";

// Austen's Σ-VNY- reel (2026-12-17) is a three-person tunnel built as ten
// clips: the whole cast, then each person and each hand. Dab on the tunnel
// clip changed only that clip; the other nine kept gliding.

const clip = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  kind: "animation",
  start: 0,
  duration: 10,
  ...extra,
});

const project = {
  tracks: [
    { id: "main", items: [{ id: "video-1", kind: "video" }] },
    {
      id: "a",
      items: [
        clip("split-tunnel", {
          followers: [{ beatsBehind: 0 }, { beatsBehind: 0, mirror: true }],
          animationAppearance: { effortPreset: "dab", propType: "staff" },
        }),
      ],
    },
    {
      id: "b",
      items: [
        clip("betsy", {
          part: { performer: 0 },
          animationAppearance: { effortPreset: "glide", propType: "club" },
        }),
      ],
    },
    {
      id: "c",
      items: [clip("blove-left", { part: { performer: 1, hand: "left" } })],
    },
    { id: "d", items: [clip("plain-animation")] },
    {
      id: "e",
      items: [
        clip("stage-1", {
          followers: [{ beatsBehind: 0 }, { beatsBehind: 0, mirror: true }],
          stage3d: { shot: "orbit" },
          animationAppearance: { effortPreset: "dab" },
        }),
      ],
    },
  ],
} as unknown as PostProject;

describe("tunnelLookClips", () => {
  it("finds every clip that draws the tunnel, and no other animation", () => {
    expect(tunnelLookClips(project, "betsy").map((each) => each.id)).toEqual([
      "split-tunnel",
      "betsy",
      "blove-left",
      "stage-1",
    ]);
  });

  // The Σ-VNY- 3D ending is four 3D clips of the same cast: a Whole tunnel
  // effort change has to reach them too (2026-12-17).
  it("counts a 3D clip of the cast as part of the tunnel", () => {
    expect(
      tunnelLookClips(project, "stage-1").map((each) => each.id)
    ).toContain("split-tunnel");
  });

  it("finds none for an animation that draws no tunnel", () => {
    expect(tunnelLookClips(project, "plain-animation")).toEqual([]);
  });
});

describe("tunnelLookFor", () => {
  it("carries only the setting that moved and keeps the clip's own", () => {
    expect(
      tunnelLookFor(
        { effortPreset: "glide", propType: "club" } as never,
        { effortPreset: "dab", propType: "staff" } as never,
        ["effortPreset"]
      )
    ).toEqual({ effortPreset: "dab", propType: "club" });
  });

  it("gives a clip with no look of its own the whole new one", () => {
    const look = { effortPreset: "dab", pathShape: "arc" } as never;
    expect(tunnelLookFor(undefined, look, ["effortPreset"])).toEqual(look);
  });

  it("drops a setting the change took away", () => {
    expect(
      tunnelLookFor(
        { effortPreset: "glide", mandalaThickness: 1.5 } as never,
        { effortPreset: "glide" } as never,
        ["mandalaThickness"]
      )
    ).toEqual({ effortPreset: "glide" });
  });

  it("carries a measured curve to the tunnel, and takes it off everyone when a preset is picked", () => {
    const curve = [0, 0.19, 0.45, 0.75, 1];
    const withCurve = tunnelLookFor(
      { effortPreset: "dab", propType: "club" } as never,
      { effortPreset: "dab", effortCurve: curve } as never,
      ["effortCurve"]
    );
    expect(withCurve).toEqual({
      effortPreset: "dab",
      propType: "club",
      effortCurve: curve,
    });
    expect(
      tunnelLookFor(withCurve, { effortPreset: "glide" } as never, [
        "effortPreset",
        "effortCurve",
      ])
    ).toEqual({ effortPreset: "glide", propType: "club" });
  });
});
