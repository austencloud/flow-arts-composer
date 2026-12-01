"""Build the Autumn clearing (2026-11-25 lift) in Blender, headless.

A clearing in an autumn wood in the last ten minutes of sun. This script
authors everything static: the terrain with its relief, roots, fallen logs,
leaf litter, the tree families (EZ-Tree geometry from
scripts/build-autumn-clearing-trees.mjs) in three woodland depths, the hill
line, the cabin, the mushrooms and the owl. It replaces the Meshy-era
scripts/build-autumn-environment.py, which stays untouched beside it.

What it does NOT author (runtime owns it, because it moves or grows):
the dance floor (grows with the stage radius), the sky and sun, the lights,
the lantern string, leaves falling, smoke, mist and fireflies.

The layout comes from scripts/autumn-clearing-layout.json, shared with the
runtime. Fixed things (great tree and roots, pond, cabin, near trees) stand
clear of a 16 m stage radius; the ground is flat out to flatGroundRadius.
Edge things (the two logs, the stump and owl, the fairy ring and the
mushrooms on them) are authored about their own origin under an empty named
Autumn_Edge_<Id>, with +X along the rim and -Y away from the stage; the
runtime (autumn-edge-items.ts) moves each one to its distance from the rim.

Coordinates: Blender X right, Y away from the default camera, Z up. The glTF
exporter writes runtime (x, z, -y). The layout JSON is in runtime (x, z), so
Blender (x, y) = (x, -z).

Run:  blender -b --factory-startup --python scripts/build-autumn-clearing.py
Then: node scripts/optimize-autumn-clearing-glb.mjs
"""
import bpy
import bmesh
import json
import math
import random
from pathlib import Path
from mathutils import Vector, noise

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "blender/autumn-clearing/ez-tree-assets"
RAW_GLB = ROOT / "blender/autumn-clearing/autumn-clearing_raw.glb"
CLEARING = json.loads((ROOT / "scripts/autumn-clearing-layout.json").read_text())
FIXED = CLEARING["fixed"]
EDGE = CLEARING["edge"]
MUSHROOMS = CLEARING["mushrooms"]
CLEARANCE = CLEARING["fixedClearance"]
FLAT = CLEARING["flatGroundRadius"]


def bl(x, z):
    """Runtime ground (x, z) to Blender (x, y)."""
    return (x, -z)

# Runtime sun azimuth: 25 degrees right of straight back, 7 degrees up. Only
# used here to keep a clear lane so the low sun reaches the floor between the
# trunks; the runtime vector (autumn-sun.ts) owns the actual light.
SUN_AZIMUTH = math.radians(25.0)
SUN_LANE = Vector((math.sin(SUN_AZIMUTH), math.cos(SUN_AZIMUTH)))

POND = (*bl(FIXED["pond"]["x"], FIXED["pond"]["z"]), FIXED["pond"]["radiusX"], FIXED["pond"]["radiusZ"])
GREAT_TREE = bl(FIXED["greatTree"]["x"], FIXED["greatTree"]["z"])
CABIN = bl(FIXED["cabin"]["x"], FIXED["cabin"]["z"])
CABIN_YAW = math.radians(FIXED["cabin"]["yaw"])
PATH = [bl(x, z) for x, z in FIXED["path"]]

rng = random.Random(20261125)


def reset():
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for blocks in (bpy.data.meshes, bpy.data.materials, bpy.data.images):
        for block in list(blocks):
            blocks.remove(block)


def smoothstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def fbm(x, y, octaves=4):
    total, amp, freq = 0.0, 1.0, 1.0
    for _ in range(octaves):
        total += amp * noise.noise(Vector((x * freq, y * freq, 0.37)))
        amp *= 0.5
        freq *= 2.03
    return total


def segment_distance(px, py, path):
    best = 1e9
    for (ax, ay), (bx, by) in zip(path, path[1:]):
        dx, dy = bx - ax, by - ay
        t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
        best = min(best, math.hypot(px - ax - dx * t, py - ay - dy * t))
    return best


def pond_distance(x, y):
    cx, cy, rx, ry = POND
    return math.hypot((x - cx) / rx, (y - cy) / ry)


def terrain_height(x, y):
    r = math.hypot(x, y)
    # Flat inside FLAT: the floor and everything at its edge may stand anywhere
    # in there as the cast grows.
    rolling = smoothstep(FLAT, FLAT + 12.0, r) * (fbm(x * 0.045, y * 0.045) * 2.0 + 0.35)
    rise = smoothstep(24.0, 70.0, r) * 2.4
    # Hill line beyond the woods; kept low in the sun's direction so the low
    # sun still reaches the clearing.
    toward_sun = max(0.0, (x * SUN_LANE.x + y * SUN_LANE.y) / max(r, 1e-6))
    hill_height = 15.0 + fbm(x * 0.012 + 3.1, y * 0.012) * 9.0
    hill_height *= 1.0 - 0.6 * smoothstep(0.93, 0.995, toward_sun)
    hills = smoothstep(85.0, 135.0, r) * hill_height
    h = rolling + rise + hills
    # Small hummocks of litter and soil inside the wood.
    h += smoothstep(FLAT, FLAT + 5.0, r) * 0.18 * fbm(x * 0.6, y * 0.6, 2)
    # The pond's basin: a shallow shore, then a bowl under the water line.
    d = pond_distance(x, y)
    shore = smoothstep(1.0, 1.9, d)
    h = h * shore + (1 - shore) * (-0.06)
    if d < 1.05:
        h -= (1.0 - smoothstep(0.35, 1.05, d)) * 0.85 + 0.2 * (1.05 - d)
    # The path is packed flat.
    p = segment_distance(x, y, PATH)
    h = h * smoothstep(0.7, 2.2, p) + (1 - smoothstep(0.7, 2.2, p)) * min(h, 0.06)
    # Cabin pad.
    c = math.hypot(x - CABIN[0], y - CABIN[1])
    pad = smoothstep(4.0, 6.5, c)
    h = h * pad + (1 - pad) * 0.05
    return h


