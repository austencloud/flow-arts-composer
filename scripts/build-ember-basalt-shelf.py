"""Build the Ember scene's volcano flank around a basalt shelf (2026-12-02 lift).

Run headless only:
  "C:/Program Files/Blender Foundation/Blender 5.0/blender.exe" -b --factory-startup \
      --python scripts/build-ember-basalt-shelf.py
Then optimise: node scripts/optimize-ember-basalt-shelf-glb.mjs

History. Ten rounds before this one (build-ember-production-slice.py, the
midflank, lava-flow, tributary, geology-stage and distant-valley scripts)
built a speckled grey slope with lava streaks high in one corner. It lit
nothing, had no sky and no sense of place. Jace's 2026-12-02 brief replaces
it: a shelf of basalt columns on a volcano's flank at night, lit by a lava
river passing beside and below it. None of those passes is repeated here; the
Meshy geology and the simulator deposits are not used.

What is authored here (static): the flank as one terrain sheet, from the
bench under the shelf out to 2.6 km, with the river's gorge carved into it,
cooling flows on the near flank, a valley the river winds down into and the
summit cone with its crater; three far ridge silhouettes. The column shelf
itself, the lava, the sky, the plume and everything that moves are made at
runtime (src/lib/shared/3d/environments/worlds/ember/), because the shelf
grows with the stage and the rest is shaded or animated.

The terrain carries its art data in COLOR_0 rather than textures:
  r = rock tone (0 dark, 1 ashy), g = cooling-flow crust with red seams,
  b = how much lava light falls on it (river banks, crater rim), a = 1.
The river's centreline is written to ember-basalt-shelf-river.json beside the
world code, so the runtime lays the lava exactly in the carved bed.

Blender is Z-up; the glTF export turns Blender (x, y, z) into Three
(x, z, -y). Everything below is computed in Three axes and converted once.
"""

from __future__ import annotations

import json
import math
import random
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector, noise
from mathutils.kdtree import KDTree


ROOT = Path(__file__).resolve().parents[1]
RAW_GLB = ROOT / "static" / "models" / "ember" / "ember-basalt-shelf_raw.glb"
RIVER_JSON = (
    ROOT
    / "src/lib/shared/3d/environments/worlds/ember/ember-basalt-shelf-river.json"
)
# Composition previews go wherever `-- --preview DIR` says; none by default.
PREVIEW_DIR = ROOT / "blender" / "previews"
EXPORT_COLLECTION = "EXPORT_ember_basalt_shelf"

# Keep in step with ember-shelf-layout.ts.
BENCH_TOP = -0.75  # rubble bench under the column field, below the shelf top (0)
BENCH_RADIUS = 18.6  # the column field may reach this far; beyond it, the flank
BENCH_BLEND = 9.0  # metres over which the bench meets the natural slope
# The viewer opens from -Z looking towards +Z, so the scene's forward is +Z and
# its right-hand side is -X.
SUMMIT = (480.0, 1316.0)  # Three x, z: 20 degrees left of the opening view
SUMMIT_RISE = 205.0
SUMMIT_RADIUS = 720.0
CRATER_RADIUS = 75.0
TERRAIN_OUTER_RADIUS = 2600.0
UPHILL = np.array([SUMMIT[0], SUMMIT[1]]) / math.hypot(*SUMMIT)
FLANK_GRADE = 0.07

