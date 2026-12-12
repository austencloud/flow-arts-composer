"""Turn one metahuman-random.py character (manifest + dumped maps) into a look folder for
metahuman-to-tka.py --look: web sized maps, and look.json naming them.

    python metahuman-look.py --run <out>/seed-7 --name MH_S7_000 --output <look folder>

System Python with Pillow and numpy; no Unreal and no Blender.

What the dump does to a map (see dump_folder in metahuman-random.py): everything is drawn into an
sRGB target without alpha, so colour maps come out right and linear maps come out sRGB encoded.
Normal maps are BC5 (red and green only, green down).
"""
import argparse
import json
import math
import re
import shutil
from pathlib import Path

import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
ap = argparse.ArgumentParser()
ap.add_argument("--run", type=Path, required=True, help="folder with manifest.json")
ap.add_argument("--name", required=True)
ap.add_argument("--output", type=Path, required=True)
ap.add_argument("--skin-size", type=int, default=2048)
ap.add_argument("--map-size", type=int, default=1024)
ap.add_argument("--outfit-lod", type=int, default=1)
ap.add_argument("--card-lod", type=int, default=0)
ap.add_argument("--iris-gain", type=float, default=1.7,
                help="Epic's cornea gathers light on the iris; a flat eye needs it painted in")
ap.add_argument("--skin-bump", type=float, default=0.8, help="Unreal's skin scatters light, which softens its bumps; plain skin does not")
ap.add_argument("--skin-bump-limit", type=float, default=0.3, help="slope past which folds (neck, knees, knuckles) are eased")
ap.add_argument("--skin-rough", type=float, default=1.14)
args = ap.parse_args()

rec = next(c for c in json.loads((args.run / "manifest.json").read_text(encoding="utf-8"))["characters"]
           if c["name"] == args.name)
look, src, out = rec["look"], args.run / args.name, args.output
out.mkdir(parents=True, exist_ok=True)
materials, notes = {}, []


def to_linear(x):
    return np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4)


def to_srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1 / 2.4) - 0.055)


def find(group, pattern):
    hits = sorted(p for p in (src / group).glob("*.png") if re.search(pattern, p.name))
    return hits[0] if hits else None


def read(path, size, linear_map=False):
    """Float RGB in 0..1. linear_map undoes the dump's encoding; colour maps stay sRGB."""
    im = Image.open(path).convert("RGB")
    if linear_map:
        a = to_linear(np.asarray(im, np.float32) / 255)
        if im.size[0] > size:
            k = im.size[0] // size
            a = a[: size * k, : size * k].reshape(size, k, size, k, 3).mean((1, 3))
        return a
    if max(im.size) > size:
        im = im.resize((size, size), Image.LANCZOS)
    return np.asarray(im, np.float32) / 255


def save(a, name, quality=92):
    im = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))
    if name.endswith(".jpg"):
        im.save(out / name, quality=quality, subsampling=0)
    else:
        im.save(out / name)
    return name


