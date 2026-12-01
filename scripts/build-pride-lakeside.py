"""Build the Pride scene's lakeside festival stage in Blender (2026-11-25).

Run headless only:
  "C:/Program Files/Blender Foundation/Blender 5.0/blender.exe" -b --factory-startup \
      --python scripts/build-pride-lakeside.py
Then optimise: node scripts/optimize-pride-lakeside-glb.mjs

Replaces Spectrum Commons (scripts/blender-export-rainbow.py), which is left
as it was. The design is Jace's brief of 2026-11-25: a round timber deck at the
water's edge at blue hour, under six lit sails on timber masts, with a
boardwalk to the bank, reeds, bunting, benches and a far shore of trees and
hills.

What is authored here (static): the steps and the landing at the deck end of
the boardwalk (lantern posts, bunting, two benches), the six masts with their
cribs, up-light fixtures and rigging, the six sails, the reed beds, the bank
and its trees and reeds, the far tree line and three hill layers, and
templates the runtime places (key lamp stand and head, rim post, floating
lantern). Nothing is textured. The runtime
(src/lib/shared/3d/environments/worlds/rainbow/) owns what grows with the cast
(the deck itself, its rim and the boardwalk out to the bank), the lights, the
sky, the water, the festoon strings, the camp lights, the wood grain and
confetti, and every motion.

Coordinates are written in Three axes (x right, y up, z towards the opening
camera) through T(); the glTF export turns Blender (x, y, z) into Three
(x, z, -y), so T(x, y, z) is Blender (x, -z, y). The water is at y = 0 and the
deck top at y = 0.45. Keep the numbers in step with pride-lakeside-layout.ts.

How the stage grows (pride-lakeside-layout.ts has the arithmetic):
- PR_Push_* nodes (steps, landing, bunting, the two reed beds in the
  shallows) move straight outwards along their extras pushX/pushZ by as much
  as the rim moves, so they keep their distance from it.
- PR_Mast_* and PR_Sail_* scale about the stage centre, wider by the ratio of
  the mast ring's radius and a little taller, so the masts keep their distance
  from the rim and the canopy still closes behind a larger cast.
- prRole "fixed" and "far" nodes (the bank, its reeds, the far shore) do not
  move and stand clear of a 16 m deck.
Sails carry a float attribute _sway (0 where tied, 1 where free); reeds and
bunting carry the same.
"""

from __future__ import annotations

import math
import random
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils import noise


ROOT = Path(__file__).resolve().parents[1]
BLEND_PATH = ROOT / "blender" / "rainbow" / "pride-lakeside.blend"
RAW_GLB = ROOT / "static" / "models" / "rainbow" / "pride-lakeside_raw.glb"
EXPORT_COLLECTION = "EXPORT_pride_lakeside"

# Keep in step with pride-lakeside-layout.ts.
DECK_R = 4.2
DECK_TOP = 0.45
SAIL_AZ = [-40, -24, -8, 8, 24, 40]
SAIL_RGB = [
    (1.0, 0.12, 0.23),
    (1.0, 0.48, 0.08),
    (1.0, 0.82, 0.12),
    (0.13, 0.76, 0.35),
    (0.16, 0.38, 1.0),
    (0.6, 0.24, 1.0),
]
MAST_R = 14.0
MAST_H = 8.6
BOARDWALK_AZ = 50.0  # degrees from +z (the camera side) towards +x
# The landing at the deck end of the boardwalk: its near edge sits this far
# outside the rim and it moves out with the rim.
LANDING_GAP = 0.78
LANDING_LEN = 2.6
LANDING_W = 3.6
LANDING_TOP = 0.25
SPIT_CENTRE = (-7.0, 2.5)
SPIT_R = 2.6
# The bank is fixed: its nearest point stays clear of a 16 m deck and the
# landing in front of it, and the runtime boardwalk spans whatever is between.
BANK_NEAREST = 21.0
BANK_R = 24.0
BANK_CENTRE = (math.sin(math.radians(BOARDWALK_AZ)) * (BANK_NEAREST + BANK_R),
               math.cos(math.radians(BOARDWALK_AZ)) * (BANK_NEAREST + BANK_R))

RNG = random.Random(20261125)


# ---------------------------------------------------------------- utilities


def T(x: float, y: float, z: float) -> Vector:
    return Vector((x, -z, y))


def az_back(degrees: float) -> tuple[float, float]:
    """Unit (x, z) at an azimuth measured from -z (behind the performer)."""
    r = math.radians(degrees)
    return math.sin(r), -math.cos(r)


def az_front(degrees: float) -> tuple[float, float]:
    """Unit (x, z) at an azimuth measured from +z (the camera side)."""
    r = math.radians(degrees)
    return math.sin(r), math.cos(r)


def clear_scene() -> None:
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for collection in list(bpy.data.collections):
        bpy.data.collections.remove(collection)
    for mesh in list(bpy.data.meshes):
        bpy.data.meshes.remove(mesh)
    for material in list(bpy.data.materials):
        bpy.data.materials.remove(material)


def new_collection(name: str) -> bpy.types.Collection:
    result = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(result)
    return result


