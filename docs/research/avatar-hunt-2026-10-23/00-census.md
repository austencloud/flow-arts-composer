# Avatar Hunt census, 2026-10-23

What ships, who consumes it, and what a new avatar must satisfy. Read-only survey;
each claim cites a file I read. `SC` means
`node_modules/@austencloud/scene-3d/src/lib` in this worktree (a pnpm link to
`E:/tka-platform`). Cross-references, not repeated here:
[bake-off](../../archive/swarm-2026-10-14/research/avatar-source-bakeoff-2026-08-28.md),
[MPFB proof](../mpfb-proof-2026-09-08.md),
[character playground](../character-playground.md),
[intake README](../../../scripts/characters/README.md).

## 1. Every avatar shipped today

### 1.1 Which catalog is authoritative

- The app installs `@austencloud/scene-3d` 0.1.6 (`node_modules/@austencloud/scene-3d/package.json:3`;
  `package.json:331` pins `^0.1.6`). Catalog: `SC/config/avatar-definitions.ts` (217 lines).
- `E:/shared-packages/packages/scene-3d/` also says 0.1.6, but its
  `avatar-definitions.ts` is an older 144 lines: no `AVATAR_REVISIONS`, no
  `availability` field, no `personal-metaperson`. Same version string, different
  content. Use the installed copy as truth for what the app serves.
- Deployed URL: `https://assets.tkaflowarts.com/models/avatars/<version>/<id>.glb.bin`
  (installed lines 9-34). Default version `v2026-07-23-r1` (line 10); `ch01` and
  `ch12` use `v2026-09-04-r1` (lines 24-27), re-exported with the body material
  OPAQUE to fix a transparent-pass tear. Thumbnails:
  `…/models/avatars/thumbnails/<id>.webp` (`src/lib/shared/3d/constants/r2-cdn.ts:28-30`).
  Default id `x-bot` (line 217).

### 1.2 The 16 deployed characters

Sizes: `E:/tka-platform/static/models/avatars/_optimized/` (`ls -l`, dated 2026-09-04).
Presentation tags: `src/lib/shared/3d/config/character-presentation.ts:14-32`.
Every catalog description reads "Mixamo …"; display names are the catalog's.

| id | Name | Source | R2 version | Local size | Presentation |
| --- | --- | --- | --- | ---: | --- |
| x-bot | X-Bot | Mixamo X Bot | v2026-07-23-r1 | 1.79 MB | masculine |
| y-bot | Y-Bot | Mixamo Y Bot | v2026-07-23-r1 | 2.19 MB | feminine |
| remy | Remy | Mixamo Remy | v2026-07-23-r1 | **34.46 MB** | masculine |
| ch26 | Character 26 | Mixamo ch26 | v2026-07-23-r1 | **60.33 MB** | feminine |
| ch01 | Marcus | Mixamo ch01 | v2026-09-04-r1 | 2.43 MB | masculine |
| ch07 | Jade | Mixamo ch07 | v2026-07-23-r1 | 3.49 MB | feminine |
| ch10 | Viktor | Mixamo ch10 | v2026-07-23-r1 | 3.51 MB | masculine |
| ch12 | Luna | Mixamo ch12 | v2026-09-04-r1 | 3.45 MB | feminine |
| ch18 | Nora | Mixamo ch18 | v2026-07-23-r1 | 2.45 MB | androgynous |
| ch21 | Felix | Mixamo ch21 | v2026-07-23-r1 | 4.11 MB | androgynous |
| ch22 | Maya | Mixamo ch22 | v2026-07-23-r1 | 4.18 MB | feminine |
| ch24 | Leo | Mixamo ch24 | v2026-07-23-r1 | 1.50 MB | masculine |
| ch34 | Suki | Mixamo ch34 | v2026-07-23-r1 | 2.96 MB | feminine |
| ch41 | Blake | Mixamo ch41 | v2026-07-23-r1 | 3.36 MB | androgynous |
| ch42 | Sage | Mixamo ch42 | v2026-07-23-r1 | 3.75 MB | masculine |
| ch44 | Quinn | Mixamo ch44 | v2026-07-23-r1 | 3.03 MB | androgynous |

Local total 130.6 MB. Two things qualify the "1.4 to 4 MB roster" figure:

