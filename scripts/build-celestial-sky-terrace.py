"""Build the Celestial scene's sky terrace in Blender (lift, 2026-12-02).

Run headless only:
  "C:/Program Files/Blender Foundation/Blender 5.0/blender.exe" -b --factory-startup \
      --python scripts/build-celestial-sky-terrace.py
Then optimise: node scripts/optimize-celestial-sky-terrace.mjs

History: the scene has had five authored passes before this one (Seraphic
Vault feather ribs, Sunward Gardens, Dawn Observatory, the olive Cloudbreak
slice and the Sky Citadel, see the headers of build-celestial-*.py). The last
one, sky-citadel.glb (14.8 MB), stood the performer on a flat beige court in
front of a flat beige palace with no light, no edge and no drop. This pass does
not reuse any of it. It is a marble observatory terrace above a sea of cloud a
few minutes after sunrise (Jace's design, 2026-12-02).

What is authored here (static, fixed, all beyond a 16 m stage radius): the
palace across the gap behind the terrace, and the far spires that rise out of
the cloud at three distances. Templates the runtime places round the terrace
rim as the stage grows: a balustrade run, a brazier post, and the armillary
on its bastion. The brass star compass inlaid at the centre is authored once
at a fixed size. Mount points (empties) tell the runtime where the palace's
pennants fly and where its arch lamps hang.

Nothing here carries a texture or UVs. Stone courses, marble veining, brass,
gold, the floor, the cloud sea and the sky are shaded at runtime
(src/lib/shared/3d/environments/worlds/celestial/), from one sun direction.

Everything below is written in Three.js coordinates (x right, y up, z toward
the default camera). The builder turns them into Blender's Z-up frame at the
end, Blender (x, -z, y), and the glTF export turns them back.
"""

from __future__ import annotations

import json
import math
import random
import sys
from pathlib import Path

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
BLEND_PATH = ROOT / "blender" / "celestial" / "sky-terrace.blend"
RAW_GLB = ROOT / "static" / "models" / "celestial" / "sky-terrace_raw.glb"
MANIFEST = ROOT / "static" / "models" / "celestial" / "sky-terrace-manifest.json"
EXPORT_COLLECTION = "EXPORT_sky_terrace"

# Keep in step with celestial-terrace-layout.ts.
FLOOR_TOP = 0.225
# The palace stands down-slope and left of straight ahead, so the eye crosses
# a band of lit cloud before its podium and the sun side stays open.
PALACE_X = -13.0
PALACE_FRONT_Z = -42.0
PALACE_GROUND = -6.0
BALUSTRADE_RUN = 2.2
BALUSTRADE_HEIGHT = 0.86
PARAPET_HEIGHT = 0.5
BRAZIER_BOWL_TOP = 1.24
ARMILLARY_CENTRE_Y = 2.9

RNG = random.Random(20261202)


# ---------------------------------------------------------------- geometry


def newell(points: list[Vector]) -> Vector:
    n = Vector((0.0, 0.0, 0.0))
    for i, a in enumerate(points):
        b = points[(i + 1) % len(points)]
        n.x += (a.y - b.y) * (a.z + b.z)
        n.y += (a.z - b.z) * (a.x + b.x)
        n.z += (a.x - b.x) * (a.y + b.y)
    return n


