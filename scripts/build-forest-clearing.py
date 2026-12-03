"""Build the Forest clearing (2026-12-02 lift) in Blender, headless.

A clearing in an old forest at night. A campfire at the clearing's edge lights
the performer; the moon comes through the canopy behind. This script authors
everything static that the lift adds: the great old trees close to the
clearing with their roots, saplings and ferns, three woodland depths behind
them, and the movable camp and rim pieces. It replaces nothing on disk: the
old near frame, campsite and stage files and their scripts stay beside it.

What it does NOT author (runtime owns it, because it moves, glows or grows):
the clearing floor (grows with the stage radius), the sky, moon and stars,
the lights, the flames, sparks and smoke, the mist and moon shafts, the
fireflies, and where each rim piece stands.

The layout comes from scripts/forest-clearing-layout.json, shared with the
runtime (forest-clearing-layout.ts). Fixed things stand clear of a 16 m stage
radius below head height; the clearance check at the end fails the build if
any does not. Edge things are authored about their own origin under an empty
named ForestEdge_<Id>, with +X along the rim and -Y away from the stage, and
the runtime moves each one out with the rim. Rim dressing that repeats (mossy
stones, ferns, roots, cones, the direction-cue stones) is authored once as a
ForestTemplate_<Name> mesh at the origin; the runtime instances it.

The trees come from EZ-Tree (scripts/build-forest-clearing-trees.mjs) and sit
on the existing terrain of static/models/forest/forest-environment.glb, which
the scene still loads; that script samples its heights.

Coordinates: Blender X right, Y away from the default camera, Z up. The glTF
exporter writes runtime (x, z, -y). The layout JSON is in runtime (x, z), so
Blender (x, y) = (x, -z).

Run:  node scripts/build-forest-clearing-trees.mjs
      blender -b --factory-startup --python scripts/build-forest-clearing.py
Then: node scripts/optimize-forest-clearing-glb.mjs
"""
import bpy
import bmesh
import json
import math
import random
from pathlib import Path
from mathutils import Vector, noise

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "blender/forest-clearing/ez-tree-assets"
RAW_GLB = ROOT / "blender/forest-clearing/forest-clearing_raw.glb"
LAYOUT = json.loads((ROOT / "scripts/forest-clearing-layout.json").read_text())
CLEARANCE = LAYOUT["fixedClearance"]
TERRAIN = json.loads((ASSETS / "terrain-heights.json").read_text())
DEG = math.pi / 180

rng = random.Random(20261202)


def bl(x, z):
    """Runtime ground (x, z) to Blender (x, y)."""
    return (x, -z)


def terrain_height(bx, by):
    """Height of the existing Forest terrain under Blender (x, y)."""
    extent = TERRAIN["extent"]
    size = extent * 2 + 1
    heights = TERRAIN["heights"]
    x = max(-extent, min(extent - 1e-3, bx)) + extent
    z = max(-extent, min(extent - 1e-3, -by)) + extent
    x0, z0 = int(math.floor(x)), int(math.floor(z))
    fx, fz = x - x0, z - z0
    x1, z1 = min(size - 1, x0 + 1), min(size - 1, z0 + 1)
    h00 = heights[z0 * size + x0]
    h10 = heights[z0 * size + x1]
    h01 = heights[z1 * size + x0]
    h11 = heights[z1 * size + x1]
    return (h00 * (1 - fx) + h10 * fx) * (1 - fz) + (h01 * (1 - fx) + h11 * fx) * fz


def smoothstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def reset():
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for blocks in (bpy.data.meshes, bpy.data.materials, bpy.data.images):
        for block in list(blocks):
            blocks.remove(block)


# ---------------------------------------------------------------- helpers

def material(name, colour, roughness=0.9, emission=None, strength=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*colour, 1.0)
    shader.inputs["Roughness"].default_value = roughness
    if emission:
        shader.inputs["Emission Color"].default_value = (*emission, 1.0)
        shader.inputs["Emission Strength"].default_value = strength
    return mat


def make_mesh(name, verts, faces, mats, face_mats=None, colours=None,
              normals=None, uvs=None, smooth=True):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(v) for v in verts], [], faces)
    mesh.update()
    if not isinstance(mats, (list, tuple)):
        mats = [mats]
    for mat in mats:
        mesh.materials.append(mat)
    for i, poly in enumerate(mesh.polygons):
        poly.use_smooth = smooth
        if face_mats is not None:
            poly.material_index = face_mats[i]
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
    return mesh


def link(name, mesh, location=(0, 0, 0), parent=None, rotation=(0, 0, 0), scale=(1, 1, 1)):
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = rotation
    obj.scale = scale
    if parent is not None:
        obj.parent = parent
    return obj


