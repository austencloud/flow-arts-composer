"""UE 5.9 Python: generate N varied, semi-realistic MetaHuman characters and export them.

Run through metahuman-random.ps1 (UnrealEditor-Cmd -ExecutePythonScript, editor mode; the
commandlet mode crashes in export_geometry, see metahuman-export.py). Arguments come from
the MH_RANDOM_ARGS_JSON environment variable (a JSON list, so Windows paths survive) or
from sys.argv:

  --count N --seed S --out <dir> [--cloud] [--dry-run]
  [--min-landmark-rms-mm 1.5] [--face-tolerance-mm 2.0] [--compare-window 3]
  [--jitter-mm 1.5] [--base dominant|fresh] [--max-attempts 5]

Per character, deterministic from (seed, index, attempt):
  1. Pick 2 to 4 Core Data presets of one body type and Dirichlet weights. The character
     starts as a duplicate of the heaviest preset (keeps its per-vertex detail) unless that
     preset has a fixed body, then as a fresh archetype.
  2. Face: weighted blend of the presets' face model coefficients
     (get/set_face_model_coefficients), then a smooth, mirror-symmetric landmark jitter
     (translate_face_landmarks + commit_face_state).
  3. Reject near-duplicates: landmark RMS distance to every earlier face, plus
     compare_face_state against the last few faces still open for edit.
  4. Body: Masculine/Feminine near the presets' own value, height from a normal range for
     the body type, fat and muscularity inside the middle of their ranges; hand and wrist
     constraints stay inactive so the staff grip keeps a normal hand. commit_body_state,
     then reset_neck_to_body when the MetaHumanGenerator plugin is loaded.
  5. Skin tone from a 12-tone table (bands weighted equally), eyes by tone, light makeup
     on some, eyelash type.
  6. Wardrobe (Core Data): hair, eyebrows, eyelashes, peach fuzz, beard or mustache for
     some masculine bodies, the default outfit; hair melanin and outfit colours through
     instance parameters.
  7. Optional --cloud: auto-rig, texture sources, build, export_materials (needs a stored
     Epic sign-in; nothing here signs in).
  8. Export: full-body skeletal mesh to FBX (metahuman-to-tka.py reads it), local skin
     base colour maps to PNG through a render target, and the batch manifest.json.

--dry-run needs no Core Data: it checks every API name, reports the preset and wardrobe
lists, and runs one archetype character through the face, body, skin, eyes, makeup,
preview assembly, geometry export, FBX and PNG paths. Without --dry-run the script
stops at once when Core Data is missing.

Call patterns follow Epic's tests in
Engine/Plugins/MetaHuman/MetaHumanCharacter/Content/Python/ (test_sculpt_character,
test_synthesize_textures, test_set_character_instance_params, test_cloud_requests,
test_character_assembly, test_export_tools).
"""
import argparse
import json
import math
import os
import random
import re
import sys
import time
import traceback

import unreal

# --------------------------------------------------------------------------- arguments

def parse_args():
    raw = os.environ.get("MH_RANDOM_ARGS_JSON")
    argv = json.loads(raw) if raw else sys.argv[1:]
    p = argparse.ArgumentParser(prog="metahuman-random.py")
    p.add_argument("--count", type=int, default=1)
    p.add_argument("--seed", type=int, default=1)
    p.add_argument("--out", required=True)
    p.add_argument("--cloud", action="store_true")
    p.add_argument("--dry-run", action="store_true")
    p.add_argument("--min-landmark-rms-mm", type=float, default=1.5)
    p.add_argument("--face-tolerance-mm", type=float, default=2.0)
    p.add_argument("--compare-window", type=int, default=3)
    p.add_argument("--jitter-mm", type=float, default=1.5)
    p.add_argument("--base", choices=["dominant", "fresh"], default="dominant")
    p.add_argument("--max-attempts", type=int, default=5)
    return p.parse_args(argv)


ARGS = parse_args()
OUT_DIR = os.path.abspath(ARGS.out)
os.makedirs(OUT_DIR, exist_ok=True)

PKG = "/Game/AvatarHunt"
BATCH_PKG = f"{PKG}/Random/S{ARGS.seed}" + ("_dry" if ARGS.dry_run else "")
EXPORT_PKG = f"{BATCH_PKG}/Export"
PRESET_COPY_PKG = f"{PKG}/Presets"
DUMP_MAT_PATH = f"{PKG}/Tools/M_AH_TexDump"
OPTIONAL = "/MetaHumanCharacter/Optional"
PRESETS_PATH = f"{OPTIONAL}/Presets"
GROOM_ROOT = f"{OPTIONAL}/Grooms/Bindings"
OUTFIT_ITEM = f"{OPTIONAL}/Clothing/WI_DefaultGarment"
# Slot name -> folder under Grooms/Bindings (test_set_character_grooms.py)
GROOM_SLOTS = {"Hair": "Hair", "Eyebrows": "Eyebrows", "Beard": "Beards",
               "Mustache": "Mustaches", "Eyelashes": "Eyelashes", "Peachfuzz": "Peachfuzz"}

report = {"args": vars(ARGS), "steps": [], "errors": [], "warnings": []}
manifest = {"seed": ARGS.seed, "count": ARGS.count, "cloud": ARGS.cloud, "dryRun": ARGS.dry_run,
            "engine": unreal.SystemLibrary.get_engine_version(), "characters": []}


def step(label, **data):
    entry = {"step": label, "t": round(time.time(), 1), **data}
    report["steps"].append(entry)
    unreal.log("AVATAR-HUNT " + json.dumps(entry, default=str)[:2000])
    save_json()


def warn(msg):
    report["warnings"].append(msg)
    unreal.log_warning("AVATAR-HUNT WARN " + msg)