class Part:
    """Vertices and faces for one exported object, in Three coordinates."""

    def __init__(self, name: str, materials: list[bpy.types.Material]):
        self.name = name
        self.materials = list(materials)
        self.verts: list[Vector] = []
        self.faces: list[tuple[int, ...]] = []
        self.face_mats: list[int] = []

    def slot(self, mat) -> int:
        if mat not in self.materials:
            self.materials.append(mat)
        return self.materials.index(mat)

    def add_verts(self, points) -> int:
        base = len(self.verts)
        self.verts.extend(Vector(p) for p in points)
        return base

    def face(self, idx, mat, outward=None) -> None:
        idx = tuple(idx)
        if outward is not None:
            n = newell([self.verts[i] for i in idx])
            if n.dot(Vector(outward)) < 0:
                idx = tuple(reversed(idx))
        self.faces.append(idx)
        self.face_mats.append(self.slot(mat))

    # -- primitives ---------------------------------------------------------

    def box(self, size, centre, mat, yaw=0.0) -> None:
        sx, sy, sz = (s / 2 for s in size)
        cx, cy, cz = centre
        c, s = math.cos(yaw), math.sin(yaw)

        def p(x, y, z):
            # Rotation about +Y by yaw.
            return (cx + x * c + z * s, cy + y, cz - x * s + z * c)

        base = self.add_verts(
            [p(x, y, z) for x in (-sx, sx) for y in (-sy, sy) for z in (-sz, sz)]
        )
        centre_v = Vector(centre)
        quads = [
            (0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1),
            (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3),
        ]
        for q in quads:
            idx = [base + i for i in q]
            mid = sum((self.verts[i] for i in idx), Vector()) / 4
            self.face(idx, mat, mid - centre_v)

    def lathe(self, profile, centre, mat, segments=16, cap_top=True, cap_bottom=True) -> None:
        """Revolve (radius, height) pairs, listed bottom to top, about +Y."""
        cx, cy, cz = centre
        rings = []
        for r, y in profile:
            ring = []
            for k in range(segments):
                a = k / segments * math.tau
                ring.append((cx + math.cos(a) * r, cy + y, cz + math.sin(a) * r))
            rings.append(self.add_verts(ring))
        for i in range(len(profile) - 1):
            (r0, y0), (r1, y1) = profile[i], profile[i + 1]
            nr, ny = (y1 - y0), -(r1 - r0)
            for k in range(segments):
                n = (k + 1) % segments
                a = (k + 0.5) / segments * math.tau
                outward = (nr * math.cos(a), ny, nr * math.sin(a))
                self.face((rings[i] + k, rings[i] + n, rings[i + 1] + n, rings[i + 1] + k), mat, outward)
        if cap_bottom and profile[0][0] > 1e-4:
            self.face([rings[0] + k for k in range(segments)], mat, (0, -1, 0))
        if cap_top and profile[-1][0] > 1e-4:
            self.face([rings[-1] + k for k in range(segments)], mat, (0, 1, 0))

    def cylinder(self, radius, height, base, mat, segments=16, top_radius=None) -> None:
        tr = radius if top_radius is None else top_radius
        self.lathe([(radius, 0.0), (tr, height)], base, mat, segments)

    def dome(self, radius, centre, mat, rings=10, segments=24, stretch=1.0, point=0.0) -> None:
        """A hemisphere on +Y, optionally stretched up and drawn to a point."""
        profile = []
        for i in range(rings + 1):
            t = i / rings * (math.pi / 2)
            r = math.cos(t) * radius
            y = math.sin(t) * radius * stretch + point * (i / rings) ** 3
            profile.append((max(r, 0.0), y))
        self.lathe(profile, centre, mat, segments, cap_top=False)

    def prism(self, outline, z_front, depth, mat, x_offset=0.0, y_offset=0.0) -> None:
        """A wall-plane polygon (x, y) extruded from z_front back by depth."""
        pts = list(outline)
        area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(pts, pts[1:] + pts[:1]))
        if area < 0:
            pts.reverse()
        n = len(pts)
        front = self.add_verts([(x + x_offset, y + y_offset, z_front) for x, y in pts])
        back = self.add_verts([(x + x_offset, y + y_offset, z_front - depth) for x, y in pts])
        self.face([front + i for i in range(n)], mat, (0, 0, 1))
        self.face([back + i for i in range(n)], mat, (0, 0, -1))
        for i in range(n):
            j = (i + 1) % n
            du, dv = pts[j][0] - pts[i][0], pts[j][1] - pts[i][1]
            self.face((front + i, front + j, back + j, back + i), mat, (dv, -du, 0))

    def torus(self, major, minor, centre, axis_matrix, mat, segments=48, sides=8) -> None:
        """A ring whose axis is the matrix's local Y (a 3x3 rotation)."""
        c = Vector(centre)
        rings = []
        for i in range(segments):
            a = i / segments * math.tau
            ring = []
            for j in range(sides):
                b = j / sides * math.tau
                local = Vector((
                    (major + minor * math.cos(b)) * math.cos(a),
                    minor * math.sin(b),
                    (major + minor * math.cos(b)) * math.sin(a),
                ))
                ring.append(c + axis_matrix @ local)
            rings.append(self.add_verts(ring))
        for i in range(segments):
            ni = (i + 1) % segments
            a = (i + 0.5) / segments * math.tau
            for j in range(sides):
                nj = (j + 1) % sides
                b = (j + 0.5) / sides * math.tau
                tube = c + axis_matrix @ Vector((major * math.cos(a), 0, major * math.sin(a)))
                mid = (self.verts[rings[i] + j] + self.verts[rings[ni] + nj]) / 2
                self.face((rings[i] + j, rings[ni] + j, rings[ni] + nj, rings[i] + nj), mat, mid - tube)

    def raw(self, points, faces, mat, inside=None) -> None:
        base = self.add_verts(points)
        for f in faces:
            idx = [base + i for i in f]
            out = None
            if inside is not None:
                mid = sum((self.verts[i] for i in idx), Vector()) / len(idx)
                out = mid - Vector(inside)
            self.face(idx, mat, out)

    def finish(self, collection, parent=None, location=(0.0, 0.0, 0.0)) -> bpy.types.Object:
        mesh = bpy.data.meshes.new(self.name)
        blender_verts = [(v.x, -v.z, v.y) for v in self.verts]
        mesh.from_pydata(blender_verts, [], self.faces)
        mesh.update()
        for mat in self.materials:
            mesh.materials.append(mat)
        for poly, index in zip(mesh.polygons, self.face_mats):
            poly.material_index = index
            poly.use_smooth = True
        mesh.set_sharp_from_angle(angle=math.radians(34))
        obj = bpy.data.objects.new(self.name, mesh)
        lx, ly, lz = location
        obj.location = (lx, -lz, ly)
        collection.objects.link(obj)
        if parent is not None:
            obj.parent = parent
        return obj


def empty(name, collection, location, yaw=0.0, parent=None) -> bpy.types.Object:
    obj = bpy.data.objects.new(name, None)
    x, y, z = location
    obj.location = (x, -z, y)
    obj.rotation_euler = (0.0, 0.0, yaw)
    collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def material(name, color, roughness, metallic=0.0, emission=None, strength=0.0):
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
        bsdf.inputs["Emission Strength"].default_value = strength
    mat.diffuse_color = (*color, 1.0)
    return mat


def arch_notch(x_left, x_right, y_bottom, spring, segments=12):
    """Points going up the left jamb, over the arch and down the right jamb."""
    r = (x_right - x_left) / 2
    cx = x_left + r
    pts = [(x_left, y_bottom), (x_left, spring)]
    for i in range(1, segments):
        a = math.pi - i / segments * math.pi
        pts.append((cx + math.cos(a) * r, spring + math.sin(a) * r))
    pts += [(x_right, spring), (x_right, y_bottom)]
    return pts


def wall_with_arches(x0, x1, y0, y1, arches, spring_height):
    """A simple polygon: a wall whose arch openings notch up from its foot."""
    outline = [(x0, y0)]
    for left, right in arches:
        outline += arch_notch(left, right, y0, y0 + spring_height)
    outline += [(x1, y0), (x1, y1), (x0, y1)]
    return outline


def half_annulus(cx, spring, inner, outer, segments=12):
    pts = []
    for i in range(segments + 1):
        a = i / segments * math.pi
        pts.append((cx + math.cos(a) * outer, spring + math.sin(a) * outer))
    for i in range(segments, -1, -1):
        a = i / segments * math.pi
        pts.append((cx + math.cos(a) * inner, spring + math.sin(a) * inner))
    return pts


BALUSTER_PROFILE = [
    (0.07, 0.0), (0.07, 0.04), (0.045, 0.07), (0.05, 0.12), (0.085, 0.24),
    (0.075, 0.33), (0.04, 0.42), (0.045, 0.5), (0.065, 0.53), (0.065, 0.58),
]