def normal(path, name, size, strength=1.0, limit=None):
    a = read(path, size, True)
    x, y = (a[..., 0] * 2 - 1) * strength, -(a[..., 1] * 2 - 1) * strength
    if limit:
        ease = 1 / np.sqrt(1 + (x * x + y * y) / (limit * limit))
        x, y = x * ease, y * ease
    z = np.sqrt(np.clip(1 - x * x - y * y, 0.05, 1))
    n = np.stack([x, y, z], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return save(n * 0.5 + 0.5, name)


def rough(path, name, size, gain=1.0):
    g = np.clip(read(path, size, True)[..., 1] * gain, 0, 1)
    return save(np.stack([np.zeros_like(g), g, np.zeros_like(g)], -1), name)


def params(pattern):
    for key in ("buildParams", "materialsParams"):
        for path, p in look.get(key, {}).items():
            if re.search(pattern, path):
                return p
    return None


# --- skin -------------------------------------------------------------------------------------
for key, stem in (("head", "T_Head_LOD3"), ("body", "T_Body")):
    spec = {"base": save(read(src / "build" / f"{stem}_BC.png", args.skin_size), f"{key}.jpg")}
    spec["normal"] = normal(src / "build" / f"{stem}_N.png", f"{key}_n.jpg", args.skin_size, args.skin_bump, args.skin_bump_limit)
    spec["rough"] = rough(src / "build" / f"{stem}_SRMF.png", f"{key}_r.jpg", args.map_size, args.skin_rough)
    materials[key] = spec
materials["teeth"] = {"base": save(read(src / "build" / "T_Teeth_BC.png", args.map_size), "teeth.jpg"),
                      "roughness": 0.25}

# --- eyes: the sclera map is the ball seen from the front, the iris sits in its middle ----------
for side, key in (("L", "eye_l"), ("R", "eye_r")):
    size = args.map_size
    ball = to_linear(read(src / "build" / f"T_EyeSclera{side}_BC.png", size))
    iris = to_linear(read(src / "build" / f"T_EyeIris{side}_BC.png", 1024))
    p = params(rf"MI_Eye{side}_Baked") or {"scalars": {}, "colours": {}}
    s, c = p["scalars"], p["colours"]
    ball *= np.array(c.get("Sclera Color Multiply", [0.95, 0.9, 0.88, 1])[:3])
    radius = s.get("Cornea Size", 0.169)
    ring = s.get("Limbal Ring Size", 0.8)
    yy, xx = np.mgrid[0:size, 0:size]
    u, v = (xx + 0.5) / size - 0.5, (yy + 0.5) / size - 0.5
    r = np.sqrt(u * u + v * v) / radius
    # the drawn iris reaches 0.46 of its own map; the pupil grows by the dilation value
    iu = np.clip(((u / radius) * 0.46 + 0.5) * 1024, 0, 1023).astype(int)
    iv = np.clip(((v / radius) * 0.46 + 0.5) * 1024, 0, 1023).astype(int)
    col = iris[iv, iu] * np.array(c.get("Iris Color Multiply", [1.1] * 3)[:3]) * args.iris_gain
    dark = np.clip((r - ring) / max(0.02, 1 - ring), 0, 1)[..., None]
    col = col * (1 - 0.6 * dark)
    edge = np.clip((1.04 - r) / 0.1, 0, 1)[..., None]
    edge = edge * edge * (3 - 2 * edge)
    materials[key] = {"base": save(to_srgb(ball * (1 - edge) + col * edge), f"{key}.jpg"), "roughness": 0.12}


# --- hair ---------------------------------------------------------------------------------------
def hair_colour(melanin, redness):
    """Unreal's GetHairColorFromMelanin: pigment to absorption to colour, linear."""
    conc = -math.log(max(1 - min(max(melanin, 0), 1), 1e-4))
    eu, ph = conc * (1 - redness), conc * redness
    absorb = np.array([0.506, 0.841, 1.653]) * eu + np.array([0.343, 0.733, 1.924]) * ph
    b = 0.3
    d = 5.969 - 0.215 * b + 2.532 * b**2 - 10.73 * b**3 + 5.574 * b**4 + 0.245 * b**5
    # strands light each other in Unreal's hair shading; a plain surface needs that painted in,
    # so the absorption is eased
    return np.exp(-np.sqrt(absorb) * d * 0.72)


def spread(alpha, colour):
    """Run the strand colour out into the empty part, so mip levels do not pick up another tone."""
    mean = (colour * alpha[..., None]).sum((0, 1)) / max(1e-6, alpha.sum())
    k = np.clip(alpha * 3, 0, 1)[..., None]
    return colour * k + mean * (1 - k)


def card_map(path, name, melanin, redness, size, gain, seed_span=0.35, tone_gain=1.15):
    a = read(path, size, True)
    cover, depth, seed = a[..., 0], a[..., 1], a[..., 2]
    base = hair_colour(melanin, redness)
    tone = (1 + seed_span * (seed - 0.5) * 2) * (0.55 + 0.45 * np.clip(depth, 0, 1))
    col = np.clip(base[None, None] * tone[..., None] * tone_gain + 0.002, 0, 1)
    alpha = np.clip(cover * gain, 0, 1)
    return save(np.concatenate([to_srgb(spread(alpha, col)), alpha[..., None]], -1), name)


cards = []
for slot, key in (("Hair", "hair"), ("Eyebrows", "brows"), ("Beard", "beard"), ("Mustache", "mustache")):
    g = look["grooms"].get(slot)
    if not g:
        continue
    base = g["item"].rsplit("/", 1)[1].replace("WI_", "", 1)
    # a groom can come in several groups (braids: the crown, then the front hairline)
    meshes = sorted((src / "grooms").glob(f"{base}_CardsMesh_Group*_LOD{args.card_lod}.fbx"))
    atlas = src / "grooms" / f"{base}_CardsAtlas_Attribute.png"
    if not meshes or not atlas.exists():
        notes.append(f"{slot}: no cards for {base}")
        continue
    p = params(rf"MI_WI_{base}_Hair_Cards$") or params(rf"MI_WI_{base}_(Facial_)?Hair") or {"scalars": {}}
    mel, red = p["scalars"].get("hairMelanin", 0.6), p["scalars"].get("hairRedness", 0.2)
    small = key != "hair"
    materials[key] = {
        "base": card_map(atlas, f"{key}.png", mel, red, 2048, 1.7 if small else 1.5,
                         tone_gain=0.75 if small else 1.15),
        "roughness": 0.55, "double": True,
        # brow and lash hairs are thinner than a pixel in the app: a cut edge drops them, a soft
        # one keeps their tone. Hair overlaps itself, so it keeps the cut edge (no sorting).
        **({"blend": True} if small else {"alpha": 0.4})}
    if key == "hair":  # the scalp under the roots takes this
        materials[key]["tone"] = [float(x) for x in to_srgb(hair_colour(mel, red) * 0.6)]
    for mesh in meshes:
        shutil.copyfile(mesh, out / mesh.name)
        cards.append({"fbx": mesh.name, "key": key, "groom": base})

p = params(r"MI_Face_EyelashesHiLODs") or {"textures": {}}
lash = (p["textures"].get("Texture") or "T_Eyelashes").rsplit(".", 1)[-1]
lash = find("common", rf"^{lash}")
if lash:
    a = read(lash, 1024, True)[..., 0]
    col = np.broadcast_to(np.array([0.012, 0.009, 0.008]), (*a.shape, 3))
    materials["lashes"] = {"base": save(np.concatenate([to_srgb(col), np.clip(a * 1.5, 0, 1)[..., None]], -1), "lashes.png"),
                           "roughness": 0.6, "blend": True, "double": True}
else:
    notes.append("no lash map")
    materials["lashes"] = {"factor": [0.012, 0.009, 0.008], "roughness": 0.6, "double": True}

# --- clothes --------------------------------------------------------------------------------------
outfit = None
fbx = src / f"build_{args.name}_Outfits.fbx"
if fbx.exists():
    shutil.copyfile(fbx, out / fbx.name)
    for key, word in (("shirt", "Shirt"), ("shorts", "Short")):
        p = params(rf"M_DG_body\w+_{word}$") or {"colours": {}}
        colour = np.array(p["colours"].get("diffuse_color_1", [0.3, 0.3, 0.3, 1])[:3])
        # the shared folder can hold both garment shapes; the person's own material names its maps
        used = {k: (p.get("textures", {}).get(t) or "").rsplit(".", 1)[-1] for k, t in (("AO", "AO"), ("Normal", "normalmap"))}
        ao = find("common", rf"^{used['AO'] or f'DG_.*_{word}_AO'}")
        nrm = find("common", rf"^{used['Normal'] or f'DG_.*_{word}_Normal'}")
        if not used["AO"] or not used["Normal"]:
            notes.append(f"{key}: the material names no maps, took the first shape found")
        spec = {"roughness": 0.9, "double": True}
        if ao:
            shade = read(ao, args.map_size, True)[..., :1]
            spec["base"] = save(to_srgb(colour * (0.35 + 0.65 * shade)), f"{key}.jpg")
        else:
            notes.append(f"{key}: no occlusion map")
            spec["factor"] = [float(x) for x in colour]
        if nrm:
            spec["normal"] = normal(nrm, f"{key}_n.jpg", args.map_size)
        materials[key] = spec
    outfit = {"fbx": fbx.name, "lod": args.outfit_lod, "upper": "shirt", "lower": "shorts"}

heads = sorted(p.name for p in (src / "grooms").glob("*Groom_Head*.fbx"))
for h in heads:
    shutil.copyfile(src / "grooms" / h, out / h)
doc = {"name": args.name, "materials": materials, "outfit": outfit, "cards": cards,
       "groomHeads": heads, "notes": notes}
(out / "look.json").write_text(json.dumps(doc, indent=1))
print("METAHUMAN_LOOK", args.name, {k: sorted(v) for k, v in materials.items()}, notes)