def save_json():
    with open(os.path.join(OUT_DIR, "ue-report.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2, default=str)
    with open(os.path.join(OUT_DIR, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2, default=str)


# --------------------------------------------------------------------------- tables

# (name, lightness u, redness v) from metahuman-random-api.md 1d, in three bands so light,
# medium and dark skin come up equally often.
SKIN_BANDS = {
    "light": [("very pale cool", 0.06, 0.12), ("pale", 0.10, 0.45), ("light rosy", 0.18, 0.88),
              ("light warm", 0.18, 0.75)],
    "medium": [("medium neutral", 0.50, 0.45), ("olive", 0.50, 0.30), ("tan golden", 0.60, 0.65),
               ("medium-dark cool", 0.72, 0.12)],
    "dark": [("dark neutral", 0.85, 0.45), ("very dark warm", 0.93, 0.75), ("very dark cool", 0.93, 0.12),
             ("darkest reddish brown", 0.98, 0.88)],
}
# Iris (temperature u, brightness v). Light blue, dark brown, hazel and amber come from the
# API map; the others are interpolated guesses.
EYES = {"light blue": (0.10, 0.90), "grey blue": (0.20, 0.70), "green": (0.45, 0.60),
        "hazel": (0.70, 0.40), "amber": (0.80, 0.70), "brown": (0.85, 0.25), "dark brown": (0.90, 0.10)}
EYE_WEIGHTS = {
    "light": {"light blue": 25, "grey blue": 10, "green": 15, "hazel": 20, "brown": 30},
    "medium": {"hazel": 20, "amber": 10, "brown": 50, "dark brown": 20},
    "dark": {"brown": 40, "dark brown": 60},
}
SHIRTS = {"navy": "1f2a44", "black": "1a1a1a", "white": "e8e6e1", "heather grey": "8d8f91",
          "olive": "5b5f3a", "burgundy": "6b1f2a", "mustard": "c9a227", "teal": "1f6f78",
          "denim blue": "4a6a8f", "rust": "a2522b", "forest green": "2f4a34", "charcoal": "3a3d40"}
TROUSERS = {"black": "151515", "charcoal": "34373a", "navy": "1c2235", "khaki": "a8996f",
            "denim": "3d5170", "brown": "4a3626"}
LIP_COLOURS = {"rose": "a5585e", "nude": "a8786a", "berry": "7a2f45", "brick": "8e3b2f"}


def srgb_hex(h):
    def lin(c):
        c = c / 255.0
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = (int(h[i:i + 2], 16) for i in (0, 2, 4))
    return unreal.LinearColor(lin(r), lin(g), lin(b), 1.0)


def weighted(rng, table):
    names = sorted(table)
    total = sum(table[n] for n in names)
    x = rng.uniform(0, total)
    for n in names:
        x -= table[n]
        if x <= 0:
            return n
    return names[-1]


def clamp(x, lo, hi):
    return max(lo, min(hi, x))


# --------------------------------------------------------------------------- environment checks

def core_data_status():
    root = os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.engine_plugins_dir()),
                        "MetaHuman", "MetaHumanCharacter", "Content", "Optional")
    def has(sub, ext):
        d = os.path.join(root, sub)
        return any(n.lower().endswith(ext) for _, _, names in os.walk(d) for n in names)
    return {"path": root, "optional": os.path.isdir(root),
            "textureSynthesis": has("TextureSynthesis", ".ar"),
            "bodyTextures": has("BodyTextures", ".uasset")}


SUBSYSTEM_API = [
    "try_add_object_to_edit", "remove_object_to_edit", "is_object_added_for_editing",
    "get_face_model_coefficients", "set_face_model_coefficients", "get_face_landmarks",
    "translate_face_landmarks", "commit_face_state", "compare_face_state",
    "get_body_constraints", "set_body_constraints", "commit_body_state",
    "commit_skin_settings", "commit_eyes_settings", "commit_makeup_settings", "commit_head_model_settings",
    "get_preview_collection", "on_edit_preview_collection", "assemble_for_preview",
    "request_auto_rigging", "request_texture_sources", "can_build_meta_human", "build_meta_human",
]
UNREAL_API = [
    "MetaHumanCharacter", "MetaHumanCharacterFactoryNew", "MetaHumanCharacterEditorSubsystem",
    "MetaHumanCharacterSkinSettings", "MetaHumanCharacterSkinProperties", "MetaHumanCharacterFrecklesMask",
    "MetaHumanCharacterEyesIrisPattern", "MetaHumanCharacterEyelashesType",
    "MetaHumanCharacterLipsMakeupType", "MetaHumanCharacterBlushMakeupType", "MetaHumanCharacterEyeMakeupType",
    "MetaHumanPipelineSlotSelection", "MetaHumanPaletteItemKey", "MetaHumanPaletteItemPath",
    "MetaHumanWardrobeItem", "MetaHumanCharacterInstanceParameterType",
    "MetaHumanCharacterAutoRiggingRequestParams", "MetaHumanCharacterTextureRequestParams", "MetaHumanRigType",
    "MetaHumanCharacterEditorBuildParameters", "MetaHumanDefaultPipelineType", "MetaHumanQualityLevel",
    "MetaHumanCharacterExportBlueprintLibrary", "MetaHumanGeometryExportParams", "MetaHumanMaterialsExportParams",
    "AssetExportTask", "SkeletalMeshExporterFBX", "TextureExporterPNG", "FbxExportOption",
    "RenderingLibrary", "MaterialEditingLibrary", "MaterialLibrary", "TextureRenderTargetFormat",
    "MaterialExpressionTextureSampleParameter2D", "MaterialFactoryNew",
]
OPTIONAL_API = ["MetaHumanGeneratorSubsystemWrapper"]


def check_api(subsystem):
    missing = [n for n in UNREAL_API if not hasattr(unreal, n)]
    missing += [f"subsystem.{n}" for n in SUBSYSTEM_API if not hasattr(subsystem, n)]
    lib = getattr(unreal, "MetaHumanCharacterExportBlueprintLibrary", None)
    for n in ("export_geometry", "export_materials"):
        if lib is None or not hasattr(lib, n):
            missing.append(f"MetaHumanCharacterExportBlueprintLibrary.{n}")
    optional = {n: hasattr(unreal, n) for n in OPTIONAL_API}
    gen = getattr(unreal, "MetaHumanGeneratorSubsystemWrapper", None)
    optional["reset_neck_to_body"] = bool(gen and hasattr(gen, "reset_neck_to_body"))
    return missing, optional


# --------------------------------------------------------------------------- asset helpers

def registry():
    return unreal.AssetRegistryHelpers.get_asset_registry()


def list_assets(path, cls, recursive=True):
    flt = unreal.ARFilter(package_paths=[path], class_paths=[cls.static_class().get_class_path_name()],
                          recursive_paths=recursive)
    items = registry().get_assets(flt)
    return sorted(items, key=lambda a: str(a.package_name))


def list_wardrobe():
    out = {}
    for slot, folder in GROOM_SLOTS.items():
        out[slot] = [str(a.package_name) for a in list_assets(f"{GROOM_ROOT}/{folder}", unreal.MetaHumanWardrobeItem)]
    out["Outfits"] = [str(a.package_name) for a in registry().get_assets_by_package_name(OUTFIT_ITEM)]
    return out


def create_fresh(name, package):
    tools = unreal.AssetToolsHelpers.get_asset_tools()
    ch = tools.create_asset(asset_name=name, package_path=package, asset_class=unreal.MetaHumanCharacter,
                            factory=unreal.new_object(type=unreal.MetaHumanCharacterFactoryNew))
    if not ch:
        raise RuntimeError(f"create_asset returned None for {package}/{name}")
    return ch


def delete_asset(path):
    if unreal.EditorAssetLibrary.does_asset_exist(path):
        unreal.EditorAssetLibrary.delete_asset(path)


def export_fbx(mesh, path):
    options = unreal.FbxExportOption()
    options.set_editor_property("level_of_detail", True)
    options.set_editor_property("export_morph_targets", False)
    options.set_editor_property("collision", False)
    options.set_editor_property("vertex_color", False)
    # No material baking: the TKA converter takes its textures from the PNGs, so geometry and
    # skin weights are all the FBX needs (the glTF exporter's bake asserted on this mesh).
    try:
        options.set_editor_property("bake_material_inputs", unreal.FbxMaterialBakeMode.DISABLED)
    except Exception as exc:
        warn(f"could not disable FBX material baking: {exc}")
    task = unreal.AssetExportTask()
    task.set_editor_property("object", mesh)
    task.set_editor_property("filename", path)
    task.set_editor_property("exporter", unreal.SkeletalMeshExporterFBX())
    task.set_editor_property("options", options)
    task.set_editor_property("automated", True)
    task.set_editor_property("prompt", False)
    task.set_editor_property("replace_identical", True)
    ok = unreal.Exporter.run_asset_export_task(task)
    return {"path": path, "ok": bool(ok), "bytes": os.path.getsize(path) if os.path.exists(path) else None}


def export_texture_asset_png(tex, path):
    """For textures that keep their source data (saved assets, export_materials output)."""
    task = unreal.AssetExportTask()
    task.set_editor_property("object", tex)
    task.set_editor_property("filename", path)
    task.set_editor_property("exporter", unreal.TextureExporterPNG())
    task.set_editor_property("automated", True)
    task.set_editor_property("prompt", False)
    task.set_editor_property("replace_identical", True)
    ok = unreal.Exporter.run_asset_export_task(task)
    size = os.path.getsize(path) if os.path.exists(path) else 0
    return bool(ok) and size > 0


# --------------------------------------------------------------------------- texture dump

class TextureDumper:
    """Writes a Texture2D to PNG by drawing it into an sRGB render target.

    The editable face maps from commit_skin_settings are created with CreateTransient and
    have no source data, so TextureExporterPNG and ExportTexture2D (both read the source)
    cannot write them. An unlit material that samples the texture into an RGBA8 sRGB render
    target, then ExportRenderTarget, can.
    """

    def __init__(self):
        self.world = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()
        self.material = None
        self.mid = None
        self.ready = False

    def ensure_material(self):
        mat = unreal.load_asset(DUMP_MAT_PATH)
        created = False
        if not mat:
            tools = unreal.AssetToolsHelpers.get_asset_tools()
            pkg, name = DUMP_MAT_PATH.rsplit("/", 1)
            mat = tools.create_asset(name, pkg, unreal.Material, unreal.MaterialFactoryNew())
            mat.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
            mel = unreal.MaterialEditingLibrary
            tex = mel.create_material_expression(mat, unreal.MaterialExpressionTextureSampleParameter2D, -400, 0)
            tex.set_editor_property("parameter_name", "Tex")
            mel.connect_material_property(tex, "RGB", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
            mel.recompile_material(mat)
            unreal.EditorAssetLibrary.save_loaded_asset(mat, False)
            created = True
        self.material = mat
        self.mid = unreal.MaterialLibrary.create_dynamic_material_instance(self.world, mat)
        return created

    def _rt(self, w, h):
        fmt = getattr(unreal.TextureRenderTargetFormat, "RTF_RGBA8_SRGB", unreal.TextureRenderTargetFormat.RTF_RGBA8)
        return unreal.RenderingLibrary.create_render_target2d(self.world, w, h, fmt, unreal.LinearColor(0, 0, 0, 1))

    def draw(self, tex, w, h):
        rt = self._rt(w, h)
        self.mid.set_texture_parameter_value("Tex", tex)
        unreal.RenderingLibrary.clear_render_target2d(self.world, rt, unreal.LinearColor(0, 0, 0, 1))
        unreal.RenderingLibrary.draw_material_to_render_target(self.world, rt, self.mid)
        return rt

    def samples(self, rt, w, h):
        pts = [(int(w * fx), int(h * fy)) for fx in (0.2, 0.5, 0.8) for fy in (0.2, 0.5, 0.8)]
        cols = [unreal.RenderingLibrary.read_render_target_pixel(self.world, rt, x, y) for x, y in pts]
        return [(c.r, c.g, c.b) for c in cols]

    def probe(self, tex):
        """True once the material draws something other than black (shaders compiled)."""
        rt = self.draw(tex, 64, 64)
        px = self.samples(rt, 64, 64)
        self.ready = any(sum(p) > 0 for p in px)
        return self.ready, px

    def dump(self, tex, path):
        w = h = 1024
        try:
            w, h = int(tex.blueprint_get_size_x()), int(tex.blueprint_get_size_y())
        except Exception:
            pass
        w, h = max(w, 16), max(h, 16)
        rt = self.draw(tex, w, h)
        px = self.samples(rt, w, h)
        unreal.RenderingLibrary.export_render_target(self.world, rt, os.path.dirname(path), os.path.basename(path))
        size = os.path.getsize(path) if os.path.exists(path) else 0
        flat = len(set(px)) == 1
        return {"path": path, "ok": size > 0, "bytes": size, "size": [w, h], "flat": flat}


def dump_character_textures(character, dumper, out_dir, stem):
    files = []
    maps = []
    for prop, label in (("synthesized_face_textures", "face"), ("body_textures", "body")):
        try:
            maps.append((label, dict(character.get_editor_property(prop))))
        except Exception as exc:
            warn(f"{stem}: cannot read {prop}: {exc}")
    for label, texmap in maps:
        for key, tex in sorted(texmap.items(), key=lambda kv: str(kv[0])):
            # keys are enums: str() gives "<MetaHumanCharacterFaceTextureType.BASECOLOR: 0>"
            kname = getattr(key, "name", None) or str(key).split(".")[-1].split(":")[0]
            kname = re.sub(r"[^a-z0-9_]+", "_", str(kname).lower()).strip("_")
            if tex is None or "basecolor" not in kname or "animated" in kname:
                continue
            path = os.path.join(out_dir, f"{stem}_{label}_{kname}.png")
            # Always draw these: the character's maps can be source-less, and handing one to
            # TextureExporterPNG hits check(0) in ImageCoreUtils.cpp:110 (TSF_Invalid) and
            # kills the editor instead of returning False (dry run 2026-10-26).
            info = dumper.dump(tex, path)
            info["via"] = "render-target"
            info["map"] = f"{label}:{kname}"
            if info.get("flat"):
                warn(f"{stem}: {label} {kname} came out one flat colour (placeholder map, not a synthesized skin)")
            files.append(info)
    return files


# --------------------------------------------------------------------------- face helpers

def landmarks_of(subsystem, character):
    lms = subsystem.get_face_landmarks(character)
    if isinstance(lms, tuple):
        lms = lms[0]
    return [(v.x, v.y, v.z) for v in lms]


def lateral_axis(points):
    """The mirror axis of the face: flipping it maps the landmark set onto itself best."""
    best, best_err = 0, float("inf")
    for axis in range(3):
        err = 0.0
        for p in points:
            m = list(p)
            m[axis] = -m[axis]
            err += min(sum((m[i] - q[i]) ** 2 for i in range(3)) for q in points)
        if err < best_err:
            best, best_err = axis, err
    return best, math.sqrt(best_err / max(len(points), 1))


def units_per_mm(points):
    """Landmarks are expected in centimetres; fall back to metres if the head is tiny."""
    ext = max(max(p[i] for p in points) - min(p[i] for p in points) for i in range(3))
    return (0.1, "cm") if ext > 2.0 else (0.001, "m")


def symmetric_jitter(rng, points, axis, scale, jitter_mm):
    """Sum of a few smooth Gaussian bumps, mirrored across the face's lateral axis."""
    bumps = []
    for _ in range(rng.randint(3, 5)):
        c = points[rng.randrange(len(points))]
        radius = rng.uniform(20, 40) * scale  # 2 to 4 cm
        d = [rng.gauss(0, jitter_mm) * scale for _ in range(3)]
        bumps.append((c, radius, d))

    def field(p):
        out = [0.0, 0.0, 0.0]
        for c, r, d in bumps:
            w = math.exp(-sum((p[i] - c[i]) ** 2 for i in range(3)) / (2 * r * r))
            for i in range(3):
                out[i] += w * d[i]
        return out

    deltas = []
    cap = 3 * jitter_mm * scale
    for p in points:
        m = list(p)
        m[axis] = -m[axis]
        a, b = field(p), field(m)
        b[axis] = -b[axis]
        deltas.append([clamp(0.5 * (a[i] + b[i]), -cap, cap) for i in range(3)])
    return deltas, [{"center": [round(x, 3) for x in c], "radius": round(r, 3), "delta": [round(x, 4) for x in d]}
                    for c, r, d in bumps]


def landmark_rms(a, b):
    return math.sqrt(sum(sum((p[i] - q[i]) ** 2 for i in range(3)) for p, q in zip(a, b)) / max(len(a), 1))


def blend_coefficients(sources, weights):
    n = len(sources[0])
    out = []
    for i in range(n):
        vals = [s[i] for s in sources]
        if max(vals) - min(vals) < 1e-6:  # layout entries (patch counts) stay exact
            out.append(vals[0])
        else:
            out.append(sum(w * v for w, v in zip(weights, vals)))
    return out


# --------------------------------------------------------------------------- body helpers

def norm_name(n):
    return str(n).lower().replace(" ", "_")


def get_constraints(subsystem, character):
    try:
        return list(subsystem.get_body_constraints(character, scale_measurement_ranges_with_height=False))
    except TypeError:
        return list(subsystem.get_body_constraints(character))


def constraint_table(constraints):
    return {norm_name(c.name): {"min": c.min_measurement, "max": c.max_measurement,
                                "target": c.target_measurement, "active": bool(c.is_active)} for c in constraints}


def mf_fraction(table):
    c = table.get("masculine/feminine")
    if not c or c["max"] <= c["min"]:
        return None
    return (c["target"] - c["min"]) / (c["max"] - c["min"])


# --------------------------------------------------------------------------- preset census

def preset_census(subsystem):
    presets = list_assets(PRESETS_PATH, unreal.MetaHumanCharacter, recursive=False)
    names = [str(a.asset_name) for a in presets]
    cache = os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_saved_dir()),
                         "AvatarHunt", "preset-census.json")
    if os.path.exists(cache):
        with open(cache, encoding="utf-8") as f:
            data = json.load(f)
        if sorted(data.get("names", [])) == sorted(names):
            step("preset-census-cached", count=len(names), path=cache)
            return data["presets"]
    out = {}
    for a in presets:
        name, src = str(a.asset_name), str(a.package_name)
        dst = f"{PRESET_COPY_PKG}/{name}"
        ch = unreal.load_asset(dst) or unreal.EditorAssetLibrary.duplicate_asset(src, dst)
        if not ch or not subsystem.try_add_object_to_edit(ch):
            warn(f"preset {name}: could not open for edit")
            continue
        try:
            table = constraint_table(get_constraints(subsystem, ch))
            out[name] = {"source": src, "copy": dst,
                         "coefficients": list(subsystem.get_face_model_coefficients(ch)),
                         "fixedBody": bool(ch.get_editor_property("fixed_body_type")),
                         "mf": mf_fraction(table),
                         "mfTarget": table.get("masculine/feminine", {}).get("target"),
                         "height": table.get("height", {}).get("target")}
        finally:
            subsystem.remove_object_to_edit(ch)
        unreal.EditorAssetLibrary.save_loaded_asset(ch, False)
    os.makedirs(os.path.dirname(cache), exist_ok=True)
    with open(cache, "w", encoding="utf-8") as f:
        json.dump({"names": names, "presets": out}, f)
    step("preset-census", count=len(out),
         summary={k: {"mf": v["mf"], "fixedBody": v["fixedBody"], "coeffs": len(v["coefficients"])}
                  for k, v in out.items()})
    return out


