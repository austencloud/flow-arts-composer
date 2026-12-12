# Marketplace sweep: free, realistic, rigged humans (Avatar Hunt)

Access date for every source: 2026-10-23. Public pages and public APIs only. No accounts, downloads or purchases.
Labels: **Verified** = read on the source page or API today. **Inferred** = my reading, not stated by the source.

## Bottom line

1. The licence is the real filter. Our delivery is a plain GLB on a public CDN, so anyone can extract it. Fab Standard, Mixamo, Unity Asset Store and TurboSquid/CGTrader RF licences all expect the buyer to stop end users extracting the raw file. Only open grants (MIT, CC-BY, CC0) fit.
2. Best find: **Microsoft Rocketbox** (MIT, 40 adult avatars, about 10k tris, 2048 textures, Biped skeleton that appears to include fingers). It is a GitHub archive, not a marketplace, but it beats every marketplace result.
3. Best marketplace find: **Renderpeople "Animated/Rigged" free people on Sketchfab, CC-BY 4.0**. Photoreal scans in casual clothes, about 20k tris, one texture. Finger bones are unverified.
4. Sketchfab free CC-BY downloads still work in 2026 (the API returned downloadable models). CC0 realistic rigged humans: none found.
5. Fab listing pages returned HTTP 403 to my fetcher, so I verified no Fab listing. MetaHuman now allows other engines but needs an Epic login.

## Summary table

| Name | Source URL | Licence | Rig / fingers | Tris | Realism | Verdict |
|---|---|---|---|---|---|---|
| Rocketbox Adults (Male_Adult_01-21, Female_Adult_01-17, Female_Party_01-02) | https://github.com/microsoft/Microsoft-Rocketbox | MIT | Biped, 53 body + 28 facial bones (fingers inferred) | 10k hipoly (LODs 5k/2.5k/0.5k) | Realistic, dated low-poly game look | **Top candidate**; needs bone rename and a look at faces/hair |
| Manuel Animated 001 (dancing man, casual) | https://sketchfab.com/3d-models/none-e65e0fef4e0743868c8d5bff36d61116 | CC-BY 4.0 | Skeleton, no control rig; fingers unverified | 23,406 | Photoreal scan | **Strong**, pending finger check |
| Sophia Animated 003 (casual woman) | https://sketchfab.com/3d-models/none-dc448c3be0e74f96a55fb475a13433cf | CC-BY 4.0 | Skeleton + baked idle; fingers unverified | 16,475 | Photoreal scan | **Strong**, pending finger check |
| Nathan Animated 003 (walking man, casual) | https://sketchfab.com/3d-models/none-143a2b1ea5eb4385ae90a73657aca3bc | CC-BY 4.0 | Skeleton + baked walk; fingers unverified | 21,506 | Photoreal scan | Good |
| Eric Rigged 001 (business man) | https://sketchfab.com/3d-models/none-a46bc9f67aaa415bb4f3241eef900e7f | CC-BY 4.0 | Bound skeleton, no baked clip; fingers unverified | 20,542 | Photoreal scan | Good, but office wear |
| Carla Rigged 001 / Claudia Rigged 002 (business women) | https://sketchfab.com/3d-models/none-acf520f450d14dd799f98a6fede3edf5 and https://sketchfab.com/3d-models/none-c659bd0accab47c6bbe390cf822a2b92 | CC-BY 4.0 | Skeleton + control rig | 19,988 / 21,492 | Photoreal scan | Good, business wear |
| Human scanned with iPhone X (in3D) | https://sketchfab.com/3d-models/none-73e467dfc8a04914bb314a9410077858 | CC-BY 4.0 | "autorig" (probably Mixamo-style; unverified) | 37,210 | Phone scan, one texture | Maybe; quality likely rough |
| Just man (vrimen) | https://sketchfab.com/3d-models/none-e77a26778dc14b3c8f4838fe6a827dc3 | CC-BY 4.0 | Rigged and skinned; fingers unverified | 44,760 (listing text says 22,790) | Game-style realistic, leather jacket | Maybe; look not checked |
| Einar (Blender Studio, "Charge") | https://studio.blender.org/characters/einar/v1/ | CC-BY 4.0 | CloudRig, IK/FK, bendy bones | not stated | Realistic, scavenger outfit and robot arm | Reject for look and weight |
| MetaHuman presets | https://www.metahuman.com/ | Epic MetaHuman terms (press-reported) | MetaHuman skeleton, not Mixamo | LOD0 very heavy | Best realism | Defer: Epic login, heavy, skeleton remap |
| Mixamo characters | https://www.mixamo.com/ | Adobe terms | Mixamo (exact match) | about 10-60k | Mixed | Already in use; raw-file redistribution is forbidden |

## 1. Fab (fab.com)

