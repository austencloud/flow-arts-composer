"""Compose the Ocean scene's living reef in Blender (headless).

    node scripts/optimize-ocean-reef-glb.mjs prep
    blender -b --factory-startup --python scripts/build-ocean-reef.py [-- --preview]
    node scripts/optimize-ocean-reef-glb.mjs pack

The pieces are real models from the library (Poly Haven rock scans, the
Meshy corals generated months ago, the CC-BY kelp; see CREDITS.md beside the
GLBs), simplified by the prep step to a fixed outline error. This script only
places them, makes the fluted columns and the rock arch, and exports two sets:

- ocean-reef-near: templates the runtime places round the plaza's rim
  (ocean-plaza-layout.ts, OCEAN_EDGE_ITEMS): six coral clusters, two broken
  column drums, a fallen column and four patches of rock, rubble and sea
  grass. Each template is an empty named OR_Template<Name> whose children are
  linked copies of shared piece meshes, so the runtime can instance every
  piece across all the templates it places.
- ocean-reef-far: the fixed reef beyond 17 m: the reef wall on the right
  and back with the arch and the coral tower, the kelp stand on the left and
  back, low reef heads in a ring with sand channels between, and far heads
  that fade into the water. Nothing tall comes nearer than 26 m, outside the
  viewer's 25 m orbit, so the camera never ends up inside a rock.

Both go to WORK as unoptimised GLBs (the Unreal twin imports these), then the
pack step shrinks them for the web. ocean-reef-facts.json records the
distances the layout test checks.

Blender is Z-up; the glTF export turns Blender (x, y, z) into Three
(x, z, -y). A bearing is measured in the Three ground plane from +Z (towards
the default camera) round to +X; Three (sin b, cos b) is Blender (sin b, -cos b).
In a template's own frame Blender +Y faces the plaza centre and -Y faces out.
"""

from __future__ import annotations

import json
import math
import random
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector, noise
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[1]
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def arg(name: str, fallback: str) -> str:
    return ARGS[ARGS.index(name) + 1] if name in ARGS else fallback


WORK = Path(arg("--work", "E:/tka-studio/build/ocean-reef"))
PREP = WORK / "prep"
NEAR_RAW = WORK / "ocean-reef-near_raw.glb"
FAR_RAW = WORK / "ocean-reef-far_raw.glb"
FACTS_JSON = ROOT / "scripts" / "ocean-reef-facts.json"
PREVIEW = "--preview" in ARGS

# Keep in step with scripts/build-ocean-plaza.py (the seabed this reef sits on).
SAND_LEVEL = -0.06
FLAT_RADIUS = 24.0
DROP_BEARING = math.radians(235.0)
DROP_HALF_WIDTH = math.radians(48.0)
DROP_START = 27.0
DROP_DEPTH = 34.0

# Nothing fixed nearer than this; nothing fixed taller than LOW_HEAD_HEIGHT
# nearer than TALL_CLEARANCE (the viewer's orbit is at most 25 m).
FIXED_CLEARANCE = 17.0
TALL_CLEARANCE = 26.0
LOW_HEAD_HEIGHT = 2.6

RNG = random.Random(20261213)

# Real sizes. `width` is the larger horizontal side, `height` the height;
# one of them sets the scale. `squash` flattens a piece along its own Y.
PIECES = {
    "boulder": {"scale": 1.0},
    "coast_rocks": {"scale": 1.0},
    "sand_rocks": {"scale": 1.0, "small": True},
    "stone": {"scale": 2.2, "small": True},
    "encrusted_rock": {"width": 1.3},
    "rock_table": {"width": 1.8},
    "bommie": {"width": 2.4},
    "brain": {"width": 0.8},
    "staghorn": {"width": 0.85},
    "table": {"width": 1.15},
    "fan": {"width": 1.3, "squash": 0.38},
    "branch": {"width": 0.65},
    "tube": {"width": 0.9},
    "grass": {"width": 0.9},
    "kelp_giant": {"height": 9.0},
    "anemone": {"width": 0.32, "small": True},
    "starfish": {"width": 0.2, "small": True},
}


# ---------------------------------------------------------------- utilities


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def smoothstep(edge0: float, edge1: float, value: float) -> float:
    t = max(0.0, min(1.0, (value - edge0) / (edge1 - edge0)))
    return t * t * (3 - 2 * t)


def angle_between(a: float, b: float) -> float:
    d = (a - b) % (2 * math.pi)
    return min(d, 2 * math.pi - d)


def bearing_xy(bearing_deg: float, distance: float) -> Vector:
    b = math.radians(bearing_deg)
    return Vector((math.sin(b) * distance, -math.cos(b) * distance, 0.0))


def terrain_height(x: float, y: float) -> float:
    """The authored seabed (build-ocean-plaza.py), sampled to seat fixed pieces."""
    r = math.hypot(x, y)
    bearing = math.atan2(x, -y)
    h = SAND_LEVEL
    rise = smoothstep(FLAT_RADIUS, FLAT_RADIUS + 14.0, r)
    dunes = noise.noise(Vector((x * 0.06, y * 0.06, 0.4))) * 0.9
    dunes += noise.noise(Vector((x * 0.19, y * 0.19, 2.1))) * 0.18
    h += rise * (dunes + 0.6 * smoothstep(30.0, 70.0, r))
    closeness = angle_between(bearing, DROP_BEARING)
    weight = 1.0 - smoothstep(DROP_HALF_WIDTH * 0.55, DROP_HALF_WIDTH, closeness)
    if weight > 0.0:
        edge = DROP_START + noise.noise(Vector((bearing * 3.0, 0.0, 5.0))) * 2.5
        fall = smoothstep(edge, edge + 9.0, r)
        h -= weight * fall * DROP_DEPTH
        h += weight * fall * noise.noise(Vector((x * 0.15, y * 0.15, 9.0))) * 2.0
    return h


def collection(name: str, exclude: bool = False) -> bpy.types.Collection:
    coll = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(coll)
    if exclude:
        bpy.context.view_layer.layer_collection.children[name].exclude = True
    return coll


def import_glb(path: Path) -> list[bpy.types.Object]:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(path))
    return [obj for obj in bpy.data.objects if obj not in before]


def bounds(obj) -> tuple[Vector, Vector]:
    coords = [obj.matrix_world @ v.co for v in obj.data.vertices]
    lo = Vector((min(c.x for c in coords), min(c.y for c in coords), min(c.z for c in coords)))
    hi = Vector((max(c.x for c in coords), max(c.y for c in coords), max(c.z for c in coords)))
    return lo, hi


# ---------------------------------------------------------------- pieces


