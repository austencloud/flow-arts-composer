"""Convert one Renderpeople animated/rigged FBX into a TKA evaluation GLB.

Run (Blender 5, headless; paths are arguments, nothing is read from the cwd):

  "C:/Program Files/Blender Foundation/Blender 5.0/blender.exe" --factory-startup \
    --background --python-exit-code 1 --python scripts/avatar-hunt/renderpeople-to-tka.py -- \
    --fbx <rp_..._animated_...fbx> --textures <folder with *_dif/_norm/_gloss.jpg> \
    --output <out.glb> [--report <out.json>] [--texture-size 2048]

What it does, in order:
  1. Imports the FBX without its baked clip (rest pose only) and bakes the
     0.01 / +90 degree root empties into metres, Z-up, character facing -Y
     (glTF +Z after export). Grounds the feet at Z=0 and centres the hips.
  2. Folds twist, face and end bones into their parents (all are unanimated
     followers, so the folded skin is identical), drops the `root` bone,
     renames the 52 remaining bones to Mixamo canonical names
     (`mixamorig:Hips` ... `mixamorig:RightHandPinky3`), and keeps the exact
     name map in the report.
  3. Re-orients bone rolls to the Mixamo frame convention (Y along the bone,
     Z = world down for arms and hands, forward for spine and legs, up for
     feet) so the shared Mixamo locomotion clips, which copy local rotation
     tracks by name, land on matching frames. Finger rolls follow
     mpfb-proof.py: local +Z into the palm, thumb turned a further quarter
     turn, so positive local X flexes toward the grip. Joint positions and
     skin weights are untouched.
  4. Rebuilds the material from the 8K diffuse, normal and gloss sheets
     (resized to --texture-size, gloss inverted into a glTF roughness channel,
     metallic 0, opaque). The Renderpeople mask sheets are V-Ray material
     masks, not alpha, and are not used.
  5. Exports binary glTF, Y-up, no animation, no Draco, JPEG textures.

The Renderpeople source files stay outside the repository. This script is
original TKA work and carries no Renderpeople data.
"""

import argparse
import json
import math
import re
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector

parser = argparse.ArgumentParser()
parser.add_argument("--fbx", type=Path, required=True)
parser.add_argument("--textures", type=Path, required=True)
parser.add_argument("--output", type=Path, required=True)
parser.add_argument("--report", type=Path)
parser.add_argument("--texture-size", type=int, default=2048)
parser.add_argument("--name", default="renderpeople")
args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
args.output.parent.mkdir(parents=True, exist_ok=True)

report = {"source": args.fbx.name, "blender": bpy.app.version_string}

# --- 1. import, bake roots, orient, ground ---------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=str(args.fbx), use_anim=False)
bpy.context.view_layer.update()
arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
meshes = [o for o in bpy.data.objects if o.type == "MESH"]
assert len(meshes) == 1, f"expected one mesh, found {[m.name for m in meshes]}"
mesh = meshes[0]
for obj in (arm, mesh):
    world = obj.matrix_world.copy()
    obj.parent = None
    obj.matrix_world = world
for obj in [o for o in bpy.data.objects if o.type == "EMPTY"]:
    bpy.data.objects.remove(obj, do_unlink=True)
for action in list(bpy.data.actions):
    bpy.data.actions.remove(action)
arm.animation_data_clear()
bpy.context.view_layer.update()


def select_only(*objects):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]


def apply_all(*objects):
    for obj in objects:
        select_only(obj)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


apply_all(arm, mesh)
# The skin stays unparented until both objects are turned and placed below.
# Parented here, it takes every move twice: once from the armature and once
# from its own transform, because applying the armature keeps its children
# where they are. Manuel's bind pose sits 81 mm off centre, so his skin came
# out 81 mm from his skeleton and every joint bent around the wrong point.
assert mesh.parent is None and arm.parent is None
assert any(m.type == "ARMATURE" and m.object == arm for m in mesh.modifiers)

