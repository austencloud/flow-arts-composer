# Avatar Hunt: Rocketbox, MakeHuman/MPFB2, and a bounded free-pack sweep

Research subagent output, accessed 2026-10-23. Free sources only; no accounts, no model packs downloaded (one preview JPG and one preview PNG from the Rocketbox repo were viewed for the visual-bar judgment). Items marked **(inference)** are not verified from a primary source.

## Summary table

| Candidate | License (verified line) | Realistic? | Finger bones | GLB <= 5 MB plausible? | Verdict | Why |
|---|---|---|---|---|---|---|
| Microsoft Rocketbox (115 avatars) | MIT, repo-wide, unqualified ([LICENSE.md](https://github.com/microsoft/Microsoft-Rocketbox/blob/master/LICENSE.md)) | Yes: photo-textured faces and clothing, circa-2010s shading, hair cards | Yes (30, inferred from the paper's 53-bone count) | Yes (about 10k tris, 2K textures down to 1024 WebP) | **Advance** | Best realistic faces and clothing of anything free with a clean license. Costs: Bip01 to Mixamo rig conversion, hair alpha, dated look. |
| MPFB2 / MakeHuman output | Generated models CC0; assets CC0 (some packs CC-BY); MPFB code GPLv3 ([LICENSE.md](https://github.com/makehumancommunity/mpfb2/blob/master/LICENSE.md)) | Moderate; plain at medium shot | Yes (already proven in TKA) | Yes (2.8 to 3.3 MB measured in TKA) | **Fallback (keep)** | Already working and license-clean; can improve via CC0 skins, eyes, expression packs. Asset repo went offline 2026-10-21. |
| Quaternius Universal Base Characters | Pack page says CC0; site license page now publishes "Quaternius Asset Licence" (updated 2026-08-28) with a no-redistribution clause | No, stylized low-poly (about 13k tris) | Likely (third-party reading, unconfirmed) | Yes | **Fallback (stylized)**, license check needed | License ambiguity matters because TKA serves GLBs from a public CDN. |
| KayKit Adventurers | CC0 ([itch page](https://kaylousberg.itch.io/kaykit-adventurers)) | No, stylized | Not stated | Yes | Reject | Wrong visual bar; mitten hands (inference). |
| Kenney characters | CC0 (page 404'd today; long-standing policy) | No, blocky | No (inference) | Yes | Reject | Wrong visual bar. |
| Mixamo characters | Adobe terms: free with Adobe ID, raw-file redistribution not allowed (secondary quote) | Mixed | Yes (Mixamo skeleton) | Yes | Keep as is; note risk | Already in use; roster frozen, service in maintenance mode. |
| Blender Studio (Rain, Snow, Ellie...) | CC-BY ([Rain page](https://studio.blender.org/characters/rain/)) | Stylized cartoon | Yes (own rig, not Mixamo) | Plausible | Reject | Rig is not Mixamo-style; stylized. |
| Polygonal Mind 100Avatars | CC-BY text in repo, plus "don't sell unmodified" request | No, 2018 low-poly look | Mixamo-rigged | Yes | Reject | Wrong visual bar. |
| Daz Genesis | Daz EULA: no redistributable/extractable content | Realistic | Yes | n/a | **Reject** | License forbids shipping extractable content in a public app. |
| Reallusion free CC bases | EULA bars public availability, no re-export without permission (secondary sources) | Realistic | Yes | n/a | **Reject** | Same problem as Daz. |

**Surprises**
1. Rocketbox is genuinely MIT, but only since December 2020. The 2020 Microsoft blog and the paper still say "free for research and academic use." The repo license is the operative text; the mismatch is worth a note in the credits file.
2. The MakeHuman **asset repository and forum were shut down on 2026-10-21** (PHP security precaution). The static asset packs and GitHub remain online. Individual repo assets cannot be downloaded right now.
3. Quaternius published a new license (updated 2026-08-28) that forbids redistributing assets "as a standalone asset," while pack pages still say CC0.
4. Mixamo's own terms (no redistribution of raw files) have the same shape as the Quaternius risk, and TKA already serves Mixamo-derived GLBs from a public CDN. Flagged for the census agent, not investigated here.

---

## 1. Microsoft Rocketbox

### License: verified MIT, with a history caveat
- GitHub API reports `license: MIT`, repo **archived**, last push 2022-10-02, default branch `master` (`gh api repos/microsoft/Microsoft-Rocketbox`, 2026-10-23).
- `LICENSE.md` (raw file) is the standard MIT text, "Copyright (c) 2020 Microsoft". Key grant: "to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software ... subject to the following conditions: The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software."
- README: "12/2020: Updated license to MIT." and "November 2020 License Update: The library of avatars is now released under MIT License." There is no separate license file for avatars versus code, and no non-commercial or research-only clause in the repo today.
- History caveat: the March 2020 Microsoft Research [blog post](https://www.microsoft.com/en-us/research/blog/microsoft-rocketbox-avatar-library-now-available-for-research-and-academic-use/) says "a publicly available resource for free research and academic use," and the Frontiers [paper](https://www.frontiersin.org/articles/10.3389/frvir.2020.561558/full) Table 1 says "Free for research and academic use." Both predate the MIT change. The README still asks researchers to cite the paper (a request, not a condition).
- Practical condition for TKA: keep the copyright and permission notice with redistributed copies. A credits page, or the license text beside the GLBs on the CDN, satisfies this **(inference, ordinary reading of MIT)**.
- Not needed for avatars: [issue #24](https://github.com/microsoft/Microsoft-Rocketbox/issues/24) asks whether the animation files are MIT; Microsoft has not answered.
- Likeness: the paper says the avatars are based on photos of real people but "strongly modified," so they "represent generic humans that do not exist in reality." No separate likeness release is in the repo. Low risk, worth recording **(inference)**.

### Formats and size
- Repo tree (GitHub API, 2026-10-23): 728 FBX, 2,060 TGA, 279 PNG, 120 `.max` sources; 115 characters (Adults 40, Children 4, Professions 70+).
- Per avatar (sample `Female_Adult_01`): `Export/<Name>.fbx` about 0.6 MB, `Export/<Name>_facial.fbx` about 2.2 MB, and eight 2048x2048 TGA textures of about 12.6 MB each (the opacity map is 16.8 MB, 32-bit).
- GitHub reports repo size about 4.1 GB; the raw tree is larger. Cloning needs no account, but a sparse or partial checkout of one avatar (about 100 MB of TGAs) is the sensible route **(inference)**.
- No glTF in the repo. FBX only, plus 3ds Max sources. Conversion goes FBX to Blender to glTF.

### Rig
- Paper: "a reliable rigged skeletal system with 56 body bones" in the text, "53 body bones and 28 facial bones" in the Figure 5 caption (inconsistent). Base FBX facial animation uses bones, not blendshapes. The `_facial.fbx` adds 15 visemes, 48 FACS and 30 Vive blendshapes; ARKit blendshapes came in June 2022 (README updates).
- Names are 3ds Max Biped, confirmed from Microsoft's own scripts (`FixRocketboxMaxImport.cs`, MoveBox): `Bip01`, `Bip01 Pelvis`, `Bip01 Spine/Spine1/Spine2`, `Bip01 Neck`, `Bip01 Head`, `Bip01 L/R Clavicle`, `UpperArm`, `Forearm`, `Hand`, `Thigh`, `Calf`, `Foot`, `Toe0`.
- Structure quirks: the Unity fix script reparents the thighs from `Spine` to `Pelvis`, and the clavicles sit under `Bip01 Neck`, not directly under Spine2.
- Fingers: not listed in any file I could read. **(inference)** 53 = 1 root + 1 pelvis + 3 spine + neck + head + 2x4 arm + 2x4 leg + 30 fingers, which matches 5 digits of 3 joints per hand, the TKA contract. One FBX must be opened to confirm.
- Rest pose: arms about 45 degrees down (A-pose). Issue #9 says "-45 degrees arms," and the preview PNG shows the same. Microsoft's newer Unity script rotates the clavicle and upper arm into a T-pose.
- Retargeting to Mixamo: needs a Bip01 to `mixamorig:` rename map, thigh and clavicle reparenting, and clavicle to Shoulder mapping. Alternative **(inference)**: strip the skeleton and let Mixamo auto-rig the T-posed mesh, which gives the exact Mixamo skeleton but drops facial bones and uses Mixamo's weights.

### Polycount and textures
- Paper: LODs "hipoly (10.000 triangles), midpoly (5.000 triangles), lowpoly (2.500 triangles), and ultralowpoly (500 triangles)." LODs live inside one FBX (the Unity script "selects the highest resolution mesh"). TKA takes hipoly and discards the rest, so no decimation is needed.
- Paper: "Textures are usually included with a resolution of 2048x2048 pixels, with one separate texture for the head and another one for the body." Maps are color, normal, specular, plus a head wrinkle normal and an opacity map. No roughness, metalness or AO.
- After a 1024 WebP resize, 3 to 4 textures plus about 10k tris is well under 5 MB **(inference)**.

### Visual quality, honest read
Observed from the repo's `AvatarsSample.jpg` and `Female_Adult_01.png` previews (2026-10-23): photo-based faces with real eye detail and skin texture, and real clothing texture (denim wash, blazer weave, a pilot cap). Face and clothing are clearly better than the plain MPFB outputs. It still looks like a 2012 to 2018 game NPC: spec/gloss shading, hair as alpha-textured cards (soft, dated), low-poly hands, no cloth physics. It is not MetaHuman or MetaPerson level. At a medium shot, face and clothing would likely read as "good" and hair as "dated" **(inference)**.

### Practical issues found
- Blender import: [issue #2](https://github.com/microsoft/Microsoft-Rocketbox/issues/2) documents hard-coded texture paths and an opacity material that renders fully transparent unless blend mode is changed; workaround scripts exist. For glTF this means hair and eyelash materials need `alphaMode` MASK or BLEND.
- [Issue #17](https://github.com/microsoft/Microsoft-Rocketbox/issues/17): an exported FBX re-imported into Blender looked distorted (unanswered).
- [Issue #18](https://github.com/microsoft/Microsoft-Rocketbox/issues/18): UE4 mannequin retarget unanswered. Microsoft's Unreal batch importer targets UE 4.24/4.25, so UE 5.8 needs adaptation.
- Shoulder deformation: overhead and crossed-arm quality is unknown. The clavicle-under-neck Biped layout, plus the paper's warning that "extreme scaling" causes skin-weight errors, means this needs a test **(inference)**.
- No published Rocketbox-to-glTF or three.js example found (web searches and GitHub repo searches for `rocketbox gltf` and `rocketbox blender` returned nothing relevant). Rocketbox lives in Unity, Unreal, Vizard and Vicon territory. Expect to build the converter ourselves.
- MoveBox is a Kinect/VIBE motion-capture-to-Rocketbox Unity library. It does not matter for TKA.

### Verdict
**Advance** to a two-avatar proof: convert `Female_Adult_01` and one male profession avatar to a Mixamo-named skeleton, export GLB, and run the existing grip and shoulder checks. If the shoulder weights survive overhead and crossed arms, Rocketbox gives about 100 diverse, clean-licensed people for free.

---

## 2. MakeHuman / MPFB2

Not repeating the TKA proof. Existing evidence: `docs/research/mpfb-proof-2026-09-08.md` (MPFB 2.0.17, Blender 5.0.1, 2.8 to 3.3 MB GLB, 52 bones, 30 finger bones, plain skin and clothes) and `docs/research/character-playground.md`.

### (a) License of the output
- Official repo statement ([mpfb2 LICENSE.md](https://github.com/makehumancommunity/mpfb2/blob/master/LICENSE.md)): "MPFB uses the same license setup as MakeHuman, but with GPLv3 as source code license rather than AGPL."
- Assets: base mesh and proxies, targets and modifiers, textures, clothes (any MHCLO-based asset), rigs, poses and expressions "have been released under CC0 1.0 Universal."
- Output (section D): "It is the opinion of the MakeHuman team that no output from MPFB contains any trace of program logic ... what you get is a combination of assets and your own creative input. As the assets have been released under CC0, there is no limitation on what you can do with this combined output." And: "the MakeHuman team makes no claim whatsoever over output such as: Exports to files (FBX, OBJ, DAE, MHX2...), Graphical data generated via scripting or plugins, Renderings, Screenshots, Saved model files. We regard these things as your data, which is yours to handle as you see fit."
- MakeHuman FAQ ([Can I sell models created with MakeHuman?](https://static.makehumancommunity.org/makehuman/faq/can_i_sell_models_created_with_makehuman.html)): "The exported models end up being licensed CC0 ... for all practical purposes it places no restrictions on the licensee." And [Are MakeHuman files free?](https://static.makehumancommunity.org/makehuman/faq/are_makehuman_files_free.html): you can "Use a character model in a closed source game without need for attribution" and "Sell a character model."
- [License page](https://static.makehumancommunity.org/about/license.html): "All core assets are shared under Creative Commons, CC0 ... You do not need to pay anything, include any copyright notices nor give attribution." Code: MPFB GPL, MakeHuman AGPL.
- Residual risk **(inference)**: the CC0 claim covers core assets. Third-party packs (Hair 02, dresses, some eye materials) are CC-BY and need credit. The proof's rights record (`scripts/characters/mpfb-proof.provenance.json`) should list the license per asset used. The `.blend` and GLB hold no GPL code, so GPL does not attach.

### (b) Path to better visual quality inside the ecosystem
- **Asset repository is down.** News 2026-10-21 ([source](https://static.makehumancommunity.org/news/2026-10-21-community-site-shut-down.html)): "The legacy makehuman infrastructure (the forum and the asset repo) run on PHP too. As a precation, I have now brought them down. ... The static site (this site) with the asset packs and (obviously) the github repos are still online and will remain so. ... the forum and the asset repo is likely to be down for some time." The only current route is the **static asset packs**; download what we want while they are up.
- Asset packs ([index](https://static.makehumancommunity.org/assets/assetpacks/index.html)) declare a license per pack in only two categories, **CC0** and **CC-BY**. No AGPL pack appears on the index (page contains no "AGPL"). Legacy individual repo assets may carry other licenses **(inference from memory, unverified)**, and they are unreachable now.
- Useful CC0 packs for the "plain" weakness: Skins 01/02/03 (natural female, natural male, non-natural; Skins 01 is 99 MB and includes makeup and freckles variants; some names say "with_genitals," so pick clothed-safe skins and check the texture), Eyebrows 01 and Eyelashes 01 ("high-res ... by Mindfront"), System eye materials 01/02, Hair 01 (low-poly stylized), Suits 01 to 05, Shirts, Pants, Shoes, Hats. CC-BY: Hair 02 ("mostly high-poly hair by Elvaerwyn"), Hair 03, Dress 02/03, System eye materials 03.
- Expressions now exist: Faceunits 01 (ARKit style), Visemes 01 (Microsoft style) and 02 (Meta style), all CC0, plus an expression toolset in MPFB 2.0.16 ([release notes](https://static.makehumancommunity.org/mpfb/releases/release_2016.html)). This answers TKA's "no expression" gap at the cost of larger GLBs **(inference)**.
- MakeHuman 1.x vs MPFB2 ([FAQ](https://static.makehumancommunity.org/mpfb/faq/differences_between_mpfb2_and_makehuman.html)): "all assets are shared between MPFB2 and MakeHuman. They use the same file formats and the same system assets, such as the base mesh and the body modifications." MHM files open in MPFB2. The MakeHuman 1.x GUI is effectively frozen ([current status](https://static.makehumancommunity.org/makehuman/faq/current_status.html)); TKA has no reason to use it.
- Proxy topologies: MPFB ships topology proxies in the system assets pack, and 2.0.18 lets them be unequipped. A lower-poly proxy saves size but may hurt face and shoulder deformation **(inference)**.
- Photoreal-ish MakeHuman results 2024 to 2026: none found. Searches returned only tool and tutorial coverage ([Digital Production on MPFB 2](https://digitalproduction.com/2025/03/14/mpfb-2-blenders-new-character-generation-sidekick/)). The realistic skin models (MakeSkin, Enhanced, Multilayered) are shader-based; the docs name GameEngine as the model for export outside Blender ([skin docs](https://static.makehumancommunity.org/mpfb/docs/characters/skin.html)), and a community post warns the glTF exporter cannot handle the complex node setups. So the glTF ceiling is texture-baked, roughly what the proof already shows **(inference)**.
- Net: expect stepwise improvement (better skins, high-res brows and lashes, Hair 02 as alpha-card hair, expression shape keys), not a jump to Rocketbox-level facial realism. The base head is a generic MakeHuman head.

### (c) Version and Blender compatibility today
- Latest MPFB2: **v2.0.18, published 2026-10-11** (GitHub releases; `blender_manifest.toml` has `version = "2.0.18"`, `blender_version_min = "4.2.0"`, license `SPDX:GPL-3.0-or-later`). Repo last pushed 2026-10-20. TKA's proof used 2.0.17.
- Blender 5: the README says "MPFB 2.x requires a Blender version of at least 4.2." The 2.0.18 notes list "Hair editor Blender 5.2 compatibility" and a Rigify property fix for current Rigify. [Issue #435](https://github.com/makehumancommunity/mpfb2/issues/435) (closed 2026-09-20) is the Blender 5.2 hair-editor fix. Open [issue #453](https://github.com/makehumancommunity/mpfb2/issues/453) (2026-10-19) is a Blender API change in normal-map baking. MPFB2 therefore runs on Blender 5.x with small API breakages fixed as they appear. TKA's Blender 5.0.1 is fine.
- Open [issue #358](https://github.com/makehumancommunity/mpfb2/issues/358), "hands and feets crushed when setting up Mixamo animated rig," touches retargeting; TKA's pipeline already works around the thumb and hand issues.

### Verdict
**Fallback / keep**, with an optional second quality pass using CC0 skins, Mindfront eyebrows and lashes, and Faceunits for expressions. Do not rely on the asset repo until it returns.

---

## 3. Bounded sweep of other free humanoid packs

- **Quaternius Universal Base Characters** ([pack page](https://quaternius.com/packs/universalbasecharacters.html)). Page text: "Free to use in personal, educational and commercial projects" (CC0); "6 Base models" (Superhero, Regular, Teen, male and female), "FBX and .glTF," "Humanoid Rig compatible with retargeting in any engine," "Average 13k triangle count," "20 Hairstyles," compatible with the Universal Animation Library. A third-party blog reads a 65-joint skeleton with 15 finger joints per hand across Quaternius packs; unconfirmed for this pack. Stylized semi-cartoon, not realistic. Not Mixamo-named, so it needs a name map. **License warning:** [quaternius.com/license.html](https://quaternius.com/license.html) ("Last updated: 8/28/2026") is the "Quaternius Asset Licence": no attribution, commercial use fine, "Incorporate the Assets (in original or modified form) into a Product" allowed, but section 3(a) forbids "extract, repackage, sublicense, sell, or otherwise redistribute the Assets" as a "standalone asset, asset pack, stock file, template, or similar product," "whether for free or for payment, and whether alone or bundled." Shipping GLBs from a public CDN is a gray zone **(inference)**. Pack pages still say CC0, and downloads obtained under CC0 are probably unaffected **(inference)**. Verdict: fallback for a stylized tier; ask Austen before using.
- **Quaternius Universal Animation Library / Ultimate Modular Characters**: CC0 on the pack pages; "universal humanoid rig"; modular men, 11 characters, 24 animations. Same caveat. Not needed.
- **KayKit Adventurers** ([itch](https://kaylousberg.itch.io/kaykit-adventurers)): "Creative Commons Zero v1.0 Universal," FBX and GLTF, low poly with a 1024 gradient atlas; fingers not mentioned. Fantasy stylized. Reject for TKA.
- **Kenney animated characters**: CC0, blocky. The pack page 404'd today; CC0 comes from Kenney's long-standing policy **(inference, not re-verified)**. Reject.
- **Mixamo**: free with an Adobe account. Per Adobe's licensing FAQ as relayed by [Cinevva](https://app.cinevva.com/guides/free-rigged-3d-character-models), commercial use is allowed and redistributing raw files as packs is not; Adobe's FAQ page returned 403 to me, so this is secondhand. Status: online, maintenance mode, no new characters in years, a June 2025 multi-day outage, no announced shutdown ([Cinevva 2026](https://app.cinevva.com/guides/free-character-animations-rigging)). The fixed roster supports keeping a non-Mixamo source.
- **Blender Studio characters** ([library](https://studio.blender.org/characters/); [Rain](https://studio.blender.org/characters/rain/)): Rain is CC-BY with required attribution, free `.blend` download (64.4 MB), no login stated. The rig is Blender Studio's own (CloudRig lineage), not Mixamo. Cartoon style. Many are labeled "Free": Rain, Snow, Ellie, Phil, Jay, Victoria, Rex and others. Reject for TKA: stylized, heavy rig conversion.
- **Polygonal Mind 100Avatars** ([repo](https://github.com/PolygonalMind/100Avatars)): 200 folders of FBX, VRM, PNG; `CCLicense.md` carries CC-BY wording; README: "you can't sell them directly." 2018 low-poly/voxel look, Mixamo-rigged. Reject on visual bar. The "R1/R2 CC0" repackaging is secondary-source only.
- **Daz3D Genesis**: [EULA](https://www.daz3d.com/eula) says users may not "publish or sell any product from which Content can be separately exported, extracted or de-compiled into any re-distributable form." The Interactive License requires CRT Content not be "available to end users in their native formats" and needs a paid license. A public GLB on a CDN is exactly that. **Ruled out.**
- **Reallusion free CC bases**: secondary sources say commercial use inside games is allowed, but characters "cannot" be repurposed into other formats or mass distributed without permission, and export-licensed content "must not be available for public download or use." I did not retrieve the current EULA. **Ruled out** unless the current EULA says otherwise.
- **Poly Haven**: no humans. **Sketchfab/Fab**: per-model licensing; no specific CC0 realistic rigged human with a Mixamo skeleton was verified in this sweep.

---

## Recommendation
1. Prototype Rocketbox on two avatars (convert, rename to Mixamo, check shoulders and grip). It is the only free source here that is both realistic and cleanly licensed.
2. Keep MPFB2 as the generator and consider a CC0 asset upgrade pass; download the asset packs now while the static site is up.
3. Do not pursue Daz, Reallusion, Kenney, KayKit, Blender Studio or 100Avatars. Hold Quaternius until Austen decides on the new license's gray zone.

## Sources (all accessed 2026-10-23)
- https://github.com/microsoft/Microsoft-Rocketbox (README, LICENSE.md, issues #2, #9, #15, #17, #18, #24, tree via GitHub API)
- https://github.com/microsoft/Microsoft-Rocketbox/blob/master/Assets/Editor/FixRocketboxMaxImport.cs
- https://github.com/microsoft/MoveBox-for-Microsoft-Rocketbox
- https://www.frontiersin.org/articles/10.3389/frvir.2020.561558/full
- https://www.microsoft.com/en-us/research/blog/microsoft-rocketbox-avatar-library-now-available-for-research-and-academic-use/
- https://github.com/makehumancommunity/mpfb2 (LICENSE.md, README.md, releases, blender_manifest.toml, issues #358, #435, #453)
- https://static.makehumancommunity.org/about/license.html
- https://static.makehumancommunity.org/makehuman/faq/can_i_sell_models_created_with_makehuman.html
- https://static.makehumancommunity.org/makehuman/faq/are_makehuman_files_free.html
- https://static.makehumancommunity.org/makehuman/faq/current_status.html
- https://static.makehumancommunity.org/mpfb/faq/differences_between_mpfb2_and_makehuman.html
- https://static.makehumancommunity.org/news/2026-10-21-community-site-shut-down.html
- https://static.makehumancommunity.org/assets/assetpacks/index.html and /skins01.html and /faq.html
- https://static.makehumancommunity.org/mpfb/releases/release_2016.html, release_2017.html, release_2018.html
- https://static.makehumancommunity.org/mpfb/docs/characters/skin.html
- https://digitalproduction.com/2025/03/14/mpfb-2-blenders-new-character-generation-sidekick/
- https://quaternius.com/packs/universalbasecharacters.html, https://quaternius.com/license.html, https://quaternius.com/packs/universalanimationlibrary.html, https://quaternius.com/packs/ultimatemodularcharacters.html
- https://kaylousberg.itch.io/kaykit-adventurers
- https://app.cinevva.com/guides/free-rigged-3d-character-models (secondary)
- https://app.cinevva.com/guides/free-character-animations-rigging (secondary)
- https://studio.blender.org/characters/ and https://studio.blender.org/characters/rain/
- https://github.com/PolygonalMind/100Avatars
- https://www.daz3d.com/eula
- https://forum.reallusion.com/335621 (secondary, via search)
- TKA internal: docs/research/mpfb-proof-2026-09-08.md, docs/research/character-playground.md
