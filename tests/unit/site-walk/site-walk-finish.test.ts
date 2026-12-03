import type { BufferGeometry } from "three";
import { describe, expect, it } from "vitest";
import { createPhysicsWorldState, createRigidBody, initPhysicsWorld, stepPhysics } from "#lib/shared/3d/physics/rapier-world.js";
import { createPlayerController } from "#lib/shared/3d/physics/player-controller.js";
import { FEET_TO_METRES, readSitePlan, SITE_SIZES, type SiteWalkWorld } from "../../../src/routes/test/site-walk/site-walk-plan";
import { readSurroundings, type SiteSurroundings } from "../../../src/routes/test/site-walk/site-walk-around";
import { surroundingColliders } from "../../../src/routes/test/site-walk/site-walk-around-colliders";
import { siteFloor, type SiteFloor } from "../../../src/routes/test/site-walk/site-walk-floor";
import { BODY, SiteWalkFooting } from "../../../src/routes/test/site-walk/site-walk-footing";
import { edgeKinds, raisedCollider, raisedLook } from "../../../src/routes/test/site-walk/site-walk-raised";
import { lookAfter, lookHint, lookMode, type LookState } from "../../../src/routes/test/site-walk/site-walk-look-mode";
import { distanceToOutline, stageReadout } from "../../../src/routes/test/site-walk/site-walk-readout";
import { GUEST_IDLES, guestFacings, idleFor } from "../../../src/routes/test/site-walk/site-walk-guest-poses";

const ft = (n: number) => n * FEET_TO_METRES;
const at = (x: number, y: number) => ({ x: ft(x), z: ft(y) });

/**
 * A made-up lot: a platform 3 ft up with a flight of three treads down each
 * side, east and west, and a railing along the south side of each flight.
 */
const PLAN = {
  version: 1,
  title: "Invented Terrace",
  things: [
    { id: "lot", kind: "lot", points: [[0, 0], [100, 0], [100, 80], [0, 80]] },
    { id: "top", kind: "patio", points: [[40, 55], [60, 55], [60, 70], [40, 70]] },
    { id: "e1", kind: "patio", points: [[60, 60], [62, 60], [62, 70], [60, 70]] },
    { id: "e2", kind: "patio", points: [[62, 60], [64, 60], [64, 70], [62, 70]] },
    { id: "e3", kind: "patio", points: [[64, 60], [66, 60], [66, 70], [64, 70]] },
    { id: "w1", kind: "patio", points: [[38, 60], [40, 60], [40, 70], [38, 70]] },
    { id: "w2", kind: "patio", points: [[36, 60], [38, 60], [38, 70], [36, 70]] },
    { id: "w3", kind: "patio", points: [[34, 60], [36, 60], [36, 70], [34, 70]] },
    { id: "east-rail", kind: "fence", points: [[60, 60], [66, 60]] },
    { id: "west-rail", kind: "fence", points: [[34, 60], [40, 60]] },
    { id: "guests", kind: "guests", points: [[5, 20], [95, 20], [95, 50], [5, 50]] },
    { id: "stage", kind: "stage", points: [[30, 2], [70, 2], [70, 12], [30, 12]] },
  ],
};

const SURROUNDINGS = {
  raised: [
    { of: "top", heightFt: 3, guests: true },
    { of: "e1", heightFt: 2.25, guests: false },
    { of: "e2", heightFt: 1.5, guests: false },
    { of: "e3", heightFt: 0.75, guests: false },
    { of: "w1", heightFt: 2.25, guests: false },
    { of: "w2", heightFt: 1.5, guests: false },
    { of: "w3", heightFt: 0.75, guests: false },
  ],
  railings: [{ of: "east-rail" }, { of: "west-rail" }],
};

function world(): SiteWalkWorld {
  const read = readSitePlan(PLAN);
  if (!read.ok) throw new Error(read.message);
  return read.world;
}

function around(): SiteSurroundings {
  const read = readSurroundings({ kind: "site-surroundings", version: 1, ...SURROUNDINGS });
  if (!read.ok) throw new Error(read.message);
  return read.around;
}

const terrace = (): SiteFloor => siteFloor(world(), around());
const area = (floor: SiteFloor, id: string) => floor.raised.find((r) => r.id === id)!;

