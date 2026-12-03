"""Build Winter's blue-hour pond: the lodge moved out past the largest stage,
new snow ground, snow-loaded near spruces, a far spruce line, and the movable
pond-edge pieces (fire basket, lantern post, log bench), exported as one GLB.

Run from the repository root, in the background (never with a window):

  & 'C:/Program Files/Blender Foundation/Blender 5.0/blender.exe' -b --factory-startup --python scripts/build-winter-pond.py
  node scripts/optimize-winter-pond.mjs

History (read before changing): Blue Hour Lodge (`build-winter-bluehour.py`,
2026-09-05) put the performer on a 15.4 m slate court with the lodge 13 m
behind it; the mountain passes (`build-winter-mountains.py`) rebuilt the three
ranges and the far ring. Both are kept: this script opens that committed
source read-only, keeps the lodge, the mountains and the middle-distance Meshy
conifers, and replaces the court, the paving, the old benches and lanterns, the
tarn, the hearth, the boulders and the terrain. It never saves the source.

Layout lives in `scripts/winter-pond-layout.json`, shared with the runtime
(`worlds/winter/winter-pond-layout.ts`). Blender (x, y) is Three (x, -z).
Geometry only: the ice, the snowbank, light, sky and the flames are runtime.
"""
from pathlib import Path
import json
import os
import math
import random

import bpy
import bmesh
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "blender/winter/blue-hour-lodge.blend"
OUT = Path(os.environ.get("WINTER_POND_RAW", "E:/tka-studio/build/winter-pond/blue-hour-pond-raw.glb"))
OUT.parent.mkdir(parents=True, exist_ok=True)
LAYOUT = json.loads((ROOT / "scripts/winter-pond-layout.json").read_text())
DEG = math.pi / 180

bpy.ops.wm.open_mainfile(filepath=str(SOURCE))
scene = bpy.context.scene
depsgraph = bpy.context.evaluated_depsgraph_get()


def three_angle_to_blender(angle_deg, distance):
    a = angle_deg * DEG
    return Vector((math.sin(a) * distance, -math.cos(a) * distance))


def world_bounds(obj):
    corners = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    lo = Vector(tuple(min(c[i] for c in corners) for i in range(3)))
    hi = Vector(tuple(max(c[i] for c in corners) for i in range(3)))
    return lo, hi


def delete(objs):
    for o in list(objs):
        bpy.data.objects.remove(o, do_unlink=True)


# ---------------------------------------------------------------- triage
old_terrain = None
lodge, mountains, conifers, doomed = [], [], [], []
for o in list(scene.objects):
    role = o.get("bluehourRole")
    if o.type != "MESH":
        doomed.append(o)
        continue
    if role == "terrain":
        old_terrain = o
        continue
    if role == "mountain":
        mountains.append(o)
        continue
    if role == "conifer":
        conifers.append(o)
        continue
    if role in {"venue", "window", "roof", "lantern"}:
        lo, hi = world_bounds(o)
        if lo.y >= 10.8 and hi.y <= 26 and lo.x >= -20 and hi.x <= 8:
            lodge.append(o)
            continue
    doomed.append(o)
delete(doomed)

# Sample the old basin before it goes: the far slopes keep its shape.
old_bvh = BVHTree.FromObject(old_terrain, depsgraph)
mountain_bvhs = [BVHTree.FromObject(m, depsgraph) for m in mountains]


def sample(bvh, x, y):
    hit = bvh.ray_cast(Vector((x, y, 500.0)), Vector((0, 0, -1)), 1000.0)
    return hit[0].z if hit[0] is not None else None


# ---------------------------------------------------------------- lodge
L = LAYOUT["lodge"]
old_centre = Vector((L["sourceFacadeCentre"][0], L["sourceFacadeCentre"][1], 0))
new_centre2 = three_angle_to_blender(L["angle"], L["distance"])
new_centre = Vector((new_centre2.x, new_centre2.y, 0))
lodge_matrix = (
    Matrix.Translation(new_centre)
    @ Matrix.Rotation(L["rotationDegrees"] * DEG, 4, "Z")
    @ Matrix.Translation(-old_centre)
)
for o in lodge:
    o.matrix_world = lodge_matrix @ o.matrix_world
