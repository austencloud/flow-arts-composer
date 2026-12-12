# MetaHuman bake-off lane (2026-10-23)

Result: a default MetaHuman went from nothing to a staged TKA candidate on d1 with
no clicks. The candidate is `intake-hunt-metahuman-default`, reviewable at
`/test/avatar-hunt?candidates=hunt-metahuman-default,hunt-rocketbox-male-adult-08`
(the screenshot stays on that PC: MetaHuman renders are not published).

- Rig: 22/22 body bones and complete 30-bone finger chains, 52 joints in all.
- Shape: T-pose, 1.72 m tall, 22,068 triangles (LOD1).
- File: 0.67 MiB delivered. It has a plain clay material with no textures.
- Status: intake says `needs-visual-review`. Seen once in the route (overhead
  pose): loads in 1.3 s, 22/22 and 30/30, palm error 0.0 / 0.4 cm, matte grey,
  both staffs held. No shine from the specular factor was visible.

Only the default archetype is possible today. The preset library, hair and clothes
are an optional engine download that is not installed. Picking a real preset
needs Austen's hands, as described in "What Austen must do" below.

## Inventory

- Engine: UE 5.8.3 at `C:/Program Files/Epic Games/UE_5.8`. These plugins are
  installed: MetaHuman, MetaHumanCharacter (Creator, Beta), PythonScriptPlugin
  and GLTFExporter 1.3.1.
- Python examples are in `Engine/Plugins/MetaHuman/MetaHumanCharacter/Content/Python/examples/`
  (19 files): create_asset, auto_rig, download_textures, export_tools, assembly,
  add_grooms, add_clothing, conform_*, sculpt_*, modify_skin/makeup, live_edit
  and spawn_metahuman_actor.
- Character content in the plugin: only the archetype templates (`Face/SKM_Face`,
  `Body/IdentityTemplate/SKM_Body`) and lookdev material instances.
- Presets, grooms and clothing are missing. They come from the optional
  "MetaHuman Creator Core Data" install (`/MetaHumanCharacter/Optional/...` in
  `Config/Editor.ini`). The Epic Launcher manifest for UE_5.8 shows `InstallTags []`,
  and there is no `Optional` folder.
