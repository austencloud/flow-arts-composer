"""Build the lifted Blossom garden's ground and fixed set in Blender (2026-12-02).

Run headless only, after node scripts/build-blossom-trees-r2.mjs:
  "C:/Program Files/Blender Foundation/Blender 5.0/blender.exe" -b --factory-startup \
      --python scripts/build-blossom-garden-r2.py
Then optimise: node scripts/optimize-blossom-garden-r2.mjs

Jace's brief of 2026-12-02: a cherry garden at night under a full moon,
lantern light on the blossom, petals on still water. The old garden model
(blossom_environment.glb) is no longer loaded; its cherry trees are split out
unchanged into blossom_trees_r2.glb by build-blossom-trees-r2.mjs, and this
script rebuilds everything else that is fixed:

- the ground, from the old terrain heights so every tree root still meets it,
  but flat garden floor out to 16.8 m (nothing fixed inside a 16 m stage), the
  old river channel behind the stage filled, and a still pond of three lobes
  cut into the slope behind and left of the stage, beyond the largest stage;
- shore stones round the pond, an arched footbridge over its neck;
- stepping stones that carry the runtime paths on from 16.8 m out of the light;
- shaped rocks and low clipped shrubs between the trees, all beyond 17 m;
- hills in silhouette and one far pagoda roof;
- templates the runtime places round the terrace (stone lantern, low bench,
  three rocks, a stepping stone) and in the trees (paper lantern).

Nothing is textured: the runtime shades stone, moss and ground in world metres.
The old .blend sources and the old model are left as they were.

Coordinates are written in the viewer's axes (x left in the opening view, y up,
z away from the opening camera) through T(); the glTF export turns Blender
(x, y, z) into Three (x, z, -y), so T(x, y, z) is Blender (x, -z, y). The
runtime does not turn this model (the old one was turned half a turn).
Shared numbers live in src/lib/shared/3d/environments/worlds/blossom/
blossom-garden-layout.json.
"""

from __future__ import annotations

import json
import math
import random
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils import noise

ROOT = Path(__file__).resolve().parents[1]
LAYOUT = json.loads(
    (ROOT / "src/lib/shared/3d/environments/worlds/blossom/blossom-garden-layout.json").read_text()
)
HEIGHTS = json.loads((ROOT / "blender/blossom-r2/terrain-heights.json").read_text())
BLEND_PATH = ROOT / "blender" / "blossom-r2" / "blossom-garden-r2.blend"
RAW_GLB = ROOT / "static" / "models" / "blossom" / "blossom_garden_r2_raw.glb"
EXPORT_COLLECTION = "EXPORT_blossom_garden_r2"
RNG = random.Random(20261202)

FLOOR = LAYOUT["gardenFloor"]
FLAT_R = LAYOUT["flatRadius"]
BLEND_R = LAYOUT["blendRadius"]
POND = LAYOUT["pond"]
WATER = POND["water"]


def T(x: float, y: float, z: float) -> Vector:
    return Vector((x, -z, y))