core_of = lambda name: re.sub(r"^rp_[a-z0-9_]+?_(?=(root|hip|spine_|neck|head|jaw|eye|mouth|"
                              r"shoulder|upperarm|lowerarm|hand|thumb|index|middle|ring|pinky|"
                              r"upperleg|lowerleg|foot|ball))", "", name)
bones = {core_of(b.name): b.name for b in arm.data.bones}
report["sourceBoneCount"] = len(bones)
report["sourceBoneNames"] = sorted(bones)


def head_world(core):
    return arm.matrix_world @ arm.data.bones[bones[core]].head_local


world_verts = [mesh.matrix_world @ v.co for v in mesh.data.vertices]
min_z = min(v.z for v in world_verts)
max_z = max(v.z for v in world_verts)
hips = head_world("hip")
# Facing: toes must lie toward -Y (glTF +Z after the Y-up conversion).
toe_dir = head_world("ball_l").y - head_world("foot_l").y
report["facingBefore"] = "-Y" if toe_dir < 0 else "+Y"
if toe_dir > 0:
    for obj in (arm, mesh):
        obj.rotation_euler.z += math.pi
        select_only(obj)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    bpy.context.view_layer.update()
    world_verts = [mesh.matrix_world @ v.co for v in mesh.data.vertices]
    min_z = min(v.z for v in world_verts)
    hips = head_world("hip")
shift = Vector((-hips.x, -hips.y, -min_z))
for obj in (arm, mesh):
    obj.location += shift
apply_all(arm, mesh)
mesh.parent = arm
mesh.matrix_parent_inverse = Matrix.Identity(4)
bpy.context.view_layer.update()
world_verts = [mesh.matrix_world @ v.co for v in mesh.data.vertices]
report["bodyHeightMetres"] = round(max(v.z for v in world_verts) - min(v.z for v in world_verts), 4)
report["unitsAfterApply"] = "metres, Z-up, facing -Y"

# T-pose measurement (rest pose is what the file stores).
for side in ("l", "r"):
    sh, hand = head_world(f"upperarm_{side}"), head_world(f"hand_{side}")
    v = hand - sh
    report[f"armAngleBelowHorizontalDeg_{side}"] = round(math.degrees(math.atan2(-v.z, math.hypot(v.x, v.y))), 2)

# --- 2. fold unanimated follower bones, drop root, rename -------------------
FINGERS = ["thumb", "index", "middle", "ring", "pinky"]
FINGER_MX = {"thumb": "Thumb", "index": "Index", "middle": "Middle", "ring": "Ring", "pinky": "Pinky"}
mixamo = {"hip": "Hips", "spine_01": "Spine", "spine_02": "Spine1", "spine_03": "Spine2",
          "neck": "Neck", "head": "Head"}
for s, S in (("l", "Left"), ("r", "Right")):
    mixamo.update({f"shoulder_{s}": f"{S}Shoulder", f"upperarm_{s}": f"{S}Arm",
                   f"lowerarm_{s}": f"{S}ForeArm", f"hand_{s}": f"{S}Hand",
                   f"upperleg_{s}": f"{S}UpLeg", f"lowerleg_{s}": f"{S}Leg",
                   f"foot_{s}": f"{S}Foot", f"ball_{s}": f"{S}ToeBase"})
    for f in FINGERS:
        for j in (1, 2, 3):
            mixamo[f"{f}_0{j}_{s}"] = f"{S}Hand{FINGER_MX[f]}{j}"
assert len(mixamo) == 52, len(mixamo)
missing = [c for c in mixamo if c not in bones]
assert not missing, f"source rig lacks {missing}"

fold = {}
for core in bones:
    if core in mixamo or core == "root":
        continue
    if "twist" in core:
        fold[core] = core.replace("_twist", "")  # upperarm_twist_l -> upperarm_l
    elif re.match(r"(jaw|eye|eyelid|eyebrow|mouth)", core):
        fold[core] = "head"
    elif core.endswith(("_end", "_end_l", "_end_r")) or "_end_" in core:
        # end bones carry no weight; if one does, hand it to the bone it ends
        fold[core] = re.sub(r"_end", "", core)
        fold[core] = {"head": "head", "foot": "foot_" + core[-1] if core[-2] == "_" else "foot"}.get(fold[core], fold[core])
