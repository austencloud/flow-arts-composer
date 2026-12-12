"""UE 5.9 Python: make a MetaHuman Character, export its combined body mesh, write GLBs.

Run through metahuman-export.ps1 (UnrealEditor-Cmd -ExecutePythonScript, editor mode; the
geometry export syncs the Content Browser, which needs the Slate application that
-run=pythonscript never creates). The script quits the editor when it finishes.
Settings come from environment variables so the commandlet line stays simple:

  MH_OUT_DIR       folder for GLBs and the JSON report (required)
  MH_NAME          character asset name (default HuntMH)
  MH_TEXTURES      "1" to request cloud texture synthesis (needs Epic sign-in)
  MH_RIG           "1" to request cloud auto-rigging, joints only (needs Epic sign-in)
  MH_LODS          comma list of LODs to export as GLB (default 0,1,2,3)

The geometry export needs neither rig nor textures (MetaHumanCharacterEditorExportTools.cpp,
GeometryExportTool::CanExport checks only a valid character, a path and one mesh flag), so
the default run never touches Epic's cloud. Without the optional "MetaHuman Creator Core
Data" install the character is the default archetype: no presets, no grooms, no outfits.
"""
import json
import os
import time
import traceback

import unreal

OUT_DIR = os.environ["MH_OUT_DIR"]
NAME = os.environ.get("MH_NAME", "HuntMH")
WANT_TEXTURES = os.environ.get("MH_TEXTURES") == "1"
WANT_RIG = os.environ.get("MH_RIG") == "1"
LODS = [int(x) for x in os.environ.get("MH_LODS", "1,2,3,4").split(",") if x.strip()]
PKG = "/Game/AvatarHunt"
EXPORT_PKG = PKG + "/Export"

report = {"name": NAME, "steps": [], "glbs": [], "errors": []}
os.makedirs(OUT_DIR, exist_ok=True)


def step(label, **data):
    entry = {"step": label, "t": round(time.time(), 1), **data}
    report["steps"].append(entry)
    unreal.log("AVATAR-HUNT " + json.dumps(entry))


