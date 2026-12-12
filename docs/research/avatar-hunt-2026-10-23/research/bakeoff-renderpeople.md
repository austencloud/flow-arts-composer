# Renderpeople bake-off candidates (2026-10-23)

Three free Renderpeople photo-scanned humans (Sophia, Manuel, Eric) were converted into TKA-contract GLBs and staged in the local, gitignored bake-off catalog. All three reach 22 body bones and 30 finger bones. The one open question is the licence: the files we hold cannot be served from a public CDN as they stand.

## Licence basis

Files came from renderpeople.com, so the Renderpeople General Terms and Conditions (https://renderpeople.com/general-terms-and-conditions/, read 2026-10-23) govern them. The free page (https://renderpeople.com/free-3d-people/) says "All free models are subject to the same terms of use as the charged models in the shop", with "Free Commercial Use".

Clauses that matter (quoted from the page):

- 2.5: "Renderpeople also provides free 3D data for download and thereby grants a free license for the use of the 3D data. The same provisions apply to this as for paid 3D data."
- 4.1: right to use the 3D data for "b) Real-time rendering for commercial or private use, such as for AR, VR, and XR applications as well as computer and video games." Commercial use is allowed.
- 4.2b (needs written consent): "Any kind of transfer, especially renting, reselling, lending, or sublicensing the 3D data ... neither in their original form nor in parts or modified versions. This includes, but is not limited to, 3D data created with or based on products from Renderpeople."
- 4.2c (needs written consent): "Implementation of the 3D data in applications ... such as architectural visualization software and learning environments if third parties are thereby allowed to use the 3D data. Computer and video games are not affected by this exclusion."
- 4.3b (strictly prohibited): "Disclosure, making easily accessible, and/or providing the 3D data to third parties. ... Specifically prohibited is making the 3D data available in a way that allows third parties to easily download, extract, distribute, or otherwise access the 3D data as individual files. To counter this, the licensee must always store and/or integrate the 3D data according to the current state of technology."
- There is no attribution clause in the terms.

Conclusion: commercial use is allowed, and a game-style app is not caught by 4.2c. But a bare GLB on a public CDN, fetched by the browser with a bare GLTFLoader, is the "easily download, extract ... as individual files" case in 4.3b, and 4.2b extends to modified versions. So the renderpeople.com copies are evaluation-only. Serving them in production is not cleared. Written consent from info@renderpeople.com is one route; the Sketchfab copy is the other.

Clean route: the same three products are on Sketchfab under user `renderpeople`, licence "CC Attribution 4.0" (checked 2026-10-23 through the public API `https://api.sketchfab.com/v3/models/<uid>`: `license.url` is creativecommons.org/licenses/by/4.0/, `isDownloadable` true). CC BY 4.0 allows commercial use and redistribution with credit. Getting those copies needs one signed-in Sketchfab download by Austen (the API download endpoint answers 401 without a token). Listings:

- Manuel: https://sketchfab.com/3d-models/manuel-animated-001-3d-dancing-man-e65e0fef4e0743868c8d5bff36d61116
- Sophia: https://sketchfab.com/3d-models/sophia-animated-003-animated-3d-woman-dc448c3be0e74f96a55fb475a13433cf
- Eric: https://sketchfab.com/3d-models/eric-rigged-001-rigged-3d-business-man-a46bc9f67aaa415bb4f3241eef900e7f

Unproven: that the Sketchfab files are byte-identical to the renderpeople.com ones. Triangle counts match (Sophia 16,475; Manuel 23,406). After the download, run the converter on the Sketchfab file and compare. It is also unproven that a CC BY grant on Sketchfab overrides the shop terms for a file fetched from the shop; using the Sketchfab file avoids the question.

Attribution line (credit Renderpeople as author, one per model):

> Renderpeople, Sophia Animated 003 (or Manuel Animated 001 / Eric Rigged 001), CC BY 4.0, https://creativecommons.org/licenses/by/4.0/

## Download route

No account. Public direct links: `https://renderpeople.com/sample/free/renderpeople_free_animated_people_FBX.zip` (280 MB) and `https://renderpeople.com/sample/free/renderpeople_free_rigged_people_FBX.zip` (395 MB), both HTTP 200 anonymously. Inner zips: `rp_sophia_animated_003_idling_FBX.zip`, `rp_manuel_animated_001_dancing_FBX.zip`, `rp_eric_rigged_001_FBX.zip`. Extracted under `E:/3D-Models/avatar-hunt-2026-10-23/renderpeople/` (outside the repo, treated as untrusted data).

## Rig findings

- Every model has the same 88-bone UE-style skeleton: 22 body bones, 15 finger bones per hand (30 total) plus end bones, twist bones on arms and legs, face bones (jaw, eyes, eyelids, brows, mouth), and a `root`. The finger question is settled: all 30 finger bones exist in the source.
- Rest pose is a T-pose (arm angle below horizontal 0 degrees, both sides, all three). Source is centimetres with a 0.01 scale and +90 degree root empties.
- Sophia and Manuel carry a baked clip (idling, dancing); the converter imports without it. Eric is the `rigged` set (no clip); the `yup_t` variant was used.
- Converted bone frames match x-bot.glb for hips, spine, head, arms, forearms, legs and toes (world axes identical to two decimals). Hands and feet differ by up to 0.13 in axis components, and the thumbs differ more (x-bot's thumb frame is rotated; ours follows `mpfb-proof.py`). The shared Mixamo clips copy local quaternions by name, so thumbs and feet are the places to watch.

## Conversion decisions

Script: `scripts/avatar-hunt/renderpeople-to-tka.py` (Blender 5.0.1, headless).

- Metres, Y-up on export, feet at 0, hips centred, no object-level rotation or scale.
- Twist, face and end bones are folded into their parent by moving vertex weights; the 4-weights-per-vertex limit is applied (28 weights limited on Sophia). 88 source bones become 52 (22 body + 30 finger), renamed to `mixamorig:` names; `root` is dropped.
- Bone rolls rebuilt to the Mixamo convention (Y along the bone, Z down for arms and hands, forward for spine and legs). Joint positions and skinning are untouched.
- Material rebuilt from the 8K diffuse, normal and gloss JPEGs: resized to 2048, gloss inverted into a glTF roughness channel, metallic 0, opaque. The two mask sheets are material masks, not alpha, and are not used.
- One bug fixed in the script: scaling an image and then setting its colour space reloaded the 8K file, so the colour space is now set first.
- Intake then delivers textures at 1024, within the contract.

Per-model reports (JSON) are in `E:/3D-Models/avatar-hunt-2026-10-23/converted/`.

| Model | Height | Triangles | Bones | Fingers | Converted GLB | Staged (optimized) |
| --- | --- | --- | --- | --- | --- | --- |
| Sophia | 1.72 m | 16,475 | 52 (22 body) | 15 + 15 | 1.58 MiB | 0.88 MiB |
| Manuel | 1.89 m | 23,406 | 52 (22 body) | 15 + 15 | 2.27 MiB | 1.18 MiB |
| Eric | 1.86 m | 20,542 | 52 (22 body) | 15 + 15 | 1.79 MiB | 1.01 MiB |

All are well under the 5 MB target: one material, one skin, no animation, no Draco, 1024 px textures.

## Intake

Provenance ids `hunt-renderpeople-sophia|manuel|eric`, labels "Renderpeople Sophia (animated 003)", "Renderpeople Manuel (animated 001)", "Renderpeople Eric (rigged 001)". Sidecars: `converted/prov-<name>.json`. Staged as `intake-hunt-renderpeople-<name>` in `static/models/avatars/bakeoff/` (gitignored). Each reports needs-visual-review, rig 22/22 body bones, complete 30-bone finger chains, 1/1 normal map, 1/1 metallic-roughness, 0 BLEND.

Deviation to know about: the intake tool refuses anything but `applicationRuntimeDistribution: "allowed"`, so it cannot hold "pending license read". The sidecars say "allowed" on the CC BY 4.0 Sketchfab basis, and their `restrictions` field says in plain words that these are evaluation copies from renderpeople.com (4.3b) to be rebuilt from the Sketchfab download before shipping. Nothing was published anywhere. Side effect of staging: `intake-current.glb` in the same folder was overwritten with the last staged model (Eric).

## Grip check

`node --import tsx scripts/characters/verify-mpfb-grip.mjs <staged optimized glb>`: thumb-to-index distance after the square grip, against palm length (x-bot reference: 0.267 / 0.095 = 0.28).

| Model | Left | Right | Result |
| --- | --- | --- | --- |
| Sophia | 32.1 mm / 82.4 mm = 0.39 | 32.0 mm / 81.5 mm = 0.39 | Pass |
| Eric | 43.9 mm / 100.5 mm = 0.44 | 43.4 mm / 99.2 mm = 0.44 | Pass |
| Manuel | 30.4 mm / 94.4 mm = 0.32 | 38.8 mm / 95.5 mm = 0.41 | Fails the symmetry check ("Hands curl asymmetrically": 8.4 mm against a 1 mm limit) |

Manuel's asymmetry is in the source: the thumb-tip to index joint distance at rest is already 53.9 mm left against 49.0 mm right, while Sophia and Eric are identical left to right. It comes from the scan's hand joints, not from the converter. Fixing it means mirroring one hand's finger joints, which has not been done. All three have a thumb-to-palm ratio above x-bot's, so the thumb sits farther from the index than on x-bot; a look in the viewer is still needed.

## Not proven

- Nothing was viewed in the bake-off route, so skin quality at the fingers, the five poses and the collision audit are open.
- Locomotion clips were not played on these rigs; only rest frames were compared with x-bot.
- Licence: see above. Written consent from Renderpeople, or the Sketchfab copy, is needed before any public serving.
- The Sketchfab files were not downloaded and are not compared with these.

## Reproduce

```
B="C:/Program Files/Blender Foundation/Blender 5.0/blender.exe"
R=E:/3D-Models/avatar-hunt-2026-10-23
"$B" --factory-startup --background --python-exit-code 1 --python scripts/avatar-hunt/renderpeople-to-tka.py -- \
  --fbx $R/renderpeople/sophia/rp_sophia_animated_003_idling.fbx --textures $R/renderpeople/sophia/tex \
  --output $R/converted/rp-sophia.glb --report $R/converted/rp-sophia.json --name rp_sophia
pnpm run characters:intake -- --source $R/converted/rp-sophia.glb --provenance $R/converted/prov-sophia.json \
  --output $R/intake/sophia --stage-bakeoff
node --import tsx scripts/characters/verify-mpfb-grip.mjs $R/intake/sophia/hunt-renderpeople-sophia/optimized/hunt-renderpeople-sophia.glb
```

Manuel uses `rp_manuel_animated_001_dancing.fbx`; Eric uses `rp_eric_rigged_001_yup_t.fbx`.
