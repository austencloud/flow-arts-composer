"""Convert one Microsoft Rocketbox adult FBX into a TKA evaluation GLB.

Run (Blender 5, headless; paths are arguments, nothing is read from the cwd):

  "C:/Program Files/Blender Foundation/Blender 5.0/blender.exe" --factory-startup \
    --background --python-exit-code 1 --python scripts/avatar-hunt/rocketbox-to-tka.py -- \
    --fbx <Export/Female_Adult_01.fbx> --textures <Textures folder with *.tga> \
    --output <out.glb> [--report <out.json>] [--texture-size 1024] [--name female-adult-01]

Structure and roll logic follow scripts/avatar-hunt/renderpeople-to-tka.py; the
source rig differs (3ds Max Biped, A-pose, facial bones, clavicles and thighs
hung off other parents), so the early steps are Rocketbox specific.

  1. Imports the FBX (hipoly mesh only, no clip), bakes the 0.01 / 90 degree
     object transforms into metres, Z-up, character facing -Y (glTF +Z after
     export). Grounds the feet at Z=0 and centres the hips.
  2. Folds the 28 facial bones into Head (they are unanimated followers), caps
     skin influences at 4, deletes them, reparents the thighs under Hips and the
     clavicles under Spine2 (joint positions unchanged), sets every tail to its
     child joint, and fails unless 15 finger bones per hand are present.
  3. Poses the A-pose arms into a T-pose (every arm, forearm and hand segment
     horizontal, palms down), bakes the deformation into the mesh and applies
     the pose as the rest pose. Angles before and after go in the report.
  4. Renames to Mixamo canonical names (`mixamorig:Hips` ...) and re-orients bone
     rolls to the Mixamo frame convention (Y along the bone, Z world down for
     arms and hands, forward for spine and legs, up for feet). Finger rolls follow
     mpfb-proof.py: local +Z into the palm, thumb a further quarter turn, so
     positive local X flexes toward the grip.
  5. Rebuilds materials: body and head from colour, normal and specular (F0
     style grey turned into a roughness channel, metallic 0), hair cards and
     lashes from the opacity sheet as alpha blended, double sided. Exports binary
     glTF, Y-up, no animation, no Draco, no morph targets.

Rocketbox is MIT licensed (Microsoft). The source files stay outside the
repository; this script carries none of its data.
"""

import argparse
import json
import math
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
parser.add_argument("--texture-size", type=int, default=1024)
parser.add_argument("--name", default="rocketbox")
args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
args.output.parent.mkdir(parents=True, exist_ok=True)

report = {"source": args.fbx.name, "blender": bpy.app.version_string}


def finish(code=0):
    if args.report:
        args.report.write_text(json.dumps(report, indent=2))
    if code:
        print("ROCKETBOX_TO_TKA_FAILED", report.get("failure"))
        sys.exit(code)


# --- 1. import, bake object transforms, orient, ground ---------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=str(args.fbx), use_anim=False)
bpy.context.view_layer.update()
arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
meshes = [o for o in bpy.data.objects if o.type == "MESH"]
assert len(meshes) == 1, f"expected one mesh, found {[m.name for m in meshes]}"
mesh = meshes[0]
report["meshObjectName"] = mesh.name
report["boneListFull"] = [
    {"name": b.name, "parent": b.parent.name if b.parent else None} for b in arm.data.bones
]
report["sourceBoneCount"] = len(arm.data.bones)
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
mesh.parent = arm
mesh.matrix_parent_inverse = Matrix.Identity(4)
assert any(m.type == "ARMATURE" and m.object == arm for m in mesh.modifiers)
bones = arm.data.bones


def head_world(name):
    return arm.matrix_world @ bones[name].head_local


# Mixamo canonical map. Rocketbox Biped: Finger0..4 = thumb..pinky, joint suffix
# none / 1 / 2 = joint 1 / 2 / 3 (Finger0 -> Finger01 -> Finger02, Finger1 -> Finger11 ...).
FINGERS = ["Thumb", "Index", "Middle", "Ring", "Pinky"]
mixamo = {"Bip01 Pelvis": "Hips", "Bip01 Spine": "Spine", "Bip01 Spine1": "Spine1",
          "Bip01 Spine2": "Spine2", "Bip01 Neck": "Neck", "Bip01 Head": "Head"}
