"""Build the Ocean scene's sunken plaza set in Blender (lift, 2026-12-02).

Run headless only:
  "C:/Program Files/Blender Foundation/Blender 5.0/blender.exe" -b --factory-startup \
      --python scripts/build-ocean-plaza.py
Then optimise: node scripts/optimize-ocean-plaza-glb.mjs

History. The scene used to load two GLBs: the sculpted seabed
(ocean-environment.glb, blender-export-ocean-seabed.py) and the authored reef
(ocean_flora_scene.glb, 24.7 MB of Meshy coral, blender-export-ocean-full.py),
with a procedural rune-glow dais as the stage. Review on 2026-11-24 found it a
murky teal room: no sunlight through water, a grey hex slab with a stump, fog
beyond a rock arch. The generated composition (build-ocean-composition.py) was
already judged against the authored reef and not shipped; this pass does not
revisit either. It replaces both GLBs with one small set built here.

The design (Jace, 2026-12-02): a sunken plaza on a reef shelf twelve metres
down at midday. What is authored here (static, beyond a 16 m stage radius):
the sand shelf with its drop-off into deep water on the back left, the reef
behind the plaza with a rock arch, further reef heads fading out. Templates
the runtime places round the plaza's rim as the stage grows: broken column
stumps, coral heads, sea fans, giant clams, kelp. Templates the runtime moves:
the boat hull on the surface (from boat.glb) and a ray (from ray.glb).
The plaza floor, the water surface, the light and everything that moves are
made at runtime (src/lib/shared/3d/environments/worlds/ocean/).

No image textures: every surface is a named material the runtime shades.

Blender is Z-up; the glTF export turns Blender (x, y, z) into Three
(x, z, -y). A bearing is measured in the Three ground plane from +Z (towards
the default camera) round to +X; Three (sin b, cos b) is Blender (sin b, -cos b).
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
RAW_GLB = ROOT / "static" / "models" / "ocean" / "ocean-plaza_raw.glb"
BOAT_SOURCE = ROOT / "static" / "models" / "ocean" / "boat.glb"
RAY_SOURCE = ROOT / "static" / "models" / "ocean" / "ray.glb"
EXPORT_COLLECTION = "EXPORT_ocean_plaza"

# Keep in step with ocean-plaza-layout.ts.
SAND_LEVEL = -0.06
FLAT_RADIUS = 24.0
DROP_BEARING = math.radians(235.0)
DROP_HALF_WIDTH = math.radians(48.0)
DROP_START = 27.0
DROP_DEPTH = 34.0
ARCH_BEARING = math.radians(162.0)
ARCH_DISTANCE = 27.0
TERRAIN_OUTER_RADIUS = 110.0
# Nothing fixed comes nearer the centre than this (a 16 m stage radius, plus
# room for the plaza's kerb). Checked on the built mesh and written to
# FACTS_JSON for tests/unit/3d-worker-renderer/ocean-plaza-layout.test.ts.
FIXED_CLEARANCE = 17.0
FIXED_OBJECTS = ("OP_Reef", "OP_FarReef", "OP_Arch")
FACTS_JSON = ROOT / "scripts" / "ocean-plaza-facts.json"

RNG = random.Random(20261202)


# ---------------------------------------------------------------- utilities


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


def bearing_xy(bearing: float, distance: float) -> Vector:
    """Blender ground point for a Three bearing and distance."""
    return Vector((math.sin(bearing) * distance, -math.cos(bearing) * distance))


def angle_between(a: float, b: float) -> float:
    d = (a - b + math.pi) % (2 * math.pi) - math.pi
    return abs(d)


MATERIALS: dict[str, bpy.types.Material] = {}


def material(name: str, color: tuple[float, float, float], roughness: float) -> bpy.types.Material:
    existing = MATERIALS.get(name)
    if existing:
        return existing
    mat = bpy.data.materials.new(name)
    try:
        mat.use_nodes = True
    except AttributeError:
        pass
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = 0.0
    mat.diffuse_color = (*color, 1.0)
    MATERIALS[name] = mat
    return mat


def mats():
    return {
        "sand": material("OP_Sand", (0.78, 0.66, 0.48), 0.95),
        "rock": material("OP_Rock", (0.42, 0.39, 0.35), 0.9),
        "stone": material("OP_Limestone", (0.74, 0.70, 0.62), 0.85),
        "orange": material("OP_CoralOrange", (0.86, 0.42, 0.18), 0.8),
        "pink": material("OP_CoralPink", (0.86, 0.45, 0.58), 0.8),
        "violet": material("OP_CoralViolet", (0.52, 0.36, 0.78), 0.8),
        "fan": material("OP_SeaFan", (0.78, 0.30, 0.52), 0.8),
        "kelp": material("OP_Kelp", (0.42, 0.40, 0.14), 0.7),
        "shell": material("OP_ClamShell", (0.80, 0.76, 0.66), 0.7),
        "mantle": material("OP_ClamMantle", (0.18, 0.36, 0.78), 0.5),
        "hull": material("OP_BoatHull", (0.05, 0.05, 0.06), 0.8),
        "ray": material("OP_RaySkin", (0.16, 0.17, 0.18), 0.7),
    }


def make_object(name: str, bm: bmesh.types.BMesh, materials: list[bpy.types.Material],
                collection: bpy.types.Collection, smooth: bool = True) -> bpy.types.Object:
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for mat in materials:
        mesh.materials.append(mat)
    for poly in mesh.polygons:
        poly.use_smooth = smooth
    obj = bpy.data.objects.new(name, mesh)
    collection.objects.link(obj)
    return obj


def append_mesh(target: bmesh.types.BMesh, source: bmesh.types.BMesh, matrix: Matrix,
                material_index: int) -> None:
    source.transform(matrix)
    for face in source.faces:
        face.material_index = material_index
    data = bpy.data.meshes.new("_tmp")
    source.to_mesh(data)
    source.free()
    target.from_mesh(data)
    bpy.data.meshes.remove(data)


def blob(radius: float, squash: float, roughness: float, seed: float,
         subdivisions: int = 3, flat_bottom: float | None = None) -> bmesh.types.BMesh:
    """A noise-displaced icosphere: rock, reef or coral mass."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdivisions, radius=1.0)
    offset = Vector((seed * 13.1, seed * 7.7, seed * 3.3))
    for vert in bm.verts:
        n = vert.co.normalized()
        large = noise.noise(n * 1.3 + offset)
        small = noise.noise(n * 4.2 + offset * 1.7)
        scale = radius * (1.0 + roughness * (0.55 * large + 0.18 * small))
        vert.co = Vector((n.x * scale, n.y * scale, n.z * scale * squash))
        if flat_bottom is not None and vert.co.z < flat_bottom:
            vert.co.z = flat_bottom
    return bm


