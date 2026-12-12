# Avatar Hunt: verdict

Date: 2026-10-23. Evidence: `00-census.md`, `01-shortlist.md`, the lane notes
under `research/`, and the side-by-side route `/test/avatar-hunt` (its screenshots
stay on the PC that made them: they show evaluation-only and personal models). Nothing from this hunt is integrated yet; that waits on Austen's
pick below.

## Winner

**Microsoft Rocketbox for the roster, Renderpeople scans for the hero tier,
MetaHuman as the long-term hero pipeline once Austen puts in Creator time.**

The side-by-side settles the look question. At the medium shot every finalist
beats the MPFB reference. The Renderpeople scans read as real people. The
Rocketbox adults sit at or above the current Mixamo Marcus, with photo faces and
real clothing, and their shoulders stay intact in the overhead pose. All seven
hunt candidates (three Rocketbox, three Renderpeople, one MetaHuman) map 22/22
body bones and 30/30 finger bones and grip the staff; the six textured ones
also play the TKA loop in sync.

| Finalist | License for a public GLB | Look at the TKA camera | Bodies available | Payload | Needs Austen |
| --- | --- | --- | --- | --- | --- |
| Rocketbox | MIT, unconditional; ship the notice | Good: photo faces, real clothes, dated hair cards | 40 adults (one female and one male skeleton family, many looks) | 0.8 to 1.2 MB | Nothing |
| Renderpeople | The copies we hold (renderpeople.com free packs) are evaluation-only: their terms forbid making the data extractable as individual files. The same six people are on Sketchfab under CC-BY 4.0, which is clean with a credit line. | Best: photoreal scans, natural clothing | 6 rigged adults | 0.9 to 1.2 MB | One signed-in Sketchfab download per listing |
| MetaHuman | UE EULA: any engine, royalty-free, credits notice, no AI training or testing with the characters; the downloadable-GLB case is not addressed in words | Default archetype seen in TKA as untextured clay: clean body, correct grip; presets and skin textures not yet exported | Unlimited once the Creator Core Data is installed | 0.7 MB clay at LOD1; textures and hair would add to that | One-time Core Data install, Creator GUI time per character, Epic sign-in for textures |

## The pipeline, per finalist

**Rocketbox (ready now).** `scripts/avatar-hunt/rocketbox-to-tka.py` takes a
Biped FBX to the TKA skeleton: hipoly LOD only, Bip01 to Mixamo names, facial
bones folded into the head, thighs and clavicles reparented, arms baked from 42
degrees down into a T-pose with palms down, bone rolls on the Mixamo frame
convention and the mpfb-proof finger convention, hair cards on alpha blend, 2K
TGAs to 1024 WebP through intake. One avatar is a raw-file fetch (about 100 MB
of textures), one Blender run under a minute, and one intake run: about five
minutes each, fully scripted, so a batch of all 40 adults is an hour on d2. A
roster of 20 is a realistic first cut. Body variety is in look, not in
proportion, because Rocketbox adults share one female and one male skeleton;
TKA scales every avatar to the user's height anyway.

**Renderpeople (after one download).** `scripts/avatar-hunt/renderpeople-to-tka.py`
bakes the root into metres, folds twist and face bones, renames 52 bones,
strips the baked clip, rebuilds the material from the 8K diffuse, normal and
gloss sheets, and exports. All three staged people pass intake; Manuel fails
only the bilateral thumb symmetry check by 8 mm, which is in the source scan's
rest hands. To ship any of them, Austen downloads the CC-BY copy from the
Sketchfab listing (URLs in `research/bakeoff-renderpeople.md`), the script runs
unchanged, and the credit line "Renderpeople, CC BY 4.0" goes on the credits
page. Six people is the ceiling.

**MetaHuman (hero tier, later).** See the section below.

## Payload

Current roster: 1.4 to 4 MB per avatar, with two 34 MB and 60 MB local files
that never shipped WebP. Rocketbox and Renderpeople land at about 1 MB each
with 1024 textures, so a 20-avatar roster costs about 20 MB on R2 and loads in
under 1.5 s per avatar on the test machine. The MetaHuman default measures
0.7 MB at LOD1 (22k triangles) as clay; a skin texture at 1024 adds about
1 MB, and hair cards are not exported yet.

## Conditions and risks

- **Mixamo exposure.** Adobe's FAQ says the one thing you cannot do is
  distribute the raw character files. TKA serves 14 Mixamo characters as raw
  GLBs from a public CDN. Rocketbox is a drop-in replacement with no such clause.
- **Rocketbox look.** 2012-era shading and card hair. It will read as a solid
  game character, not a MetaHuman. Faces do not animate (TKA does not animate
  faces today).
- **Renderpeople copies on disk are evaluation-only.** They stay in the
  gitignored bake-off folder and never go to R2, git or npm.
- **MetaHuman.** Only characters built in the UE 5.6+ in-engine Creator carry
  the any-engine permission; the EULA's AI clause rules those avatars out of
  the video-to-TKA pose work; the GLB-download question deserves a one-line
  email to Epic licensing before launch; GLBs stay off npm and out of git.
- **Unverified in a browser:** Rocketbox normal-map green channel and hair
  blend sorting; skin contact in the grip at close range; posture under the
  Mixamo walk clips (the Rocketbox spine rests about 18 degrees back at Spine2).

## MetaHuman: how far the headless path got

All the way to a staged candidate with no clicks, on d1, in five Unreal runs.
`scripts/avatar-hunt/metahuman-export.ps1` writes a throwaway UE 5.8 project,
runs `metahuman-export.py` in editor mode (the commandlet path crashes on Slate),
creates a MetaHuman Character, exports the body geometry and an FBX, and quits.
UE's own glTF export is unusable here: with material baking on it crashes, with
it off it scrambles skin weights. `metahuman-to-tka.py` takes the FBX through
Blender: keeps 52 of 342 joints, folds twist and metacarpal joints, lifts the
arms to a T-pose, sets the Mixamo and mpfb finger rolls, renames, exports.
Intake and the grip check pass (thumb to index 2.6 cm). In the route the
default loads in 1.3 s, 22/22 and 30/30, palm error 0.0 / 0.4 cm, and holds
both staffs overhead (screenshot kept on that PC, not in the repo).

What is missing is the look. The machine has no "MetaHuman Creator Core Data",
so only the default archetype exists, and no textures were downloaded, so it is
grey clay. Each further character costs about five unattended minutes plus two
to five minutes of Austen's time in the Creator; the steps are in
`research/bakeoff-metahuman.md`. The skin-texture path from Creator to GLB is
the next lane, not built yet.

## Question for Austen

Which tier do you want integrated first?

- **A (recommended). Rocketbox roster now.** Convert about 20 adults on d2,
  stage them, replace the Mixamo roster over time. No step needs you. Then
  add the Renderpeople six after your one-time Sketchfab download.
- **B. Renderpeople hero six first.** You download the six CC-BY listings from
  Sketchfab (about ten minutes), the script does the rest, and the Rocketbox
  batch follows.
- **C. MetaHuman first.** You install the Creator Core Data, build two or
  three characters in UE 5.8 and press Download Texture Sources (steps in
  `research/bakeoff-metahuman.md`), we add the texture path to the export
  pipeline, and Rocketbox waits.
- **D. Hold.** Keep the MPFB generator and Mixamo roster as they are.