for s, S in (("L", "Left"), ("R", "Right")):
    mixamo.update({f"Bip01 {s} Clavicle": f"{S}Shoulder", f"Bip01 {s} UpperArm": f"{S}Arm",
                   f"Bip01 {s} Forearm": f"{S}ForeArm", f"Bip01 {s} Hand": f"{S}Hand",
                   f"Bip01 {s} Thigh": f"{S}UpLeg", f"Bip01 {s} Calf": f"{S}Leg",
                   f"Bip01 {s} Foot": f"{S}Foot", f"Bip01 {s} Toe0": f"{S}ToeBase"})
    for i, f in enumerate(FINGERS):
        names = (f"Bip01 {s} Finger{i}", f"Bip01 {s} Finger{i}1", f"Bip01 {s} Finger{i}2")
        for j, n in enumerate(names, start=1):
            mixamo[n] = f"{S}Hand{f}{j}"
assert len(mixamo) == 52, len(mixamo)
missing = [n for n in mixamo if n not in bones]
if missing:
    report["failure"] = f"source rig lacks {missing}"
    finish(1)
facial = [b.name for b in bones if b.name not in mixamo]
report["foldedFacialBones"] = facial
report["foldedFacialCount"] = len(facial)
report["fingerBonesFound"] = {
    s: sum(1 for n in mixamo if n.startswith(f"Bip01 {s} Finger")) for s in ("L", "R")}
if report["fingerBonesFound"] != {"L": 15, "R": 15}:
    report["failure"] = f"finger bone count {report['fingerBonesFound']} is not 15 per hand"
    finish(1)

# Facing: toes must lie toward -Y (glTF +Z after the Y-up conversion).
toe_dir = head_world("Bip01 L Toe0").y - head_world("Bip01 L Foot").y
report["facingBefore"] = "-Y" if toe_dir < 0 else "+Y"
if toe_dir > 0:
    for obj in (arm, mesh):
        obj.rotation_euler.z += math.pi
        select_only(obj)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    bpy.context.view_layer.update()
world_verts = [mesh.matrix_world @ v.co for v in mesh.data.vertices]
min_z = min(v.z for v in world_verts)
hips = head_world("Bip01 Pelvis")
shift = Vector((-hips.x, -hips.y, -min_z))
for obj in (arm, mesh):
    obj.location += shift
apply_all(arm, mesh)
mesh.parent = arm
mesh.matrix_parent_inverse = Matrix.Identity(4)
bpy.context.view_layer.update()
world_verts = [mesh.matrix_world @ v.co for v in mesh.data.vertices]
head_top_z = max(v.z for v in world_verts)
report["bodyHeightMetres"] = round(head_top_z - min(v.z for v in world_verts), 4)
report["unitsAfterApply"] = "metres, Z-up, facing -Y"


def arm_angle(side):
    v = head_world(f"Bip01 {side} Hand") - head_world(f"Bip01 {side} UpperArm")
    return round(math.degrees(math.atan2(-v.z, math.hypot(v.x, v.y))), 2)


report["armAngleBelowHorizontalDeg_before"] = {"L": arm_angle("L"), "R": arm_angle("R")}
# Finger identity check from geometry (recorded, not asserted).
for s in ("L", "R"):
    hand = head_world(f"Bip01 {s} Hand")
    report[f"fingerBaseDistFromHand_{s}"] = {
        FINGERS[i]: round((head_world(f"Bip01 {s} Finger{i}") - hand).length, 4) for i in range(5)}
    report[f"fingerBaseDistFromThumb_{s}"] = {
        FINGERS[i]: round((head_world(f"Bip01 {s} Finger{i}") - head_world(f"Bip01 {s} Finger0")).length, 4)
        for i in range(1, 5)}

# --- 2. fold facial weights, cap influences, rebuild hierarchy ---------------
groups = {vg.index: vg.name for vg in mesh.vertex_groups}
head_vg = mesh.vertex_groups["Bip01 Head"]
moves = []
for v in mesh.data.vertices:
    for g in v.groups:
        if groups[g.group] not in mixamo:
            moves.append((v.index, g.weight))
for index, weight in moves:
    head_vg.add([index], weight, "ADD")
for name in facial:
    if name in mesh.vertex_groups:
        mesh.vertex_groups.remove(mesh.vertex_groups[name])
select_only(mesh)
bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)
report["foldedWeightEntries"] = len(moves)

chain_child = {"Bip01 Pelvis": "Bip01 Spine", "Bip01 Spine": "Bip01 Spine1", "Bip01 Spine1": "Bip01 Spine2",
               "Bip01 Spine2": "Bip01 Neck", "Bip01 Neck": "Bip01 Head"}