def baluster_row(part, mat, x0, x1, z, y, spacing=0.28, scale=1.0, segments=8):
    count = max(1, int((x1 - x0) / spacing))
    step = (x1 - x0) / count
    profile = [(r * scale, h * scale) for r, h in BALUSTER_PROFILE]
    for i in range(count):
        part.lathe(profile, (x0 + step * (i + 0.5), y, z), mat, segments)


# ---------------------------------------------------------------- palace


def build_palace(collection, mats):
    stone, gold, brass, lamp, window = (
        mats["stone"], mats["gold"], mats["brass"], mats["lamp"], mats["window"],
    )
    p = Part("CT_Palace", [stone, gold, brass, lamp, window])
    G = PALACE_GROUND
    fz = PALACE_FRONT_Z
    half = 17.0
    x0, x1 = PALACE_X - half, PALACE_X + half
    back = fz - 16.0
    lamps = []
    pennants = []

    # Substructure: a battered masonry mass that runs down into the cloud.
    top = [(x0 - 3.0, fz + 6.5), (x1 + 3.0, fz + 6.5), (x1 + 3.0, back - 2.0), (x0 - 3.0, back - 2.0)]
    bottom_y = -95.0
    batter = 9.0
    verts = [(x, G, z) for x, z in top] + [
        (x + (batter if x < PALACE_X else -batter), bottom_y, z + (-batter if z > fz else batter))
        for x, z in top
    ]
    p.raw(verts, [(0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)],
          stone, inside=(PALACE_X, -40.0, fz - 6.0))
    # Buttress ribs down the front of the substructure.
    for i in range(7):
        x = x0 - 1.0 + i * (x1 - x0 + 2.0) / 6
        rib = [(x - 0.9, G - 0.4, fz + 6.5), (x + 0.9, G - 0.4, fz + 6.5),
               (x + 0.9, G - 0.4, fz + 4.4), (x - 0.9, G - 0.4, fz + 4.4)]
        low = [(rx * 0.92 + PALACE_X * 0.08, bottom_y, rz + (2.2 if rz > fz + 5 else -6.0)) for rx, _, rz in rib]
        p.raw(rib + low, [(0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)],
              stone, inside=(x, -30.0, fz + 2.0))
    # Belt courses round the top of the mass.
    p.box((x1 - x0 + 7.2, 0.5, 0.5), (PALACE_X, G - 1.1, fz + 6.7), stone)
    p.box((x1 - x0 + 7.6, 0.35, 0.6), (PALACE_X, G - 0.18, fz + 6.75), stone)

    # Podium floor and its front balustrade.
    p.box((x1 - x0 + 6.0, 0.4, 6.5), (PALACE_X, G - 0.2, fz + 3.25), stone)
    for seg_x0, seg_x1 in ((x0 - 2.6, PALACE_X - 3.2), (PALACE_X + 3.2, x1 + 2.6)):
        p.box((seg_x1 - seg_x0, 0.16, 0.36), ((seg_x0 + seg_x1) / 2, G + 0.08, fz + 6.1), stone)
        baluster_row(p, stone, seg_x0, seg_x1, fz + 6.1, G + 0.16)
        p.box((seg_x1 - seg_x0, 0.12, 0.32), ((seg_x0 + seg_x1) / 2, G + 0.8, fz + 6.1), stone)
    for x in (x0 - 2.6, PALACE_X - 3.2, PALACE_X + 3.2, x1 + 2.6):
        p.box((0.42, 1.1, 0.42), (x, G + 0.55, fz + 6.1), stone)

    # Arcade storey: seven deep bays either side of the central portal.
    arcade_h = 9.4
    spring = 5.4
    bay = 3.9
    arches = []
    portal = (PALACE_X - 3.2, PALACE_X + 3.2)
    xs = []
    for side in (-1, 1):
        for i in range(3):
            centre = PALACE_X + side * (5.9 + i * bay)
            xs.append(centre)
    xs.sort()
    for cx in xs:
        arches.append((cx - 1.35, cx + 1.35))
    recess = 2.6
    p.prism(wall_with_arches(x0, x1, G, G + arcade_h, arches, spring), fz, recess, stone)
    p.box((x1 - x0, arcade_h, 0.6), (PALACE_X, G + arcade_h / 2, fz - recess - 0.3), stone)
    # Bay lamps: a brass lantern hanging in each arch.
    for cx in xs:
        y = G + spring - 0.2
        z = fz - 1.2
        p.cylinder(0.02, 1.6, (cx, y + 0.5, z), brass, 6)
        p.box((0.34, 0.5, 0.34), (cx, y + 0.25, z), lamp)
        p.lathe([(0.24, 0.0), (0.05, 0.22)], (cx, y + 0.5, z), brass, 8)
        p.lathe([(0.05, -0.08), (0.2, 0.0)], (cx, y, z), brass, 8)
        lamps.append((cx, y + 0.25, z))
    # Pilasters, capitals, archivolts and keystones on the front.
    piers = [x0 + 0.5] + [(a[1] + b[0]) / 2 for a, b in zip(arches, arches[1:])] + [x1 - 0.5]
    for x in piers:
        if portal[0] - 0.1 < x < portal[1] + 0.1:
            continue
        p.box((0.8, 0.35, 0.28), (x, G + 0.175, fz + 0.14), stone)
        p.box((0.62, spring + 1.6, 0.2), (x, G + (spring + 1.6) / 2, fz + 0.1), stone)
        p.box((0.9, 0.3, 0.34), (x, G + spring + 1.75, fz + 0.17), stone)
    for left, right in arches:
        cx = (left + right) / 2
        r = (right - left) / 2
        p.prism(half_annulus(cx, G + spring, r, r + 0.38), fz + 0.18, 0.18, stone)
        p.box((0.36, 0.6, 0.3), (cx, G + spring + r + 0.12, fz + 0.15), stone)
        p.box((right - left + 0.4, 0.14, 0.3), (cx, G + 0.95, fz - recess + 0.15), stone)

    # Central portal: a taller pavilion that steps forward, with a great arch.
    pav_w = 9.2
    pav_h = 14.6
    pav_front = fz + 1.8
    px0, px1 = PALACE_X - pav_w / 2, PALACE_X + pav_w / 2
    p.prism(wall_with_arches(px0, px1, G, G + pav_h, [portal], 7.2), pav_front, 1.8 + recess, stone)
    p.box((portal[1] - portal[0] + 0.4, 13.0, 0.5), (PALACE_X, G + 6.5, fz - recess - 0.2), stone)
    pr = (portal[1] - portal[0]) / 2
    p.prism(half_annulus(PALACE_X, G + 7.2, pr, pr + 0.6), pav_front + 0.25, 0.25, stone)
    p.prism(half_annulus(PALACE_X, G + 7.2, pr + 0.75, pr + 0.95), pav_front + 0.15, 0.15, gold)
    for x in (px0 + 0.45, px1 - 0.45):
        p.box((1.0, 0.5, 0.4), (x, G + 0.25, pav_front + 0.2), stone)
        p.lathe([(0.42, 0.0), (0.36, 0.3), (0.34, 9.2), (0.4, 9.5), (0.5, 9.8)], (x, G + 0.5, pav_front + 0.32), stone, 16)
    y_lamp = G + 6.6
    p.cylinder(0.025, 2.8, (PALACE_X, y_lamp + 0.7, fz - 0.6), brass, 6)
    p.box((0.5, 0.75, 0.5), (PALACE_X, y_lamp + 0.37, fz - 0.6), lamp)
    p.lathe([(0.34, 0.0), (0.06, 0.3)], (PALACE_X, y_lamp + 0.75, fz - 0.6), brass, 8)
    lamps.append((PALACE_X, y_lamp + 0.37, fz - 0.6))
    # Pediment-free top: a deep cornice and a carved frieze.
    p.box((pav_w + 0.8, 0.55, 0.9), (PALACE_X, G + pav_h - 1.6, pav_front + 0.1), stone)
    p.box((pav_w + 0.4, 1.1, 0.35), (PALACE_X, G + pav_h - 0.8, pav_front + 0.05), stone)
    for i in range(7):
        x = px0 + 0.9 + i * (pav_w - 1.8) / 6
        p.cylinder(0.3, 0.14, (x, G + pav_h - 0.8, pav_front + 0.2), gold, 12)
    p.box((pav_w + 1.0, 0.45, 1.1), (PALACE_X, G + pav_h + 0.2, pav_front + 0.1), stone)

    # Entablature over the arcade: architrave, carved frieze, dentils, cornice.
    span = x1 - x0
    p.box((span + 0.4, 0.55, 0.42), (PALACE_X, G + arcade_h - 0.9, fz + 0.18), stone)
    p.box((span, 1.0, 0.2), (PALACE_X, G + arcade_h - 0.15, fz + 0.1), stone)
    x = x0 + 0.7
    i = 0
    while x < x1 - 0.5:
        if not (px0 - 0.2 < x < px1 + 0.2):
            if i % 2 == 0:
                p.cylinder(0.24, 0.12, (x, G + arcade_h - 0.15, fz + 0.2), stone, 10)
                p.cylinder(0.11, 0.18, (x, G + arcade_h - 0.15, fz + 0.2), gold, 8)
            else:
                for dx in (-0.12, 0.0, 0.12):
                    p.box((0.07, 0.8, 0.12), (x + dx, G + arcade_h - 0.15, fz + 0.26), stone)
        x += 0.95
        i += 1
    x = x0 + 0.2
    while x < x1 - 0.1:
        if not (px0 - 0.4 < x < px1 + 0.4):
            p.box((0.16, 0.18, 0.18), (x, G + arcade_h + 0.43, fz + 0.36), stone)
        x += 0.36
    p.box((span + 1.2, 0.42, 1.0), (PALACE_X, G + arcade_h + 0.73, fz + 0.2), stone)

    # Upper storey: set back, arched windows lit warm inside.
    up0 = G + arcade_h + 0.94
    up_h = 4.6
    upz = fz - 1.4
    sill = 1.2
    p.box((span - 0.4, sill, 0.8), (PALACE_X, up0 + sill / 2, upz - 0.4), stone)
    windows = [(cx - 0.75, cx + 0.75) for cx in xs]
    p.prism(wall_with_arches(x0 + 0.2, x1 - 0.2, up0 + sill, up0 + up_h, windows, 1.7), upz, 0.8, stone)
    for left, right in windows:
        cx = (left + right) / 2
        p.box((right - left, 2.6, 0.1), (cx, up0 + sill + 1.3, upz - 0.75), window)
        p.box((right - left + 0.4, 0.14, 0.4), (cx, up0 + sill - 0.05, upz + 0.12), stone)
    p.box((span - 0.2, 0.4, 1.4), (PALACE_X, up0 + up_h + 0.2, upz - 0.5), stone)
    roof = up0 + up_h + 0.4
    p.box((span - 0.6, 0.12, 0.3), (PALACE_X, roof + 0.06, upz + 0.05), stone)
    baluster_row(p, stone, x0 + 0.6, px0 - 0.2, upz + 0.05, roof + 0.12, spacing=0.3, scale=1.05)
    baluster_row(p, stone, px1 + 0.2, x1 - 0.6, upz + 0.05, roof + 0.12, spacing=0.3, scale=1.05)
    p.box((span - 0.6, 0.12, 0.34), (PALACE_X, roof + 0.78, upz + 0.05), stone)
    # The block behind, so orbit views find a whole building.
    p.box((span, roof - G, 13.0), (PALACE_X, G + (roof - G) / 2, fz - recess - 0.6 - 6.5), stone)

    # Central drum and the great gilded dome.
    dome_centre = (PALACE_X, G + pav_h + 0.4, fz - 5.5)
    dx, dy, dz = dome_centre
    p.cylinder(5.4, 0.9, (dx, dy, dz), stone, 32)
    p.cylinder(4.7, 3.4, (dx, dy + 0.9, dz), stone, 32)
    for k in range(16):
        a = k / 16 * math.tau
        p.lathe([(0.24, 0.0), (0.2, 0.25), (0.18, 2.6), (0.26, 2.9)],
                (dx + math.cos(a) * 4.95, dy + 0.9, dz + math.sin(a) * 4.95), stone, 8)
    p.cylinder(5.25, 0.4, (dx, dy + 4.3, dz), stone, 32)
    p.dome(4.75, (dx, dy + 4.7, dz), gold, rings=12, segments=40, stretch=1.18, point=0.6)
    for k in range(16):
        a = (k + 0.5) / 16 * math.tau
        # Ribs running up the dome.
        pts = []
        for i in range(9):
            t = i / 8 * (math.pi / 2) * 0.94
            r = math.cos(t) * 4.83
            pts.append((dx + math.cos(a) * r, dy + 4.7 + math.sin(t) * 4.75 * 1.18 + 0.6 * (i / 8) ** 3, dz + math.sin(a) * r))
        for i in range(8):
            a0, a1 = pts[i], pts[i + 1]
            mid = ((a0[0] + a1[0]) / 2, (a0[1] + a1[1]) / 2, (a0[2] + a1[2]) / 2)
            length = math.dist(a0, a1)
            pitch = math.atan2(a1[1] - a0[1], math.hypot(a1[0] - a0[0], a1[2] - a0[2]))
            yaw = -a
            # A thin bar along the rib, tilted by its pitch.
            bar = Part("_rib", [])
            bar.box((length, 0.16, 0.16), (0, 0, 0), stone)
            c, s = math.cos(pitch), math.sin(pitch)
            for v in bar.verts:
                x, y = v.x * c - v.y * s, v.x * s + v.y * c
                cy, sy = math.cos(yaw), math.sin(yaw)
                v.x, v.y, v.z = x * cy + v.z * sy + mid[0], y + mid[1], -x * sy + v.z * cy + mid[2]
            base = p.add_verts(bar.verts)
            for f in bar.faces:
                p.faces.append(tuple(base + i for i in f))
                p.face_mats.append(p.slot(gold))
    top_y = dy + 4.7 + 4.75 * 1.18 + 0.6
    p.cylinder(0.95, 1.5, (dx, top_y - 0.2, dz), stone, 16)
    p.dome(1.05, (dx, top_y + 1.3, dz), gold, rings=6, segments=16, stretch=1.3)
    p.cylinder(0.12, 3.2, (dx, top_y + 2.5, dz), gold, 8, top_radius=0.03)
    p.lathe([(0.0, -0.22), (0.26, 0.0), (0.0, 0.22)], (dx, top_y + 2.75, dz), gold, 12)
    pennants.append(((dx, top_y + 5.6, dz), 0.0))
    p.cylinder(0.05, 2.3, (dx, top_y + 3.6, dz), brass, 6)

    # End pavilions with their own small domes.
    for side in (-1, 1):
        cx = PALACE_X + side * (half - 2.4)
        w = 5.6
        h = roof - G + 2.2
        p.box((w, h, 1.4), (cx, G + h / 2, fz + 0.7), stone)
        for x in (cx - w / 2 + 0.4, cx + w / 2 - 0.4):
            p.box((0.7, h - 0.4, 0.25), (x, G + (h - 0.4) / 2, fz + 1.5), stone)
        p.prism(wall_with_arches(cx - 1.2, cx + 1.2, G + 2.0, G + 6.4, [(cx - 0.8, cx + 0.8)], 2.4), fz + 1.4, 0.9, stone)
        p.box((1.6, 3.4, 0.1), (cx, G + 3.7, fz + 0.55), window)
        p.box((w + 0.6, 0.5, 2.0), (cx, G + h + 0.1, fz + 0.6), stone)
        side_x = cx + side * (w / 2)
        p.box((0.25, h - 1.0, 12.0), (side_x + side * 0.12, G + (h - 1.0) / 2, fz - 6.0), stone)
        dcx, dcy, dcz = cx, G + h + 0.35, fz - 1.8
        p.cylinder(2.7, 2.2, (dcx, dcy, dcz), stone, 24)
        for k in range(10):
            a = k / 10 * math.tau
            p.box((0.3, 1.5, 0.3), (dcx + math.cos(a) * 2.78, dcy + 1.0, dcz + math.sin(a) * 2.78), stone, yaw=-a)
        p.cylinder(2.9, 0.3, (dcx, dcy + 2.2, dcz), stone, 24)
        p.dome(2.6, (dcx, dcy + 2.5, dcz), gold, rings=10, segments=28, stretch=1.25, point=0.4)
        ft = dcy + 2.5 + 2.6 * 1.25 + 0.4
        p.cylinder(0.08, 2.6, (dcx, ft, dcz), gold, 8, top_radius=0.02)
        p.lathe([(0.0, -0.16), (0.18, 0.0), (0.0, 0.16)], (dcx, ft + 0.6, dcz), gold, 10)
        p.cylinder(0.04, 2.2, (dcx, ft + 2.4, dcz), brass, 6)
        pennants.append(((dcx, ft + 4.5, dcz), 0.0))
    # A bell tower on the sun side catches the first light highest.
    tx, tz = PALACE_X + half + 4.2, fz - 7.0
    p.box((4.4, roof - G + 9.0, 4.4), (tx, G + (roof - G + 9.0) / 2, tz), stone)
    belfry = roof + 9.0
    for ox, oz in ((-1.7, -1.7), (1.7, -1.7), (-1.7, 1.7), (1.7, 1.7)):
        p.box((0.9, 4.0, 0.9), (tx + ox, belfry + 2.0, tz + oz), stone)
    p.prism(wall_with_arches(tx - 2.2, tx + 2.2, belfry, belfry + 4.0, [(tx - 1.0, tx + 1.0)], 2.0), tz + 2.2, 4.4, stone)
    p.box((5.2, 0.5, 5.2), (tx, belfry + 4.25, tz), stone)
    p.lathe([(2.4, 0.0), (2.4, 0.4), (1.9, 1.2), (0.0, 7.0)], (tx, belfry + 4.5, tz), gold, 8)
    p.cylinder(0.04, 2.4, (tx, belfry + 11.3, tz), brass, 6)
    pennants.append(((tx, belfry + 13.6, tz), 0.0))

    obj = p.finish(collection)
    lamp_objs = [empty(f"CT_LampMount_{i}", collection, pos) for i, pos in enumerate(lamps)]
    pennant_objs = [empty(f"CT_PennantMount_{i}", collection, pos, yaw) for i, (pos, yaw) in enumerate(pennants)]
    return obj, lamp_objs, pennant_objs