lodge_inverse = lodge_matrix.inverted()


def in_lodge_footprint(x, y, pad):
    """Distance-style test in the lodge's source frame (facade at y = 13)."""
    p = lodge_inverse @ Vector((x, y, 0))
    dx = max(abs(p.x - (-6)) - 13.6, 0)
    dy = max(10.6 - p.y, p.y - 25.4, 0)
    return math.hypot(dx, dy) <= pad, math.hypot(dx, dy)


# ---------------------------------------------------------------- terrain
def smoothstep(e0, e1, x):
    t = min(max((x - e0) / (e1 - e0), 0.0), 1.0)
    return t * t * (3 - 2 * t)


FLAT = LAYOUT["flatGroundRadius"]


def drift(x, y):
    """Wind-laid drifts: long soft ridges across the wind plus rounder humps."""
    p = Vector((x * 0.055, y * 0.11, 0.37))
    ridges = noise.noise(p, noise_basis="PERLIN_ORIGINAL")
    humps = noise.noise(Vector((x * 0.13, y * 0.13, 4.1)), noise_basis="PERLIN_ORIGINAL")
    fine = noise.noise(Vector((x * 0.4, y * 0.4, 9.7)), noise_basis="PERLIN_ORIGINAL")
    return 0.55 * (0.5 + 0.5 * ridges) + 0.35 * (0.5 + 0.5 * humps) + 0.06 * fine


def ground_height(x, y):
    r = math.hypot(x, y)
    near = -0.03 + smoothstep(FLAT, FLAT + 9, r) * drift(x, y) * 1.1
    old = sample(old_bvh, x, y)
    far_w = smoothstep(42, 75, r)
    h = near if old is None else near * (1 - far_w) + max(old, near) * far_w
    inside, d = in_lodge_footprint(x, y, 4.0)
    if inside or d < 4.0:
        h = h * smoothstep(0.5, 4.0, d) + (-0.02) * (1 - smoothstep(0.5, 4.0, d))
    return h


rings = [i * 0.75 for i in range(1, 61)]  # to 45 m
while rings[-1] < 420:
    rings.append(rings[-1] * 1.11)
rings[-1] = 420
SEGMENTS = 176
bm = bmesh.new()
uv_layer = bm.loops.layers.uv.new("UVMap")
centre = bm.verts.new((0, 0, -0.03))
grid = []
for r in rings:
    row = []
    for s in range(SEGMENTS):
        a = s / SEGMENTS * math.tau
        x, y = math.cos(a) * r, math.sin(a) * r
        row.append(bm.verts.new((x, y, ground_height(x, y))))
    grid.append(row)
for s in range(SEGMENTS):
    bm.faces.new((centre, grid[0][s], grid[0][(s + 1) % SEGMENTS]))
for i in range(len(rings) - 1):
    for s in range(SEGMENTS):
        n = (s + 1) % SEGMENTS
        bm.faces.new((grid[i][s], grid[i + 1][s], grid[i + 1][n], grid[i][n]))
for face in bm.faces:
    for loop in face.loops:
        co = loop.vert.co
        loop[uv_layer].uv = (co.x / 5.0, co.y / 5.0)
terrain_mesh = bpy.data.meshes.new("Winter pond snow ground")
bm.to_mesh(terrain_mesh)
bm.free()
for poly in terrain_mesh.polygons:
    poly.use_smooth = True
terrain = bpy.data.objects.new("WinterPond_terrain", terrain_mesh)
scene.collection.objects.link(terrain)
terrain_mesh.materials.append(old_terrain.data.materials[0])
terrain["bluehourRole"] = "terrain"
snow_material = old_terrain.data.materials[0]
snow_material.name = "Winter pond snow"
delete([old_terrain])
terrain_bvh = BVHTree.FromObject(terrain, bpy.context.evaluated_depsgraph_get())


def surface_height(x, y):
    best = sample(terrain_bvh, x, y) or 0.0
    for bvh in mountain_bvhs:
        h = sample(bvh, x, y)
        if h is not None:
            best = max(best, h)
    return best


# ---------------------------------------------------------------- materials
def principled(name, color, roughness, metallic=0.0, emission=None, strength=0.0, double=False):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1)
        bsdf.inputs["Emission Strength"].default_value = strength
    mat.use_backface_culling = not double
    return mat