class Piece:
    """One library model, normalised: origin at the bottom centre, real size."""

    def __init__(self, piece_id: str, set_name: str, library: bpy.types.Collection):
        path = PREP / f"{piece_id}__{set_name}.glb"
        if not path.exists():
            raise SystemExit(f"Missing {path}: run optimize-ocean-reef-glb.mjs prep first")
        imported = import_glb(path)
        imported_names = [obj.name for obj in imported]
        meshes = [obj for obj in imported if obj.type == "MESH"]
        bpy.ops.object.select_all(action="DESELECT")
        for obj in meshes:
            bpy.context.view_layer.objects.active = obj
            if obj.data.shape_keys is not None:
                obj.shape_key_clear()
            for modifier in list(obj.modifiers):
                # The kelp is skinned: keep its rest pose and drop the bones.
                bpy.ops.object.modifier_apply(modifier=modifier.name)
            obj.select_set(True)
        bpy.context.view_layer.objects.active = meshes[0]
        if len(meshes) > 1:
            bpy.ops.object.join()
        obj = bpy.context.view_layer.objects.active
        world = obj.matrix_world.copy()
        obj.parent = None
        obj.matrix_world = world
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        for name in imported_names:
            other = bpy.data.objects.get(name)
            if other is not None and other is not obj:
                bpy.data.objects.remove(other, do_unlink=True)
        spec = PIECES[piece_id]
        lo, hi = bounds(obj)
        size = hi - lo
        if "width" in spec:
            scale = spec["width"] / max(size.x, size.y)
        elif "height" in spec:
            scale = spec["height"] / size.z
        else:
            scale = spec["scale"]
        squash = spec.get("squash", 1.0)
        centre = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))
        obj.data.transform(
            Matrix.Diagonal((scale, scale * squash, scale, 1.0)) @ Matrix.Translation(-centre)
        )
        obj.data.update()
        self.id = piece_id
        suffix = "" if set_name == "near" else "_far"
        obj.name = f"OR_Piece_{piece_id}{suffix}"
        obj.data.name = f"OR_{piece_id}{suffix}"
        for index, slot in enumerate(obj.material_slots):
            material = slot.material
            if material is None:
                continue
            material.name = f"OR_{piece_id}{suffix}" + (f"_{index}" if index else "")
            even_material(material, small=spec.get("small", False))
        for coll in list(obj.users_collection):
            coll.objects.unlink(obj)
        library.objects.link(obj)
        self.mesh = obj.data
        lo, hi = bounds(obj)
        self.size = hi - lo
        self.bvh = None

    def surface(self) -> BVHTree:
        if self.bvh is None:
            verts = [v.co.copy() for v in self.mesh.vertices]
            polys = [tuple(p.vertices) for p in self.mesh.polygons]
            self.bvh = BVHTree.FromPolygons(verts, polys)
        return self.bvh


def even_material(material: bpy.types.Material, small: bool) -> None:
    """One roughness range, no glow, no metal; small pieces get small textures."""
    if not material.use_nodes:
        return
    for node in material.node_tree.nodes:
        if node.type == "BSDF_PRINCIPLED":
            node.inputs["Metallic"].default_value = 0.0
            if not node.inputs["Roughness"].is_linked:
                node.inputs["Roughness"].default_value = 0.85
            if "Emission Strength" in node.inputs:
                node.inputs["Emission Strength"].default_value = 0.0
        if node.type == "TEX_IMAGE" and node.image is not None and small:
            image = node.image
            if image.size[0] > 512:
                image.scale(512, 512)


class Placer:
    """Places linked copies of pieces under a parent empty."""

    def __init__(self, coll: bpy.types.Collection, parent: bpy.types.Object | None):
        self.coll = coll
        self.parent = parent
        self.count = 0
        self.placed: list[tuple[str, Matrix, Vector]] = []

    def put(self, piece: Piece, location: Vector, yaw: float = 0.0, scale: float | Vector = 1.0,
            tilt: Vector | None = None) -> bpy.types.Object:
        obj = bpy.data.objects.new(f"{self.parent.name if self.parent else 'OR'}.{piece.id}.{self.count}", piece.mesh)
        self.count += 1
        self.coll.objects.link(obj)
        rotation = Euler((0.0, 0.0, yaw)).to_matrix().to_4x4()
        if tilt is not None and tilt.length > 1e-6:
            up = Vector((0, 0, 1))
            lean = up.rotation_difference(tilt.normalized())
            rotation = lean.to_matrix().to_4x4() @ rotation
        s = scale if isinstance(scale, Vector) else Vector((scale, scale, scale))
        local = Matrix.Translation(location) @ rotation @ Matrix.Diagonal((s.x, s.y, s.z, 1.0))
        if self.parent is not None:
            obj.parent = self.parent
            obj.matrix_parent_inverse = Matrix.Identity(4)
        obj.matrix_basis = local
        radius = max(piece.size.x * s.x, piece.size.y * s.y) / 2
        self.placed.append((piece.id, local, Vector((location.x, location.y, location.z + piece.size.z * s.z)), radius))
        return obj


def drop_onto(piece: Piece, local_matrix: Matrix, x: float, y: float, fallback_z: float = 0.0):
    """Ray straight down onto a placed piece; returns the hit point and normal."""
    inverse = local_matrix.inverted()
    origin = inverse @ Vector((x, y, 50.0))
    direction = (inverse.to_3x3() @ Vector((0, 0, -1))).normalized()
    hit, normal, _, _ = piece.surface().ray_cast(origin, direction)
    if hit is None:
        return Vector((x, y, fallback_z)), Vector((0, 0, 1))
    world_hit = local_matrix @ hit
    world_normal = (local_matrix.to_3x3().inverted().transposed() @ normal).normalized()
    return world_hit, world_normal


def towards(normal: Vector, amount: float) -> Vector:
    return Vector((0, 0, 1)).lerp(normal, amount)


# ---------------------------------------------------------------- columns