**Status of verification.** Every fab.com URL I tried (EULA, licences page, listing pages) returned HTTP 403 to the fetcher. I read Fab's terms only through Epic's developer docs, CG Channel and third-party summaries. Treat the licence points below as secondary.

**Licence types on a listing (Verified, Epic docs "Licenses and Pricing in Fab"):** "Creative Commons Attribution (CC-BY) (Free)" and "Standard (Free or For Sale)". Standard has "Personal" and "Professional" tiers by buyer revenue (above or below $100,000 in the last 12 months). Both carry the same scope of rights. A third type, the legacy UE Marketplace License, remains on migrated items: "Epic Games is phasing out the UE Marketplace License", "new products cannot be published under that license".

**The "Unreal only" versus "Standard" question.**
- Standard is not Unreal-only. CG Channel (2024-11-07): the Standard License "permits commercial use in games, animations, VFX and motion graphics projects created in any CG application or game engine." (Verified in CG Channel; the Fab summary page itself was not readable.)
- The Unreal-only licence is the legacy UE Marketplace License, on old items not yet updated. Check each listing's licence box. My inference from the docs, not a quoted line.
- The thing that hurts us is distribution. A licensing wiki summary says the buyer "must restrict end users from extracting or using the Content outside the Project." Standard content may be shared "standalone" only with collaborators, and the licence bars standalone sale or free redistribution. The grant is "to privately use, reproduce, display" and sharing is governed by EULA sections 4 and 5 (I could not read those). Inference: a public CDN serving a raw GLB fails the no-extraction condition. Get a read of EULA sections 4-5 before using any Standard asset.
- CC-BY listings on Fab carry no such restriction, only attribution. CC0 cannot migrate from Sketchfab to Fab.

**Concrete Fab listings.** None verified (403). Leads from search snippets only:
- https://www.fab.com/listings/1c2f2267-751c-47fc-98b5-879a1008d4a5 : a "realistic young male" in a casual outfit, "fully rigged", FBX and Blender files. Licence and price not visible. Unverified.
- A MakeHuman-derived CC0 base body on Fab (OBJ, GLB, STL). Not rigged, no clothing. Not useful on its own.
- Reallusion "Max / Winston / Izzy": realistic but UE 4.17-era and not migrated to Fab. Skip.
- Epic's fantasy Paragon characters: skipped as instructed.

**MetaHuman (free, but account-gated).** CG Channel (2025-06-04): MetaHuman characters "can be used in games created in other engines, like Unity or Godot", are "classed as 'non-engine products'", and "can also now be sold on online marketplaces". The toolset sits under the Unreal EULA, free under $1M revenue. Press does not address raw-file redistribution or glTF export. The metahuman.com licence page redirected to an Epic login, so I did not read it. Obstacles: Epic account, MetaHuman skeleton (not Mixamo), LOD0 far over 5 MB, no stated redistribution grant. Not a candidate without a separate study.

## 2. Sketchfab

**Status (Verified today):** the public API search returns `isDownloadable: true` models under CC-BY, and the 2024 Sketchfab blog says "Free and view-only models will remain where they are" with advance notice before free downloads are dropped. Third-party 2026 guides say downloads still work. I found no dated end notice. Wikipedia and a 2026 guide say KitBash acquired Sketchfab in August 2026 (dates conflict: Aug 10 or 12). Risk: CC0, CC-BY-SA, NC and ND cannot move to Fab, so downloads of these may vanish later. Fetch and archive any model you keep.