def empty(name, location=(0, 0, 0), parent=None):
    obj = bpy.data.objects.new(name, None)
    obj.location = location
    bpy.context.scene.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def tube(points, radii, segments=8, cap=True, v_scale=1.0):
    """A tube along a polyline. Returns verts, faces, uvs."""
    verts, faces, uvs = [], [], []
    n = len(points)
    along = 0.0
    prev_normal = None
    for i, p in enumerate(points):
        p = Vector(p)
        if i < n - 1:
            d = (Vector(points[i + 1]) - p).normalized()
        else:
            d = (p - Vector(points[i - 1])).normalized()
        if i > 0:
            along += (p - Vector(points[i - 1])).length
        ref = Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((1, 0, 0))
        if prev_normal is None:
            normal = d.cross(ref).normalized()
        else:
            normal = (prev_normal - d * prev_normal.dot(d)).normalized()
        prev_normal = normal
        binormal = d.cross(normal).normalized()
        r = radii[i]
        for s in range(segments + 1):
            a = s / segments * math.tau
            offset = normal * math.cos(a) * r + binormal * math.sin(a) * r
            verts.append(p + offset)
            uvs.append((s / segments, along * v_scale))
    ring = segments + 1
    for i in range(n - 1):
        for s in range(segments):
            a = i * ring + s
            faces.append((a, a + 1, a + ring + 1, a + ring))
    if cap:
        tip = len(verts)
        verts.append(Vector(points[-1]))
        uvs.append((0.5, along * v_scale))
        base = (n - 1) * ring
        for s in range(segments):
            faces.append((base + s, base + s + 1, tip))
    return verts, faces, uvs


