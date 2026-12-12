"""Convert one MetaHuman full-body glTF (from metahuman-export.py) into a TKA evaluation GLB.

Run (Blender 5, headless; paths are arguments, nothing is read from the cwd):

  "C:/Program Files/Blender Foundation/Blender 5.0/blender.exe" --factory-startup \
    --background --python-exit-code 1 --python scripts/avatar-hunt/metahuman-to-tka.py -- \
    --glb <HuntMH_FullBody_LOD2.glb> --output <out.glb> [--report <out.json>] [--texture-size 1024]

What it does, in order (modelled on renderpeople-to-tka.py):
  1. Imports the glTF, applies object transforms (metres, Z-up), turns the
     character to face -Y (glTF +Z after export), grounds the feet, centres
     the hips, and joins every mesh section into one skinned mesh.
  2. Keeps the 52 joints TKA needs and folds every other weighted joint
     (twist, corrective, metacarpal, spine_01/04, neck_02, all facial joints,
     jaw included) into its nearest kept ancestor, so the skin follows the
     same parent it already followed in the A-pose rest.
     Joint map = E:/mocap-metahuman/retarget/retarget_to_mixamo.py.
  3. Rotates the arms from the MetaHuman A-pose to a straight T-pose, turns
     the feet to point ahead, opens the fingers straight along the hand (the source rests half curled with the
     little finger splayed), and applies that pose as the new rest (mesh first,
     then armature). The staff hold closes a straight hand until its skin meets
     the staff; --finger-rest and --thumb-rest change the rest for other grips.
  4. Rebuilds bone tails and rolls in the Mixamo frame convention; fingers use
     the mpfb-proof.py recipe (local +Z into the palm, thumb a quarter turn
     further), so positive local X flexes toward the grip.
  5. Renames to Mixamo canonical names, merges materials into one, caps
     textures at --texture-size, exports binary glTF without morphs or
     animation.

  The twist and corrective joints folded in 2 leave the hand pulling skin 3 cm
  up the forearm, which folds at a bent wrist; that blend is rebuilt across
  the wrist joint.

  Before 3, vertices that share a point (the head and body sections meet along
  the collarbones) get one set of weights and are welded, so no crack opens
  when the arms move.

The MetaHuman source stays outside the repository. This script is original
TKA work and carries no Epic data.
"""

import argparse
import json
import math
import re
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Quaternion, Vector
from mathutils.kdtree import KDTree

parser = argparse.ArgumentParser()
parser.add_argument("--glb", "--source", dest="glb", type=Path, required=True, help="UE glTF or FBX export")
parser.add_argument("--lod", type=int, default=1, help="LOD to keep when the FBX carries a LOD group")
parser.add_argument("--output", type=Path, required=True)
parser.add_argument("--report", type=Path)
parser.add_argument("--look", type=Path, help="folder from metahuman-look.py (look.json, maps, meshes): colour, clothes and hair")
parser.add_argument("--hem-margin", type=float, default=0.06, help="metres of skin kept inside the hem and cuff")
parser.add_argument("--hem-draw", type=float, default=0.014, help="metres the deepest of that skin is drawn in")
parser.add_argument("--texture-size", type=int, default=1024)
parser.add_argument("--name", default="metahuman")
parser.add_argument("--finger-rest", default="index:0,0,0 middle:0,0,0 ring:0,0,0 pinky:0,0,0",
                    help="per finger: curl of the first and second segment and splay, degrees in the rest pose, then an optional extra fingertip curl; '' keeps the source pose")
parser.add_argument("--wrist-blend", type=float, nargs=2, default=(-0.035, 0.022),
                    help="metres along the forearm, from the wrist, where the hand starts and finishes taking over the skin")
parser.add_argument("--thumb-rest", default="",
                    help="thumb's first and second segment in the rest pose: angle toward the palm, then toward the little finger, degrees; '' keeps the source pose")
args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
args.output.parent.mkdir(parents=True, exist_ok=True)
report = {"source": args.glb.name, "blender": bpy.app.version_string}

# --- 1. import, orient, ground, join ----------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
if args.glb.suffix.lower() == ".fbx":
    # UE's FBX export keeps its own skin weights; its glTF export scrambles some joint indices.
    bpy.ops.import_scene.fbx(filepath=str(args.glb), use_anim=False, ignore_leaf_bones=False)
    lod_meshes = [o for o in bpy.data.objects if o.type == "MESH" and re.search(r"LOD\d+$", o.name)]
    report["fbxMeshes"] = sorted(o.name for o in bpy.data.objects if o.type == "MESH")
    if lod_meshes:
        for obj in lod_meshes:
            if not obj.name.endswith(f"LOD{args.lod}"):
                bpy.data.objects.remove(obj, do_unlink=True)
    report["lod"] = args.lod
else:
    bpy.ops.import_scene.gltf(filepath=str(args.glb))
bpy.context.view_layer.update()
arms = [o for o in bpy.data.objects if o.type == "ARMATURE"]
assert len(arms) == 1, f"expected one armature, found {[a.name for a in arms]}"
arm = arms[0]
# The importer adds an "Icosphere" bone-shape mesh outside the scene; it is not character data.
for obj in [o for o in bpy.data.objects if o.type == "MESH" and (o.name.startswith("Icosphere") or o.name not in bpy.context.view_layer.objects)]:
    bpy.data.objects.remove(obj, do_unlink=True)
meshes = [o for o in bpy.data.objects if o.type == "MESH"]
assert meshes, "no mesh in the glTF"
report["sourceMeshes"] = [m.name for m in meshes]
for action in list(bpy.data.actions):
    bpy.data.actions.remove(action)
arm.animation_data_clear()
for obj in [arm, *meshes]:
    world = obj.matrix_world.copy()
    obj.parent = None
    obj.matrix_world = world
for obj in [o for o in bpy.data.objects if o.type == "EMPTY"]:
    bpy.data.objects.remove(obj, do_unlink=True)


def select_only(*objects):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]


def apply_all(*objects):
    for obj in objects:
        select_only(obj)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


# --- look: coloured sections, clothes and hair (only with --look) --------------
# The full-body mesh arrives as one section. Its UVs keep Epic's layout: the body sits one
# tile to the right (u 1..2), the head, teeth, eyes, eye shells and lashes are loose parts on
# the first tile, so the parts tell us which map each face takes. Clothes come from the built
# outfit (same skeleton). Hair and brow cards are made on Epic's groom head, so they are
# carried over to this head through the UVs both heads share.
LOOK_MATERIALS = ("head", "body", "teeth", "eye_l", "eye_r", "lashes")
look = json.loads((args.look / "look.json").read_text()) if args.look else None


def loose_parts(bm):
    seen, parts = set(), []
    for v in bm.verts:
        if v.index in seen:
            continue
        stack, part = [v], []
        seen.add(v.index)
        while stack:
            a = stack.pop()
            part.append(a)
            for e in a.link_edges:
                b = e.other_vert(a)
                if b.index not in seen:
                    seen.add(b.index)
                    stack.append(b)
        parts.append(part)
    return parts