- **remy (34 MB) and ch26 (60 MB) are not optimized locally.** Parsing their GLB
  headers with `scripts/lib/glb-measure.cjs`: no `EXT_texture_webp`, 21 and 6
  images, `KHR_materials_specular` present; ch01 has `EXT_texture_webp`.
  `scripts/optimize-avatars.mjs:25` only matches `^ch\d+\.glb$`, so it never touches
  `remy`, `x-bot` or `y-bot`. I did not check the R2 copies (no network use).
  `docs/reference/desktop-offline-bundle.md:87` says "the ch26 character alone is
  60 MB", matching the local file.
- **Name mismatch, unresolved.** The intake manifest lists Mixamo "Kate" as
  `Ch21_nonPBR` (`bakeoff/intake-manifest.json`, entry `kate`), yet shipped `ch21`
  is shown as "Felix". Display names may not track Mixamo's numbering.

### 1.3 Deployed filter

- `src/lib/shared/3d/config/deployed-characters.ts:10-12` (the file is named
  `deployed-characters.ts`, not `deployed-avatars.ts`) filters
  `CHARACTER_DEFINITIONS` to `availability !== "local-evaluation"`.
  `CHARACTER_DEFINITIONS` is just `AVATAR_DEFINITIONS` re-exported
  (`src/lib/shared/3d/domain/character-model.ts:17-19`).
- The one local-evaluation entry in the package is `personal-metaperson` ("Austen",
  `/models/avatars/bakeoff/personal-metaperson.glb`, installed lines 168-177), added
  only when `import.meta.env?.DEV === true` (line 194). Unreal's catalog tool
  evaluates the module with `DEV=false` and skips such entries
  (`unreal/Shared/Tools/character-catalog.mjs:35-37,53`).
### 1.4 Local-evaluation catalog (not shipped)

`E:/tka-platform/static/models/avatars/bakeoff/intake-manifest.json` (schema 1,
updated 2026-09-14): **34 staged candidates**. The folder holds 36 GLBs: those 34,
the mutable `intake-current.glb` slot, and `personal-metaperson.glb`.

| Group | Count | Size range | Rig result in manifest |
| --- | ---: | --- | --- |
| MakeHuman MPFB, CC0 assets, seeded (includes `mpfb-proof`) | 26 | 2.23 to 3.45 MB | 22/22 body, fingers complete |
| Adobe Mixamo (kate, kaya, leonard, michelle) | 4 | 1.38 to 4.34 MB | 22/22, fingers complete |
| Meshy text-to-3D + Meshy rig (juniper, rosa, sol) | 3 | 2.97 to 3.13 MB | 22/22, **fingers incomplete** (only these three) |
| Meshy mesh + Mixamo rig (marcus) | 1 | 2.65 MB | 22/22, fingers complete |
| MetaPerson personal photo export | 1 | 12.15 MB | 73 joints, all 30 fingers (bake-off doc) |

The MetaPerson export is evaluation-only (bake-off doc, "Decision"). MPFB assets are
CC0, MPFB code is GPL (MPFB proof, "Reproduce"). None of the 34 has been promoted.

## 2. Every consumer

### 2.1 Web (the product)

Everything funnels through `Avatar3D` / `PerformerRig` → `AvatarSkeletonBuilder` →
`loadSharedGltf`. The offscreen worker renderer uses the same builder
(`src/lib/shared/3d/worker-renderer/worlds/worker-performer.ts`).

| Consumer | Evidence | Avatars |
| --- | --- | --- |
| Shared viewer, performer hub, picker | `src/lib/shared/3d/components/` (`Viewer3DScene.svelte:987` passes `weldGrip`); `CharacterSettingsPanel.svelte:12,54` lists `DEPLOYED_CHARACTER_DEFINITIONS` | all 16 |
| Public Composer page demo | `src/routes/(public)/composer/_components/Composer3DViewerDemo.svelte:35` | picker roster |
| Public sequence viewer, Stage | `src/lib/shared/sequence-viewer/**`; `docs/architecture/unreal-composer-viewer.md:5` says both share `Viewer3DCanvas` | all 16 |
| Village | `src/lib/features/village/engine/village-world.ts:60-65` draws a random id from `options.avatarModels` | all 16 |
| Museum web scenes and game | `src/lib/features/museum/services/museum-village-manager.ts:30-34` hard-codes the 16 ids; `components/game/Museum3DScene.svelte` | all 16 |
| Flow Fest jam `/test/flow-fest-jam` | `src/routes/test/flow-fest-jam/+page.svelte:17,228` passes `avatarModels: DEPLOYED_CHARACTER_IDS` | all 16 |
| Learn previews, quiz, creators, labs, coven hub | grep of `Character3D\|Avatar3D\|PerformerRig` finds 55 non-test files across `features/learn,lab,creators,coven-hub,stage` | all 16 |
| Character playground `/test/character-playground` | mounts `Viewer3DFullscreen` with `weldGrip` on; local MPFB intakes added via `character-catalog-context.ts`; main-thread renderer because local ids are absent from the worker catalog (playground doc) | 16 + staged intakes |
| Rig labs `staff-grip`, `grip-lab`, `walk-lab`, `negative-space-reach`, `mocap-clip`, `poi-tether` | `src/routes/test/*`; `staff-grip` and `ShoulderProbe.svelte` call the services directly | mostly x-bot |