def rock_mesh(name, seed, size, squash, mat, colour_fn=None, detail=2):
    """A rounded, noise-displaced stone sitting with its base at z = 0."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=detail, radius=1.0)
    offset = Vector((seed * 3.17, seed * 1.31, seed * 2.07))
    for v in bm.verts:
        n = noise.noise(v.co * 1.3 + offset)
        n2 = noise.noise(v.co * 3.1 + offset * 1.7)
        k = 1.0 + 0.22 * n + 0.07 * n2
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2] * squash)) * k
    # Flatten the underside a little so it beds into the ground.
    for v in bm.verts:
        if v.co.z < -size[2] * squash * 0.35:
            v.co.z = -size[2] * squash * 0.35 + (v.co.z + size[2] * squash * 0.35) * 0.2
    min_z = min(v.co.z for v in bm.verts)
    for v in bm.verts:
        v.co.z -= min_z + size[2] * squash * 0.18
    verts = [v.co.copy() for v in bm.verts]
    faces = [tuple(v.index for v in f.verts) for f in bm.faces]
    bm.free()
    colours = [colour_fn(v) for v in verts] if colour_fn else None
    return make_mesh(name, verts, faces, mat, colours=colours)


# ---------------------------------------------------------------- materials

MAT = {}


def leaf_material(name):
    """Sprig atlas recoloured to neutral luminance; vertex colour paints it."""
    source = bpy.data.images.get("forest-leaf-sprig")
    if source is None:
        source = bpy.data.images.load(str(ASSETS / "oak_leaf.png"))
        source.scale(512, 512)
        px = list(source.pixels)
        for i in range(0, len(px), 4):
            r, g, b = px[i], px[i + 1], px[i + 2]
            lum = 0.3 * r + 0.59 * g + 0.11 * b
            value = min(1.0, max(0.0, (lum - 0.04) * 1.9))
            px[i] = px[i + 1] = px[i + 2] = value
        source.pixels[:] = px
        source.name = "forest-leaf-sprig"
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
    shader.inputs["Roughness"].default_value = 0.82
    mat.use_backface_culling = False
    return mat


def bark_material(name):
    """Oak bark (Poly Haven bark_brown_02, CC0, shipped inside EZ-Tree)."""
    def load(file, label, colour_space):
        image = bpy.data.images.get(label)
        if image is None:
            image = bpy.data.images.load(str(ASSETS / file))
            image.scale(512, 512)
            image.name = label
            image.colorspace_settings.name = colour_space
            image.pack()
        return image

    colour = load("oak_bark_color.jpg", "forest-bark-color", "sRGB")
    normal = load("oak_bark_normal.jpg", "forest-bark-normal", "Non-Color")
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    shader = nodes.get("Principled BSDF")
    tex = nodes.new("ShaderNodeTexImage")
    tex.image = colour
    links.new(tex.outputs["Color"], shader.inputs["Base Color"])
    ntex = nodes.new("ShaderNodeTexImage")
    ntex.image = normal
    nmap = nodes.new("ShaderNodeNormalMap")
    links.new(ntex.outputs["Color"], nmap.inputs["Color"])
    links.new(nmap.outputs["Normal"], shader.inputs["Normal"])
    shader.inputs["Roughness"].default_value = 0.92
    return mat


def build_materials():
    MAT["leaves"] = leaf_material("Forest_Leaves")
    MAT["bark"] = bark_material("Forest_Bark")
    MAT["sawn"] = material("Forest_SawnWood", (0.42, 0.3, 0.19), 0.85)
    MAT["char"] = material("Forest_Char", (0.035, 0.03, 0.028), 0.95)
    MAT["embers"] = material("Forest_Embers", (0.08, 0.03, 0.01), 0.9, (1.0, 0.36, 0.08), 3.0)
    MAT["ash"] = material("Forest_Ash", (0.2, 0.19, 0.18), 1.0)
    MAT["stone"] = material("Forest_Stone", (1.0, 1.0, 1.0), 0.88)
    MAT["moss_stone"] = material("Forest_MossStone", (1.0, 1.0, 1.0), 0.92)
    MAT["iron"] = material("Forest_Iron", (0.05, 0.045, 0.04), 0.55)
    MAT["glass"] = material("Forest_LanternGlass", (0.3, 0.2, 0.1), 0.3, (1.0, 0.66, 0.3), 4.0)
    MAT["fern"] = material("Forest_Fern", (1.0, 1.0, 1.0), 0.8)
    MAT["fern"].use_backface_culling = False
    MAT["cone"] = material("Forest_Cone", (0.2, 0.12, 0.07), 0.9)
    MAT["cue"] = material("Forest_CueStone", (0.55, 0.52, 0.47), 0.8)


# -------------------------------------------------------------------- trees

NIGHT_GREENS = [
    (0.11, 0.2, 0.08),
    (0.08, 0.17, 0.09),
    (0.14, 0.21, 0.07),
    (0.07, 0.14, 0.08),
    (0.1, 0.16, 0.06),
]
TREE_DATA = {}


def tree_meshes(variant, flare_strength):
    """Wood and leaf meshes for one EZ-Tree variant, normalised to 1 m tall."""
    if variant in TREE_DATA:
        return TREE_DATA[variant]
    data = json.loads((ASSETS / f"{variant}.json").read_text())
    height = data["height"]
    trunk = data["trunkRadius"] / height
    out = {}
    raw = data["wood"]
    c = raw["verts"]
    verts = [(c[i] / height, -c[i + 2] / height, c[i + 1] / height) for i in range(0, len(c), 3)]
    flared = []
    for x, y, z in verts:
        # Buttressed root flare over the first few percent of the height,
        # with five lobes so the base reads as an old tree, not a post.
        t = max(0.0, min(1.0, z / 0.06))
        falloff = (1 - t) ** 2
        lobes = 0.55 + 0.45 * max(0.0, math.cos(math.atan2(y, x) * 5 + 0.7)) ** 2
        r = math.hypot(x, y)
        flare = 1 + falloff * flare_strength * lobes if r < trunk * 1.6 else 1
        flared.append((x * flare, y * flare, z - 0.004 * (1 - t)))
    faces = [tuple(raw["indices"][i:i + 3]) for i in range(0, len(raw["indices"]), 3)]
    uv_raw = raw["uvs"]
    uvs = [(uv_raw[i], uv_raw[i + 1]) for i in range(0, len(uv_raw), 2)]
    out["wood"] = make_mesh(f"Forest_Tree_{variant}_Wood", flared, faces, MAT["bark"], uvs=uvs)

    raw = data["leaves"]
    c = raw["verts"]
    verts = [Vector((c[i] / height, -c[i + 2] / height, c[i + 1] / height)) for i in range(0, len(c), 3)]
    faces = [tuple(raw["indices"][i:i + 3]) for i in range(0, len(raw["indices"]), 3)]
    centre = sum(verts, Vector()) / len(verts)
    centre.z *= 0.9
    span = max((v - centre).length for v in verts)
    colours, normals = [], []
    local = random.Random(sum(map(ord, variant)))
    for q in range(0, len(verts), 4):
        quad = verts[q:q + 4]
        mid = sum(quad, Vector()) / 4
        out_dir = mid - centre
        depth = min(1.0, out_dir.length / span)
        base = Vector(local.choice(NIGHT_GREENS))
        jitter = 0.85 + 0.3 * local.random()
        # Inner sprigs are darker; the crown's outer shell carries the light.
        shade = 0.45 + 0.55 * smoothstep(0.15, 0.85, depth)
        colour = base * jitter * shade
        n = out_dir.normalized() if out_dir.length > 1e-5 else Vector((0, 0, 1))
        for _ in quad:
            colours.append(tuple(min(1.0, ch) for ch in colour))
            normals.append(tuple(n))
    uv_raw = raw["uvs"]
    uvs = [(uv_raw[i], 1 - uv_raw[i + 1]) for i in range(0, len(uv_raw), 2)]
    out["leaves"] = make_mesh(
        f"Forest_Tree_{variant}_Leaves", verts, faces, MAT["leaves"],
        colours=colours, normals=normals, uvs=uvs,
    )
    out["trunk"] = trunk
    TREE_DATA[variant] = out
    return out


def place_tree(name, variant, x, y, height, yaw, flare=1.1, sink=0.08):
    meshes = tree_meshes(variant, flare)
    z = terrain_height(x, y) - sink
    for part in ("wood", "leaves"):
        link(f"{name}_{part.title()}", meshes[part], (x, y, z), rotation=(0, 0, yaw),
             scale=(height, height, height))
    return meshes["trunk"] * height


def root_spurs(name, x, y, trunk_radius, reach, count, seed):
    """Surface roots that run out from the flare and dive into the soil."""
    local = random.Random(seed)
    verts, faces, uvs = [], [], []
    base_z = terrain_height(x, y)
    for i in range(count):
        a = (i + local.random() * 0.6) / count * math.tau
        length = reach * (0.7 + 0.3 * local.random())
        pts, radii = [], []
        steps = 7
        for s in range(steps + 1):
            t = s / steps
            d = trunk_radius * 0.8 + (length - trunk_radius * 0.8) * t
            wobble = (local.random() - 0.5) * 0.12
            px = x + math.cos(a + wobble * t) * d
            py = y + math.sin(a + wobble * t) * d
            gz = terrain_height(px, py)
            lift = 0.32 * (1 - t) ** 1.5 + 0.06 * math.sin(t * math.pi) - 0.14 * t ** 2
            pts.append((px, py, gz + lift))
            radii.append(trunk_radius * (0.42 * (1 - t) + 0.05))
        v, f, u = tube(pts, radii, segments=7, cap=True, v_scale=0.6)
        o = len(verts)
        verts += v
        uvs += u
        faces += [tuple(k + o for k in face) for face in f]
    mesh = make_mesh(name, verts, faces, MAT["bark"], uvs=uvs)
    link(name, mesh)
    _ = base_z


def outside_moon_lane(x, y):
    """True when a trunk at Blender (x, y) leaves the moon's line clear."""
    az = LAYOUT["moon"]["azimuth"] * DEG
    lane = Vector((math.sin(az), -math.cos(az)))
    p = Vector((x, y))
    along = p.dot(lane)
    lateral = abs(p.x * lane.y - p.y * lane.x)
    gap = LAYOUT["moonGap"]
    return along < 0 or lateral > gap["crown"] + along * math.tan(gap["halfAngle"] * DEG)


