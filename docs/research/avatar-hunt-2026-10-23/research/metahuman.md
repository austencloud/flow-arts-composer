# Avatar Hunt: MetaHuman (license and export path)

Researched 2026-10-23 (every access date below is 2026-10-23). Read-only: no
sign-in, no downloads, Unreal not launched. "Read" means the words were read in
the cited primary text; "Inference" means my reasoning from it. Epic's live
license pages (unrealengine.com/eula/*, fab.com/eula) return HTTP 403 to every
automated fetch, so the license text below comes from Internet Archive captures
of those exact URLs dated 2026-10-05 and 2026-10-12. Both captures carry Epic's
own `updatedAt` stamp of 2025-11-24, so the text has not changed since then.

## Summary

1. **Web (three.js, GLB on R2): allowed with conditions, one gap unclear.** Epic's FAQ says MetaHumans "can be used with any engine or creative software" and that runtime use in "other interactive applications" in other engines owes no royalty (read).
2. **Condition:** the character must be made in UE 5.6+ MetaHuman Creator. MetaHumans downloaded from the old cloud Creator or through Quixel Bridge are still "UE-Only Content" (read). The same applies to Epic-made characters from those channels.
3. **Other conditions:** no AI training or testing with MetaHuman characters or their renders. A paid seat is needed above $1M revenue a year. Epic's trademarks are not licensed (read).
4. **Unclear:** whether a GLB that anyone can download from a public CDN counts as distributing "Starter Content in source format". Epic's text neither allows nor forbids it in words.
5. **Unreal ports: allowed.** This is plain Licensed Technology inside a UE project (read).
6. **npm package or public GitHub: unclear, leaning not allowed** (inference). Keep the GLBs off npm and out of git. Put only URLs and metadata in the package, and serve the files from R2.
7. **Recommended export path:** create in MetaHuman Creator, then run cloud auto-rig and texture download. Assemble with the "UE Optimized" pipeline, run Geometry Export with "Full Body Skeletal Mesh", and export with UE's glTF Exporter (skin weights on, morph targets off, mid LOD). Then clean up in Blender: merge the extra bones into the TKA set, downscale textures to 1K, and compress to a GLB of 5 MB or less.
8. **Needs Austen:** designing or choosing each character in the Creator GUI, being signed in to Epic on d1 (cloud auto-rig and textures), a look approval, and a yes on the license reading. Optionally, an email to Epic licensing.
9. **d2:** only the Blender half can run there today. d2 has no Unreal or Epic sign-in (`E:/mocap-metahuman/D2-SETUP.md`).
10. **Biggest risk:** the license gap around a freely downloadable GLB, plus the AI clause, which matters for TKA's pose-estimation work. Second risk: nobody has published a working MetaHuman-to-three.js pipeline, so TKA would be first.

## A. License

### A1. The current license text

Since UE 5.6, MetaHuman is covered by the **Unreal Engine EULA**. The MetaHuman
FAQ says so, and the EULA's Section 8(b) supersedes the old "MetaHuman Creator
End User License Agreement". Content that Epic hands out separately still falls
under the **Epic Content License Agreement**, and that agreement keeps a
**MetaHuman Content Addendum**.

MetaHuman FAQ, [metahuman.com/faq](https://www.metahuman.com/en-US/faq) (read):

- "Can I use MetaHuman characters and animation outside of Unreal Engine? Yes. The Unreal Engine EULA provides for MetaHuman characters and animation to be used across all engines and creative software, subject to applicable terms."
- "Do I have to pay royalties if I use MetaHuman characters and animation outside of Unreal Engine? No. MetaHuman characters and animation are classed as Non-Engine Products under the Unreal Engine EULA, so neither their use as linear media output or at runtime in games (or other interactive applications) using engines other than Unreal Engine triggers royalty obligations."
- "If you make over $1 million USD in annual gross revenue and render MetaHuman characters and animation outside of Unreal Engine, you'll need an Unreal Engine seat license; below that threshold, Unreal Engine is free to use."
- "The MetaHuman-related technology and tools provided within Unreal Engine are Licensed Technology under the Unreal Engine license."
- "From Unreal Engine 5.6, your use of MetaHuman is included under the terms of your existing Unreal Engine license."
- "Yes, MetaHuman assets can be packaged in Unreal Engine for sale on the Fab marketplace, as well as on third-party marketplaces."
- "Yes, an internet connection is required, as the local in-editor authoring workflow is enhanced by cloud services that deliver autorigging and texture synthesis."
- "You can only create a MetaHuman in Unreal Engine using MetaHuman Creator or Mesh to MetaHuman."
- License landing page, [metahuman.com/license](https://www.metahuman.com/en-US/license): "MetaHumans can be used with any engine or creative software."

Unreal Engine EULA, [unrealengine.com/eula/unreal](https://www.unrealengine.com/eula/unreal), read in the [2026-10-05 capture](https://web.archive.org/web/20261005183952/https://www.unrealengine.com/eula/unreal). A Steam-hosted copy matches it ([store.steampowered.com/eula/3855380_eula_0](https://store.steampowered.com/eula/3855380_eula_0)).

- **(a) Outside UE, browser three.js. Section 4(a)(i), read:** "You will not be obligated to pay us any royalty payments for Distributing Products that (i) do not include any Engine Code, (ii) do not require any Engine Code to run and (iii) do not include Starter Content in source format ("Non-Engine Products") to any person or entity." The examples include "asset files, such as character models and animations, other than Starter Content, that you developed using Engine Code. Such asset files remain Non-Engine Products even if included in Products that use or rely on other video game engines." The next line reads: "Please note that certain assets that we make available under separate agreements are available for use only with Unreal Engine."
  - *Inference:* a three.js page is not a "video game engine" in the narrow sense. But the FAQ's "(or other interactive applications)" and "all engines and creative software" cover it. Nothing in the text singles out browsers or the web.
- **(b) Shipping the GLB to end users.** "Distribute" (Section 4) includes "make a copy of the code or Product available publicly". The Non-Engine clause above allows that "to any person or entity" (read). Section 4(c) says end users may use Licensed Technology only "as incorporated in the Product in object code as an inseparable part of the Product" and "You may not permit your end users to incorporate any Licensed Technology into their own products" (read).
  - *Inference:* the FAQ classes the character itself as a Non-Engine Product, not as Licensed Technology. On that reading, 4(c) does not bite on the GLB. Epic still owns IP inside the character, though (see the Addendum quote under (f)), so the "inseparable part" spirit is the cautious reading.
- **(c) Public CDN hosting.** Neither agreement mentions CDNs, hosting or the web (read: no such words). *Inference:* serving the GLB from R2 is the same act as (b). The open question is whether the GLB contains "Starter Content in source format". Starter Content is defined as "the code, artwork, or other content made available by us and installed to your computer in connection with Unreal Engine". Creator's preset faces, skin and eye textures, grooms and outfits install with the engine's MetaHuman Creator Core Data. Epic's text does not say whether a character built from them is "developed using Engine Code" (allowed) or still carries Starter Content. The FAQ's plain "Yes" points to allowed.
- **(d) Attribution.** Section 7(a) (read): "If a Product you develop under this Agreement has credits, you must place the following notices in the credits": "[Product name] uses Unreal® Engine. Unreal® is a trademark or registered trademark of Epic Games, Inc. in the United States of America and elsewhere." and "Unreal® Engine, Copyright 1998 – xxxx, Epic Games, Inc. All rights reserved." The same section says no right is granted in "the Unreal Engine and MetaHuman names and logos". *Inference:* if TKA has a credits page, add the notice. Do not brand avatars "MetaHuman" in a way that suggests endorsement.
- **(e) Royalties and revenue thresholds.** None outside UE (FAQ, read). The seat requirement is waived while the business made "less than $1,000,000 USD in gross revenue over the last 12 months" (Section 6(b)(i), read). There is also a non-commercial exception (6(b)(iii)). UE-built products owe 5% only above $1M lifetime gross per product (Royalty Addendum, read).
- **(f) Standalone distribution.** The UE EULA has no standalone-asset clause for Non-Engine Products (read: none present). The **Epic Content License** does, for Content: Section 5(c)(ii) forbids "sell, rent, lease, or transfer Licensed Content on a 'stand-alone basis' (Projects must reasonably add value beyond the value of the Licensed Content, and the Licensed Content must be merely a component of the Project and not the primary focus of the Project)". Section 4 forbids "Distribute Licensed Content in source format to third parties" except to contractors. Section 3(a) allows Content only "incorporated in object code format only as an inseparable part of a Project". Its **MetaHuman Content Addendum** (read, [2026-10-12 capture](https://web.archive.org/web/20261012094709/https://www.unrealengine.com/eula/content)) says: "This MetaHuman Content Addendum governs your use of digital human characters made available through MetaHuman Creator that you download ('MetaHuman Content') ... MetaHuman Content includes both digital human characters created by your use of MetaHuman Creator and digital human characters created by or on behalf of Epic." It continues: "1. UE-Only Content. MetaHuman Content that you acquire may only be used and shared as UE-Only Content." And: "Epic exclusively owns and will retain ownership of copyrights, patent rights and other intellectual property rights in MetaHuman Creator and Rig Logic, including as embodied in MetaHuman Content."
  - *Inference:* this addendum covers characters *downloaded* from the legacy cloud Creator via Bridge. EULA 8(b) keeps those older terms alive "to the extent that you continue to have rights and obligations under them related to Content". So **legacy cloud or Bridge MetaHumans stay UE-only. Only characters built in the in-engine Creator (5.6+) get the any-engine permission.** Austen should not reuse any 2021-2024 cloud MetaHuman for the web.
- **(g) Accounts, Fab and AI.** An Epic account is needed to install UE and for the cloud steps. An "Epic account" gate also appears on metahuman.com pages (read). The Fab license summary on [fab.com/eula](https://www.fab.com/eula), read in the [2026-10-08 capture](https://web.archive.org/web/20261008064631/https://www.fab.com/eula), says you may "Use the assets with any compatible tools (usage is not limited to Unreal Engine)". You may not "Resell or redistribute the asset for free on a standalone basis or allow others to do the same". And: "You are not required to give credit to the publisher". The page says this summary "is not legally binding". I could not retrieve the full Fab EULA text (403, and no archived full text found). On AI, EULA Section 6(e) (read) bars any use to "use, or permit others to use, MetaHuman digital characters and animation curves (or any rendered output thereof if crafted to replicate the functionality of MetaHuman) to build or enhance any database or training or testing any artificial intelligence, machine learning, deep learning, neural networks, or similar technologies."
  - *Inference:* this matters to TKA. Rendering MetaHuman avatars to train or **test** the video-to-TKA pose pipeline (skel2tka, markerless mocap) would breach it. MetaHuman Animator solving Austen's own footage inside UE is Epic's own tool and is not the same thing.

### A2. What changed and when

- Before UE 5.6, MetaHumans were licensed for Unreal Engine only. A 2021 Epic forum thread on WebGL/glTF has a moderator saying other-engine WebGL use was not permitted ([forums.unrealengine.com/t/metahuman-to-gltf/226635](https://forums.unrealengine.com/t/metahuman-to-gltf/226635), secondary, historical).
- With UE 5.6 (State of Unreal, early June 2025), MetaHuman Creator moved into the engine and the license moved under the UE EULA with the any-engine permission. Sources: the FAQ quotes above, and [CG Channel, 2025-06-04](https://www.cgchannel.com/2025/06/you-can-now-sell-metahumans-or-use-them-in-unity-or-godot/) (secondary). The current EULA text has Epic's stamp of 2025-11-24.
- One April 2026 blog ([StraySpark](https://www.strayspark.studio/blog/metahuman-2026-web-app-shutdown-migration-guide)) claims shipped use is still UE-tied. It quotes no clause, and Epic's own FAQ contradicts it. I give it no weight, beyond the real legacy-content split described under A1(f).

### A3. Public GitHub repo or npm package

**Verdict: unclear, leaning not allowed. Do not do it.** (Inference.) A published npm package or a public repo hands the asset itself to anyone who installs it, for use in their own products. The GLB is then no longer "a component of the Project", which is the Content License's standalone test. It also runs into EULA 4(c), "may not permit your end users to incorporate any Licensed Technology into their own products", to the extent Epic's embedded IP counts. The Fab summary bans "redistribute the asset for free on a standalone basis or allow others to do the same". Safe pattern: the npm roster carries only an avatar id and an R2 URL; the GLB lives only on R2 behind the app; the repo stays free of binaries. Ask Epic ([metahuman.com/license/contact-us](https://www.metahuman.com/license/contact-us)) for written confirmation before launch if TKA wants certainty.

## B. Technical export path, UE 5.8

### B4. What is installed on d1 and what needs GUI, sign-in or cloud

The `C:/Program Files/Epic Games/UE_5.8/Engine/Plugins/` listing was read with `.uplugin` metadata:

- `MetaHuman/MetaHumanCharacter`: "MetaHuman Creator", Beta. Ships Python examples in `Content/Python/examples/`.
- `MetaHuman/MetaHumanAnimator` (plugin name `MetaHuman`), `MetaHumanSDK`, `MetaHumanCoreTechLib`, `MetaHumanAnimationTools`, `MetaHumanLiveLink`, `MetaHumanCrowd` (experimental), `MetaHumanCalibrationProcessing`, `MetaHumanCoreML`.
- `Experimental/MetaHuman/MetaHumanCharacterUAF`, `MetaHumanRuntime` (deprecated, redirects to SDK), `MetaHumanCalibrationDiagnostics`.
- `Experimental/Toolsets/MetaHumanGenerator`: "Simplified MetaHuman toolset for AI-driven character creation and editing".
- `Marketplace/MetaHumanBodyTracker_5.8`: markerless mocap, beta.
- `Enterprise/GLTFExporter` 1.3.1; `Animation/RigLogic`, `Animation/DNACalib`; `Runtime/HairStrands`; `Interchange`.
- `E:/mocap-metahuman/TkaMocap/TkaMocap.uproject` enables MetaHuman, MetaHumanCharacter, MetaHumanBodyTracker, CaptureData, CaptureManagerEditor and LiveLinkHub. It contains no MetaHuman Character assets yet, only two solves.

Per step:

| Step | GUI? | Epic sign-in / cloud? | Scriptable? |
|---|---|---|---|
| Create character asset | No | No | Yes: `example_create_asset.py` |
| Design (blend presets, sculpt, skin, eyes, hair, outfit) | Taste needs the GUI | No (local) | Partly: `example_sculpt_*`, `example_modify_skin.py`, `example_add_grooms.py`, `example_add_clothing.py` |
| Auto-rig face | No | **Yes, cloud** (FAQ, read) | Yes: `request_auto_rigging`, `rig_type = JOINTS_ONLY` or `JOINTS_AND_BLENDSHAPES`, `blocking = True` "Required for running in batch" |
| High-res textures (texture synthesis) | No | **Yes, cloud** | Yes: `request_texture_sources`; resolutions 2k, 4k or 8k (`ERequestTextureResolution`, read in source) |
| Assemble | No | No (inference) | Yes: `build_meta_human`, pipeline `Cinematic`, `Optimized` or `UEFN`, quality Low/Medium/High |
| Export | No | No (inference) | Yes: `MetaHumanCharacterExportBlueprintLibrary.export_dcc / export_dna / export_geometry / export_materials` |

- The source has logged-in-user checks (`LoggedInUserAsync`), which fits the cloud steps needing Epic auth (read in headers).
- *Inference:* a headless `UnrealEditor-Cmd.exe -run=pythonscript` run may lack the launcher's Epic token. The proven route on d1 is Austen's existing remote-execution runner `E:/mocap-metahuman/ue-run.py`, which drives the open, signed-in TkaMocap editor.
- The old cloud Creator still opens and its assets "migrate using Quixel Bridge" (FAQ, read). For this use, those are UE-only (see A1(f)).

### B5. Routes to a GLB of 5 MB or less

**(a) UE glTF Exporter (recommended).** Read in `GLTFExporter/Source/.../GLTFExportOptions.h`, its options include:

- `DefaultLevelOfDetail`: pick the LOD.
- `bExportVertexSkinWeights`: "export vertex bone weights and indices in skeletal meshes".
- `bExportMorphTargets`.
- `bExportAnimationSequences`.
- `BakeMaterialInputs` with `DefaultMaterialBakeSize`, which bakes complex material inputs to a texture of a set size.
- `bUseMeshQuantization`; JPEG or PNG texture format.

There is no groom or hair-strand code in the exporter (searched: none), so strands cannot export. MetaHuman Creator's Geometry Export has a "Full Body Skeletal Mesh" flag ("Export combined full-body skeletal mesh", read). That gives one skinned mesh instead of separate head and body. *Inference, not tested:* MetaHuman skin materials will bake only approximately; the exported PNG maps are a cleaner texture source.

**(b) FBX from UE, then Blender, then GLB.** This works today for animation: Austen's mocap pipeline already exports Performer FBX and retargets in Blender (`E:/mocap-metahuman/retarget/retarget_to_mixamo.py`). For meshes the same path works. It adds a Blender pass but gives full control over bone pruning and texture packing.

**(c) DCC Export, then Maya/Houdini (or Blender via add-ons).** In 5.6+ this is in-engine, not Quixel Bridge. Per [Epic's Export Tool page](https://dev.epicgames.com/documentation/metahuman/metahuman-creator-export-tool-in-unreal-engine?lang=en-US): "The DCC Export option exports head DNA, body DNA, and texture files as a zip archive" (.dna, .png and .json). It is required for MetaHuman for Maya and Houdini, which Fab distributes free under its Standard License (FAQ, read). There is no official Blender exporter. Third-party add-ons read .dna in Blender: [MetaBridge DNA](https://superhivemarket.com/products/metabridge_dna) (GPL, lists DNA/FBX/glTF export) and Skalin "MetaMorph" ([forum, 2026-08-02](https://forums.unrealengine.com/t/metahuman-dcc-blender-or-fbx-export/2544434)). The DCC zip carries **no hair and no clothing**, only DNA and maps (read in `MetaHumanCharacterDCCExport.h`: Dna Head/Body, Maps, Masks). *Inference:* this route can run on d2 once d1 produces the zip.

**What breaks and how to get it light.** From [Epic's LOD spec](https://dev.epicgames.com/documentation/metahuman/platform-support-and-lod-specifications-for-metahumans?lang=en-US) (read):

- **Face:** LOD0 has 24,000 vertices, 669 blendshapes and 713 joints. LOD3 has 2,500 vertices, no blendshapes and 283 joints. LOD4 has 1,300 vertices and 84 joints. Blendshapes exist only at LOD0.
- **Body:** LOD0 has 30,500 vertices, LOD1 7,600, LOD2 3,350 and LOD3 1,507. Body parts have only 4 LODs.
- **Hair:** strands at LOD0-1 only. Cards run 30,000 / 15,000 / 10,000 / 3,000 / 1,500 vertices at LOD0-4. Helmet meshes are used at LOD5-7.
- Epic's LOD page: setting a groom Min LOD to 3 gives "the highest quality LOD for card-based hair geometry" ([page](https://dev.epicgames.com/documentation/metahuman/controlling-metahuman-levels-of-detail-lods-in-unreal-engine)).
- Max textures are 8K on PC and 2K on mobile.

Recipe (inference, untested):

- Auto-rig JOINTS_ONLY, which skips the 669 blendshapes; TKA performers do not emote.
- Download 2k textures and assemble "UE Optimized / Low".
- Export head LOD3 or LOD4 with body LOD1. Export hair as the card mesh at groom LOD3, attached to `head`.
- In Blender, merge all FACIAL_* joints into `head`, prune body extras (B6), downscale the maps to 1K and compress with WebP or KTX2.
- That comes to roughly 12-20k vertices, 3-5 materials and about 2-5 MB.
- Clothing on 5.6+ outfits is a separate skinned mesh; whether it exports cleanly through glTF is untested.

### B6. Rig mapping to TKA's Mixamo-like contract

Austen's working mocap retarget already encodes this map (read in `retarget_to_mixamo.py`, lines 20-45):

| TKA | MetaHuman | Notes |
|---|---|---|
| Hips | pelvis | `root` above it is dropped |
| Spine | spine_02 | spine_01 merges into Hips or Spine |
| Spine1 | spine_03 | spine_04 merges here |
| Spine2 | spine_05 | |
| Neck | neck_01 | neck_02 merges here |
| Head | head | all FACIAL_* face joints merge here |
| L/R Shoulder | clavicle_l/r | |
| L/R Arm | upperarm_l/r | |
| L/R ForeArm | lowerarm_l/r | |
| L/R Hand | hand_l/r | |
| L/R UpLeg, Leg, Foot, ToeBase | thigh, calf, foot, ball | |
| Thumb1..3 | thumb_01..03 | |
| Index/Middle/Ring/Pinky 1..3 | index_01..03, etc. | `*_metacarpal_l` merges into hand |

In UE 5.8 the body template's joint list (`MetaHumanCharacter/Content/Body/IdentityTemplate/body_joint_mapping.json`, read) names **320 joints**. All of these must be pruned, with their weights moved to the nearest kept ancestor:

- Twist bones: `upperarm_twist_01/02`, `upperarm_twistCor_01/02`, `lowerarm_twist_01/02`, `thigh_twistCor_01/02`, `calf_twist_01/02`, `calf_twistCor_02`.
- Arm correctives: `upperarm_bicep/tricep/fwd/bck/in/out`, `lowerarm_fwd/bck/in/out`.
- Shoulder and back: `clavicle_pec/scap/out`, `spine_04_latissimus`, `wrist_inner/outer`.
- Finger correctives: `*_bulge`, `*_half`, `*_pip`, `*_dip`, `*_mcp`, `*_side_inn/out`, `*_palm`, `*_palmMid`, `*_in`, `*_metacarpal_slide`.
- Legs and feet: `calf_knee/kneeBack`, `thigh_fwd/bck/in/out(_lwr)`, `ankle_fwd/bck`, and five toes with two joints each.

*Inference:* merging the twist bones into their parents brings back candy-wrapper wrists under forearm roll. A staff spinner rolls the forearm constantly, so plan a quick visual check.

Rest pose: MetaHumans are **A-posed**. Austen's own retarget notes, from real MetaHuman FBX: "so the source A-pose lines up with the X Bot T-pose." TKA's side is for the census agent. To keep MetaHuman bone names instead, UE's IK Retargeter (5.4+) can retarget Mixamo clips onto the MetaHuman skeleton inside UE before export. For the web, the Blender rename and prune is simpler.

### B7. Time per avatar and d2

Estimates (inference):

- **Pipeline build:** 1-2 days. That covers one Python driver over the existing `ue-run.py`, one Blender prune-and-pack script, and a glTF validation step.
- **Per avatar:** 30-60 min of Austen in the Creator GUI, or about 5 min if he picks a preset as-is. Cloud rig and textures take a few minutes. Scripted assembly and export take 5-10 min, Blender about 2 min.
- **d2:** Blender steps yes. UE steps no, until Unreal and an Epic sign-in exist there (`D2-SETUP.md` says those need Austen at d2's screen). Even then the cloud steps run under his account.

## C. Also checked

### C8. Presets and samples

- Epic docs ([presets](https://dev.epicgames.com/documentation/en-us/metahuman/presets), via search summary because the page renders client-side): presets are "initially populated with MetaHuman presets shipped with MetaHuman Creator as part of the additional content enabled during installation". Editable MetaHumans bought or claimed on Fab can join the library.
- *Inference:* in-engine presets are Epic-installed content. A character you assemble from one in the 5.6+ Creator gets the FAQ's any-engine permission. Shipping a preset **unmodified** sits closest to the "Starter Content in source format" exclusion, so make at least a real edit.
- I could not confirm names like "Ada" or "Taro" in 5.8. Legacy Bridge sample MetaHumans are covered by the UE-Only addendum. Fab MetaHumans fall under Fab's license (not limited to UE, but no standalone redistribution).

### C9. Published MetaHuman-to-three.js or glTF pipelines

None found that work end to end (GitHub, Epic forums, three.js discourse, 2024-2026).

- The 2021 thread reported glTF Exporter crashes and the old license block ([thread](https://forums.unrealengine.com/t/metahuman-to-gltf/226635)).
- The 2025 forum asks for Blender/FBX export got only third-party add-ons ([thread](https://forums.unrealengine.com/t/metahuman-dcc-blender-or-fbx-export/2544434)).
- Epic's MIT-licensed [OpenRigLogic](https://github.com/EpicGames/openriglogic) (the "MetaHuman Devkit", [metahuman.com/devkit](https://www.metahuman.com/en-US/devkit)) lets non-UE apps load DNA and evaluate the face rig natively. It is C++ and Python, with no web build.

Expect to be first. That means validating with glTF-Validator and checking skinning in three.js.

## Sources (all accessed 2026-10-23)

- MetaHuman FAQ: https://www.metahuman.com/en-US/faq
- MetaHuman licensing page: https://www.metahuman.com/en-US/license
- MetaHuman Devkit: https://www.metahuman.com/en-US/devkit
- Unreal Engine EULA (live returns 403), capture 2026-10-05: https://web.archive.org/web/20261005183952/https://www.unrealengine.com/eula/unreal
- Unreal Engine EULA, Steam copy: https://store.steampowered.com/eula/3855380_eula_0
- Epic Content License Agreement with MetaHuman Content Addendum (live returns 403), capture 2026-10-12: https://web.archive.org/web/20261012094709/https://www.unrealengine.com/eula/content
- Fab license summary (live returns 403), capture 2026-10-08: https://web.archive.org/web/20261008064631/https://www.fab.com/eula
- Export Tool docs: https://dev.epicgames.com/documentation/metahuman/metahuman-creator-export-tool-in-unreal-engine?lang=en-US
- LOD spec: https://dev.epicgames.com/documentation/metahuman/platform-support-and-lod-specifications-for-metahumans?lang=en-US
- LOD control: https://dev.epicgames.com/documentation/metahuman/controlling-metahuman-levels-of-detail-lods-in-unreal-engine
- Presets: https://dev.epicgames.com/documentation/en-us/metahuman/presets
- CG Channel, 2025-06-04 (secondary): https://www.cgchannel.com/2025/06/you-can-now-sell-metahumans-or-use-them-in-unity-or-godot/
- StraySpark, 2026 (secondary, contradicted by Epic): https://www.strayspark.studio/blog/metahuman-2026-web-app-shutdown-migration-guide
- Forum, MetaHuman to glTF, 2021 (secondary): https://forums.unrealengine.com/t/metahuman-to-gltf/226635
- Forum, DCC/Blender/FBX export, 2025-2026 (secondary): https://forums.unrealengine.com/t/metahuman-dcc-blender-or-fbx-export/2544434
- MetaBridge DNA add-on: https://superhivemarket.com/products/metabridge_dna
- OpenRigLogic: https://github.com/EpicGames/openriglogic
- Local, read-only on d1: `C:/Program Files/Epic Games/UE_5.8/Engine/Plugins/MetaHuman/MetaHumanCharacter/Content/Python/examples/*.py`, `.../Source/MetaHumanCharacterEditor/Public/MetaHumanCharacterExportBlueprintLibrary.h`, `.../Private/DCC/MetaHumanCharacterDCCExport.h`, `.../Content/Body/IdentityTemplate/body_joint_mapping.json`, `.../Plugins/Enterprise/GLTFExporter/Source/GLTFExporter/Public/Options/GLTFExportOptions.h`, `E:/mocap-metahuman/TkaMocap/TkaMocap.uproject`, `E:/mocap-metahuman/retarget/retarget_to_mixamo.py`, `E:/mocap-metahuman/D2-SETUP.md`