`/test/avatar-bakeoff` is now only a `+server.ts` redirect.

### 2.2 Unreal ports (experimental)

`*58` folders on `E:/` (UE 5.8): `FlowFestEmbodiment58`, `FlowFestLiveMotion58`,
`FlowFestNative58`, `MuseumGameAnimated58`, `MuseumGameMovement58`,
`MuseumGameNative58`, `MuseumGamePerformance58`, `MuseumGameWorld58`,
`MuseumNativeExhibit58`, `MuseumRuntimeMotion58`.

- **They reuse the same 16 deployed GLBs.** `unreal/Shared/Tools/character-catalog.mjs:47-71`
  reads the installed scene-3d catalog, drops `local-evaluation`, and maps each id to
  `static/models/avatars/_optimized/<id>.glb`. `runtime-rig-catalog.mjs:5-14` hashes
  those files so imported motion binds to the exact source rig.
- On disk: `E:/MuseumGameAnimated58/Project/Content/Data/characters.json` lists 16
  characters (x-bot first, `/Game/FlowFest/Characters/x_bot/SK_x_bot`, with Idle,
  Walk, Run and `Flow_*` animations); `Content/FlowFest/Characters/` holds
  `ch01…ch44`, `remy`, `x_bot`, `y_bot`.
- Runtime is `unreal/Shared/FlowArtsRuntime` (`docs/architecture/unreal-composer-viewer.md:124`).
  The Composer Unreal viewer's first cast is a single `ch01` (same doc, line 95).
- MetaHuman appears only in mocap: the real-poi spec retargets MetaHuman Body
  Tracker output to X Bot (`docs/superpowers/specs/active/2026-10-22-real-poi-design.md:140-142`).
  No MetaHuman is a performer.

### 2.3 What matters most

The web viewer family is the product: every consumer in 2.1 loads the same R2 GLBs through one builder, so section 3 is the binding contract. Village, museum and Flow Fest use the roster as crowd pools, where file size and instance cost matter most. The playground is the evaluation harness. Unreal reuses the web files and adds no avatar requirement; it is experimental (status line of `unreal-composer-viewer.md`).

## 3. The technical contract

### 3.1 Loader

- One module-level bare `new GLTFLoader()` (`SC/services/shared-gltf-cache.ts:28`);
  `AvatarSkeletonBuilder.loadModel` calls `loadSharedGltf` (`AvatarSkeletonBuilder.ts:155`).
  `LegAnimator.ts:257` and `SeatedAudienceLoader.ts:72` are bare too. In `src/`, Draco,
  Meshopt and KTX2 appear only in environment and water scenes
  (`WinterScene.svelte:59`, `CosmicStage.svelte`, `TrenchGallery.svelte:84-86`).
  Confirmed: **avatars get no Draco, Meshopt or KTX2.** WebP textures work
  (`EXT_texture_webp`).
- **Runtime texture cap is 1024 px**: `MAX_AVATAR_TEXTURE_DIMENSION`
  (`shared-gltf-cache.ts:33`), applied after decode at lines 97-130. The intake
  `--texture-size 2048` option (README, "Texture size") adds download bytes but the
  browser still shows 1024.
- Parsed scenes are cached per URL and cloned per performer
  (`cloneSharedSkinnedScene`, line 446); materials cloned, geometry shared.

### 3.2 Body bone mapper (22 bones)

Alias table: `SC/services/implementations/AvatarSkeletonBuilder.ts:37-78`. Type:
`SC/services/contracts/IAvatarSkeletonBuilder.ts:17-39`.

- Bones: `Hips, Spine, Spine1, Spine2, Neck, Head`; `LeftShoulder, LeftArm,
  LeftForeArm, LeftHand` (and Right); `LeftUpLeg, LeftLeg, LeftFoot, LeftToeBase`
  (and Right).