# ---------------------------------------------------------------- far spires


def spire_cluster(part, mats, cx, cz, scale, seed, gilded):
    rng = random.Random(seed)
    stone = mats["far"]
    gold = mats["far_gold"] if gilded else stone
    s = scale
    # A rock pier rising out of the cloud, ragged at the top.
    profile = []
    for i, (r, y) in enumerate([(13.0, -150.0), (11.0, -60.0), (9.5, -22.0), (8.6, -8.0), (9.2, -4.0), (8.0, 0.0)]):
        profile.append((r * s * (0.9 + rng.random() * 0.2), y * s if y < 0 else 0.0))
    part.lathe(profile, (cx, -6.0 * s, cz), stone, 12)
    base_y = -6.0 * s
    towers = rng.randint(2, 3)
    for t in range(towers):
        a = rng.random() * math.tau
        d = 0.0 if t == 0 else (3.5 + rng.random() * 2.5) * s
        tx, tz = cx + math.cos(a) * d, cz + math.sin(a) * d
        h = (24.0 if t == 0 else 12.0 + rng.random() * 8.0) * s
        r = (2.4 if t == 0 else 1.6) * s
        part.lathe([(r * 1.25, 0.0), (r * 1.1, 1.0 * s), (r, h * 0.45), (r * 1.18, h * 0.47),
                    (r * 0.88, h * 0.5), (r * 0.82, h)], (tx, base_y, tz), stone, 8)
        top = base_y + h
        if t == 0 or rng.random() < 0.5:
            part.dome(r * 0.95, (tx, top, tz), gold, rings=6, segments=12, stretch=1.3, point=r * 0.9)
        else:
            part.lathe([(r * 1.0, 0.0), (0.0, r * 3.5)], (tx, top, tz), gold, 8)
    # A low walled block round the foot of the towers.
    part.lathe([(7.0 * s, 0.0), (7.0 * s, 3.5 * s), (7.4 * s, 3.8 * s), (7.4 * s, 4.2 * s)], (cx, base_y, cz), stone, 12)