def look_material(key):
    name = f"{args.name}_{key}"
    return bpy.data.materials.get(name) or bpy.data.materials.new(name)


def split_body(obj):
    """Give each part of the full-body mesh its material, drop the eye shells, shift the body tile."""
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    uv = bm.loops.layers.uv[0]
    parts = sorted(loose_parts(bm), key=len, reverse=True)
    world = obj.matrix_world
    kinds, drop, census = {}, [], {}
    head_seen = False
    for part in parts:
        us = [l[uv].uv for v in part for l in v.link_loops]
        if not us:
            drop += part
            continue
        mean_u = sum(u.x for u in us) / len(us)
        cs = [world @ v.co for v in part]
        size = max((max(c[i] for c in cs) - min(c[i] for c in cs)) for i in range(3))
        depth = max(c.y for c in cs) - min(c.y for c in cs)
        mid = sum((c for c in cs), Vector()) / len(cs)
        if mean_u > 1.0:
            kind = "body"
        elif not head_seen:
            kind, head_seen = "head", True
        elif size > 0.04 and abs(mid.x) < 0.01:
            kind = "teeth"
        elif 0.02 < size < 0.04 and depth > 0.018 and abs(mid.x) > 0.02:
            kind = "eye_l" if mid.x > 0 else "eye_r"
        elif size > 0.018:
            kind = "shell"
        else:
            kind = "lashes"
        census.setdefault(kind, []).append(len(part))
        if kind == "shell":
            drop += part
        for v in part:
            kinds[v.index] = kind
    for face in bm.faces:
        kind = kinds.get(face.verts[0].index, "head")
        face.material_index = LOOK_MATERIALS.index(kind) if kind in LOOK_MATERIALS else 0
        if kind == "body":
            for l in face.loops:
                l[uv].uv.x -= 1.0
    bmesh.ops.delete(bm, geom=drop, context="VERTS")
    # slots first: clearing them afterwards sets every face back to the first one
    obj.data.materials.clear()
    for key in LOOK_MATERIALS:
        obj.data.materials.append(look_material(key))
    bm.to_mesh(obj.data)
    bm.free()
    report["lookParts"] = {k: (len(v), sum(v)) for k, v in census.items()}


def import_objects(path):
    before = set(bpy.data.objects)
    if path.suffix.lower() == ".fbx":
        bpy.ops.import_scene.fbx(filepath=str(path), use_anim=False, ignore_leaf_bones=False)
    bpy.context.view_layer.update()
    return [o for o in bpy.data.objects if o not in before]


def keep_lod(objs, lod):
    """The asked LOD of an import as a free mesh in world space; everything else goes."""
    meshes = [o for o in objs if o.type == "MESH"]
    lods = sorted((o for o in meshes if re.search(r"LOD\d+$", o.name)), key=lambda o: o.name)
    keep = [o for o in lods if o.name.endswith(f"LOD{lod}")] or meshes[:1]
    obj = keep[0]
    world = obj.matrix_world.copy()
    obj.parent = None
    obj.matrix_world = world
    obj.modifiers.clear()
    for o in objs:
        if o is not obj:
            bpy.data.objects.remove(o, do_unlink=True)
    select_only(obj)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    # joining matches UV layers by name, so one layer, one name on every piece
    layers = obj.data.uv_layers
    while len(layers) > 1:
        layers.remove(layers[-1])
    layers[0].name = "DiffuseUV"
    return obj


def head_triangles(obj, head_only):
    """(uv triangle, world triangle) of a head mesh, for carrying points through the UVs."""
    obj.data.calc_loop_triangles()
    layer = obj.data.uv_layers[0].data
    co = [obj.matrix_world @ v.co for v in obj.data.vertices]
    out = []
    for t in obj.data.loop_triangles:
        if head_only is not None and obj.data.polygons[t.polygon_index].material_index != head_only:
            continue
        out.append(([Vector((layer[l].uv.x, layer[l].uv.y, 0)) for l in t.loops], [co[v] for v in t.vertices]))
    return out


def largest_part_faces(obj):
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    big = {v.index for v in max(loose_parts(bm), key=len)}
    bm.free()
    return big


def head_field(source, target):
    """Displacement samples from Epic's groom head to this head: list of (point, offset)."""
    from mathutils.bvhtree import BVHTree
    from mathutils.geometry import barycentric_transform
    tris = head_triangles(target, LOOK_MATERIALS.index("head"))
    flat = [p for uvs, _ in tris for p in uvs]
    tree = BVHTree.FromPolygons(flat, [(i, i + 1, i + 2) for i in range(0, len(flat), 3)])
    big = largest_part_faces(source)
    layer = source.data.uv_layers[0].data
    done, samples = set(), []
    for poly in source.data.polygons:
        for li in poly.loop_indices:
            vi = source.data.loops[li].vertex_index
            if vi in done or vi not in big:
                continue
            done.add(vi)
            q = layer[li].uv
            hit, _, idx, dist = tree.find_nearest(Vector((q.x, q.y, 0)))
            if idx is None or dist > 0.004:
                continue
            uvs, pts = tris[idx]
            p = barycentric_transform(hit, *uvs, *pts)
            s = source.matrix_world @ source.data.vertices[vi].co
            samples.append((s, p - s))
    return samples


def carry(obj, samples, count=24):
    """Move cards with the head under them; weights fall off smoothly so strips do not tear."""
    tree = KDTree(len(samples))
    for i, (s, _) in enumerate(samples):
        tree.insert(s, i)
    tree.balance()
    for v in obj.data.vertices:
        near = tree.find_n(v.co, count)
        reach = near[-1][2] + 1e-6
        total, move = 0.0, Vector()
        for _, i, d in near:
            w = (1.0 - d / reach) ** 2 + 1e-4
            total += w
            move += samples[i][1] * w
        v.co += move / total