def fluted_column(name: str, radius: float, length: float, seed: int, broken_top: bool,
                  broken_bottom: bool, material: bpy.types.Material) -> bpy.types.Mesh:
    """A Doric-style drum: twenty shallow flutes, worn and chipped, broken ends."""
    flutes = 20
    per_flute = 8
    columns = flutes * per_flute
    rows = max(6, int(length / 0.09))
    bm = bmesh.new()
    phase = seed * 1.7

    def end_height(theta: float, top: bool) -> float:
        if top:
            if not broken_top:
                return length
            slant = 0.32 * radius * math.cos(theta - phase)
            rough = noise.noise(Vector((math.cos(theta) * 2.2, math.sin(theta) * 2.2, seed))) * 0.1
            jag = noise.noise(Vector((math.cos(theta) * 7.0, math.sin(theta) * 7.0, seed + 3))) * 0.03
            return length - 0.08 + slant + rough + jag
        if not broken_bottom:
            return 0.0
        slant = 0.12 * radius * math.cos(theta + phase)
        rough = noise.noise(Vector((math.cos(theta) * 2.4, math.sin(theta) * 2.4, seed + 9))) * 0.06
        return 0.06 + slant + rough

    def radius_at(theta: float, z: float) -> float:
        f = (theta * flutes / (2 * math.pi)) % 1.0
        flute = 1.0 - (2.0 * f - 1.0) ** 2
        r = radius - 0.06 * radius * flute
        p = Vector((math.cos(theta), math.sin(theta), z / radius))
        wear = noise.noise(p * 1.4 + Vector((seed, 0, 0))) * 0.025 * radius
        edge = max(smoothstep(0.75, 1.0, z / max(length, 1e-3)), 1 - smoothstep(0.0, 0.2, z / max(length, 1e-3)))
        chip = max(0.0, noise.noise(p * 5.0 + Vector((0, seed, 0))) - 0.3) * (0.05 + 0.1 * edge) * radius
        return r + wear - chip

    rings = []
    for row in range(rows + 1):
        ring = []
        t = row / rows
        for index in range(columns):
            theta = 2 * math.pi * index / columns
            z0 = end_height(theta, False)
            z1 = end_height(theta, True)
            z = z0 + (z1 - z0) * t
            r = radius_at(theta, z)
            # Edges wear round where the stone broke.
            r *= 1.0 - 0.06 * (smoothstep(0.85, 1.0, t) if broken_top else 0) \
                - 0.06 * ((1 - smoothstep(0.0, 0.15, t)) if broken_bottom else 0)
            ring.append(bm.verts.new((math.cos(theta) * r, math.sin(theta) * r, z)))
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for index in range(columns):
            j = (index + 1) % columns
            bm.faces.new((a[index], a[j], b[j], b[index]))

    def cap(ring, top: bool) -> None:
        # A rough fracture surface: one jittered inner ring, then a centre.
        mean = sum(v.co.z for v in ring) / len(ring)
        inner = []
        for index, v in enumerate(ring):
            theta = 2 * math.pi * index / len(ring)
            bump = noise.noise(Vector((math.cos(theta) * 3, math.sin(theta) * 3, seed + 5))) * 0.09
            z = v.co.z * 0.5 + mean * 0.5 + bump * (1 if top else -1)
            inner.append(bm.verts.new((v.co.x * 0.55, v.co.y * 0.55, z)))
        count = len(ring)
        for index in range(count):
            j = (index + 1) % count
            quad = (ring[index], ring[j], inner[j], inner[index])
            bm.faces.new(quad if top else tuple(reversed(quad)))
        centre_z = mean + noise.noise(Vector((seed, 1.0, 2.0))) * 0.04 * (1 if top else -1)
        centre = bm.verts.new((0.0, 0.0, centre_z))
        for index in range(count):
            j = (index + 1) % count
            tri = (inner[index], inner[j], centre)
            bm.faces.new(tri if top else tuple(reversed(tri)))

    cap(rings[-1], True)
    cap(rings[0], False)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    # The fluted sides are smooth; the broken faces keep hard, rough facets.
    for polygon in mesh.polygons:
        polygon.use_smooth = abs(polygon.normal.z) < 0.6
    mesh.materials.append(material)
    return mesh


class MadePiece:
    """A mesh made here (columns, arch), used like a library piece."""

    def __init__(self, piece_id: str, mesh: bpy.types.Mesh, library: bpy.types.Collection):
        self.id = piece_id
        self.mesh = mesh
        obj = bpy.data.objects.new(f"OR_Piece_{piece_id}", mesh)
        library.objects.link(obj)
        lo, hi = bounds(obj)
        self.size = hi - lo
        self.bvh = None

    surface = Piece.surface


def stone_material() -> bpy.types.Material:
    """Plaza limestone. The runtime shades it like the slabs (OR_Stone)."""
    material = bpy.data.materials.new("OR_Stone")
    material.use_nodes = True
    bsdf = material.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.42, 0.4, 0.35, 1)
    bsdf.inputs["Roughness"].default_value = 0.88
    return material


# ---------------------------------------------------------------- rock arch