def terrain_colour(x, y, h):
    r = math.hypot(x, y)
    n1 = fbm(x * 0.18 + 11.0, y * 0.18)
    n2 = fbm(x * 0.07 - 4.0, y * 0.07 + 9.0)
    litter = Vector((0.30, 0.13, 0.045))
    red = Vector((0.36, 0.085, 0.03))
    gold = Vector((0.46, 0.27, 0.06))
    moss = Vector((0.13, 0.15, 0.045))
    earth = Vector((0.19, 0.125, 0.075))
    c = litter.lerp(red, smoothstep(0.0, 0.55, n1))
    c = c.lerp(gold, smoothstep(0.1, 0.7, -n1) * 0.7)
    # Moss on the cooler, shaded side and in the hollows.
    moss_amount = smoothstep(0.05, 0.5, n2) * (0.35 + 0.65 * smoothstep(FLAT - 4.0, FLAT + 2.0, r)) * 0.85
    c = c.lerp(moss, moss_amount)
    # The trampled ring round the floor is runtime (it follows the rim);
    # the path is bare earth.
    path = 1.0 - smoothstep(0.45, 1.5, segment_distance(x, y, PATH) + n1 * 0.25)
    c = c.lerp(earth * 1.08, path * 0.9)
    d = pond_distance(x, y)
    c = c.lerp(Vector((0.07, 0.06, 0.04)), 1.0 - smoothstep(0.95, 1.35, d))
    # Far ground and hills read through fog; keep them a little lighter.
    c = c.lerp(Vector((0.32, 0.18, 0.08)), smoothstep(40.0, 120.0, r) * 0.5)
    return c


def material(name, colour, roughness=0.9, emission=None, strength=0.0, alpha=False):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*colour, 1.0)
    shader.inputs["Roughness"].default_value = roughness
    if emission:
        shader.inputs["Emission Color"].default_value = (*emission, 1.0)
        shader.inputs["Emission Strength"].default_value = strength
    return mat


def make_object(name, verts, faces, mat, colours=None, normals=None, uvs=None,
                smooth=True, parent=None):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    mesh.materials.append(mat)
    for poly in mesh.polygons:
        poly.use_smooth = smooth
    if colours is not None:
        attr = mesh.color_attributes.new("Col", "BYTE_COLOR", "POINT")
        for i, c in enumerate(colours):
            attr.data[i].color = (c[0], c[1], c[2], 1.0)
        mesh.color_attributes.active_color = attr
    if uvs is not None:
        layer = mesh.uv_layers.new(name="UVMap")
        for loop in mesh.loops:
            layer.data[loop.index].uv = uvs[loop.vertex_index]
    if normals is not None:
        mesh.normals_split_custom_set_from_vertices(normals)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def empty(name, location, parent=None):
    obj = bpy.data.objects.new(name, None)
    obj.location = location
    bpy.context.scene.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


# ---------------------------------------------------------------- materials

def leaf_material(name):
    """Sprig atlas recoloured to a neutral luminance; vertex colour paints it."""
    source = bpy.data.images.get("autumn-leaf-sprig")
    if source is None:
        source = bpy.data.images.load(str(ASSETS / "oak_color.png"))
        source.scale(512, 512)
        px = list(source.pixels)
        for i in range(0, len(px), 4):
            r, g, b = px[i], px[i + 1], px[i + 2]
            lum = 0.3 * r + 0.59 * g + 0.11 * b
            # Leaves come out near white with their veins; the twig stays dark.
            value = min(1.0, max(0.0, (lum - 0.06) * 2.1))
            px[i] = px[i + 1] = px[i + 2] = value
        source.pixels[:] = px
        source.name = "autumn-leaf-sprig"
        source.pack()
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    shader = nodes.get("Principled BSDF")
    tex = nodes.new("ShaderNodeTexImage")
    tex.image = source
    links.new(tex.outputs["Color"], shader.inputs["Base Color"])
    cutoff = nodes.new("ShaderNodeMath")
    cutoff.operation = "GREATER_THAN"
    cutoff.inputs[1].default_value = 0.42
    links.new(tex.outputs["Alpha"], cutoff.inputs[0])
    links.new(cutoff.outputs[0], shader.inputs["Alpha"])
    shader.inputs["Roughness"].default_value = 0.78
    mat.use_backface_culling = False
    return mat


MAT = {}