def build_trees():
    for tree in LAYOUT["greatTrees"]:
        a = tree["angle"] * DEG
        rx, rz = math.sin(a) * tree["distance"], math.cos(a) * tree["distance"]
        x, y = bl(rx, rz)
        trunk = place_tree(
            f"Forest_GreatTree_{tree['id']}", tree["variant"], x, y,
            tree["height"], tree["yaw"] * DEG, flare=1.25,
        )
        reach = min(tree["girth"] * 1.85, tree["distance"] - CLEARANCE - 0.2)
        root_spurs(f"Forest_GreatTree_{tree['id']}_Roots", x, y, trunk, reach, 6,
                   seed=int(tree["distance"] * 100))
        # Saplings and ferns at its feet, on the clearing side but never
        # inside the fixed clearance.
        toward = Vector((-x, -y)).normalized()
        side = Vector((-toward.y, toward.x))
        for k, (s_off, t_off, h) in enumerate(((2.6, 1.1, 4.2), (-2.3, 0.6, 3.1))):
            p = Vector((x, y)) + side * s_off + toward * t_off
            if p.length < CLEARANCE + 0.6:
                p = p.normalized() * (CLEARANCE + 0.6)
            place_tree(f"Forest_Sapling_{tree['id']}_{k}", "sapling", p.x, p.y, h,
                       rng.random() * math.tau, flare=0.2, sink=0.04)
        for k in range(4):
            ang = rng.uniform(-1.3, 1.3)
            d = trunk * 1.8 + rng.uniform(0.3, 1.6)
            p = Vector((x, y)) + (toward * math.cos(ang) + side * math.sin(ang)) * d
            if p.length < CLEARANCE + 0.3:
                continue
            fern = FERNS[k % len(FERNS)]
            sc = rng.uniform(0.9, 1.35)
            link(f"Forest_TreeFern_{tree['id']}_{k}", fern, (p.x, p.y, terrain_height(p.x, p.y) - 0.02),
                 rotation=(0, 0, rng.random() * math.tau), scale=(sc, sc, sc))

    # Three woodland depths behind the great trees.
    placed = [bl(math.sin(t["angle"] * DEG) * t["distance"], math.cos(t["angle"] * DEG) * t["distance"])
              for t in LAYOUT["greatTrees"]]
    for ring in LAYOUT["depthRings"]:
        local = random.Random(ring["seed"])
        count = 0
        attempts = 0
        while count < ring["count"] and attempts < 4000:
            attempts += 1
            a = local.random() * math.tau
            r = local.uniform(*ring["radius"])
            x, y = math.sin(a) * r, -math.cos(a) * r
            if not outside_moon_lane(x, y):
                continue
            if any(math.hypot(x - px, y - py) < 5.2 for px, py in placed):
                continue
            placed.append((x, y))
            variant = "wood-a" if local.random() < 0.55 else "wood-b"
            height = local.uniform(*ring["height"])
            place_tree(f"Forest_Wood_{ring['id']}_{count:02d}", variant, x, y, height,
                       local.random() * math.tau, flare=0.7, sink=0.15)
            count += 1

    # A few saplings and ferns loose in the band between the great trees.
    for k in range(14):
        for _ in range(60):
            a = rng.random() * math.tau
            r = rng.uniform(CLEARANCE + 1.0, 30)
            x, y = math.sin(a) * r, -math.cos(a) * r
            if all(math.hypot(x - px, y - py) > 3.0 for px, py in placed):
                break
        if k < 6:
            place_tree(f"Forest_Sapling_loose_{k}", "sapling", x, y, rng.uniform(2.6, 4.6),
                       rng.random() * math.tau, flare=0.2, sink=0.04)
        else:
            sc = rng.uniform(0.9, 1.4)
            link(f"Forest_LooseFern_{k}", FERNS[k % len(FERNS)], (x, y, terrain_height(x, y) - 0.02),
                 rotation=(0, 0, rng.random() * math.tau), scale=(sc, sc, sc))