# The river, head (upslope, far behind) to tail (down in the valley, front
# right), as the opening view sees it. Three x, z. It crosses the low scarp
# behind the shelf a little right of the performer, so the opening view sees
# it pour down the scarp face and turn along its foot; then it swings round
# the shelf's right side, its nearest approach about 23 m from the centre,
# outside a 16 m stage plus its rim, and on down to the valley.
RIVER_CONTROL = [
    (-40.0, 700.0),
    (-55.0, 560.0),
    (-58.0, 420.0),
    (-45.0, 300.0),
    (-32.0, 200.0),
    (-24.0, 130.0),
    (-18.0, 90.0),
    (-14.0, 62.0),
    (-12.0, 48.0),
    (-11.0, 38.0),
    (-11.5, 31.0),
    (-15.0, 23.0),
    (-20.0, 14.0),
    (-24.5, 3.0),
    (-30.0, -9.0),
    (-40.0, -22.0),
    (-56.0, -38.0),
    (-80.0, -56.0),
    (-116.0, -78.0),
    (-170.0, -104.0),
    (-260.0, -140.0),
    (-380.0, -186.0),
    (-520.0, -236.0),
]
# A low scarp behind the shelf: the near flank's first step up, which the
# river pours down in the opening view. Bearings from the opening view's
# forward (+Z), positive to its right (-X).
SCARP_HEIGHT = 4.5
SCARP_FOOT = 30.0
SCARP_TOP = 40.0
SCARP_BEARINGS = (-34.0, 44.0)
# Lava surface beside the shelf: a little below the rubble bench, so it lights
# the shelf from the side and below and a low camera still sees it.
RIVER_NEAR_SURFACE = -1.1
RIVER_HALF_WIDTH = 2.5
SEED = 20261202
RNG = random.Random(SEED)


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


def material(name: str, color: tuple[float, float, float]) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1.0)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.92
    return mat


def fbm(x: float, z: float, octaves: int = 4) -> float:
    total, amplitude, frequency = 0.0, 1.0, 1.0
    for _ in range(octaves):
        total += amplitude * noise.noise(Vector((x * frequency, z * frequency, 0.37)))
        amplitude *= 0.5
        frequency *= 2.03
    return total


def smoothstep(a: float, b: float, t: float) -> float:
    if a == b:
        return 0.0 if t < a else 1.0
    u = min(1.0, max(0.0, (t - a) / (b - a)))
    return u * u * (3 - 2 * u)


# ---------------------------------------------------------------- the river


def catmull_rom(points: list[tuple[float, float]], spacing: float) -> np.ndarray:
    """Dense centreline through the control points, about `spacing` apart."""
    pts = [np.array(p) for p in points]
    padded = [pts[0] * 2 - pts[1], *pts, pts[-1] * 2 - pts[-2]]
    out: list[np.ndarray] = []
    for i in range(1, len(padded) - 2):
        p0, p1, p2, p3 = padded[i - 1], padded[i], padded[i + 1], padded[i + 2]
        steps = max(2, int(np.linalg.norm(p2 - p1) / spacing))
        for s in range(steps):
            t = s / steps
            t2, t3 = t * t, t * t * t
            out.append(
                0.5
                * (
                    2 * p1
                    + (-p0 + p2) * t
                    + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
                    + (-p0 + 3 * p1 - 3 * p2 + p3) * t3
                )
            )
    out.append(pts[-1])
    return np.array(out)


def scarp(x: float, z: float) -> float:
    """Height the low scarp behind the shelf adds at (x, z)."""
    radius = math.hypot(x, z)
    if radius < SCARP_FOOT - 1.0:
        return 0.0
    bearing = math.degrees(math.atan2(-x, z))
    lo, hi = SCARP_BEARINGS
    sector = smoothstep(lo - 22.0, lo, bearing) * (1.0 - smoothstep(hi, hi + 22.0, bearing))
    # A ragged foot line, so the step does not read as a drawn circle.
    foot = SCARP_FOOT + 3.0 * fbm(bearing / 9.0 + 2.0, 1.7, 2)
    return SCARP_HEIGHT * sector * smoothstep(foot, foot + (SCARP_TOP - SCARP_FOOT), radius)


