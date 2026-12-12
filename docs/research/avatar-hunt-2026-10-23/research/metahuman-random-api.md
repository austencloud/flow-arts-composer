# MetaHuman random-character API map (UE 5.8.3)

Research date 2026-10-26. Read-only: engine source, engine Python examples, the launcher manifest and the existing headless pipeline were read; Unreal was not run. "Tested" means the existing pipeline (`scripts/avatar-hunt/metahuman-export.py` / `.ps1`) has already run it headless on this machine. Everything else is read from source and marked "source" or "inferred".

Engine root below: `C:/Program Files/Epic Games/UE_5.8/Engine`. MetaHuman Creator editor code: `Plugins/MetaHuman/MetaHumanCharacter/Source/MetaHumanCharacterEditor/`.

## 0. Ground rules that shape everything

- **Run mode.** Use the editor with a script: `UnrealEditor-Cmd.exe <uproject> -ExecutePythonScript=<py> -unattended -nosplash -NoLiveCoding -nop4 -NoSound` (tested). The commandlet route (`-run=pythonscript`) crashes on a Slate assert, because `export_geometry` calls `SyncBrowserToAssets` (tested). Treat every function below as "editor-with-script only". None of them needs a person clicking; the editor window just has to exist.
- **Edit session.** Every edit is wrapped in `subsystem.try_add_object_to_edit(character)` ... `subsystem.remove_object_to_edit(character)`, where `subsystem = unreal.get_editor_subsystem(unreal.MetaHumanCharacterEditorSubsystem)` (tested).
- **Cloud gates (source, `MetaHumanCharacterEditorSubsystem.cpp`, `MetaHumanCharacterExportBlueprintLibrary.cpp`).**
  - `can_build_meta_human` / `build_meta_human` need the character to be auto-rigged (cloud) and to have high-res texture sources (cloud).
  - `export_materials` needs high-res textures; `export_dcc` needs rig and high-res textures.
  - `export_geometry` needs neither. It writes the meshes with grey placeholder materials (`M_GrayTexture_Head/Eyes/Teeth/Body`, `M_Hide`) or clay on the full-body mesh (tested).
- **Cloud sign-in (source, `Plugins/MetaHuman/MetaHumanSDK/.../Cloud/MetaHumanCloudAuthentication.cpp`).** Epic Online Services login. It tries a stored persistent token first (`EOS_LCT_PersistentAuth`), then falls back to an Account Portal browser popup. `-NoMetaHumanAccountPortalLoginFallback` disables the popup. Email/password and exchange-code console variables exist, but entering a password is off-limits for an agent. Headless cloud calls therefore work only after Austen has signed in once interactively in the Creator (Auto-Rig or Download Texture Sources), which leaves a persistent token. Epic's docs and forum threads confirm a first-use login plus a one-time "MetaHuman consent" ([Epic forum, "Error, not logged in (5.6)"](https://forums.unrealengine.com/t/error-not-logged-in-5-6/2542895), [Epic getting-started doc](https://dev.epicgames.com/documentation/metahuman/getting-started-with-metahuman-creator-in-unreal-engine?lang=en-US)). A forum report also describes 300-second timeouts on these calls from some regions in 5.6 to 5.8 ([Epic forum](https://forums.unrealengine.com/t/metahuman-creator-in-editor-plugin-autorig-texture-download-fail-with-a-300s-http-timeout-server-error-from-non-us-regions-5-6-5-7-5-8-regression-from-5-5/2740392)).
- **Core Data.** Presets, grooms, the outfit, body textures and the local texture-synthesis model all live in Core Data, which is not installed (section 2).

## 1. Function list

Legend:

- **Mode:** "Editor+script" means it works with `UnrealEditor-Cmd -ExecutePythonScript`, not with `-run=pythonscript`.
- **Cloud:** whether the call needs Epic's cloud and a stored sign-in.
- **Core Data:** whether the optional Core Data download must be installed.

### 1a. Create and pick a preset