def build_far(collection, mats):
    layers = {
        # name: (distance, scale, azimuths in degrees from -Z toward +X)
        "CT_FarNear": (130.0, 0.9, [-62.0, 74.0, 152.0, -148.0]),
        "CT_FarMid": (250.0, 1.5, [-38.0, 54.0, 113.0, -104.0, 196.0]),
        "CT_FarDistant": (410.0, 2.3, [-17.0, 62.0, 96.0, -79.0, 170.0, 236.0]),
    }
    objects = []
    seed = 40
    for name, (distance, scale, azimuths) in layers.items():
        part = Part(name, [mats["far"], mats["far_gold"]])
        for az in azimuths:
            a = math.radians(az)
            d = distance * (0.92 + RNG.random() * 0.16)
            cx, cz = math.sin(a) * d, -math.cos(a) * d
            spire_cluster(part, mats, cx, cz, scale, seed, gilded=name == "CT_FarNear")
            seed += 7
        objects.append(part.finish(collection))
    return objects


# ---------------------------------------------------------------- compass


def build_compass(collection, mats):
    brass, dark = mats["brass"], mats["marble_dark"]
    p = Part("CT_Compass", [brass, dark])
    top = FLOOR_TOP + 0.003
    # Dark inlaid disc under the star.
    p.cylinder(1.62, 0.006, (0.0, top - 0.006, 0.0), dark, 64)
    # Two brass rings.
    for inner, outer in ((1.5, 1.58), (1.66, 1.7)):
        p.lathe([(inner, 0.0), (outer, 0.0), (outer, 0.004), (inner, 0.004)], (0.0, top - 0.002, 0.0), brass, 96,
                cap_top=False, cap_bottom=False)
    # The star: four long points on the axes, four short ones between.
    pts = []
    for k in range(16):
        a = k / 16 * math.tau
        r = 1.42 if k % 4 == 0 else (0.82 if k % 2 == 0 else 0.22)
        pts.append((math.cos(a) * r, math.sin(a) * r))
    verts = [(x, top, z) for x, z in pts] + [(x, top - 0.006, z) for x, z in pts]
    faces = [tuple(range(16)), tuple(range(16, 32))]
    for i in range(16):
        j = (i + 1) % 16
        faces.append((i, j, 16 + j, 16 + i))
    p.raw(verts, faces, brass, inside=(0.0, top - 0.003, 0.0))
    # A raised boss at the very centre and ticks round the inner ring.
    p.cylinder(0.12, 0.004, (0.0, top, 0.0), brass, 24)
    for k in range(32):
        a = k / 32 * math.tau
        length = 0.12 if k % 4 == 0 else 0.06
        p.box((length, 0.004, 0.018), (math.cos(a) * (1.44 - length / 2), top - 0.001, math.sin(a) * (1.44 - length / 2)), brass, yaw=-a)
    return p.finish(collection)