def natural_height(x: float, z: float) -> float:
    """The flank before the shelf bench and the river are cut into it."""
    s = x * UPHILL[0] + z * UPHILL[1]  # metres uphill towards the summit
    across = x * -UPHILL[1] + z * UPHILL[0]
    h = FLANK_GRADE * s + scarp(x, z)
    # The ground steepens below the shelf into the valley.
    h -= 0.11 * max(0.0, -s - 45.0)
    h += 5.0 * fbm(x / 210.0, z / 210.0, 3) + 1.1 * fbm(x / 38.0 + 7.1, z / 38.0, 3)
    # Old flows run down the fall line as low ridges and levees.
    h += 2.6 * fbm(s / 140.0 + 3.3, across / 16.0, 3) * smoothstep(25.0, 70.0, math.hypot(x, z))
    d = math.hypot(x - SUMMIT[0], z - SUMMIT[1])
    if d < SUMMIT_RADIUS:
        u = 1.0 - d / SUMMIT_RADIUS
        h += SUMMIT_RISE * u ** 1.7
        # Gullies down the cone.
        angle = math.atan2(z - SUMMIT[1], x - SUMMIT[0])
        h += 9.0 * u * math.sin(angle * 23.0 + fbm(d / 90.0, angle, 2) * 2.0)
    if d < CRATER_RADIUS * 1.25:
        h -= 46.0 * (1.0 - smoothstep(0.0, CRATER_RADIUS * 1.25, d)) ** 1.3
    return h


def build_river() -> dict:
    dense = catmull_rom(RIVER_CONTROL, 1.0)
    # A shallow channel between low levees, so a low camera sees the flow.
    surface = np.array([natural_height(x, z) - 0.6 for x, z in dense])
    distances = np.hypot(dense[:, 0], dense[:, 1])
    # Beside the shelf the lava runs in a gorge below the shelf top.
    near = np.clip((distances - 24.5) / 60.0, 0.0, 1.0)
    surface = np.minimum(surface, RIVER_NEAR_SURFACE + near * 40.0)
    # Never run uphill: each sample is no higher than the one before it.
    for i in range(1, len(surface)):
        surface[i] = min(surface[i], surface[i - 1] - 0.004)
    # Smooth the profile, keeping it monotone.
    for _ in range(30):
        surface[1:-1] = (surface[:-2] + 2 * surface[1:-1] + surface[2:]) / 4
    for i in range(1, len(surface)):
        surface[i] = min(surface[i], surface[i - 1] - 0.004)
    along = np.concatenate(
        [[0.0], np.cumsum(np.hypot(*np.diff(dense, axis=0).T))]
    )
    half_width = RIVER_HALF_WIDTH * (1.0 + 0.6 * np.clip((distances - 60) / 400, 0, 1))
    return {
        "dense": dense,
        "surface": surface,
        "along": along,
        "halfWidth": half_width,
    }


def write_river_json(river: dict) -> None:
    dense, surface = river["dense"], river["surface"]
    keep = [0]
    for i in range(1, len(dense) - 1):
        spacing = 3.0 if math.hypot(*dense[i]) < 90 else 9.0
        if river["along"][i] - river["along"][keep[-1]] >= spacing:
            keep.append(i)
    keep.append(len(dense) - 1)
    points = [
        [round(float(dense[i][0]), 3), round(float(dense[i][1]), 3), round(float(surface[i]), 3)]
        for i in keep
    ]
    payload = {
        "source": "scripts/build-ember-basalt-shelf.py",
        "note": "Three x, z and lava surface height above the shelf top. Generated; do not edit.",
        "halfWidth": RIVER_HALF_WIDTH,
        "points": points,
    }
    RIVER_JSON.write_text(json.dumps(payload, indent=1) + "\n", encoding="utf-8")


# ---------------------------------------------------------------- the terrain


def ring_radii() -> list[float]:
    radii = [0.0, 5.0, 10.0, 14.0, 16.5]
    r = 17.4
    while r < 46.0:
        radii.append(r)
        r += 0.4
    step = 0.4
    while r < TERRAIN_OUTER_RADIUS:
        radii.append(r)
        step *= 1.06
        r += step
    radii.append(TERRAIN_OUTER_RADIUS)
    return radii