def build_materials():
    MAT["leaves"] = leaf_material("Autumn_Leaves")
    MAT["litter"] = leaf_material("Autumn_Litter")
    MAT["bark"] = material("Autumn_Bark", (0.16, 0.12, 0.095), 0.92)
    MAT["terrain"] = material("Autumn_Terrain", (1, 1, 1), 0.95)
    MAT["log"] = material("Autumn_Log", (0.2, 0.15, 0.11), 0.9)
    MAT["cabin"] = material("Autumn_Cabin_Logs", (0.24, 0.16, 0.1), 0.85)
    MAT["roof"] = material("Autumn_Cabin_Roof", (0.14, 0.12, 0.1), 0.9)
    MAT["stone"] = material("Autumn_Stone", (0.3, 0.28, 0.26), 0.9)
    MAT["window"] = material(
        "Autumn_Cabin_Window", (0.1, 0.06, 0.02), 0.5, (1.0, 0.62, 0.26), 3.0
    )
    MAT["lamp"] = material(
        "Autumn_Porch_Lamp", (0.1, 0.06, 0.02), 0.5, (1.0, 0.72, 0.38), 4.0
    )
    MAT["cap_champignon"] = material("Autumn_Mushroom_Cap_Champignon", (0.62, 0.48, 0.32), 0.7)
    MAT["cap_amethyst"] = material("Autumn_Mushroom_Cap_Amethyst", (0.36, 0.17, 0.42), 0.6)
    MAT["cap_honey"] = material("Autumn_Mushroom_Cap_Honey", (0.66, 0.4, 0.12), 0.6)
    MAT["stem"] = material("Autumn_Mushroom_Stem", (0.62, 0.56, 0.46), 0.85)


# ------------------------------------------------------------------ terrain

def build_terrain():
    rings = []
    r = 0.0
    step = 0.32
    while r < 165.0:
        rings.append(r)
        r += step
        step = min(4.5, step * (1.045 if r > 8 else 1.0))
    segments = 224
    verts, colours, faces = [(0.0, 0.0, terrain_height(0, 0))], [], []
    colours.append(terrain_colour(0, 0, 0))
    for ring in rings[1:]:
        for s in range(segments):
            a = 2 * math.pi * s / segments
            x, y = math.cos(a) * ring, math.sin(a) * ring
            h = terrain_height(x, y)
            verts.append((x, y, h))
            colours.append(terrain_colour(x, y, h))
    for s in range(segments):
        faces.append((0, 1 + s, 1 + (s + 1) % segments))
    for ring_index in range(len(rings) - 2):
        base = 1 + ring_index * segments
        nxt = base + segments
        for s in range(segments):
            s2 = (s + 1) % segments
            faces.append((base + s, nxt + s, nxt + s2, base + s2))
    obj = make_object("Autumn_Terrain", verts, faces, MAT["terrain"], colours)
    return obj


# -------------------------------------------------------------------- tubes

def tube(path_points, radii, sides=7):
    verts, faces = [], []
    count = len(path_points)
    for i, (p, radius) in enumerate(zip(path_points, radii)):
        p = Vector(p)
        tangent = (Vector(path_points[min(i + 1, count - 1)]) - Vector(path_points[max(i - 1, 0)])).normalized()
        side = tangent.cross(Vector((0, 0, 1)))
        if side.length < 1e-4:
            side = Vector((1, 0, 0))
        side.normalize()
        up = side.cross(tangent).normalized()
        for s in range(sides):
            a = 2 * math.pi * s / sides
            verts.append(tuple(p + (side * math.cos(a) + up * math.sin(a)) * radius))
    for i in range(count - 1):
        for s in range(sides):
            a, b = i * sides + s, i * sides + (s + 1) % sides
            faces.append((a, b, b + sides, a + sides))
    return verts, faces


def merge(parts):
    verts, faces = [], []
    for v, f in parts:
        offset = len(verts)
        verts.extend(v)
        faces.extend(tuple(i + offset for i in face) for face in f)
    return verts, faces


def build_roots():
    parts = []
    gx, gy = GREAT_TREE
    for i in range(8):
        a = i * 2 * math.pi / 8 + rng.uniform(-0.25, 0.25)
        length = rng.uniform(2.6, 4.4)
        # A root reaching toward the stage stops where the clearing begins.
        min_tip = CLEARANCE + 0.4
        while length > 0.6:
            tx = gx + math.cos(a) * (0.7 + length)
            ty = gy + math.sin(a) * (0.7 + length)
            if math.hypot(tx, ty) >= min_tip:
                break
            length -= 0.1
        pts, radii = [], []
        for k in range(9):
            t = k / 8
            d = 0.7 + t * length
            wobble = math.sin(t * 5 + i) * 0.25 * t
            x = gx + math.cos(a + wobble * 0.3) * d
            y = gy + math.sin(a + wobble * 0.3) * d
            z = terrain_height(x, y) + 0.32 * (1 - t) ** 1.4 - 0.07
            pts.append((x, y, z))
            radii.append(0.36 * (1 - t) ** 1.2 + 0.035)
        parts.append(tube(pts, radii))
    verts, faces = merge(parts)
    return make_object("Autumn_Roots", verts, faces, MAT["bark"])


def edge_root(key):
    """An empty at the origin that the runtime moves to the item's place."""
    return empty(f"Autumn_Edge_{key[0].upper()}{key[1:]}", (0, 0, 0))