# ---------------------------------------------------------------- templates


def build_balustrade(collection, mats):
    marble = mats["marble"]
    p = Part("CT_TemplateBalustrade", [marble])
    half = BALUSTRADE_RUN / 2
    p.box((BALUSTRADE_RUN, 0.08, 0.4), (0.0, 0.04, 0.0), marble)
    p.box((BALUSTRADE_RUN - 0.04, 0.1, 0.32), (0.0, 0.13, 0.0), marble)
    baluster_row(p, marble, -half + 0.22, half - 0.22, 0.0, 0.18, spacing=0.26, segments=10)
    p.box((BALUSTRADE_RUN - 0.04, 0.06, 0.26), (0.0, 0.79, 0.0), marble)
    p.box((BALUSTRADE_RUN, 0.08, 0.34), (0.0, BALUSTRADE_HEIGHT - 0.04, 0.0), marble)
    for x in (-half + 0.12, half - 0.12):
        p.box((0.26, 0.86, 0.34), (x, 0.43, 0.0), marble)
        p.box((0.32, 0.08, 0.4), (x, 0.9, 0.0), marble)
    return p.finish(collection)


def build_parapet(collection, mats):
    """A knee-high run for the back of the terrace, where a full balustrade
    would stand between the opening view and the sea of cloud."""
    marble = mats["marble"]
    p = Part("CT_TemplateParapet", [marble])
    half = BALUSTRADE_RUN / 2
    p.box((BALUSTRADE_RUN, 0.08, 0.4), (0.0, 0.04, 0.0), marble)
    p.box((BALUSTRADE_RUN - 0.04, 0.1, 0.32), (0.0, 0.13, 0.0), marble)
    baluster_row(p, marble, -half + 0.22, half - 0.22, 0.0, 0.18, spacing=0.2, scale=0.48, segments=10)
    p.box((BALUSTRADE_RUN, 0.08, 0.34), (0.0, PARAPET_HEIGHT - 0.04, 0.0), marble)
    for x in (-half + 0.12, half - 0.12):
        p.box((0.26, PARAPET_HEIGHT + 0.04, 0.34), (x, (PARAPET_HEIGHT + 0.04) / 2, 0.0), marble)
        p.box((0.32, 0.06, 0.4), (x, PARAPET_HEIGHT + 0.07, 0.0), marble)
    return p.finish(collection)