| Python | Mode | Cloud | Core Data | Notes |
| --- | --- | --- | --- | --- |
| `unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, path, unreal.MetaHumanCharacter, unreal.MetaHumanCharacterFactoryNew())` | Editor+script (tested) | No | No | Creates the default character. |
| `unreal.EditorAssetLibrary.duplicate_asset("/MetaHumanCharacter/Optional/Presets/<Name>", "/Game/.../<New>")` | Editor+script (inferred) | No | **Yes** | The practical Python way to "pick a preset". 29 presets ship in Core Data: Ada, Aera, Aoi, Asha, Bo, Bruce, Cameron, Celeste, Dominic, Etta, Grace, Isaiah, Jelena, Jorge, Kelvin, Lani, Lorenzo, Mateo, Mikel, Omari, Orlando, Sook-ja, Sunita, Trey, Tuya, Victor, Vivian, Walter, Zuri (from the launcher manifest). |
| `InitializeFromPreset` | Not exposed | - | Yes | C++ only (no UFUNCTION). The GUI's "apply preset". |

### 1b. Face identity: blend, conform, sculpt

| Python | Mode | Cloud | Core Data | Notes |
| --- | --- | --- | --- | --- |
| `subsystem.get_face_model_coefficients(character)` / `set_face_model_coefficients(character, coeffs)` | Editor+script (source) | No | No for the call itself; Yes for preset sources | Returns the face PCA coefficient array. **Random blend recipe:** open 2 to 4 duplicated presets for edit, read their coefficients, write a random convex combination into the target. Does not carry a preset's per-vertex delta (`GlobalDelta`), so blends are slightly smoother than the presets. |
| `subsystem.get_face_landmarks(character)` / `translate_face_landmarks(character, indices, deltas)` then `commit_face_state(character, state)` | Editor+script (source, engine example `sculpt_face.py`) | No | No | Landmark sculpting. Good for small random jitter (nose, jaw, brow). |
| `subsystem.import_from_face_dna(character, dna_path, unreal.ImportFromDNAParams())` | Editor+script (source, `conform_head.py`) | No | No | Conform to a DNA file. |
| `subsystem.import_from_template(character, mesh, unreal.ImportFromTemplateParams())`, `fit_state_to_target_vertices(...)`, `conform_to_target_meshes(...)`, `align_to_target_meshes(...)` | Editor+script (source) | No | No | Conform the head to a supplied mesh. Useful if heads come from elsewhere; not needed for random generation. |
| `subsystem.import_from_identity(character, identity)` | Editor+script (source, `conform_from_identity.py`) | No (the identity solve itself is local) | No | From a MetaHuman Identity asset (scan or photo). |
| `subsystem.track_face_landmarks_from_image(...)` | Editor+script (source) | No | No | Photo landmarks; not needed here. |
| `BlendFaceRegion`, `BlendBodyRegion` | Not exposed | - | - | C++ only. The GUI's per-region blend wheel. |
| `subsystem.compare_face_state(a, b)` | Editor+script (source) | No | No | Use it to reject near-duplicate faces. |

### 1c. Body shape

| Python | Mode | Cloud | Core Data | Notes |
| --- | --- | --- | --- | --- |
| `subsystem.get_body_constraints(character)` / `set_body_constraints(character, constraints)` / `commit_body_state(character, state)` | Editor+script (source, `sculpt_body.py`) | No | No | Each constraint has `name`, `b_is_active`, `target_measurement`, `min_measurement`, `max_measurement`. Constraint names include "Masculine/Feminine", "Fat", "Muscularity" and "Height" (135 to 220 cm), plus circumferences and lengths. Pick targets inside min/max. |
| `unreal.MetaHumanGeneratorSubsystemWrapper.reset_neck_to_body(character)` | Editor+script (source) | No | Yes (the Experimental MetaHumanGenerator plugin registers only with Core Data) | Re-seats the head on a changed body. Call after big body changes. |
| `subsystem.import_from_body_template(...)`, `conform_body`, `conform_body_to_target`, `set_body_joints`, `set_body_mesh`, `import_body_whole_rig` | Editor+script (source, `conform_body.py`) | No | No | Conform the body to an external mesh. Not needed for random people. |
| `SetMetaHumanBodyType`, `ResetParametricBody`, `SetBodyGlobalDeltaScale` | Not exposed | - | - | C++ only. Fixed body types are not scriptable; use parametric constraints. |