def edge_local(centre):
    """Layout edge-local (x along the rim, z away from the stage) to Blender."""
    return Vector((centre[0], -centre[1], 0.0))


def log_mesh(length, radius, seed):
    pts, radii = [], []
    for k in range(10):
        t = k / 9 - 0.5
        pts.append((t * length, 0.0, radius * 0.72))
        radii.append(radius * (1.0 - 0.12 * abs(t) + 0.05 * math.sin(k * 2.1 + seed)))
    v, f = tube(pts, radii, sides=10)
    for end in (0, len(pts) - 1):
        centre = len(v)
        v.append(pts[end])
        ring = end * 10
        for side in range(10):
            f.append((ring + side, ring + (side + 1) % 10, centre))
    return v, f


EDGE_ROOTS = {}


def build_logs():
    for key, seed in (("logA", 0.0), ("logB", 1.3)):
        item = EDGE[key]
        root = edge_root(key)
        EDGE_ROOTS[key] = root
        v, f = log_mesh(item["length"], item["radius"], seed)
        make_object(f"Autumn_Logs_{key[-1]}", v, f, MAT["log"], parent=root)
    # The stump the owl sits on.
    root = edge_root("stump")
    EDGE_ROOTS["stump"] = root
    pts = [(0, 0, -0.1), (0, 0, 0.35), (0, 0, 0.62)]
    v, f = tube(pts, [0.42, 0.34, 0.31], sides=10)
    centre = len(v)
    v.append(pts[-1])
    for side in range(10):
        f.append((20 + side, 20 + (side + 1) % 10, centre))
    make_object("Autumn_Logs_Stump", v, f, MAT["log"], parent=root)
    empty("Autumn_Anchor_Owl", (0, 0, 0.62), parent=root)
    EDGE_ROOTS["fairyRing"] = edge_root("fairyRing")


# -------------------------------------------------------------------- trees

TREE_DATA = {}


def tree_meshes(variant, palette):
    """Wood and leaf meshes for one EZ-Tree variant, normalised to 1 m tall."""
    if variant in TREE_DATA:
        return TREE_DATA[variant]
    data = json.loads((ASSETS / f"{variant}.json").read_text())
    height = data["height"]
    out = {}
    raw = data["wood"]
    c = raw["verts"]
    verts = [(c[i] / height, -c[i + 2] / height, c[i + 1] / height) for i in range(0, len(c), 3)]
    flared = []
    for x, y, z in verts:
        t = max(0.0, min(1.0, z / 0.05))
        falloff = 1 - t * t * (3 - 2 * t)
        flare = 1 + falloff * (0.7 + 0.15 * math.cos(math.atan2(y, x) * 5))
        flared.append((x * flare, y * flare, z))
    faces = [tuple(raw["indices"][i:i + 3]) for i in range(0, len(raw["indices"]), 3)]
    mesh = bpy.data.meshes.new(f"Autumn_Tree_{variant}_Wood")
    mesh.from_pydata(flared, [], faces)
    mesh.update()
    mesh.materials.append(MAT["bark"])
    for p in mesh.polygons:
        p.use_smooth = True
    out["wood"] = mesh

    raw = data["leaves"]
    c = raw["verts"]
    verts = [Vector((c[i] / height, -c[i + 2] / height, c[i + 1] / height)) for i in range(0, len(c), 3)]
    faces = [tuple(raw["indices"][i:i + 3]) for i in range(0, len(raw["indices"]), 3)]
    # Canopy centre: the mean of all cards, a little low so the crown's top
    # and sides face out.
    centre = sum(verts, Vector()) / len(verts)
    centre.z *= 0.9
    span = max((v - centre).length for v in verts)
    colours, normals = [], []
    local = random.Random(hash(variant) & 0xFFFF)
    for q in range(0, len(verts), 4):
        quad = verts[q:q + 4]
        mid = sum(quad, Vector()) / 4
        out_dir = (mid - centre)
        depth = min(1.0, out_dir.length / span)
        base = Vector(local.choice(palette))
        jitter = 0.82 + 0.3 * local.random()
        # Inner sprigs are deeper and redder; outer ones carry the colour.
        shade = 0.5 + 0.5 * smoothstep(0.15, 0.85, depth)
        colour = base * jitter * shade
        n = out_dir.normalized() if out_dir.length > 1e-5 else Vector((0, 0, 1))
        for _ in quad:
            colours.append(tuple(min(1.0, ch) for ch in colour))
            normals.append(tuple(n))
    uv_raw = raw["uvs"]
    uvs = [(uv_raw[i], 1 - uv_raw[i + 1]) for i in range(0, len(uv_raw), 2)]
    mesh = bpy.data.meshes.new(f"Autumn_Tree_{variant}_Leaves")
    mesh.from_pydata([tuple(v) for v in verts], [], faces)
    mesh.update()
    mesh.materials.append(MAT["leaves"])
    attr = mesh.color_attributes.new("Col", "BYTE_COLOR", "POINT")
    for i, col in enumerate(colours):
        attr.data[i].color = (*col, 1.0)
    mesh.color_attributes.active_color = attr
    layer = mesh.uv_layers.new(name="UVMap")
    for loop in mesh.loops:
        layer.data[loop.index].uv = uvs[loop.vertex_index]
    for p in mesh.polygons:
        p.use_smooth = True
    mesh.normals_split_custom_set_from_vertices(normals)
    out["leaves"] = mesh
    TREE_DATA[variant] = out
    return out