def smoothstep(edge0: float, edge1: float, value: float) -> float:
    t = max(0.0, min(1.0, (value - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def fbm(x: float, y: float, seed: float, octaves: int = 3) -> float:
    return noise.fractal(Vector((x, y, seed)), 1.0, 2.0, octaves,
                         noise_basis="PERLIN_NEW")


def material(name, color, roughness, metallic=0.0, emission=None,
             emission_strength=0.0):
    mat = bpy.data.materials.new(name)
    try:
        mat.use_nodes = True
    except AttributeError:
        pass
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    mat.diffuse_color = (*color, 1.0)
    return mat


def euler_matrix(rotation) -> Matrix:
    rx, ry, rz = rotation
    return (Matrix.Rotation(rz, 4, "Z") @ Matrix.Rotation(ry, 4, "Y")
            @ Matrix.Rotation(rx, 4, "X"))


class Builder:
    """Collects parts, each with a material, a vertex tint and a sway weight,
    then makes one object. Every part carries the same two layers so the
    joined mesh exports one colour attribute and one _sway attribute."""

    def __init__(self, name, materials, sway=False):
        self.name = name
        self.materials = materials
        self.sway = sway
        self.bm = bmesh.new()
        self.col = self.bm.loops.layers.color.new("Col")
        self.sw = self.bm.verts.layers.float.new("_sway") if sway else None

    def _merge(self, temp: bmesh.types.BMesh, mat, smooth, tint, sway_fn=None):
        index = self.materials.index(mat)
        tint4 = (*tint, 1.0)
        mapping = {}
        for v in temp.verts:
            nv = self.bm.verts.new(v.co)
            if self.sw is not None:
                nv[self.sw] = sway_fn(v) if sway_fn else 0.0
            mapping[v] = nv
        for f in temp.faces:
            try:
                nf = self.bm.faces.new([mapping[v] for v in f.verts])
            except ValueError:
                continue
            nf.material_index = index
            nf.smooth = smooth
            for loop in nf.loops:
                loop[self.col] = tint4
        temp.free()

    def box(self, size, centre, mat, rotation=(0.0, 0.0, 0.0), bevel=0.0,
            tint=(1.0, 1.0, 1.0), frame: Matrix | None = None):
        """size and centre in Three axes (x, y up, z); rotation is Blender XYZ."""
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=Vector((size[0], size[2], size[1])), verts=bm.verts)
        if bevel > 0:
            bmesh.ops.bevel(bm, geom=list(bm.edges),
                            offset=min(bevel, min(size) * 0.45), segments=1,
                            affect="EDGES")
        matrix = Matrix.Translation(T(*centre)) @ euler_matrix(rotation)
        if frame is not None:
            matrix = frame @ matrix
        bmesh.ops.transform(bm, matrix=matrix, verts=bm.verts)
        self._merge(bm, mat, False, tint)

    def rod(self, a, b, radius, mat, segments=6, tint=(1.0, 1.0, 1.0),
            radius2=None, smooth=True):
        """A round strut between Three points a and b."""
        a, b = T(*a), T(*b)
        d = b - a
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False,
                              segments=segments, radius1=radius,
                              radius2=radius if radius2 is None else radius2,
                              depth=d.length)
        rotation = d.normalized().to_track_quat("Z", "Y").to_matrix().to_4x4()
        bmesh.ops.transform(bm, matrix=Matrix.Translation((a + b) / 2) @ rotation,
                            verts=bm.verts)
        self._merge(bm, mat, smooth, tint)

    def sphere(self, radius, centre, mat, scale=(1.0, 1.0, 1.0), segments=10,
               rings=6, tint=(1.0, 1.0, 1.0), smooth=True, ico=0):
        bm = bmesh.new()
        if ico:
            bmesh.ops.create_icosphere(bm, subdivisions=ico, radius=radius)
        else:
            bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=rings,
                                      radius=radius)
        bmesh.ops.scale(bm, vec=Vector((scale[0], scale[2], scale[1])), verts=bm.verts)
        bmesh.ops.transform(bm, matrix=Matrix.Translation(T(*centre)), verts=bm.verts)
        self._merge(bm, mat, smooth, tint)

    def raw(self, verts, faces, mat, smooth=True, tints=None, sway=None):
        """verts in Three axes. tints/sway are per vertex when given."""
        bm = bmesh.new()
        made = [bm.verts.new(T(*v)) for v in verts]
        for face in faces:
            try:
                bm.faces.new([made[i] for i in face])
            except ValueError:
                pass
        index = self.materials.index(mat)
        lookup = {v: i for i, v in enumerate(made)}
        mapping = {}
        for v in made:
            nv = self.bm.verts.new(v.co)
            if self.sw is not None:
                nv[self.sw] = sway[lookup[v]] if sway else 0.0
            mapping[v] = nv
        for f in bm.faces:
            try:
                nf = self.bm.faces.new([mapping[v] for v in f.verts])
            except ValueError:
                continue
            nf.material_index = index
            nf.smooth = smooth
            for loop, source in zip(nf.loops, f.verts):
                t = tints[lookup[source]] if tints else (1.0, 1.0, 1.0)
                loop[self.col] = (*t, 1.0)
        bm.free()

    def finish(self, target, extras=None):
        mesh = bpy.data.meshes.new(self.name)
        bmesh.ops.remove_doubles(self.bm, verts=self.bm.verts, dist=0.0001)
        self.bm.normal_update()
        self.bm.to_mesh(mesh)
        self.bm.free()
        for mat in self.materials:
            mesh.materials.append(mat)
        if mesh.color_attributes:
            mesh.color_attributes.active_color_index = 0
            mesh.color_attributes.render_color_index = 0
        obj = bpy.data.objects.new(self.name, mesh)
        for key, value in (extras or {}).items():
            obj[key] = value
        target.objects.link(obj)
        return obj