# ---------------------------------------------------------------- terrain


def terrain_height(x: float, y: float) -> float:
    r = math.hypot(x, y)
    # Three bearing from Blender point: Three x = x, Three z = -y.
    bearing = math.atan2(x, -y)
    h = SAND_LEVEL
    rise = smoothstep(FLAT_RADIUS, FLAT_RADIUS + 14.0, r)
    dunes = noise.noise(Vector((x * 0.06, y * 0.06, 0.4))) * 0.9
    dunes += noise.noise(Vector((x * 0.19, y * 0.19, 2.1))) * 0.18
    h += rise * (dunes + 0.6 * smoothstep(30.0, 70.0, r))
    # The drop-off: a falling edge into deep water on the back left.
    closeness = angle_between(bearing, DROP_BEARING)
    weight = 1.0 - smoothstep(DROP_HALF_WIDTH * 0.55, DROP_HALF_WIDTH, closeness)
    if weight > 0.0:
        edge = DROP_START + noise.noise(Vector((bearing * 3.0, 0.0, 5.0))) * 2.5
        fall = smoothstep(edge, edge + 9.0, r)
        h -= weight * fall * DROP_DEPTH
        h += weight * fall * noise.noise(Vector((x * 0.15, y * 0.15, 9.0))) * 2.0
    return h


def build_terrain(collection, m) -> None:
    bm = bmesh.new()
    angular = 176
    radii = [0.0]
    r = 0.0
    while r < TERRAIN_OUTER_RADIUS:
        step = 1.6 if r < FLAT_RADIUS else (0.9 if r < 48 else 2.4)
        r += step
        radii.append(min(r, TERRAIN_OUTER_RADIUS))
    rings: list[list[bmesh.types.BMVert]] = []
    centre = bm.verts.new((0.0, 0.0, terrain_height(0.0, 0.0)))
    for radius in radii[1:]:
        ring = []
        for index in range(angular):
            a = 2 * math.pi * index / angular
            x, y = math.cos(a) * radius, math.sin(a) * radius
            ring.append(bm.verts.new((x, y, terrain_height(x, y))))
        rings.append(ring)
    for index in range(angular):
        bm.faces.new((centre, rings[0][index], rings[0][(index + 1) % angular]))
    for inner, outer in zip(rings, rings[1:]):
        for index in range(angular):
            j = (index + 1) % angular
            bm.faces.new((inner[index], outer[index], outer[j], inner[j]))
    bm.normal_update()
    make_object("OP_Seabed", bm, [m["sand"]], collection)