ORANGE = (0.95, 0.42, 0.08)
RED = (0.78, 0.13, 0.05)
GOLD = (0.98, 0.7, 0.12)
AMBER = (0.92, 0.55, 0.1)
RUST = (0.6, 0.2, 0.06)
PALETTES = {
    "great-oak": [ORANGE, ORANGE, RED, GOLD, AMBER, RUST],
    "oak-a": [RED, RED, ORANGE, RUST, AMBER],
    "oak-b": [ORANGE, GOLD, AMBER, AMBER, RED],
    "ash": [GOLD, GOLD, AMBER, ORANGE],
    "aspen": [GOLD, GOLD, GOLD, AMBER],
    "far": [ORANGE, AMBER, RED, GOLD, RUST],
}


def place_tree(name, variant, x, y, height, yaw, parent=None):
    meshes = tree_meshes(variant, PALETTES[variant])
    z = terrain_height(x, y) - 0.06
    holder = parent
    objs = []
    for part in ("wood", "leaves"):
        obj = bpy.data.objects.new(f"{name}_{part.title()}", meshes[part])
        bpy.context.scene.collection.objects.link(obj)
        obj.location = (x, y, z)
        obj.rotation_euler = (0, 0, yaw)
        obj.scale = (height, height, height)
        if holder is not None:
            obj.parent = holder[part]
        objs.append(obj)
    return objs


def in_sun_lane(x, y, half_width):
    along = x * SUN_LANE.x + y * SUN_LANE.y
    lateral = abs(x * SUN_LANE.y - y * SUN_LANE.x)
    return along > 0 and lateral < half_width + along * 0.03


def near_woodland_blocked(x, y):
    """Keep the cabin, the pond's shore and the path open."""
    if math.hypot(x - CABIN[0], y - CABIN[1]) < 7.0:
        return True
    if pond_distance(x, y) < 1.6:
        return True
    return segment_distance(x, y, PATH) < 2.2


def build_trees():
    tree = FIXED["greatTree"]
    place_tree("Autumn_GreatTree", "great-oak", *GREAT_TREE, tree["height"], math.radians(tree["yaw"]))
    for index, near_tree in enumerate(FIXED["nearTrees"]):
        a = math.radians(near_tree["angle"])
        x, y = bl(math.sin(a) * near_tree["radius"], math.cos(a) * near_tree["radius"])
        place_tree(f"Autumn_NearTree_{index:02d}", near_tree["variant"], x, y,
                   near_tree["height"], rng.uniform(0, 2 * math.pi))
    # Woodland depths two and three are GPU-instanced per variant.
    groups = {}

    def group(layer, variant):
        key = (layer, variant)
        if key not in groups:
            groups[key] = {
                part: empty(f"Autumn_Wood{layer}_{variant}_{part}", (0, 0, 0))
                for part in ("wood", "leaves")
            }
        return groups[key]

    count = 0
    for layer, (r0, r1, n, variants, heights) in {
        2: (27.0, 40.0, 46, ["oak-a", "oak-b", "ash", "aspen"], (14.0, 19.0)),
        3: (44.0, 72.0, 78, ["far"], (16.0, 23.0)),
    }.items():
        placed = 0
        attempts = 0
        while placed < n and attempts < n * 20:
            attempts += 1
            a = rng.uniform(0, 2 * math.pi)
            r = rng.uniform(r0, r1)
            x, y = math.cos(a) * r, math.sin(a) * r
            if in_sun_lane(x, y, 3.2):
                continue
            # Keep the default camera's near foreground open.
            if layer == 2 and y < -18 and abs(x) < 16:
                continue
            if near_woodland_blocked(x, y):
                continue
            variant = rng.choice(variants)
            place_tree(f"Autumn_Wood{layer}_{count:03d}", variant, x, y,
                       rng.uniform(*heights), rng.uniform(0, 2 * math.pi),
                       parent=group(layer, variant))
            placed += 1
            count += 1


# --------------------------------------------------------------- leaf litter

def drift_weight(x, y):
    """Where fallen leaves gather: against roots, logs, trunks and in hollows."""
    w = 0.12
    gx, gy = GREAT_TREE
    w += 1.4 * (1 - smoothstep(1.0, 6.0, math.hypot(x - gx, y - gy)))
    # Gathered against the near trunks at the clearing's edge.
    w += 0.6 * smoothstep(FLAT - 2.0, FLAT + 2.0, math.hypot(x, y))
    w += 0.7 * smoothstep(0.1, 0.6, fbm(x * 0.25 + 5.0, y * 0.25))
    # Thin on the path and in the pond.
    w *= smoothstep(0.5, 1.4, segment_distance(x, y, PATH))
    w *= smoothstep(1.05, 1.3, pond_distance(x, y))
    # Inside the clearing the litter is thinner; the runtime floor drifts its
    # own rim and the trampled band, wherever the rim is.
    w *= 0.45 + 0.55 * smoothstep(FLAT - 6.0, FLAT, math.hypot(x, y))
    return w