def push_extras(x: float, z: float, role: str = "push") -> dict:
    length = math.hypot(x, z) or 1.0
    return {"prRole": role, "pushX": x / length, "pushZ": z / length}


# ---------------------------------------------------------------- the deck


def build_steps(export, mats):
    """Two shallow steps from the deck down to the landing."""
    dx, dz = az_front(BOARDWALK_AZ)
    yaw = math.atan2(dx, dz)
    b = Builder("PR_Push_Steps", [mats["plank"], mats["rim"]])
    frame = Matrix.Translation(T(dx * DECK_R, 0.0, dz * DECK_R)) @ Matrix.Rotation(yaw, 4, "Z")
    # In this frame Three +z points away from the deck; Blender -y.
    for i, (top, depth) in enumerate([(0.38, 0.34), (0.31, 0.34)]):
        out = 0.08 + depth * (i + 0.5)
        for k in range(3):
            b.box((1.6, 0.04, depth / 3 - 0.008),
                  (0.0, top - 0.02, out - depth / 2 + depth / 6 + k * depth / 3),
                  mats["plank"], bevel=0.004, tint=(0.9, 0.86, 0.8), frame=frame)
        b.box((1.6, top + 0.3, 0.04), (0.0, (top - 0.3) / 2, out + depth / 2 - 0.02),
              mats["rim"], tint=(0.7, 0.68, 0.64), frame=frame)
    for side in (-0.82, 0.82):
        b.box((0.06, 0.72, 0.78), (side, 0.06, 0.45), mats["rim"],
              tint=(0.7, 0.68, 0.64), frame=frame)
    return b.finish(export, push_extras(dx, dz))


def build_landing(export, mats):
    """The landing at the deck end of the boardwalk: planks on piles, two
    benches facing the deck, four lantern posts and the bunting between them.
    It keeps its distance from the rim; the runtime lays the boardwalk from its
    far edge to the bank."""
    dx, dz = az_front(BOARDWALK_AZ)
    yaw = math.atan2(dx, dz)
    b = Builder("PR_Push_Landing", [mats["plank"], mats["rim"], mats["lantern"]])
    near = DECK_R + LANDING_GAP
    frame = Matrix.Translation(T(dx * near, 0.0, dz * near)) @ Matrix.Rotation(yaw, 4, "Z")
    count = int(LANDING_LEN / 0.16)
    for i in range(count):
        z = 0.08 + i * 0.16
        tone = RNG.uniform(0.7, 0.98)
        b.box((LANDING_W + RNG.uniform(-0.03, 0.03), 0.04, 0.145),
              (RNG.uniform(-0.015, 0.015), LANDING_TOP - 0.02, z), mats["plank"],
              rotation=(0.0, RNG.uniform(-0.004, 0.004), RNG.uniform(-0.008, 0.008)),
              bevel=0.004, tint=(tone, tone * 0.97, tone * 0.92), frame=frame)
    for side in (-1.0, 1.0):
        b.box((0.08, 0.16, LANDING_LEN),
              (side * (LANDING_W / 2 - 0.1), LANDING_TOP - 0.12, LANDING_LEN / 2),
              mats["rim"], tint=(0.6, 0.58, 0.55), frame=frame)
        for k in range(3):
            z = 0.15 + k * (LANDING_LEN - 0.3) / 2
            b.box((0.13, 0.9, 0.13), (side * (LANDING_W / 2 - 0.1), -0.3, z), mats["rim"],
                  bevel=0.01, tint=(0.55, 0.52, 0.5), frame=frame)
    # Two low benches at the far end, facing the deck, the walkway between.
    for side in (-1.0, 1.0):
        x = side * 1.05
        z = LANDING_LEN - 0.45
        for plank in (-0.09, 0.09):
            b.box((1.25, 0.045, 0.16), (x, LANDING_TOP + 0.42, z + plank), mats["rim"],
                  bevel=0.008, tint=(0.88, 0.82, 0.74), frame=frame)
        for leg in (-0.5, 0.5):
            b.box((0.1, 0.4, 0.32), (x + leg, LANDING_TOP + 0.2, z), mats["rim"],
                  bevel=0.01, tint=(0.6, 0.57, 0.52), frame=frame)
    # Lantern posts at the four corners, tall enough for the bunting to pass
    # over the walkway.
    tops = []
    corners = [(-1, 0.12), (-1, LANDING_LEN - 0.12), (1, LANDING_LEN - 0.12), (1, 0.12)]
    for sx, z in corners:
        x = sx * (LANDING_W / 2 - 0.06)
        b.box((0.1, 2.6, 0.1), (x, LANDING_TOP + 1.0, z), mats["rim"],
              bevel=0.012, tint=(0.62, 0.6, 0.56), frame=frame)
        b.box((0.26, 0.04, 0.07), (x - sx * 0.1, LANDING_TOP + 2.05, z), mats["rim"],
              tint=(0.5, 0.48, 0.45), frame=frame)
        lantern = frame @ T(x - sx * 0.2, LANDING_TOP + 1.86, z)
        b.sphere(0.14, (lantern.x, lantern.z, -lantern.y), mats["lantern"],
                 scale=(1.0, 1.25, 1.0), segments=12, rings=8)
        tops.append(frame @ T(x, LANDING_TOP + 2.28, z))
    obj = b.finish(export, push_extras(dx, dz))
    build_bunting(export, mats, tops + tops[:1], dx, dz)
    return obj


