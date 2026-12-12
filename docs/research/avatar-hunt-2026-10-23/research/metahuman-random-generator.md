# Random MetaHuman generator

`scripts/avatar-hunt/metahuman-random.py`, run by `scripts/avatar-hunt/metahuman-random.ps1`, makes a batch of varied MetaHuman characters from one seed and exports each as an FBX plus skin PNGs for `metahuman-to-tka.py`. The API it uses is mapped in `metahuman-random-api.md`; call patterns are copied from Epic's tests in `Engine/Plugins/MetaHuman/MetaHumanCharacter/Content/Python/`.

## How to run

```powershell
# no Core Data needed: checks the API and runs one archetype character end to end
pwsh scripts/avatar-hunt/metahuman-random.ps1 -DryRun -Seed 7

# a real batch (needs Core Data)
pwsh scripts/avatar-hunt/metahuman-random.ps1 -Count 20 -Seed 7

# with Epic's cloud stage (needs Core Data and a stored Creator sign-in)
pwsh scripts/avatar-hunt/metahuman-random.ps1 -Count 20 -Seed 7 -Cloud

# then, per character
blender --factory-startup --background --python-exit-code 1 --python scripts/avatar-hunt/metahuman-to-tka.py -- `
  --glb <out>/MH_S7_000/MH_S7_000_FullBody.fbx --lod 1 --output <glb>
