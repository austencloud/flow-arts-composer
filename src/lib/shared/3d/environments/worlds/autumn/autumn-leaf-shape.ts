import { Shape, ShapeGeometry, type BufferGeometry } from "three";

/**
 * One real leaf outline (a lobed oak leaf with its stalk), about 9 cm long,
 * lying in the XY plane with the stalk at the origin. Shared by the leaves on
 * the floor and the leaves falling through the light.
 */
export function createAutumnLeafGeometry(length = 0.09): BufferGeometry {
  const shape = new Shape();
  const lobes = 4;
  const half: [number, number][] = [];
  for (let i = 0; i <= lobes * 2; i += 1) {
    const t = i / (lobes * 2);
    const y = 0.12 + t * 0.88;
    const envelope = Math.sin(Math.PI * Math.min(1, t * 1.08)) * 0.36 + 0.02;
    const lobe = i % 2 === 1 ? 1 : 0.58;
    half.push([envelope * lobe, y]);
  }
  shape.moveTo(0.012, 0);
  shape.lineTo(0.012, 0.12);
  for (const [x, y] of half) shape.lineTo(x, y);
  for (let i = half.length - 1; i >= 0; i -= 1) {
    const [x, y] = half[i]!;
    shape.lineTo(-x, y);
  }
  shape.lineTo(-0.012, 0.12);
  shape.lineTo(-0.012, 0);
  const geometry = new ShapeGeometry(shape, 2);
  geometry.scale(length, length, length);
  geometry.computeVertexNormals();
  return geometry;
}