def catenary(a: Vector, c: Vector, sag: float, steps: int) -> list[Vector]:
    """Points on a hanging curve between Blender points a and c."""
    points = []
    for i in range(steps + 1):
        t = i / steps
        p = a.lerp(c, t)
        p.z -= sag * 4.0 * t * (1.0 - t)
        points.append(p)
    return points


def build_bunting(export, mats, tops, dx, dz):
    """Small triangular flags on a rope between the lantern posts."""
    b = Builder("PR_Push_Bunting", [mats["bunting"], mats["rope"]], sway=True)
    colours = SAIL_RGB
    flag = 0
    for a, c in zip(tops, tops[1:]):
        curve = catenary(a, c, 0.22, 18)
        for p, q in zip(curve, curve[1:]):
            pa = (p.x, p.z, -p.y)
            qa = (q.x, q.z, -q.y)
            b.rod(pa, qa, 0.006, mats["rope"], segments=4, tint=(0.8, 0.78, 0.72))
        along = (c - a)
        span = along.length
        n = max(3, int(span / 0.32))
        for i in range(1, n):
            t = i / n
            p = a.lerp(c, t)
            p.z -= 0.22 * 4.0 * t * (1.0 - t)
            dirv = along.normalized()
            half = 0.1
            left = p - dirv * half
            right = p + dirv * half
            tip = p - Vector((0.0, 0.0, 0.24))
            verts = [(v.x, v.z, -v.y) for v in (left, right, tip)]
            tint = colours[flag % len(colours)]
            flag += 1
            b.raw(verts, [(0, 1, 2)], mats["bunting"], smooth=False,
                  tints=[tint, tint, tint], sway=[0.0, 0.0, 1.0])
    return b.finish(export, push_extras(dx, dz))


# ---------------------------------------------------------------- masts and sails


def sail_corners(index: int):
    az = SAIL_AZ[index]

    def at(degrees, radius, height):
        x, z = az_back(degrees)
        return Vector((x * radius, height, z * radius))

    mast = at(az, MAST_R - 0.25, 8.0)
    tip = at(az, 7.4, 4.0)
    high = index % 2 == 0
    left = at(az - 7.5, 11.0, 5.8 if high else 5.0)
    right = at(az + 7.5, 11.0, 5.0 if high else 5.8)
    return mast, tip, left, right


def build_mast(export, mats, index: int):
    az = SAIL_AZ[index]
    x, z = az_back(az)
    lens = mats[f"lens{index}"]
    b = Builder(f"PR_Mast_{index}", [mats["mast"], mats["rim"], mats["rope"], lens,
                                          mats["fixture"]])
    base = Vector((x * MAST_R, 0.0, z * MAST_R))
    b.rod((base.x, -0.6, base.z), (base.x, MAST_H, base.z), 0.13, mats["mast"],
          segments=10, radius2=0.085, tint=(0.9, 0.88, 0.85))
    b.sphere(0.11, (base.x, MAST_H + 0.04, base.z), mats["rim"], segments=8, rings=5,
             tint=(0.5, 0.48, 0.45))
    # The crib: three courses of logs, crosswise, standing in the water.
    tangent = Vector((-z, 0.0, x))
    radial = Vector((x, 0.0, z))
    for course in range(3):
        along = radial if course % 2 == 0 else tangent
        across = tangent if course % 2 == 0 else radial
        y = -0.05 + course * 0.2
        for side in (-0.42, 0.42):
            c = base + across * side
            a = c - along * 0.62
            d = c + along * 0.62
            b.rod((a.x, y, a.z), (d.x, y, d.z), 0.1, mats["rim"], segments=7,
                  tint=(0.62, 0.58, 0.52))
    b.box((1.1, 0.05, 1.1), (base.x, 0.5, base.z), mats["rim"],
          rotation=(0.0, 0.0, math.atan2(x, -z)), tint=(0.55, 0.52, 0.48))
    # The up-light: a dark can on the crib, aimed at the sail's middle.
    mast_c, tip, left, right = sail_corners(index)
    centre = (mast_c + tip + left + right) / 4
    glow = centre.lerp(mast_c, 0.18)
    light = Vector((x * (MAST_R - 0.6), 0.62, z * (MAST_R - 0.6)))
    aim = (glow - light).normalized()
    back = light - aim * 0.24
    b.rod((back.x, back.y, back.z), (light.x, light.y, light.z), 0.13, mats["fixture"],
          segments=12, tint=(1.0, 1.0, 1.0))
    front = light + aim * 0.012
    b.rod((light.x, light.y, light.z), (front.x, front.y, front.z), 0.11, lens,
          segments=12)
    b.rod((light.x, 0.52, light.z), (back.x, back.y - 0.02, back.z), 0.025,
          mats["fixture"], segments=5)
    # Rigging: halyard to the sail's high corner, back stays, ties at the tip
    # and side corners down to stakes in the water.
    top = Vector((base.x, MAST_H - 0.1, base.z))
    for side in (-1.0, 1.0):
        anchor = base + radial * 3.2 + tangent * side * 2.0
        b.rod((top.x, top.y, top.z), (anchor.x, 0.25, anchor.z), 0.012, mats["rope"],
              segments=4, tint=(0.75, 0.72, 0.66))
        b.rod((anchor.x, -0.5, anchor.z), (anchor.x, 0.32, anchor.z), 0.06, mats["rim"],
              segments=6, tint=(0.55, 0.52, 0.48))
    b.rod((top.x, top.y, top.z), (mast_c.x, mast_c.y, mast_c.z), 0.012, mats["rope"],
          segments=4, tint=(0.75, 0.72, 0.66))
    stake = Vector((x * (MAST_R - 1.3), 0.0, z * (MAST_R - 1.3)))
    b.rod((tip.x, tip.y, tip.z), (stake.x, 0.3, stake.z), 0.011, mats["rope"],
          segments=4, tint=(0.75, 0.72, 0.66))
    b.rod((stake.x, -0.5, stake.z), (stake.x, 0.38, stake.z), 0.05, mats["rim"],
          segments=6, tint=(0.55, 0.52, 0.48))
    for corner in (left, right):
        cx, cz = corner.x, corner.z
        length = math.hypot(cx, cz)
        stake = Vector((cx / length * 12.2, 0.0, cz / length * 12.2))
        b.rod((corner.x, corner.y, corner.z), (stake.x, 0.3, stake.z), 0.011,
              mats["rope"], segments=4, tint=(0.75, 0.72, 0.66))
        b.rod((stake.x, -0.5, stake.z), (stake.x, 0.36, stake.z), 0.05, mats["rim"],
              segments=6, tint=(0.55, 0.52, 0.48))
    return b.finish(export, {"prRole": "mast", "mastIndex": index})