report["foldedBones"] = {k: fold[k] for k in sorted(fold)}

# Resolve fold targets to surviving cores.
def survivor(core):
    seen = 0
    while core in fold and seen < 8:
        core, seen = fold[core], seen + 1
    return core


def fold_target(core):
    t = survivor(core)
    if t in mixamo:
        return t
    # e.g. thumb_end_l -> thumb_l is not a bone; use the matching _03 bone
    m = re.match(r"(thumb|index|middle|ring|pinky)_l?r?(?:_)?(l|r)$", t)
    for f in FINGERS:
        for s in ("l", "r"):
            if t in (f"{f}_{s}", f"{f}_end_{s}"):
                return f"{f}_03_{s}"
    if t.startswith("foot_end"):
        return "foot_" + t[-1]
    if t.startswith("head_end"):
        return "head"
    if t.startswith("jaw_end") or t.startswith("eye_end") or t.startswith("eyelid_end"):
        return "head"
    raise RuntimeError(f"no fold target for {core} -> {t}")


groups = {vg.index: vg for vg in mesh.vertex_groups}
by_core = {core_of(vg.name): vg for vg in mesh.vertex_groups}
weighted = sorted(by_core)
report["weightedGroupsBefore"] = len(weighted)
moves = []
for v in mesh.data.vertices:
    for g in v.groups:
        core = core_of(groups[g.group].name)
        if core in fold:
            moves.append((v.index, fold_target(core), g.weight))
for index, target, weight in moves:
    mesh.vertex_groups[bones[target]].add([index], weight, "ADD")
for core in list(by_core):
    if core in fold or core == "root":
        mesh.vertex_groups.remove(mesh.vertex_groups[bones[core]])
select_only(mesh)
bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)
report["foldedWeightEntries"] = len(moves)

# Capture end-bone heads for tails before deleting them.
tail_ref = {}
for s in ("l", "r"):
    tail_ref[f"foot_end_{s}"] = head_world(f"foot_end_{s}")
    for f in FINGERS:
        tail_ref[f"{f}_end_{s}"] = head_world(f"{f}_end_{s}")
tail_ref["head_end"] = head_world("head_end")

select_only(arm)
bpy.ops.object.mode_set(mode="EDIT")
eb = arm.data.edit_bones
for core in list(fold) + ["root"]:
    if bones[core] in eb:
        eb.remove(eb[bones[core]])
hips_bone = eb[bones["hip"]]
hips_bone.parent = None

inv = arm.matrix_world.inverted()  # identity after apply, kept for clarity
for b in eb:
    b.use_connect = False


def set_tail(core, point):
    eb[bones[core]].tail = inv @ point


def child_head(child_core):
    return Vector(eb[bones[child_core]].head)


chain_child = {"hip": "spine_01", "spine_01": "spine_02", "spine_02": "spine_03", "spine_03": "neck",
               "neck": "head"}
for s in ("l", "r"):
    chain_child.update({f"shoulder_{s}": f"upperarm_{s}", f"upperarm_{s}": f"lowerarm_{s}",
                        f"lowerarm_{s}": f"hand_{s}", f"hand_{s}": f"middle_01_{s}",
                        f"upperleg_{s}": f"lowerleg_{s}", f"lowerleg_{s}": f"foot_{s}",
                        f"foot_{s}": f"ball_{s}"})
    for f in FINGERS:
        chain_child[f"{f}_01_{s}"] = f"{f}_02_{s}"
        chain_child[f"{f}_02_{s}"] = f"{f}_03_{s}"
for parent_core, child_core in chain_child.items():
    set_tail(parent_core, child_head(child_core))
set_tail("head", tail_ref["head_end"])
for s in ("l", "r"):
    set_tail(f"ball_{s}", tail_ref[f"foot_end_{s}"])
    for f in FINGERS:
        set_tail(f"{f}_03_{s}", tail_ref[f"{f}_end_{s}"])