def srgb(hexcode):
    v = [int(hexcode[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in v)


NEEDLES = principled("Spruce needles", srgb("#1b2a26"), 0.86, double=True)
BOUGH_SNOW = principled("Bough snow", srgb("#e6eef8"), 0.78, double=True)
BARK = principled("Spruce bark", srgb("#2a2019"), 0.9)
DISTANT = principled("Distant spruce", srgb("#25384a"), 0.95)
IRON = principled("Forged iron", srgb("#23201e"), 0.55, metallic=0.75)
EMBERS = principled("Basket embers", srgb("#3a1206"), 0.8, emission=srgb("#ff6a1c"), strength=6.0)
LARCH = principled("Weathered larch", srgb("#6b5845"), 0.85)
LOG_BARK = principled("Birch log bark", srgb("#4a3c31"), 0.92)
LOG_CUT = principled("Split log face", srgb("#a68661"), 0.8)
WOOL = principled("Red wool blanket", srgb("#7c1f26"), 1.0)
GLOW = principled("Lantern glass", srgb("#ffcf8a"), 0.3, emission=srgb("#ffad55"), strength=5.0)
CAP_SNOW = principled("Cap snow", srgb("#e8f0fa"), 0.8)


def mesh_object(name, bm, materials, parent=None):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for m in materials:
        mesh.materials.append(m)
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


# ---------------------------------------------------------------- spruces
def build_spruce(name, seed, height=12.0):
    """A spruce of drooping boughs, each carrying a lumpy load of snow."""
    rng = random.Random(seed)
    bm = bmesh.new()
    # Trunk.
    trunk = bmesh.ops.create_cone(
        bm, cap_ends=False, segments=6, radius1=0.2, radius2=0.03, depth=height * 0.98
    )
    for v in trunk["verts"]:
        v.co.z += height * 0.49
    for f in bm.faces:
        f.material_index = 2
    tiers = int(height * 1.5)
    for t_index in range(tiers):
        t = t_index / (tiers - 1)
        z = height * (0.1 + 0.84 * t) + rng.uniform(-0.1, 0.1)
        reach = (1 - t) ** 0.92 * height * 0.3 + 0.3
        count = max(5, int(9 - 4 * t))
        for b in range(count):
            phi = (b + rng.uniform(-0.3, 0.3)) / count * math.tau + t_index * 1.7
            length = reach * rng.uniform(0.82, 1.08)
            droop = rng.uniform(0.28, 0.45) * length
            d = Vector((math.cos(phi), math.sin(phi), 0))
            side = Vector((-d.y, d.x, 0))
            steps = 4
            centre_line, left, right, s_left, s_right, s_mid = [], [], [], [], [], []
            for k in range(steps + 1):
                s = k / steps
                c = d * (0.15 + s * length) + Vector((0, 0, z - droop * s * s))
                w = (0.25 + 0.75 * math.sin(math.pi * min(s * 0.85 + 0.1, 1.0))) * length * 0.34
                jag = rng.uniform(0.75, 1.15)
                edge_drop = 0.18 * w + 0.05
                centre_line.append(bm.verts.new(c))
                left.append(bm.verts.new(c + side * w * jag - Vector((0, 0, edge_drop))))
                right.append(bm.verts.new(c - side * w * jag * rng.uniform(0.85, 1.1) - Vector((0, 0, edge_drop))))
                lift = 0.07 + 0.05 * math.sin(math.pi * s)
                sw = w * (0.62 if k < steps else 0.3)
                bump = rng.uniform(0.0, 0.05)
                s_mid.append(bm.verts.new(c + Vector((0, 0, lift + 0.05 + bump))))
                s_left.append(bm.verts.new(c + side * sw + Vector((0, 0, lift - 0.06 * sw))))
                s_right.append(bm.verts.new(c - side * sw + Vector((0, 0, lift - 0.06 * sw))))
            for k in range(steps):
                for a_, b_ in ((left, centre_line), (centre_line, right)):
                    f = bm.faces.new((a_[k], a_[k + 1], b_[k + 1], b_[k]))
                    f.material_index = 0
                for a_, b_ in ((s_left, s_mid), (s_mid, s_right)):
                    f = bm.faces.new((a_[k], a_[k + 1], b_[k + 1], b_[k]))
                    f.material_index = 1
    # Leader and its snow tuft.
    top = bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=0.32, radius2=0.0, depth=height * 0.12)
    for v in top["verts"]:
        v.co.z += height * 0.95
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    obj = mesh_object(name, bm, [NEEDLES, BOUGH_SNOW, BARK])
    for poly in obj.data.polygons:
        poly.use_smooth = False
    obj["bluehourRole"] = "spruce"
    return obj


spruce_templates = [build_spruce(f"WinterPond_spruce_{i}", 700 + i * 31) for i in range(3)]

P = LAYOUT["pines"]
rng = random.Random(P["seed"])
placed = []


def angle_skipped(angle):
    return any(lo <= angle <= hi for lo, hi in P["skipSectors"])


attempts = 0
while len(placed) < P["nearCount"] and attempts < 5000:
    attempts += 1
    angle = rng.uniform(-180, 180)
    if angle_skipped(angle):
        continue
    r = rng.uniform(*P["nearRing"])
    pos = three_angle_to_blender(angle, r)
    if in_lodge_footprint(pos.x, pos.y, 5.0)[0]:
        continue
    if any((pos - q).length < 4.6 for q in placed):
        continue
    placed.append(pos)
for index, pos in enumerate(placed):
    template = spruce_templates[index % 3]
    inst = bpy.data.objects.new(f"WinterPond_spruce_near_{index}", template.data)
    scene.collection.objects.link(inst)
    scale = rng.uniform(0.75, 1.3)
    inst.location = (pos.x, pos.y, surface_height(pos.x, pos.y) - 0.15)
    inst.rotation_euler = (0, 0, rng.uniform(0, math.tau))
    inst.scale = (scale * rng.uniform(0.9, 1.1), scale * rng.uniform(0.9, 1.1), scale)
    inst["bluehourRole"] = "spruce"
for t in spruce_templates:
    t.location = (0, 0, -200)  # hidden source, dropped below

# Middle depth: the shipped Meshy conifers that stand far enough out.
for o in list(conifers):
    lo, hi = world_bounds(o)
    c = (lo + hi) / 2
    if math.hypot(c.x, c.y) < P["middleMinimum"] or in_lodge_footprint(c.x, c.y, 4.0)[0]:
        delete([o])

# Far depth: a pale line of simple spruces on the basin's lower slopes.
bm = bmesh.new()
for k, (r1, z0, z1) in enumerate(((1.0, 0.6, 4.8), (0.72, 3.6, 7.6), (0.42, 6.6, 10.0))):
    cone = bmesh.ops.create_cone(bm, cap_ends=False, segments=7, radius1=r1 * 2.3, radius2=0.0, depth=z1 - z0)
    for v in cone["verts"]:
        v.co.z += (z0 + z1) / 2
distant = mesh_object("WinterPond_far_spruce", bm, [DISTANT])
distant["bluehourRole"] = "farSpruce"
count = 0
attempts = 0
far_rng = random.Random(P["seed"] + 1)
while count < P["farCount"] and attempts < 4000:
    attempts += 1
    angle = far_rng.uniform(-180, 180)
    r = far_rng.uniform(*P["farRing"])
    pos = three_angle_to_blender(angle, r)
    h = surface_height(pos.x, pos.y)
    if h > 24:
        continue
    inst = bpy.data.objects.new(f"WinterPond_far_spruce_{count}", distant.data)
    scene.collection.objects.link(inst)
    s = far_rng.uniform(0.8, 1.5)
    inst.location = (pos.x, pos.y, h - 0.3)
    inst.scale = (s, s, s * far_rng.uniform(0.9, 1.3))
    inst["bluehourRole"] = "farSpruce"
    count += 1
distant.location = (0, 0, -300)

# ---------------------------------------------------------------- edge pieces
def empty(name):
    e = bpy.data.objects.new(name, None)
    scene.collection.objects.link(e)
    e["winterEdge"] = name
    return e


def box(bm, centre, size, rot_z=0.0):
    geom = bmesh.ops.create_cube(bm, size=1.0)
    m = Matrix.Translation(centre) @ Matrix.Rotation(rot_z, 4, "Z") @ Matrix.Diagonal((*size, 1))
    bmesh.ops.transform(bm, matrix=m, verts=geom["verts"])
    return geom


def cylinder(bm, centre, radius, depth, segments=10, axis="Z", r2=None):
    geom = bmesh.ops.create_cone(
        bm, cap_ends=True, segments=segments, radius1=radius, radius2=radius if r2 is None else r2, depth=depth
    )
    rot = Matrix.Identity(4)
    if axis == "X":
        rot = Matrix.Rotation(math.pi / 2, 4, "Y")
    bmesh.ops.transform(bm, matrix=Matrix.Translation(centre) @ rot, verts=geom["verts"])
    return geom


def set_material(geom, index):
    faces = geom.get("faces")
    if faces is None:
        verts = set(geom["verts"])
        faces = {f for v in verts for f in v.link_faces}
    for f in faces:
        f.material_index = index


# Fire basket: a forged iron cage on three legs, embers glowing in it.
basket = empty("Winter_Edge_FireBasket")
bm = bmesh.new()
for i in range(3):
    a = i / 3 * math.tau
    top = Vector((math.cos(a) * 0.2, math.sin(a) * 0.2, 0.78))
    foot = Vector((math.cos(a) * 0.42, math.sin(a) * 0.42, 0.0))
    mid = (top + foot) / 2
    length = (top - foot).length
    g = cylinder(bm, Vector((0, 0, 0)), 0.022, length, segments=6)
    direction = (top - foot).normalized()
    rot = direction.to_track_quat("Z", "Y").to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=Matrix.Translation(mid) @ rot, verts=g["verts"])
    set_material(g, 0)
