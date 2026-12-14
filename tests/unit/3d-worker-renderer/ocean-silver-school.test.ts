import { describe, expect, it } from "vitest";
import { Vector2, Vector3 } from "three";
import {
  createOceanSilverSchool,
  OCEAN_SCHOOL_CORRIDOR,
} from "#lib/shared/3d/environments/worlds/ocean/ocean-silver-school.js";

/**
 * The school is placed in its vertex shader, so a broken frame here shows
 * as fish swimming through the camera or a school stuck behind the viewer,
 * which a still picture from one angle can miss.
 */
function uniformsOf(school: ReturnType<typeof createOceanSilverSchool>) {
  return (school.object.material as unknown as { uniforms: Record<string, { value: unknown }> })
    .uniforms;
}

describe("the silver school", () => {
  it("loops on the far side of the performer from the camera, with the corridor on the sight line", () => {
    const school = createOceanSilverSchool({ count: 150, sunDirection: new Vector3(0, 1, 0), random: () => 0.5 });
    const performer = new Vector3(0, 0, 0);
    const camera = new Vector3(0, 4.5, 19);
    school.update(1 / 60, 1, camera, performer);
    const uniforms = uniformsOf(school);
    const centre = uniforms.uLoopCentre!.value as Vector3;
    expect(centre.z).toBeLessThan(-10);
    expect(Math.abs(centre.x)).toBeLessThan(1e-6);
    expect((uniforms.uLoopDepth!.value as Vector2).y).toBeLessThan(-0.99);
    expect(uniforms.uCorridorA!.value).toEqual(camera);
    expect((uniforms.uCorridorB!.value as Vector3).y).toBeCloseTo(1.2);
    expect(uniforms.uCorridor!.value).toBe(OCEAN_SCHOOL_CORRIDOR);
    expect(school.object.count).toBe(150);
  });

  it("turns after an orbiting camera without jumping, and holds still under reduced motion", () => {
    const school = createOceanSilverSchool({ count: 80, sunDirection: new Vector3(0, 1, 0) });
    const uniforms = uniformsOf(school);
    const performer = new Vector3();
    school.update(1 / 60, 1, new Vector3(0, 4.5, 19), performer);
    // The camera swings to the performer's right: the loop follows over seconds.
    const side = new Vector3(19, 4.5, 0);
    school.update(1 / 60, 1, side, performer);
    const afterOneFrame = (uniforms.uLoopCentre!.value as Vector3).clone();
    expect(afterOneFrame.z).toBeLessThan(-10);
    for (let i = 0; i < 600; i += 1) school.update(1 / 60, 1, side, performer);
    const settled = uniforms.uLoopCentre!.value as Vector3;
    expect(settled.x).toBeLessThan(-10);
    const time = uniforms.uTime!.value as number;
    school.update(1, 0, side, performer);
    expect(uniforms.uTime!.value).toBe(time);
  });
});