def smoothstep(edge0: float, edge1: float, value: float) -> float:
    t = max(0.0, min(1.0, (value - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def fbm(x: float, y: float, seed: float, octaves: int = 3) -> float:
    return noise.fractal(Vector((x, y, seed)), 1.0, 2.0, octaves, noise_basis="PERLIN_NEW")


def material(name, color, roughness, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name)
    try:
        mat.use_nodes = True
    except AttributeError:
        pass
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    if emission:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    mat.diffuse_color = (*color, 1.0)
    return mat


class Builder:
    """Collects parts, each with a material and a vertex tint, into one object."""

    def __init__(self, name, materials):
        self.name = name
        self.materials = materials
        self.bm = bmesh.new()
        self.col = self.bm.loops.layers.color.new("Col")

    def merge(self, temp, mat, smooth=True, tint=(1.0, 1.0, 1.0), tint_fn=None):
        index = self.materials.index(mat)
        mapping = {}
        for v in temp.verts:
            mapping[v] = self.bm.verts.new(v.co)
        for f in temp.faces:
            try:
                nf = self.bm.faces.new([mapping[v] for v in f.verts])
            except ValueError:
                continue
            nf.material_index = index
            nf.smooth = smooth
            for loop, src in zip(nf.loops, f.verts):
                t = tint_fn(src.co) if tint_fn else tint
                loop[self.col] = (*t, 1.0)
        temp.free()

    def rock(self, centre, size, mat, seed, flat=0.55, tint=(1.0, 1.0, 1.0), sink=0.25, yaw=0.0):
        """A shaped garden rock: a noisy icosphere, flattened and sunk."""
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
        for v in bm.verts:
            n = v.co.normalized()
            d = 1.0 + 0.28 * noise.noise(n * 1.7 + Vector((seed, seed * 0.3, 0)))
            d += 0.08 * noise.noise(n * 4.1 + Vector((0, seed, seed)))
            v.co = n * d
            # Planar facets read as split stone rather than a blob.
            if v.co.z > 0.35:
                v.co.z = 0.35 + (v.co.z - 0.35) * 0.45
        bmesh.ops.scale(bm, vec=Vector((size[0], size[2], size[1] * flat)), verts=bm.verts)
        bmesh.ops.rotate(bm, cent=Vector((0, 0, 0)), matrix=Matrix.Rotation(yaw, 3, "Z"), verts=bm.verts)
        bmesh.ops.translate(bm, vec=T(centre[0], centre[1] - size[1] * flat * sink, centre[2]), verts=bm.verts)
        self.merge(bm, mat, smooth=False, tint=tint)

    def box(self, size, centre, mat, yaw=0.0, bevel=0.0, tint=(1.0, 1.0, 1.0), frame=None):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=Vector((size[0], size[2], size[1])), verts=bm.verts)
        if bevel > 0:
            bmesh.ops.bevel(bm, geom=list(bm.edges), offset=min(bevel, min(size) * 0.45),
                            segments=1, affect="EDGES")
        m = Matrix.Translation(T(*centre)) @ Matrix.Rotation(yaw, 4, "Z")
        if frame is not None:
            m = frame @ m
        bmesh.ops.transform(bm, matrix=m, verts=bm.verts)
        self.merge(bm, mat, smooth=False, tint=tint)

    def lathe(self, profile, mat, segments=12, centre=(0.0, 0.0, 0.0), tint=(1.0, 1.0, 1.0),
              smooth=True, frame=None, squash=1.0):
        """profile: list of (radius, height) bottom to top, around Three y."""
        bm = bmesh.new()
        rings = []
        for r, h in profile:
            ring = []
            for s in range(segments):
                a = 2 * math.pi * s / segments
                ring.append(bm.verts.new(T(centre[0] + math.cos(a) * r,
                                           centre[1] + h,
                                           centre[2] + math.sin(a) * r * squash)))
            rings.append(ring)
        for lower, upper in zip(rings, rings[1:]):
            for s in range(segments):
                bm.faces.new([lower[s], lower[(s + 1) % segments], upper[(s + 1) % segments], upper[s]])
        if profile[0][0] > 0:
            bm.faces.new(list(reversed(rings[0])))
        if profile[-1][0] > 0:
            bm.faces.new(rings[-1])
        if frame is not None:
            bmesh.ops.transform(bm, matrix=frame, verts=bm.verts)
        self.merge(bm, mat, smooth=smooth, tint=tint)

    def finish(self, collection, extras=None):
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
        collection.objects.link(obj)
        return obj


# ---------------------------------------------------------------- ground


def old_height(x: float, z: float) -> float:
    origin, step, size = HEIGHTS["origin"], HEIGHTS["step"], HEIGHTS["size"]
    fx = min(max((x - origin) / step, 0.0), size - 1.001)
    fz = min(max((z - origin) / step, 0.0), size - 1.001)
    i, j = int(fx), int(fz)
    tx, tz = fx - i, fz - j
    h = HEIGHTS["heights"]
    a = h[j * size + i] * (1 - tx) + h[j * size + i + 1] * tx
    b = h[(j + 1) * size + i] * (1 - tx) + h[(j + 1) * size + i + 1] * tx
    return a * (1 - tz) + b * tz


def pond_distance(x: float, z: float) -> float:
    """Normalised distance to the pond: below 1 is water."""
    return min(math.hypot((x - l["x"]) / l["rx"], (z - l["z"]) / l["rz"]) for l in POND["lobes"])


def root_guard(x: float, z: float) -> float:
    """1 near a tree root, where the old ground must stay exactly as it was."""
    return max(1.0 - smoothstep(1.6, 2.6, math.hypot(x - rx, z - rz)) for rx, rz in LAYOUT["treeRoots"])


def ground_height(x: float, z: float) -> float:
    r = math.hypot(x, z)
    old = old_height(x, z)
    # The old river channel ran behind the stage; it is filled.
    if old < FLOOR:
        old = FLOOR + (old - FLOOR) * 0.15 * smoothstep(BLEND_R, BLEND_R + 8.0, r)
    flat = FLOOR + 0.025 * fbm(x * 0.21, z * 0.21, 3.0)
    h = flat + (old - flat) * smoothstep(FLAT_R, BLEND_R, r)
    d = pond_distance(x, z)
    if d < 1.75:
        shore = WATER + 0.16 + 0.05 * fbm(x * 0.6, z * 0.6, 9.0)
        bed = WATER - 0.75 * (1.0 - smoothstep(0.35, 1.0, d))
        target = bed if d < 1.0 else shore
        k = 1.0 - smoothstep(1.0, 1.75, d)
        if d < 1.0:
            h = bed
        else:
            # Raise a low front so the water is held; cut a high back down.
            h = h + (target - h) * k
    guard = root_guard(x, z)
    return h + (old_height(x, z) - h) * guard if r > FLAT_R else h


def ground_colour(x: float, z: float, y: float) -> tuple[float, float, float]:
    n = fbm(x * 0.18, z * 0.18, 21.0)
    m = fbm(x * 0.9, z * 0.9, 5.0)
    moss = (0.30 + 0.06 * n, 0.42 + 0.08 * n, 0.24 + 0.04 * m)
    earth = (0.36, 0.31, 0.25)
    d = pond_distance(x, z)
    wet = 1.0 - smoothstep(1.0, 1.5, d)
    t = 0.25 + 0.25 * m
    c = tuple(moss[i] * (1 - t) + earth[i] * t for i in range(3))
    return tuple(c[i] * (1 - 0.45 * wet) for i in range(3))


def build_ground(collection, mats):
    """A 0.75 m grid over the old terrain's 144 m square, re-shaped."""
    size, step, origin = HEIGHTS["size"], HEIGHTS["step"], HEIGHTS["origin"]
    b = Builder("BG_Ground", [mats["ground"]])
    bm = bmesh.new()
    verts = []
    for j in range(size):
        for i in range(size):
            x, z = origin + i * step, origin + j * step
            verts.append(bm.verts.new(T(x, ground_height(x, z), z)))
    for j in range(size - 1):
        for i in range(size - 1):
            a, c = verts[j * size + i], verts[j * size + i + 1]
            d, e = verts[(j + 1) * size + i], verts[(j + 1) * size + i + 1]
            bm.faces.new([a, d, e, c])
    b.merge(bm, mats["ground"], smooth=True,
            tint_fn=lambda co: ground_colour(co.x, -co.y, co.z))
    return b.finish(collection, {"bgRole": "ground"})


# ---------------------------------------------------------------- pond


def pond_outline(samples: int = 160) -> list[tuple[float, float]]:
    """The water's edge, marched round the lobes' union from its centroid."""
    cx = sum(l["x"] * l["rx"] * l["rz"] for l in POND["lobes"]) / sum(l["rx"] * l["rz"] for l in POND["lobes"])
    cz = sum(l["z"] * l["rx"] * l["rz"] for l in POND["lobes"]) / sum(l["rx"] * l["rz"] for l in POND["lobes"])
    points = []
    for s in range(samples):
        a = 2 * math.pi * s / samples
        dx, dz = math.cos(a), math.sin(a)
        r = 0.0
        while r < 20 and pond_distance(cx + dx * (r + 0.02), cz + dz * (r + 0.02)) < 1.0:
            r += 0.02
        points.append((cx + dx * r, cz + dz * r))
    return points


def build_shore(collection, mats):
    b = Builder("BG_Shore", [mats["stone"], mats["moss_stone"]])
    edge = pond_outline(120)
    for k, (x, z) in enumerate(edge):
        if RNG.random() < 0.42:
            continue
        # Clear of the bridge's feet.
        br = LAYOUT["bridge"]
        if math.hypot(x - br["x"], z - br["z"]) < 1.7:
            continue
        s = RNG.uniform(0.28, 0.62)
        y = ground_height(x, z)
        mat = mats["moss_stone"] if RNG.random() < 0.35 else mats["stone"]
        tone = RNG.uniform(0.75, 1.05)
        b.rock((x, max(y, WATER + 0.05), z), (s * RNG.uniform(1.0, 1.5), s, s * RNG.uniform(0.8, 1.3)),
               mat, seed=k * 1.7, flat=RNG.uniform(0.5, 0.75), tint=(tone, tone, tone * 1.03),
               yaw=RNG.uniform(0, math.pi))
    return b.finish(collection, {"bgRole": "fixed"})


def build_bridge(collection, mats):
    """An arched footbridge of dark timber over the pond's neck."""
    br = LAYOUT["bridge"]
    ax, az = br["axisX"], br["axisZ"]
    length, arch, width = br["length"], br["arch"], br["width"]
    yaw = math.atan2(ax, -az)  # Blender yaw that turns local +x along the axis
    frame = Matrix.Translation(T(br["x"], WATER, br["z"])) @ Matrix.Rotation(
        math.atan2(-az, ax), 4, "Z")
    b = Builder("BG_Bridge", [mats["timber"], mats["lacquer"]])
    planks = 15
    for i in range(planks):
        t = (i + 0.5) / planks
        x = (t - 0.5) * length
        y = 0.22 + arch * (1 - (2 * t - 1) ** 2)
        slope = math.atan(arch * -4 * (2 * t - 1) * 2 / length)
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=Vector((length / planks * 1.02, width, 0.06)), verts=bm.verts)
        bmesh.ops.transform(bm, matrix=frame @ Matrix.Translation(Vector((x, 0, y)))
                            @ Matrix.Rotation(slope, 4, "Y"), verts=bm.verts)
        tone = RNG.uniform(0.8, 1.0)
        b.merge(bm, mats["timber"], smooth=False, tint=(tone, tone, tone))
    # Rails: posts and a curved top rail each side, lacquered.
    for side in (-1, 1):
        prev = None
        for i in range(9):
            t = i / 8
            x = (t - 0.5) * length
            y = 0.22 + arch * (1 - (2 * t - 1) ** 2)
            top = Vector((x, side * width * 0.46, y + 0.62))
            foot = Vector((x, side * width * 0.46, y))
            bm = bmesh.new()
            bmesh.ops.create_cube(bm, size=1.0)
            bmesh.ops.scale(bm, vec=Vector((0.07, 0.07, 0.62)), verts=bm.verts)
            bmesh.ops.transform(bm, matrix=frame @ Matrix.Translation((top + foot) / 2), verts=bm.verts)
            b.merge(bm, mats["lacquer"], smooth=False)
            if prev is not None:
                d = top - prev
                bm = bmesh.new()
                bmesh.ops.create_cube(bm, size=1.0)
                bmesh.ops.scale(bm, vec=Vector((d.length + 0.04, 0.06, 0.06)), verts=bm.verts)
                rot = Matrix.Rotation(-math.atan2(d.z, d.x), 4, "Y")
                bmesh.ops.transform(bm, matrix=frame @ Matrix.Translation((top + prev) / 2) @ rot, verts=bm.verts)
                b.merge(bm, mats["lacquer"], smooth=False)
            prev = top
    # Two stringers carry the arch.
    for side in (-1, 1):
        for i in range(12):
            t0, t1 = i / 12, (i + 1) / 12
            p0 = Vector(((t0 - 0.5) * length, side * width * 0.5, 0.12 + arch * (1 - (2 * t0 - 1) ** 2)))
            p1 = Vector(((t1 - 0.5) * length, side * width * 0.5, 0.12 + arch * (1 - (2 * t1 - 1) ** 2)))
            d = p1 - p0
            bm = bmesh.new()
            bmesh.ops.create_cube(bm, size=1.0)
            bmesh.ops.scale(bm, vec=Vector((d.length + 0.02, 0.09, 0.2)), verts=bm.verts)
            rot = Matrix.Rotation(-math.atan2(d.z, d.x), 4, "Y")
            bmesh.ops.transform(bm, matrix=frame @ Matrix.Translation((p0 + p1) / 2) @ rot, verts=bm.verts)
            b.merge(bm, mats["timber"], smooth=False, tint=(0.7, 0.68, 0.66))
    return b.finish(collection, {"bgRole": "fixed"})


# ---------------------------------------------------------------- planting


def path_points():
    for path in LAYOUT["paths"]:
        a = math.radians(path["azimuth"])
        dx, dz = math.sin(a), math.cos(a)
        yield path, dx, dz


def clear_of_paths(x: float, z: float, margin: float) -> bool:
    for path, dx, dz in path_points():
        along = x * dx + z * dz
        if along < 0 or along > path["to"] + 1:
            continue
        across = abs(x * dz - z * dx)
        if across < margin:
            return False
    return True


def build_far_stepping_stones(collection, mats):
    """Each path's stones from 17 m on, following the ground."""
    b = Builder("BG_PathStones", [mats["stone"]])
    for path, dx, dz in path_points():
        r = FLAT_R + 0.35
        k = 0
        while r < path["to"]:
            wobble = 0.22 * math.sin(k * 1.9 + path["azimuth"])
            x = dx * r + dz * wobble
            z = dz * r - dx * wobble
            y = ground_height(x, z)
            s = RNG.uniform(0.3, 0.38)
            tone = RNG.uniform(0.85, 1.05)
            b.rock((x, y + 0.03, z), (s * 1.25, 0.16, s), mats["stone"], seed=k + path["azimuth"],
                   flat=0.45, tint=(tone, tone, tone), sink=0.6, yaw=RNG.uniform(0, math.pi))
            r += RNG.uniform(0.72, 0.85)
            k += 1
    return b.finish(collection, {"bgRole": "fixed"})


def in_camera_corridor(x: float, z: float) -> bool:
    """Inside the sector the viewer camera looks through (layout cameraCorridor)."""
    corridor = LAYOUT["cameraCorridor"]
    azimuth = math.degrees(math.atan2(x, z))
    return abs(azimuth) > 180 - corridor["halfAngleDeg"] and math.hypot(x, z) < corridor["to"]


def build_planting(collection, mats):
    """Shaped rocks and clipped shrub mounds between the trees, beyond 17 m.

    Spots inside the camera corridor draw the same random numbers but build
    into throwaway builders, so the rest of the planting stays as it was."""
    kept_rocks = Builder("BG_GardenRocks", [mats["stone"], mats["moss_stone"]])
    kept_shrubs = Builder("BG_Shrubs", [mats["shrub"]])
    dropped_rocks = Builder("BG_DroppedRocks", [mats["stone"], mats["moss_stone"]])
    dropped_shrubs = Builder("BG_DroppedShrubs", [mats["shrub"]])
    placed = []
    attempts = 0
    while len(placed) < 150 and attempts < 6000:
        attempts += 1
        a = RNG.uniform(0, 2 * math.pi)
        r = RNG.uniform(17.6, 46.0)
        x, z = math.sin(a) * r, math.cos(a) * r
        if pond_distance(x, z) < 1.9 or not clear_of_paths(x, z, 1.4):
            continue
        if any(math.hypot(x - rx, z - rz) < 2.2 for rx, rz in LAYOUT["treeRoots"]):
            continue
        if any(math.hypot(x - px, z - pz) < 2.3 for px, pz in placed):
            continue
        placed.append((x, z))
        clear = in_camera_corridor(x, z)
        rocks = dropped_rocks if clear else kept_rocks
        shrubs = dropped_shrubs if clear else kept_shrubs
        y = ground_height(x, z)
        if RNG.random() < 0.3:
            s = RNG.uniform(0.45, 1.1)
            tone = RNG.uniform(0.7, 1.0)
            rocks.rock((x, y, z), (s * RNG.uniform(1.0, 1.6), s, s), mats["moss_stone" if RNG.random() < 0.5 else "stone"],
                       seed=len(placed) * 0.37, flat=RNG.uniform(0.55, 0.9), tint=(tone, tone, tone),
                       yaw=RNG.uniform(0, math.pi))
        else:
            # A clipped azalea mound (o-karikomi): a soft dome, a little flat.
            s = RNG.uniform(0.6, 1.3)
            tone = RNG.uniform(0.75, 1.1)
            bm = bmesh.new()
            bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
            for v in bm.verts:
                n = v.co.normalized()
                v.co = n * (1.0 + 0.12 * noise.noise(n * 2.3 + Vector((len(placed), 0, 0))))
            bmesh.ops.scale(bm, vec=Vector((s * 1.3, s * 1.1, s * 0.62)), verts=bm.verts)
            bmesh.ops.translate(bm, vec=T(x, y + s * 0.25, z), verts=bm.verts)
            shrubs.merge(bm, mats["shrub"], smooth=True, tint=(tone * 0.9, tone, tone * 0.85))
    for dropped in (dropped_rocks, dropped_shrubs):
        dropped.bm.free()
    return [kept_rocks.finish(collection, {"bgRole": "fixed"}), kept_shrubs.finish(collection, {"bgRole": "fixed"})]


# ---------------------------------------------------------------- distance


def build_hills(collection, mats):
    """Two rings of hills in silhouette beyond the garden's bowl."""
    b = Builder("BG_Hills", [mats["far"]])
    for ring, (r0, r1, base, amp, seed) in enumerate([(78, 105, 6.0, 9.0, 1.0), (115, 170, 10.0, 22.0, 7.0)]):
        segs = 96
        bm = bmesh.new()
        inner, outer = [], []
        for s in range(segs):
            a = 2 * math.pi * s / segs
            dx, dz = math.sin(a), math.cos(a)
            h = base + amp * (0.5 + 0.5 * fbm(dx * 2.2 + seed, dz * 2.2, seed, 4))
            inner.append(bm.verts.new(T(dx * r0, -1.0, dz * r0)))
            outer.append(bm.verts.new(T(dx * (r0 + r1) / 2, h, dz * (r0 + r1) / 2)))
        rim = [bm.verts.new(T(math.sin(2 * math.pi * s / segs) * r1, h * 0.0 + base * 0.6,
                                math.cos(2 * math.pi * s / segs) * r1)) for s in range(segs)]
        for s in range(segs):
            t = (s + 1) % segs
            bm.faces.new([inner[s], inner[t], outer[t], outer[s]])
            bm.faces.new([outer[s], outer[t], rim[t], rim[s]])
        tone = 0.8 if ring == 0 else 0.6
        b.merge(bm, mats["far"], smooth=True, tint=(tone, tone, tone))
    return b.finish(collection, {"bgRole": "far"})


def build_pagoda(collection, mats):
    """One far pagoda: five dark roofs with upturned eaves on a hill top."""
    p = LAYOUT["pagoda"]
    x, z = p["x"], p["z"]
    a = math.atan2(x, z)
    r = math.hypot(x, z)
    ground = 10.0 + 22.0 * (0.5 + 0.5 * fbm(math.sin(a) * 2.2 + 7.0, math.cos(a) * 2.2, 7.0, 4))
    # The hill's crest sits at the ring's middle radius; the pagoda stands on it.
    b = Builder("BG_Pagoda", [mats["far"]])
    y = ground * (1.0 - abs(r - 142.5) / 27.5) - 0.5
    width = 7.0
    for storey in range(5):
        w = width * (1.0 - storey * 0.12)
        y0 = y + storey * 3.4
        b.box((w * 0.55, 2.2, w * 0.55), (x, y0 + 1.1, z), mats["far"])
        # Roof: a shallow pyramid with lifted corners.
        bm = bmesh.new()
        c = T(x, y0 + 2.2, z)
        ring = []
        for k in range(4):
            ang = math.pi / 4 + k * math.pi / 2
            ring.append(bm.verts.new(c + Vector((math.cos(ang) * w * 0.82, math.sin(ang) * w * 0.82, 0.55))))
        mid = []
        for k in range(4):
            ang = k * math.pi / 2
            mid.append(bm.verts.new(c + Vector((math.cos(ang) * w * 0.55, math.sin(ang) * w * 0.55, 0.15))))
        top = bm.verts.new(c + Vector((0, 0, 1.25)))
        for k in range(4):
            bm.faces.new([ring[k], mid[(k + 1) % 4], top])
            bm.faces.new([mid[k], ring[k], top])
        b.merge(bm, mats["far"], smooth=False)
    b.box((0.35, 6.0, 0.35), (x, y + 5 * 3.4 + 3.0, z), mats["far"])
    return b.finish(collection, {"bgRole": "far"})


# ---------------------------------------------------------------- templates


def build_templates(collection, mats):
    """Pieces the runtime places: around the terrace's rim and in the trees.
    Each sits on its own origin, ground at y = 0, facing +z (towards the stage
    centre when the runtime turns it)."""
    out = []
    # Stone lantern (kasuga-doro), about 1.35 m tall. Its fire box opening
    # faces +z and -z; the paper inside is a separate glow template.
    t = Builder("BT_StoneLantern", [mats["lantern_stone"]])
    t.lathe([(0.3, 0.0), (0.3, 0.09), (0.24, 0.12), (0.2, 0.16)], mats["lantern_stone"], segments=6, smooth=False)
    t.lathe([(0.075, 0.16), (0.075, 0.62), (0.095, 0.66)], mats["lantern_stone"], segments=10)
    t.lathe([(0.24, 0.66), (0.27, 0.72), (0.23, 0.76), (0.0, 0.76)], mats["lantern_stone"], segments=6, smooth=False)
    # Fire box: four corner posts and a sill, open on every side.
    for cx, cz in ((-0.13, -0.13), (0.13, -0.13), (-0.13, 0.13), (0.13, 0.13)):
        t.box((0.07, 0.28, 0.07), (cx, 0.9, cz), mats["lantern_stone"])
    t.box((0.34, 0.035, 0.34), (0.0, 1.05, 0.0), mats["lantern_stone"])
    # Roof: a hexagonal hat with turned-up corners, and a jewel finial.
    t.lathe([(0.0, 1.06), (0.42, 1.08), (0.44, 1.12), (0.28, 1.2), (0.08, 1.27)], mats["lantern_stone"],
            segments=6, smooth=False)
    t.lathe([(0.08, 1.27), (0.075, 1.31), (0.06, 1.34), (0.0, 1.42)], mats["lantern_stone"], segments=8)
    out.append(t.finish(collection, {"bgRole": "template"}))
    g = Builder("BT_StoneLanternGlow", [mats["washi"]])
    g.box((0.19, 0.2, 0.19), (0.0, 0.9, 0.0), mats["washi"])
    out.append(g.finish(collection, {"bgRole": "template"}))

    # Low stone bench: two blocks and a long slab, 1.7 m.
    bench = Builder("BT_Bench", [mats["stone"]])
    bench.box((0.32, 0.3, 0.34), (-0.6, 0.15, 0.0), mats["stone"], bevel=0.03, tint=(0.85, 0.85, 0.85))
    bench.box((0.32, 0.3, 0.34), (0.6, 0.15, 0.0), mats["stone"], bevel=0.03, tint=(0.85, 0.85, 0.85))
    bench.box((1.7, 0.12, 0.42), (0.0, 0.36, 0.0), mats["stone"], bevel=0.03)
    out.append(bench.finish(collection, {"bgRole": "template"}))

    for k, (sx, sy, sz, flat) in enumerate([(0.75, 0.55, 0.6, 0.85), (0.55, 0.85, 0.45, 1.0), (1.1, 0.4, 0.7, 0.7)]):
        r = Builder(f"BT_Rock{k}", [mats["moss_stone"] if k == 1 else mats["stone"]])
        r.rock((0.0, 0.0, 0.0), (sx, sy, sz), mats["moss_stone"] if k == 1 else mats["stone"],
               seed=11.3 * (k + 1), flat=flat, sink=0.2)
        out.append(r.finish(collection, {"bgRole": "template"}))

    stone = Builder("BT_SteppingStone", [mats["stone"]])
    stone.rock((0.0, 0.03, 0.0), (0.42, 0.16, 0.36), mats["stone"], seed=4.4, flat=0.45, sink=0.6)
    out.append(stone.finish(collection, {"bgRole": "template"}))

    # Paper lantern (chochin) hung by a cord: cord top at y = 0, body below.
    hung = Builder("BT_HungLantern", [mats["timber"]])
    hung.lathe([(0.0, -0.06), (0.012, -0.06), (0.012, -0.72), (0.0, -0.72)], mats["timber"], segments=4)
    hung.lathe([(0.1, -0.72), (0.1, -0.78), (0.0, -0.78)], mats["timber"], segments=10)
    hung.lathe([(0.0, -1.32), (0.1, -1.32), (0.1, -1.38), (0.0, -1.38)], mats["timber"], segments=10)
    out.append(hung.finish(collection, {"bgRole": "template"}))
    paper = Builder("BT_HungLanternGlow", [mats["washi"]])
    prof = []
    for i in range(9):
        t = i / 8
        prof.append((0.1 + 0.15 * math.sin(math.pi * t), -0.78 - 0.54 * t))
    paper.lathe(list(reversed(prof)), mats["washi"], segments=14)
    out.append(paper.finish(collection, {"bgRole": "template"}))
    return out


# ---------------------------------------------------------------- main


def export_glb(collection):
    bpy.ops.object.select_all(action="DESELECT")
    selected = [obj for obj in collection.objects if obj.type == "MESH"]
    for obj in selected:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = selected[0]
    RAW_GLB.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(RAW_GLB), export_format="GLB", use_selection=True, export_yup=True,
        export_apply=True, export_materials="EXPORT", export_texcoords=False, export_normals=True,
        export_tangents=False, export_vertex_color="ACTIVE", export_all_vertex_colors=False,
        export_attributes=True, export_extras=True, export_cameras=False, export_lights=False,
    )
    print(f"BLOSSOM_GARDEN_RAW={RAW_GLB}")