def preset_groups(census):
    """Split presets by body type. ASSUMPTION: the low end of Masculine/Feminine is masculine
    (the UI label reads in that order); the census in the manifest shows the raw values."""
    groups = {"masculine": [], "feminine": []}
    unknown = []
    lengths = {}
    for name, info in census.items():
        lengths[len(info["coefficients"])] = lengths.get(len(info["coefficients"]), 0) + 1
    common = max(lengths, key=lengths.get) if lengths else 0
    for name in sorted(census):
        info = census[name]
        if len(info["coefficients"]) != common:
            continue
        if info["mf"] is None:
            unknown.append(name)
        else:
            groups["masculine" if info["mf"] < 0.5 else "feminine"].append(name)
    for g in groups.values():
        g.extend(unknown)
    return {k: v for k, v in groups.items() if len(v) >= 2}


# --------------------------------------------------------------------------- character recipe

def plan_character(rng, census, groups):
    """Decide everything random up front so the recipe is one record."""
    plan = {}
    if groups:
        plan["group"] = rng.choice(sorted(groups))
        pool = groups[plan["group"]]
        k = min(rng.choice([2, 3, 4]), len(pool))
        names = rng.sample(pool, k)
        g = [rng.gammavariate(2.0, 1.0) for _ in names]  # Dirichlet(2): no near-zero shares
        plan["presets"] = [{"name": n, "weight": round(x / sum(g), 4)} for n, x in zip(names, g)]
        plan["presets"].sort(key=lambda p: -p["weight"])
    else:
        plan["group"] = rng.choice(["masculine", "feminine"])
        plan["presets"] = []
    masc = plan["group"] == "masculine"

    band = rng.choice(sorted(SKIN_BANDS))
    tone, u, v = rng.choice(SKIN_BANDS[band])
    plan["skin"] = {"band": band, "tone": tone, "u": round(clamp(u + rng.uniform(-0.03, 0.03), 0, 1), 3),
                    "v": round(clamp(v + rng.uniform(-0.04, 0.04), 0, 1), 3),
                    "bodyTextureIndex": rng.randint(0, 8), "faceTextureIndex": rng.randint(0, 7),
                    "roughness": round(rng.uniform(0.92, 1.10), 3),
                    "freckles": band == "light" and rng.random() < 0.3}
    eye = weighted(rng, EYE_WEIGHTS[band])
    eu, ev = EYES[eye]
    plan["eyes"] = {"colour": eye, "u": round(clamp(eu + rng.uniform(-0.04, 0.04), 0, 1), 3),
                    "v": round(clamp(ev + rng.uniform(-0.04, 0.04), 0, 1), 3), "pattern": rng.randint(1, 9)}
    if not masc and rng.random() < 0.35:
        plan["makeup"] = {"lips": rng.choice(sorted(LIP_COLOURS)), "lipOpacity": round(rng.uniform(0.2, 0.45), 2),
                          "blush": round(rng.uniform(0.08, 0.22), 2), "liner": rng.random() < 0.4}
    else:
        plan["makeup"] = None
    plan["eyelashType"] = rng.choice(["SHORT_FINE", "SHORT_THIN", "LONG_SLIGHT_CURL"] if masc
                                     else ["SHORT_FINE", "LONG_SLIGHT_CURL", "LONG_CURL", "LONG_THICK_CURL"])

    mean, sd = (177.0, 7.0) if masc else (164.0, 6.5)
    plan["body"] = {"height": round(clamp(rng.gauss(mean, sd), 152, 198), 1),
                    "fatFraction": round(rng.uniform(0.15, 0.55), 3),
                    "muscleFraction": round(rng.uniform(0.2, 0.6), 3),
                    "mfJitter": round(rng.gauss(0, 0.04), 3)}

    # hair melanin follows the skin band; some light-skinned people get red or blond hair
    if band == "light":
        melanin = rng.choice([rng.uniform(0.15, 0.45), rng.uniform(0.45, 0.95), rng.uniform(0.6, 0.95)])
        redness = rng.uniform(0.45, 0.8) if rng.random() < 0.12 else rng.uniform(0.0, 0.2)
    elif band == "medium":
        melanin, redness = rng.uniform(0.7, 0.98), rng.uniform(0.0, 0.2)
    else:
        melanin, redness = rng.uniform(0.85, 1.0), rng.uniform(0.0, 0.1)
    plan["hairColour"] = {"melanin": round(melanin, 3), "redness": round(redness, 3),
                          "grey": round(rng.uniform(0.2, 0.6), 3) if rng.random() < 0.15 else 0.0}
    plan["facialHair"] = None
    if masc:
        r = rng.random()
        plan["facialHair"] = "Beard" if r < 0.4 else ("Mustache" if r < 0.55 else None)
    plan["bald"] = masc and rng.random() < 0.08
    plan["shirt"] = rng.choice(sorted(SHIRTS))
    plan["trousers"] = rng.choice(sorted(TROUSERS))
    plan["pickSeed"] = rng.randrange(1 << 30)  # wardrobe picks happen once the lists are known
    return plan