for z, r in ((0.78, 0.22), (0.95, 0.32), (1.12, 0.4)):
    ring = bmesh.ops.create_circle(bm, cap_ends=False, segments=16, radius=r)
    for v in ring["verts"]:
        v.co.z += z
    ext = bmesh.ops.extrude_edge_only(bm, edges=[e for e in bm.edges if all(v in ring["verts"] for v in e.verts)])
    verts = [e for e in ext["geom"] if isinstance(e, bmesh.types.BMVert)]
    for v in verts:
        v.co.z += 0.035
    for f in [e for e in ext["geom"] if isinstance(e, bmesh.types.BMFace)]:
        f.material_index = 0
for i in range(12):
    a = i / 12 * math.tau
    lo = Vector((math.cos(a) * 0.22, math.sin(a) * 0.22, 0.78))
    hi = Vector((math.cos(a) * 0.42, math.sin(a) * 0.42, 1.16))
    g = box(bm, (lo + hi) / 2, (0.025, 0.012, (hi - lo).length), 0.0)
    direction = (hi - lo).normalized()
    rot = direction.to_track_quat("Z", "Y").to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=Matrix.Translation((lo + hi) / 2) @ rot @ Matrix.Translation(-(lo + hi) / 2), verts=g["verts"])
    set_material(g, 0)