describe("how the mouse looks", () => {
  const free: LookState = { locked: false, refused: false };

  it("looks by moving the mouse only while the page holds the pointer", () => {
    expect(lookMode({ locked: true, refused: false })).toBe("mouse");
    expect(lookMode(free)).toBe("drag");
    expect(lookMode({ locked: false, refused: true })).toBe("drag");
  });

  it("drags when the browser refuses the lock or the lock is lost, and says so", () => {
    const refused = lookAfter(free, "error", false);
    expect(lookMode(refused)).toBe("drag");
    expect(lookHint(refused)).toMatch(/drag/i);
    const locked = lookAfter(refused, "change", true);
    expect(lookMode(locked)).toBe("mouse");
    expect(lookHint(locked)).toBe("Move the mouse to look.");
    expect(locked.refused).toBe(false);
    const lost = lookAfter(locked, "change", false);
    expect(lookMode(lost)).toBe("drag");
    expect(lookHint(lost)).toMatch(/drag/i);
  });

  it("keeps a refusal in mind until a lock is held again", () => {
    const refused = lookAfter(free, "error", false);
    expect(lookAfter(refused, "change", false).refused).toBe(true);
    expect(lookHint(refused)).not.toBe(lookHint(free));
  });
});

describe("the distance to the stage", () => {
  const square = [at(0, 0), at(40, 0), at(40, 10), at(0, 10)];

  it("is the straight distance to the nearest edge, or to a corner off its end", () => {
    expect(distanceToOutline(at(20, 72), square)).toBeCloseTo(ft(62), 9);
    expect(distanceToOutline(at(-3, -4), square)).toBeCloseTo(ft(5), 9);
    expect(distanceToOutline(at(50, 5), square)).toBeCloseTo(ft(10), 9);
  });

  it("is nothing on the stage itself, whichever way the outline runs", () => {
    expect(distanceToOutline(at(20, 5), square)).toBe(0);
    expect(distanceToOutline(at(20, 5), [...square].reverse())).toBe(0);
    expect(distanceToOutline(at(20, 72), [...square].reverse())).toBeCloseTo(ft(62), 9);
  });

  it("reads in whole feet", () => {
    expect(stageReadout(at(20, 72), square)).toBe("62 ft to the stage");
    expect(stageReadout(at(20, 72.4), square)).toBe("62 ft to the stage");
    expect(stageReadout(at(20, 5), square)).toBe("On the stage");
    expect(stageReadout(at(20, 5), [])).toBe("");
  });
});

/** Checks every triangle's winding agrees with its normal, so it is lit from the side it shows; how many there were. */
function woundAsLit(g: BufferGeometry): number {
  const position = g.getAttribute("position");
  const normal = g.getAttribute("normal");
  const index = g.getIndex();
  const count = index ? index.count : position.count;
  const v = (i: number) => (index ? index.getX(i) : i);
  let triangles = 0;
  for (let t = 0; t < count; t += 3) {
    const [a, b, c] = [v(t), v(t + 1), v(t + 2)];
    const ax = position.getX(b) - position.getX(a);
    const ay = position.getY(b) - position.getY(a);
    const az = position.getZ(b) - position.getZ(a);
    const bx = position.getX(c) - position.getX(a);
    const by = position.getY(c) - position.getY(a);
    const bz = position.getZ(c) - position.getZ(a);
    const w = { x: ay * bz - az * by, y: az * bx - ax * bz, z: ax * by - ay * bx };
    expect(w.x * normal.getX(a) + w.y * normal.getY(a) + w.z * normal.getZ(a)).toBeGreaterThan(0);
    triangles++;
  }
  return triangles;
}

