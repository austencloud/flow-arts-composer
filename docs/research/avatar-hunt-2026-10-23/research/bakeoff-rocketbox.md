# Rocketbox bake-off candidates

Date: 2026-10-23. Three Microsoft Rocketbox adults converted to TKA-ready GLBs
and staged in the local, gitignored bake-off catalog. Nothing here is committed
or pushed; no third-party file is in the repository.

## Result

| Candidate id | Label | Final size | Source GLB | Tris | Height | Materials |
| --- | --- | --- | --- | --- | --- | --- |
| `intake-hunt-rocketbox-female-adult-01` | Rocketbox Female Adult 01 | 1.10 MiB | 31.27 MiB | 8,732 | 1.74 m | body, head, hair/lash cards (BLEND) |
| `intake-hunt-rocketbox-male-adult-08` | Rocketbox Male Adult 08 | 1.02 MiB | 28.73 MiB | 7,364 | 1.83 m | body, head, hair/lash cards (BLEND) |
| `intake-hunt-rocketbox-male-adult-12` | Rocketbox Male Adult 12 | 0.79 MiB | 26.43 MiB | 6,722 | 1.81 m | body, head (opaque) |

All three are under the 5 MB target, carry 22 of 22 body bones and 30 of 30
finger bones (15 per hand, intake says `Fingers: complete 30-bone chains`), and
passed `verify-mpfb-grip.mjs`. Staged GLBs and the manifest entries sit in
`E:/tka-platform/static/models/avatars/bakeoff/` (`intake-manifest.json`).
Deep link: `/test/avatar-bakeoff?candidate=intake-hunt-rocketbox-<name>`.

## Why these three

- Female Adult 01: the female lead and the one with a hair-card hairstyle
  (blond, tied back) and lashes, so it exercises the alpha path. Pink button
  shirt, jeans.
- Male Adult 08: slim male, light blue shirt with rolled sleeves, short hair
  cards. Chosen earlier as the first male.
- Male Adult 12 (third, fetched this round): different look and skin tone from
  the other two (dark skin, short cropped hair, denim jacket over a white tee,
  jeans) and the "without opacity" export, so no alpha cards at all: the cheap
  case for sorting and the smallest file. Honest limit: it shares the male
  skeleton and proportions with Male 08 (same arm span, 1.81 m vs 1.83 m), so
  it differs in look, not in body type. Rocketbox adults come as one female and
  one male skeleton family, so a materially different body type is not
  available inside the adult set.

## Provenance and license

Source: `microsoft/Microsoft-Rocketbox`, commit
`0943055db6ec570bcef9f2c8b41c9e5467c808f9`, files under
`Assets/Avatars/Adults/<name>/` (Export FBX plus Textures TGAs; nothing else
was downloaded). License: MIT, copyright 2020 Microsoft, from the repo
`LICENSE.md` (read 2026-10-23). Commercial use and runtime distribution are
allowed; the MIT notice must ship with copies, so provenance records
`attributionRequired: true` with the credit line "Microsoft Rocketbox Avatar
Library, Copyright (c) 2020 Microsoft, MIT License". Raw-source redistribution is
recorded as allowed (MIT). Sidecars are in
`E:/3D-Models/avatar-hunt-2026-10-23/intake/<name>.provenance.json`; ids are
`hunt-rocketbox-<name>`. Fuller license discussion is in
`rocketbox-and-makehuman.md`.

## Conversion (`scripts/avatar-hunt/rocketbox-to-tka.py`)

Structure and roll logic follow `renderpeople-to-tka.py`. Facts measured from
the files, not assumed:

- Source rig: 80 bones in the FBX, 3ds Max Biped names (`Bip01 ...`). 52 are the
  body rig (22 body, 30 finger); the other 28 are facial. There is no `Bip01`
  root bone (it is the object name), so Pelvis is the root. Clavicles hang off
  Neck and thighs off Spine in the raw file; the script reparents clavicles to
  Spine2 and thighs to Hips without moving joints.
- Fingers: `Finger0..4` = thumb, index, middle, ring, pinky; joints are
  `FingerN`, `FingerN1`, `FingerN2`. Geometry check in the reports: thumb base
  is 0.044 m from the wrist, the others 0.09 to 0.095 m, and distance from the
  thumb base rises index to pinky (0.064, 0.072, 0.080, 0.087 m).
- Facial bones (28) are folded into Head (1,559 weight entries moved on Female
  01), then influences are capped at 4 and renormalized. Max influences per
  vertex after: 4 (F01), 3 (M08), 4 (M12). Facial bones are then deleted; the
  face does not animate.
- Pose: source arms hang 41.06 deg (F01) and 44.3 deg (M08, M12) below
  horizontal. Upper arm, forearm and hand are each aimed at horizontal, then the
  hand is twisted 5.7 to 6.0 deg about the arm axis so the palm normal is
  exactly down (0,0,-1). The deformation is baked into the mesh and the pose
  applied as rest. Result: 0.0 deg below horizontal on both arms; arm span 1.69 m
  (F01), 1.89 m (M08, M12).