g = cylinder(bm, Vector((0, 0, 0.86)), 0.3, 0.14, segments=12, r2=0.36)
set_material(g, 1)
mesh_object("Winter_Edge_FireBasket_mesh", bm, [IRON, EMBERS], parent=basket)

# Lantern on a short post, a cap of snow on top.
lantern = empty("Winter_Edge_Lantern")
bm = bmesh.new()
set_material(box(bm, Vector((0, 0, 0.47)), (0.1, 0.1, 0.94)), 0)
set_material(box(bm, Vector((0, 0, 1.06)), (0.2, 0.2, 0.26)), 1)
for sx in (-1, 1):
    for sy in (-1, 1):
        set_material(box(bm, Vector((sx * 0.1, sy * 0.1, 1.06)), (0.025, 0.025, 0.28)), 2)
set_material(box(bm, Vector((0, 0, 1.21)), (0.26, 0.26, 0.04)), 2)
set_material(box(bm, Vector((0, 0, 1.25)), (0.22, 0.22, 0.06)), 3)
mesh_object("Winter_Edge_Lantern_mesh", bm, [LARCH, GLOW, IRON, CAP_SNOW], parent=lantern)

# Split-log bench with a red wool blanket thrown over one end. The sitter
# faces the pond: in the runtime frame the pond is local -z, Blender +y.
bench = empty("Winter_Edge_Bench")
bm = bmesh.new()
seat = bmesh.ops.create_cone(bm, cap_ends=True, segments=12, radius1=0.21, radius2=0.21, depth=1.9)
bmesh.ops.transform(bm, matrix=Matrix.Translation((0, 0, 0.36)) @ Matrix.Rotation(math.pi / 2, 4, "Y"), verts=seat["verts"])
bmesh.ops.bisect_plane(bm, geom=list(bm.verts) + list(bm.edges) + list(bm.faces), plane_co=(0, 0, 0.4), plane_no=(0, 0, 1), clear_outer=True)
cap = bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)
for f in bm.faces:
    f.material_index = 0