# ---------------------------------------------------------------- reef


def reef_cluster(bm, centre: Vector, size: float, m_index: dict[str, int], seed: int) -> None:
    rng = random.Random(seed)
    ground = terrain_height(centre.x, centre.y)
    count = rng.randint(3, 6)
    for i in range(count):
        offset = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1))) * size * 0.8
        radius = size * rng.uniform(0.45, 0.9)
        squash = rng.uniform(0.55, 0.95)
        rock = blob(radius, squash, 0.42, seed * 1.37 + i, subdivisions=3)
        at = Vector((centre.x + offset.x, centre.y + offset.y,
                     ground - radius * squash * 0.35))
        reach = max(v.co.xy.length for v in rock.verts)
        if at.xy.length - reach < FIXED_CLEARANCE + 0.3:
            # Push the rock straight out until its nearest side clears.
            at.xy = at.xy.normalized() * (FIXED_CLEARANCE + 0.3 + reach)
        append_mesh(bm, rock, Matrix.Translation(at) @ Matrix.Rotation(rng.uniform(0, 6.3), 4, "Z"),
                    m_index["rock"])
        # Coral dressing on top of the larger rocks.
        if radius > size * 0.55:
            for k in range(rng.randint(1, 3)):
                colour = rng.choice(["orange", "pink", "violet"])
                cr = radius * rng.uniform(0.22, 0.38)
                coral = blob(cr, rng.uniform(0.5, 0.8), 0.25, seed * 2.1 + k + i, subdivisions=2)
                phi = rng.uniform(0, 2 * math.pi)
                top = at + Vector((math.cos(phi) * radius * 0.35, math.sin(phi) * radius * 0.35,
                                   radius * squash * 0.72))
                append_mesh(bm, coral, Matrix.Translation(top), m_index[colour])


def build_reef(collection, m) -> None:
    order = ["rock", "orange", "pink", "violet"]
    m_index = {name: i for i, name in enumerate(order)}
    near = bmesh.new()
    # The reef behind the plaza and round its sides, 20 to 32 m out.
    spots: list[tuple[float, float, float]] = []
    rng = random.Random(7)
    for bearing_deg in range(64, 216, 9):
        b = math.radians(bearing_deg + rng.uniform(-3, 3))
        if angle_between(b, ARCH_BEARING) < math.radians(9):
            continue
        spots.append((b, rng.uniform(21.0, 29.0), rng.uniform(2.0, 3.6)))
    for bearing_deg in range(286, 360 + 52, 14):
        b = math.radians(bearing_deg % 360 + rng.uniform(-4, 4))
        spots.append((b, rng.uniform(22.0, 31.0), rng.uniform(1.6, 3.0)))
    for index, (b, d, size) in enumerate(spots):
        reef_cluster(near, bearing_xy(b, d), size, m_index, 100 + index)
    make_object("OP_Reef", near, [m[name] for name in order], collection)

    far = bmesh.new()
    for index in range(30):
        b = rng.uniform(0, 2 * math.pi)
        if angle_between(b, DROP_BEARING) < DROP_HALF_WIDTH:
            continue
        d = rng.uniform(38.0, 70.0)
        p = bearing_xy(b, d)
        size = rng.uniform(3.0, 6.5)
        rock = blob(size, rng.uniform(0.5, 1.1), 0.5, 300 + index, subdivisions=2)
        append_mesh(far, rock, Matrix.Translation((p.x, p.y, terrain_height(p.x, p.y) - size * 0.3)), 0)
    make_object("OP_FarReef", far, [m["rock"]], collection)