def build_litter():
    verts, faces, colours, uvs = [], [], [], []
    target = 5200
    placed = 0
    palette = [ORANGE, RED, GOLD, AMBER, RUST, (0.42, 0.24, 0.1)]
    while placed < target:
        r = math.sqrt(rng.random()) * 24.0
        a = rng.uniform(0, 2 * math.pi)
        x, y = math.cos(a) * r, math.sin(a) * r
        if rng.random() * 2.2 > drift_weight(x, y):
            continue
        size = rng.uniform(0.22, 0.42)
        yaw = rng.uniform(0, 2 * math.pi)
        h = terrain_height(x, y) + 0.012 + rng.random() * 0.01
        cx, sx = math.cos(yaw) * size * 0.5, math.sin(yaw) * size * 0.5
        base = len(verts)
        corners = [(-cx + sx, -sx - cx), (cx + sx, sx - cx), (cx - sx, sx + cx), (-cx - sx, -sx + cx)]
        tilt = rng.uniform(-0.03, 0.03)
        for k, (dx, dy) in enumerate(corners):
            verts.append((x + dx, y + dy, h + tilt * (1 if k < 2 else -1)))
        uvs.extend([(0, 0), (1, 0), (1, 1), (0, 1)])
        colour = Vector(rng.choice(palette)) * rng.uniform(0.45, 0.8)
        colours.extend([tuple(colour)] * 4)
        faces.append((base, base + 1, base + 2, base + 3))
        placed += 1
    normals = [(0, 0, 1)] * len(verts)
    return make_object("Autumn_Litter", verts, faces, MAT["litter"], colours, normals, uvs)


# ---------------------------------------------------------------- mushrooms

def mushroom(parts, x, y, z, height, cap_radius, cap_key, lean):
    stem_pts = [(x, y, z - 0.02), (x + lean * 0.5, y, z + height * 0.6), (x + lean, y, z + height)]
    v, f = tube(stem_pts, [cap_radius * 0.28, cap_radius * 0.22, cap_radius * 0.2], sides=6)
    parts["stem"].append((v, f))
    # Cap: a shallow dome.
    v, f = [], []
    rings, sides = 4, 10
    top = Vector((x + lean, y, z + height))
    for i in range(rings + 1):
        t = i / rings
        radius = cap_radius * math.sin(t * math.pi / 2)
        dz = cap_radius * 0.55 * math.cos(t * math.pi / 2) - cap_radius * 0.12
        for s in range(sides):
            a = 2 * math.pi * s / sides
            v.append(tuple(top + Vector((math.cos(a) * radius, math.sin(a) * radius, dz))))
    for i in range(rings):
        for s in range(sides):
            a0, a1 = i * sides + s, i * sides + (s + 1) % sides
            f.append((a0, a0 + sides, a1 + sides, a1))
    centre = len(v)
    v.append(tuple(top + Vector((0, 0, -cap_radius * 0.12))))
    last = rings * sides
    for s in range(sides):
        f.append((last + (s + 1) % sides, last + s, centre))
    parts[cap_key].append((v, f))


def mushroom_group(name, parent):
    return {"name": name, "parent": parent, "stem": [], "cap_champignon": [],
            "cap_amethyst": [], "cap_honey": []}


def finish_group(group):
    for key in ("stem", "cap_champignon", "cap_amethyst", "cap_honey"):
        pieces = group[key]
        if not pieces:
            continue
        verts, faces = merge(pieces)
        make_object(f"Autumn_Mushrooms_{group['name']}_{key}", verts, faces,
                    MAT[key], parent=group["parent"])


def build_mushrooms():
    groups = {}

    def group_for(edge):
        name = edge or "Fixed"
        if name not in groups:
            groups[name] = mushroom_group(name, EDGE_ROOTS.get(edge) if edge else None)
        return groups[name]

    ring = MUSHROOMS["fairyRing"]
    parts = group_for(ring["edge"])
    centre = edge_local(ring["center"])
    gaps = set(ring["gaps"])
    for i in range(ring["count"]):
        if i in gaps:
            continue
        a = ring["phase"] + 2 * math.pi * i / ring["count"]
        r = ring["radius"] * rng.uniform(0.93, 1.08)
        mushroom(parts, centre.x + math.cos(a) * r, centre.y + math.sin(a) * r, 0.0,
                 rng.uniform(0.07, 0.11), rng.uniform(0.045, 0.07), "cap_champignon",
                 rng.uniform(-0.01, 0.01))
    for drift in MUSHROOMS["drifts"]:
        parts = group_for(drift["edge"])
        if drift["edge"]:
            centre = edge_local(drift["center"])
        else:
            centre = Vector((*bl(*drift["center"]), 0.0))
        cap = "cap_honey" if drift["kind"] == "honey" else "cap_amethyst"
        log = EDGE.get(drift["edge"]) if drift["kind"] == "honey" else None
        for _ in range(drift["count"]):
            x = centre.x + rng.uniform(-1, 1) * drift["spread"][0]
            y = centre.y + rng.uniform(-1, 1) * drift["spread"][1]
            if log is not None:
                # On the log's flank (the log lies along local X).
                lateral = max(-log["radius"] * 0.95, min(log["radius"] * 0.95, y))
                z = log["radius"] * 0.72 + math.sqrt(max(0.0, log["radius"] ** 2 - lateral ** 2)) * 0.95 - 0.02
                y = lateral
            elif drift["edge"]:
                z = 0.0
            else:
                z = terrain_height(x, y)
            if cap == "cap_honey":
                mushroom(parts, x, y, z, rng.uniform(0.05, 0.09), rng.uniform(0.035, 0.06),
                         cap, rng.uniform(-0.02, 0.02))
            else:
                mushroom(parts, x, y, z, rng.uniform(0.06, 0.1), rng.uniform(0.035, 0.055),
                         cap, rng.uniform(-0.015, 0.015))
    for group in groups.values():
        finish_group(group)