for f in cap["faces"]:
    f.material_index = 1
for x in (-0.62, 0.62):
    set_material(cylinder(bm, Vector((x, 0, 0.13)), 0.15, 0.26, segments=9), 0)
# Blanket: across the left half, folded down the pond-facing side.
blanket = bmesh.new()
cols, rows = 6, 7
verts = []
for j in range(rows + 1):
    row = []
    for i in range(cols + 1):
        x = -0.92 + i / cols * 0.78
        t = j / rows
        # 0..0.45 lies on the seat (y from -0.2 to +0.2), then drapes down the front.
        if t < 0.55:
            y = -0.22 + t / 0.55 * 0.44
            z = 0.42 + 0.012 * math.sin(i * 1.7 + j)
        else:
            u = (t - 0.55) / 0.45
            y = 0.22 + 0.06 * math.sin(u * math.pi * 0.5) + 0.02 * math.sin(i * 2.1)
            z = 0.42 - u * 0.3
        row.append(blanket.verts.new((x, y, z)))
    verts.append(row)
for j in range(rows):
    for i in range(cols):
        blanket.faces.new((verts[j][i], verts[j][i + 1], verts[j + 1][i + 1], verts[j + 1][i]))
bmesh.ops.solidify(blanket, geom=blanket.faces[:], thickness=0.025)
for f in blanket.faces:
    f.material_index = 2
tmp = bpy.data.meshes.new("tmp-blanket")
blanket.to_mesh(tmp)
blanket.free()
bm.from_mesh(tmp)
bpy.data.meshes.remove(tmp)
set_material(box(bm, Vector((0.45, 0, 0.415)), (0.9, 0.3, 0.035)), 3)
mesh_object("Winter_Edge_Bench_mesh", bm, [LOG_BARK, LOG_CUT, WOOL, CAP_SNOW], parent=bench)

for e in (basket, lantern, bench):
    e.location = (0, 0, 0)

# ---------------------------------------------------------------- export
for o in lodge:
    o["bluehourRole"] = "lodge" if o.get("bluehourRole") == "venue" else o.get("bluehourRole")
buckets = {}
for o in lodge:
    key = (o["bluehourRole"], tuple(m.name for m in o.data.materials))
    buckets.setdefault(key, []).append(o)
for (role, _), items in buckets.items():
    bpy.ops.object.select_all(action="DESELECT")
    for o in items:
        o.select_set(True)
    bpy.context.view_layer.objects.active = items[0]
    if len(items) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = f"WinterPond_{role}_{len(o.data.vertices)}"
    o["bluehourRole"] = role

for t in spruce_templates:
    bpy.data.objects.remove(t, do_unlink=True)
bpy.data.objects.remove(distant, do_unlink=True)

bpy.ops.object.select_all(action="DESELECT")
for o in scene.objects:
    o.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=str(OUT),
    export_format="GLB",
    use_selection=True,
    export_extras=True,
    export_animations=False,
    export_lights=False,
    export_cameras=False,
    export_tangents=False,
)

summary = {
    "objects": len(scene.objects),
    "nearSpruces": len(placed),
    "farSpruces": count,
    "lodgeFacadeCentre": [new_centre.x, -new_centre.y],
    "triangles": sum(
        sum(len(p.vertices) - 2 for p in o.data.polygons) for o in scene.objects if o.type == "MESH"
    ),
}
print("WINTERPOND", json.dumps(summary), flush=True)