def build_arch(collection, m) -> None:
    """A rock arch: a swept, noise-displaced tube on a half ellipse."""
    bm = bmesh.new()
    span = 5.2
    rise = 8.0
    path_steps = 40
    ring_steps = 14
    rings = []
    for i in range(path_steps + 1):
        t = math.pi * i / path_steps
        cx = -math.cos(t) * span
        cz = math.sin(t) * rise - 1.2
        tangent = Vector((math.sin(t) * span, 0.0, math.cos(t) * rise)).normalized()
        side = Vector((0.0, 1.0, 0.0))
        normal = tangent.cross(side).normalized()
        thickness = 1.45 + 0.9 * (1.0 - math.sin(t)) + 0.35 * noise.noise(Vector((t * 2.0, 0.0, 1.0)))
        ring = []
        for j in range(ring_steps):
            a = 2 * math.pi * j / ring_steps
            direction = normal * math.cos(a) + side * math.sin(a) * 1.15
            point = Vector((cx, 0.0, cz)) + direction * thickness
            bump = noise.noise(point * 0.55 + Vector((3.0, 1.0, 2.0))) * 0.55
            bump += noise.noise(point * 1.6) * 0.18
            point += direction * bump
            ring.append(bm.verts.new(point))
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for j in range(ring_steps):
            k = (j + 1) % ring_steps
            bm.faces.new((a[j], b[j], b[k], a[k]))
    # Cap the feet below the sand.
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.subdivide_edges(bm, edges=list(bm.edges), cuts=1, use_grid_fill=True)
    for vert in bm.verts:
        vert.co += vert.normal * noise.noise(vert.co * 2.3 + Vector((9.0, 0.0, 0.0))) * 0.12
    centre = bearing_xy(ARCH_BEARING, ARCH_DISTANCE)
    ground = terrain_height(centre.x, centre.y)
    # Face the plaza: the arch's opening looks back along the bearing.
    yaw = math.atan2(centre.y, centre.x) + math.pi / 2
    bm.transform(Matrix.Translation((centre.x, centre.y, ground)) @ Matrix.Rotation(yaw, 4, "Z"))
    # Coral on the arch's shoulders.
    rng = random.Random(42)
    order = ["rock", "orange", "pink", "violet"]
    data = bpy.data.meshes.new("_arch")
    bm.to_mesh(data)
    bm.free()
    arch = bmesh.new()
    arch.from_mesh(data)
    bpy.data.meshes.remove(data)
    for k in range(9):
        t = rng.uniform(0.15, 0.85) * math.pi
        cx = -math.cos(t) * span
        cz = math.sin(t) * rise - 1.2 + 1.5
        coral = blob(rng.uniform(0.35, 0.7), 0.6, 0.3, 50 + k, subdivisions=2)
        local = Vector((cx, rng.uniform(-0.6, 0.6), cz))
        world = Matrix.Translation((centre.x, centre.y, ground)) @ Matrix.Rotation(yaw, 4, "Z") @ local
        append_mesh(arch, coral, Matrix.Translation(world), 1 + k % 3)
    make_object("OP_Arch", arch, [m[name] for name in order], collection)


# ---------------------------------------------------------------- templates


def template_column(collection, m, name: str, height: float, fallen: bool) -> None:
    bm = bmesh.new()
    # Square plinth.
    plinth = bmesh.new()
    bmesh.ops.create_cube(plinth, size=1.0)
    bmesh.ops.scale(plinth, vec=Vector((1.05, 1.05, 0.28)), verts=plinth.verts)
    bmesh.ops.bevel(plinth, geom=list(plinth.edges), offset=0.04, segments=2, affect="EDGES")
    append_mesh(bm, plinth, Matrix.Translation((0, 0, 0.1)), 0)
    # Fluted shaft with a broken top.
    shaft = bmesh.new()
    segments = 40
    rings = 10
    radius = 0.38
    seed = height * 3.1
    grid = []
    for i in range(rings + 1):
        z = 0.24 + (height - 0.24) * i / rings
        ring = []
        for j in range(segments):
            a = 2 * math.pi * j / segments
            flute = 1.0 - 0.06 * max(0.0, math.cos(a * 10)) ** 2
            r = radius * flute * (1.0 - 0.04 * i / rings)
            top_z = z
            if i == rings:
                top_z = z + noise.noise(Vector((math.cos(a) * 1.4, math.sin(a) * 1.4, seed))) * 0.22 \
                    - 0.1 * math.cos(a - 0.8)
            ring.append(shaft.verts.new((math.cos(a) * r, math.sin(a) * r, top_z)))
        grid.append(ring)
    for a_ring, b_ring in zip(grid, grid[1:]):
        for j in range(segments):
            k = (j + 1) % segments
            shaft.faces.new((a_ring[j], a_ring[k], b_ring[k], b_ring[j]))
    shaft.faces.new(grid[-1])
    for vert in shaft.verts:
        chip = noise.noise(vert.co * 3.0 + Vector((seed, 0, 0)))
        if chip > 0.35:
            vert.co.x *= 1.0 - (chip - 0.35) * 0.18
            vert.co.y *= 1.0 - (chip - 0.35) * 0.18
    append_mesh(bm, shaft, Matrix.Identity(4), 0)
    if fallen:
        drum = bmesh.new()
        bmesh.ops.create_cone(drum, cap_ends=True, segments=32, radius1=0.36, radius2=0.36, depth=0.85)
        for vert in drum.verts:
            vert.co += vert.co.normalized() * noise.noise(vert.co * 3.0) * 0.04
        append_mesh(bm, drum,
                    Matrix.Translation((1.15, 0.35, 0.32)) @ Matrix.Rotation(math.pi / 2, 4, "Y")
                    @ Matrix.Rotation(0.4, 4, "X"), 0)
    obj = make_object(name, bm, [m["stone"]], collection)
    obj.data.polygons.foreach_set("use_smooth", [False] * len(obj.data.polygons))