def build_sail(export, mats, index: int):
    mast, tip, left, right = sail_corners(index)
    az = SAIL_AZ[index]
    x, z = az_back(az)
    n = 22
    inset = 0.11
    centroid = (mast + tip + left + right) / 4
    normal = (left - right).cross(tip - mast).normalized()
    if normal.y < 0:
        normal = -normal
    verts, sway, tints = [], [], []
    for j in range(n + 1):
        for i in range(n + 1):
            u, v = i / n, j / n
            # Scalloped edges: pull every edge in towards the middle.
            uu = u + inset * math.sin(math.pi * v) * (1 - 2 * u)
            vv = v + inset * math.sin(math.pi * u) * (1 - 2 * v)
            p = (mast * ((1 - uu) * (1 - vv)) + left * (uu * (1 - vv))
                 + right * ((1 - uu) * vv) + tip * (uu * vv))
            belly = math.sin(math.pi * uu) * math.sin(math.pi * vv)
            # Cloth sags under its own weight and bellies a little in the wind.
            p.y -= 0.32 * belly
            p += normal * 0.18 * belly
            # Soft folds fanning out from the gathered mast corner and the tip.
            radial = math.atan2(vv, uu + 1e-4)
            near_mast = math.exp(-2.6 * (uu + vv))
            near_tip = math.exp(-2.6 * ((1 - uu) + (1 - vv)))
            fold = (0.07 * math.sin(radial * 14.0) * near_mast
                    + 0.05 * math.sin(math.atan2(1 - vv, 1 - uu + 1e-4) * 12.0) * near_tip
                    + 0.018 * math.sin((uu - vv) * 9.0) * belly)
            p += normal * fold
            verts.append((p.x, p.y, p.z))
            sway.append(belly ** 0.7)
            # Shading cues for the runtime cloth: r = distance from the hem
            # (0 at the edge), g = crease (darker in a fold's valley, 1 flat).
            hem = min(1.0, (math.sin(math.pi * uu) * math.sin(math.pi * vv)) ** 0.5 * 1.25)
            crease = 1.0 - 0.55 * max(0.0, -fold / 0.06)
            crease -= 0.35 * math.exp(-((uu - vv) ** 2) / 0.004) * belly
            tints.append((hem, max(0.3, crease), 1.0))
    faces = []
    for j in range(n):
        for i in range(n):
            a = j * (n + 1) + i
            faces.append((a, a + 1, a + n + 2, a + n + 1))
    b = Builder(f"PR_Sail_{index}", [mats[f"sail{index}"]], sway=True)
    b.raw(verts, faces, mats[f"sail{index}"], smooth=True, tints=tints, sway=sway)
    # A hem round the edge, so the cloth has a thickness where it catches light.
    return b.finish(export, {"prRole": "sail", "sailIndex": index})


# ---------------------------------------------------------------- shore


def land_height(px: float, pz: float, cx: float, cz: float, radius: float,
                top: float, seed: float) -> float:
    d = math.hypot(px - cx, pz - cz)
    angle = math.atan2(pz - cz, px - cx)
    edge = radius * (1.0 + 0.08 * fbm(math.cos(angle) * 1.6, math.sin(angle) * 1.6, seed))
    inland = edge - d
    rise = smoothstep(-0.8, 2.4, inland)
    return -0.35 + (top + 0.35) * rise + 0.12 * fbm(px / 5.0, pz / 5.0, seed + 3) * rise