# -------------------------------------------------------------------- cabin

def box(cx, cy, cz, sx, sy, sz):
    v = [(cx + dx * sx / 2, cy + dy * sy / 2, cz + dz * sz / 2)
         for dz in (-1, 1) for dy in (-1, 1) for dx in (-1, 1)]
    f = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    return v, f


def build_cabin():
    cx, cy = CABIN
    ground = terrain_height(cx, cy)
    root = empty("Autumn_Cabin", (cx, cy, ground))
    root.rotation_euler = (0, 0, CABIN_YAW)
    width, depth, wall = 5.6, 4.4, 2.4
    logs = []
    # Stacked round logs; the front wall (toward -Y, the clearing) has a door
    # gap and a window gap.
    log_r = 0.16
    rows = int(wall / (log_r * 1.9))
    for row in range(rows):
        z = log_r + row * log_r * 1.9
        for side in ("front", "back", "left", "right"):
            if side in ("front", "back"):
                y = -depth / 2 if side == "front" else depth / 2
                spans = [(-width / 2 - 0.25, width / 2 + 0.25)]
                if side == "front":
                    spans = []
                    door = (-1.9, -1.0) if z < 2.0 else None
                    window = (0.6, 1.8) if 0.8 < z < 1.85 else None
                    cuts = sorted([c for c in (door, window) if c])
                    start = -width / 2 - 0.25
                    for a, b in cuts:
                        spans.append((start, a))
                        start = b
                    spans.append((start, width / 2 + 0.25))
                for a, b in spans:
                    logs.append(tube([(a, y, z), (b, y, z)], [log_r, log_r], sides=8))
            else:
                x = -width / 2 if side == "left" else width / 2
                logs.append(tube([(x, -depth / 2 - 0.25, z + log_r * 0.95), (x, depth / 2 + 0.25, z + log_r * 0.95)],
                                 [log_r, log_r], sides=8))
    # Gable logs.
    for row in range(6):
        z = wall + row * log_r * 1.9
        half = depth / 2 * (1 - row / 6)
        for x in (-width / 2, width / 2):
            logs.append(tube([(x, -half, z), (x, half, z)], [log_r, log_r], sides=8))
    # Porch posts and floor.
    for px in (-2.4, 2.4):
        logs.append(tube([(px, -depth / 2 - 1.5, 0), (px, -depth / 2 - 1.5, wall - 0.3)], [0.09, 0.09], sides=6))
    logs.append(box(0, -depth / 2 - 0.75, 0.12, width + 0.4, 1.6, 0.2))
    verts, faces = merge(logs)
    walls = make_object("Autumn_Cabin_Walls", verts, faces, MAT["cabin"], parent=root)
    # Interior back so the window and door read as openings, not see-through.
    v, f = box(0, 0, wall / 2, width - 0.3, depth - 0.3, wall)
    make_object("Autumn_Cabin_Core", v, f, MAT["roof"], parent=root, smooth=False)
    # Roof: two slabs from the ridge to short eaves, and a shallow porch roof
    # below the front eave, so the front wall and its lit window stay open
    # to the clearing instead of hiding under one long slab.
    ridge = wall + 6 * log_r * 1.9
    parts = []
    half_w = width / 2 + 0.6

    def slab(v):
        v = v + [(x, y, z + 0.14) for x, y, z in v]
        f = [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
        return v, f

    for sign in (-1, 1):
        y1 = sign * (depth / 2 + 0.3)
        z1 = ridge - (ridge - wall + 0.15) * abs(y1) / (depth / 2)
        parts.append(slab([(-half_w, 0, ridge + 0.12), (half_w, 0, ridge + 0.12),
                           (half_w, y1, z1), (-half_w, y1, z1)]))
    porch_front = -depth / 2 - 1.75
    parts.append(slab([(-half_w + 0.3, -depth / 2 + 0.05, wall + 0.02), (half_w - 0.3, -depth / 2 + 0.05, wall + 0.02),
                       (half_w - 0.3, porch_front, wall - 0.32), (-half_w + 0.3, porch_front, wall - 0.32)]))
    verts, faces = merge(parts)
    make_object("Autumn_Cabin_Roof", verts, faces, MAT["roof"], parent=root, smooth=False)
    # Stone chimney on the right gable.
    v, f = box(width / 2 + 0.35, 0.6, (ridge + 1.0) / 2, 0.75, 0.75, ridge + 1.0)
    make_object("Autumn_Cabin_Chimney", v, f, MAT["stone"], parent=root, smooth=False)
    empty("Autumn_Anchor_Chimney", (width / 2 + 0.35, 0.6, ridge + 1.05), parent=root)
    # The lit window, set just inside the wall.
    v = [(0.6, -depth / 2 + 0.05, 0.95), (1.8, -depth / 2 + 0.05, 0.95),
         (1.8, -depth / 2 + 0.05, 1.78), (0.6, -depth / 2 + 0.05, 1.78)]
    make_object("Autumn_Cabin_Window", v, [(0, 1, 2, 3)], MAT["window"], parent=root, smooth=False)
    # Door, closed.
    v, f = box(-1.45, -depth / 2 + 0.05, 1.0, 0.9, 0.08, 2.0)
    make_object("Autumn_Cabin_Door", v, f, MAT["log"], parent=root, smooth=False)
    # Porch lamp beside the door.
    v, f = box(-0.75, -depth / 2 - 0.12, 1.95, 0.16, 0.16, 0.24)
    make_object("Autumn_Porch_Lamp", v, f, MAT["lamp"], parent=root, smooth=False)
    empty("Autumn_Anchor_PorchLamp", (-0.75, -depth / 2 - 0.35, 1.95), parent=root)
    empty("Autumn_Anchor_Window", (1.2, -depth / 2 - 0.6, 1.35), parent=root)


# ---------------------------------------------------------------- lanterns

# --------------------------------------------------------------------- owl

def build_owl():
    path = ASSETS / "owl-plain.glb"
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(path))
    imported = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in imported if o.type == "MESH"]
    for obj in meshes:
        mod = obj.modifiers.new("decimate", "DECIMATE")
        mod.ratio = 0.14
        bpy.context.view_layer.objects.active = obj
        for o in bpy.context.selected_objects:
            o.select_set(False)
        obj.select_set(True)
        bpy.ops.object.modifier_apply(modifier=mod.name)
    for image in bpy.data.images:
        if image.name.startswith("autumn-leaf"):
            continue
        if image.size[0] > 256:
            image.scale(256, 256)
            image.pack()
    # Fit to a real tawny owl: about 0.42 m tall on the stump.
    owl_root = [o for o in imported if o.parent is None]
    bpy.context.view_layer.update()
    zs = []
    for obj in meshes:
        for corner in obj.bound_box:
            zs.append((obj.matrix_world @ Vector(corner)))
    min_v = Vector((min(v.x for v in zs), min(v.y for v in zs), min(v.z for v in zs)))
    max_v = Vector((max(v.x for v in zs), max(v.y for v in zs), max(v.z for v in zs)))
    scale = 0.42 / max(1e-6, (max_v.z - min_v.z))
    anchor = bpy.data.objects["Autumn_Anchor_Owl"]
    # On the stump, turned a little from the stage toward the camera side.
    holder = empty("Autumn_Owl", anchor.location.copy(), parent=EDGE_ROOTS["stump"])
    holder.rotation_euler = (0, 0, math.radians(20))
    holder.scale = (scale, scale, scale)
    centre = (min_v + max_v) / 2
    for obj in owl_root:
        obj.parent = holder
        obj.location -= Vector((centre.x, centre.y, min_v.z))
    for obj in meshes:
        obj.name = "Autumn_Owl_Mesh"
        for slot in obj.material_slots:
            if slot.material:
                slot.material.name = "Autumn_Owl"