def pick_hair(rng, items, plan):
    if not items or plan["bald"]:
        return None
    masc = plan["group"] == "masculine"
    length_w = {"S": 75, "M": 20, "L": 5} if masc else {"S": 15, "M": 35, "L": 50}
    textured = ("afro", "curl", "coil", "cornrow", "braid", "loc", "twist", "kink")
    weights = {}
    for path in items:
        name = path.rsplit("/", 1)[-1]
        parts = name.split("_")
        length = parts[2] if len(parts) > 2 and parts[2] in length_w else "M"
        w = length_w[length]
        is_textured = any(t in name.lower() for t in textured)
        if plan["skin"]["band"] == "dark":
            w *= 3.0 if is_textured else 0.6
        elif is_textured:
            w *= 0.5
        weights[path] = w
    return weighted(rng, weights)


# --------------------------------------------------------------------------- character steps

def apply_face(subsystem, character, plan, census, rng, scale_info):
    rec = {}
    if plan["presets"]:
        sources = [census[p["name"]]["coefficients"] for p in plan["presets"]]
        weights = [p["weight"] for p in plan["presets"]]
        coeffs = blend_coefficients(sources, weights)
        subsystem.set_face_model_coefficients(character, coeffs)
        rec["coefficients"] = len(coeffs)
    else:
        coeffs = list(subsystem.get_face_model_coefficients(character))
        subsystem.set_face_model_coefficients(character, coeffs)  # exercises the call in a dry run
        rec["coefficients"] = len(coeffs)
        rec["blend"] = "none (archetype)"
    pts = landmarks_of(subsystem, character)
    axis, mirror_rms = lateral_axis(pts)
    scale, unit = units_per_mm(pts)
    deltas, bumps = symmetric_jitter(rng, pts, axis, scale, ARGS.jitter_mm)
    subsystem.translate_face_landmarks(character, list(range(len(pts))),
                                       [unreal.Vector(*d) for d in deltas])
    subsystem.commit_face_state(character)
    after = landmarks_of(subsystem, character)
    rec.update({"landmarks": len(pts), "lateralAxis": "xyz"[axis], "mirrorRms": round(mirror_rms, 4),
                "units": unit, "jitterBumps": bumps,
                "maxLandmarkMoveMm": round(max(math.sqrt(sum(d * d for d in dd)) for dd in deltas) / scale, 3),
                "landmarkShiftRmsMm": round(landmark_rms(pts, after) / scale, 3)})
    scale_info.update(scale=scale, unit=unit)
    return rec, after