# --- 3. roll alignment (Mixamo frame convention) ----------------------------
DOWN, UP, FORWARD = Vector((0, 0, -1)), Vector((0, 0, 1)), Vector((0, -1, 0))
for core in ("hip", "spine_01", "spine_02", "spine_03", "neck", "head"):
    eb[bones[core]].align_roll(FORWARD)
for s in ("l", "r"):
    for core in (f"shoulder_{s}", f"upperarm_{s}", f"lowerarm_{s}", f"hand_{s}"):
        eb[bones[core]].align_roll(DOWN)
    for core in (f"upperleg_{s}", f"lowerleg_{s}"):
        eb[bones[core]].align_roll(FORWARD)
    for core in (f"foot_{s}", f"ball_{s}"):
        eb[bones[core]].align_roll(UP)
    # Fingers: same recipe as mpfb-proof.py (palm normal, thumb quarter turn).
    handedness = 1 if s == "l" else -1
    forward = Vector(eb[bones[f"middle_01_{s}"]].head) - Vector(eb[bones[f"hand_{s}"]].head)
    across = Vector(eb[bones[f"index_01_{s}"]].head) - Vector(eb[bones[f"pinky_01_{s}"]].head)
    palm_normal = forward.cross(across).normalized() * handedness
    report[f"palmNormal_{s}"] = [round(c, 3) for c in palm_normal]
    for f in FINGERS:
        for j in (1, 2, 3):
            bone = eb[bones[f"{f}_0{j}_{s}"]]
            bone.align_roll(palm_normal)
            if f == "thumb":
                bone.roll += handedness * math.pi / 2
bpy.ops.object.mode_set(mode="OBJECT")

# Rename bones, then vertex groups (Blender may already have renamed them).
name_map = {bones[core]: f"mixamorig:{new}" for core, new in mixamo.items()}
for old, new in name_map.items():
    arm.data.bones[old].name = new
for vg in mesh.vertex_groups:
    if vg.name in name_map:
        vg.name = name_map[vg.name]
leftover = [vg.name for vg in mesh.vertex_groups if not vg.name.startswith("mixamorig:")]
assert not leftover, f"unmapped vertex groups: {leftover}"
assert len(arm.data.bones) == 52, len(arm.data.bones)
report["boneMap"] = {core: f"mixamorig:{new}" for core, new in mixamo.items()}
report["exportedBoneCount"] = len(arm.data.bones)
report["fingerBonesPerHand"] = {s: sum(1 for b in arm.data.bones if b.name.startswith(f"mixamorig:{S}Hand") and re.search(r"\d$", b.name))
                                for s, S in (("left", "Left"), ("right", "Right"))}

# --- 4. material -----------------------------------------------------------
def find_texture(suffix):
    hits = sorted(args.textures.glob(f"*_{suffix}.jpg")) + sorted(args.textures.glob(f"*_{suffix}.png"))
    assert len(hits) == 1, f"expected one *_{suffix} in {args.textures}, found {hits}"
    return hits[0]


def load_scaled(path, colorspace):
    image = bpy.data.images.load(str(path), check_existing=False)
    report.setdefault("sourceTextures", {})[path.name] = list(image.size)
    # Colour space first: changing it afterwards reloads the full-size file.
    image.colorspace_settings.name = colorspace
    image.scale(args.texture_size, args.texture_size)
    image.name = path.stem
    return image


size = args.texture_size
diffuse = load_scaled(find_texture("dif"), "sRGB")
normal = load_scaled(find_texture("norm"), "Non-Color")
gloss = load_scaled(find_texture("gloss"), "Non-Color")
px = np.empty(size * size * 4, dtype=np.float32)
gloss.pixels.foreach_get(px)
packed = np.ones_like(px)
packed[0::4] = 1.0                    # R: occlusion slot, unused
packed[1::4] = 1.0 - px[0::4]         # G: roughness = 1 - gloss
packed[2::4] = 0.0                    # B: metallic 0
packed[3::4] = 1.0
roughness = bpy.data.images.new("metallic_roughness", size, size, alpha=False)
roughness.colorspace_settings.name = "Non-Color"
roughness.pixels.foreach_set(packed)
roughness.update()
report["roughnessMeanAfterInvert"] = round(float(packed[1::4].mean()), 3)