# ------------------------------------------------------------------- ferns

FERNS = []


def fern_mesh(name, seed, fronds, length):
    local = random.Random(seed)
    verts, faces, colours = [], [], []
    for f in range(fronds):
        a = (f + local.random() * 0.5) / fronds * math.tau
        d = Vector((math.cos(a), math.sin(a), 0))
        side = Vector((-d.y, d.x, 0))
        L = length * (0.75 + 0.35 * local.random())
        rise = 0.85 + 0.25 * local.random()
        steps = 12
        rach = []
        for s in range(steps + 1):
            t = s / steps
            rach.append(d * (L * t) + Vector((0, 0, L * rise * (0.95 * t - 0.82 * t * t))))
        # Rachis as a thin ribbon.
        for s in range(steps):
            p0, p1 = rach[s], rach[s + 1]
            w = 0.012 * (1 - s / steps) + 0.003
            o = len(verts)
            verts += [p0 - side * w, p0 + side * w, p1 + side * (w * 0.8), p1 - side * (w * 0.8)]
            faces.append((o, o + 1, o + 2, o + 3))
            col = (0.1 + 0.05 * s / steps, 0.16 + 0.06 * s / steps, 0.06)
            colours += [col] * 4
        # Paired leaflets, longest a third of the way out, drooping.
        for s in range(2, steps):
            t = s / steps
            p = rach[s]
            tangent = (rach[s + 1] - rach[s - 1]).normalized()
            leaf_len = L * 0.26 * math.sin(math.pi * min(1.0, t * 1.15)) + 0.02
            for sign in (-1, 1):
                out = (side * sign + tangent * 0.35).normalized()
                tip = p + out * leaf_len + Vector((0, 0, -leaf_len * 0.25))
                base_a = p - tangent * 0.018
                base_b = p + tangent * 0.018
                mid = p + out * leaf_len * 0.5 + Vector((0, 0, 0.01)) + tangent * 0.012
                o = len(verts)
                verts += [base_a, mid, tip, base_b]
                faces.append((o, o + 1, o + 2, o + 3) if sign > 0 else (o, o + 3, o + 2, o + 1))
                g = 0.55 + 0.45 * t
                colours += [(0.07 * g, 0.16 * g, 0.05 * g), (0.1 * g, 0.24 * g, 0.07 * g),
                            (0.12 * g, 0.27 * g, 0.08 * g), (0.07 * g, 0.16 * g, 0.05 * g)]
    return make_mesh(name, verts, faces, MAT["fern"], colours=colours)