def build_brazier(collection, mats):
    marble, brass, ember = mats["marble"], mats["brass"], mats["ember"]
    p = Part("CT_TemplateBrazier", [marble, brass, ember])
    p.box((0.5, 0.12, 0.5), (0.0, 0.06, 0.0), marble)
    p.box((0.42, 0.08, 0.42), (0.0, 0.16, 0.0), marble)
    p.box((0.34, 0.72, 0.34), (0.0, 0.56, 0.0), marble)
    p.box((0.42, 0.06, 0.42), (0.0, 0.95, 0.0), marble)
    p.box((0.46, 0.06, 0.46), (0.0, 1.0, 0.0), marble)
    p.lathe([(0.07, 0.0), (0.05, 0.06), (0.06, 0.1), (0.2, 0.16), (0.3, 0.22), (0.33, 0.24), (0.31, 0.25)],
            (0.0, 1.0, 0.0), brass, 16, cap_top=False)
    p.cylinder(0.28, 0.01, (0.0, 1.2, 0.0), ember, 16)
    for k in range(3):
        a = k / 3 * math.tau
        p.box((0.03, 0.18, 0.03), (math.cos(a) * 0.3, 1.33, math.sin(a) * 0.3), brass)
    return p.finish(collection)


def build_bastion(collection, mats):
    """The armillary's bastion. Origin at its centre on the floor; the terrace
    lies along local +Z, so the runtime turns +Z toward the stage centre."""
    marble, stone, brass, gold = mats["marble"], mats["stone"], mats["brass"], mats["gold"]
    p = Part("CT_TemplateBastion", [marble, stone, brass, gold])
    r = 2.1
    p.cylinder(r, 0.5, (0.0, -0.5, 0.0), marble, 48)
    p.lathe([(r + 0.12, -0.75), (r + 0.18, -0.6), (r + 0.18, -0.5), (r, -0.5)], (0.0, 0.0, 0.0), stone, 48,
            cap_top=False, cap_bottom=False)
    p.lathe([(0.4, -7.5), (0.9, -6.2), (1.5, -3.5), (r, -1.2), (r + 0.12, -0.75)], (0.0, 0.0, 0.0), stone, 32,
            cap_top=False)
    for ring_y, ring_r in ((-2.2, 1.95), (-3.9, 1.45)):
        p.cylinder(ring_r, 0.22, (0.0, ring_y, 0.0), stone, 32)
    # The neck back to the terrace rim.
    p.box((1.9, 0.5, 3.0), (0.0, -0.25, 2.2), marble)
    p.raw([(-0.95, -0.5, 0.8), (0.95, -0.5, 0.8), (0.95, -0.5, 3.7), (-0.95, -0.5, 3.7),
           (-0.3, -3.6, 3.7), (0.3, -3.6, 3.7)],
          [(0, 1, 2, 3), (0, 4, 5, 1), (3, 2, 5, 4), (0, 3, 4), (1, 5, 2)], stone, inside=(0.0, -1.5, 2.8))
    # A low parapet round the outer side, open toward the terrace.
    rail_r = r - 0.16
    open_half = math.radians(32)
    segs = 28
    start = math.pi / 2 + open_half
    end = math.pi / 2 + math.tau - open_half
    for k in range(segs):
        a0 = start + (end - start) * k / segs
        a1 = start + (end - start) * (k + 1) / segs
        am = (a0 + a1) / 2
        chord = 2 * rail_r * math.sin((a1 - a0) / 2) + 0.02
        x, z = math.cos(am) * rail_r, math.sin(am) * rail_r
        p.box((chord, 0.1, 0.3), (x, 0.05, z), marble, yaw=-am + math.pi / 2)
        p.box((chord, 0.07, 0.28), (x, BALUSTRADE_HEIGHT - 0.035, z), marble, yaw=-am + math.pi / 2)
        p.lathe(BALUSTER_PROFILE, (x, 0.1, z), marble, 8)
    for a in (start, end):
        p.box((0.28, 0.9, 0.28), (math.cos(a) * rail_r, 0.45, math.sin(a) * rail_r), marble)
    return p.finish(collection)


def ring_matrix(normal: Vector):
    """3x3 matrix taking local +Y to the given ring normal."""
    return normal.normalized().to_track_quat("Y", "Z").to_matrix()