def follow_body(cloth, body_obj, full=0.03, none=0.055, gap=0.004, rounds=2):
    """Make the clothes move with the skin under them, and tuck that skin in.

    Cloth points near the skin take its weights (a hem has two layers, and with weights of their
    own the inner one swings through the outer one). Skin that stands outside the cloth, or less
    than gap under it, is pushed in first."""
    from mathutils.bvhtree import BVHTree
    from mathutils.interpolate import poly_3d_calc
    cm, bm_ = cloth.data, body_obj.data
    # the head piece reaches over the shoulders, under the shirt
    skin = {LOOK_MATERIALS.index("head"), LOOK_MATERIALS.index("body")}
    cm.calc_loop_triangles()
    bco = [body_obj.matrix_world @ v.co for v in bm_.vertices]
    cco = [cloth.matrix_world @ v.co for v in cm.vertices]
    polys = [list(p.vertices) for p in bm_.polygons if p.material_index in skin]
    tree = BVHTree.FromPolygons(bco, polys)
    group = {g.index: g.name for g in body_obj.vertex_groups}
    bw = {}
    # between thighs that touch, the nearest skin can be the other leg's; a point that follows the
    # wrong leg tears a slit in the shorts in a stride
    left = [p for p in polys if sum(bco[i].x for i in p) >= 0]
    right = [p for p in polys if sum(bco[i].x for i in p) <= 0]
    sides = {"l": (left, BVHTree.FromPolygons(bco, left)), "r": (right, BVHTree.FromPolygons(bco, right))}
    wrong_leg = 0

    def leg_of(weights_by_name):
        l, r = (sum(x for n, x in weights_by_name.items() if n.startswith("thigh") and n.endswith(e)) for e in ("_l", "_r"))
        return None if max(l, r) < 0.1 or abs(l - r) < 0.05 else ("l" if l > r else "r")

    def weights(vi):
        if vi not in bw:
            bw[vi] = {group[g.group]: g.weight for g in bm_.vertices[vi].groups if g.weight > 0}
        return bw[vi]

    own = {g.index: g.name for g in cloth.vertex_groups}
    new, moved = [], 0
    for v, q in zip(cm.vertices, cco):
        mine = {own[g.group]: g.weight for g in v.groups if g.weight > 0}
        hit, _, idx, d = tree.find_nearest(q)
        near_polys, leg = polys, leg_of(mine)
        if leg and idx is not None and leg_of(weights(polys[idx][0])) not in (None, leg):
            near_polys = sides[leg][0]
            hit, _, idx, d = sides[leg][1].find_nearest(q)
            wrong_leg += 1
        k = 0.0 if idx is None else min(1.0, max(0.0, (none - d) / (none - full)))
        if k > 0:
            moved += 1
            theirs = {}
            poly = near_polys[idx]
            for vi, w in zip(poly, poly_3d_calc([bco[i] for i in poly], hit)):
                for n, x in weights(vi).items():
                    theirs[n] = theirs.get(n, 0) + x * w
            mine = {n: mine.get(n, 0) * (1 - k) + theirs.get(n, 0) * k for n in set(mine) | set(theirs)}
        new.append(mine)
    near = [[] for _ in cm.vertices]
    for e in cm.edges:
        a, b = e.vertices
        near[a].append(b)
        near[b].append(a)
    for _ in range(rounds):
        out = []
        for i, mine in enumerate(new):
            acc = {n: x * 0.5 for n, x in mine.items()}
            for j in near[i]:
                for n, x in new[j].items():
                    acc[n] = acc.get(n, 0) + 0.5 * x / len(near[i])
            out.append(acc)
        new = out
    cloth.vertex_groups.clear()
    groups = {}
    for i, mine in enumerate(new):
        top = sorted(mine.items(), key=lambda t: -t[1])[:8]
        total = sum(x for _, x in top) or 1.0
        for n, x in top:
            if n not in groups:
                groups[n] = cloth.vertex_groups.new(name=n)
            groups[n].add([i], x / total, "REPLACE")
    report["clothOnOtherLeg"] = wrong_leg
    report["clothOnSkin"] = [moved, len(new)]

    # the turned-in layer of a hem lies close behind the outer one: step it back, or it shows through
    ctree = BVHTree.FromPolygons(cco, [list(p.vertices) for p in cm.polygons])
    inner, outer = set(), set()
    crot = cloth.matrix_world.to_3x3()
    for p in cm.polygons:
        c = sum((cco[i] for i in p.vertices), Vector()) / len(p.vertices)
        n = (crot @ p.normal).normalized()
        hit, _, _, d = tree.find_nearest(c)
        facing_skin = hit is not None and d < 0.06 and (c - hit).dot(n) < 0
        if facing_skin and ctree.ray_cast(c - n * 0.0005, -n, 0.012)[0] is not None:
            inner |= set(p.vertices)
        else:
            outer |= set(p.vertices)
    cinv = cloth.matrix_world.inverted()
    for i in inner - outer:
        hit, _, _, d = tree.find_nearest(cco[i])
        if d > 1e-5:
            cco[i] = cco[i] + (hit - cco[i]).normalized() * min(0.004, d * 0.6)
            cm.vertices[i].co = cinv @ cco[i]
    report["hemLayer"] = len(inner - outer)

    ctree = BVHTree.FromPolygons(cco, [list(p.vertices) for p in cm.polygons])
    body_verts = {i for poly in polys for i in poly}
    seam = {i for p in bm_.polygons if p.material_index not in skin for i in p.vertices}
    inv = body_obj.matrix_world.inverted()
    rot = body_obj.matrix_world.to_3x3()
    tucked, worst = 0, 0.0
    # skin that shows inside the collar, cuffs and hems stays where it is
    bare = []
    for vi in body_verts:
        n = (rot @ bm_.vertices[vi].normal).normalized()
        if ctree.ray_cast(bco[vi] - n * 0.015, n, 0.05)[0] is None:
            bare.append(vi)
    open_skin = KDTree(len(bare))
    for i, vi in enumerate(bare):
        open_skin.insert(bco[vi], i)
    open_skin.balance()
    for vi in body_verts - seam:
        if open_skin.find(bco[vi])[2] < 0.02:
            continue
        n = (rot @ bm_.vertices[vi].normal).normalized()
        start = bco[vi] - n * 0.02
        hit, _, _, d = ctree.ray_cast(start, n, 0.02 + gap)
        if hit is None:
            continue
        # the skin is at 0.02 along the ray; leave it gap short of the first cloth layer
        push = 0.02 - (d - gap)
        if push <= 0 or push > 0.016:
            continue
        bm_.vertices[vi].co = inv @ (bco[vi] - n * push)
        tucked, worst = tucked + 1, max(worst, push)
    report["skinTucked"] = [tucked, round(worst * 1000, 1)]


def hist(points):
    zs = sorted(p.z for p in points)
    return [round(zs[int(k * (len(zs) - 1))], 3) for k in (0, 0.02, 0.1, 0.5, 1)] if zs else []


def shrink_caps(cloth, factor=0.86):
    """The flat disk that closes the waist under the shirt reaches the cloth; its rim showed as a line."""
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(cloth.data)
    bm.verts.ensure_lookup_table()
    for part in loose_parts(bm):
        at = [cloth.matrix_world @ v.co for v in part]
        size = [max(c[i] for c in at) - min(c[i] for c in at) for i in range(3)]
        if len(part) > 120 or min(size[:2]) < 0.2 or size[2] > 0.07:
            continue
        mid = sum((v.co for v in part), Vector()) / len(part)
        for v in part:
            v.co = mid + (v.co - mid) * factor
        report.setdefault("clothCaps", []).append(len(part))
    bm.to_mesh(cloth.data)
    bm.free()