def build_templates():
    root = empty("ForestTemplates")
    for i, (seed, fronds, length) in enumerate(((11, 11, 0.75), (23, 9, 0.6), (37, 13, 0.9))):
        mesh = fern_mesh(f"ForestTemplate_Fern_{'ABC'[i]}", seed, fronds, length)
        FERNS.append(mesh)
        link(f"ForestTemplate_Fern_{'ABC'[i]}", mesh, parent=root)

    def moss_colour(v):
        up = max(0.0, v.normalized().z)
        m = smoothstep(0.25, 0.75, up + 0.2 * noise.noise(v * 4.0))
        stone = Vector((0.33, 0.32, 0.3))
        moss = Vector((0.16, 0.24, 0.1))
        return tuple(stone.lerp(moss, m))

    for i, (size, squash) in enumerate((((0.34, 0.27, 0.3), 0.6), ((0.24, 0.3, 0.26), 0.7),
                                        ((0.44, 0.32, 0.3), 0.5))):
        mesh = rock_mesh(f"ForestTemplate_Stone_{'ABC'[i]}", 7 + i * 5, size, squash,
                         MAT["moss_stone"], moss_colour)
        link(f"ForestTemplate_Stone_{'ABC'[i]}", mesh, parent=root)

    # Surface roots: an arc that breaks the soil and dives back in.
    for i, length in enumerate((1.4, 2.1)):
        pts, radii = [], []
        steps = 10
        for s in range(steps + 1):
            t = s / steps
            x = (t - 0.5) * length
            z = 0.1 * math.sin(math.pi * t) - 0.08 + 0.03 * math.sin(t * 7 + i)
            y = 0.12 * math.sin(t * 3.2 + i)
            pts.append((x, y, z))
            radii.append(0.075 * (1 - 0.5 * t) + 0.02)
        v, f, u = tube(pts, radii, segments=7, cap=True, v_scale=0.6)
        mesh = make_mesh(f"ForestTemplate_Root_{'AB'[i]}", v, f, MAT["bark"], uvs=u)
        link(f"ForestTemplate_Root_{'AB'[i]}", mesh, parent=root)

    # A fallen pine cone, lying on its side.
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=8, v_segments=6, radius=1.0)
    for v in bm.verts:
        ridge = 1.0 + 0.12 * math.cos(math.atan2(v.co.y, v.co.z) * 8 + v.co.x * 9)
        taper = 1.0 - 0.35 * max(0.0, v.co.x)
        v.co = Vector((v.co.x * 0.05, v.co.y * 0.022 * ridge * taper, v.co.z * 0.022 * ridge * taper + 0.018))
    verts = [v.co.copy() for v in bm.verts]
    faces = [tuple(v.index for v in f.verts) for f in bm.faces]
    bm.free()
    link("ForestTemplate_Cone", make_mesh("ForestTemplate_Cone", verts, faces, MAT["cone"]), parent=root)

    # Direction cues: small pale flat stones set flush at the rim.
    cue = rock_mesh("ForestTemplate_CueStone", 61, (0.13, 0.1, 0.06), 0.45, MAT["cue"], detail=2)
    link("ForestTemplate_CueStone", cue, parent=root)


# ------------------------------------------------------------- edge pieces

def log_mesh(name, length, radius, segments=10, sawn=True):
    """A cut log along local X with bark sides and sawn ends."""
    verts, faces, face_mats, uvs = [], [], [], []
    for end in (0, 1):
        x = (end - 0.5) * length
        for s in range(segments):
            a = s / segments * math.tau
            rr = radius * (1 + 0.05 * math.sin(a * 3 + end))
            verts.append((x, math.cos(a) * rr, math.sin(a) * rr))
            uvs.append((s / segments, end * length * 0.8))
    for s in range(segments):
        a, b = s, (s + 1) % segments
        faces.append((a, b, b + segments, a + segments))
        face_mats.append(0)
    faces.append(tuple(range(segments - 1, -1, -1)))
    face_mats.append(1 if sawn else 0)
    faces.append(tuple(range(segments, segments * 2)))
    face_mats.append(1 if sawn else 0)
    return make_mesh(name, verts, faces, [MAT["bark"], MAT["sawn"]], face_mats=face_mats, uvs=uvs)