def apply_body(subsystem, character, plan, census):
    constraints = get_constraints(subsystem, character)
    table = constraint_table(constraints)
    targets = {}
    mf_src = [census[p["name"]]["mfTarget"] for p in plan["presets"]
              if census.get(p["name"], {}).get("mfTarget") is not None]
    for c in constraints:
        key = norm_name(c.name)
        lo, hi = c.min_measurement, c.max_measurement
        span = hi - lo
        if key == "masculine/feminine" and span > 0:
            if mf_src:
                ws = [p["weight"] for p in plan["presets"] if census[p["name"]]["mfTarget"] is not None]
                base = sum(w * v for w, v in zip(ws, mf_src)) / sum(ws)
            else:
                base = lo + span * (0.2 if plan["group"] == "masculine" else 0.8)  # assumption, see preset_groups
            t = clamp(base + plan["body"]["mfJitter"] * span, lo, hi)
        elif key == "height":
            t = clamp(plan["body"]["height"], lo, hi)
        elif key == "fat" and span > 0:
            t = lo + span * plan["body"]["fatFraction"]
        elif key == "muscularity" and span > 0:
            t = lo + span * plan["body"]["muscleFraction"]
        else:
            continue  # every other constraint, hands and wrists included, keeps its default
        c.is_active = True
        c.target_measurement = t
        targets[key] = round(t, 3)
    subsystem.set_body_constraints(character, constraints)
    subsystem.commit_body_state(character)
    rec = {"targets": targets, "fixedBody": bool(character.get_editor_property("fixed_body_type"))}
    gen = getattr(unreal, "MetaHumanGeneratorSubsystemWrapper", None)
    if gen and hasattr(gen, "reset_neck_to_body"):
        try:
            gen.reset_neck_to_body(character)
            rec["resetNeck"] = True
        except Exception as exc:
            rec["resetNeck"] = f"failed: {exc}"
    else:
        rec["resetNeck"] = "unavailable (MetaHumanGenerator plugin not registered)"
    after = constraint_table(get_constraints(subsystem, character))
    rec["achieved"] = {k: round(after[k]["target"], 3) for k in targets if k in after}
    return rec, table


def apply_skin_eyes_makeup(subsystem, character, plan, core_data):
    s = plan["skin"]
    rec = {}
    if core_data:
        rec["skin"] = commit_skin(subsystem, character, s)
    else:
        # Without Core Data, CommitSkinSettings looks up /MetaHumanCharacter/Optional/BodyTextures
        # and hits a check() (MetaHumanCharacterBodyTextureUtils.cpp:109), which kills the editor
        # (dry run, 2026-10-26). So the dry run plans the skin but does not commit it.
        rec["skin"] = {**s, "committed": False, "why": "commit_skin_settings asserts without Core Data"}
    step("skin", name=character.get_name(), committed=core_data)
    return {**rec, **commit_eyes_makeup(subsystem, character, plan)}


def commit_skin(subsystem, character, s):
    settings = character.get_editor_property("skin_settings")
    skin = settings.skin
    skin.u, skin.v = s["u"], s["v"]
    skin.body_texture_index = s["bodyTextureIndex"]
    skin.face_texture_index = s["faceTextureIndex"]
    skin.roughness = s["roughness"]
    skin.show_top_underwear = True
    settings.skin = skin
    fr = settings.freckles
    if s["freckles"]:
        fr.density, fr.strength, fr.saturation, fr.tone_shift = 0.25, 0.4, 0.6, 0.3
        fr.mask = unreal.MetaHumanCharacterFrecklesMask.TYPE1
    else:
        fr.mask = unreal.MetaHumanCharacterFrecklesMask.NONE
    settings.freckles = fr
    character.preview_material_type = unreal.MetaHumanCharacterSkinPreviewMaterial.EDITABLE
    subsystem.commit_skin_settings(character, settings)
    back = character.get_editor_property("skin_settings").skin
    return {**s, "committed": True, "faceTextureIndexStored": back.face_texture_index}


def commit_eyes_makeup(subsystem, character, plan):
    rec = {}
    e = plan["eyes"]
    eyes = character.eyes_settings
    for side in ("eye_left", "eye_right"):
        eye = getattr(eyes, side)
        iris = eye.iris
        iris.primary_color_u, iris.primary_color_v = e["u"], e["v"]
        iris.pattern = getattr(unreal.MetaHumanCharacterEyesIrisPattern, f"IRIS{e['pattern']:03d}")
        eye.iris = iris
        setattr(eyes, side, eye)
    subsystem.commit_eyes_settings(character, eyes)
    rec["eyes"] = e
    step("eyes", name=character.get_name())

    m = plan["makeup"]
    makeup = character.makeup_settings
    lips, blush, eyem = makeup.lips, makeup.blush, makeup.eyes
    if m:
        lips.type = unreal.MetaHumanCharacterLipsMakeupType.NATURAL
        lips.color = srgb_hex(LIP_COLOURS[m["lips"]])
        lips.opacity = m["lipOpacity"]
        blush.type = unreal.MetaHumanCharacterBlushMakeupType.LOW_SWEEP
        blush.color = srgb_hex("b5665e")
        blush.intensity = m["blush"]
        eyem.type = unreal.MetaHumanCharacterEyeMakeupType.THIN_LINER if m["liner"] else unreal.MetaHumanCharacterEyeMakeupType.NONE
        eyem.primary_color = srgb_hex("1c1410")
        eyem.opacity = 0.5
    else:
        lips.type = unreal.MetaHumanCharacterLipsMakeupType.NONE
        blush.type = unreal.MetaHumanCharacterBlushMakeupType.NONE
        eyem.type = unreal.MetaHumanCharacterEyeMakeupType.NONE
    makeup.lips, makeup.blush, makeup.eyes = lips, blush, eyem
    subsystem.commit_makeup_settings(character, makeup)
    rec["makeup"] = m
    step("makeup", name=character.get_name())

    head = character.get_editor_property("head_model_settings")
    lashes = head.eyelashes
    lashes.type = getattr(unreal.MetaHumanCharacterEyelashesType, plan["eyelashType"])
    head.eyelashes = lashes
    subsystem.commit_head_model_settings(character, head)
    rec["eyelashType"] = plan["eyelashType"]
    step("eyelashes", name=character.get_name(), type=plan["eyelashType"])
    return rec


def set_params(params, wanted):
    """wanted: {lowercase name fragment: value}. Returns names set and every name seen."""
    seen, done = [], {}
    for p in params:
        name = str(p.name)
        seen.append(f"{name}:{str(p.type).split('.')[-1]}")
        key = name.lower().replace(" ", "").replace("_", "")
        for frag, value in wanted.items():
            if frag in key and frag not in done:
                if isinstance(value, unreal.LinearColor):
                    p.set_color(value=value)
                else:
                    p.set_float(value=float(value))
                done[frag] = name
    return done, seen


def match_skin_to_face(plan, census):
    """Take the skin scans of the preset the face leans on most. A random scan put a beard
    shadow on a woman's face (seed 7, 2026-11-25); tone, eyes and freckles stay random."""
    if not plan["presets"]:
        return
    lead = census[plan["presets"][0]["name"]]
    preset = unreal.load_asset(lead["source"])
    if not preset:
        return
    skin = preset.get_editor_property("skin_settings").skin
    plan["skin"]["faceTextureIndex"] = skin.face_texture_index
    plan["skin"]["bodyTextureIndex"] = skin.body_texture_index
    plan["skin"]["scansFrom"] = plan["presets"][0]["name"]