### 1d. Skin, eyes, makeup, teeth, lashes

| Python | Mode | Cloud | Core Data | Notes |
| --- | --- | --- | --- | --- |
| `subsystem.commit_skin_settings(character, unreal.MetaHumanCharacterSkinSettings)` | Editor+script (source, `modify_skin.py`) | No | Yes, for real textures | `skin.u` = lightness (0 light, 1 dark), `skin.v` = redness (0 cool, 1 red). `body_texture_index` 0 to 8, `face_texture_index` (also picks the face's high-frequency detail variant), `roughness` 0.85 to 1.15, freckles, accent regions. With Core Data, this synthesizes face albedo **locally** at 1024 (`Optional/TextureSynthesis/TS-1.3-F_UE_res-1024_nchr-153`, about 986 MB) and picks body maps from `Optional/BodyTextures`. Without Core Data it stays grey/clay. |
| `subsystem.commit_eyes_settings(character, settings)` | Editor+script (source) | No | No | Iris `primary_color_u` = temperature (0 cool, 1 warm), `primary_color_v` = brightness. Light blue (0.1, 0.9), dark brown (0.9, 0.1), hazel (0.7, 0.4), amber (0.8, 0.7). |
| `subsystem.commit_makeup_settings(character, settings)` | Editor+script (source) | No | No | Foundation, blush, lipstick, eye makeup. |
| `subsystem.commit_head_model_settings(character, settings)` | Editor+script (source) | No | Lash grooms need Core Data | Eyelash type, teeth shape and colour. |

Skin-tone table (lightness, redness) that spans realistic tones: very pale cool (0.06, 0.12), pale (0.10, 0.45), light rosy (0.18, 0.88), light warm (0.18, 0.75), medium neutral (0.50, 0.45), olive (0.50, 0.30), tan golden (0.60, 0.65), medium-dark cool (0.72, 0.12), dark neutral (0.85, 0.45), very dark warm (0.93, 0.75), very dark cool (0.93, 0.12), darkest reddish brown (0.98, 0.88).

### 1e. Grooms (hair, brows, beard) and clothing: the wardrobe

All Editor+script (source, engine examples `add_grooms.py`, `add_clothing.py`), no cloud, **all need Core Data** because the items live there.

1. Load the wardrobe item: `wi = unreal.load_asset("/MetaHumanCharacter/Optional/Grooms/Bindings/Hair/WI_Hair_S_Casual")`.
2. Add it to the character's collection: `key = character.internal_collection.try_add_item_from_wardrobe_item(slot_name, wi)`.
3. Select it: `character.internal_collection.default_instance.try_add_slot_selection(unreal.MetaHumanPipelineSlotSelection(slot_name=slot_name, selected_item=key))`.
4. Assemble the preview: `subsystem.assemble_for_preview(character)` (ScriptName of `RunCharacterEditorPipelineForPreview`).
5. Tint: `params = default_instance.get_instance_parameters(item_path=unreal.MetaHumanPaletteItemPath(item_key=key))`, then `p.set_float(...)` for hair "Melanin" (and redness, greying), `p.set_color(...)` for outfit colours such as "PrimaryColorShirt".

Slots: `Hair`, `Eyebrows`, `Eyelashes`, `Mustache`, `Beard`, `Peachfuzz`, `Outfits` (Chaos outfit assets), `SkeletalMesh` (any skeletal mesh, so a third-party outfit can go here).

What Core Data ships (from the launcher manifest):

- **Hair:** 38 items, for example `WI_Hair_S_Casual`, `WI_Hair_S_BuzzCut`, `WI_Hair_M_BobStraight`, `WI_Hair_L_AfroCurly`, `WI_Hair_S_Cornrows`, `WI_Hair_S_Updo`.
- **Face hair and lashes:** about 18 eyebrows, about 16 beards and goatees, several mustaches, 6 eyelash types, 1 peachfuzz.
- **Clothing:** **one** outfit, `/MetaHumanCharacter/Optional/Clothing/WI_DefaultGarment` (`OA_DefaultGarment`, a crewneck top and trousers set, six source body sizes A to F, 178 MB asset). There is no wardrobe library of shirts, jackets or dresses.

### 1f. Cloud requests and build

| Python | Mode | Cloud | Core Data | Notes |
| --- | --- | --- | --- | --- |
| `subsystem.request_auto_rigging(character, unreal.MetaHumanCharacterAutoRiggingRequestParams(blocking=True, rig_type=...JOINTS_ONLY))` | Editor+script (wired in the existing script, not yet run successfully: no sign-in) | **Yes** | No | Sends the mesh to Epic, gets back a DNA face rig. `remove_face_rig` undoes it. |
| `subsystem.request_texture_sources(character, unreal.MetaHumanCharacterTextureRequestParams(blocking=True, report_progress=False))` | Same as above | **Yes** | Not required by the call, but a textured character needs it anyway | "Download Texture Sources". Downloads 2k (default), 4k or 8k face and body maps (base colour, normal, cavity and more; `ERequestTextureResolution`) and sets `HasHighResolutionTextures`. |
| `subsystem.build_meta_human(character, unreal.MetaHumanCharacterEditorBuildParameters(...))` | Editor+script (source, `assembly.py`) | Needs rig and hi-res textures, so **yes** | Yes for grooms/outfit | Production assembly. The only route that bakes the outfit to a fitted skeletal mesh. |
| `unreal.MetaHumanCharacterExportBlueprintLibrary.export_geometry(character, unreal.MetaHumanGeometryExportParams(full_body_skeletal_mesh=True, project_path=...))` | Editor+script (**tested**) | No | No | Untextured body and head skeletal meshes. The current pipeline exports `{name}_FullBody` to FBX via `AssetExportTask` + `SkeletalMeshExporterFBX` (tested clean; the glTF exporter corrupts skinning). |
| `export_materials`, `export_dcc` | Editor+script (source) | Need hi-res textures (and rig for DCC), so **yes** | - | Blocked without sign-in. |

The Experimental `MetaHumanGenerator` plugin (`Engine/Plugins/Experimental/Toolsets/MetaHumanGenerator`, Python package `metahuman_toolset`) wraps some of this (`begin_edit`, `end_edit`, `get/set_body_shape`, `get/set_skin_tone`, `get/set_eye_color`, `create`). It is off by default and registers only when Core Data is present. It adds nothing the subsystem calls above lack, apart from `reset_neck_to_body`.

## 2. Core Data: where it goes and how it installs

- **Location:** `C:/Program Files/Epic Games/UE_5.8/Engine/Plugins/MetaHuman/MetaHumanCharacter/Content/Optional/`, mounted in the editor as `/MetaHumanCharacter/Optional/`.
- **Size:** the launcher install tag `metahuman_content` has 1,816 files, 6.18 GB:
  - grooms 2.7 GB;
  - texture-synthesis model 0.99 GB;
  - body textures and surface detail 0.61 GB;
  - default garment 0.58 GB;
  - presets 0.27 GB.

  C: has 233 GB free.
- **Current state:** not installed; the launcher's install record for UE_5.8 has `InstallTags []`.
- **How the editor checks:** `FMetaHumanCharacterEditorModule::IsOptionalMetaHumanContentInstalled()` looks for `Optional/`, `Optional/TextureSynthesis/*.ar` and `Optional/BodyTextures/*.uasset`. When they are missing, the editor shows a notification whose only action is "Open the Epic Games Launcher". **There is no in-editor downloader.**
- **Install routes:**
  - **Launcher GUI (the only route for this binary engine).** Library > UE 5.8 tile > Options > tick "MetaHuman Creator Core Data" > Apply ([Epic doc, Install Additional Content](https://dev.epicgames.com/documentation/en-us/metahuman/getting-started-with-metahuman-creator)). Close any open Unreal projects first.
  - **Source builds only.** A GitHub source build pulls it during `Setup.bat` (GitDependencies). That does not apply to the launcher build Austen has.
  - **Not routes:**
    - No Epic command-line installer exists.
    - Core Data is not a Fab listing; the editor and docs point only at the launcher.
    - Copying the files from another machine's install would work mechanically, but no such machine is known.

**Plainly: for this engine install, the launcher GUI tick is the only way.** It is one Austen action of about a minute, then a 6 GB download.

## 3. What the exported FBX will contain

- **Body and head:** `export_geometry` with `full_body_skeletal_mesh=True` gives one skinned skeletal mesh on the MetaHuman skeleton (tested), with LODs if `FbxExportOption.level_of_detail=True`. Materials in the FBX are placeholders (grey or clay), never the skin textures, even with Core Data. Textures have to be exported separately and re-attached in Blender.
- **Skin textures without the cloud (inferred, untested):**
  - With Core Data, `commit_skin_settings` fills `character.synthesized_face_textures` (local 1K face albedo, plus `Basecolor_Animated_CM1-3` variants) and `character.body_textures` (from the body texture library). Both are transient `Texture2D` maps readable from Python.
  - Export them to PNG with `AssetExportTask` + `TextureExporterPNG`, or duplicate them into a package first if the exporter refuses transient objects.
  - Result: base colour only. No normal or cavity maps from the face synthesis; the body library may include a normal/detail map.
  - The cloud "Download Texture Sources" route gives 2k to 8k maps with normals, but needs sign-in.
- **Hair, brows, beard:**
  - Strand grooms do not go into FBX at all, and the FBX skeletal-mesh exporter ignores groom components.
  - Every Core Data groom ships **card meshes** as plain static meshes in `Optional/Grooms/GroomAssets/<Type>/<Name>/`:
    - `<Name>_CardsMesh_Group0_LOD0..LOD4`, plus `<Name>_Helmet_LOD5..LOD7` (a solid helmet mesh);
    - textures: `CardsAtlas_Attribute`, `CardsAtlas_Tangent`, `RootUVSeedCoverage`, `ColorXYDepthGroupID`, `TangentStrandU`;
    - eyebrows also have baked textures.
  - These static meshes export to FBX with `StaticMeshExporterFBX`. They can also be reached from the groom via `GroomAsset.get_editor_property("hair_groups_cards")[i].imported_mesh` (untested).
  - **Catch:** cards are modelled on the archetype head and deformed onto the character only at runtime by the groom binding. In the FBX they sit on the default head. In Blender, re-fit them to the character's head with a Surface Deform (the head topology is shared, so a bind to the archetype head then a swap to the character head works). Then parent or skin them to the head bone.
  - For three.js: use alpha-tested (`alphaTest`) or alpha-hashed card materials built from the coverage and colour atlases. LOD2 to LOD3 cards are a sensible web budget; the helmet LODs are the cheapest fallback.
- **Clothing:**
  - Preview assembly keeps the outfit as a Chaos outfit asset, which the FBX exporter does not write.
  - A fitted, skinned skeletal mesh (`OutfitMesh`) is produced only by the Production `build_meta_human`, via the C++-only `ClothAsset::ExportToSkeletalMesh` after the resize Dataflow fits it to the body. That route needs the cloud rig and hi-res textures.
  - Without the cloud, the options are:
    - the content-browser "Convert To Skeletal Mesh" action on `OA_DefaultGarment` (GUI only, unfitted source size A to F; pick the nearest size and fit in Blender);
    - a third-party rigged outfit for the MetaHuman skeleton;
    - the body's own underwear textures.
  - Either way only one Epic outfit exists, so clothing variety has to come from recolouring it or from other sources.
- **Path to glTF:** FBX into Blender, attach the textures by material slot, re-fit the hair cards, decimate or pick LODs, then export GLB. The repo's existing `metahuman-to-tka.py` converter is the starting point. Do not use Unreal's glTF exporter for the skinned body (tested: skinning comes out corrupt).

## 4. Recipe for a decent-looking random person

Prerequisite (Austen, once): tick Core Data in the launcher. Optional, and it makes everything better: sign in once in the Creator by pressing Auto-Rig or Download Texture Sources on any character, which stores the persistent token.

For each avatar, in one `UnrealEditor-Cmd -ExecutePythonScript` run that batches all 20+ characters. Run it on d2 per the Heavy Work rule, after installing Core Data there; d2 needs its own launcher tick.

1. Seed a random generator per avatar and record the seed in a manifest.
2. Pick 2 to 4 presets weighted by the target sex and look. Duplicate them, open each for edit, read `get_face_model_coefficients`, and write a random convex blend (Dirichlet weights) into a new character with `set_face_model_coefficients`. Better: duplicate the dominant preset and blend the others into it, so most of its per-vertex detail survives.
3. Add small landmark jitter with `translate_face_landmarks` + `commit_face_state` (keep it within a few millimetres). Reject a candidate if `compare_face_state` says it is too close to an earlier one.
4. Body: `get_body_constraints`, then set the masculine/feminine, height (normal distribution per sex inside 150 to 200 cm), fat and muscularity targets inside min/max. Call `commit_body_state`, then `reset_neck_to_body`.
5. Skin: pick a tone from the table in 1d with a small jitter, a random `body_texture_index` (0 to 8), `face_texture_index`, roughness 0.9 to 1.1, freckles only on light tones. Then `commit_skin_settings`. Eyes: colour by a plausible distribution for the tone (`commit_eyes_settings`). Light makeup only on some.
6. Wardrobe: one hair item (filter by length and texture to suit the person), matching eyebrows, beard or mustache on a share of masculine bodies, eyelashes. Set "Melanin" (and redness and grey for older looks) to match skin tone and age. Add `WI_DefaultGarment` with random shirt and trouser colours. Then `assemble_for_preview`.
7. If signed in: `request_auto_rigging` (JOINTS_ONLY is enough for body animation) and `request_texture_sources` at 2k, then `build_meta_human` (Optimized, Medium). Export the built body, the baked `OutfitMesh` and the textures. This is the best-looking route.
8. If not signed in: `export_geometry(full_body_skeletal_mesh=True)` to FBX, export the synthesized face and body textures to PNG, and export each chosen groom's card LOD (2 or 3) static mesh and its atlases. Export the garment from a one-time GUI conversion at the nearest size.
9. Blender: import the FBX, apply textures, re-fit the cards to the head, fit the garment, check weights, then export GLB with Draco/meshopt compression for three.js.

What will still look off:

- **No cloud textures:** 1K albedo only on the face, no face normal or cavity maps. Skin looks smooth and a bit plastic up close; fine at mid distance.
- **Hair cards in three.js** need careful alpha sorting. Expect some fringe artefacts and flatter shading than Unreal's hair shader. Afro and curly cards look worst.
- **Clothing:** every avatar wears the same crewneck-and-trousers cut in different colours unless outside outfits are brought in. The unbaked route needs manual or scripted fitting per body size.
- **Eyes and teeth** lose Unreal's eye shader (refraction, caustics), so they look duller. Eyelashes as cards can z-fight.
- **Face rig:** without the cloud auto-rig there are no facial blendshapes or face joints beyond the basic skeleton, so faces cannot animate. The body skeleton is fine.
- **Licence:** MetaHuman output is licensed for use with Unreal or rendered output; using it in a three.js web app needs the licence terms checked (noted earlier in `metahuman.md`), and there is no AI-training use.

## Summary

1. All the MetaHuman editing calls run from a script in the editor (UnrealEditor-Cmd with ExecutePythonScript); none runs as a commandlet.
2. Faces can be randomized by blending the number lists (coefficients) of the 29 built-in presets and nudging face landmarks.
3. Bodies can be randomized by setting height, weight, muscle and masculine/feminine targets.
4. Skin tone, eye colour and makeup are plain settings calls with no internet needed.
5. Presets, hair, beards, brows, the outfit and the local skin-texture maker all come from "Core Data", which is not installed.
6. Core Data can only be installed by ticking it in the Epic launcher's Options for UE 5.8 (6 GB); nothing else can do it on this install.
7. Full-quality textures, the face rig and the proper "build" all need Epic's cloud, which needs Austen to sign in once in the editor.
8. Without that sign-in we can still export the body as FBX, plus low-res face colour maps and hair as flat "card" meshes that need re-fitting in Blender.
9. There is only one Epic outfit, and it comes out as a fitted skinned mesh only through the cloud-gated build; otherwise it needs fitting by hand or a different source.
10. Result: believable varied people at web distance, with smooth-ish skin, card hair and samey clothes as the visible weak spots.