def build_fire_pit(root):
    ring_r = LAYOUT["camp"]["fireRingRadius"]
    local = random.Random(404)

    def soot(v):
        # Inner faces of the ring rocks are blackened by the fire.
        inward = -Vector((v.x, v.y, 0)).normalized().dot(Vector((1, 0, 0)))
        _ = inward
        return (0.3, 0.29, 0.27)

    count = 12
    for i in range(count):
        a = i / count * math.tau + local.uniform(-0.08, 0.08)
        size = (local.uniform(0.16, 0.22), local.uniform(0.13, 0.18), local.uniform(0.14, 0.19))
        seed = 100 + i

        def colour(v, a=a):
            # Darker on the side that faces the flames.
            facing = -(math.cos(a) * v.x + math.sin(a) * v.y)
            k = smoothstep(-0.05, 0.12, facing)
            base = Vector((0.34, 0.32, 0.3))
            return tuple(base.lerp(Vector((0.06, 0.05, 0.045)), 0.8 * k))

        mesh = rock_mesh(f"ForestEdge_FirePit_Rock{i:02d}", seed, size, 0.75, MAT["stone"], colour)
        link(f"ForestEdge_FirePit_Rock{i:02d}", mesh,
             (math.cos(a) * ring_r, math.sin(a) * ring_r, -0.03), parent=root,
             rotation=(0, 0, a + local.uniform(-0.4, 0.4)))

    # Ash bed and the glowing embers in it.
    bm = bmesh.new()
    bmesh.ops.create_circle(bm, cap_ends=True, segments=28, radius=ring_r - 0.08)
    verts = [Vector((v.co.x, v.co.y, 0.012)) for v in bm.verts]
    faces = [tuple(v.index for v in f.verts) for f in bm.faces]
    bm.free()
    link("ForestEdge_FirePit_Ash", make_mesh("ForestEdge_FirePit_Ash", verts, faces, MAT["ash"]), parent=root)

    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=8, radius=1.0)
    for v in bm.verts:
        n = noise.noise(v.co * 3.0 + Vector((4.1, 2.2, 0.3)))
        z = max(0.0, v.co.z)
        v.co = Vector((v.co.x * 0.46, v.co.y * 0.46, z * 0.1 * (1 + 0.6 * n) + 0.01))
    verts = [v.co.copy() for v in bm.verts]
    faces = [tuple(v.index for v in f.verts) for f in bm.faces]
    bm.free()
    link("ForestEdge_FirePit_Embers", make_mesh("ForestEdge_FirePit_Embers", verts, faces, MAT["embers"]),
         parent=root)

    # Charred logs: a burnt-down teepee and two across the bed.
    burnt = log_mesh("ForestEdge_FirePit_Log", 0.8, 0.065, sawn=False)
    burnt.materials[0] = MAT["char"]
    for i in range(5):
        a = i / 5 * math.tau + 0.3
        # Negative tilt about Y lifts the log's +X end; turned to point at
        # the centre, the tops lean in over the embers.
        tilt = math.radians(-50)
        link(f"ForestEdge_FirePit_Log{i}", burnt,
             (math.cos(a) * 0.2, math.sin(a) * 0.2, 0.28), parent=root,
             rotation=(0, tilt, a + math.pi))
    for i, (a, z) in enumerate(((0.4, 0.07), (2.1, 0.1))):
        link(f"ForestEdge_FirePit_Cross{i}", burnt, (0, 0, z), parent=root, rotation=(0, 0, a))

    # Spare logs stacked beside the ring, on the side away from the stage.
    spare = log_mesh("ForestEdge_Woodpile_Log", 0.75, 0.085)
    for i, (x, y, z) in enumerate(((0.0, 0.0, 0.08), (0.0, 0.18, 0.08), (0.0, 0.09, 0.23))):
        link(f"ForestEdge_FirePit_Spare{i}", spare, (1.05 + x, -0.55 + y, z), parent=root,
             rotation=(0, 0, math.radians(18 + i * 6)))


def build_bench():
    """A log bench: a split log, flat side up, on two short stumps."""
    length, radius, seat = 1.75, 0.21, 0.44
    segments = 12
    verts, faces, face_mats, uvs = [], [], [], []
    for end in (0, 1):
        x = (end - 0.5) * length
        for s in range(segments + 1):
            a = math.pi + s / segments * math.pi
            rr = radius * (1 + 0.04 * math.sin(a * 4 + end * 2))
            verts.append((x, math.cos(a) * rr, seat + math.sin(a) * rr * 0.95))
            uvs.append((s / segments * 0.5, end * length * 0.8))
    ring = segments + 1
    for s in range(segments):
        faces.append((s, s + 1, s + 1 + ring, s + ring))
        face_mats.append(0)
    faces.append((ring - 1, 0, ring, 2 * ring - 1))  # flat sawn top
    face_mats.append(1)
    faces.append(tuple(range(ring - 1, -1, -1)))
    face_mats.append(1)
    faces.append(tuple(range(ring, 2 * ring)))
    face_mats.append(1)
    seat_mesh = make_mesh("ForestEdge_Bench_Seat", verts, faces, [MAT["bark"], MAT["sawn"]],
                          face_mats=face_mats, uvs=uvs)
    leg = log_mesh("ForestEdge_Bench_Leg", seat - radius * 0.8 + 0.06, 0.15)
    return seat_mesh, leg, seat - radius * 0.8 + 0.06


