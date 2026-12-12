# Avatar Hunt: shortlist (stage 1)

Date: 2026-10-23. Every license line below was read on the cited primary page on
that date by a research subagent, or is marked as secondary. Detail and quotes
live in `research/*.md`; the technical contract is in `00-census.md`.

## What the contract filters on

1. **License fit for a public web app.** TKA serves avatars as plain GLB files
   from a public CDN, so any end user can extract them. Licenses that require
   the developer to stop end users from extracting the raw asset (Fab Standard,
   Unity Asset Store, TurboSquid/CGTrader, Mixamo, the new Quaternius licence,
   Daz, Reallusion) fail on delivery, not on commercial use. Only open grants
   fit: MIT, CC0, CC-BY, or an explicit any-engine permission.
2. **Rig.** All 30 finger bones (15 per hand) or the whole finger rig is dropped
   and the staff floats. Mixamo canonical body names after rename. T-pose is the
   proven bind pose. Finger flexion must be positive local X, so bone roll
   matters, not just names.
3. **Payload.** Plain GLB, no Draco, meshopt or KTX2. Textures are capped at
   1024 at runtime, so anything above that is wasted bytes. Target 5 MB or less.
4. **Look.** Realistic adult performers in everyday or dance clothing, judged at
   a medium shot: face, hair, clothing, shoulders overhead and crossed.

## Ranked table

