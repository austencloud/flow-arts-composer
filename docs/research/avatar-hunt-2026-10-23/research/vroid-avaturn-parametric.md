# Avatar Hunt: VRoid, Avaturn, parametric bodies, newer generators

Researched 2026-10-23 (all access dates). Read-only web research: no accounts,
downloads, trials or purchases. "Inference" marks anything not read from a
primary source. Several pixiv pages (vroid.pixiv.help, vroid.com/en/studio/*,
developer.vroid.com) sit behind a Cloudflare challenge and returned 403 to
every fetch, so the VRoid license wording below comes from search-result
summaries of those pages, not from the pages themselves. Treat VRoid license
points as "needs a human read of the live pixiv page before shipping."

## Summary table

| Candidate | License (one verified line) | Realistic look? | Finger bones | GLB <= 5 MB plausible? | Needs account? | Verdict | Why |
|---|---|---|---|---|---|---|---|
| VRoid Studio (self-made model) | pixiv says models made with the Stable Ver. may be used commercially; presets are not CC0 but usable commercially absent special clauses ([pixiv help, via search summary](https://vroid.pixiv.help/hc/en-us/articles/4405813333657-Can-I-use-the-models-created-with-VRoid-Studio-Stable-Ver-for-commercial-purposes)) | No. Anime/toon by design; "semi-real" only with custom textures and shader work | Yes, 15 per hand in the VRM spec (VRoid exports the full set; inference, not seen in a file) | Likely, after the 1024 WebP pass (inference) | Not for export (v2.14.0 login is optional, adds Premium perks) | Fallback | Cleanest license and a good rig, but the look misses a flow-arts performer brief |
| VRoid CC0 sample VRMs (base_female, base_male, hairsample_*) | CC0, "explicitly released by VRoid under CC0" ([OpenGameArt](https://opengameart.org/content/vroid-studio-cc0-models)) | No, anime | Yes (inference) | Likely | No | Fallback (stylized roster only) | Zero license risk, no sign-in, but stylized |
| Avaturn | Avatar IP stays with Avaturn; revocable license; commercial use needs notice + attribution; third-party use or over $1M revenue needs enterprise ([Terms](https://docs.google.com/document/d/e/2PACX-1vT5_TR6-MNs29LqI-LLKHvIKHVE0iluuapOpHODGRVDaqyfuCsEgaiE3ZIliI1-FN_-9rxJZ3iVo_jJ/pub)) | Yes, selfie-based, "leans more stylized" per a competitor | Yes (TKA test: all fingers, 21/22 body bones) | Probably; sample had no textures | Yes (third-party login) | Reject | Terms bar serving the GLB to the public without a paid deal |
| SMPL / SMPL-H / SMPL-X | Non-commercial research only; commercial via Meshcapade / Max Planck Innovation ([license](https://smpl.is.tue.mpg.de/modellicense.html)) | Naked untextured mesh | SMPL-H/X yes (MANO hands, 15 joints) | n/a | Yes (registration) | Reject | License, plus no clothes, hair or texture |
| Meta MHR | Apache-2.0 stated in README and LICENSE ([repo](https://github.com/facebookresearch/MHR)); HF mirrors tag the weights "SAM License" | Naked, no textures | Hand shape params; joint detail not confirmed | n/a | Weights fetched by script | Reject as avatar; body-shape source | Open and commercial-friendly, but not a finished avatar |
| Anny (NAVER) | Code Apache-2.0; MakeHuman-derived data CC0; smplx topology non-commercial ([repo](https://github.com/naver/anny)) | Naked, parametric, all ages | "makehuman" rig 163 bones, hand model | n/a | No | Reject as avatar; body-shape source | Same gap: no clothes or hair shipped |
| SKEL, STAR, SUPR, GHUM | SKEL and SUPR "available for research"; STAR sign-up license; GHUM request form | Naked | Varies | n/a | Yes | Reject | Research licenses or gated |
| MakeHuman / MPFB2 (not requested, found along the way) | Exports CC0; MPFB2 code GPLv3, bundled assets CC0 ([FAQ](https://static.makehumancommunity.org/oldsite/faq/can_i_sell_models_created_with_makehuman.html)) | Moderate; clothes and hair included, game-grade look | Yes, default and game-engine rigs (inference) | Likely | No | Worth its own lane | Only candidate here with clean license plus clothes plus hair |
| Meshy free plan | CC BY 4.0, commercial with attribution ([docs](https://docs.meshy.ai/en/webapp/pricing)) | Variable, AI-made | Unverified; auto-rig likely lacks a finger chain (inference) | Yes | Yes | Reject for the roster | Account, attribution, rig quality |
| Tripo free plan | Sources conflict ([Tripo blog](https://www.tripo3d.ai/blog/commercial-use-ai-3d-models) vs third parties) | Variable | Unverified | Yes | Yes | Reject | Unclear license, account |
| Ready Player Me | Shut down 2026-01-31 | n/a | n/a | n/a | n/a | Ruled out | No successor or open assets found |

Bottom line: VRoid is the only candidate with a clear commercial path and a
full-hand skeleton, and it fails on look. Avaturn fails on license. Parametric
bodies prove out as body-shape sources only.

## 1. VRoid Studio / VRM

### Which terms govern
- Two documents. **VRoid Studio** is software with its own terms (Studio
  terms and Guidelines). **VRoid Hub** is the upload site with per-model
  license settings. A model you make and export to your own app is governed by
  the Studio terms and by licenses of items inside it; Hub terms matter only
  if you upload there. Inference on the split, since the pages were blocked.
- The App Store text says creators "can set their own terms of use for the
  data of every model, texture, item" they make
  ([AppFollow mirror](https://apps.appfollow.io/ios/vroid-studio/6449727674?country=us)).
- pixiv Help, per search summary
  ([models made with Stable Ver.](https://vroid.pixiv.help/hc/en-us/articles/4405813333657-Can-I-use-the-models-created-with-VRoid-Studio-Stable-Ver-for-commercial-purposes)):
  models created with the Stable Version can be used commercially. The
  software itself cannot be used for commercial purposes except listed cases
  such as streaming the creation process or lectures
  ([software FAQ](https://vroid.pixiv.help/hc/en-us/articles/7818775338649-Can-I-use-VRoid-Studio-Stable-Ver-for-commercial-purposes)).
  Inference: shipping a model in a free app is fine; making it is the
  intended use. Confirm on the live page.

### Preset items (hair, clothes, textures that ship with Studio)
- pixiv says all content it provides, "including the base models when creating
  a new avatar, is not CC0," but individuals and corporations may sell or use
  preset items commercially provided the license has no special clauses
  (search summary of
  [About the conditions of use for content not owned by pixiv](https://vroid.pixiv.help/hc/en-us/articles/900004505826-About-the-conditions-of-use-for-content-not-owned-by-pixiv)
  and the Studio guidelines).
- [Do VRoid Studio's sample models come with conditions of use?](https://vroid.pixiv.help/hc/en-us/articles/4402614652569-Do-VRoid-Studio-s-sample-models-come-with-conditions-of-use):
  two classes, CC0 and individual conditions. The non-CC0 VRoidPreset A-Z
  models may be used for any purpose including profit, credit not required, but
  prohibit **redistributing the .vroid/VRM file for a fee** and **building a
  character creation service from the sample's data** (items 4-14 to 4-16 per
  the summary). TKA's roster is a free fixed set, not a creator service, but a
  "pick your avatar" picker sits near that line. Flag for a human read.
- AvatarSample_A on Hub is explicitly not CC0 and disallows redistribution and
  alteration ([VRoid Hub](https://hub.vroid.com/en/characters/2843975675147313744/models/5644550979324015604)). Avoid.
- Safest assets: the CC0 samples. OpenGameArt: "These models come from the
  alpha versions of VRoid Studio and were explicitly released by VRoid under
  CC0," including `base_female`, `base_male`, `hairsample_female/male`,
  `sakurada_fumiriya`, `sendagaya_shino` (AvatarSample A-C excluded as "more
  restrictive") ([OpenGameArt](https://opengameart.org/content/vroid-studio-cc0-models)).
  A third-party mirror quoting pixiv; the pixiv article is the authority.
- VRM 1.0 files carry their own license metadata ("Corporate Use" and
  "Commercial Use by Individuals") set by the creator at export
  ([VRoid developer guidelines](https://developer.vroid.com/en/guidelines/conditions_of_use.html), via search summary).

### Format
- VRM is glTF 2.0 plus extensions. VRM 1.0 spec
  ([humanoid.md](https://github.com/vrm-c/vrm-specification/blob/master/specification/VRMC_vrm-1.0/humanoid.md)):
  55 humanoid bones, 15 required, 40 optional. Fingers: 15 per hand (thumb
  metacarpal/proximal/distal; index, middle, ring, little each proximal/
  intermediate/distal). Optional: chest, upperChest, neck, shoulders, eyes,
  jaw, toes.
- Mapping to TKA's Mixamo names: hips, spine/chest/upperChest to
  Spine/Spine1/Spine2, neck, head, shoulders, arms, legs, feet map directly.
  Fingers map 1:1 to Mixamo's 15 per hand (a community map exists:
  [mixamoVRMRigMap.js](https://huggingface.co/spaces/AIbee999/CharacterGen_test/blob/604b72580a799f334d82bcc49c9075dce80694f4/render_script/three-js/src/mixamoVRMRigMap.js)).
  Things to handle (inference): VRoid node names are `J_Bip_L_*`, so a rename
  step is needed; whether VRoid exports toe bones was not verified (no source
  found); VRM 0.x faces -Z and 1.0 faces +Z.
- Plain-glTF loading: GLTFLoader ignores unknown extensions, so a VRM opens
  without `@pixiv/three-vrm` (MIT; its
  [README](https://github.com/pixiv/three-vrm) shows only the plugin route and
  does not describe the plain fallback). Inference: base-color textures
  survive as `MeshStandardMaterial`; MToon shade colors, outlines and rim
  light are lost, so the result looks flat unless materials are rebuilt.
- Size and polygons: the VRM project says size is dominated by images and
  meshes, with blendshapes also large
  ([vrm.dev](https://vrm.dev/en/univrm/export/vrm_size/)). VRoid Studio's
  export dialog has polygon and material reduction options (one user guide
  sets materials to 2 and deletes transparent meshes,
  [Clip Studio tips](https://tips.clip-studio.com/en-us/articles/9053)); one
  report says bone reduction in an older version caused inverse bind matrix
  errors ([itch.io](https://itch.io/post/6385577)). Do not reduce bones.
  Typical raw sizes and polycounts were not found in a primary source;
  inference: a few MB with several large PNG textures that the resize-to-1024
  WebP pass would shrink well.
- Convert to plain PBR GLB: possible through Blender (VRM add-on) or by loading
  in three.js and re-exporting; a competitor roundup says VRoid characters
  "can be converted to GLB or FBX"
  ([Avatar SDK blog](https://avatarsdk.com/blog/2026/08/31/avatar-platforms-2026-whos-alive-whos-gone/)).

### Look
- Default VRoid output is toon-shaded anime with large eyes. Community packs
  add painterly or Western-leaning skin, hair and eye textures and shader
  tweaks, but they are third-party and carry their own licenses
  ([Gumroad pack](https://cometneon.gumroad.com/l/painterlySkinMale),
  [BOOTH skin set](https://booth.pm/zh-cn/items/8653304)). Honest answer: it
  cannot produce a realistic performer. A stylized, consistent illustrated
  roster is the best outcome.

### Account
- VRoid Studio 2.14.0 (2026-06-29) added optional pixiv login; Premium members
  get VRoid Plus features; ads were added on iPad only. The report treats VRM
  export as an existing core feature and mentions no sign-in requirement
  ([MoguraVR](https://www.moguravr.com/?p=317331)). Not tested on a logged-out
  install, so unconfirmed.

Verdict: **fallback**. Use only if Austen accepts a stylized roster, and prefer
the CC0 samples. Needs a human read of the live pixiv terms.

## 2. Avaturn

- **Operating?** Yes. The site is live with Create Avatar and Log in links
  ([avaturn.me](https://avaturn.me)); a competitor blog lists it as active and
  says Avaturn and in3D are the same company (Goodsize Inc.)
  ([Avatar SDK, Aug 2026](https://avatarsdk.com/blog/2026/08/31/avatar-platforms-2026-whos-alive-whos-gone/)).
  No acquisition news found. The same post says Union Avatars stopped
  responding in July 2026.
- **Free tier / account:** The pricing page lists only Pro ($800/month, up to
  1,000 avatars, $0.15 each beyond) and Enterprise
  ([pricing](https://avaturn.me/pricing)); no free tier is described there.
  The consumer hub (hub.avaturn.me) offers log in and sign up. Terms section 2:
  login "via a third-party platform or social media network." An account
  appears required; creating one is outside this run's rules, so a selfie to
  GLB test needs Austen. Whether the hub permits free GLB export could not be
  verified without signing in.
- **License (Terms of Use, last updated January 26th, 2023,
  [Terms](https://docs.google.com/document/d/e/2PACX-1vT5_TR6-MNs29LqI-LLKHvIKHVE0iluuapOpHODGRVDaqyfuCsEgaiE3ZIliI1-FN_-9rxJZ3iVo_jJ/pub)):**
  - Section 4: "The intellectual property rights to the Services, data,
    methods and processes ... including the Avatar itself, shall vest in and
    remain the sole and exclusive property of Avaturn."
  - "Attribution: You must give appropriate credit, provide a link to Avaturn
    service, and indicate if changes were made to the avatar."
  - "Commercial: You may use the avatars for commercial purposes only after
    notifying us at hello@avaturn.me with link to the project where it will
    be commercially available."
  - "Any commercial use of Avaturn, use for the benefit of a third party, or
    integration where the revenue equals or exceeds 1 Million USD, without an
    accompanying enterprise license, is strictly prohibited." Pro is for
    startups founded after 2021, under $1M revenue, using Avaturn in their own
    product.
  - "It is at our sole discretion to decide whether any use of the Avatar
    complies with these Terms ... [and] to request you or the respective
    partner to stop the usage." Section 7 grants only "a limited,
    nonexclusive, nontransferable, non-sublicensable, revocable license" and
    bars distributing "Goodsize Content."
  - Reading (inference): hosting an Avaturn GLB on a public CDN for all users
    is distribution of Avaturn-owned content under a revocable license, needing
    the paid tier or an enterprise deal, plus attribution. Not a free path.
- **Technical:** Avaturn docs say exports are glTF 2.0 GLB; the site claims a
  standard humanoid rig, ARKit blendshapes and visemes, Mixamo-animation
  compatible ([docs](https://docs.avaturn.me/docs/importing/mixamo),
  [site](https://avaturn.me)). TKA's earlier test (from the brief): 21/22 body
  bones, all fingers, sample without textures. File size, pose and exact bone
  names were not found in docs.
- **Business direction:** Pricing is $800/month Pro or custom Enterprise; the
  terms have not been updated since 2023. Reliance risk: a revocable license at
  Avaturn's "sole discretion."

Verdict: **reject** for a public free app. Reconsider only if Austen wants to
pay for Pro and accepts attribution and revocability.

## 3. SMPL family and open parametric bodies

Conclusion: confirmed. Each is a body-shape source: naked mesh, no clothes,
hair or finished textures, and a skeleton not named like Mixamo (SMPL has 24
joints with one joint per hand; fingers only in SMPL-H/X). Even the permissive
ones need a clothing source.

- **SMPL / SMPL-H / SMPL-X:** The license is for "the sole purpose of
  performing non-commercial scientific research"; the software "may not be
  reproduced, modified and/or made available in any form to any third party";
  commercial licenses go through Meshcapade
  ([license](https://smpl.is.tue.mpg.de/modellicense.html)). **Epic acquired
  Meshcapade**: announced 2026-02-18, reportedly closing in April. Max Planck
  Innovation says it "will now directly take over the licensing of the SMPL
  technology" and the core technology "remains available" to customers
  ([MPG](https://www.mpg.de/26082348/max-planck-spin-off-draws-epic-games-to-tubingen),
  [80.lv](https://80.lv/articles/ai-motion-capture-startup-meshcapade-now-part-of-epic-games)).
  A search summary also cites CC BY 4.0 for an "SMPL-Body subset" with patents
  on the model ([license page](https://smpl.is.tue.mpg.de/license.html)); not
  read directly, do not rely on it. Reject.
- **Meta MHR:** README: "MHR is licensed under the Apache Software License 2.0"
  ([repo](https://github.com/facebookresearch/MHR)); the LICENSE file is
  Apache-2.0 ([LICENSE](https://raw.githubusercontent.com/facebookresearch/MHR/main/LICENSE)).
  Conflict: Hugging Face mirrors of SAM 3D Body tag `mhr_model.pt` as "SAM
  License" (unverified). Ships a rig FBX with identity and expression
  blendshapes plus a TorchScript model; no textures, clothes or hair. Reject
  as an avatar; keep as an Apache-licensed body source.
- **Anny (NAVER LABS Europe, announced 2025-11-21):** exists. Code Apache-2.0;
  MakeHuman-derived data and Face Units CC0; the "smplx" topology is
  "non-commercial use only"; SMPL extras are "non-free dependencies"
  ([repo](https://github.com/naver/anny),
  [blog](https://europe.naverlabs.com/blog/anny-a-free-to-use-3d-human-parametric-model-for-all-ages/)).
  104-bone default rig, 163-bone MakeHuman rig, hand and face part models,
  facial-action blendshapes. No clothes, hair or GLB export documented (the
  quickstart writes PLY). Best licensing of the research models, still a body.
- **SKEL:** model, code, data "available for research"
  ([site](https://skel.is.tue.mpg.de/)); license page not read. **STAR:**
  sign-up and agree to a license ([site](https://star.is.tue.mpg.de/));
  inference: MPI non-commercial. **SUPR:** "publicly available for research
  purposes" ([site](https://supr.is.tue.mpg.de/)); the fetch also quoted
  "commercial or non-commercial" license text, ambiguous, so treat as research
  only until read. **GHUM:** gated request form, no license published
  ([repo](https://github.com/google-research/google-research/tree/master/ghum)).
  All reject.
- **MakeHuman / MPFB2 (outside the brief):** exported models are CC0 (selling
  allowed; exporting for the purpose of reverse engineering is forbidden);
  MPFB2 code is GPLv3 with CC0 bundled assets and glTF export
  ([FAQ](https://static.makehumancommunity.org/oldsite/faq/can_i_sell_models_created_with_makehuman.html),
  [CG Channel](https://www.cgchannel.com/2025/03/check-out-open-source-blender-character-generation-plugin-mpfb-2)).
  Community clothes and hair are not all CC0. Worth its own research lane.
- **Mixamo "Universal Base":** not researched. Mixamo terms allow shipping
  characters inside an app but not redistributing raw files
  ([Adobe community FAQ](https://community.adobe.com/t5/mixamo-discussions/mixamo-faq-licensing-royalties-ownership-eula-and-tos/m-p/13234775),
  2022, may be stale); a public CDN GLB sits near that line.

## 4. Newer generators and services

- **Ready Player Me:** hosted creator and public API ended 2026-01-31 after
  Netflix bought it (announced 2025-12-19); no successor or open-sourced
  assets found ([Avatar SDK](https://avatarsdk.com/blog/2026/07/07/ready-player-me-migration-guide/),
  competitor source). Previously exported GLBs still open.
- **Union Avatars:** offline since July 2026 per a competitor blog
  (unconfirmed).
- **Genies Avatar SDK:** free on the Unity Asset Store; commercial projects
  allowed; "you cannot redistribute the SDK's core files or assets on their
  own"; Unity-only ([Genies](https://genies.com/blog/unity-avatar-sdk-license)).
  No web or GLB path. Reject.
- **in3D:** selfie to rigged GLB/FBX/USDZ, same company as Avaturn
  ([listing](https://apps.appfollow.io/ios/in3d-avatar-creator-pro/1467153183?country=jp));
  the developer portal returned 503, license unread. Inference: similar terms
  to Avaturn.
- **Meshy:** free plan "CC BY 4.0 ... Yes, with attribution," paid plans a
  private license; rigging 0 credits ([pricing](https://docs.meshy.ai/en/webapp/pricing)).
  Needs an account; finger-bone quality unverified.
- **Tripo:** its blog (not loadable, 403) reportedly says free tier is
  commercial with visible attribution; third-party sites say free is
  non-commercial. Unresolved.
- **Hunyuan3D (Tencent):** the community license excludes the EU, UK and South
  Korea by name ([license](https://huggingface.co/tencent/Hunyuan3D-2/blob/main/LICENSE),
  via search summary). A public web app serves those regions. Reject.
- **Avatar SDK MetaPerson:** already ruled out (eval only). **Character
  Creator:** trial, out.
- Not found: any new free creator with commercial GLB export and a full finger
  rig. No hit for "Avatar Forge."

## Sources

Accessed 2026-10-23.
- VRoid sample-model conditions: https://vroid.pixiv.help/hc/en-us/articles/4402614652569 (403, via search summary)
- VRoid commercial FAQs: https://vroid.pixiv.help/hc/en-us/articles/4405813333657 and /7818775338649 (403, via search summary)
- VRoid CC0 samples: https://opengameart.org/content/vroid-studio-cc0-models
- VRoid Studio 2.14.0 report: https://www.moguravr.com/?p=317331
- VRM 1.0 humanoid spec: https://github.com/vrm-c/vrm-specification/blob/master/specification/VRMC_vrm-1.0/humanoid.md
- three-vrm: https://github.com/pixiv/three-vrm
- Avaturn terms: https://docs.google.com/document/d/e/2PACX-1vT5_TR6-MNs29LqI-LLKHvIKHVE0iluuapOpHODGRVDaqyfuCsEgaiE3ZIliI1-FN_-9rxJZ3iVo_jJ/pub
- Avaturn pricing and docs: https://avaturn.me/pricing , https://docs.avaturn.me/docs/importing/mixamo
- SMPL license: https://smpl.is.tue.mpg.de/modellicense.html
- Epic/Meshcapade: https://www.mpg.de/26082348/max-planck-spin-off-draws-epic-games-to-tubingen
- MHR: https://github.com/facebookresearch/MHR
- Anny: https://github.com/naver/anny
- SKEL, STAR, SUPR: https://skel.is.tue.mpg.de/ , https://star.is.tue.mpg.de/ , https://supr.is.tue.mpg.de/
- MakeHuman FAQ: https://static.makehumancommunity.org/oldsite/faq/can_i_sell_models_created_with_makehuman.html
- Meshy pricing and license: https://docs.meshy.ai/en/webapp/pricing
- Hunyuan3D license: https://huggingface.co/tencent/Hunyuan3D-2/blob/main/LICENSE
- Platform status (competitor blog, low weight): https://avatarsdk.com/blog/2026/08/31/avatar-platforms-2026-whos-alive-whos-gone/
