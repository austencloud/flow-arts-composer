"""Convert a Mixamo sitting FBX into the seated audience's glTF clip.

Run headless, reading the raw FBX from outside the repository:

    "C:/Program Files/Blender Foundation/Blender 5.0/blender.exe" -b --factory-startup \
      --python scripts/blender-convert-sitting-clip.py -- \
      --src <path/to/sitting-idle-b.fbx> --out static/animations/sitting-idle-b.glb

The import and export are the locomotion pack's (`static/animations/
locomotion-pack/convert.py`): Blender's FBX importer, then its glTF exporter
with the armature kept. The file therefore has the pack's layout: an
`Armature` node scaled 0.01 and turned a quarter about x, with `mixamorig:`
bones in centimetres under it. `sitting-clip.ts` folds that node into the
pelvis tracks when it remaps the clip onto a character.

Only what the remap reads is written: every bone's rotation and the pelvis
position. The other bones' positions and every scale are constant in a
Mixamo clip, so they are deleted before export. No mesh is written; the source
has none. The source file is only read.
"""

import argparse
import sys

import bpy


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--src", required=True)
    parser.add_argument("--out", required=True)
    return parser.parse_args(argv)


def action_fcurves(action):
    """Blender 5 keeps an action's curves in layered channel bags."""
    if hasattr(action, "fcurves"):
        return list(action.fcurves), action.fcurves.remove
    bags = [bag for layer in action.layers for strip in layer.strips for bag in strip.channelbags]
    curves = [(fc, bag) for bag in bags for fc in bag.fcurves]
    return [fc for fc, _ in curves], lambda fc: next(b for c, b in curves if c == fc).fcurves.remove(fc)


def main():
    args = parse_args()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=args.src)

    armatures = [o for o in bpy.data.objects if o.type == "ARMATURE"]
    if len(armatures) != 1:
        raise SystemExit(f"expected one armature, found {len(armatures)}")
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    for mesh in meshes:
        bpy.data.objects.remove(mesh, do_unlink=True)

    action = armatures[0].animation_data.action
    curves, remove = action_fcurves(action)
    dropped = 0
    for fc in curves:
        path = fc.data_path
        keep = path.endswith("rotation_quaternion") or (
            path.endswith("location") and 'Hips"]' in path
        )
        if not keep:
            remove(fc)
            dropped += 1
    print(f"kept {len(curves) - dropped} curves, dropped {dropped}")

    bpy.ops.export_scene.gltf(
        filepath=args.out,
        export_format="GLB",
        export_animations=True,
        export_skins=True,
        export_morph=False,
        export_materials="NONE",
        export_optimize_animation_size=True,
        export_optimize_animation_keep_anim_armature=False,
        # Frame 1 is the FBX file's time zero.
        export_anim_slide_to_zero=True,
    )
    print(f"wrote {args.out}")


main()
