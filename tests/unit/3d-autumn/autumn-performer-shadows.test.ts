import { Matrix4, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { createAutumnPerformerShadows } from "#lib/shared/3d/environments/worlds/autumn/autumn-performer-shadows";
import { autumnSunDirection } from "#lib/shared/3d/environments/worlds/autumn/autumn-sun";

function instances(shadows: ReturnType<typeof createAutumnPerformerShadows>) {
  const mesh = shadows.object;
  const matrix = new Matrix4();
  const result: { position: Vector3; along: Vector3 }[] = [];
  for (let index = 0; index < mesh.count; index += 1) {
    mesh.getMatrixAt(index, matrix);
    const position = new Vector3();
    const rotation = new Quaternion();
    matrix.decompose(position, rotation, new Vector3());
    result.push({
      position,
      along: new Vector3(0, 0, 1).applyQuaternion(rotation),
    });
  }
  return result;
}

describe("Autumn performer shadows", () => {
  const sun = autumnSunDirection();
  const away = new Vector3(-sun.x, 0, -sun.z).normalize();

  it("lays one shadow at each performer's feet, running away from the sun", () => {
    const shadows = createAutumnPerformerShadows({
      sunDirection: sun,
      performers: [
        { x: 0, z: 0 },
        { x: 1.5, z: -1.5 },
      ],
    });
    const laid = instances(shadows);
    expect(laid).toHaveLength(2);
    expect(laid[1]!.position.x).toBeCloseTo(1.5, 6);
    expect(laid[1]!.position.z).toBeCloseTo(-1.5, 6);
    for (const { position, along } of laid) {
      expect(position.y).toBeGreaterThan(0.035);
      expect(position.y).toBeLessThan(0.05);
      expect(along.dot(away)).toBeCloseTo(1, 6);
    }
    shadows.dispose();
  });

  it("follows the cast as it grows past its first size and shrinks back", () => {
    const shadows = createAutumnPerformerShadows({
      sunDirection: sun,
      performers: [{ x: 0, z: 0 }],
    });
    const ring = Array.from({ length: 12 }, (_, index) => ({
      x: Math.sin(index) * 7,
      z: Math.cos(index) * 7,
    }));
    shadows.setPerformers(ring);
    const laid = instances(shadows);
    expect(laid).toHaveLength(12);
    expect(laid[11]!.position.x).toBeCloseTo(ring[11]!.x, 6);
    shadows.setPerformers([]);
    expect(shadows.object.count).toBe(0);
    shadows.dispose();
  });
});