```

The wrapper writes the throwaway project at `C:/Users/Austen/avatar-hunt-scratch/metahuman/ue-project` (change with `-Scratch`), enables the experimental MetaHumanGenerator plugin for `reset_neck_to_body`, and starts `UnrealEditor-Cmd -ExecutePythonScript` (the commandlet mode crashes on export). Arguments reach Python as JSON in `MH_RANDOM_ARGS_JSON`. Extra script options go through `-Extra`, for example `-Extra '--jitter-mm','2','--base','fresh'`. A batch of 20 is heavy work; under the Heavy Work rule it belongs on d2 once Core Data is installed there.

Output in `<scratch>/random-out/seed-<S>/` (or `-Out`):

- `manifest.json`: seed, Core Data state, preset census and groups, and per character the presets and weights, base asset, landmark jitter, body targets asked and achieved, skin tone, eyes, makeup, eyelash type, groom and outfit items, the instance parameters set and every parameter name seen, cloud results, rejections, and files.
- `<name>/<name>_FullBody.fbx` and `<name>/<name>_face_basecolor.png`, `<name>_body_body_basecolor.png` (whatever base colour maps the character holds).
- `ue-report.json` (step log, API check, warnings) and `ue.log`.

## What each character gets

Everything is drawn from `random.Random("<seed>:<index>:<attempt>")`, so a seed always gives the same batch.

1. **Presets.** On first run every Core Data preset is copied to `/Game/AvatarHunt/Presets` and opened once to read its face coefficients, body constraints and fixed-body flag (cached in the project's `Saved/AvatarHunt/preset-census.json`). Presets split into two body-type groups by their Masculine/Feminine value. A character takes 2 to 4 presets from one group with Dirichlet(2) weights. It starts as a copy of the heaviest preset, which keeps that preset's per-vertex detail, unless that preset has a fixed body; then it starts from the archetype (`--base fresh` forces that).
2. **Face.** Weighted blend of the presets' coefficient arrays (entries equal across presets, the layout counts, stay exact), then 3 to 5 smooth Gaussian bumps of landmark movement mirrored across the face's own symmetry axis, about 1.5 mm typical (`--jitter-mm`), `commit_face_state`.
3. **Near-duplicates.** A face is redrawn (up to `--max-attempts`) when its landmark RMS distance to any earlier face is under `--min-landmark-rms-mm` (1.5), or `compare_face_state` says every vertex is within `--face-tolerance-mm` (2.0) of one of the last `--compare-window` (3) faces. `compare_face_state` is a yes/no test that needs both characters open for edit, so it only covers that window; the landmark distance covers the whole batch.
4. **Body.** Masculine/Feminine near the weighted preset value, height from a normal distribution (177 ± 7 cm or 164 ± 6.5 cm, clamped 152 to 198), fat at 15 to 55% and muscularity at 20 to 60% of their ranges. Hand, wrist and every other constraint stay at the default, so hands keep a normal staff grip. Then `commit_body_state` and `reset_neck_to_body`.
5. **Skin and face paint.** A band (light, medium, dark) uniformly, then one of its four tones from the API map's 12-tone table with a small jitter; random body texture index, face detail index and roughness; freckles on some light skin. Eye colour by band, random iris pattern. Light makeup on about a third of feminine faces. Eyelash type.
6. **Wardrobe.** Hair (short-heavy for masculine, long-heavy for feminine; textured styles weighted up on dark skin; a few bald), eyebrows, eyelashes and peach fuzz, a beard (40%) or mustache (15%) on masculine faces, and `WI_DefaultGarment`. Items go through the preview collection the way `test_set_character_instance_params.py` does it. Hair melanin, redness and grey follow the skin band; the shirt gets one of 12 colours and the trousers one of 6 through `PrimaryColorShirt` and any trouser colour parameter found.
7. **Cloud (`-Cloud`).** `request_auto_rigging` (joints only), `request_texture_sources`, `build_meta_human` (Optimized, Medium) with every built skeletal mesh written to FBX, `export_materials` with its textures written to PNG.
8. **Export.** `export_geometry` (full body) to FBX with all LODs, and the base colour maps to PNG.

The run is driven one step per editor tick (`register_slate_post_tick_callback`), so shader compiles, texture synthesis and preview assembly finish between steps.

### Skin PNGs without the cloud

The local face map that `commit_skin_settings` synthesizes is a transient texture with no source data. Unreal's PNG exporter and `ExportTexture2D` both read source data, so neither can write it; handing such a texture to `TextureExporterPNG` does not fail politely, it hits `check(0)` in `ImageCoreUtils.cpp:110` and kills the editor. So every character map is drawn into an sRGB render target through a small unlit material (`/Game/AvatarHunt/Tools/M_AH_TexDump`) and saved with `ExportRenderTarget`. Only the saved textures from `export_materials` (cloud stage) go through the normal PNG exporter.

## What each stage needs

| Stage | Core Data | Epic sign-in |
| --- | --- | --- |
| API check, archetype face/body/eyes/makeup/eyelash edits, geometry FBX (`-DryRun`; skin is planned but not committed) | No | No |
| Presets, face blending, hair, brows, beards, outfit, local 1K face map, body maps | Yes | No |
| Auto-rig, texture sources, build, `export_materials` (`-Cloud`) | Yes | Yes, stored once by pressing Auto-Rig or Download Texture Sources in the Creator |

Core Data is the launcher tick: Library > UE 5.8 > Options > MetaHuman Creator Core Data (6.2 GB). Without it a real run stops before the editor starts, with one line saying so (exit code 3). The wrapper passes `-NoMetaHumanAccountPortalLoginFallback`, so a missing sign-in fails the cloud stage instead of opening a login page; the failure lands in the manifest and the character still exports without it.

## Verified and not verified

Checked on d1 on 2026-10-26 with UE 5.8.3, no Core Data, through the wrapper (`-DryRun -Seed 7`, 1 to 3 minutes per run including editor start):

- **Works.** All subsystem and library names the script calls exist, including `reset_neck_to_body` (MetaHumanGenerator plugin). The empty preset and wardrobe lists are reported in the manifest. The texture-dump material compiles and its render-target PNG self-test is not flat. An archetype character is created, opened for edit, and gets a face coefficient read (1397 values) and write, a mirrored landmark jitter (79 landmarks, lateral axis found, about 2 mm peak), body constraints for height, fat, muscularity and Masculine/Feminine (achieved values match the targets) with the neck reset, eye colour and iris pattern, makeup off, and an eyelash type. `export_geometry` gives a full-body mesh with 4 LODs, written to a 5.7 MB FBX; the FBX size was identical over three runs of the same seed. Blender 5.0.1 `metahuman-to-tka.py --lod 1` converts that FBX to a 0.8 MB GLB without errors. The manifest records the plan and every file; the wrapper exits 0.
- **Changed by what the runs found.** `-ExecutePythonScript` quits the editor on the tick after the script returns unless the script calls `EditorPythonScripting.set_keep_python_script_alive(True)`; the runner now does, and clears it before quitting. Editor calls that pump Slate re-entered the tick callback (`generator already executing`), so the runner has a busy guard. `commit_skin_settings` without Core Data hits a `check()` on the missing `Optional/BodyTextures` (`MetaHumanCharacterBodyTextureUtils.cpp:109`), so a dry run plans the skin tone and records it with `"committed": false` instead of committing it. FBX material baking is turned off.
- **Seen but harmless.** The only face map present without Core Data is a 128 px placeholder; it is written and flagged as flat. One run's editor process exited with an access violation after the log closed, which the manifest check ignores; the next run exited 0.
- **Not verified (needs Core Data).** The preset census and the blend of real presets, the near-duplicate rejection between real faces (`compare_face_state` was never called with two characters), `commit_skin_settings` and the local 1K face map, body maps, every wardrobe step (hair, brows, beard, outfit, `Melanin` and `PrimaryColorShirt` parameters), and therefore the full path end to end. Whether `fixed_body_type` presets exist and how the Masculine/Feminine sign maps to body type (the script assumes the minimum is masculine) are also open.
- **Not verified (needs Core Data and a stored sign-in).** The whole `-Cloud` stage: auto-rig, texture sources, `build_meta_human`, `export_materials` and its PNGs.