def build_armillary(collection, mats):
    brass, gold, marble = mats["brass"], mats["gold"], mats["marble"]
    root = empty("CT_TemplateArmillary", collection, (0.0, 0.0, 0.0))
    stand = Part("CT_ArmillaryStand", [marble, brass])
    stand.box((1.2, 0.18, 1.2), (0.0, 0.09, 0.0), marble)
    stand.lathe([(0.42, 0.18), (0.34, 0.35), (0.22, 0.5), (0.18, 1.1), (0.24, 1.2), (0.36, 1.3), (0.36, 1.38)],
                (0.0, 0.0, 0.0), marble, 20)
    c = ARMILLARY_CENTRE_Y
    R = 1.36
    stand.lathe([(0.2, 1.38), (0.12, 1.5), (0.08, c - R - 0.06)], (0.0, 0.0, 0.0), brass, 12)
    # Fixed meridian (vertical) and horizon rings, and the cradle.
    stand.torus(R + 0.06, 0.05, (0.0, c, 0.0), ring_matrix(Vector((1.0, 0.0, 0.0))), brass, 64, 8)
    stand.torus(R + 0.06, 0.045, (0.0, c, 0.0), ring_matrix(Vector((0.0, 1.0, 0.0))), brass, 64, 8)
    for a in (0.0, math.pi):
        stand.box((0.06, 0.06, 0.4), (0.0, c, math.cos(a) * (R + 0.06)), brass)
    stand.finish(collection, parent=root)
    # The rotor carries the moving rings about a polar axis tilted 38 degrees.
    tilt = math.radians(38.0)
    rotor = empty("CT_ArmillaryRotor", collection, (0.0, c, 0.0), parent=root)
    rotor.rotation_euler = (tilt, 0.0, 0.0)
    rings = Part("CT_ArmillaryRings", [brass, gold])
    rings.torus(R - 0.06, 0.045, (0.0, 0.0, 0.0), ring_matrix(Vector((0.0, 1.0, 0.0))), gold, 64, 8)
    ecl = math.radians(23.4)
    rings.torus(R - 0.16, 0.035, (0.0, 0.0, 0.0), ring_matrix(Vector((0.0, math.cos(ecl), math.sin(ecl)))), brass, 64, 8)
    rings.torus(R - 0.1, 0.03, (0.0, 0.0, 0.0), ring_matrix(Vector((0.0, 0.0, 1.0))), brass, 64, 8)
    rings.torus(R - 0.1, 0.03, (0.0, 0.0, 0.0), ring_matrix(Vector((1.0, 0.0, 0.0))), brass, 64, 8)
    rings.cylinder(0.025, 2 * R + 0.5, (0.0, -R - 0.25, 0.0), brass, 8)
    rings.dome(0.2, (0.0, 0.0, 0.0), gold, rings=6, segments=16)
    rings.dome(0.2, (0.0, 0.0, 0.0), gold, rings=6, segments=16, stretch=-1.0)
    obj = rings.finish(collection)
    obj.parent = rotor
    return root


# ---------------------------------------------------------------- main


def clear_scene() -> None:
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for collection in list(bpy.data.collections):
        bpy.data.collections.remove(collection)
    for mesh in list(bpy.data.meshes):
        bpy.data.meshes.remove(mesh)
    for mat in list(bpy.data.materials):
        bpy.data.materials.remove(mat)


def horizontal_reach(obj) -> float:
    """Nearest horizontal distance of any vertex to the stage centre (metres)."""
    world = obj.matrix_world
    best = 1e9
    for v in obj.data.vertices:
        w = world @ v.co
        best = min(best, math.hypot(w.x, w.y))
    return best


def main() -> None:
    clear_scene()
    collection = bpy.data.collections.new(EXPORT_COLLECTION)
    bpy.context.scene.collection.children.link(collection)
    mats = {
        "stone": material("CT_Stone", (0.86, 0.8, 0.7), 0.82),
        "marble": material("CT_Marble", (0.9, 0.88, 0.84), 0.45),
        "marble_dark": material("CT_MarbleDark", (0.32, 0.3, 0.3), 0.4),
        "gold": material("CT_Gold", (1.0, 0.77, 0.36), 0.28, metallic=1.0),
        "brass": material("CT_Brass", (0.85, 0.62, 0.3), 0.34, metallic=1.0),
        "lamp": material("CT_Lamp", (1.0, 0.75, 0.42), 0.4, emission=(1.0, 0.62, 0.26), strength=6.0),
        "window": material("CT_Window", (0.3, 0.16, 0.06), 0.6, emission=(1.0, 0.55, 0.22), strength=0.9),
        "ember": material("CT_Ember", (1.0, 0.4, 0.1), 0.6, emission=(1.0, 0.36, 0.08), strength=4.0),
        "far": material("CT_FarStone", (0.84, 0.79, 0.72), 0.85),
        "far_gold": material("CT_FarGold", (1.0, 0.78, 0.4), 0.3, metallic=1.0),
    }
    palace, lamps, pennants = build_palace(collection, mats)
    far = build_far(collection, mats)
    compass = build_compass(collection, mats)
    build_balustrade(collection, mats)
    build_parapet(collection, mats)
    build_brazier(collection, mats)
    build_bastion(collection, mats)
    build_armillary(collection, mats)
    bpy.context.view_layer.update()

    BLEND_PATH.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH))

    bpy.ops.object.select_all(action="DESELECT")
    for obj in collection.objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = palace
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
        export_cameras=False,
        export_lights=False,
        export_extras=False,
    )
    fixed = {obj.name: round(horizontal_reach(obj), 2) for obj in [palace, *far]}
    manifest = {
        "source": "blender/celestial/sky-terrace.blend",
        "builder": "scripts/build-celestial-sky-terrace.py",
        "floorTop": FLOOR_TOP,
        "fixedNearestHorizontalMetres": fixed,
        "lampMounts": len(lamps),
        "pennantMounts": len(pennants),
        "triangles": sum(
            sum(len(poly.vertices) - 2 for poly in obj.data.polygons)
            for obj in collection.objects if obj.type == "MESH"
        ),
        "provenance": "Original Blender geometry written by this script. No textures, no external assets.",
    }
    MANIFEST.write_text(json.dumps(manifest, indent=2) + "\n")
    print("SKY_TERRACE", json.dumps(manifest), flush=True)
    print(f"SKY_TERRACE_RAW={RAW_GLB}")


if __name__ == "__main__":
    main()