def apply_wardrobe(subsystem, character, plan, wardrobe):
    rng = random.Random(plan["pickSeed"])
    picks = {"Hair": pick_hair(rng, wardrobe.get("Hair", []), plan)}
    for slot in ("Eyebrows", "Eyelashes", "Peachfuzz"):
        items = wardrobe.get(slot, [])
        picks[slot] = rng.choice(items) if items else None
    for slot in ("Beard", "Mustache"):
        items = wardrobe.get(slot, [])
        picks[slot] = rng.choice(items) if items and plan["facialHair"] == slot else None
    picks["Outfits"] = wardrobe["Outfits"][0] if wardrobe.get("Outfits") else None

    collection = subsystem.get_preview_collection(character)
    if collection is None:
        raise RuntimeError("get_preview_collection returned None (character not open for edit?)")
    instance = collection.default_instance
    keys = {}
    for slot, item in picks.items():
        # clear whatever a duplicated preset already had in the slot
        try:
            instance.set_single_slot_selection(slot_name=slot, item_key=unreal.MetaHumanPaletteItemKey())
        except Exception as exc:
            warn(f"{character.get_name()}: clearing slot {slot} failed: {exc}")
        if not item:
            continue
        wi = unreal.load_asset(item)
        key = collection.try_add_item_from_wardrobe_item(slot_name=slot, wardrobe_item=wi) if wi else None
        if key is None:
            warn(f"{character.get_name()}: could not add {item} to {slot}")
            continue
        if not instance.try_add_slot_selection(selection=unreal.MetaHumanPipelineSlotSelection(
                slot_name=slot, selected_item=key)):
            instance.set_single_slot_selection(slot_name=slot, item_key=key)
        keys[slot] = key
    subsystem.on_edit_preview_collection(character)
    subsystem.assemble_for_preview(character=character)

    rec = {"items": picks, "params": {}, "paramNames": {}}
    hc = plan["hairColour"]
    hair_params = {"melanin": hc["melanin"], "redness": hc["redness"]}
    if hc["grey"]:
        hair_params["saltandpepper"] = hc["grey"]
    for slot in ("Hair", "Eyebrows", "Beard", "Mustache"):
        if slot in keys:
            params = instance.get_instance_parameters(item_path=unreal.MetaHumanPaletteItemPath(item_key=keys[slot]))
            done, seen = set_params(params, hair_params)
            rec["params"][slot], rec["paramNames"][slot] = done, seen
    if "Outfits" in keys:
        params = instance.get_instance_parameters(item_path=unreal.MetaHumanPaletteItemPath(item_key=keys["Outfits"]))
        wanted = {"primarycolorshirt": srgb_hex(SHIRTS[plan["shirt"]])}
        for frag in ("primarycolorpant", "primarycolortrouser", "primarycolorbottom", "primarycolorshort"):
            wanted[frag] = srgb_hex(TROUSERS[plan["trousers"]])
        done, seen = set_params(params, wanted)
        rec["params"]["Outfits"], rec["paramNames"]["Outfits"] = done, seen
        rec["shirt"], rec["trousers"] = plan["shirt"], plan["trousers"]
    subsystem.on_edit_preview_collection(character)
    return rec


def run_cloud(subsystem, character, name, out_dir):
    rec = {}
    p = unreal.MetaHumanCharacterAutoRiggingRequestParams()
    p.blocking, p.report_progress = True, False
    p.rig_type = unreal.MetaHumanRigType.JOINTS_ONLY
    subsystem.request_auto_rigging(character=character, params=p)
    t = unreal.MetaHumanCharacterTextureRequestParams()
    t.blocking, t.report_progress = True, False
    subsystem.request_texture_sources(character=character, params=t)
    rec["highResTextures"] = bool(character.get_editor_property("has_high_resolution_textures"))
    rec["canBuild"] = bool(subsystem.can_build_meta_human(character=character))
    if not rec["highResTextures"]:
        raise RuntimeError("cloud texture request returned no high-res textures (not signed in, or timed out)")
    if rec["canBuild"]:
        b = unreal.MetaHumanCharacterEditorBuildParameters()
        b.pipeline_type = unreal.MetaHumanDefaultPipelineType.OPTIMIZED
        b.pipeline_quality = unreal.MetaHumanQualityLevel.MEDIUM
        b.absolute_build_path = f"{BATCH_PKG}/Build/{name}"
        b.common_folder_path = f"{BATCH_PKG}/Build/Common"
        b.enable_wardrobe_item_validation = True
        rec["build"] = b.absolute_build_path
        rec["buildError"] = None
        try:
            subsystem.build_meta_human(character=character, params=b)
        except Exception as exc:
            # UE 5.9 Preview assembles the character, then raises from the copied face control
            # rig ("Cannot break link RerouteNode..."). The meshes and baked maps are there.
            rec["buildError"] = f"{type(exc).__name__}: {exc}"
            warn(f"{name}: build raised after assembly: {exc}")
        rec["builtMeshes"] = []
        for a in list_assets(b.absolute_build_path, unreal.SkeletalMesh):
            mesh = a.get_asset()
            rec["builtMeshes"].append(export_fbx(mesh, os.path.join(out_dir, f"build_{a.asset_name}.fbx")))
        if not rec["builtMeshes"]:
            raise RuntimeError(f"build gave no meshes: {rec['buildError']}")
        step("cloud-build", name=name, meshes=len(rec["builtMeshes"]), error=rec["buildError"])
    m = unreal.MetaHumanMaterialsExportParams()
    m.project_path = f"{BATCH_PKG}/Materials"
    m.apply_as_overrides = False
    unreal.MetaHumanCharacterExportBlueprintLibrary.export_materials(character, m)
    rec["materialsPath"] = f"{m.project_path}/{name}_MaterialsExport"
    return rec


def export_static_fbx(mesh, path):
    options = unreal.FbxExportOption()
    options.set_editor_property("level_of_detail", False)
    options.set_editor_property("collision", False)
    options.set_editor_property("vertex_color", True)
    task = unreal.AssetExportTask()
    task.set_editor_property("object", mesh)
    task.set_editor_property("filename", path)
    task.set_editor_property("exporter", unreal.StaticMeshExporterFBX())
    task.set_editor_property("options", options)
    task.set_editor_property("automated", True)
    task.set_editor_property("prompt", False)
    task.set_editor_property("replace_identical", True)
    ok = unreal.Exporter.run_asset_export_task(task)
    return {"path": path, "ok": bool(ok), "bytes": os.path.getsize(path) if os.path.exists(path) else None}


def full_mips(textures):
    for tex in textures:
        try:
            tex.set_editor_property("never_stream", True)
        except Exception:
            pass
        try:
            tex.set_force_mip_levels_to_be_resident(600.0, 0)
        except Exception as exc:
            warn(f"{tex.get_name()}: cannot force mips: {exc}")


def dump_folder(dumper, folder, out_dir, name_re=None):
    """Every Texture2D under an asset folder, drawn at full size. Linear maps come out sRGB
    encoded (the render target is sRGB); each record carries the flag."""
    texs = [a.get_asset() for a in list_assets(folder, unreal.Texture2D)
            if name_re is None or re.search(name_re, str(a.asset_name))]
    texs = [t for t in texs if t]
    full_mips(texs)
    yield 6.0
    os.makedirs(out_dir, exist_ok=True)
    recs = []
    for tex in texs:
        info = dumper.dump(tex, os.path.join(out_dir, f"{tex.get_name()}.png"))
        info["asset"] = tex.get_path_name()
        for prop in ("srgb", "compression_settings"):
            try:
                info[prop] = str(tex.get_editor_property(prop))
            except Exception:
                pass
        recs.append(info)
    return recs