| Rank | Candidate | License (verified line) | Look | Fingers | GLB ≤ 5 MB | Needs Austen | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | **MetaHuman, built in the UE 5.6+ in-engine Creator** | UE EULA: MetaHuman characters are "Non-Engine Products", royalty-free "at runtime in games (or other interactive applications) using engines other than Unreal Engine"; no AI training or testing; credits notice; seat needed above $1M/yr. The downloadable-GLB case is not addressed in words. [metahuman.com/faq](https://www.metahuman.com/en-US/faq), EULA 4(a)(i), 6(e), 7(a) via archive capture (Epic stamp 2025-11-24). | Best available by a wide margin | Yes (plus twist and metacarpal bones to merge) | Plausible at mid LOD with hair cards; 2 to 5 MB estimated, unmeasured | Yes: design or pick each character in the Creator GUI, stay signed in for cloud auto-rig and textures | **Advance.** Hero-quality tier. Pipeline unbuilt; TKA would be first to ship MetaHuman in three.js. |
| 2 | **Microsoft Rocketbox** (115 avatars, 40 adults) | MIT, repo-wide, unqualified. [LICENSE.md](https://github.com/microsoft/Microsoft-Rocketbox/blob/master/LICENSE.md). Notice must ship with copies. Older blog and paper say "research use"; the repo license governs. | Photo faces and real clothing textures; 2012-era shading and hair cards | 30 inferred from the paper's 53-bone count; confirmed in stage 2 | Yes: about 10k tris, 2K TGA textures resized to 1024 | No | **Advance.** Volume tier: dozens of realistic bodies with a clean license and no sign-in. Costs: Bip01 rename, reparenting, A-to-T pose, hair alpha. |
| 3 | **Renderpeople free people on Sketchfab** (about 6 rigged adults) | CC-BY 4.0 on each listing (attribution in app credits). [Manuel Animated 001](https://sketchfab.com/3d-models/none-e65e0fef4e0743868c8d5bff36d61116), [Sophia Animated 003](https://sketchfab.com/3d-models/none-dc448c3be0e74f96a55fb475a13433cf). | Photoreal scans in casual clothes | Unverified; settled in stage 2 if files can be obtained | Yes: 16k to 23k tris, one 8K diffuse resized | Likely: Sketchfab downloads need a signed-in account | **Advance, conditional.** Few bodies, best skin and clothing realism among open grants. |
| 4 | **MPFB2 / MakeHuman** (incumbent local generator) | Output CC0; core assets CC0 (some packs CC-BY); code GPLv3 does not attach to exports. [MPFB license](https://github.com/makehumancommunity/mpfb2/blob/master/LICENSE.md). | Coherent but plain face, skin and clothes | Yes, proven in TKA | Yes, 2.8 to 3.3 MB measured | No | **Keep as fallback.** Unlimited variety, zero license risk. The asset repo went offline 2026-10-21; download the static CC0 packs (skins, brows, lashes, expressions) now. |
| 5 | Quaternius Universal Base Characters | Pack page says CC0; site licence (updated 2026-08-28) forbids redistribution "as a standalone asset" | Stylized | Likely | Yes | No | Fallback for a stylized tier only; license now ambiguous |
| 6 | VRoid Studio / VRM (self-made or the CC0 samples) | Self-made models usable commercially; CC0 samples lowest risk | Anime | Yes (VRM humanoid) | Yes | No | Fallback for a stylized tier only |
| - | Avaturn | Avaturn keeps IP in the avatar, revocable license, attribution, enterprise terms for third-party use; CDN delivery needs Pro ($800/mo) or enterprise | Realistic | Yes | Probably | Yes (account) | **Reject** on license |
| - | SMPL, SMPL-X, SMPL-H, STAR, SUPR, SKEL, GHUM | Non-commercial research licenses; commercial via Max Planck Innovation | Naked untextured body | Varies | n/a | Yes (registration) | **Reject** |
| - | Meta MHR, NAVER Anny | Apache-2.0 / CC0 data (Anny topology non-commercial) | Naked untextured body | Partial | n/a | No | **Reject as avatar**; body-shape sources only |
| - | Meshy, Tripo free tiers | CC-BY 4.0 (Meshy); conflicting (Tripo) | Variable | Unverified auto-rig | Yes | Yes (account) | **Reject** for this run |
| - | Blender Studio characters | CC-BY 4.0 | Cartoon; CloudRig | Yes (own rig) | Plausible | No | **Reject** on look and rig |
| - | Fab Standard, Unity Asset Store, TurboSquid, CGTrader free humans | Each bars end-user extraction of raw files | Mixed | Mixed | Yes | Varies | **Reject** on delivery clause (secondary readings; Fab pages returned 403) |
| - | Daz Genesis, Reallusion CC bases | EULAs bar extractable or publicly downloadable content | Realistic | Yes | n/a | n/a | **Reject** |
| - | MetaPerson, Ready Player Me | Eval-only export; service ended 2026-01-31 | - | - | - | - | Ruled out before this run |

## Why each finalist advanced

**MetaHuman** is the only free source at a modern visual bar. Since UE 5.6 the
FAQ says in plain words that MetaHumans "can be used with any engine or creative
software" and owe no royalty in other-engine interactive applications. Two
conditions shape the plan: only characters built in the in-engine Creator carry
that permission (legacy cloud or Bridge MetaHumans stay UE-only), and section
6(e) forbids using the characters or their renders to train or test AI, which
rules MetaHuman avatars out of the video-to-TKA pose work. One gap remains: the
EULA never says whether a GLB anyone can download from a CDN counts as "Starter
Content in source format". The FAQ's plain yes points to allowed; a one-line
email to Epic licensing would settle it. The GLBs must stay off npm and out of
git either way; the roster package carries ids and URLs only.

**Rocketbox** is the one source that is both realistic and unconditionally
open. Microsoft relicensed the whole library to MIT in December 2020. Forty
adults in everyday clothes with photo-based faces. The shading is dated and the
hair is alpha cards, so it will read as a good game character, not a MetaHuman.
It needs no account and the whole conversion can be scripted, which makes it
the realistic choice for a roster of twenty or more distinct bodies.

**Renderpeople** scans have the best skin and clothing realism of any open
grant, but there are only about six rigged free people, finger bones are
unverified, and the Sketchfab download needs a signed-in account, which this
run may not create. If Austen downloads the files once, the rest is scripted.

**MPFB2** stays as the fallback because it already works end to end in TKA and
its output is CC0. It loses on look, not on anything else.

## Risks carried into the verdict

- **Existing Mixamo roster.** Two independent sweeps read Adobe's FAQ the same
  way: "the only thing you can't do is distribute the raw character and
  animation files." TKA's fourteen Mixamo characters are served as raw GLBs
  from a public CDN. This is a pre-existing exposure, not a new one, but a
  winner from this hunt could also be the replacement.
- **MakeHuman infrastructure.** The community asset repository and forum went
  offline on 2026-10-21. Only the static CC0 packs and GitHub remain.
- **Sketchfab.** CC0 and CC-BY content cannot migrate to Fab, so free downloads
  may vanish later. Archive anything kept.
- **Pixiv and Fab pages blocked automated reads.** VRoid and Fab Standard
  licence points rest on search summaries and secondary sources.