- Roll (identical to the sibling): Y along the bone; Z down for arms and hands,
  forward for spine and legs, up for feet; fingers use Z into the palm with a
  further quarter turn on the thumb, so positive local X flexes toward the grip.
  Checked in the output GLB with the world-axes dump: arm and finger Z axes
  are (0,-1,0) in glTF (down), leg Z axes forward, and the thumb Z axes are turned about a quarter turn
  from the finger Z, as in the MPFB proof.
- Frame: metres, Y-up, facing +Z, no object-level rotation (the glTF has one
  root, the armature, with identity transform), feet at 0, hips centred.
- Materials: 1024 px export. Body and head: colour, normal (Non-Color), and a
  roughness channel derived from the specular map (Rocketbox specular is an
  F0-style grey, mean about 0.04, so there is no true roughness to use):
  `rough = clip(0.65 - 1.5 * (spec - 0.04), 0.3, 0.9)`, metallic 0. Resulting
  mean roughness 0.63 to 0.66. Hair/lash material: opacity-sheet colour with
  real alpha (checked in the delivered WebP: Female 01: 73% of pixels alpha 0, 7.5%
  under half, 19% over half), `alphaMode BLEND`, double sided, roughness 0.8.
  Body and head are single sided and opaque.
- Export: GLB, no animation, no morph targets, no Draco, no KTX2.

## Intake results (all three)

`needs-visual-review` (the normal state for a new candidate): `Rig: 22/22 body
bones`, `Fingers: complete 30-bone chains`, delivered textures capped at 1024
(sources 2048). Material audit: Female 01 and Male 08 show 2/3 normal maps and
2/3 roughness textures (the hair material has none by design) and 1 BLEND;
Male 12 shows 2/2 and 0 BLEND. The only warnings are the expected ones on the
hair material: no normal map, no roughness texture, and the generic "BLEND with
an opaque base colour" line. That last warning looks at the base colour factor;
the texture alpha is real (see above), so it is a flag to look at in the
browser, not a defect found.

## Grip check

`node --import tsx scripts/characters/verify-mpfb-grip.mjs <staged glb>` ran
clean on all three (its assertions: thumb-to-index under half the palm length
after the closed-grip pose, and left/right agreement):

| Candidate | Thumb-index L / R | Palm length |
| --- | --- | --- |
| Female 01 | 0.0331 / 0.0331 m | 0.0939 m |
| Male 08 | 0.0305 / 0.0305 m | 0.0956 m |
| Male 12 | 0.0305 / 0.0305 m | 0.0956 m |

So the finger convention flexes toward the grip and both hands are symmetric.
The check measures joints, not skin contact.

A contact-sheet read of the intake thumbnails shows a clean T-pose, palms down,
hair and lashes visible on Female 01, textures correctly mapped on all three.

## Not proven (needs a browser or a person)

- Normal-map convention (DirectX versus OpenGL green channel) was not tested;
  look at lighting on the jacket seams and face in the bake-off.
- Hair-card sorting: BLEND may flicker against the head from some angles; the
  fallback is `MASK` at 0.5 (alpha is mostly 0 or near 1). Not tested in the
  viewer.
- Skin contact in grip poses and overhead poses (the bake-off's five poses and
  collision audit), and shoulder deformation after the A-to-T bake.
- Mixamo locomotion retarget look: the Rocketbox spine has natural curvature
  (Spine2 points about 18 deg back from vertical, head about 13 deg forward),
  so Mixamo local rotation tracks land on a slightly different posture than on
  X Bot. Joint frames match the convention; the posture difference is not
  measured in motion.
- Face: lips, eyes and eyelids are frozen (facial bones removed); not checked
  whether the neutral expression reads well in a close camera.
- Runtime in the app (draw cost of 3 materials, hair alpha at 1024) not measured.

## Reproduce

Source tree is the Rocketbox repo at the commit above, kept at
`E:/3D-Models/avatar-hunt-2026-10-23/rocketbox/` (outside the repo).

```powershell
$R = "E:/3D-Models/avatar-hunt-2026-10-23/rocketbox/Assets/Avatars/Adults"
$G = "E:/3D-Models/avatar-hunt-2026-10-23/glb"
& "C:/Program Files/Blender Foundation/Blender 5.0/blender.exe" --factory-startup --background --python-exit-code 1 `
  --python scripts/avatar-hunt/rocketbox-to-tka.py -- `
  --fbx $R/Female_Adult_01/Export/Female_Adult_01.fbx --textures $R/Female_Adult_01/Textures `
  --output $G/rocketbox-female-adult-01.glb --report $G/rocketbox-female-adult-01.json `
  --name rocketbox-female-adult-01
$I = "E:/3D-Models/avatar-hunt-2026-10-23"
pnpm run characters:intake -- --source $G/rocketbox-female-adult-01.glb `
  --provenance $I/intake/female-adult-01.provenance.json `
  --output $I/intake/rocketbox-female-adult-01 --stage-bakeoff
node --import tsx scripts/characters/verify-mpfb-grip.mjs `
  E:/tka-platform/static/models/avatars/bakeoff/intake-hunt-rocketbox-female-adult-01.glb
```

Repeat with `Male_Adult_08` and `Male_Adult_12` (texture prefix and slots are
discovered by the script). Per-avatar conversion reports (full bone list,
parents, rename map, angles, weights, textures) are
`E:/3D-Models/avatar-hunt-2026-10-23/glb/rocketbox-<name>.json`.