def main():
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    collection = bpy.data.collections.new(EXPORT_COLLECTION)
    bpy.context.scene.collection.children.link(collection)
    mats = {
        "ground": material("BG_GardenGround", (1.0, 1.0, 1.0), 0.95),
        "stone": material("BG_Stone", (0.34, 0.35, 0.36), 0.8),
        "moss_stone": material("BG_MossStone", (0.27, 0.32, 0.24), 0.88),
        "lantern_stone": material("BG_LanternStone", (0.46, 0.45, 0.42), 0.85),
        "timber": material("BG_Timber", (0.2, 0.13, 0.09), 0.75),
        "lacquer": material("BG_Lacquer", (0.42, 0.08, 0.05), 0.5),
        "shrub": material("BG_Shrub", (0.08, 0.15, 0.07), 0.92),
        "far": material("BG_Far", (0.05, 0.07, 0.09), 1.0),
        "washi": material("BG_Washi", (1.0, 0.8, 0.55), 0.7, emission=(1.0, 0.66, 0.34), emission_strength=3.0),
    }
    build_ground(collection, mats)
    build_shore(collection, mats)
    build_bridge(collection, mats)
    build_far_stepping_stones(collection, mats)
    build_planting(collection, mats)
    build_hills(collection, mats)
    build_pagoda(collection, mats)
    build_templates(collection, mats)
    BLEND_PATH.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH))
    export_glb(collection)
    edge = pond_outline(96)
    print("POND_OUTLINE=" + json.dumps([[round(x, 3), round(z, 3)] for x, z in edge]))


main()