describe("the built stone", () => {
  const floor = terrace();

  it("caps the platform's open edges and gives each flight's top step a front where it meets the platform", () => {
    // The platform's ring runs south, east, north, west.
    expect(edgeKinds(floor, area(floor, "top"))).toEqual(["cap", "nosing", "cap", "nosing"]);
  });

  it("gives every tread a nosing on its front and plain sides, on both flights", () => {
    // East treads: south side, the front (east), north side, the back against the step above.
    for (const id of ["e1", "e2", "e3"]) expect(edgeKinds(floor, area(floor, id))).toEqual(["side", "nosing", "side", "inner"]);
    // West treads: the front is the west edge.
    for (const id of ["w1", "w2", "w3"]) expect(edgeKinds(floor, area(floor, id))).toEqual(["side", "inner", "side", "nosing"]);
  });

  it("winds every face of the courses, tops, caps, nosings and shadow lines toward the light it shows", () => {
    const look = raisedLook(floor, 2, 2);
    for (const g of [look.faces, look.tops, look.trim, look.shade]) {
      expect(g).not.toBeNull();
      expect(woundAsLit(g!)).toBeGreaterThan(0);
    }
  });

  it("keeps the trim within a hand's breadth of the blocks, so the walker's plain blocks still match it", () => {
    const g = raisedLook(floor, 2, 2).trim!;
    g.computeBoundingBox();
    const box = g.boundingBox!;
    expect(box.min.x).toBeGreaterThan(ft(34) - 0.1);
    expect(box.max.x).toBeLessThan(ft(66) + 0.1);
    expect(box.max.y).toBeLessThan(ft(3) + 0.01);
  });
});

const DT = 1 / 60;

/** The walker on the terrace, with its blocks and its railings' colliders and nothing else. */
async function walker(start: { x: number; z: number }) {
  const floor = terrace();
  const physics = createPhysicsWorldState();
  await initPhysicsWorld(physics, { x: 0, y: -9.81, z: 0 });
  const field = createRigidBody(physics, { type: "static", position: { x: 0, y: -0.5, z: 0 } }, { type: "box", size: { x: 200, y: 1, z: 200 }, friction: 0.8 });
  createRigidBody(physics, { type: "static", position: { x: 0, y: 0, z: 0 } }, { type: "trimesh", ...raisedCollider(floor)!, friction: 0.8 });
  // The railings' colliders made as the scene makes them.
  const rails = surroundingColliders(around(), floor);
  for (const box of rails)
    createRigidBody(
      physics,
      { type: "static", position: { x: box.x, y: box.y, z: box.z }, rotation: { x: 0, y: Math.sin(box.rotationY / 2), z: 0, w: Math.cos(box.rotationY / 2) } },
      { type: "box", size: { x: box.w, y: box.h, z: box.t }, friction: 0.2 },
    );
  const centre = BODY.halfHeight + BODY.radius + BODY.offset;
  const player = createPlayerController(physics, { ...BODY, position: { x: start.x, y: floor.heightAt(start) + centre, z: start.z }, autoStepMaxHeight: SITE_SIZES.walkStepHeight });
  player.controller!.enableSnapToGround(0.2);
  const footing = new SiteWalkFooting(physics, player, field!.collider);
  stepPhysics(physics, DT);
  const walk = (seconds: number, way: { x: number; z: number }, speed = 1.4) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      footing.move({ x: way.x * speed * DT, y: 0, z: way.z * speed * DT }, DT, centre, false);
      stepPhysics(physics, DT);
    }
    return player.rigidBody!.translation();
  };
  return { rails, walk };
}

describe("the railings beside the flights", () => {
  it("are walls on both flights", async () => {
    const { rails } = await walker(at(63, 65));
    expect(rails).toHaveLength(2);
  });

  for (const [name, x] of [
    ["east", 63],
    ["west", 37],
  ] as const) {
    it(`stop the walker on the ${name} flight walking off its side`, async () => {
      const { walk } = await walker(at(x, 65));
      const to = walk(3, { x: 0, z: -1 });
      // It walked freely up to the railing, and no further.
      expect(ft(65) - to.z).toBeGreaterThan(ft(3));
      expect(to.z).toBeGreaterThan(ft(60) + BODY.radius * 0.8);
      expect(Math.abs(to.x - ft(x))).toBeLessThan(0.3);
    });
  }
});

describe("how the guests stand", () => {
  it("plays three different idles across the characters", () => {
    expect(GUEST_IDLES).toHaveLength(3);
    expect(new Set([0, 1, 2].map(idleFor)).size).toBe(3);
  });

  it("turns only a few guests, and those toward someone near, the same way every time", () => {
    const figures = Array.from({ length: 120 }, (_, i) => ({ x: (i % 12) * 1.2, z: Math.floor(i / 12) * 1.2, yaw: Math.PI }));
    const facings = guestFacings(figures as never);
    const turned = facings.filter((f, i) => Math.abs(f - figures[i]!.yaw) > 1e-9).length;
    expect(turned).toBeGreaterThan(5);
    expect(turned).toBeLessThan(40);
    expect(guestFacings(figures as never)).toEqual(facings);
  });
});