- Aliases: Mixamo exact names; Unreal (`pelvis`, `clavicle_l`, `upperarm_l`,
  `lowerarm_l`, `hand_l`, `thigh_l`, `upperleg_l`, `lowerleg_l`, `foot_l`,
  `ball_l`); Blender (`shoulder.L`, `arm.L`, `forearm.L`, `hand.L`, `thigh.L`,
  `shin.L`, `foot.L`, `toe.L`); `l_arm`-style; `LeftUpperArm`, `LeftLowerArm`,
  `LeftUpperLeg`, `LeftLowerLeg`, `LeftToe(s)`; spine aliases `spine1/2/3`, `chest`,
  `upper_chest`; hips aliases `hip`, `root`.
- Namespaces: `normalizeBoneName` (`SC/services/bone-name-normalization.ts:25-37`)
  lowercases and strips `mixamorig:`, `mixamorig12:`, `mixamorigN` and any `word:`
  prefix. three.js deletes `:` on load, so `mixamorig:Hips` arrives as
  `mixamorigHips`; the regex covers both.
- Precedence (`mapBoneToMap`, lines 258-291): exact canonical names, then aliases,
  then a **substring `includes` fallback**. Hazard: `root` and `hip` aliases for
  Hips, and `spine1` shared between Spine and Spine1, can mis-map an unusual rig
  without an error. Intake only counts mapped names.
- The builder keeps the **largest** skeleton among skinned meshes (lines 193-223),
  since outfit meshes carry reduced skeletons.

### 3.3 Finger bones: 30

`FINGER_BONES` (`SC/domain/models/GripPose.ts:20-26`): `Thumb1-3, Index1-3,
Middle1-3, Ring1-3, Pinky1-3`, 15 per hand, **30 total**. Aliases
(`AvatarSkeletonBuilder.ts:89-101`): `LeftHandThumb1` (Mixamo), `L_Thumb1`
(characters3d.com), `thumb1_l` (Unreal). `buildFingerChains` (lines 346-395)
returns `null` if **any one** of the 30 is missing and warns once (line 125); there
is no partial mode. Intake also renames `index_01_l`-style names to
`LeftHandIndex1` (`scripts/characters/character-glb.mjs:47-62`).

### 3.4 Arm and leg IK, rest pose, axes

- Arm chains: `LeftArm → LeftForeArm → LeftHand`, same on the right
  (`AvatarSkeletonBuilder.ts:297-308`). Leg chains: `UpLeg → Leg → Foot`
  (327-334). `Shoulder` is mapped but not in the two-bone chain.
- `buildTwoBoneChain` (`SC/services/leg-geometry.ts:24-57`) records segment lengths
  and each bone's rest direction in its parent's space from the loaded bind pose;
  its comment says to call it on a rig "posed at rest".