for s in ("L", "R"):
    chain_child.update({f"Bip01 {s} Clavicle": f"Bip01 {s} UpperArm", f"Bip01 {s} UpperArm": f"Bip01 {s} Forearm",
                        f"Bip01 {s} Forearm": f"Bip01 {s} Hand", f"Bip01 {s} Hand": f"Bip01 {s} Finger2",
                        f"Bip01 {s} Thigh": f"Bip01 {s} Calf", f"Bip01 {s} Calf": f"Bip01 {s} Foot",
                        f"Bip01 {s} Foot": f"Bip01 {s} Toe0"})
    for i in range(5):
        chain_child[f"Bip01 {s} Finger{i}"] = f"Bip01 {s} Finger{i}1"
        chain_child[f"Bip01 {s} Finger{i}1"] = f"Bip01 {s} Finger{i}2"

select_only(arm)
bpy.ops.object.mode_set(mode="EDIT")
eb = arm.data.edit_bones
tips = {}
for s in ("L", "R"):
    for i in range(5):
        last, prev = Vector(eb[f"Bip01 {s} Finger{i}2"].head), Vector(eb[f"Bip01 {s} Finger{i}1"].head)
        tips[f"Bip01 {s} Finger{i}2"] = last + (last - prev) * 0.8
    toe, foot = Vector(eb[f"Bip01 {s} Toe0"].head), Vector(eb[f"Bip01 {s} Foot"].head)
    tips[f"Bip01 {s} Toe0"] = toe + (toe - foot).normalized() * 0.07
neck_h, head_h = Vector(eb["Bip01 Neck"].head), Vector(eb["Bip01 Head"].head)
tips["Bip01 Head"] = head_h + (head_h - neck_h).normalized() * max(head_top_z - head_h.z, 0.1)
report["parentsBefore"] = {n: (eb[n].parent.name if eb[n].parent else None) for n in mixamo}
for name in facial:
    eb.remove(eb[name])
for b in eb:
    b.use_connect = False
eb["Bip01 Pelvis"].parent = None
for s in ("L", "R"):
    eb[f"Bip01 {s} Thigh"].parent = eb["Bip01 Pelvis"]
    eb[f"Bip01 {s} Clavicle"].parent = eb["Bip01 Spine2"]
for parent, child in chain_child.items():
    eb[parent].tail = Vector(eb[child].head)
for name, tip in tips.items():
    eb[name].tail = tip
report["parentsAfter"] = {n: (eb[n].parent.name if eb[n].parent else None) for n in mixamo}
bpy.ops.object.mode_set(mode="OBJECT")

# --- 3. A-pose to T-pose, baked as rest --------------------------------------
select_only(arm)
bpy.ops.object.mode_set(mode="POSE")
pose = arm.pose.bones


def rotate_about_head(pb, rotation):
    bpy.context.view_layer.update()
    head = Vector(pb.head)
    pb.matrix = Matrix.Translation(head) @ rotation.to_4x4() @ Matrix.Translation(-head) @ pb.matrix
    bpy.context.view_layer.update()


def aim(pb, target):
    bpy.context.view_layer.update()
    current = (Vector(pb.tail) - Vector(pb.head)).normalized()
    rotate_about_head(pb, current.rotation_difference(target.normalized()).to_matrix())


for s in ("L", "R"):
    outward = 1.0 if head_world(f"Bip01 {s} Hand").x > head_world("Bip01 Pelvis").x else -1.0
    target = Vector((outward, 0.0, 0.0))
    for core in ("UpperArm", "Forearm", "Hand"):
        aim(pose[f"Bip01 {s} {core}"], target)
    # Palm down: twist the hand about the (now horizontal) arm axis.
    bpy.context.view_layer.update()
    forward = Vector(pose[f"Bip01 {s} Finger2"].head) - Vector(pose[f"Bip01 {s} Hand"].head)
    across = Vector(pose[f"Bip01 {s} Finger1"].head) - Vector(pose[f"Bip01 {s} Finger4"].head)
    handed = 1 if s == "L" else -1
    n = forward.cross(across).normalized() * handed
    report[f"palmNormalAfterAim_{s}"] = [round(c, 3) for c in n]
    twist = math.atan2(-n.y, -n.z)
    report[f"handTwistAppliedDeg_{s}"] = round(math.degrees(twist), 2)
    rotate_about_head(pose[f"Bip01 {s} Hand"], Matrix.Rotation(twist, 3, "X"))