def cover_test(body_obj, cloth_objs, reach=0.035, loose=0.15):
    """Delete body faces the clothes cover completely, so skin cannot poke through in motion."""
    import bmesh
    from mathutils.bvhtree import BVHTree
    verts, polys = [], []
    for c in cloth_objs:
        base = len(verts)
        verts += [c.matrix_world @ v.co for v in c.data.vertices]
        polys += [[base + i for i in p.vertices] for p in c.data.polygons]
    tree = BVHTree.FromPolygons(verts, polys)
    me = body_obj.data
    skin = {LOOK_MATERIALS.index("head"), LOOK_MATERIALS.index("body")}
    covered = set()
    for v in me.vertices:
        p = body_obj.matrix_world @ v.co
        n = (body_obj.matrix_world.to_3x3() @ v.normal).normalized()
        hit, _, _, _ = tree.ray_cast(p - n * 0.004, n, reach)
        if hit is None:
            # loose cloth stands further off; leaving through its outside tells it from the cloth
            # of the other leg or the side of the body, which the ray enters
            hit, cn, _, _ = tree.ray_cast(p, n, loose)
            if hit is not None and cn.dot(n) < 0.2:
                hit = None
        if hit is None:
            # skin a little outside the cloth: covered when the cloth lies straight under or over it
            hit, cn, _, d = tree.find_nearest(p)
            if hit is not None and (d > 0.014 or d < 1e-6 or abs((p - hit).normalized().dot(cn)) < 0.85):
                hit = None
        if hit is not None:
            covered.add(v.index)
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    # patches in the middle of the cloth are covered too: real bare skin leads to a hand, a foot or
    # the head. Left standing, they come through the cloth when the hip or the waist bends.
    group = {g.index: g.name for g in body_obj.vertex_groups}
    ends = re.compile(r"^(hand|foot|ball|calf|lowerarm|head|neck_02|FACIAL)")
    lead = {v.index for v in me.vertices if v.groups and ends.match(group[max(v.groups, key=lambda g: g.weight).group])}
    todo = {v.index for v in bm.verts if v.index not in covered}
    while todo:
        stack, island = [todo.pop()], []
        while stack:
            a = stack.pop()
            island.append(a)
            for e in bm.verts[a].link_edges:
                b = e.other_vert(bm.verts[a]).index
                if b in todo:
                    todo.remove(b)
                    stack.append(b)
        if not lead.intersection(island):
            covered |= set(island)
            report.setdefault("skinIslandsUnderClothes", []).append(len(island))
    # a short stretch of skin stays inside the hem and cuff, drawn in the deeper it goes: more of it
    # comes through the inner thigh of loose shorts in a stride
    edge = {v.index for v in bm.verts if v.index not in covered}
    scale = body_obj.matrix_world.to_scale().x
    open_skin = KDTree(len(edge))
    for i in edge:
        open_skin.insert(bm.verts[i].co, i)
    open_skin.balance()
    draw = {}
    for v in bm.verts:
        d = open_skin.find(v.co)[2] * scale
        if v.index in covered and d < args.hem_margin:
            edge.add(v.index)
        if v.index in covered:
            draw[v.index] = args.hem_draw * min(1.0, max(0.0, (d - 0.02) / args.hem_margin))
    # the head piece is coarse over the shoulders, so inside the collar the margin is a distance
    head_i = LOOK_MATERIALS.index("head")
    neck = {v.index for f in bm.faces if f.material_index == head_i for v in f.verts}
    bare = [v.co.copy() for v in bm.verts if v.index in neck and v.index not in covered]
    open_skin = KDTree(len(bare))
    for i, co in enumerate(bare):
        open_skin.insert(co, i)
    open_skin.balance()
    edge -= neck
    report["bareNeck"] = [len(neck), len(bare), hist([body_obj.matrix_world @ c for c in bare])]
    edge |= {v.index for v in bm.verts if v.index in neck and open_skin.find(v.co)[2] * scale < 0.035}
    bm.normal_update()
    for v in bm.verts:
        if v.index in draw and v.index not in neck:
            v.co = v.co - v.normal * (draw[v.index] / scale)
    faces = [f for f in bm.faces if f.material_index in skin and all(v.index in covered and v.index not in edge for v in f.verts)]
    report["bodyFacesUnderClothes"] = len(faces)
    bmesh.ops.delete(bm, geom=faces, context="FACES")
    # crumbs of skin left alone under the cloth
    bm.verts.ensure_lookup_table()
    crumbs = [part for part in loose_parts(bm) if len(part) < 60
              and all(f.material_index in skin for v in part for f in v.link_faces)]
    report["skinCrumbs"] = [len(part) for part in crumbs]
    bmesh.ops.delete(bm, geom=[v for part in crumbs for v in part], context="VERTS")
    bm.to_mesh(me)
    bm.free()


ROOTS = []


def scalp_roots(obj, body_obj, reach=0.003):
    """Where the hair meets the scalp, as points on the head map; the paint comes at the materials."""
    from mathutils.bvhtree import BVHTree
    from mathutils.geometry import barycentric_transform
    tris = head_triangles(body_obj, LOOK_MATERIALS.index("head"))
    flat = [p for _, pts in tris for p in pts]
    tree = BVHTree.FromPolygons(flat, [(i, i + 1, i + 2) for i in range(0, len(flat), 3)])

    def mark(co, within):
        hit, _, idx, dist = tree.find_nearest(co)
        if idx is None or dist >= within:
            return False
        uvs, pts = tris[idx]
        q = barycentric_transform(hit, *pts, *uvs)
        ROOTS.append((q.x, q.y))
        return True

    verts = obj.data.vertices
    rooted = {v.index for v in verts if mark(v.co, reach)}
    # the first stretch above the roots too: card rows stand further apart than the paint reaches,
    # and bare skin between the painted roots and the visible hair reads as a pale strip
    for p in obj.data.polygons:
        if rooted.intersection(p.vertices):
            mid = sum((verts[i].co for i in p.vertices), Vector()) / len(p.vertices)
            for i in p.vertices:
                mark(verts[i].co.lerp(mid, 0.5), 2 * reach)
            mark(mid, 2 * reach)


def paint_scalp(image, tone, grid=512, most=0.6):
    """Darken the head map under the roots, so a hair edge fades into the skin instead of stopping."""
    import numpy as np
    w, h = image.size
    weight = np.zeros((grid, grid), np.float32)
    q = np.clip((np.array(ROOTS) * grid).astype(int), 0, grid - 1)
    np.add.at(weight, (q[:, 1], q[:, 0]), 1.0)
    for _ in range(10):
        p = np.pad(weight, 1, mode="edge")
        weight = sum(p[1 + dy:grid + 1 + dy, 1 + dx:grid + 1 + dx] for dy in (-1, 0, 1) for dx in (-1, 0, 1)) / 9
    weight = most * (1 - np.exp(-weight * 0.6))
    ys, xs = np.linspace(0, grid - 1, h), np.linspace(0, grid - 1, w)
    y0, x0 = ys.astype(int), xs.astype(int)
    y1, x1 = np.minimum(y0 + 1, grid - 1), np.minimum(x0 + 1, grid - 1)
    fy, fx = (ys - y0)[:, None], (xs - x0)[None, :]
    k = ((weight[y0][:, x0] * (1 - fx) + weight[y0][:, x1] * fx) * (1 - fy)
         + (weight[y1][:, x0] * (1 - fx) + weight[y1][:, x1] * fx) * fy)[..., None]
    px = np.empty(w * h * 4, np.float32)
    image.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)
    px[..., :3] = px[..., :3] * (1 - k) + np.minimum(px[..., :3], np.array(tone, np.float32)) * k
    image.pixels.foreach_set(px.ravel())
    image.update()
    image.pack()
    report["scalpRoots"] = len(ROOTS)