def build_lantern(root, light_name):
    """Shepherd's crook pole with a lantern hung toward the stage (Blender +Y)."""
    top = 1.78
    pole_pts = [(0, 0, -0.1), (0, 0, top)]
    hook_r = 0.17
    for s in range(1, 13):
        a = math.pi - s / 12 * math.pi
        pole_pts.append((0, hook_r + math.cos(a) * hook_r, top + math.sin(a) * hook_r * 0.9))
    pole_pts.append((0, hook_r * 2 + 0.01, top - 0.08))
    v, f, u = tube(pole_pts, [0.022] * len(pole_pts), segments=6, cap=True)
    link(f"{root.name}_Pole", make_mesh(f"{root.name}_Pole", v, f, MAT["iron"], uvs=u), parent=root)
    hx, hy = 0, hook_r * 2 + 0.01
    # Bail wire.
    v, f, u = tube([(hx, hy, top - 0.08), (hx, hy, top - 0.2)], [0.005, 0.005], segments=4)
    link(f"{root.name}_Bail", make_mesh(f"{root.name}_Bail", v, f, MAT["iron"], uvs=u), parent=root)
    body_top = top - 0.2
    w, glass_h = 0.075, 0.17
    # Cap, glass and base.
    cap_v = [(hx - w * 1.15, hy - w * 1.15, body_top - 0.03), (hx + w * 1.15, hy - w * 1.15, body_top - 0.03),
             (hx + w * 1.15, hy + w * 1.15, body_top - 0.03), (hx - w * 1.15, hy + w * 1.15, body_top - 0.03),
             (hx, hy, body_top + 0.04)]
    cap_f = [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4), (3, 2, 1, 0)]
    link(f"{root.name}_Cap", make_mesh(f"{root.name}_Cap", cap_v, cap_f, MAT["iron"], smooth=False), parent=root)
    gz0, gz1 = body_top - 0.03 - glass_h, body_top - 0.03
    gv = [(hx - w, hy - w, gz0), (hx + w, hy - w, gz0), (hx + w, hy + w, gz0), (hx - w, hy + w, gz0),
          (hx - w, hy - w, gz1), (hx + w, hy - w, gz1), (hx + w, hy + w, gz1), (hx - w, hy + w, gz1)]
    gf = [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    link(f"{root.name}_Glass", make_mesh(f"{root.name}_Glass", gv, gf, MAT["glass"], smooth=False), parent=root)
    bv = [(hx - w * 1.1, hy - w * 1.1, gz0 - 0.025), (hx + w * 1.1, hy - w * 1.1, gz0 - 0.025),
          (hx + w * 1.1, hy + w * 1.1, gz0 - 0.025), (hx - w * 1.1, hy + w * 1.1, gz0 - 0.025),
          (hx - w * 1.1, hy - w * 1.1, gz0), (hx + w * 1.1, hy - w * 1.1, gz0),
          (hx + w * 1.1, hy + w * 1.1, gz0), (hx - w * 1.1, hy + w * 1.1, gz0)]
    bf = [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7), (3, 2, 1, 0)]
    link(f"{root.name}_Base", make_mesh(f"{root.name}_Base", bv, bf, MAT["iron"], smooth=False), parent=root)
    for i, (sx, sy) in enumerate(((-1, -1), (1, -1), (1, 1), (-1, 1))):
        v, f, u = tube([(hx + sx * w, hy + sy * w, gz0), (hx + sx * w, hy + sy * w, gz1)], [0.006, 0.006],
                       segments=4, cap=False)
        link(f"{root.name}_Post{i}", make_mesh(f"{root.name}_Post{i}", v, f, MAT["iron"], uvs=u), parent=root)
    empty(light_name, (hx, hy, (gz0 + gz1) / 2), parent=root)


def build_edges():
    fire = empty("ForestEdge_FirePit")
    build_fire_pit(fire)
    seat, leg, leg_len = build_bench()
    for name in ("ForestEdge_BenchA", "ForestEdge_BenchB"):
        holder = empty(name)
        link(f"{name}_Seat", seat, parent=holder)
        for i, x in enumerate((-0.58, 0.58)):
            link(f"{name}_Leg{i}", leg, (x, 0, leg_len / 2 - 0.04), parent=holder,
                 rotation=(0, math.pi / 2, 0.3 * i))
    for key in ("A", "B", "C"):
        holder = empty(f"ForestEdge_Lantern{key}")
        build_lantern(holder, f"ForestEdge_Lantern{key}_Light")


# --------------------------------------------------------------- checks

def check_clearance():
    """Nothing fixed may stand within the 16 m stage radius below head height
    (canopy overhead is fine). Edge pieces and templates move, so they are
    not checked here."""
    bpy.context.view_layer.update()
    worst = {}
    for obj in bpy.data.objects:
        if obj.type != "MESH" or obj.name.startswith(("ForestEdge", "ForestTemplate")):
            continue
        matrix = obj.matrix_world
        for vertex in obj.data.vertices:
            p = matrix @ vertex.co
            if p.z - terrain_height(p.x, p.y) > 2.2:
                continue
            r = math.hypot(p.x, p.y)
            key = obj.name.split("_")[1]
            worst[key] = min(worst.get(key, 1e9), r)
    for name, r in sorted(worst.items(), key=lambda kv: kv[1]):
        print(f"FOREST_CLEARANCE {name} {r:.2f}")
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
        export_image_format="WEBP",
        export_cameras=False,
        export_lights=False,
    )
    print(f"FOREST_CLEARING_RAW={RAW_GLB}")


def main():
    reset()
    build_materials()
    build_templates()
    build_trees()
    build_edges()
    check_clearance()
    export()
    tris = sum(len(o.data.polygons) for o in bpy.data.objects if o.type == "MESH")
    print(f"FOREST_CLEARING_OBJECTS={len(bpy.data.objects)} POLYGONS={tris}")


main()