- **Rest pose: the code never checks T-pose versus A-pose.** It measures whatever
  bind pose loads. The pipeline assumes T-pose in practice: intake README step 1
  says Mixamo "FBX Binary, T-pose", and Mixamo rejected Meshy's A-pose, so
  `meshy-tpose-bake.py` bakes a T-pose first (README, "Give a Meshy performer finger
  bones"). Whether an A-pose rig works is unproven here.
- **Finger flexion is positive local X.** The square-grip preset stores curls as
  X-axis quaternions (`SC/data/grip-poses/staff-grip-poses.ts`, e.g. `Index1
  [0.6088,0,0,0.7934]`); `FingerAnimator.createHandState` derives each bone's hinge
  axis from that preset with a `(1,0,0)` fallback (`FingerAnimator.ts:326-336`).
  The right hand uses mirrored quaternions `[x,-y,-z,w]` (`GripPose.ts:50-54`) but
  keeps positive-X flexion. So finger **bone roll** must make local +X the flexion
  axis toward the palm. Names alone are not enough: MPFB's Mixamo-named bones curled
  away from the staff until `mpfb-proof.py:151-175` aligned each finger roll to the
  palm normal and added a mirrored quarter turn to the thumb (`handFrameVersion: 2`;
  playground doc "Thumb frame correction"; MPFB proof lines 48-51).
- The thumb is the weakest point: `FingerAnimator.ts:115-120,508` tries bounded
  alternative thumb bases when the authored pose leaves the thumb outside the grip.

### 3.5 Finger animator, palm socket, grip weld (staff and poi)

- `AvatarAnimator.calibrateGrips` (`AvatarAnimator.ts:2495+`) needs both arm chains
  and `fingerChains`. It reads `Index1`, `Middle1`, `Pinky1` and `Thumb1` origins in
  hand space: longitudinal = wrist to `Middle1`, transverse = `Index1` to `Pinky1`,
  palm normal toward the thumb, palm centre at 0.65 of wrist-to-`Middle1`
  (`PALM_CENTER_FRACTION`, line 65). It also uses `Index2/3` and `Middle2/3` for the
  shaft channel. Socket offsets are 8 mm (`SC/services/geometry/CylindricalGripGeometry.ts:3-4`).
- With no finger rig, calibration is skipped, `getPalmWorldPoint` returns `null`
  (`AvatarAnimator.ts:769-778`), and `Avatar3D.applyContactLock`
  (`Avatar3D.svelte:621-690`) leaves the prop uncorrected, so it floats. The three
  Meshy-only candidates are exactly this case (README).
- `weldGrip` (`Avatar3D.svelte:203,318,652-690`): default `false`. On, it rotates
  the prop so the staff's -Y (pinky end) lies on the achieved knuckle line
  (`getKnuckleLineWorld`, `AvatarAnimator.ts:786`) and moves the grip point to the
  palm with no clamp. Off, the correction is clamped to `CONTACT_LOCK_MAX = 0.06` m
  (line 556). The viewer defaults it off (`Viewer3DCanvas.svelte:222`); the
  playground turns it on.
- Poi: `Poi3D.svelte` puts the handle at the prop origin and the string along +Y,
  using the same prop anchor and palm correction. The package has no extra
  poi-specific bone requirement, so poi needs what staff needs: arm chain, palm
  point, 30 finger bones. This is an inference from the prop and anchor code; I did
  not trace a poi frame end to end.

### 3.6 Animation retarget

- There is no per-avatar retarget asset and no shared-skeleton file. Mixamo clips
  load once (`loadSharedAnimation`, `shared-gltf-cache.ts:330`) and bind to the
  current character **by track name**: `KNOWN_PREFIXES = ["mixamorig1","mixamorig:",
  "mixamorig",""]` (`LocomotionAnimator.ts:254`), `remapClipToSkeleton` (311), and
  `detectModelPrefix`/`hasRig` (1381-1410), which need both `<prefix>Hips` and
  `<prefix>LeftUpLeg`.
- **Locomotion therefore needs Mixamo-canonical bone names**, not just the IK
  aliases. A `pelvis`/`thigh_l` rig maps for IK but its walk clips bind to nothing.
  Intake's `canonicalImportedJointName` (`character-glb.mjs:47-62`) renames only
  `spine_01-03`, `thigh_*`, `calf_*` and finger names, while the pass/fail gate uses
  the wider IK aliases, so an Unreal-named rig could pass intake yet not walk.
  (Inference from two code paths; not exercised.)
- Per rig, the clip is also baked for contact-preserving legs
  (`ContactRetargeter.ts`) and arm clearance (`ArmClearanceRetargeter.ts`) from the
  avatar's measured limb lengths, so proportions are handled; names and hinge
  directions are not. Hips quaternion tracks and non-Hips position/scale tracks are
  stripped (`LocomotionAnimator.ts:311-466`).
- Staff and sequence arms come from the IK solver, not clips. Clips drive idle, walk,
  run, jump, crouch and gait in village, museum and Flow Fest.

### 3.7 Height, scale, orientation

- **Not a fixed 1.8 m.** `Avatar3D` scales each model to the user's height:
  `avatarHeight = cmToUnits(userProportionsState.heightCm)` (`Avatar3D.svelte:769`),
  then `setHeight` (lines 873, 1230) divides by the model's bounding-box height
  (`AvatarSkeletonBuilder.ts:477-483`). Default is 190.5 cm
  (`SC/config/user-proportions.ts:171`); `BASE_MODEL_HEIGHT_CM = 188` is the X-Bot
  baseline for grid math (line 51). The 1.8 m figure belongs to the retired bake-off
  route (bake-off doc line 45). The bounding box includes hair, hats and stray
  geometry, so it must be honest.
- Feet: the unscaled `minY` becomes `feetOffset` (`setScale`, lines 442-463).
- Metres, Y-up (`SC/scale/scale-constants.ts:4-11`). FBX sources need the +90 degree
  X root rotation baked before glTF export (`scripts/avatar-bakeoff/convert-candidate.py:42-52`).
  A `.glb` input to intake is **copied unchanged** (`character-tools.mjs`
  `normalizeCharacterSource`), so it must already be Y-up with no object-level
  rotation.
- `setScale` zeroes root position and rotation (`AvatarSkeletonBuilder.ts:448-450`),
  discarding any authored root transform; facing is a parent group
  (`rotation.y={facingAngle}`, `Avatar3D.svelte:2210`). Assume glTF forward (+Z).

### 3.8 Payload budget and optimizer

- `scripts/optimize-avatars.mjs` → `scripts/lib/optimize-character-glb.mjs`: resize
  (default 1024; 512/1024/2048/4096 allowed), WebP q85, resample, prune, dedup, then
  an alpha-mode pass and a gloss-to-roughness pass. **Deliberately absent**: weld,
  simplify, join (corrupt skin weights), Draco and Meshopt (no decoder).
- **No byte budget exists in code.** The 8 MB bar lives in the bake-off doc (line
  169) only. Intake reports size but never refuses on it. The sole numeric limit is
  a warning above 150,000 triangles (`character-glb.mjs:537`). Staged candidates run
  1.4 to 4.3 MB, MetaPerson 12.2 MB, and two shipped locals are 34 and 60 MB (1.2).

### 3.9 Intake tooling

`pnpm run characters:intake` (`package.json:121` → `scripts/characters/character-intake.mjs`).

1. **Provenance gate** (`character-provenance.mjs`): schema-valid sidecar, kebab-case
   id, `rights.commercialUse` and `rights.applicationRuntimeDistribution` both
   `"allowed"` (lines 134-141), at least one evidence record. The Mixamo example
   sets both to `unknown` so it fails on purpose.
2. FBX or GLB input; Blender required for FBX or thumbnails; existing output needs
   `--replace`; source must sit outside the output folder.
3. Normalize (FBX via Blender, GLB copied), then rename joints.
4. **Hard errors** (rejected, no optimized output; `character-glb.mjs inspectCharacterGlb`):
   invalid GLB; no skin; no skinned mesh; a skinned primitive lacking `JOINTS_0` or
   `WEIGHTS_0`; any of the 22 body bones unmapped. Run before and after optimizing,
   using the real `AvatarSkeletonBuilder` mapper.
5. **Warnings only** (selected): incomplete fingers, >150k triangles, missing normal/roughness maps, BLEND on opaque colour, specular-glossiness extension, textures under 1024 px.
6. Optimize, re-inspect, thumbnail, stage (`--stage-bakeoff`) to
   `bakeoff/intake-<id>.glb` and the manifest, write a promotion packet. Status is
   always `needs-visual-review`; nothing uploads or edits the catalog (README step 4).

Not checked by intake: rest pose, finger roll direction, locomotion bone names,
Y-up or facing, object-level root transforms, bounding-box sanity, byte size.
`verify-mpfb-grip.mjs` checks finger roll for MPFB only. Promotion is manual: upload
to R2, edit the catalog in `shared-packages`, publish and bump the package, add a
presentation label (compile-time guard, `character-presentation.ts:63`).

## Contract checklist

A candidate must answer yes to every item.

1. Rights sidecar marks commercial use and runtime distribution `allowed`, with
   evidence?
2. Readable by a bare `GLTFLoader` (no Draco, Meshopt, KTX2; WebP textures only)?
3. Binary glTF, Y-up, metres, feet near Y=0, no object-level rotation or scale on
   the skinned root, facing glTF forward?
4. Every skinned primitive has `JOINTS_0` and `WEIGHTS_0`, and one skeleton holds
   all bones?
5. All 22 body bones map (Hips through RightToeBase) with no mis-map from the
   `root`/`hip` aliases or the `includes` fallback?
6. All 30 finger bones present in Mixamo, `L_Thumb1` or `thumb1_l` naming?
7. Finger rolls give positive-X flexion toward the palm on both hands, thumb closes
   toward the index side (a grip check like `verify-mpfb-grip.mjs` passes)?
8. Mixamo-canonical bone names so walk, run, idle and crouch clips bind
   (`<prefix>Hips` and `<prefix>LeftUpLeg` exist)?
9. T-pose or near it, arms clear of the torso, legs nearly straight (A-pose unproven)?
10. Bounding box covers the body only, so the 190.5 cm scaling and feet offset hold?
11. Optimized file at most 8 MB (bake-off bar, unenforced), with the look carried by
    1024 px textures since the runtime caps there?
12. No skinned `BLEND` on solid materials, no specular-glossiness extension, intake
    report has zero errors, and five stress poses (neutral, overhead, cross-body,
    depth, low) look sound in the playground?