def material_params(folder):
    """Scalar, colour and texture values of every material instance under a folder."""
    out = {}
    mel = unreal.MaterialEditingLibrary
    for a in list_assets(folder, unreal.MaterialInstanceConstant):
        mi = a.get_asset()
        if not mi:
            continue
        parent = mi.get_editor_property("parent")
        rec = {"parent": parent.get_path_name() if parent else None, "scalars": {}, "colours": {}, "textures": {}}
        for pname in mel.get_scalar_parameter_names(mi):
            rec["scalars"][str(pname)] = mel.get_material_instance_scalar_parameter_value(mi, pname)
        for pname in mel.get_vector_parameter_names(mi):
            c = mel.get_material_instance_vector_parameter_value(mi, pname)
            rec["colours"][str(pname)] = [c.r, c.g, c.b, c.a]
        for pname in mel.get_texture_parameter_names(mi):
            t = mel.get_material_instance_texture_parameter_value(mi, pname)
            rec["textures"][str(pname)] = t.get_path_name() if t else None
        out[str(a.package_name)] = rec
    return out


def slots_of(mesh):
    prop = "materials" if isinstance(mesh, unreal.SkeletalMesh) else "static_materials"
    out = []
    try:
        for mt in mesh.get_editor_property(prop):
            mi = mt.get_editor_property("material_interface")
            out.append([str(mt.get_editor_property("material_slot_name")), mi.get_path_name() if mi else None])
    except Exception as exc:
        warn(f"{mesh.get_name()}: slots: {exc}")
    return out


def export_look(rec, dumper, out_dir):
    """Everything the web converter needs to colour the body: built maps, material values,
    hair cards with their atlases, and the head the cards were made on."""
    look = {"textures": {}, "grooms": {}, "slots": {}}
    rec["look"] = look
    cloud = rec.get("cloud") or {}
    for label, folder in (("build", cloud.get("build")), ("materials", cloud.get("materialsPath"))):
        if not folder:
            continue
        look["textures"][label] = yield from dump_folder(dumper, folder, os.path.join(out_dir, label))
        try:
            look[label + "Params"] = material_params(folder)
        except Exception as exc:
            warn(f"material values of {folder}: {exc}")
        for a in list_assets(folder, unreal.SkeletalMesh):
            look["slots"][str(a.package_name)] = slots_of(a.get_asset())
    if cloud.get("build"):
        # garment and lash maps are shared, so the build puts them in its Common folder
        look["textures"]["common"] = yield from dump_folder(
            dumper, cloud["build"].rsplit("/", 1)[0] + "/Common", os.path.join(out_dir, "common"),
            r"^DG_|^T_Eyelashes|_AO$|_Mask$|StitchMask$")
    groom_dir = os.path.join(out_dir, "grooms")
    os.makedirs(groom_dir, exist_ok=True)
    groom_root = GROOM_ROOT.rsplit("/", 1)[0]
    for slot, item in (rec.get("wardrobe") or {}).get("items", {}).items():
        if not item or slot in ("Outfits", "Peachfuzz"):
            continue
        base = item.rsplit("/", 1)[1].replace("WI_", "", 1)
        hits = [a for a in list_assets(f"{groom_root}/GroomAssets", unreal.StaticMesh)
                if f"/{base}/" in str(a.package_name)]
        meshes = []
        for a in hits:
            mesh = a.get_asset()
            info = export_static_fbx(mesh, os.path.join(groom_dir, f"{a.asset_name}.fbx"))
            info["slots"] = slots_of(mesh)
            meshes.append(info)
        grec = {"item": item, "meshes": meshes, "textures": []}
        if hits:
            folder = str(hits[0].package_name).rsplit("/", 1)[0]
            grec["folder"] = folder
            grec["textures"] = yield from dump_folder(dumper, folder, groom_dir)
        else:
            warn(f"no hair cards found for {base}")
        look["grooms"][slot] = grec
    for head in ("MH_Groom_Head", "SKM_Groom_Head_Legacy01", "SKM_Groom_Head_Legacy02"):
        mesh = unreal.load_asset(f"{groom_root}/GroomMesh/{head}")
        if mesh:
            look["grooms"][head] = export_fbx(mesh, os.path.join(groom_dir, f"{head}.fbx"))
    step("look", name=rec["name"], textures={k: len(v) for k, v in look["textures"].items()},
         grooms=list(look["grooms"]))


def export_character(character, name, out_dir):
    geo = unreal.MetaHumanGeometryExportParams()
    geo.project_path = f"{EXPORT_PKG}/{name}"
    geo.head_skeletal_mesh = False
    geo.body_skeletal_mesh = False
    geo.full_body_skeletal_mesh = True
    geo.overwrite_existing_assets = True
    unreal.MetaHumanCharacterExportBlueprintLibrary.export_geometry(character, geo)
    mesh_path = f"{geo.project_path}/{name}_FullBody.{name}_FullBody"
    mesh = unreal.load_asset(mesh_path)
    if not mesh:
        raise RuntimeError(f"no full-body mesh at {mesh_path}")
    unreal.EditorAssetLibrary.save_loaded_asset(mesh, False)
    info = export_fbx(mesh, os.path.join(out_dir, f"{name}_FullBody.fbx"))
    step("fbx", name=name, ok=info["ok"], bytes=info["bytes"])
    try:
        info["lods"] = unreal.get_editor_subsystem(unreal.SkeletalMeshEditorSubsystem).get_lod_count(mesh)
    except Exception:
        info["lods"] = None
    info["slots"] = slots_of(mesh)
    return info


# --------------------------------------------------------------------------- the run (tick driven)