def template_coral_head(collection, m, name: str, colours: list[str], seed: int) -> None:
    rng = random.Random(seed)
    order = ["rock"] + colours
    bm = bmesh.new()
    base = blob(0.75, 0.55, 0.35, seed, subdivisions=3, flat_bottom=-0.1)
    append_mesh(bm, base, Matrix.Translation((0, 0, 0.0)), 0)
    for k in range(rng.randint(4, 6)):
        index = 1 + k % len(colours)
        r = rng.uniform(0.25, 0.48)
        lobe = blob(r, rng.uniform(0.6, 0.9), 0.3, seed * 3 + k, subdivisions=3)
        # Brain-coral grooves on some lobes.
        if k % 2 == 0:
            for vert in lobe.verts:
                groove = abs(math.sin(noise.noise(vert.co * 3.5 + Vector((k, 0, 0))) * 9.0))
                vert.co *= 1.0 - 0.06 * (1.0 - groove)
        phi = rng.uniform(0, 2 * math.pi)
        rad = rng.uniform(0.1, 0.55)
        at = Vector((math.cos(phi) * rad, math.sin(phi) * rad, 0.3 + rng.uniform(0.0, 0.25)))
        append_mesh(bm, lobe, Matrix.Translation(at), index)
    # A few staghorn branches.
    for k in range(rng.randint(3, 6)):
        cone = bmesh.new()
        length = rng.uniform(0.3, 0.6)
        bmesh.ops.create_cone(cone, cap_ends=True, segments=6, radius1=0.05, radius2=0.025, depth=length)
        phi = rng.uniform(0, 2 * math.pi)
        tilt = rng.uniform(0.2, 0.7)
        at = Vector((math.cos(phi) * 0.35, math.sin(phi) * 0.35, 0.55))
        matrix = (Matrix.Translation(at) @ Matrix.Rotation(phi, 4, "Z") @ Matrix.Rotation(tilt, 4, "Y")
                  @ Matrix.Translation((0, 0, length / 2)))
        append_mesh(bm, cone, matrix, 1 + (k + 1) % len(colours))
    make_object(name, bm, [m[c] for c in order], collection)


def fan_branches(points, start: Vector, direction: float, length: float, depth: int, rng) -> None:
    end = start + Vector((math.sin(direction) * length, 0.0, math.cos(direction) * length))
    points.append((start, end, 0.022 * (0.6 + depth * 0.25)))
    if depth == 0:
        return
    for spread in (-0.42, 0.38):
        fan_branches(points, end, direction + spread + rng.uniform(-0.15, 0.15),
                     length * rng.uniform(0.62, 0.8), depth - 1, rng)