def build_land(export, mats, name, cx, cz, radius, top, seed, rings, sectors,
               extra_radius=0.0):
    b = Builder(name, [mats["land"]])
    verts, faces, tints = [], [], []
    outer = radius + 1.4 + extra_radius
    radii = [outer * (k / rings) ** 0.8 for k in range(1, rings + 1)]
    verts.append((cx, land_height(cx, cz, cx, cz, radius, top, seed), cz))
    tints.append((0.3, 0.34, 0.18))
    for r in radii:
        for s in range(sectors):
            angle = s / sectors * math.tau
            px = cx + math.cos(angle) * r
            pz = cz + math.sin(angle) * r
            y = land_height(px, pz, cx, cz, radius, top, seed)
            verts.append((px, y, pz))
            grass = smoothstep(0.02, 0.22, y)
            mottle = 0.85 + 0.3 * fbm(px / 3.0, pz / 3.0, seed + 7)
            mud = (0.22, 0.17, 0.12)
            green = (0.2 * mottle, 0.27 * mottle, 0.12 * mottle)
            tints.append(tuple(m + (g - m) * grass for m, g in zip(mud, green)))
    for s in range(sectors):
        faces.append((0, 1 + s, 1 + (s + 1) % sectors))
    for k in range(rings - 1):
        for s in range(sectors):
            a = 1 + k * sectors + s
            c = 1 + k * sectors + (s + 1) % sectors
            faces.append((a, a + sectors, c + sectors, c))
    b.raw(verts, faces, mats["land"], smooth=True, tints=tints)
    return b


def build_spit(export, mats):
    cx, cz = SPIT_CENTRE
    b = build_land(export, mats, "PR_Push_Spit", cx, cz, SPIT_R, 0.16, 2.0, 10, 40)
    return b.finish(export, push_extras(cx, cz))


def bank_height(px, pz):
    return land_height(px, pz, BANK_CENTRE[0], BANK_CENTRE[1], BANK_R, 0.42, 5.0)


def build_bank(export, mats):
    """The bank is fixed and stays clear of a 16 m deck."""
    cx, cz = BANK_CENTRE
    b = build_land(export, mats, "PR_Bank", cx, cz, BANK_R, 0.42, 5.0, 26, 96,
                   extra_radius=2.5)
    b.materials += [mats["foliage"], mats["trunk"]]
    for k in range(14):
        angle = math.radians(-160 + k * 23 + RNG.uniform(-6, 6))
        r = BANK_R - RNG.uniform(4.0, 16.0)
        px, pz = cx + math.cos(angle) * r, cz + math.sin(angle) * r
        if math.hypot(px, pz) < BANK_NEAREST + 3.0:
            continue
        y = bank_height(px, pz)
        h = RNG.uniform(6.0, 10.0)
        b.rod((px, y - 0.2, pz), (px, y + h * 0.55, pz), 0.22, mats["trunk"],
              segments=6, radius2=0.12, tint=(0.4, 0.36, 0.32))
        for blob in range(5):
            ox, oz = RNG.uniform(-1.6, 1.6), RNG.uniform(-1.6, 1.6)
            oy = h * RNG.uniform(0.55, 0.95)
            r2 = RNG.uniform(1.4, 2.4)
            shade = RNG.uniform(0.7, 1.0)
            b.sphere(r2, (px + ox, y + oy, pz + oz), mats["foliage"],
                     scale=(1.0, 0.8, 1.0), ico=1, tint=(shade, shade, shade))
    return b.finish(export, {"prRole": "fixed"})


def reed_bed(b, mats, centre, radius, count, height, lean_seed, avoid=None):
    for _ in range(count):
        angle = RNG.uniform(0, math.tau)
        r = radius * math.sqrt(RNG.random())
        px = centre[0] + math.cos(angle) * r
        pz = centre[1] + math.sin(angle) * r
        if avoid and avoid(px, pz):
            continue
        h = height * RNG.uniform(0.55, 1.15)
        w = RNG.uniform(0.012, 0.022)
        yaw = RNG.uniform(0, math.tau)
        lean = RNG.uniform(-0.25, 0.25) + 0.12 * fbm(px, pz, lean_seed)
        ux, uz = math.cos(yaw), math.sin(yaw)
        segs = 4
        verts, sway, tints = [], [], []
        for s in range(segs + 1):
            t = s / segs
            bend = lean * t * t
            cxp = px + ux * bend
            czp = pz + uz * bend
            y = -0.25 + h * t
            half = w * (1.0 - 0.85 * t)
            verts.append((cxp - uz * half, y, czp + ux * half))
            verts.append((cxp + uz * half, y, czp - ux * half))
            colour = (0.42 + 0.35 * t, 0.42 + 0.2 * t, 0.2 + 0.08 * t)
            tints += [colour, colour]
            sway += [t * t, t * t]
        faces = [(2 * s, 2 * s + 1, 2 * s + 3, 2 * s + 2) for s in range(segs)]
        b.raw(verts, faces, mats["reed"], smooth=True, tints=tints, sway=sway)
        if RNG.random() < 0.18:  # a seed head
            top = verts[-1]
            b.raw([(top[0], top[1] - 0.18, top[2]), (top[0] + 0.02, top[1] - 0.05, top[2]),
                   (top[0], top[1] + 0.02, top[2]), (top[0] - 0.02, top[1] - 0.05, top[2])],
                  [(0, 1, 2, 3)], mats["reed"], smooth=False,
                  tints=[(0.3, 0.2, 0.12)] * 4, sway=[1.0] * 4)