def run():
    subsystem = unreal.get_editor_subsystem(unreal.MetaHumanCharacterEditorSubsystem)
    if subsystem is None:
        raise RuntimeError("MetaHumanCharacterEditorSubsystem unavailable (plugin not loaded?)")
    core = core_data_status()
    report["coreData"] = core
    manifest["coreData"] = core["optional"] and core["textureSynthesis"] and core["bodyTextures"]
    if not ARGS.dry_run and not manifest["coreData"]:
        raise SystemExit(f"Core Data missing: {core['path']} is absent or incomplete. Tick 'MetaHuman Creator "
                         f"Core Data' in Epic Games Launcher > Library > this UE version > Options, then rerun (or use --dry-run).")

    missing, optional = check_api(subsystem)
    report["api"] = {"missing": missing, "optional": optional}
    step("api-check", missing=missing, optional=optional)
    if missing:
        raise RuntimeError(f"API names missing: {missing}")

    presets_found = [str(a.asset_name) for a in list_assets(PRESETS_PATH, unreal.MetaHumanCharacter, recursive=False)]
    wardrobe = list_wardrobe()
    manifest["presetsAvailable"] = presets_found
    manifest["wardrobeAvailable"] = {k: len(v) for k, v in wardrobe.items()}
    step("content", presets=len(presets_found), wardrobe=manifest["wardrobeAvailable"],
         note=None if presets_found else "preset list empty (Core Data not installed)")

    if unreal.EditorAssetLibrary.does_directory_exist(BATCH_PKG):
        unreal.EditorAssetLibrary.delete_directory(BATCH_PKG)

    dumper = TextureDumper()
    created = dumper.ensure_material()
    probe_tex = None
    for path in ("/Engine/EngineResources/DefaultTexture", "/Engine/EngineMaterials/DefaultDiffuse",
                 "/Engine/EngineResources/WhiteSquareTexture"):
        probe_tex = unreal.load_asset(path)
        if probe_tex:
            break
    ok, px = False, []
    deadline = time.time() + 240
    while probe_tex:
        ok, px = dumper.probe(probe_tex)
        if ok or time.time() > deadline:
            break
        yield 2.0  # let the shader compiler finish the dump material
    step("dump-material", created=created, ready=ok, probe=probe_tex.get_path_name() if probe_tex else None, pixels=px[:3])
    if ARGS.dry_run and probe_tex:
        test_png = os.path.join(OUT_DIR, "dump-selftest.png")
        report["dumpSelfTest"] = dumper.dump(probe_tex, test_png)
        step("dump-selftest", **report["dumpSelfTest"])

    census, groups = {}, {}
    if not ARGS.dry_run:
        census = preset_census(subsystem)
        groups = preset_groups(census)
        manifest["presetGroups"] = groups
        manifest["presetCensus"] = {k: {"mf": v["mf"], "mfTarget": v["mfTarget"], "height": v["height"],
                                        "fixedBody": v["fixedBody"]} for k, v in census.items()}
        if not groups:
            raise RuntimeError("no body-type group has two usable presets")
        yield 0.5

    count = 1 if ARGS.dry_run else ARGS.count
    accepted = []          # (name, landmarks)
    open_window = []       # characters still open for edit, for compare_face_state
    scale_info = {"scale": 0.1, "unit": "cm"}
    for index in range(count):
        attempt = 0
        rejections = []
        while True:
            attempt += 1
            rng = random.Random(f"{ARGS.seed}:{index}:{attempt}")
            plan = plan_character(rng, census, groups)
            match_skin_to_face(plan, census)
            name = f"MH_S{ARGS.seed}_{index:03d}" + ("_dry" if ARGS.dry_run else "")
            path = f"{BATCH_PKG}/{name}"
            delete_asset(path)
            base = "fresh"
            if plan["presets"] and ARGS.base == "dominant" and not census[plan["presets"][0]["name"]]["fixedBody"]:
                character = unreal.EditorAssetLibrary.duplicate_asset(census[plan["presets"][0]["name"]]["copy"], path)
                base = f"preset:{plan['presets'][0]['name']}"
            else:
                character = create_fresh(name, BATCH_PKG)
            if not character or not subsystem.try_add_object_to_edit(character):
                raise RuntimeError(f"{name}: could not create or open for edit")
            t0 = time.time()
            face_rec, lms = apply_face(subsystem, character, plan, census, rng, scale_info)
            scale = scale_info["scale"]
            nearest = min((landmark_rms(lms, other) / scale for _, other in accepted), default=None)
            similar = []
            for other in open_window:
                if subsystem.compare_face_state(character, other, ARGS.face_tolerance_mm * scale):
                    similar.append(other.get_name())
            reject = (nearest is not None and nearest < ARGS.min_landmark_rms_mm) or bool(similar)
            if reject and attempt < ARGS.max_attempts:
                rejections.append({"attempt": attempt, "nearestRmsMm": nearest, "compareFaceStateSimilar": similar})
                subsystem.remove_object_to_edit(character)
                delete_asset(path)
                step("rejected", name=name, attempt=attempt, nearestRmsMm=nearest, similar=similar)
                yield 0.2
                continue
            break

        char_dir = os.path.join(OUT_DIR, name)
        os.makedirs(char_dir, exist_ok=True)
        rec = {"name": name, "asset": path, "index": index, "attempt": attempt, "rngKey": f"{ARGS.seed}:{index}:{attempt}",
               "base": base, "group": plan["group"], "presets": plan["presets"], "face": face_rec,
               "nearestLandmarkRmsMm": None if nearest is None else round(nearest, 3),
               "compareFaceStateTolMm": ARGS.face_tolerance_mm, "acceptedDespiteSimilarity": reject,
               "rejections": rejections, "files": []}
        manifest["characters"].append(rec)
        try:
            step("face", name=name, **{k: v for k, v in face_rec.items() if k != "jitterBumps"})
            rec["body"], table = apply_body(subsystem, character, plan, census)
            if ARGS.dry_run:
                report["bodyConstraints"] = table
            step("body", name=name, **rec["body"])
            rec.update(apply_skin_eyes_makeup(subsystem, character, plan, manifest["coreData"]))
            yield 1.0
            if any(wardrobe.get(s) for s in list(GROOM_SLOTS) + ["Outfits"]):
                rec["wardrobe"] = apply_wardrobe(subsystem, character, plan, wardrobe)
            else:
                subsystem.assemble_for_preview(character=character)
                rec["wardrobe"] = {"items": {}, "note": "no wardrobe items (Core Data not installed); preview assembled bare",
                                   "plannedHair": plan["hairColour"], "plannedFacialHair": plan["facialHair"],
                                   "plannedShirt": plan["shirt"], "plannedTrousers": plan["trousers"]}
            yield 2.0  # texture synthesis futures and preview assembly finish on later ticks
            if ARGS.cloud:
                try:
                    rec["cloud"] = run_cloud(subsystem, character, name, char_dir)
                except Exception as exc:
                    rec["cloud"] = {"error": f"{type(exc).__name__}: {exc}"}
                    report["errors"].append(f"{name} cloud: {exc}")
            fbx = export_character(character, name, char_dir)
            rec["files"].append({"kind": "fbx", **fbx})
            skins = []
            for prop in ("synthesized_face_textures", "body_textures"):
                try:
                    skins += [t for t in dict(character.get_editor_property(prop)).values() if t]
                except Exception:
                    pass
            full_mips(skins)  # drawing at once gave a 64 px copy: only the streamed-in tail existed
            yield 6.0
            if ARGS.cloud and "error" not in (rec.get("cloud") or {"error": 1}):
                save_json()
                yield from export_look(rec, dumper, char_dir)
                save_json()
            for f in dump_character_textures(character, dumper, char_dir, name):
                rec["files"].append({"kind": "png", **f})
            if not any(f["kind"] == "png" and f.get("ok") for f in rec["files"]):
                warn(f"{name}: no skin base colour map was available to write")
            unreal.EditorAssetLibrary.save_loaded_asset(character, False)
            rec["seconds"] = round(time.time() - t0, 1)
            step("character-done", name=name, seconds=rec["seconds"],
                 files=[os.path.basename(f["path"]) for f in rec["files"] if f.get("ok")])
        except Exception as exc:
            rec["error"] = f"{type(exc).__name__}: {exc}"
            report["errors"].append(f"{name}: {exc}\n{traceback.format_exc()}")
            step("character-failed", name=name, error=rec["error"])
        accepted.append((name, lms))
        open_window.append(character)
        while len(open_window) > max(ARGS.compare_window, 0):
            old = open_window.pop(0)
            if subsystem.is_object_added_for_editing(old):
                subsystem.remove_object_to_edit(old)
        yield 0.5

    for ch in open_window:
        if subsystem.is_object_added_for_editing(ch):
            subsystem.remove_object_to_edit(ch)
    ok_chars = [c for c in manifest["characters"] if "error" not in c]
    manifest["ok"] = len(ok_chars) == count and not report["errors"]
    step("batch-done", characters=len(manifest["characters"]), ok=len(ok_chars))


class Runner:
    """Drives run() one step per editor tick, so shader compiles, texture synthesis and preview
    assembly can finish between steps. Quits the editor when done or on any failure."""

    def __init__(self, gen):
        self.gen = gen
        self.wake = 0.0
        self.done = False
        self.busy = False  # some editor calls pump Slate, which ticks this callback again
        # -ExecutePythonScript quits the editor on the tick after the script returns unless the
        # script asks to stay alive (EditorPythonExecuter.cpp); the first dry run died that way.
        unreal.EditorPythonScripting.set_keep_python_script_alive(True)
        self.handle = unreal.register_slate_post_tick_callback(self.tick)

    def tick(self, _dt):
        if self.done or self.busy or time.time() < self.wake:
            return
        self.busy = True
        try:
            wait = next(self.gen)
            self.wake = time.time() + float(wait or 0)
        except StopIteration:
            report["ok"] = bool(manifest.get("ok"))
            self.finish()
        except SystemExit as exc:  # Core Data gate: one clear line
            report["ok"] = False
            report["errors"].append(str(exc))
            unreal.log_error("AVATAR-HUNT " + str(exc))
            self.finish()
        except Exception as exc:
            report["ok"] = False
            report["errors"].append(f"{type(exc).__name__}: {exc}")
            report["traceback"] = traceback.format_exc()
            unreal.log_error("AVATAR-HUNT FAILED " + str(exc))
            self.finish()
        finally:
            self.busy = False

    def finish(self):
        self.done = True
        unreal.unregister_slate_post_tick_callback(self.handle)
        manifest["ok"] = bool(report.get("ok"))
        save_json()
        unreal.log("AVATAR-HUNT DONE")
        unreal.EditorPythonScripting.set_keep_python_script_alive(False)
        unreal.SystemLibrary.quit_editor()


step("start", out=OUT_DIR, batch=BATCH_PKG)
RUNNER = Runner(run())