def template_sea_fan(collection, m, name: str, seed: int, height: float) -> None:
    rng = random.Random(seed)
    segments: list[tuple[Vector, Vector, float]] = []
    fan_branches(segments, Vector((0, 0, 0)), 0.0, height * 0.28, 5, rng)
    bm = bmesh.new()
    for start, end, radius in segments:
        # Flat fans: bend slightly into a cup.
        curve = lambda p: Vector((p.x, 0.12 * (p.x ** 2), p.z))
        a, b = curve(start), curve(end)
        d = b - a
        if d.length < 1e-4:
            continue
        rod = bmesh.new()
        bmesh.ops.create_cone(rod, cap_ends=False, segments=4, radius1=radius * 1.1,
                              radius2=radius * 0.8, depth=d.length)
        rotation = d.normalized().to_track_quat("Z", "Y").to_matrix().to_4x4()
        append_mesh(bm, rod, Matrix.Translation((a + b) / 2) @ rotation, 0)
    # A fine mesh membrane between the branches reads as the fan's lattice.
    obj = make_object(name, bm, [m["fan"]], collection)


def template_kelp(collection, m, name: str, seed: int) -> None:
    rng = random.Random(seed)
    bm = bmesh.new()
    for stalk in range(rng.randint(3, 5)):
        height = rng.uniform(3.4, 5.6)
        base = Vector((rng.uniform(-0.35, 0.35), rng.uniform(-0.35, 0.35), 0.0))
        lean = Vector((rng.uniform(-0.25, 0.25), rng.uniform(-0.25, 0.25)))
        steps = 18
        width = rng.uniform(0.12, 0.2)
        twist = rng.uniform(0, 6.3)
        verts = []
        for i in range(steps + 1):
            t = i / steps
            centre = base + Vector((lean.x * t * height * 0.3 + 0.12 * math.sin(t * 7 + seed),
                                    lean.y * t * height * 0.3, t * height))
            a = twist + t * 2.2
            w = width * (0.35 + 0.65 * math.sin(min(1.0, t * 1.3 + 0.05) * math.pi * 0.9))
            side = Vector((math.cos(a), math.sin(a), 0.0)) * w
            verts.append((bm.verts.new(centre - side), bm.verts.new(centre + side)))
        for (a0, a1), (b0, b1) in zip(verts, verts[1:]):
            bm.faces.new((a0, a1, b1, b0))
        # Gas bladders and blades along the stalk.
        for i in range(2, steps, 2):
            t = i / steps
            centre = (verts[i][0].co + verts[i][1].co) / 2
            a = rng.uniform(0, 6.3)
            blade_len = rng.uniform(0.35, 0.7)
            tip = centre + Vector((math.cos(a) * blade_len, math.sin(a) * blade_len, blade_len * 0.6))
            normal = Vector((-math.sin(a), math.cos(a), 0.0)) * 0.07
            v0 = bm.verts.new(centre)
            v1 = bm.verts.new((centre + tip) / 2 + normal)
            v2 = bm.verts.new(tip)
            v3 = bm.verts.new((centre + tip) / 2 - normal)
            bm.faces.new((v0, v1, v2, v3))
    obj = make_object(name, bm, [m["kelp"]], collection)


def template_clam(collection, m, name: str) -> None:
    bm = bmesh.new()
    length, width, depth = 0.95, 0.62, 0.3
    for side in (-1, 1):
        shell = bmesh.new()
        bmesh.ops.create_uvsphere(shell, u_segments=36, v_segments=12, radius=1.0)
        doomed = [v for v in shell.verts if v.co.z * side < -0.02]
        bmesh.ops.delete(shell, geom=doomed, context="VERTS")
        for vert in shell.verts:
            angle = math.atan2(vert.co.y, vert.co.x)
            # Fluted ribs and a wavy lip.
            rib = 1.0 + 0.07 * math.cos(angle * 7)
            vert.co.x *= length * rib
            vert.co.y *= width * rib
            vert.co.z *= depth
            if abs(vert.co.z) < 0.05:
                vert.co.z += side * 0.04 * math.sin(angle * 7)
        # Open the upper valve a little.
        hinge = Matrix.Rotation(-0.28 if side > 0 else 0.0, 4, "X")
        append_mesh(bm, shell, Matrix.Translation((0, 0, depth)) @ hinge, 0)
    mantle = blob(0.42, 0.25, 0.25, 9, subdivisions=3)
    for vert in mantle.verts:
        vert.co.x *= 2.0
    append_mesh(bm, mantle, Matrix.Translation((0, 0.05, depth + 0.03)), 1)
    make_object(name, bm, [m["shell"], m["mantle"]], collection)


def import_glb(path: Path) -> list[bpy.types.Object]:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(path))
    return [obj for obj in bpy.data.objects if obj not in before]