def build_reeds(export, mats):
    """Two reed beds in the shallows keep their distance from the rim and move
    out with it; the bank's own reeds are fixed with the bank."""
    deck_clear = lambda px, pz: math.hypot(px, pz) < DECK_R + 0.6  # noqa: E731
    left = Builder("PR_Push_ReedsLeft", [mats["reed"]], sway=True)
    for centre, radius, count, height in [
        ((-7.6, 3.4), 2.4, 520, 1.7),
        ((-8.2, 0.2), 2.0, 420, 1.9),
        ((-6.2, 5.6), 1.6, 220, 1.4),
    ]:
        reed_bed(left, mats, centre, radius, count, height, 1.0, deck_clear)
    left_obj = left.finish(export, push_extras(-7.0, 2.5))
    back = Builder("PR_Push_ReedsBack", [mats["reed"]], sway=True)
    for centre, radius, count, height in [
        ((-6.6, -4.4), 1.5, 260, 1.6),
        ((-7.8, -2.6), 1.3, 200, 1.5),
    ]:
        reed_bed(back, mats, centre, radius, count, height, 3.0, deck_clear)
    back_obj = back.finish(export, push_extras(-7.0, -3.6))
    shore = Builder("PR_ShoreReeds", [mats["reed"]], sway=True)
    dx, dz = az_front(BOARDWALK_AZ)
    land = Vector((dx * BANK_NEAREST, 0.0, dz * BANK_NEAREST))
    side = Vector((-dz, 0.0, dx))
    out_dir = Vector((dx, 0.0, dz))
    for offset, out, radius, count in [(-3.2, 0.4, 2.0, 340), (3.4, 0.6, 2.2, 360),
                                       (-7.0, 1.4, 1.8, 220), (7.4, 1.6, 1.8, 220)]:
        c = land + side * offset + out_dir * out
        reed_bed(shore, mats, (c.x, c.z), radius, count, 1.7, 2.0,
                 lambda px, pz: abs(px * dz - pz * dx) < 1.0 or math.hypot(px, pz) < 16.6)
    shore_obj = shore.finish(export, {"prRole": "fixed"})
    return left_obj, back_obj, shore_obj


# ---------------------------------------------------------------- far shore


def build_tree_line(export, mats):
    """A dark, soft tree line: overlapping round crowns, no spires."""
    b = Builder("PR_TreeLine", [mats["far"]])
    verts, faces, tints = [], [], []
    trees = []
    az = -181.0
    while az < 181.0:
        az += RNG.uniform(0.9, 1.8)
        trees.append((az, RNG.uniform(0.55, 1.1), RNG.uniform(2.0, 4.6)))
    columns = 0
    for k in range(0, 1441):
        az = -180 + k * 0.25
        x, z = az_back(az)
        dist = 92 + 6 * fbm(az / 25.0, 0.0, 11.0)
        crown = 3.2 + 0.8 * fbm(az / 14.0, 1.0, 12.0)
        for t_az, width, height in trees:
            d = (az - t_az) / width
            if abs(d) < 3.0:
                # A rounded crown: a half-ellipse profile, not a peak.
                crown = max(crown, 3.6 + height * math.sqrt(max(0.0, 1.0 - (d / 1.6) ** 2)))
        verts.append((x * dist, -1.0, z * dist))
        verts.append((x * dist, crown, z * dist))
        tints += [(0.0, 0.0, 0.0), (0.0, 1.0, 0.0)]
        columns += 1
    for k in range(columns - 1):
        a = 2 * k
        faces.append((a, a + 2, a + 3, a + 1))
    b.raw(verts, faces, mats["far"], smooth=True, tints=tints)
    return b.finish(export, {"prRole": "far", "prLayer": 0})


def build_hills(export, mats):
    """Two or three layers of low, rounded hills, each further and hazier."""
    objs = []
    for layer, (dist, height, seed, span) in enumerate([
        (150.0, 9.0, 21.0, 230.0),
        (215.0, 15.0, 22.0, 250.0),
        (300.0, 22.0, 23.0, 270.0),
    ]):
        b = Builder(f"PR_Hills_{layer}", [mats["far"]])
        verts, faces, tints = [], [], []
        cols = 360
        rows = 5
        for k in range(cols + 1):
            az = -span / 2 + span * k / cols
            x, z = az_back(az)
            # Broad swells only: two long waves and a slow noise, so the
            # skyline is a run of soft domes rather than a row of spikes.
            swell = (0.5 + 0.5 * math.sin(math.radians(az * 2.3 + seed * 40.0))) ** 1.5
            swell2 = (0.5 + 0.5 * math.sin(math.radians(az * 4.1 + seed * 17.0))) ** 2
            ridge = height * (0.35 + 0.4 * swell + 0.2 * swell2
                              + 0.12 * fbm(az / 60.0, layer * 3.0, seed))
            ridge *= smoothstep(-span / 2, -span / 2 + 30, az) * (1 - smoothstep(span / 2 - 30, span / 2, az)) * 0.7 + 0.3
            for r in range(rows + 1):
                t = r / rows
                d = dist + t * height * 2.0
                # A rounded shoulder up to the crest.
                y = -2.0 + (ridge + 2.0) * math.sin(t * math.pi / 2)
                verts.append((x * d, y, z * d))
                tints.append((0.0, t, 0.0))
        for k in range(cols):
            for r in range(rows):
                a = k * (rows + 1) + r
                c = (k + 1) * (rows + 1) + r
                faces.append((a, c, c + 1, a + 1))
        b.raw(verts, faces, mats["far"], smooth=True, tints=tints)
        objs.append(b.finish(export, {"prRole": "far", "prLayer": layer + 1}))
    return objs


# ---------------------------------------------------------------- templates