material = bpy.data.materials.new(f"{args.name}_mat")
material.use_nodes = True
tree = material.node_tree
tree.nodes.clear()
out = tree.nodes.new("ShaderNodeOutputMaterial")
bsdf = tree.nodes.new("ShaderNodeBsdfPrincipled")
tree.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
tex_d = tree.nodes.new("ShaderNodeTexImage"); tex_d.image = diffuse
tex_n = tree.nodes.new("ShaderNodeTexImage"); tex_n.image = normal
tex_r = tree.nodes.new("ShaderNodeTexImage"); tex_r.image = roughness
nmap = tree.nodes.new("ShaderNodeNormalMap")
sep = tree.nodes.new("ShaderNodeSeparateColor")
tree.links.new(tex_d.outputs["Color"], bsdf.inputs["Base Color"])
tree.links.new(tex_n.outputs["Color"], nmap.inputs["Color"])
tree.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
tree.links.new(tex_r.outputs["Color"], sep.inputs["Color"])
tree.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
bsdf.inputs["Metallic"].default_value = 0.0
bsdf.inputs["Specular IOR Level"].default_value = 0.5
mesh.data.materials.clear()
mesh.data.materials.append(material)
mesh.name = f"{args.name}_body"
arm.name = f"{args.name}_armature"
arm.data.name = f"{args.name}_armature"

# --- 4b. the skin must sit on its skeleton ----------------------------------
# A finger is about 2 cm thick, so skin that has drifted from the bones shows
# here first: the skin a finger bone owns must centre on that bone.
def skin_fit_mm():
    names = {vg.index: vg.name for vg in mesh.vertex_groups}
    sums = {}
    for v in mesh.data.vertices:
        if not v.groups:
            continue
        top = max(v.groups, key=lambda g: g.weight)
        total, count = sums.get(names[top.group], (Vector((0, 0, 0)), 0))
        sums[names[top.group]] = (total + v.co, count + 1)
    fit = {}
    for name, (total, count) in sums.items():
        if not re.search(r"Hand(Index|Middle|Ring|Pinky)[12]$", name) or count < 8:
            continue
        bone = arm.data.bones[name]
        centre = total / count
        a, ab = bone.head_local, bone.tail_local - bone.head_local
        t = max(0.0, min(1.0, (centre - a).dot(ab) / ab.length_squared))
        fit[name] = round(((a + ab * t) - centre).length * 1000, 1)
    return fit


finger_fit = skin_fit_mm()
assert len(finger_fit) >= 12, f"too few finger bones own skin: {sorted(finger_fit)}"
report["skinFitWorstMm"] = max(finger_fit.values())
assert report["skinFitWorstMm"] < 15, f"skin sits off its skeleton (mm from each finger bone): {finger_fit}"

# --- 5. export ---------------------------------------------------------------
select_only(arm, mesh)
bpy.context.view_layer.objects.active = arm
mesh.select_set(True)
for polygon in mesh.data.polygons:
    polygon.use_smooth = True
options = dict(
    filepath=str(args.output), export_format="GLB", use_selection=True, export_yup=True,
    export_apply=False, export_animations=False, export_skins=True, export_morph=False,
    export_image_format="JPEG", export_jpeg_quality=90, export_normals=True,
    export_texcoords=True, export_materials="EXPORT", export_extras=False,
)
known = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
dropped = sorted(k for k in options if k not in known)
report["exportOptionsDropped"] = dropped
bpy.ops.export_scene.gltf(**{k: v for k, v in options.items() if k in known})
report["triangles"] = sum(len(p.vertices) - 2 for p in mesh.data.polygons)
report["vertices"] = len(mesh.data.vertices)
report["outputBytes"] = args.output.stat().st_size
if args.report:
    args.report.write_text(json.dumps(report, indent=2))
print("RENDERPEOPLE_TO_TKA_COMPLETE", args.output, report["outputBytes"], "bytes")