**Licence quoted by the API for CC-BY items:** "Author must be credited. Commercial use is allowed." (https://creativecommons.org/licenses/by/4.0/). Attribution in the app is acceptable. Reject CC-BY-NC, -ND, -SA.

**CC0:** searches for rigged, human, avatar, woman and character under CC0 returned only museum scans, statues and anatomy figures. No rigged CC0 human found.

### Renderpeople on Sketchfab (best marketplace family)
All published 2020-05, CC-BY 4.0, downloadable, tagged `noai` (no AI training; irrelevant to us). Description for Manuel: "motion-capture animation cleaned, optimized, and baked onto the skeleton", "no control rig", "about 10k polycount", "8k textures", Diffuse, Normal, Alpha.
- Manuel Animated 001 (dancing man, casual): 23,406 faces, 11,778 verts, 1 texture. Looping dance clip is on the skeleton.
- Sophia Animated 003: 16,475 faces, 8,320 verts, 1 texture, tagged `casual`.
- Nathan Animated 003: 21,506 faces, walking, tagged `casual`.
- Eric Rigged 001, Carla Rigged 001, Claudia Rigged 002: 19,988-21,492 faces, business wear, "skeleton already bound to the mesh". Eric has 2 textures.
- Fingers: **not stated anywhere I could read**. Renderpeople's own page lists "Rigged People" with a "ready-to-use control rig" and says nothing about finger bones. The first thing to do is open one FBX or GLB and count hand bones.
- Size estimate (inference): 20k tris geometry about 0.6-0.9 MB, plus one 8K texture reduced to 1024 WebP about 0.2-0.4 MB. Total about 1-1.5 MB.
- Licence caveat: Renderpeople's own site says free models "are subject to the same terms of use as the charged models in the shop". Their T&C page 404'd, so I could not read those terms. The CC-BY grant on the Sketchfab listing is the cleaner grant. Cite it and keep the Sketchfab URL on file.

### Other CC-BY humans
- **Human 3D model scanned with iPhone X** (in3D): "Rigged and animated human character", "automatically riged". 37,210 faces, 1 texture. Phone-scan quality; clothing and face probably soft.
- **Just man** (vrimen): description says "Texture sizes are 2048 for the body, head, jacket, pants, and shoes" and rigged and skinned. 44,760 faces in metadata. Leather jacket; tagged stylized, low-poly and realistic. Look unchecked.
- **Realistic Old Russian Guy (animated)**, jungle_jim (published 2024-05): facial rig, 53,891 faces, 18 textures, "Can be used as an old bouncer or a ballerina". Bald, heavy, swim styling. Wrong look.
- **Mixed Adult Male**, iDuntthinkso: realistic, 115k faces, 27 textures, "Not rigged". Reject.
- **Rigged Female Character in Blue Ruffle Dress** (florah, 2026-06): CC-BY, 525,954 faces. Far too heavy, and the dress is formal. Reject.
- Search also surfaced SWAT/FSB operators (soldiers) and "Indian Man in suit" (Nodeaxis, 78k faces, suit). Out of scope.

## 3. Mixamo

- **Online?** Inconclusive. The homepage fetch only showed "Loading Mixamo" (JS app). Adobe community posts of 2025-06-18 report uploads and downloads failing and users guessing it is discontinued. Nothing from 2026 and no Adobe sunset announcement found. Adobe's 2019 note retired Fuse, not Mixamo.
- **Terms (Verified, Adobe community copy of the FAQ, dated 2022):** "You can use the auto-rigger, characters and animations in any type of creative project." "the only thing you can't do is distribute the raw character and animation files. You may not distribute the files to customers or non-team members however." "The only research application Mixamo content can't be used in is training machine-learning models." The FAQ page itself (helpx.adobe.com) returned 403, and the copy still calls Mixamo a "limited duration technology preview".
- **Implication for TKA (inference):** serving the original Mixamo mesh as a public GLB is "distributing the raw character file". The ~14 Mixamo characters already in the bundle carry that risk. This is not new risk from this sweep, but worth a decision.
- Mixamo is still the only source with the exact skeleton, so the Rocketbox and Renderpeople rigs would need bone renaming or a retarget.

## 4. Blender Studio characters

The page lists 52 characters; 22 are tagged "Free". Per-character pages state the licence.
- **Einar** (Charge): "realistic human character, the Studio's first attempt at one"; CC-BY 4.0; credit "Einar Rig (CC-BY) Blender Foundation | studio.blender.org". Download 553 MB .zip, needs Blender 3.5+. CloudRig with IK/FK and bendy-bone neck; users report neck-bone problems exporting to GLB/FBX. Clothes made from scrap. Not a casual performer, heavy.
- **Victoria** (Sprite Fright): CC-BY 4.0, 10.6 MB .blend, CloudRig, camping outfit. Stylised cartoon.
- **Phil** and the other Sprite Fright / Spring-era characters: CC-BY, cartoon proportions. Phil needs Blender 3.3-3.6.
- No Blender Studio free character is a realistic adult in everyday clothes. Rigify/CloudRig also needs conversion (deform-bone export, finger rename). Verdict: skip.

## 5. Other sources

- **Microsoft Rocketbox** (GitHub, not a marketplace). Verified: "The library of avatars is now released under MIT License." (README; relicensed Dec 2020). 115 avatars. `Assets/Avatars/Adults` has 40 folders (Female_Adult_01-17, Female_Party_01-02, Male_Adult_01-21), plus Children and Professions. Frontiers paper: four LODs "hipoly (10.000 triangles), midpoly (5.000), lowpoly (2.500), ultralowpoly (500)", "56 body bones" (figure caption says 53 body and 28 facial), "Textures are usually included with a resolution of 2048x2048 pixels, with one separate texture for the head and another one for the body". 417 animations exist. Male_Adult_01 FBX is 521 KB, the facial-blendshape FBX 1.96 MB.
  - Fingers: the sources do not say. Inference: 53 body bones fits a 3ds Max Biped with five 3-link fingers per hand (about 23 body bones + 30 finger bones). Confirm by opening one FBX.
  - Clothing is baked into the mesh (the paper lists it as a limitation). Adults include casual, business and party outfits (inference from folder names only; not seen). Facial look is mid-2010s game level, not photoreal.
  - Caveats: the repo is archived and read-only (last push 2022-10-02). The paper says "Free for research and academic use", which predates the MIT relicensing; the README's MIT line governs. I could not open a LICENSE file (path 404), so quote the README line and keep the repo URL. MIT requires keeping the copyright notice with copies.
  - Size estimate (inference): 10k tris + two 1024 WebP textures, about 0.8-1.3 MB.
- **Polyhaven, ambientCG:** no humans (not re-verified; known CC0 for textures, HDRIs and props).
- **Unity Asset Store.** Verified (Unity Support article): assets can be used "with other engines, as long as you comply with the ... EULA"; but "Assets cannot be redistributed as standalone items or in a way that allows others to extract them from your final product", and "Users of your project cannot access or extract the raw asset files." A public GLB breaks this. Skip.
- **TurboSquid / CGTrader.** TurboSquid's licensing page (secondary summary) says models in a redistributed product "must be incorporated into a larger creation and not in an open format that others can be downloaded". CGTrader's licence page had no terms and TurboSquid's free-rigged search returned 403, so I name no models. Same extraction problem as above.
- **RenderPeople (site).** Free section: "Rigged People" (10-15k tris, Max/C4D/Maya/UE4/Unity/FBX), "Animated People", "Posed People" incl. a "NEW" pack with GLB. Page says "Free Commercial Use" with the same terms as paid models; control rig, finger bones not stated. Prefer the Sketchfab CC-BY copies.
- **AXYZ Design:** homepage shows no free samples. **3D Scan Store:** the free head is "personal use only" (80.lv/CG Channel); no free rigged body found. **Deep3D Studio** free scans on Sketchfab (CC-BY, about 100k faces, unrigged) would need retopo and a rig. Skip.
- **Ready Player Me** is gone: public services went offline 2026-01-31 after Netflix bought it. Do not plan around it. A vendor roundup also reports "Union Avatars" offline July 2026.

## Recommended next steps (for the caller to decide)

1. Open one Rocketbox adult FBX and one Renderpeople Manuel/Sophia download in Blender (headless is fine) to count finger bones and check bone names. That is a download, so it needs Austen's go-ahead under this sweep's rules.
2. Look at 3-4 Rocketbox adults and the Renderpeople trio at medium shot for face, hair and clothes, and check shoulder deformation overhead and crossed-arms.
3. Read Fab EULA sections 4-5 in a normal browser before touching any Fab Standard asset.
4. Decide whether the existing Mixamo characters need replacing (raw-file redistribution clause).

## Sources

- Epic, Licenses and Pricing in Fab: https://dev.epicgames.com/documentation/fab/licenses-and-pricing-in-fab
- CG Channel on Fab free assets and Standard licence (2024-11-07): https://www.cgchannel.com/2024/11/epic-games-to-share-new-free-assets-on-fab-every-two-weeks
- Fab and Epic content licensing (third-party wiki): https://wiki.licenseware.io/wiki/fab-and-epic-content-licensing/
- Epic forum, Fab EULA excerpt: https://forums.unrealengine.com/t/about-lisence/2346765
- CG Channel, MetaHuman in Unity/Godot (2025-06-04): https://www.cgchannel.com/2025/06/you-can-now-sell-metahumans-or-use-them-in-unity-or-godot/
- Sketchfab API (search and models endpoints), e.g. https://api.sketchfab.com/v3/models/e65e0fef4e0743868c8d5bff36d61116
- Sketchfab blog, post-Fab update: https://sketchfab.com/blogs/community/sketchfab-update-what-you-need-to-know-now-that-fabs-live/
- Sketchfab on Wikipedia (KitBash acquisition): https://en.wikipedia.org/wiki/Sketchfab
- Renderpeople free models: https://renderpeople.com/free-3d-people/ ; CG Channel (2019): https://www.cgchannel.com/2019/07/download-four-new-free-renderpeople-stock-3d-characters/
- Microsoft Rocketbox: https://github.com/microsoft/Microsoft-Rocketbox ; paper: https://www.frontiersin.org/articles/10.3389/frvir.2020.561558/full
- Blender Studio: https://studio.blender.org/characters/ (Einar, Victoria, Phil pages)
- Mixamo FAQ (Adobe community copy): https://community.adobe.com/questions-696/mixamo-faq-licensing-royalties-ownership-eula-and-tos-589400 ; status thread: https://community.adobe.com/questions-696/mixamo-not-working-589817
- Unity Support, assets in other engines: https://support.unity.com/hc/en-us/articles/34387186019988-Can-I-use-assets-from-the-Asset-Store-with-other-engines
- TurboSquid licence: https://www.turbosquid.com/licensing (secondary summary only)
- Ready Player Me shutdown: https://genies.com/blog/ready-player-me-shutdown