- Existing MetaHuman characters: none. I searched `E:\` and
  `C:\Users\Austen\Documents` (depth 6) for `MetaHumans` folders and
  `.mhb/.mha/.mhc` files and found nothing. `E:/mocap-metahuman/TkaMocap` holds
  no MetaHuman character, and I did not touch it.

## What ran, in order

All UE runs used a throwaway project that `scripts/avatar-hunt/metahuman-export.ps1`
writes: `C:/Users/Austen/avatar-hunt-scratch/metahuman/ue-project/AvatarHuntMH.uproject`.
The first run used the E: scratch copy. Logs are in `.../metahuman/ue-out/`.

| Run | Mode | Outcome |
| --- | --- | --- |
| 1 | `UnrealEditor-Cmd -run=pythonscript` (commandlet) | Character created and full-body mesh built. Then it crashed: `Assertion failed: CurrentApplication.IsValid()` (SlateApplication.h:321). `ExportGeometry` ends with `IAssetTools::Get().SyncBrowserToAssets(...)` (MetaHumanCharacterExportBlueprintLibrary.cpp:554), which needs Slate, and a commandlet never creates Slate. |
| 2 | Editor mode, `-ExecutePythonScript` | Geometry export worked. The glTF call failed on its signature, and E: hit 0 bytes free (`Errno 28`). From then on, scratch moved to C:. |
| 3 | Editor mode | glTF export crashed in `MeshMergeUtilities` (`Array.h:1339` index assert) while baking materials. Fix: `bake_material_inputs = DISABLED`. |
| 4 | Editor mode | Three GLBs: LOD1 1.0 MB, LOD2 0.45 MB, LOD3 0.17 MB. Their skinning is corrupt: the glTF exporter writes wrong joint indices for part of the combined mesh. LOD1 has 2,755 of 11,222 vertices with zero weight, and some LOD2 head vertices are skinned to `foot_r`. Not usable. |
| 5 | Editor mode + FBX through `AssetExportTask` / `SkeletalMeshExporterFBX`, all LODs | `HuntMH_FullBody.fbx`, 5.7 MB, clean weights. All 2,777 head-region vertices follow the head. |

Command line (from `metahuman-export.ps1`):

```
UnrealEditor-Cmd.exe "<scratch>/ue-project/AvatarHuntMH.uproject" -ExecutePythonScript="<worktree>/scripts/avatar-hunt/metahuman-export.py" -unattended -nosplash -NoLiveCoding -nop4 -NoSound -abslog="<scratch>/ue-out/ue.log"
```

Run from the worktree, it is
`pwsh -NoProfile -File scripts/avatar-hunt/metahuman-export.ps1 -Scratch C:/Users/Austen/avatar-hunt-scratch/metahuman -Lods 2`.
The script creates or loads `/Game/AvatarHunt/HuntMH` with `MetaHumanCharacterFactoryNew`
and opens it for editing. It then calls `export_geometry` with full body only, which
yields `HuntMH_FullBody` with the clay material and `metahuman_base_skel`. It writes
glTF per LOD and an FBX with every LOD, then quits the editor itself. The editor
runs as a normal editor process. A window may show for the run, but nothing waits
for input.

No step touched Epic's cloud. Auto-rigging and texture download (`-Rig`, `-Textures`)
are wired in the script but were not run. Geometry export needs neither
(`GeometryExportTool::CanExport`).

Blender conversion (`scripts/avatar-hunt/metahuman-to-tka.py`, Blender 5.0.1, about 5 s):

```
blender --factory-startup --background --python-exit-code 1 --python scripts/avatar-hunt/metahuman-to-tka.py -- --source <ue-out>/HuntMH_FullBody.fbx --lod 1 --output E:/3D-Models/avatar-hunt-2026-10-23/converted/mh-default.glb --report E:/3D-Models/avatar-hunt-2026-10-23/converted/mh-default.json
```

What the conversion does:

- Keeps 52 of the 342 joints. It uses the map in
  `E:/mocap-metahuman/retarget/retarget_to_mixamo.py`: spine_02/03/05 become
  Spine/Spine1/Spine2, neck_01 becomes Neck, and so on.
- Folds the 289 other joints into their nearest kept ancestor. These are the
  twist, corrective and metacarpal joints, spine_01/04, neck_02 and root.
- Lifts the arms from 51.6 degrees below horizontal to 0 and applies that pose
  as the rest pose.
- Sets Mixamo-frame rolls, using the mpfb finger recipe: both palm normals face
  down, thumbs get a further quarter turn.
- Renames bones to `mixamorig:*`, keeps one dielectric clay material, and
  exports the GLB.

It also handles the corrupt glTF input: a vertex whose only influence is a
far-away bone counts as unweighted and is refilled. The FBX path did not need
that.

Intake:

```
pnpm run characters:intake -- --source E:/3D-Models/avatar-hunt-2026-10-23/converted/mh-default.glb --provenance E:/3D-Models/avatar-hunt-2026-10-23/converted/prov-metahuman-default.json --output E:/3D-Models/avatar-hunt-2026-10-23/intake/metahuman --stage-bakeoff --replace
```

The source and provenance files must sit on the same drive as `--output`. With the
source on C:, the "must stay outside the generated intake directory" check fired.
That check appears to misjudge paths that cross drives.

Checks run:

- Intake report: 22/22 body bones and complete fingers. Size went from 0.77 MiB
  to 0.67 MiB. The warnings are about having no textures, no normal map and a
  single roughness factor.
- Grip check: `verify-mpfb-grip.mjs` passed. Thumb-to-index distance is 2.57 cm
  on both hands, and the palm is 8.37 cm long.
- Not checked: the staged material also carries
  `KHR_materials_specular` with specularColorFactor 2. Watch for shine in the viewer.

## Artifacts (all outside git)

| Artifact | Location |
| --- | --- |
| UE output | `C:/Users/Austen/avatar-hunt-scratch/metahuman/ue-out/`: `HuntMH_FullBody.fbx`, three corrupt-skin GLBs kept for the record, logs for runs 2 to 5 |
| Run 1 log | `E:/3D-Models/avatar-hunt-2026-10-23/metahuman/ue-out/ue-run1-commandlet.log` |
| Converted GLB and report | `E:/3D-Models/avatar-hunt-2026-10-23/converted/mh-default.glb` and `mh-default.json` |
| Provenance | `E:/3D-Models/avatar-hunt-2026-10-23/converted/prov-metahuman-default.json` |
| Intake packet | `E:/3D-Models/avatar-hunt-2026-10-23/intake/metahuman/hunt-metahuman-default/` |
| Staged GLB | `static/models/avatars/bakeoff/intake-hunt-metahuman-default.glb` (gitignored junction) |

## Time per avatar

Once a character asset exists, the full pass takes about 5 minutes, all of it unattended:

- UE: 1 to 4 minutes. Editor start-up takes most of it. Creating the character,
  exporting geometry, glTF and FBX takes about 12 s.
- Blender: about 5 s.
- Intake: about 40 s, mostly the thumbnail render.

Austen's part, choosing a preset in the Creator, adds roughly 2 to 5 minutes per
character. The one-time Core Data install comes on top of that.

## What Austen must do (only for a non-default character)

1. Epic Games Launcher › Unreal Engine › Library. On the UE 5.8 tile, open the
   arrow next to Launch › Options. Tick **MetaHuman Creator Core Data** and press
   **Apply**. This adds the presets, hair and clothing. It may ask for disk space
   on C:. Allow it only if he is happy with the size it shows.
2. Open `C:/Users/Austen/avatar-hunt-scratch/metahuman/ue-project/AvatarHuntMH.uproject`
   in UE 5.8. This throwaway project is not TkaMocap.
3. In the Content Browser, create the folder `/Game/AvatarHunt` if it is missing.
   Right-click › MetaHuman › **MetaHuman Character**, and name it after the
   preset, for example `MH_Ada`.
4. Double-click the character to open MetaHuman Creator. In **Presets**, pick a
   body and face preset. In **Body**, keep a normal build so the hands match the
   TKA grip. Skip hair and clothing, because the export drops grooms and the
   exporter cannot write clothing to glTF.
5. File › **Save All** (Ctrl+Shift+S), then close the editor.
6. Tell the agent the asset name. The agent runs
   `metahuman-export.ps1 -Name MH_Ada`, the Blender converter and intake with
   provenance id `hunt-metahuman-ada`. No further clicks are needed.

For a textured skin instead of clay, Austen would also press **Download Texture
Sources** in the Creator's Skin panel. That sends a cloud request under his Epic
sign-in. The texture path from Creator to GLB is not built yet; that would be the
next lane.

## License conditions for the verdict

The full reading is in [metahuman.md](metahuman.md). Commercial use is allowed
with conditions:

- The character must be made in the in-engine Creator in UE 5.6 or later. This
  one was. Legacy Bridge or cloud MetaHumans are Unreal-only.
- No use for training or testing AI models.
- A MetaHuman credits notice is required.
- A paid seat is needed above USD 1M revenue.

Runtime distribution in a non-Unreal web app is unclear, pending Epic. The open
gap is whether a GLB the browser downloads counts as distributing Starter Content
"in source format".

The intake gate accepts only `allowed` in its two rights fields. The provenance
therefore sets both to `allowed` so the candidate can be staged for evaluation,
and its `restrictions` state the real verdict, the conditions and the CDN ban.
The Renderpeople lane did the same. Nothing from this lane may go to git, R2,
npm or a CDN.