def template_from_glb(collection, path: Path, name: str, target_length: float,
                      mat: bpy.types.Material, decimate: float | None) -> None:
    imported = import_glb(path)
    meshes = [obj for obj in imported if obj.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for obj in meshes:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.parent = None
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for other in imported:
        if other is not obj and other.name in bpy.data.objects:
            bpy.data.objects.remove(other, do_unlink=True)
    if decimate is not None:
        modifier = obj.modifiers.new("decimate", "DECIMATE")
        modifier.ratio = decimate
        bpy.ops.object.modifier_apply(modifier=modifier.name)
    # Centre on the bounding box, longest side along X, scaled to length.
    coords = [Vector(v.co) for v in obj.data.vertices]
    lo = Vector((min(c.x for c in coords), min(c.y for c in coords), min(c.z for c in coords)))
    hi = Vector((max(c.x for c in coords), max(c.y for c in coords), max(c.z for c in coords)))
    size = hi - lo
    centre = (lo + hi) / 2
    matrix = Matrix.Translation(-centre)
    if size.y > size.x:
        matrix = Matrix.Rotation(math.pi / 2, 4, "Z") @ matrix
    scale = target_length / max(size.x, size.y)
    obj.data.transform(Matrix.Scale(scale, 4) @ matrix)
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    for attribute in list(obj.data.uv_layers):
        obj.data.uv_layers.remove(attribute)
    for attribute in list(obj.data.color_attributes):
        obj.data.color_attributes.remove(attribute)
    obj.name = name
    obj.data.name = name
    for coll in list(obj.users_collection):
        coll.objects.unlink(obj)
    collection.objects.link(obj)


def build_templates(collection, m) -> None:
    template_column(collection, m, "OP_TemplateColumnA", 1.55, fallen=False)
    template_column(collection, m, "OP_TemplateColumnB", 0.85, fallen=True)
    template_coral_head(collection, m, "OP_TemplateCoralA", ["orange", "pink"], 11)
    template_coral_head(collection, m, "OP_TemplateCoralB", ["violet", "pink"], 23)
    template_coral_head(collection, m, "OP_TemplateCoralC", ["orange", "violet"], 37)
    template_sea_fan(collection, m, "OP_TemplateSeaFanA", 5, 1.7)
    template_sea_fan(collection, m, "OP_TemplateSeaFanB", 8, 1.3)
    template_kelp(collection, m, "OP_TemplateKelp", 3)
    template_clam(collection, m, "OP_TemplateClam")
    template_from_glb(collection, BOAT_SOURCE, "OP_TemplateBoat", 7.5, m["hull"], 0.5)
    template_from_glb(collection, RAY_SOURCE, "OP_TemplateRay", 1.9, m["ray"], None)


# ---------------------------------------------------------------- export


def export_glb(collection: bpy.types.Collection) -> None:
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
        export_cameras=False,
        export_lights=False,
    )
    print(f"OCEAN_PLAZA_RAW={RAW_GLB}")
    for obj in selected:
        print(f"  {obj.name:28s} {len(obj.data.vertices):7d} vertices")
    import json
    nearest = {}
    for name in FIXED_OBJECTS:
        obj = bpy.data.objects[name]
        nearest[name] = round(min((obj.matrix_world @ v.co).xy.length for v in obj.data.vertices), 3)
    flat = max(r for r in [x * 0.5 for x in range(0, 200)] if all(
        abs(terrain_height(math.cos(a) * r, math.sin(a) * r) - SAND_LEVEL) < 0.02
        for a in [i * 0.2 for i in range(32)]))
    facts = {
        "generatedBy": "scripts/build-ocean-plaza.py",
        "sandLevel": SAND_LEVEL,
        "fixedClearance": FIXED_CLEARANCE,
        "nearestFixedDistance": nearest,
        "flatSandRadius": flat,
        "archBearingDeg": round(math.degrees(ARCH_BEARING), 3),
        "dropBearingDeg": round(math.degrees(DROP_BEARING), 3),
    }
    FACTS_JSON.write_text(json.dumps(facts, indent=2) + "\n", encoding="utf8")
    print(json.dumps(facts))
    for name, distance in nearest.items():
        if distance < FIXED_CLEARANCE:
            raise SystemExit(f"{name} reaches {distance} m from the centre")


def main() -> None:
    clear_scene()
    collection = new_collection(EXPORT_COLLECTION)
    m = mats()
    build_terrain(collection, m)
    build_reef(collection, m)
    build_arch(collection, m)
    build_templates(collection, m)
    export_glb(collection)


main()