def build_terrain(river: dict) -> bpy.types.Object:
    radii = ring_radii()
    segments = 384
    tree = KDTree(len(river["dense"]))
    for i, (x, z) in enumerate(river["dense"]):
        tree.insert(Vector((x, z, 0.0)), i)
    tree.balance()

    positions: list[tuple[float, float, float]] = []
    colors: list[tuple[float, float, float, float]] = []
    for ring, radius in enumerate(radii):
        count = 1 if radius == 0.0 else segments
        for k in range(count):
            angle = (k / segments) * math.tau + (0.5 * math.tau / segments if ring % 2 else 0)
            x = math.sin(angle) * radius
            z = -math.cos(angle) * radius
            h = natural_height(x, z)
            # The rubble bench under the shelf, blended into the slope.
            bench = BENCH_TOP + 0.08 * fbm(x / 3.0, z / 3.0, 2)
            blend = smoothstep(BENCH_RADIUS, BENCH_RADIUS + BENCH_BLEND, radius)
            h = bench * (1 - blend) + h * blend
            # The river's gorge and, further down, its valley.
            _, index, distance = tree.find(Vector((x, z, 0.0)))
            surface = float(river["surface"][index])
            half = float(river["halfWidth"][index])
            reach = math.hypot(*river["dense"][index])
            steep = 2.6 if reach < 70 else 1.2 if reach < 160 else 0.35
            floor_half = half * 1.2 + (0.0 if reach < 120 else min(26.0, (reach - 120) * 0.08))
            if distance < floor_half:
                carved = surface - 0.4
            else:
                carved = surface - 0.4 + (distance - floor_half) * steep
            if reach > 120:
                # A broad valley the river winds down into.
                carved = min(carved, surface - 0.4 + max(0.0, distance - floor_half) * 0.18 + max(0.0, distance - 140) * 0.6)
            h = min(h, carved)

            tone = 0.5 + 0.5 * fbm(x / 9.0 + 3.0, z / 9.0, 3)
            # Older flows on the near flank: crust with red seams.
            flow = 0.0
            downhill = -(x * UPHILL[0] + z * UPHILL[1])
            if 22.0 < radius < 260.0:
                lobe = fbm(x / 26.0 + 11.0, z / 26.0 - 4.0, 3)
                flow = smoothstep(0.18, 0.42, lobe) * smoothstep(20.0, 40.0, radius)
                flow *= smoothstep(-30.0, 25.0, downhill)
            glow = math.exp(-max(0.0, distance - half) / (6.0 if reach < 120 else 14.0))
            d_summit = math.hypot(x - SUMMIT[0], z - SUMMIT[1])
            crater = 1.0 - smoothstep(CRATER_RADIUS * 0.6, CRATER_RADIUS * 1.5, d_summit)
            glow = max(glow, crater)
            if radius < BENCH_RADIUS + 1.0:
                glow *= 0.25
            positions.append((x, h, z))
            colors.append((min(1.0, max(0.0, tone)), flow, glow, 1.0))

    # Faces: a fan for the centre, quads between rings (odd rings are offset
    # half a step, so each quad is split into two triangles).
    faces: list[tuple[int, ...]] = []
    for k in range(segments):
        faces.append((0, 1 + (k + 1) % segments, 1 + k))
    for ring in range(1, len(radii) - 1):
        a0 = 1 + (ring - 1) * segments
        b0 = 1 + ring * segments
        for k in range(segments):
            a, a1 = a0 + k, a0 + (k + 1) % segments
            b, b1 = b0 + k, b0 + (k + 1) % segments
            if ring % 2 == 1:
                faces.append((a, a1, b1, b))
            else:
                faces.append((a, a1, b1, b))

    mesh = bpy.data.meshes.new("EMBER_FlankMesh")
    mesh.from_pydata([(x, -z, y) for x, y, z in positions], [], faces)
    mesh.update()
    attribute = mesh.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
    attribute.data.foreach_set("color", [c for color in colors for c in color])
    mesh.color_attributes.active_color = attribute
    for polygon in mesh.polygons:
        polygon.use_smooth = True
    mesh.materials.append(material("EMBER_Flank", (0.05, 0.045, 0.042)))
    obj = bpy.data.objects.new("EMBER_Flank", mesh)
    obj["tka_role"] = "volcanic-basin"
    obj["tka_camera_collision"] = False
    return obj


# ---------------------------------------------------------------- far ridges


