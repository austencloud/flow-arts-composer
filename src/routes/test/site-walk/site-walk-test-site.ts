/** For tests: the site's own ground and raised blocks, with the walker's body on them. */
import { createPhysicsWorldState, createRigidBody, initPhysicsWorld, stepPhysics } from "#lib/shared/3d/physics/rapier-world.js";
import { createPlayerController } from "#lib/shared/3d/physics/player-controller.js";
import type { RaisedArea, SiteFloor } from "./site-walk-floor";
import { BODY, SiteWalkFooting } from "./site-walk-footing";
import { SITE_SIZES } from "./site-walk-plan";
import { raisedCollider } from "./site-walk-raised";

export const DT = 1 / 60;
export const STAND = BODY.halfHeight;
export const centreOf = (halfHeight: number) => halfHeight + BODY.radius + BODY.offset;

export const block = (x0: number, x1: number, height: number, z0 = -6, z1 = 6): RaisedArea => ({
  id: `${x0}`,
  height,
  guests: false,
  points: [
    { x: x0, z: z0 },
    { x: x1, z: z0 },
    { x: x1, z: z1 },
    { x: x0, z: z1 },
  ],
});

/** Six treads up from x = 1 toward +x, the top one a platform. */
export const COUNT = 6;
export const stair = (rise: number, tread: number) => Array.from({ length: COUNT }, (_, k) => block(1 + k * tread, k === COUNT - 1 ? 30 : 1 + (k + 1) * tread, rise * (k + 1)));

/** A body on the site's ground and raised blocks, on a slope or under a roof. */
export async function testSite(raised: RaisedArea[], { at = { x: 0, y: 0, z: 0 }, halfHeight = STAND as number, roof = null as number | null, ramp = null as number | null } = {}) {
  const physics = createPhysicsWorldState();
  await initPhysicsWorld(physics, { x: 0, y: -9.81, z: 0 });
  const field = createRigidBody(physics, { type: "static", position: { x: 0, y: -0.5, z: 0 } }, { type: "box", size: { x: 200, y: 1, z: 200 }, friction: 0.8 });
  const blocks = raisedCollider({ raised, groundAt: () => 0 } as unknown as SiteFloor);
  if (blocks) createRigidBody(physics, { type: "static", position: { x: 0, y: 0, z: 0 } }, { type: "trimesh", ...blocks, friction: 0.8 });
  if (roof !== null) createRigidBody(physics, { type: "static", position: { x: 0, y: roof + 0.1, z: 0 } }, { type: "box", size: { x: 200, y: 0.2, z: 200 }, friction: 0.8 });
  if (ramp !== null) {
    const turn = Math.atan(ramp) / 2;
    createRigidBody(physics, { type: "static", position: { x: 1 + 10 + (ramp * 0.5) / Math.hypot(1, ramp), y: 10 * ramp - 0.5 / Math.hypot(1, ramp), z: 0 }, rotation: { x: 0, y: 0, z: Math.sin(turn), w: Math.cos(turn) } }, { type: "box", size: { x: 20 * Math.hypot(1, ramp), y: 1, z: 12 }, friction: 0.8 });
  }
  const centre = centreOf(halfHeight);
  const player = createPlayerController(physics, { ...BODY, halfHeight, position: { x: at.x, y: at.y + centre, z: at.z }, autoStepMaxHeight: SITE_SIZES.walkStepHeight });
  player.controller!.enableSnapToGround(0.2);
  const footing = new SiteWalkFooting(physics, player, field!.collider);
  stepPhysics(physics, DT);
  const feet = () => {
    const p = player.rigidBody!.translation();
    return { x: p.x, y: p.y - centre, z: p.z };
  };
  return { physics, player, footing, centre, feet, step: () => stepPhysics(physics, DT) };
}