def build_templates(export, mats):
    # Key lamp stand: tripod and pole, base at the origin, pole to the yoke.
    stand = Builder("PR_TPL_KeyLampStand", [mats["fixture"], mats["rim"]])
    for k in range(3):
        angle = k / 3 * math.tau + 0.4
        foot = (math.cos(angle) * 0.42, 0.0, math.sin(angle) * 0.42)
        stand.rod(foot, (0.0, 0.85, 0.0), 0.016, mats["fixture"], segments=5)
    stand.rod((0.0, 0.6, 0.0), (0.0, 2.08, 0.0), 0.022, mats["fixture"], segments=8)
    stand.box((0.06, 0.08, 0.06), (0.0, 2.1, 0.0), mats["fixture"], bevel=0.01)
    stand.finish(export, {"prRole": "template"})
    # Key lamp head: a can with a warm lens, facing +z, pivot at its middle.
    head = Builder("PR_TPL_KeyLampHead", [mats["fixture"], mats["lamp"]])
    head.rod((0.0, 0.0, -0.17), (0.0, 0.0, 0.1), 0.115, mats["fixture"], segments=16,
             radius2=0.13)
    head.rod((0.0, 0.0, 0.1), (0.0, 0.0, 0.112), 0.108, mats["lamp"], segments=16)
    for side in (-1.0, 1.0):  # barn doors
        head.box((0.012, 0.24, 0.12), (side * 0.15, 0.0, 0.16), mats["fixture"],
                 rotation=(0.0, 0.0, 0.0))
    head.box((0.32, 0.03, 0.03), (0.0, -0.15, 0.0), mats["fixture"])
    head.finish(export, {"prRole": "template"})
    # Rim post for the low festoon round the deck.
    post = Builder("PR_TPL_RimPost", [mats["rim"]])
    post.box((0.075, 1.12, 0.075), (0.0, 0.52, 0.0), mats["rim"], bevel=0.01,
             tint=(0.68, 0.64, 0.6))
    post.box((0.11, 0.035, 0.11), (0.0, 1.1, 0.0), mats["rim"], bevel=0.008,
             tint=(0.55, 0.52, 0.48))
    post.finish(export, {"prRole": "template"})
    # Floating lantern: a little raft and a paper shade.
    lantern = Builder("PR_TPL_FloatLantern", [mats["rim"], mats["lantern"]])
    lantern.box((0.3, 0.05, 0.3), (0.0, 0.02, 0.0), mats["rim"], bevel=0.01,
                tint=(0.6, 0.55, 0.5))
    lantern.rod((0.0, 0.05, 0.0), (0.0, 0.32, 0.0), 0.1, mats["lantern"], segments=10,
                radius2=0.085)
    lantern.finish(export, {"prRole": "template"})


# ---------------------------------------------------------------- main


def export_glb(collection) -> None:
    bpy.ops.object.select_all(action="DESELECT")
    selected = [obj for obj in collection.objects if obj.type == "MESH"]
    for obj in selected:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = selected[0]
    RAW_GLB.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(RAW_GLB),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
        export_texcoords=False,
        export_normals=True,
        export_tangents=False,
        export_vertex_color="ACTIVE",
        export_all_vertex_colors=False,
        export_attributes=True,
        export_extras=True,
        export_cameras=False,
        export_lights=False,
    )
    print(f"PRIDE_LAKESIDE_RAW={RAW_GLB}")


def main() -> None:
    clear_scene()
    export = new_collection(EXPORT_COLLECTION)
    mats = {
        "plank": material("PR_DeckWood", (0.66, 0.45, 0.29), 0.78),
        "rim": material("PR_Timber", (0.46, 0.33, 0.23), 0.82),
        "mast": material("PR_Mast", (0.5, 0.38, 0.27), 0.7),
        "rope": material("PR_Rope", (0.62, 0.57, 0.48), 0.9),
        "fixture": material("PR_Fixture", (0.05, 0.05, 0.055), 0.45, metallic=0.6),
        "lamp": material("PR_KeyLampLens", (1.0, 0.85, 0.62), 0.2,
                         emission=(1.0, 0.82, 0.58), emission_strength=6.0),
        "lantern": material("PR_PaperLantern", (1.0, 0.72, 0.42), 0.6,
                            emission=(1.0, 0.62, 0.3), emission_strength=1.6),
        "bunting": material("PR_Bunting", (1.0, 1.0, 1.0), 0.8),
        "land": material("PR_Land", (1.0, 1.0, 1.0), 0.95),
        "reed": material("PR_Reed", (0.62, 0.58, 0.4), 0.85),
        "foliage": material("PR_Foliage", (0.05, 0.075, 0.055), 0.95),
        "trunk": material("PR_Trunk", (0.12, 0.09, 0.07), 0.95),
        "far": material("PR_FarShore", (0.03, 0.04, 0.06), 1.0),
    }
    for index, rgb in enumerate(SAIL_RGB):
        mats[f"sail{index}"] = material(f"PR_Sail_{index}", rgb, 0.7)
        mats[f"lens{index}"] = material(f"PR_UpLight_{index}", rgb, 0.2,
                                        emission=rgb, emission_strength=8.0)
    build_steps(export, mats)
    build_landing(export, mats)
    for index in range(6):
        build_mast(export, mats, index)
        build_sail(export, mats, index)
    build_spit(export, mats)
    build_bank(export, mats)
    build_reeds(export, mats)
    build_tree_line(export, mats)
    build_hills(export, mats)
    build_templates(export, mats)
    BLEND_PATH.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH))
    export_glb(export)


if __name__ == "__main__":
    main()