def add_look(body_obj):
    """Clothes and cards around the imported body, all in the same world space, unjoined."""
    extra = []
    split_body(body_obj)
    if look.get("outfit"):
        obj = keep_lod(import_objects(args.look / look["outfit"]["fbx"]), look["outfit"].get("lod", 1))
        # UE scrambles the slot names and order in the FBX, so height tells shirt from shorts
        sums = {}
        for p in obj.data.polygons:
            t = sums.setdefault(p.material_index, [0.0, 0])
            t[0] += (obj.matrix_world @ p.center).z
            t[1] += 1
        order = sorted(sums, key=lambda i: sums[i][0] / sums[i][1])
        report["outfitSections"] = {i: (round(sums[i][0] / sums[i][1], 3), sums[i][1]) for i in order}
        slot = {i: 1 if i == order[-1] and len(order) > 1 else 0 for i in order}
        chosen = [slot[p.material_index] for p in obj.data.polygons]
        obj.data.materials.clear()
        obj.data.materials.append(look_material(look["outfit"]["lower"]))
        obj.data.materials.append(look_material(look["outfit"]["upper"]))
        obj.data.polygons.foreach_set("material_index", chosen)
        follow_body(obj, body_obj)
        shrink_caps(obj)
        cover_test(body_obj, [obj])
        extra.append(obj)
    cards = look.get("cards", [])
    if cards:
        # Epic's hair comes from several generations, each made on its own head: use the head the
        # roots of the card mesh sit on
        from mathutils.bvhtree import BVHTree
        heads = []
        for fbx in look["groomHeads"]:
            head = keep_lod(import_objects(args.look / fbx), 0)
            tree = BVHTree.FromPolygons([v.co.copy() for v in head.data.vertices],
                                        [list(p.vertices) for p in head.data.polygons])
            heads.append((fbx, head, tree))
        fields, report["cards"], made_on = {}, {}, {}
        for card in cards:
            obj = keep_lod(import_objects(args.look / card["fbx"]), 0)
            verts = obj.data.vertices
            picks = range(0, len(verts), max(1, len(verts) // 2000))
            gaps = []
            for fbx, head, tree in heads:
                d = sorted(tree.find_nearest(verts[k].co)[3] for k in picks)
                gaps.append((d[len(d) // 10], fbx, head))
            # the groups of one groom were made on one head
            gap, fbx, head = made_on.setdefault(card.get("groom", card["fbx"]), min(gaps, key=lambda g: g[0]))
            if fbx not in fields:
                fields[fbx] = head_field(head, body_obj)
            carry(obj, fields[fbx])
            if card["key"] == "hair":
                scalp_roots(obj, body_obj)
            report["cards"][card["fbx"]] = {"head": fbx, "gapMm": {g[1]: round(1000 * g[0], 1) for g in gaps},
                                            "samples": len(fields[fbx])}
            obj.data.materials.clear()
            obj.data.materials.append(look_material(card["key"]))
            for p in obj.data.polygons:
                p.material_index = 0
            vg = obj.vertex_groups.new(name="head")
            vg.add(list(range(len(obj.data.vertices))), 1.0, "REPLACE")
            extra.append(obj)
        for _, head, _ in heads:
            bpy.data.objects.remove(head, do_unlink=True)
    return extra


for m in meshes:
    for key in list(m.data.shape_keys.key_blocks) if m.data.shape_keys else []:
        m.shape_key_remove(key)
apply_all(arm, *meshes)
if look:
    assert len(meshes) == 1, "a look needs the single full-body mesh"
    meshes += add_look(meshes[0])
select_only(*meshes)
if len(meshes) > 1:
    bpy.ops.object.join()
mesh = bpy.context.view_layer.objects.active
mesh.modifiers.clear()
mod = mesh.modifiers.new("Armature", "ARMATURE")
mod.object = arm
mesh.parent = arm
mesh.matrix_parent_inverse = Matrix.Identity(4)

B = {b.name: b for b in arm.data.bones}
report["sourceBoneCount"] = len(B)


def head_world(name):
    return arm.matrix_world @ arm.data.bones[name].head_local


def verts_world():
    return [mesh.matrix_world @ v.co for v in mesh.data.vertices]


toe_dir = head_world("ball_l").y - head_world("foot_l").y
report["facingBefore"] = "-Y" if toe_dir < 0 else "+Y"
if toe_dir > 0:
    for obj in (arm, mesh):
        obj.rotation_euler.z += math.pi
    apply_all(arm, mesh)
height_check = verts_world()
hips = head_world("pelvis")
shift = Vector((-hips.x, -hips.y, -min(v.z for v in height_check)))
# The mesh is the armature's child here, so moving both would move the skin twice.
mesh.parent = None
for obj in (arm, mesh):
    obj.location += shift
apply_all(arm, mesh)
mesh.parent = arm
mesh.matrix_parent_inverse = Matrix.Identity(4)
bpy.context.view_layer.update()
vw = verts_world()
report["bodyHeightMetres"] = round(max(v.z for v in vw) - min(v.z for v in vw), 4)
# Character's left must be +X when facing -Y.
assert head_world("upperarm_l").x > 0, "left arm is not on +X; source handedness differs"

# --- 2. keep map, fold everything else into the nearest kept ancestor --------
FINGERS = ["thumb", "index", "middle", "ring", "pinky"]
mixamo = {"pelvis": "Hips", "spine_02": "Spine", "spine_03": "Spine1", "spine_05": "Spine2",
          "neck_01": "Neck", "head": "Head"}
for s, S in (("l", "Left"), ("r", "Right")):
    mixamo.update({f"clavicle_{s}": f"{S}Shoulder", f"upperarm_{s}": f"{S}Arm",
                   f"lowerarm_{s}": f"{S}ForeArm", f"hand_{s}": f"{S}Hand",
                   f"thigh_{s}": f"{S}UpLeg", f"calf_{s}": f"{S}Leg",
                   f"foot_{s}": f"{S}Foot", f"ball_{s}": f"{S}ToeBase"})
    for f in FINGERS:
        for j in (1, 2, 3):
            mixamo[f"{f}_0{j}_{s}"] = f"{S}Hand{f.capitalize()}{j}"
assert len(mixamo) == 52
missing = [k for k in mixamo if k not in B]
assert not missing, f"source rig lacks {missing}"


def kept_ancestor(name):
    bone = arm.data.bones[name]
    while bone and bone.name not in mixamo:
        bone = bone.parent
    return bone.name if bone else "pelvis"


fold = {name: kept_ancestor(name) for name in B if name not in mixamo}
fold_counts = {}
for target in fold.values():
    fold_counts[target] = fold_counts.get(target, 0) + 1
report["foldedBoneCount"] = len(fold)
report["foldedInto"] = dict(sorted(fold_counts.items()))
report["foldedSample"] = sorted(fold)[:80]

groups = {vg.index: vg.name for vg in mesh.vertex_groups}
# UE's glTF export leaves some vertices with no influences (LOD1: 2755 of 11222: most of the
# face, whose facial joints are not in metahuman_base_skel, plus patches at the feet and
# hips). Blender's importer logs "Some vertices are not assigned to bone(s)" and gives each
# one weight 1.0 on whatever joint sits in its first JOINTS_0 slot (here the pelvis), see
# io_scene_gltf2/blender/imp/mesh.py. Such a vertex shows up as a single full-weight
# influence on a bone that is far away from it; real single-bone vertices sit near their bone.
from mathutils.geometry import intersect_point_line


def segment_distance(point, bone):
    a, b = bone.head_local, bone.tail_local
    closest, t = intersect_point_line(point, a, b)
    closest = a if t < 0 else b if t > 1 else closest
    return (point - closest).length


root_only = set()
for v in mesh.data.vertices:
    live = [g for g in v.groups if g.weight > 0]
    if len(live) == 1 and live[0].weight > 0.999:
        bone = arm.data.bones.get(groups[live[0].group])
        if bone and segment_distance(v.co, bone) > 0.35:
            root_only.add(v.index)
report["farSingleInfluenceVertices"] = len(root_only)
for target in set(fold.values()):
    if target not in mesh.vertex_groups:
        mesh.vertex_groups.new(name=target)
moves = []
for v in mesh.data.vertices:
    for g in v.groups:
        name = groups[g.group]
        if name in fold and g.weight > 0 and v.index not in root_only:
            moves.append((v.index, fold[name], g.weight))
for index, target, weight in moves:
    mesh.vertex_groups[target].add([index], weight, "ADD")
for vg in list(mesh.vertex_groups):
    if vg.name not in mixamo:
        mesh.vertex_groups.remove(vg)
for name in mixamo:
    if name not in mesh.vertex_groups:
        mesh.vertex_groups.new(name=name)
# UE's glTF export leaves some vertices with no influences: on LOD1 the face (its facial
# joints are not in metahuman_base_skel) plus seams at hips and feet. three.js would pull
# them to the origin. Above the neck they go to the head; elsewhere they copy the weights of
# the nearest weighted vertex.
neck_top_z = head_world("neck_02").z if "neck_02" in B else head_world("head").z - 0.03
weighted_idx = [v.index for v in mesh.data.vertices if v.index not in root_only]
unweighted = sorted(root_only)
report["unweightedVerticesFixed"] = len(unweighted)
if unweighted:
    tree = KDTree(len(weighted_idx))
    for i in weighted_idx:
        tree.insert(mesh.data.vertices[i].co, i)
    tree.balance()
    names = {vg.index: vg.name for vg in mesh.vertex_groups}
    plan = []
    for i in unweighted:
        co = mesh.matrix_world @ mesh.data.vertices[i].co
        if co.z >= neck_top_z:
            plan.append((i, [("head", 1.0)]))
        else:
            _, j, _ = tree.find(mesh.data.vertices[i].co)
            plan.append((i, [(names[g.group], g.weight) for g in mesh.data.vertices[j].groups if g.weight > 0]))
    report["unweightedToHead"] = sum(1 for _, w in plan if w == [("head", 1.0)])
    for i, weights in plan:
        for vg in mesh.vertex_groups:
            vg.remove([i])
        for name, weight in weights:
            mesh.vertex_groups[name].add([i], weight, "REPLACE")
# One set of weights per point, then weld. The sections carry their own weights along the
# neckline (0.1 to 0.3 apart), which opens a crack across the collarbones in motion.
points = {}
for v in mesh.data.vertices:
    points.setdefault(tuple(round(c, 5) for c in v.co), []).append(v.index)
names = {vg.index: vg.name for vg in mesh.vertex_groups}
shared = [ids for ids in points.values() if len(ids) > 1]
for ids in shared:
    total = {}
    for i in ids:
        for g in mesh.data.vertices[i].groups:
            total[names[g.group]] = total.get(names[g.group], 0.0) + g.weight / len(ids)
    for i in ids:
        for name, weight in total.items():
            mesh.vertex_groups[name].add([i], weight, "REPLACE")
# Wrist: with the twist and corrective joints folded away, the hand drags the last 5 cm of the
# forearm along and the skin folds over itself when the wrist bends. Hand over the blend across
# the joint itself, the way a body without those joints does it.
for s in ("l", "r"):
    wrist = head_world(f"hand_{s}")
    line = (wrist - head_world(f"lowerarm_{s}")).normalized()
    hand, fore = mesh.vertex_groups[f"hand_{s}"], mesh.vertex_groups[f"lowerarm_{s}"]
    moved = 0
    for v in mesh.data.vertices:
        offset = mesh.matrix_world @ v.co - wrist
        t = offset.dot(line)
        if not -0.10 < t < args.wrist_blend[1] or (offset - line * t).length > 0.07:
            continue
        w = {g.group: g.weight for g in v.groups}
        share = w.get(hand.index, 0.0) + w.get(fore.index, 0.0)
        if share <= 0:
            continue
        x = min(1.0, max(0.0, (t - args.wrist_blend[0]) / (args.wrist_blend[1] - args.wrist_blend[0])))
        x = x * x * (3 - 2 * x)
        hand.add([v.index], share * x, "REPLACE")
        fore.add([v.index], share * (1 - x), "REPLACE")
        moved += 1
    report[f"wristVerticesReblended_{s}"] = moved
before = len(mesh.data.vertices)
select_only(mesh)
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.mesh.remove_doubles(threshold=2e-5)
bpy.ops.object.mode_set(mode="OBJECT")
bpy.ops.mesh.customdata_custom_splitnormals_clear()
bpy.ops.object.shade_smooth()
report["weldedVertices"] = before - len(mesh.data.vertices)
select_only(mesh)
bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)
report["foldedWeightEntries"] = len(moves)

# Reference points for tails before the folded bones go.
tail_ref = {"head_top": Vector((0, 0, max(v.z for v in verts_world())))}
for s in ("l", "r"):
    for f in FINGERS:
        a, b = head_world(f"{f}_02_{s}"), head_world(f"{f}_03_{s}")
        tail_ref[f"{f}_tip_{s}"] = b + (b - a) * 0.8
    ft, ball = head_world(f"foot_{s}"), head_world(f"ball_{s}")
    toe = ball - ft
    toe.z = 0
    tail_ref[f"toe_{s}"] = ball + toe.normalized() * 0.06

select_only(arm)
bpy.ops.object.mode_set(mode="EDIT")
eb = arm.data.edit_bones
for name in fold:
    if name in eb:
        eb.remove(eb[name])
eb["pelvis"].parent = None
for b in eb:
    b.use_connect = False
tail_ref["head_top"] = Vector((eb["head"].head.x, eb["head"].head.y, tail_ref["head_top"].z))

chain = {"pelvis": "spine_02", "spine_02": "spine_03", "spine_03": "spine_05", "spine_05": "neck_01",
         "neck_01": "head"}
for s in ("l", "r"):
    chain.update({f"clavicle_{s}": f"upperarm_{s}", f"upperarm_{s}": f"lowerarm_{s}",
                  f"lowerarm_{s}": f"hand_{s}", f"hand_{s}": f"middle_01_{s}",
                  f"thigh_{s}": f"calf_{s}", f"calf_{s}": f"foot_{s}", f"foot_{s}": f"ball_{s}"})
    for f in FINGERS:
        chain[f"{f}_01_{s}"] = f"{f}_02_{s}"
        chain[f"{f}_02_{s}"] = f"{f}_03_{s}"
for parent, child in chain.items():
    eb[parent].tail = Vector(eb[child].head)
eb["head"].tail = tail_ref["head_top"]
for s in ("l", "r"):
    eb[f"ball_{s}"].tail = tail_ref[f"toe_{s}"]
    for f in FINGERS:
        eb[f"{f}_03_{s}"].tail = tail_ref[f"{f}_tip_{s}"]
bpy.ops.object.mode_set(mode="OBJECT")

# --- 3. A-pose -> T-pose, applied as rest -------------------------------------
select_only(arm)
bpy.ops.object.mode_set(mode="POSE")
for s, side in (("l", 1), ("r", -1)):
    report[f"armAngleBelowHorizontalDegBefore_{s}"] = round(math.degrees(math.atan2(
        -(head_world(f"hand_{s}") - head_world(f"upperarm_{s}")).z,
        abs((head_world(f"hand_{s}") - head_world(f"upperarm_{s}")).x))), 2)
    # straight out from shoulder to knuckles, and the feet pointing ahead, like the rest pose of the
    # motion clips: an elbow bent at rest bends the wrists, turned-out feet walk turned out
    for upper, lower in ((f"upperarm_{s}", f"lowerarm_{s}"), (f"lowerarm_{s}", f"hand_{s}"),
                         (f"hand_{s}", f"middle_01_{s}"), (f"foot_{s}", f"ball_{s}")):
        bpy.context.view_layer.update()
        pb = arm.pose.bones[upper]
        cur = (arm.matrix_world @ arm.pose.bones[lower].head) - (arm.matrix_world @ pb.head)
        if upper.startswith("foot"):
            cur.z = 0  # about the vertical only, so the soles stay on the floor
            rot = cur.normalized().rotation_difference(Vector((0, -1, 0)))
        else:
            rot = cur.normalized().rotation_difference(Vector((side, 0, 0)))
        report.setdefault("restTurnDeg", {})[upper] = round(math.degrees(rot.angle), 1)
        mw = pb.matrix.copy()
        loc = mw.to_translation()
        pb.matrix = Matrix.Translation(loc) @ rot.to_matrix().to_4x4() @ Matrix.Translation(-loc) @ mw
bpy.context.view_layer.update()
for s in ("l", "r"):
    v = (arm.matrix_world @ arm.pose.bones[f"hand_{s}"].head) - (arm.matrix_world @ arm.pose.bones[f"upperarm_{s}"].head)
    report[f"armAngleBelowHorizontalDegAfter_{s}"] = round(math.degrees(math.atan2(-v.z, abs(v.x))), 2)

# Open the fingers. Curl is the angle of a phalanx toward the palm, splay its angle toward the
# little-finger side, both in the app's own hand frame (hand to middle knuckle, index knuckle to
# little knuckle).
def pose_head(name):
    return arm.matrix_world @ arm.pose.bones[name].head


finger_rest = {}
for part in args.finger_rest.split():
    finger, values = part.split(":")
    finger_rest[finger] = [math.radians(float(x)) for x in values.split(",")]
for s in ("l", "r"):
    bpy.context.view_layer.update()
    along = (pose_head(f"middle_01_{s}") - pose_head(f"hand_{s}")).normalized()
    across = pose_head(f"pinky_01_{s}") - pose_head(f"index_01_{s}")
    across = (across - along * across.dot(along)).normalized()
    palm = across.cross(along).normalized()
    if palm.dot(pose_head(f"thumb_01_{s}") - pose_head(f"middle_01_{s}")) < 0:
        palm.negate()
    for finger, (curl1, curl2, splay, *tip) in finger_rest.items():
        for joint, curl in ((1, curl1), (2, curl2)):
            bpy.context.view_layer.update()
            pb = arm.pose.bones[f"{finger}_0{joint}_{s}"]
            cur = (pose_head(f"{finger}_0{joint + 1}_{s}") - pose_head(pb.name)).normalized()
            flat = along * math.cos(splay) + across * math.sin(splay)
            rot = cur.rotation_difference(flat * math.cos(curl) + palm * math.sin(curl))
            mw = pb.matrix.copy()
            loc = mw.to_translation()
            pb.matrix = Matrix.Translation(loc) @ rot.to_matrix().to_4x4() @ Matrix.Translation(-loc) @ mw
            report.setdefault("fingerRestTurnDeg", {})[pb.name] = round(math.degrees(rot.angle), 1)
        if tip:
            bpy.context.view_layer.update()
            pb = arm.pose.bones[f"{finger}_03_{s}"]
            mw = pb.matrix.copy()
            loc = mw.to_translation()
            rot = Matrix.Rotation(tip[0], 4, flat.cross(palm).normalized())
            pb.matrix = Matrix.Translation(loc) @ rot @ Matrix.Translation(-loc) @ mw
    thumb = [math.radians(float(x)) for x in args.thumb_rest.split(",")] if args.thumb_rest else []
    for joint, (lift, sweep) in enumerate(zip(thumb[::2], thumb[1::2]), 1):
        bpy.context.view_layer.update()
        pb = arm.pose.bones[f"thumb_0{joint}_{s}"]
        cur = (pose_head(f"thumb_0{joint + 1}_{s}") - pose_head(pb.name)).normalized()
        flat = along * math.cos(sweep) + across * math.sin(sweep)
        rot = cur.rotation_difference(flat * math.cos(lift) + palm * math.sin(lift))
        mw = pb.matrix.copy()
        loc = mw.to_translation()
        pb.matrix = Matrix.Translation(loc) @ rot.to_matrix().to_4x4() @ Matrix.Translation(-loc) @ mw
bpy.context.view_layer.update()
bpy.ops.object.mode_set(mode="OBJECT")
select_only(mesh)
bpy.ops.object.modifier_apply(modifier="Armature")
select_only(arm)
bpy.ops.object.mode_set(mode="POSE")
bpy.ops.pose.select_all(action="SELECT")
bpy.ops.pose.armature_apply(selected=False)
bpy.ops.object.mode_set(mode="OBJECT")
mod = mesh.modifiers.new("Armature", "ARMATURE")
mod.object = arm

# --- 4. rolls (Mixamo frame convention, mpfb finger recipe) -------------------
select_only(arm)
bpy.ops.object.mode_set(mode="EDIT")
eb = arm.data.edit_bones
DOWN, UP, FORWARD = Vector((0, 0, -1)), Vector((0, 0, 1)), Vector((0, -1, 0))
for name in ("pelvis", "spine_02", "spine_03", "spine_05", "neck_01", "head"):
    eb[name].align_roll(FORWARD)
for s in ("l", "r"):
    for name in (f"clavicle_{s}", f"upperarm_{s}", f"lowerarm_{s}", f"hand_{s}"):
        eb[name].align_roll(DOWN)
    for name in (f"thigh_{s}", f"calf_{s}"):
        eb[name].align_roll(FORWARD)
    for name in (f"foot_{s}", f"ball_{s}"):
        eb[name].align_roll(UP)
    handedness = 1 if s == "l" else -1
    forward = Vector(eb[f"middle_01_{s}"].head) - Vector(eb[f"hand_{s}"].head)
    across = Vector(eb[f"index_01_{s}"].head) - Vector(eb[f"pinky_01_{s}"].head)
    palm_normal = forward.cross(across).normalized() * handedness
    report[f"palmNormal_{s}"] = [round(c, 3) for c in palm_normal]
    for f in FINGERS:
        for j in (1, 2, 3):
            bone = eb[f"{f}_0{j}_{s}"]
            bone.align_roll(palm_normal)
            if f == "thumb":
                bone.roll += handedness * math.pi / 2
bpy.ops.object.mode_set(mode="OBJECT")

# --- 5. rename, one material, textures, export --------------------------------
for old, new in mixamo.items():
    arm.data.bones[old].name = f"mixamorig:{new}"
for vg in mesh.vertex_groups:
    if vg.name in mixamo:
        vg.name = f"mixamorig:{mixamo[vg.name]}"
assert len(arm.data.bones) == 52, len(arm.data.bones)
assert all(vg.name.startswith("mixamorig:") for vg in mesh.vertex_groups)
report["boneMap"] = {k: f"mixamorig:{v}" for k, v in mixamo.items()}
report["exportedBoneCount"] = len(arm.data.bones)

report["sourceMaterials"] = [m.name for m in mesh.data.materials if m]
if look:
    for mat in mesh.data.materials:
        key = mat.name[len(args.name) + 1:]
        spec = look["materials"][key]
        mat.use_nodes = True
        tree = mat.node_tree
        bsdf = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
        bsdf.inputs["Metallic"].default_value = 0.0
        bsdf.inputs["Roughness"].default_value = spec.get("roughness", 0.6)
        if "factor" in spec:
            bsdf.inputs["Base Color"].default_value = (*spec["factor"], 1.0)
        for field, socket in (("base", "Base Color"), ("rough", "Roughness"), ("normal", "Normal")):
            if field not in spec:
                continue
            node = tree.nodes.new("ShaderNodeTexImage")
            node.image = bpy.data.images.load(str(args.look / spec[field]))
            if key == "head" and field == "base" and ROOTS:
                paint_scalp(node.image, look["materials"]["hair"]["tone"])
            if field != "base":
                node.image.colorspace_settings.name = "Non-Color"
            if field == "normal":
                bend = tree.nodes.new("ShaderNodeNormalMap")
                tree.links.new(node.outputs["Color"], bend.inputs["Color"])
                tree.links.new(bend.outputs["Normal"], bsdf.inputs["Normal"])
            elif field == "rough":
                split = tree.nodes.new("ShaderNodeSeparateColor")
                tree.links.new(node.outputs["Color"], split.inputs["Color"])
                tree.links.new(split.outputs["Green"], bsdf.inputs["Roughness"])
            else:
                tree.links.new(node.outputs["Color"], bsdf.inputs[socket])
                if spec.get("alpha") or spec.get("blend"):
                    tree.links.new(node.outputs["Alpha"], bsdf.inputs["Alpha"])
else:
    base = next((m for m in mesh.data.materials if m and "body" in m.name.lower()), None)
    base = base or next((m for m in mesh.data.materials if m), None)
    if base is None:
        base = bpy.data.materials.new(f"{args.name}_mat")
        base.use_nodes = True
    base.name = f"{args.name}_mat"
    # The geometry export carries only UE's clay material (no textures without the cloud texture
    # step). Its glTF/FBX translation lands as metallic 1, which renders dark in the viewer, so
    # make it a plain dielectric clay.
    if base.use_nodes:
        for node in base.node_tree.nodes:
            if node.type == "BSDF_PRINCIPLED":
                for link in list(base.node_tree.links):
                    if link.to_node == node and link.to_socket.name in ("Base Color", "Metallic", "Roughness"):
                        base.node_tree.links.remove(link)
                node.inputs["Base Color"].default_value = (0.62, 0.5, 0.44, 1.0)
                node.inputs["Metallic"].default_value = 0.0
                node.inputs["Roughness"].default_value = 0.6
    mesh.data.materials.clear()
    mesh.data.materials.append(base)
    for poly in mesh.data.polygons:
        poly.material_index = 0
for image in bpy.data.images:
    w, h = image.size
    if max(w, h) > args.texture_size:
        k = args.texture_size / max(w, h)
        image.scale(max(1, int(w * k)), max(1, int(h * k)))
report["textures"] = {i.name: list(i.size) for i in bpy.data.images if i.users}
mesh.name = f"{args.name}_body"
arm.name = arm.data.name = f"{args.name}_armature"

select_only(arm, mesh)
bpy.context.view_layer.objects.active = arm
options = dict(
    filepath=str(args.output), export_format="GLB", use_selection=True, export_yup=True,
    export_apply=False, export_animations=False, export_skins=True, export_morph=False,
    export_image_format="AUTO" if look else "JPEG", export_jpeg_quality=90, export_normals=True,
    export_texcoords=True, export_materials="EXPORT", export_extras=False,
)
known = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
report["exportOptionsDropped"] = sorted(k for k in options if k not in known)
bpy.ops.export_scene.gltf(**{k: v for k, v in options.items() if k in known})
if look:
    # alpha cards: a cut edge both sides, which three.js draws without sorting
    import struct
    data = args.output.read_bytes()
    n = struct.unpack("<I", data[12:16])[0]
    doc = json.loads(data[20:20 + n])
    for mat in doc["materials"]:
        spec = look["materials"][mat["name"][len(args.name) + 1:]]
        mat["doubleSided"] = bool(spec.get("double"))
        if spec.get("alpha"):
            mat["alphaMode"], mat["alphaCutoff"] = "MASK", spec["alpha"]
        elif spec.get("blend"):
            mat["alphaMode"] = "BLEND"
            # a factor just under 1 tells character-alpha-modes.mjs this blend is meant
            mat["pbrMetallicRoughness"]["baseColorFactor"] = [1, 1, 1, 0.98]
        else:
            mat.pop("alphaMode", None)
    text = json.dumps(doc, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    body = data[20 + n:]
    args.output.write_bytes(struct.pack("<III", 0x46546C67, 2, 20 + len(text) + len(body))
                            + struct.pack("<II", len(text), 0x4E4F534A) + text + body)
report["triangles"] = sum(len(p.vertices) - 2 for p in mesh.data.polygons)
report["vertices"] = len(mesh.data.vertices)
report["outputBytes"] = args.output.stat().st_size
if args.report:
    args.report.write_text(json.dumps(report, indent=2))
print("METAHUMAN_TO_TKA_COMPLETE", args.output, report["outputBytes"], "bytes")
