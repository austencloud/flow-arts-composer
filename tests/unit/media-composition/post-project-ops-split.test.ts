import { describe, expect, it } from "vitest";
import { POST_BOX } from "@austencloud/video-editor/core";
import type { PostAnimationItem } from "#lib/shared/post-studio-plugin/index.js";
import { applyPostProjectOps } from "#lib/shared/media-composition/domain/post-project-ops.js";
import { editContext } from "#lib/shared/post-studio-plugin/index.js";
import { NOW, overlay, project, video } from "./post-project-fixtures";

const ctx = editContext(NOW + 1);

function post(fields: Partial<PostAnimationItem> = {}) {
  return project(
    [video("v1", { start: 0, duration: 10, pinnedStart: true })],
    [
      [
        overlay("anim", "animation", {
          start: 0,
          duration: 10,
          box: { ...POST_BOX.bottom },
          anchor: { itemId: "v1", offset: 0 },
          fill: true,
          ...fields,
        } as Partial<PostAnimationItem>),
      ],
    ]
  );
}

/** The same post with a second person in the animation. */
const tunnel = (fields: Partial<PostAnimationItem> = {}) =>
  post({ followers: [{ beatsBehind: 2 }], ...fields });

function anim(p: ReturnType<typeof post>): PostAnimationItem {
  const item = p.tracks
    .flatMap((track) => track.items)
    .find((i) => i.id === "anim");
  return item as PostAnimationItem;
}

describe("a scripted split", () => {
  it("sets, normalizes and clears an animation's split", () => {
    const split = applyPostProjectOps(
      post(),
      [
        {
          op: "item",
          item: "anim",
          patch: {
            split: { openAt: 2, openSeconds: 0.7, closeAt: 1, style: "spring" },
          },
        },
      ],
      ctx
    );
    expect(anim(split).split).toEqual({
      openAt: 2,
      openSeconds: 0.7,
      closeAt: 2,
      style: "spring",
    });
    const cleared = applyPostProjectOps(
      split,
      [{ op: "item", item: "anim", patch: { split: null } }],
      ctx
    );
    expect(anim(cleared).split).toBeUndefined();
  });

  it("sets three across and its middle size, and refuses a middle out of range", () => {
    const three = applyPostProjectOps(
      post(),
      [
        {
          op: "item",
          item: "anim",
          patch: {
            split: {
              openAt: 2,
              openSeconds: 0.7,
              three: true,
              middle: 0.82,
              scale: 0.35,
              spread: 0.375,
            },
          },
        },
      ],
      ctx
    );
    expect(anim(three).split).toEqual({
      openAt: 2,
      openSeconds: 0.7,
      three: true,
      middle: 0.82,
      scale: 0.35,
      spread: 0.375,
    });
    expect(() =>
      applyPostProjectOps(
        post(),
        [
          {
            op: "item",
            item: "anim",
            patch: {
              split: { openAt: 2, openSeconds: 0.7, three: true, middle: 3 },
            },
          },
        ],
        ctx
      )
    ).toThrow(/split: middle/);
  });

  it("says what is wrong with a bad split", () => {
    expect(() =>
      applyPostProjectOps(
        post(),
        [
          {
            op: "item",
            item: "anim",
            patch: {
              split: {
                openAt: 2,
                openSeconds: 0,
              } as PostAnimationItem["split"],
            },
          },
        ],
        ctx
      )
    ).toThrow(/split: openSeconds/);
    expect(() =>
      applyPostProjectOps(
        post(),
        [
          {
            op: "item",
            item: "v1",
            patch: { split: { openAt: 2, openSeconds: 0.7 } },
          },
        ],
        ctx
      )
    ).toThrow(/Only an animation clip/);
  });
});

describe("a scripted split by performer", () => {
  const split: PostAnimationItem["split"] = {
    openAt: 2,
    openSeconds: 0.7,
    closeAt: 8,
    by: "performer",
    three: true,
    hands: [
      { performer: 1, openAt: 5, openSeconds: 0.7 },
      { performer: 0, openAt: 4, openSeconds: 0.7 },
    ],
  };
  const patch = (p: ReturnType<typeof post>, value: unknown) =>
    applyPostProjectOps(
      p,
      [
        {
          op: "item",
          item: "anim",
          patch: { split: value as PostAnimationItem["split"] },
        },
      ],
      ctx
    );

  it("sets a tunnel's split, its hands in cast order", () => {
    expect(anim(patch(tunnel(), split)).split).toEqual({
      ...split,
      hands: [
        { performer: 0, openAt: 4, openSeconds: 0.7 },
        { performer: 1, openAt: 5, openSeconds: 0.7 },
      ],
    });
  });

  it("is refused on a clip with one performer, or drawing only one", () => {
    expect(() => patch(post(), split)).toThrow(/splits by performer/);
    const one = tunnel({ part: { performer: 1 } });
    expect(() => patch(one, split)).toThrow(/splits by performer/);
  });

  it("is refused for the hands of somebody who is not there", () => {
    expect(() =>
      patch(tunnel(), {
        ...split,
        hands: [{ performer: 2, openAt: 4, openSeconds: 0.7 }],
      })
    ).toThrow(/performer 2/);
  });

  it("reads the followers the same patch sets", () => {
    const both = applyPostProjectOps(
      post(),
      [
        {
          op: "item",
          item: "anim",
          patch: { followers: [{ beatsBehind: 2 }], split },
        },
      ],
      ctx
    );
    expect(anim(both).split?.by).toBe("performer");
  });
});

describe("a scripted see-through ground", () => {
  const ground = (item: string, value: unknown) => () =>
    applyPostProjectOps(
      post(),
      [
        {
          op: "item",
          item,
          patch: { ground: value as PostAnimationItem["ground"] },
        },
      ],
      ctx
    );

  it("clears an animation's panel and puts it back", () => {
    const clear = ground("anim", "clear")();
    expect(anim(clear).ground).toBe("clear");
    const back = applyPostProjectOps(
      clear,
      [{ op: "item", item: "anim", patch: { ground: null } }],
      ctx
    );
    expect(anim(back)).not.toHaveProperty("ground");
  });

  it("is refused where there is no panel, and for anything but clear", () => {
    expect(ground("v1", "clear")).toThrow(/Only an animation clip/);
    expect(ground("anim", "glass")).toThrow(/ground is "clear"/);
  });
});