def build_ridge(name: str, distance: float, height: float, seed: float) -> bpy.types.Object:
    """A ridge silhouette: a curtain whose top line is the skyline."""
    segments = 260
    verts: list[tuple[float, float, float]] = []
    faces: list[tuple[int, int, int, int]] = []
    for k in range(segments + 1):
        angle = math.tau * k / segments
        # Ridges stand on the downhill side; the summit owns the uphill side.
        x = math.sin(angle) * distance
        z = -math.cos(angle) * distance
        top = height * (0.55 + 0.45 * fbm(math.cos(angle) * 1.7 + seed, math.sin(angle) * 1.7, 4))
        # Lower behind the summit, which owns the uphill skyline.
        uphill = max(0.0, math.cos(angle - math.atan2(SUMMIT[0], -SUMMIT[1])))
        top -= height * 0.6 * uphill
        verts.append((x, top, z))
        verts.append((x * 0.985, -480.0, z * 0.985))
    for k in range(segments):
        faces.append((2 * k, 2 * k + 2, 2 * k + 3, 2 * k + 1))
    mesh = bpy.data.meshes.new(name + "Mesh")
    # (The last pair repeats the first, closing the ring.)
    mesh.from_pydata([(x, -z, y) for x, y, z in verts], [], faces)
    mesh.update()
    mesh.materials.append(material(name, (0.03, 0.02, 0.02)))
    obj = bpy.data.objects.new(name, mesh)
    obj["tka_camera_collision"] = False
    obj["ember_ridge"] = True
    return obj


# ---------------------------------------------------------------- export


def preview(objects: list[bpy.types.Object]) -> None:
    """A quick Workbench render from about the opening view, for composition."""
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    scene.display.shading.light = "STUDIO"
    scene.display.shading.color_type = "SINGLE"
    camera_data = bpy.data.cameras.new("PreviewCamera")
    camera_data.lens_unit = "FOV"
    camera_data.angle = math.radians(64)
    camera_data.clip_end = 8000
    camera = bpy.data.objects.new("PreviewCamera", camera_data)
    scene.collection.objects.link(camera)
    scene.camera = camera
    PREVIEW_DIR.mkdir(parents=True, exist_ok=True)
    # Performer stand-in: 1.8 m tall, at the stage centre.
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0.9), scale=(0.5, 0.3, 1.8))
    for label, eye, target in (
        ("default", (0.0, 2.6, 7.5), (0.0, 1.2, 0.0)),
        ("wide", (0.0, 4.2, 17.0), (0.0, 1.1, -1.0)),
        ("downhill", (-6.0, 3.0, -8.0), (40.0, -6.0, 30.0)),
        ("above", (0.0, 60.0, 0.1), (0.0, 0.0, 0.0)),
    ):
        eye_b = Vector((eye[0], -eye[2], eye[1]))
        target_b = Vector((target[0], -target[2], target[1]))
        camera.location = eye_b
        camera.rotation_euler = (target_b - eye_b).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = str(PREVIEW_DIR / f"ember-basalt-shelf-{label}.png")
        bpy.ops.render.render(write_still=True)


def main() -> None:
    clear_scene()
    river = build_river()
    write_river_json(river)
    collection = bpy.data.collections.new(EXPORT_COLLECTION)
    bpy.context.scene.collection.children.link(collection)
    objects = [
        build_terrain(river),
        build_ridge("EMBER_RidgeNear", 2300.0, 210.0, 1.3),
        build_ridge("EMBER_RidgeMid", 3200.0, 330.0, 5.7),
        build_ridge("EMBER_RidgeFar", 4300.0, 470.0, 9.1),
    ]
    for obj in objects:
        collection.objects.link(obj)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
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
        export_extras=True,
        export_cameras=False,
        export_lights=False,
    )
    print(f"EMBER_BASALT_SHELF_RAW={RAW_GLB}")
    print(f"EMBER_BASALT_SHELF_RIVER={RIVER_JSON}")
    argv = __import__("sys").argv
    if "--preview" in argv:
        global PREVIEW_DIR
        PREVIEW_DIR = Path(argv[argv.index("--preview") + 1])
        preview(objects)


main()