def rock_arch(name: str, span: float, rise: float, thickness: float, seed: int,
              material: bpy.types.Material) -> bpy.types.Mesh:
    """A natural rock arch: a swept, lumpy tube, legs sunk into the sand.

    UVs are a box projection so the boulder scan's texture wraps it."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    along = 64
    around = 22
    rings = []
    half = span / 2
    for i in range(along + 1):
        t = i / along
        # Two straight legs that sink 1.2 m into the sand, and the curve.
        if t < 0.12:
            k = t / 0.12
            centre = Vector((-half, 0, -1.2 + k * 1.2))
            tangent = Vector((0, 0, 1))
        elif t > 0.88:
            k = (t - 0.88) / 0.12
            centre = Vector((half, 0, -k * 1.2))
            tangent = Vector((0, 0, -1))
        else:
            a = math.pi * (1 - (t - 0.12) / 0.76)
            centre = Vector((math.cos(a) * half, 0, math.sin(a) * rise))
            tangent = Vector((-math.sin(a) * half, 0, math.cos(a) * rise)).normalized() * -1
        side = Vector((0, 1, 0))
        normal = tangent.cross(side).normalized()
        thick = thickness * (1.0 + 0.45 * (1 - math.sin(math.pi * min(max(t, 0.0), 1.0))))
        ring = []
        for j in range(around):
            phi = 2 * math.pi * j / around
            direction = normal * math.cos(phi) + side * math.sin(phi) * 1.15
            p = centre + direction * thick * 0.5
            lump = noise.noise(p * 0.55 + Vector((seed, 0, 0))) * 0.32 * thickness
            lump += noise.noise(p * 1.7 + Vector((0, seed, 0))) * 0.09 * thickness
            ring.append(bm.verts.new(p + direction * lump))
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for j in range(around):
            k = (j + 1) % around
            bm.faces.new((a[j], a[k], b[k], b[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    for face in bm.faces:
        n = face.normal
        axis = max(range(3), key=lambda i: abs(n[i]))
        for loop in face.loops:
            co = loop.vert.co
            u, v = [(co.y, co.z), (co.x, co.z), (co.x, co.y)][axis]
            loop[uv_layer].uv = (u * 0.3, v * 0.3)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for polygon in mesh.polygons:
        polygon.use_smooth = True
    mesh.materials.append(material)
    return mesh


# ---------------------------------------------------------------- near set


def template_root(coll, name: str, x: float) -> bpy.types.Object:
    root = bpy.data.objects.new(name, None)
    root.empty_display_type = "PLAIN_AXES"
    root.location = (x, 0.0, 0.0)
    coll.objects.link(root)
    return root


def cluster(coll, p: dict, name: str, x: float, recipe: dict, seed: int) -> dict:
    """A rock with corals growing on it as they grow on a reef."""
    rng = random.Random(seed)
    root = template_root(coll, name, x)
    put = Placer(coll, root)
    base: Piece = p[recipe["rock"]]
    base_scale = recipe["rock_scale"]
    sink = base.size.z * base_scale * recipe.get("sink", 0.12)
    rock_matrix = Matrix.Translation((0, 0, -sink)) @ Euler((0, 0, recipe["rock_yaw"])).to_matrix().to_4x4() \
        @ Matrix.Diagonal((base_scale, base_scale * recipe.get("rock_depth", 1.0), base_scale * recipe.get("rock_tall", 1.0), 1))
    rock = bpy.data.objects.new(f"{name}.{base.id}.rock", base.mesh)
    coll.objects.link(rock)
    rock.parent = root
    rock.matrix_parent_inverse = Matrix.Identity(4)
    rock.matrix_basis = rock_matrix
    half_w = base.size.x * base_scale / 2
    half_d = base.size.y * base_scale * recipe.get("rock_depth", 1.0) / 2
    top_z = base.size.z * base_scale * recipe.get("rock_tall", 1.0) - sink

    # On top: staghorn or another branching coral, leaning with the rock.
    for crown in recipe.get("top", []):
        hit, normal = drop_onto(base, rock_matrix, crown["x"] * half_w, crown["y"] * half_d, top_z)
        put.put(p[crown["piece"]], hit - Vector((0, 0, 0.04)), rng.uniform(0, 6.28), crown["scale"],
                towards(normal, 0.35))
    # From the side: table coral stepping out, its foot on the rock.
    for side in recipe.get("tables", []):
        angle = side["angle"]
        out = Vector((math.cos(angle), math.sin(angle), 0))
        height = top_z * side["height"]
        reach = max(half_w, half_d) + 0.2
        start = out * reach + Vector((0, 0, height))
        inverse = rock_matrix.inverted()
        hit, _, _, _ = base.surface().ray_cast(inverse @ start, (inverse.to_3x3() @ -out).normalized())
        anchor = rock_matrix @ hit if hit is not None else out * (reach - 0.2) + Vector((0, 0, height))
        table: Piece = p["table"]
        s = side["scale"]
        foot = anchor + out * table.size.x * s * 0.32 - Vector((0, 0, table.size.z * s * 0.55))
        put.put(table, foot, rng.uniform(0, 6.28), s, Vector((out.x * 0.12, out.y * 0.12, 1)))
    # At the foot, on the sand: low corals towards the plaza.
    for low in recipe.get("foot", []):
        angle = low["angle"]
        out = Vector((math.cos(angle), math.sin(angle), 0))
        piece: Piece = p[low["piece"]]
        reach = max(half_w, half_d) * low.get("reach", 1.0) + piece.size.x * low["scale"] * 0.3
        put.put(piece, out * reach - Vector((0, 0, piece.size.z * low["scale"] * low.get("sink", 0.1))),
                rng.uniform(0, 6.28), low["scale"])
    # Behind, across the current: the fan, broadside to the plaza.
    for fan in recipe.get("fans", []):
        piece: Piece = p["fan"]
        location = Vector((fan["x"], -(half_d + fan.get("behind", 0.1)), -0.04))
        if fan.get("on_rock"):
            location, _ = drop_onto(base, rock_matrix, fan["x"], -half_d * 0.5, top_z)
            location.z -= 0.05
        put.put(piece, location, fan.get("yaw", 0.0), fan["scale"])
    height = max([top_z] + [pt[2].z for pt in put.placed])
    footprint = max([half_w, half_d] + [pt[2].xy.length + pt[3] for pt in put.placed])
    return {"name": name, "height": round(height, 3), "footprint": round(footprint, 3)}


def patch(coll, p: dict, name: str, x: float, items: list, seed: int) -> dict:
    """A low scatter of rock, rubble, sea grass and small coral on the sand."""
    rng = random.Random(seed)
    root = template_root(coll, name, x)
    put = Placer(coll, root)
    for piece_id, count, spread, scale_range, sink in items:
        piece: Piece = p[piece_id]
        for _ in range(count):
            angle = rng.uniform(0, 2 * math.pi)
            radius = spread * math.sqrt(rng.random())
            s = rng.uniform(*scale_range)
            location = Vector((math.cos(angle) * radius, math.sin(angle) * radius * 0.7,
                               -piece.size.z * s * sink))
            tilt = Vector((rng.uniform(-0.15, 0.15), rng.uniform(-0.15, 0.15), 1))
            put.put(piece, location, rng.uniform(0, 6.28), s, tilt)
    height = max(pt[2].z for pt in put.placed)
    footprint = max(pt[2].xy.length + pt[3] for pt in put.placed)
    return {"name": name, "height": round(height, 3), "footprint": round(footprint, 3)}


def build_near(p: dict, coll) -> list[dict]:
    templates = []
    pi = math.pi
    # Six clusters. +Y (angle pi/2) faces the plaza; tall growth sits behind.
    recipes = [
        ("OR_TemplateClusterA", {  # the big one, about chest height
            "rock": "boulder", "rock_scale": 0.95, "rock_yaw": 0.4, "rock_tall": 1.05,
            "top": [{"piece": "staghorn", "x": 0.1, "y": -0.15, "scale": 1.0}],
            "tables": [{"angle": 0.2, "height": 0.55, "scale": 0.95}],
            "foot": [{"piece": "brain", "angle": pi * 0.62, "scale": 0.85},
                     {"piece": "grass", "angle": pi * 0.95, "scale": 0.8, "reach": 1.1},
                     {"piece": "anemone", "angle": pi * 0.4, "scale": 1.0, "reach": 0.95},
                     {"piece": "starfish", "angle": pi * 0.5, "scale": 1.0, "reach": 1.25, "sink": 0.0}],
            "fans": [{"x": -0.35, "scale": 1.0, "behind": 0.05}],
        }),
        ("OR_TemplateClusterB", {  # encrusted rock with tube coral
            "rock": "encrusted_rock", "rock_scale": 0.85, "rock_yaw": 1.3,
            "top": [{"piece": "tube", "x": 0.0, "y": -0.1, "scale": 0.8}],
            "tables": [{"angle": pi * 1.1, "height": 0.5, "scale": 0.75}],
            "foot": [{"piece": "brain", "angle": pi * 0.35, "scale": 0.6},
                     {"piece": "grass", "angle": pi * 0.7, "scale": 0.7},
                     {"piece": "starfish", "angle": pi * 0.55, "scale": 1.1, "reach": 1.2, "sink": 0.0}],
            "fans": [{"x": 0.3, "scale": 0.85}],
        }),
        ("OR_TemplateClusterC", {  # a low ledge with a big table coral
            "rock": "rock_table", "rock_scale": 0.85, "rock_yaw": -0.5, "sink": 0.18,
            "top": [{"piece": "branch", "x": -0.3, "y": -0.2, "scale": 1.0},
                    {"piece": "brain", "x": 0.35, "y": 0.1, "scale": 0.55}],
            "tables": [{"angle": -0.3, "height": 0.7, "scale": 1.1}],
            "foot": [{"piece": "grass", "angle": pi * 0.5, "scale": 0.75},
                     {"piece": "anemone", "angle": pi * 0.8, "scale": 0.9}],
        }),
        ("OR_TemplateClusterD", {  # boulder, staghorn and a fan on its shoulder
            "rock": "boulder", "rock_scale": 0.7, "rock_yaw": 2.2, "rock_tall": 0.9,
            "top": [{"piece": "staghorn", "x": -0.1, "y": 0.1, "scale": 0.8},
                    {"piece": "branch", "x": 0.3, "y": -0.3, "scale": 0.7}],
            "foot": [{"piece": "brain", "angle": pi * 0.45, "scale": 0.7},
                     {"piece": "grass", "angle": pi * 1.25, "scale": 0.8},
                     {"piece": "grass", "angle": pi * 0.15, "scale": 0.6}],
            "fans": [{"x": 0.0, "scale": 0.9, "on_rock": True}],
        }),
        ("OR_TemplateClusterE", {  # small: brain coral head and an anemone
            "rock": "encrusted_rock", "rock_scale": 0.45, "rock_yaw": 0.0, "sink": 0.2,
            "top": [{"piece": "branch", "x": 0.0, "y": 0.0, "scale": 0.6}],
            "foot": [{"piece": "brain", "angle": pi * 0.5, "scale": 0.75, "reach": 0.9},
                     {"piece": "anemone", "angle": pi * 0.15, "scale": 1.1},
                     {"piece": "grass", "angle": pi * 1.1, "scale": 0.6}],
        }),
        ("OR_TemplateClusterF", {  # wide and flat: scan rocks, tube coral, fans
            "rock": "coast_rocks", "rock_scale": 0.55, "rock_yaw": 0.8, "sink": 0.1,
            "top": [{"piece": "tube", "x": 0.15, "y": -0.2, "scale": 0.65},
                    {"piece": "staghorn", "x": -0.4, "y": -0.1, "scale": 0.6}],
            "tables": [{"angle": pi * 0.0, "height": 0.6, "scale": 0.7}],
            "foot": [{"piece": "grass", "angle": pi * 0.55, "scale": 0.7},
                     {"piece": "starfish", "angle": pi * 0.4, "scale": 1.0, "sink": 0.0}],
            "fans": [{"x": -0.6, "scale": 0.8}, {"x": 0.5, "scale": 0.65, "yaw": 0.3}],
        }),
    ]
    x = 0.0
    for index, (name, recipe) in enumerate(recipes):
        templates.append({"kind": "cluster", **cluster(coll, p, name, x, recipe, 100 + index)})
        x += 6.0

    # Broken column drums and the fallen column, made here from plaza stone.
    for name, piece_id in (("OR_TemplateDrumA", "drum_a"), ("OR_TemplateDrumB", "drum_b")):
        root = template_root(coll, name, x)
        put = Placer(coll, root)
        piece = p[piece_id]
        put.put(piece, Vector((0, 0, -0.18)), 0.0, 1.0, Vector((0.05, -0.04, 1)))
        templates.append({"kind": "drum", "name": name, "height": round(piece.size.z - 0.18, 3),
                          "footprint": round(max(piece.size.x, piece.size.y) / 2, 3)})
        x += 4.0
    root = template_root(coll, "OR_TemplateFallenColumn", x)
    put = Placer(coll, root)
    shaft = p["column_shaft"]
    radius = shaft.size.x / 2
    # The shaft lies across the plaza's tangent, half sunk.
    lie = Euler((0.0, math.pi / 2, 0.0)).to_matrix().to_4x4()
    obj = bpy.data.objects.new("OR_TemplateFallenColumn.shaft", shaft.mesh)
    coll.objects.link(obj)
    obj.parent = root
    obj.matrix_parent_inverse = Matrix.Identity(4)
    obj.matrix_basis = Matrix.Translation((-shaft.size.z / 2, 0, radius * 0.05)) @ lie
    drum = p["drum_b"]
    obj = bpy.data.objects.new("OR_TemplateFallenColumn.drum", drum.mesh)
    coll.objects.link(obj)
    obj.parent = root
    obj.matrix_parent_inverse = Matrix.Identity(4)
    obj.matrix_basis = Matrix.Translation((shaft.size.z / 2 + 0.55, -0.35, radius * 0.1)) \
        @ Euler((0.25, math.pi / 2, 0.5)).to_matrix().to_4x4()
    put.put(p["grass"], Vector((0.3, 0.55, -0.03)), 0.4, 0.55)
    put.put(p["grass"], Vector((-0.8, -0.5, -0.03)), 1.7, 0.5)
    put.put(p["starfish"], Vector((-0.2, 0.62, 0.0)), 0.9, 1.0)
    templates.append({"kind": "fallen", "name": "OR_TemplateFallenColumn", "height": round(radius * 1.05, 3),
                      "footprint": round(shaft.size.z / 2 + 0.9, 3)})
    x += 6.0

    # Ground between the plaza and the reef: rock, rubble, grass, small coral.
    patches = [
        ("OR_TemplatePatchRocks", [("sand_rocks", 1, 0.2, (0.75, 0.9), 0.35), ("grass", 2, 1.4, (0.5, 0.7), 0.05),
                                   ("stone", 5, 1.8, (0.8, 1.4), 0.3), ("starfish", 1, 1.2, (0.9, 1.1), 0.0)]),
        ("OR_TemplatePatchRubble", [("boulder", 2, 1.2, (0.28, 0.4), 0.25), ("stone", 8, 1.9, (0.9, 1.6), 0.3),
                                    ("grass", 3, 1.6, (0.45, 0.65), 0.05)]),
        ("OR_TemplatePatchHeads", [("brain", 2, 1.3, (0.45, 0.6), 0.15), ("branch", 1, 1.0, (0.55, 0.7), 0.05),
                                   ("rock_table", 1, 0.6, (0.35, 0.45), 0.3), ("grass", 2, 1.7, (0.5, 0.65), 0.05),
                                   ("anemone", 1, 1.2, (0.8, 1.0), 0.0)]),
        ("OR_TemplatePatchGrass", [("grass", 6, 1.8, (0.45, 0.75), 0.05), ("stone", 4, 1.6, (0.8, 1.3), 0.3),
                                   ("coast_rocks", 1, 0.3, (0.22, 0.28), 0.2)]),
    ]
    for index, (name, items) in enumerate(patches):
        root_info = patch(coll, p, name, x, items, 300 + index)
        templates.append({"kind": "patch", **root_info})
        x += 6.0
    return templates


# ---------------------------------------------------------------- far set


class FarPlacer(Placer):
    """Fixed pieces seated on the seabed, with their nearest reach recorded."""

    def __init__(self, coll):
        super().__init__(coll, None)

    def seat(self, group: str, piece, bearing: float, distance: float, scale, yaw: float | None = None,
             lift: float = 0.0, sink: float = 0.12, tilt: Vector | None = None):
        spot = bearing_xy(bearing, distance)
        ground = terrain_height(spot.x, spot.y)
        s = scale if isinstance(scale, Vector) else Vector((scale, scale, scale))
        location = Vector((spot.x, spot.y, ground + lift - piece.size.z * s.z * sink))
        if yaw is None:
            yaw = RNG.uniform(0, 2 * math.pi)
        obj = self.put(piece, location, yaw, s, tilt)
        obj.name = f"OR_Far{group}.{piece.id}.{self.count}"
        return obj, location


def build_far(p: dict, coll) -> dict:
    put = FarPlacer(coll)
    rng = random.Random(77)

    # The reef wall, right and back: tiers of scanned rock rising to ~6 m,
    # ledges of rock table, table corals stepping down the face, coral on top.
    for step in range(16):
        bearing = 106 + step * 2.6 + rng.uniform(-0.8, 0.8)
        rise = smoothstep(104, 128, bearing)
        distance = 31.5 + rng.uniform(-1.0, 1.5)
        face = math.radians(bearing)  # local +Y towards the plaza
        put.seat("Wall", p["coast_rocks"], bearing, distance + 1.5,
                 Vector((1.5, 1.2, 1.6 + 1.6 * rise)), face + rng.uniform(-0.4, 0.4), sink=0.08)
        if step % 2 == 0:
            put.seat("Wall", p["boulder"], bearing + 1.2, distance + 0.6,
                     rng.uniform(2.0, 2.8) * (0.7 + 0.5 * rise), None, lift=1.2 + 1.8 * rise, sink=0.2)
        if step % 3 == 1:
            put.seat("Wall", p["rock_table"], bearing, distance - 1.0, rng.uniform(1.4, 1.9),
                     face, lift=0.6 + 1.4 * rise, sink=0.0)
            put.seat("Wall", p["table"], bearing - 0.6, distance - 1.9, rng.uniform(1.2, 1.6),
                     None, lift=1.2 + 1.6 * rise, sink=0.4)
            put.seat("Wall", p["table"], bearing + 0.9, distance - 2.6, rng.uniform(1.0, 1.3),
                     None, lift=0.3 + 0.6 * rise, sink=0.4)
        if step % 3 == 2:
            put.seat("Wall", p["bommie"], bearing, distance + 0.8, rng.uniform(1.0, 1.4),
                     None, lift=2.4 + 1.4 * rise, sink=0.15)
        if step % 4 == 0:
            put.seat("Wall", p["brain"], bearing - 1.0, distance - 2.4, rng.uniform(1.2, 1.7), None, sink=0.15)
            put.seat("Wall", p["staghorn"], bearing + 0.8, distance - 0.6, rng.uniform(1.3, 1.8),
                     None, lift=2.0 + 2.2 * rise, sink=0.2)
        if step % 5 == 3:
            put.seat("Wall", p["fan"], bearing, distance - 1.6, rng.uniform(1.3, 1.7), face, sink=0.02)
            put.seat("Wall", p["tube"], bearing + 1.4, distance - 1.2, rng.uniform(1.3, 1.6), None, sink=0.1)

    # The coral tower beside the arch: rock stacked up with coral on it.
    tower_bearing, tower_distance = 147.0, 29.0
    z_lift = 0.0
    for level, (scale, turn) in enumerate(((Vector((2.3, 2.3, 2.0)), 0.3), (Vector((1.9, 1.9, 1.8)), 1.4),
                                           (Vector((1.5, 1.5, 1.6)), 2.6))):
        _, location = put.seat("Tower", p["encrusted_rock"], tower_bearing + rng.uniform(-0.4, 0.4),
                               tower_distance + rng.uniform(-0.2, 0.2), scale, turn, lift=z_lift, sink=0.1)
        z_lift += p["encrusted_rock"].size.z * scale.z * 0.78
    put.seat("Tower", p["bommie"], tower_bearing, tower_distance, 1.0, 0.7, lift=z_lift - 0.2, sink=0.05)
    for k, height in enumerate((1.2, 2.6, 4.0)):
        put.seat("Tower", p["table"], tower_bearing - 2.4 + k * 2.2, tower_distance - 1.6 + k * 0.3,
                 1.3 - k * 0.12, None, lift=height, sink=0.5)

    # The arch, set into the wall's end, opening towards the plaza.
    arch = p["arch"]
    put.seat("Arch", arch, 160.0, 29.0, 1.0, math.radians(160.0), lift=0.0, sink=0.0)
    put.seat("Arch", p["bommie"], 157.5, 29.2, 0.8, None, lift=0.0, sink=0.1)
    put.seat("Arch", p["bommie"], 163.0, 29.0, 0.7, None, lift=0.0, sink=0.1)
    put.seat("Arch", p["table"], 156.0, 28.0, 1.2, None, lift=2.6, sink=0.4)
    put.seat("Arch", p["staghorn"], 160.0, 29.0, 1.4, None, lift=arch.size.z - 1.4, sink=0.1)

    # The kelp stand, left and back, reaching most of the way to the surface:
    # clumps of stalks with sand between, as kelp holds on to scattered rock.
    placed = []
    clumps = [(rng.uniform(194, 236), rng.uniform(31.5, 39.0)) for _ in range(10)]
    while len(placed) < 42:
        centre_bearing, centre_distance = clumps[len(placed) % len(clumps)]
        bearing = centre_bearing + rng.uniform(-2.5, 2.5)
        distance = centre_distance + rng.uniform(-1.6, 1.6)
        spot = bearing_xy(bearing, distance)
        if any((spot - other).length < 0.9 for other in placed):
            continue
        placed.append(spot)
        # Pulled in towards the plaza and round into the default view's left
        # background (196 to 228 degrees, 28 to 34 m), after the draw, so the
        # draws and every later piece keep their places.
        bearing = 196.0 + (bearing - 191.5) * (32.0 / 47.0)
        distance = 28.4 + (distance - 29.9) * (5.4 / 10.7)
        spot = bearing_xy(bearing, distance)
        ground = terrain_height(spot.x, spot.y)
        top = rng.uniform(8.0, 10.5)
        height = min(14.0, max(6.0, top - ground))
        scale = height / p["kelp_giant"].size.z
        put.seat("Kelp", p["kelp_giant"], bearing, distance, Vector((scale * 0.85, scale * 0.85, scale)), None, sink=0.02)
    # The stand's floor: fans and tubes. (Leafy kelp bushes were tried here;
    # at the far file's detail they read as a dark streaky cloud.)
    for k in range(9):
        put.seat("Kelp", p["fan" if k % 2 else "tube"], rng.uniform(195, 232), rng.uniform(27.0, 31.0),
                 rng.uniform(0.9, 1.3), None, sink=0.05)
    for k in range(5):
        put.seat("Kelp", p["boulder"], rng.uniform(196, 230), rng.uniform(27.0, 31.0),
                 rng.uniform(1.1, 1.8), None, sink=0.3)

    # A reef outcrop mid-left of the default view, in front of the kelp,
    # balancing the arch on the right. No random draws: every other piece
    # keeps its place.
    put.seat("Outcrop", p["coast_rocks"], 203.0, 28.4, Vector((1.8, 1.6, 3.6)), math.radians(203.0) + 0.4, sink=0.08)
    put.seat("Outcrop", p["coast_rocks"], 199.0, 29.0, Vector((1.3, 1.2, 2.5)), math.radians(199.0) - 0.9, sink=0.08)
    put.seat("Outcrop", p["boulder"], 206.5, 28.6, 2.1, None, lift=0.5, sink=0.2)
    put.seat("Outcrop", p["bommie"], 200.0, 28.2, 0.9, None, lift=0.0, sink=0.1)
    put.seat("Outcrop", p["brain"], 201.5, 27.2, 1.3, None, sink=0.15)
    put.seat("Outcrop", p["fan"], 204.5, 27.3, 1.4, None, sink=0.05)
    put.seat("Outcrop", p["tube"], 198.5, 27.6, 1.2, None, sink=0.05)
    put.seat("Outcrop", p["staghorn"], 207.5, 27.9, 1.3, None, sink=0.1)

    # Low reef heads in a ring, sand channels between (all under 2.6 m).
    heads = []
    kinds = [("bommie", (0.75, 1.0)), ("encrusted_rock", (1.1, 1.5)), ("rock_table", (1.1, 1.5)),
             ("brain", (1.1, 1.5)), ("fan", (0.9, 1.2)), ("boulder", (0.9, 1.3))]
    attempts = 0
    while len(heads) < 34 and attempts < 4000:
        attempts += 1
        bearing = rng.uniform(0, 360)
        # Inside the camera's widest orbit (25 m), so it never parks the
        # camera on top of a head; low enough to sit under its sight line.
        distance = rng.uniform(18.6, 21.6)
        # Keep clear of the kelp stand and the wall, which have their own ground.
        if 104 < bearing < 166 or 192 < bearing < 240:
            continue
        spot = bearing_xy(bearing, distance)
        if any((spot - other).length < 3.6 for other in heads):
            continue
        heads.append(spot)
        piece_id, scale_range = kinds[len(heads) % len(kinds)]
        obj, location = put.seat("Heads", p[piece_id], bearing, distance, rng.uniform(*scale_range), None, sink=0.12)
        if piece_id in ("encrusted_rock", "rock_table") and rng.random() < 0.6:
            put.seat("Heads", p["table"], bearing + 0.8, distance - 0.6, rng.uniform(0.7, 0.95), None,
                     lift=0.7, sink=0.4)
        if rng.random() < 0.5:
            put.seat("Heads", p["staghorn"], bearing - 1.5, distance + 0.6, rng.uniform(0.9, 1.2), None, sink=0.1)

    # Outcrops on the camera's side, behind the default view: the backdrop
    # when the camera swings round behind the performer.
    for k in range(7):
        bearing = -60 + k * 20 + rng.uniform(-5, 5)
        distance = rng.uniform(28.0, 32.0)
        put.seat("Outcrop", p["coast_rocks"], bearing, distance, Vector((1.4, 1.2, 2.0)),
                 math.radians(bearing) + rng.uniform(-0.5, 0.5), sink=0.08)
        put.seat("Outcrop", p["boulder"], bearing + 2.0, distance + 0.8, rng.uniform(1.8, 2.4), None, lift=0.8, sink=0.2)
        if k % 2 == 0:
            put.seat("Outcrop", p["bommie"], bearing - 2.0, distance - 0.5, rng.uniform(0.8, 1.0), None, lift=1.6, sink=0.1)

    # Far heads fading into the water, all round.
    for k in range(22):
        bearing = k * (360 / 22) + rng.uniform(-6, 6)
        distance = rng.uniform(38.0, 52.0)
        piece_id = ("bommie", "coast_rocks", "encrusted_rock")[k % 3]
        scale = {"bommie": rng.uniform(1.4, 2.0), "coast_rocks": Vector((2.0, 2.0, 2.6)),
                 "encrusted_rock": rng.uniform(2.5, 3.4)}[piece_id]
        put.seat("Distant", p[piece_id], bearing, distance, scale, None, sink=0.1)
    return far_facts(coll)


def far_facts(coll) -> dict:
    """Exact reach of every fixed group: its nearest vertex to the centre,
    the nearest of any part standing more than LOW_HEAD_HEIGHT above its sand,
    and its tallest point."""
    import numpy as np

    bpy.context.view_layer.update()
    cache: dict[str, "np.ndarray"] = {}
    groups: dict[str, dict] = {}
    for obj in coll.objects:
        if obj.type != "MESH":
            continue
        group = obj.name.split(".")[0].replace("OR_Far", "")
        mesh = obj.data
        if mesh.name not in cache:
            co = np.empty(len(mesh.vertices) * 3, dtype=np.float64)
            mesh.vertices.foreach_get("co", co)
            cache[mesh.name] = co.reshape(-1, 3)
        matrix = np.array(obj.matrix_world)
        world = cache[mesh.name] @ matrix[:3, :3].T + matrix[:3, 3]
        reach = np.hypot(world[:, 0], world[:, 1])
        base = obj.matrix_world.translation
        height = world[:, 2] - terrain_height(base.x, base.y)
        info = groups.setdefault(group, {"nearest": 1e9, "tallNearest": 1e9, "maxHeight": 0.0, "pieces": 0})
        info["pieces"] += 1
        info["nearest"] = float(min(info["nearest"], reach.min()))
        tall = height > LOW_HEAD_HEIGHT
        if tall.any():
            info["tallNearest"] = float(min(info["tallNearest"], reach[tall].min()))
        info["maxHeight"] = float(max(info["maxHeight"], height.max()))
    return groups


# ---------------------------------------------------------------- export


def export(coll: bpy.types.Collection, path: Path) -> None:
    bpy.ops.object.select_all(action="DESELECT")
    for obj in coll.objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = next(iter(coll.objects))
    path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(path),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_cameras=False,
        export_lights=False,
        export_animations=False,
        export_skins=False,
        export_morph=False,
    )
    print(f"OCEAN_REEF_RAW={path} {path.stat().st_size / 1e6:.2f} MB")


def preview(coll_near, coll_far, templates) -> None:
    """Eevee looks at the near templates and the far reef, for checking only."""
    scene = bpy.context.scene
    engines = [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items]
    scene.render.engine = "BLENDER_EEVEE" if "BLENDER_EEVEE" in engines else "BLENDER_EEVEE_NEXT"
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    world = bpy.data.worlds.new("w")
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.2, 0.45, 0.6, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.7
    sun = bpy.data.lights.new("sun", "SUN")
    sun.energy = 3.5
    sun_obj = bpy.data.objects.new("sun", sun)
    scene.collection.objects.link(sun_obj)
    sun_obj.rotation_euler = (math.radians(25), math.radians(8), math.radians(30))
    floor = bpy.data.meshes.new("floor")
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=200)
    bm.to_mesh(floor)
    bm.free()
    floor_obj = bpy.data.objects.new("floor", floor)
    scene.collection.objects.link(floor_obj)
    sand = bpy.data.materials.new("sand")
    sand.use_nodes = True
    sand.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.45, 0.38, 0.28, 1)
    floor_obj.data.materials.append(sand)
    cam_data = bpy.data.cameras.new("cam")
    cam = bpy.data.objects.new("cam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    out = WORK / "preview"
    out.mkdir(parents=True, exist_ok=True)
    for info in templates:
        root = bpy.data.objects[info["name"]]
        target = root.location + Vector((0, 0, max(0.4, info["height"] * 0.45)))
        distance = max(2.6, info["footprint"] * 2.6)
        cam_data.lens = 40
        # From the plaza side (+Y in the template frame).
        cam.location = target + Vector((0.35, 1.0, 0.42)).normalized() * distance
        cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = str(out / f"{info['name']}.png")
        bpy.ops.render.render(write_still=True)
    # The far reef from the default camera: Three (0, 4.5, 19) looking at (0, 1.6, -2).
    for obj in coll_near.objects:
        obj.hide_render = True
    cam_data.sensor_fit = "VERTICAL"
    cam_data.sensor_height = 24
    cam_data.lens = 12 / math.tan(math.radians(23))
    cam.location = Vector((0, -19, 4.5))
    cam.rotation_euler = (Vector((0, 2, 1.6)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = str(out / "far-default.png")
    bpy.ops.render.render(write_still=True)
    cam.location = Vector((0, 0, 70))
    cam.rotation_euler = (0, 0, 0)
    cam_data.lens = 12 / math.tan(math.radians(30))
    scene.render.filepath = str(out / "far-above.png")
    bpy.ops.render.render(write_still=True)


def main() -> None:
    clear_scene()
    library = collection("OR_library", exclude=True)
    near = collection("EXPORT_reef_near")
    far = collection("EXPORT_reef_far")
    p_near = {}
    p_far = {}
    for piece_id in ("boulder", "coast_rocks", "sand_rocks", "stone", "encrusted_rock", "rock_table",
                     "brain", "staghorn", "table", "fan", "branch", "tube", "grass", "anemone", "starfish"):
        p_near[piece_id] = Piece(piece_id, "near", library)
    for piece_id in ("boulder", "coast_rocks", "encrusted_rock", "rock_table", "bommie", "brain",
                     "staghorn", "table", "fan", "tube", "kelp_giant"):
        p_far[piece_id] = Piece(piece_id, "far", library)
    stone = stone_material()
    p_near["drum_a"] = MadePiece("drum_a", fluted_column("OR_drum_a", 0.42, 1.05, 3, True, False, stone), library)
    p_near["drum_b"] = MadePiece("drum_b", fluted_column("OR_drum_b", 0.4, 0.62, 7, True, True, stone), library)
    p_near["column_shaft"] = MadePiece(
        "column_shaft", fluted_column("OR_column_shaft", 0.4, 2.3, 11, True, True, stone), library)
    boulder_material = p_far["boulder"].mesh.materials[0]
    p_far["arch"] = MadePiece("arch", rock_arch("OR_arch", 5.2, 5.4, 1.7, 5, boulder_material), library)

    templates = build_near(p_near, near)
    groups = build_far(p_far, far)
    export(near, NEAR_RAW)
    export(far, FAR_RAW)

    facts = {
        "generatedBy": "scripts/build-ocean-reef.py",
        "fixedClearance": FIXED_CLEARANCE,
        "tallClearance": TALL_CLEARANCE,
        "lowHeadHeight": LOW_HEAD_HEIGHT,
        "far": {name: {key: round(value, 3) for key, value in info.items()} for name, info in groups.items()},
        "templates": templates,
    }
    FACTS_JSON.write_text(json.dumps(facts, indent=2) + "\n", encoding="utf8")
    print(json.dumps(facts))
    problems = []
    for name, info in groups.items():
        if info["nearest"] < FIXED_CLEARANCE:
            problems.append(f"{name} reaches {info['nearest']:.2f} m from the centre")
        if info["tallNearest"] < TALL_CLEARANCE:
            problems.append(f"{name} has something taller than {LOW_HEAD_HEIGHT} m at {info['tallNearest']:.2f} m")
    for problem in problems:
        print("PROBLEM", problem)
    if PREVIEW:
        preview(near, far, templates)
    if problems:
        raise SystemExit("; ".join(problems))


main()