bpy.ops.object.mode_set(mode="OBJECT")
select_only(mesh)
bpy.ops.object.modifier_apply(modifier=next(m.name for m in mesh.modifiers if m.type == "ARMATURE"))
select_only(arm)
bpy.ops.object.mode_set(mode="POSE")
bpy.ops.pose.armature_apply()
bpy.ops.object.mode_set(mode="OBJECT")
modifier = mesh.modifiers.new("Armature", "ARMATURE")
modifier.object = arm
bpy.context.view_layer.update()
report["armAngleBelowHorizontalDeg_after"] = {"L": arm_angle("L"), "R": arm_angle("R")}
world_verts = [mesh.matrix_world @ v.co for v in mesh.data.vertices]
xs = [v.x for v in world_verts]
report["bboxAfterPose"] = {"spanXMetres": round(max(xs) - min(xs), 4),
                           "heightMetres": round(max(v.z for v in world_verts) - min(v.z for v in world_verts), 4)}

# --- 4. roll alignment (Mixamo frame convention) ----------------------------
select_only(arm)
bpy.ops.object.mode_set(mode="EDIT")
eb = arm.data.edit_bones
DOWN, UP, FORWARD = Vector((0, 0, -1)), Vector((0, 0, 1)), Vector((0, -1, 0))
for core in ("Pelvis", "Spine", "Spine1", "Spine2", "Neck", "Head"):
    eb[f"Bip01 {core}"].align_roll(FORWARD)
for s in ("L", "R"):
    for core in ("Clavicle", "UpperArm", "Forearm", "Hand"):
        eb[f"Bip01 {s} {core}"].align_roll(DOWN)
    for core in ("Thigh", "Calf"):
        eb[f"Bip01 {s} {core}"].align_roll(FORWARD)
    for core in ("Foot", "Toe0"):
        eb[f"Bip01 {s} {core}"].align_roll(UP)
    handedness = 1 if s == "L" else -1
    forward = Vector(eb[f"Bip01 {s} Finger2"].head) - Vector(eb[f"Bip01 {s} Hand"].head)
    across = Vector(eb[f"Bip01 {s} Finger1"].head) - Vector(eb[f"Bip01 {s} Finger4"].head)
    palm_normal = forward.cross(across).normalized() * handedness
    report[f"palmNormal_{s}"] = [round(c, 3) for c in palm_normal]
    for i in range(5):
        for suffix in ("", "1", "2"):
            bone = eb[f"Bip01 {s} Finger{i}{suffix}"]
            bone.align_roll(palm_normal)
            if i == 0:
                bone.roll += handedness * math.pi / 2
bpy.ops.object.mode_set(mode="OBJECT")

name_map = {old: f"mixamorig:{new}" for old, new in mixamo.items()}
for old, new in name_map.items():
    arm.data.bones[old].name = new
for vg in mesh.vertex_groups:
    if vg.name in name_map:
        vg.name = name_map[vg.name]
leftover = [vg.name for vg in mesh.vertex_groups if not vg.name.startswith("mixamorig:")]
if leftover:
    report["failure"] = f"unmapped vertex groups: {leftover}"
    finish(1)
assert len(arm.data.bones) == 52, len(arm.data.bones)
report["boneMap"] = name_map
report["exportedBoneCount"] = len(arm.data.bones)
report["fingerBonesPerHand"] = {
    side.lower(): sum(1 for b in arm.data.bones
                      if b.name.startswith(f"mixamorig:{side}Hand") and b.name[-1] in "123")
    for side in ("Left", "Right")}
report["bodyBones"] = len(arm.data.bones) - sum(report["fingerBonesPerHand"].values())
report["maxInfluencesPerVertex"] = max(
    (sum(1 for g in v.groups if g.weight > 1e-6) for v in mesh.data.vertices), default=0)

# --- 5. materials -----------------------------------------------------------
size = args.texture_size


def find_texture(pattern):
    hits = sorted(args.textures.glob(pattern))
    return hits[0] if hits else None


def load_scaled(path, colorspace, alpha=False):
    image = bpy.data.images.load(str(path), check_existing=False)
    report.setdefault("sourceTextures", {})[path.name] = list(image.size)
    if alpha:
        image.alpha_mode = "CHANNEL_PACKED"
    image.pixels[0]  # force the file load before resizing
    image.scale(size, size)
    report.setdefault("scaledSizes", {})[path.name] = list(image.size)
    image.colorspace_settings.name = colorspace
    image.name = path.stem
    return image