def check_clearance():
    """Nothing fixed may stand within the 16 m stage radius (overhead canopy
    is fine; anything below head height counts)."""
    bpy.context.view_layer.update()
    worst = {}
    for obj in bpy.data.objects:
        if obj.type != "MESH" or not obj.name.startswith(
            ("Autumn_GreatTree_Wood", "Autumn_Roots", "Autumn_NearTree", "Autumn_Cabin")
        ):
            continue
        if obj.name.startswith("Autumn_NearTree") and not obj.name.endswith("_Wood"):
            continue
        matrix = obj.matrix_world
        for vertex in obj.data.vertices:
            p = matrix @ vertex.co
            if p.z - terrain_height(p.x, p.y) > 2.2:
                continue
            r = math.hypot(p.x, p.y)
            worst[obj.name] = min(worst.get(obj.name, 1e9), r)
    worst["Pond"] = min(
        math.hypot(POND[0] + math.cos(a) * POND[2], POND[1] + math.sin(a) * POND[3])
        for a in [i * math.pi / 180 for i in range(360)]
    )
    for name, r in sorted(worst.items(), key=lambda kv: kv[1]):
        print(f"AUTUMN_CLEARANCE {name} {r:.2f}")
    bad = {k: v for k, v in worst.items() if v < CLEARANCE}
    if bad:
        raise SystemExit(f"Fixed items inside {CLEARANCE} m: {bad}")


def export():
    for obj in bpy.data.objects:
        obj.select_set(True)
    RAW_GLB.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(RAW_GLB),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_vertex_color="ACTIVE",
        export_gpu_instances=True,
        export_image_format="WEBP",
        export_cameras=False,
        export_lights=False,
    )
    print(f"AUTUMN_CLEARING_RAW={RAW_GLB}")


def main():
    reset()
    build_materials()
    build_terrain()
    build_roots()
    build_logs()
    build_trees()
    build_litter()
    build_mushrooms()
    build_cabin()
    build_owl()
    check_clearance()
    export()
    tris = sum(len(o.data.polygons) for o in bpy.data.objects if o.type == "MESH")
    print(f"AUTUMN_CLEARING_OBJECTS={len(bpy.data.objects)} POLYGONS={tris}")


main()