def save_report():
    with open(os.path.join(OUT_DIR, "ue-report.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2)


def load_or_create_character():
    path = f"{PKG}/{NAME}.{NAME}"
    character = unreal.load_asset(path)
    if character:
        step("loaded-existing-character", path=path)
        return character
    tools = unreal.AssetToolsHelpers.get_asset_tools()
    character = tools.create_asset(
        asset_name=NAME,
        package_path=PKG,
        asset_class=unreal.MetaHumanCharacter,
        factory=unreal.new_object(type=unreal.MetaHumanCharacterFactoryNew),
    )
    if not character:
        raise RuntimeError("create_asset returned None for MetaHumanCharacter")
    step("created-character", path=path)
    return character


def export_glb(mesh, lod):
    options = unreal.GLTFExportOptions()
    options.set_editor_property("default_level_of_detail", lod)
    options.set_editor_property("export_vertex_skin_weights", True)
    options.set_editor_property("export_morph_targets", False)
    options.set_editor_property("export_animation_sequences", False)
    options.set_editor_property("export_level_sequences", False)
    options.set_editor_property("make_skinned_meshes_root", True)
    options.set_editor_property("use_mesh_quantization", False)
    options.set_editor_property("export_vertex_colors", False)
    options.set_editor_property("texture_image_format", unreal.GLTFTextureImageFormat.PNG)
    # Material baking goes through MeshMergeUtilities and asserts on the clay full-body mesh
    # (Array.h index check, run 2). Geometry and skin weights are all the bake-off needs.
    options.set_editor_property("bake_material_inputs", unreal.GLTFMaterialBakeMode.DISABLED)
    path = os.path.join(OUT_DIR, f"{NAME}_FullBody_LOD{lod}.glb")
    ok = unreal.GLTFExporter.export_to_gltf(mesh, path, options, set())  # out-param messages come back in a tuple
    messages = None
    if isinstance(ok, tuple):
        ok, messages = ok[0], ok[1]
    info = {"lod": lod, "path": path, "ok": bool(ok)}
    try:
        info["warnings"] = [str(m) for m in messages.warnings][:20]
        info["errors"] = [str(m) for m in messages.errors][:20]
    except Exception:
        pass
    if os.path.exists(path):
        info["bytes"] = os.path.getsize(path)
    report["glbs"].append(info)
    step("glb", **info)


def export_fbx(mesh):
    path = os.path.join(OUT_DIR, f"{NAME}_FullBody.fbx")
    options = unreal.FbxExportOption()
    options.set_editor_property("level_of_detail", True)
    options.set_editor_property("export_morph_targets", False)
    options.set_editor_property("collision", False)
    options.set_editor_property("vertex_color", False)
    task = unreal.AssetExportTask()
    task.set_editor_property("object", mesh)
    task.set_editor_property("filename", path)
    task.set_editor_property("exporter", unreal.SkeletalMeshExporterFBX())
    task.set_editor_property("options", options)
    task.set_editor_property("automated", True)
    task.set_editor_property("prompt", False)
    task.set_editor_property("replace_identical", True)
    ok = unreal.Exporter.run_asset_export_task(task)
    info = {"path": path, "ok": bool(ok), "bytes": os.path.getsize(path) if os.path.exists(path) else None}
    report["fbx"] = info
    step("fbx", **info)


def main():
    subsystem = unreal.get_editor_subsystem(unreal.MetaHumanCharacterEditorSubsystem)
    if subsystem is None:
        raise RuntimeError("MetaHumanCharacterEditorSubsystem unavailable (plugin not loaded?)")
    character = load_or_create_character()
    if not subsystem.try_add_object_to_edit(character):
        raise RuntimeError("try_add_object_to_edit failed")
    step("editing")
    try:
        if WANT_RIG:
            params = unreal.MetaHumanCharacterAutoRiggingRequestParams()
            params.blocking = True
            params.report_progress = False
            params.rig_type = unreal.MetaHumanRigType.JOINTS_ONLY
            step("auto-rig-request")
            subsystem.request_auto_rigging(character, params)
            step("auto-rig-returned", state=str(subsystem.get_rigging_state(character))
                 if hasattr(subsystem, "get_rigging_state") else "n/a")
        if WANT_TEXTURES:
            params = unreal.MetaHumanCharacterTextureRequestParams()
            params.blocking = True
            params.report_progress = False
            step("texture-request")
            subsystem.request_texture_sources(character, params)
            step("texture-returned",
                 has_high_res=bool(character.has_high_resolution_textures())
                 if hasattr(character, "has_high_resolution_textures") else "n/a")

        geo = unreal.MetaHumanGeometryExportParams()
        geo.project_path = EXPORT_PKG
        geo.head_skeletal_mesh = False
        geo.body_skeletal_mesh = False
        geo.full_body_skeletal_mesh = True
        geo.overwrite_existing_assets = True
        unreal.MetaHumanCharacterExportBlueprintLibrary.export_geometry(character, geo)
        step("geometry-exported")

        mesh_path = f"{EXPORT_PKG}/{NAME}_FullBody.{NAME}_FullBody"
        mesh = unreal.load_asset(mesh_path)
        if not mesh:
            raise RuntimeError(f"no full-body mesh at {mesh_path}")
        lod_count = mesh.get_lod_num() if hasattr(mesh, "get_lod_num") else None
        skeleton = mesh.get_editor_property("skeleton")
        step("full-body-mesh", path=mesh_path, lods=lod_count,
             skeleton=skeleton.get_path_name() if skeleton else None)
        unreal.EditorAssetLibrary.save_loaded_asset(mesh, False)

        for lod in LODS:
            if lod_count is not None and lod >= lod_count:
                continue
            export_glb(mesh, lod)
        # The glTF exporter writes wrong joint indices for part of the combined mesh (head
        # vertices skinned to foot_r, run 3), so also write FBX with every LOD, which keeps
        # UE's own skin weights. metahuman-to-tka.py reads either.
        export_fbx(mesh)
    finally:
        if subsystem.is_object_added_for_editing(character):
            subsystem.remove_object_to_edit(character)


try:
    main()
    report["ok"] = True
except Exception as exc:  # report every failure, the runner reads the JSON
    report["ok"] = False
    report["errors"].append(f"{type(exc).__name__}: {exc}")
    report["traceback"] = traceback.format_exc()
    unreal.log_error("AVATAR-HUNT FAILED " + str(exc))
finally:
    save_report()
    unreal.log("AVATAR-HUNT DONE")
    unreal.SystemLibrary.quit_editor()