def roughness_from_spec(spec_image, label):
    px = np.empty(len(spec_image.pixels), dtype=np.float32)
    side = int(math.sqrt(len(px) // 4))
    spec_image.pixels.foreach_get(px)
    spec = (px[0::4] + px[1::4] + px[2::4]) / 3.0
    rough = np.clip(0.65 - 1.5 * (spec - 0.04), 0.3, 0.9)
    packed = np.ones_like(px)
    packed[1::4] = rough
    packed[2::4] = 0.0
    image = bpy.data.images.new(f"{label}_metallic_roughness", side, side, alpha=False)
    image.colorspace_settings.name = "Non-Color"
    image.pixels.foreach_set(packed)
    image.update()
    report.setdefault("specularStats", {})[label] = {
        "specMean": round(float(spec.mean()), 4), "specMin": round(float(spec.min()), 4),
        "specMax": round(float(spec.max()), 4), "roughnessMean": round(float(rough.mean()), 3)}
    return image


def surface_material(label, color_path, normal_path, spec_path, alpha_blend=False):
    material = bpy.data.materials.new(f"{args.name}_{label}")
    material.use_nodes = True
    tree = material.node_tree
    tree.nodes.clear()
    out = tree.nodes.new("ShaderNodeOutputMaterial")
    bsdf = tree.nodes.new("ShaderNodeBsdfPrincipled")
    tree.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    tex_d = tree.nodes.new("ShaderNodeTexImage")
    tex_d.image = load_scaled(color_path, "sRGB", alpha=alpha_blend)
    tree.links.new(tex_d.outputs["Color"], bsdf.inputs["Base Color"])
    if normal_path:
        tex_n = tree.nodes.new("ShaderNodeTexImage")
        tex_n.image = load_scaled(normal_path, "Non-Color")
        nmap = tree.nodes.new("ShaderNodeNormalMap")
        tree.links.new(tex_n.outputs["Color"], nmap.inputs["Color"])
        tree.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    if spec_path:
        spec_image = load_scaled(spec_path, "Non-Color")
        tex_r = tree.nodes.new("ShaderNodeTexImage")
        tex_r.image = roughness_from_spec(spec_image, label)
        sep = tree.nodes.new("ShaderNodeSeparateColor")
        tree.links.new(tex_r.outputs["Color"], sep.inputs["Color"])
        tree.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    else:
        bsdf.inputs["Roughness"].default_value = 0.8
    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Specular IOR Level"].default_value = 0.5
    material.use_backface_culling = True
    if alpha_blend:
        tree.links.new(tex_d.outputs["Alpha"], bsdf.inputs["Alpha"])
        for attr, value in (("surface_render_method", "BLENDED"), ("blend_method", "BLEND")):
            try:
                setattr(material, attr, value)
            except (AttributeError, TypeError):
                pass
        material.use_backface_culling = False
    return material


slot_names = [m.name if m else "" for m in mesh.data.materials]
report["sourceMaterialSlots"] = slot_names
new_materials = []
for slot in slot_names:
    part = slot.split("_", 1)[1] if "_" in slot else slot
    if part in ("body", "head"):
        new_materials.append(surface_material(
            part, find_texture(f"*_{part}_color.tga"), find_texture(f"*_{part}_normal.tga"),
            find_texture(f"*_{part}_specular.tga")))
    elif part == "opacity":
        new_materials.append(surface_material(
            part, find_texture("*_opacity_color.tga"), None, None, alpha_blend=True))
    else:
        report["failure"] = f"unknown material slot {slot}"
        finish(1)
for index, material in enumerate(new_materials):
    mesh.data.materials[index] = material
mesh.name = f"{args.name}_body"
arm.name = f"{args.name}_armature"
arm.data.name = f"{args.name}_armature"

# --- 6. export ---------------------------------------------------------------
select_only(arm, mesh)
bpy.context.view_layer.objects.active = arm
mesh.select_set(True)
for polygon in mesh.data.polygons:
    polygon.use_smooth = True
options = dict(
    filepath=str(args.output), export_format="GLB", use_selection=True, export_yup=True,
    export_apply=False, export_animations=False, export_skins=True, export_morph=False,
    export_image_format="AUTO", export_normals=True, export_texcoords=True,
    export_materials="EXPORT", export_extras=False,
)
known = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
report["exportOptionsDropped"] = sorted(k for k in options if k not in known)
bpy.ops.export_scene.gltf(**{k: v for k, v in options.items() if k in known})
report["triangles"] = sum(len(p.vertices) - 2 for p in mesh.data.polygons)
report["vertices"] = len(mesh.data.vertices)
report["outputBytes"] = args.output.stat().st_size
finish(0)
print("ROCKETBOX_TO_TKA_COMPLETE", args.output, report["outputBytes"], "bytes")
