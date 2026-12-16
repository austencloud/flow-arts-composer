# Gait clips

`gait-clips.json` is what the `GaitAnimator`
(`src/lib/shared/3d/locomotion/gait/`) plays: one cycle each of a walk, a run,
a walk and a run round a curve, a crouched walk and a crouched run, each of those but the
curve to the left and back too, a walk and a run up stairs, a standing and a crouched
idle, two jumps, a fall, two landings, a slide, two rolls, four turns and a stop from a run. `gait-gestures.json` holds the gestures, and
loads the first time one is asked for.

## Provenance

- Provider: Adobe Mixamo, through the Mixamo archive the turn and sidestep
  clips already use: `huggingface.co/datasets/Linzhan/Mixamo-Animations-Characters`,
  `animation_motion/`. Mixamo motion IDs: not carried by the archive.
- Downloaded: 2026-11-22 to 2026-11-25, 2026-12-05 and 2026-12-10, plain downloads into
  `E:/tka-studio/walk-sources/` (outside the repository; the raw FBX is not
  committed).

| Clip           | Archive file                     | Frames used                         | SHA-256                                                            |
| -------------- | -------------------------------- | ----------------------------------- | ------------------------------------------------------------------ |
| walk           | `Standard_Walk.fbx`              | one cycle, 1.15 s, 1.73 m           | `d9daf2b6e6faff6c455e222181b79e63455068f0127a10f90ee90d2bea9b04c6` |
| run            | `Slow_Run.fbx`                   | one cycle, 0.733 s, 2.20 m          | `7a93050ae3c581c03826b94ec7e50606264f905faee9a38911e10951063bbb3f` |
| walkBend       | `Walking_Arc_Left.fbx`           | one cycle, 1.02 s, 1.58 m           | `60d86d051e6a0633c891d80e48c9a7fd659e47f564a53f4910049fa922d02cb1` |
| runBend        | `Run_Forward_Arc_Left.fbx`       | one cycle, 0.733 s, 1.98 m          | `a76f5f30ca54b28c135671c60298a67923d86bf7ffe9dc3a228bddd9fc9853f7` |
| crouchWalk     | `Crouch_Torch_Walk_Forward.fbx`  | one cycle, 1.10 s, 1.65 m           | `25914e0b7379334d55f75872910391acc7cbe2ea4448373d0acf51b82b2ae779` |
| crouchRun      | `Crouched_Run.fbx`               | one cycle, 0.75 s, 1.95 m           | `abf47453b7ef3d78f81dd31f677858b85923712219f155e670193a99745d32ba` |
| stairsUp       | `Ascending_Stairs.fbx`           | one cycle, 1.37 s, 2 steps          | `e06357a43a1742edd795fb714c5bf84f69a47c3792a0f650180e3d5bfb02b53b` |
| stairsUpRun    | `Running_Up_Stairs.fbx`          | one cycle, 0.6 s, 2 steps           | `09852a14d586ddf781d6ab947124534f61065524d1b893edf3a4a0c62550af0a` |
| (arms)         | `Sneaking_Forward.fbx`           | one cycle, 1.65 s, arms             | `4847ede6ab6ae1f07b7237fdd9cd82a28901d86e567e0f619ce07ec841e22d65` |
| walkLeft       | `Standing_Torch_Walk_Left.fbx`   | one cycle, 1.12 s, 1.66 m           | `b639b6b1c89dcfd094701160be407c85f18666fed5b1aff0c237ddb077141de1` |
| (arms)         | `Walk_Strafe_Left.fbx`           | one cycle, arms                     | `e9f15a34abd59d813def5561a1caf9d13abd7dbc5b138b2789f0ab39390a67a4` |
| runLeft        | `Standing_Torch_Run_Left.fbx`    | one cycle, 0.67 s, 2.13 m           | `da891f28d79b5275dec2df160733225f8ed756b1cc7e33cb6a41b119e2d3d21a` |
| (arms)         | `Jog_Strafe_Left.fbx`            | one cycle, arms                     | `f0adc5f345df0ad026cc7860488a435ae9443f4a624a40da3bace946a7369f85` |
| crouchWalkLeft | `Crouch_Torch_Walk_Right.fbx`    | one cycle, 1.10 s, 1.74 m, mirrored | `f7ac143a6b8d097f6b3df4cbb710cb22f6badd2f72e0db4f4ae682bf457311f4` |
| crouchRunLeft  | `Crouched_Strafe_Run.fbx`        | one cycle, 0.60 s, 1.69 m, mirrored | `e541c97e700cd5d555fe50147865b6ec5c1e4b3144303e334a988b17d3ce7024` |
| walkBack       | `Walking_Backward.fbx`           | one cycle, 1.23 s, 1.41 m           | `4faaa57f5021832417a919c08018d38cfaa3c44021d5c5154f9ce299be2c6e71` |
| runBack        | `Running_Backward.fbx`           | one cycle, 0.62 s, 1.87 m           | `1916f4ef17bec9d3fca274f83034d1838026b7774564a1583fa772bed1ecfd46` |
| crouchWalkBack | `Crouch_Walk_Back.fbx`           | one cycle, 1.23 s, 1.52 m           | `c9e72a28f48ec7732acf3afb949774305d810dc5dab4b3672887f56d35c3544d` |
| crouchRunBack  | `Crouch_Run_Backwards.fbx`       | one cycle, 0.50 s, 1.14 m           | `0b7bde0b9b14763cdfb4589d3309fd4707d2fdac49121049d0f0c3d172470344` |
| stand          | `Breathing_Idle.fbx`             | all of it, 9.93 s, at 0.2           | `7b3a548b065736c0901041e19c70c64ae03b09583471620454e847fbe3f5696c` |
| crouch         | `Crouch_Torch_Idle_01.fbx`       | all of it, 6.83 s, looped           | `a294ee16b57c23e1e13e38247aaad15dd897cf5ad8acb12b6df83b21e9fb2df9` |
| jump           | `Jumping_9.fbx`                  | 0.4 to 2.2 s                        | `ef55902bb304988883a2ead9866278e5a9681e206078f5038f76bddc8081267f` |
| leap           | `Running_Jump.fbx`               | all of it, 0.9 s                    | `e6bfd0b1d2e612c8976777ce3042a807f0fbfe524a50b54351f05e8842c14b11` |
| fall           | `Fall_A_Loop.fbx`                | all of it, looped                   | `7af44510121d39413e2ccaed14366f43131671887bc9ef3a3c8c29174a6f1127` |
| landRun        | `Fall_A_Land_To_Run_Forward.fbx` | all of it, 0.93 s                   | `24803f22163ddcee355a83e03cb8396e3f3741555b19316293c022509af2c7f6` |
| landHard       | `Hard_Landing.fbx`               | 0.03 to 2.0 s                       | `a2fadc3e77c9b7308177fd7f024afceddab1700de88628b023dd5a95f42c7314` |
| slide          | `Running_Slide.fbx`              | all of it, 1.53 s                   | `98df4ae580cfc65e0e21a4a070247658d6b8ac578ffa7248c8f943275a2f51e0` |
| roll           | `Falling_To_Roll_2.fbx`          | 0.28 to 0.95 s                      | `68abbf9619087b0fa06eca9484fc1948fe66dc051e16f60d0829bb8d686a8b49` |
| roll           | `Quick_Roll_To_Run.fbx`          | 0.95 to 1.4 s, mirrored             | `10afb4931483f1d0d978aaba0c1e0f4b0fb72265b22f3eab1826fc0f414856a6` |
| rollStand      | `Falling_To_Roll_2.fbx`          | 0.13 to 1.8 s                       | `68abbf9619087b0fa06eca9484fc1948fe66dc051e16f60d0829bb8d686a8b49` |
| turnStand      | `Right_Turn_10.fbx`              | all of it, 1 s                      | `ca15217a2156aa656313e6568166a1fe17e0d5f7b4729aec99259596edd574dc` |
| turnWalk       | `Walking_Turn_180.fbx`           | all of it, 1 s                      | `839a8bec689ac0c95628267811836e110eedcea16ed8905fcd5142cad8516535` |
| turnRun        | `Running_Turn_180.fbx`           | all of it, 0.67 s                   | `ffe541f851c64f6811cf0da75497b0ec3ce3cf4e2c0ec652da614b8289ea47ec` |
| turnCrouch     | `Crouch_Torch_Turn_Left_90.fbx`  | 0.1 to 1.2 s                        | `645b041fd3968bc2fd45aabbf198c0aab0e57f0f4c2bd0d780d98bc90a2f9dfe` |
| stopRun        | `Run_To_Stop_3.fbx`              | all of it, 0.9 s                    | `68398c725881d02cb4d367f01d03b9b333024c7437426ccc4e8fbfd8da514dba` |
| wave           | `Waving_3.fbx`                   | all of it, looped                   | `4824aed57dbd38bd42553e69140cb91cc22f9775e8d136bf9d9df80f989f1e72` |
| point          | `Pointing_3.fbx`                 | 0.2 to 2.6 s                        | `71613d2f5a7db1fe741648a9903b74d7ec3ffcde45457e72ae68a1fcf8cda5ea` |
| clap           | `Clapping.fbx`                   | all of it, looped                   | `c208f7b01efe34c458a068c4b9c84ad418e1c4d05f9c33af92cddfc58527b78b` |
| bow            | `Quick_Informal_Bow.fbx`         | 0 to 2.1 s                          | `1bfe7a6fff3b26c1583bb1f36a8873f7aeec2472b14b2415c05de94092688a1a` |
| cheer          | `Cheering.fbx`                   | all of it, looped                   | `2a7ab932cfac197d0970548f1c209e4237a240c0e955b64f30e5bf0127ecc7f3` |

The standing idle plays at a fifth of its size: each frame is blended 0.2 of the
way from the clip's own calmest frame (`calm` in the baker), so it breathes and
sways without the full recording's 20 cm swing of the hips.

- Commercial use and modification: [Adobe's Mixamo FAQ](https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html)
  allows royalty-free use of Mixamo animations in personal, commercial and
  nonprofit projects. No attribution is required.
- Redistribution: these are product assets, not a motion library to hand on.
  Whether publishing converted Mixamo clips in a public repository raises a
  separate question is open with Austen's lawyer list; nothing here settles it.
- Performer identity or biometric constraints: none stated by the source.

## What was changed

Nothing is retargeted in the files. `scripts/gait/bake-gait-clips.mjs` does the
following, and no frame is drawn by hand.

- Steps: one seamless cycle cut out of the clip and resampled evenly, the left
  foot's touchdown at phase 0 and the right foot's at 0.5, the travel turned
  onto +Z and the steady part of it taken out. The walk is taken 0.3 of the way
  to its own mirror half a cycle on: its left arm swings in across the thigh and
  the right does not, and on the cast's body the left fingers went 3 cm into the
  leg each step; now 1.9. Halfway it is 1.5, but a foot then leaves a step
  before the other lands on the way down stairs.
- Steps to the side and back: cut as the other steps are, the travel turned onto
  +Z like theirs, and which way the body goes from the way it faces kept beside
  it (`bearing`). Only left is recorded; right is its mirror, half a cycle on.
  Between two of them, ahead and left say, both are played and the steps of each
  are turned the rest of the way. The sideways steps are the performer's who
  carries a torch, so their arms are the archive's other steps to the side's,
  blended 0.9 toward the walk's and 0.6 toward the run's, because alone they
  swing the hand across the front of the hips; crouched they are the sneak's, as
  they are ahead. The run back is blended half way to its own mirror half a
  cycle on, because it holds one arm out, and so is the crouched walk back,
  because its chest is turned 42 degrees to one side. The archive's `Walking_Backwards` and
  `Crouch_Torch_Walk_Back` are not used: they drag a foot 11 and 18 cm a step.
- Stairs: the two climbs are cut as the other steps are, with how far up a cycle
  goes (0.47 m and 0.46 m) kept beside how far on it goes (0.50 m), and the left
  side and the right made the same. The archive's clips down stairs are not used:
  the feet in both are held at the height of the first step while the hips go on
  down.
- Moves: the stretch in the table, the travel kept beside it as a distance, and
  for the jumps the height above the take-off taken out, because the body's own
  fall gives it.
- Run round a curve: each frame is seen from a point that goes round the curve
  with the runner, facing along it, so the turning comes out and the lean into
  the curve (12 degrees) and where the feet land stay. How fast it turned, 48
  degrees a second, is kept beside it. It plays in place of the run as far as
  the body is pulled to the side as hard as that runner was, under the run's
  own arms; its mirror, half a cycle on, serves curves to the right. Above the
  hips it is the straight run's: this runner curls the back forward 19 degrees
  and looks at the ground, and under the run's arms that put the inside hand
  2.5 cm into the front of the thigh on the cast's body each stride; now 1.0.
  The lean is the hips', so it stays. The runner's own arms hang low in front
  of the thighs (5 cm in), and the other recorded runs round a curve lean too
  little at this speed or hold the hands still.
- Walk round a curve: the same, from a walker going 1.55 m/s and turning 35
  degrees a second. It plays in place of the walk as far as the body is pulled
  to the side as hard, under the walk's own arms. Before it, the straight walk
  stepped into the bend by code, and the inside thigh swung under the hanging
  hand: 3.1 cm into it rounding a corner and 2.8 weaving on the cast's body;
  now 1.6 and 1.8, under the straight walk's 1.9. Of the other recorded walks
  round a curve, the two at this speed put the hand 2.9 to 6 cm in, and the
  rest barely turn or go half as fast. Neither curve plays by steps: both were
  recorded on level ground, and there the feet go on the steps.
- Turns: which way the hips face and where they get to are kept beside the pose
  as the body's own way, so the body follows the recording. One side is
  recorded; the other is its mirror.
- Stop from a run: baked as a turn, so the body turns off line as the runner
  does to brake. It is played only until it has braked to a walk; the walk's
  own stop then brings the back foot up beside the planted one.
- Crouched: the idle, the walk and the turn are one performer's, who carries a
  torch in the left hand, so the turn starts and ends in the idle's own stance.
  The idle is turned to face straight ahead. The arms under all of them are the
  sneak's, the upper arms hanging as they do there rather than leaning with the
  trunk: the walk's blended 0.3 toward the upright walk's and the run's 0.4
  toward the upright run's, at the same place in the stride. The idle and the
  turn have the middle of the sneak's whole cycle, blended 0.3 toward the
  standing idle's and half way to the turn's own free right arm and its mirror.
  The sneak's arms lead with one side, so they are first blended half way to
  their own mirror half a cycle on. Upright arms alone hang down into the
  raised thighs.
- Jump from a run: the archive's leap with the legs split. Its arms fly out
  straight, so they are blended 0.9 toward the run's own three eighths into its
  cycle, the elbows bent and the right arm back: there the rising right knee
  stays clear of the right hand, which went 6 cm into the thigh with the run's
  arms from the start of its cycle. The archive's other jump from a run holds both
  hands up in front of the face, as if aiming.
- Roll from a run: the archive's shoulder roll, over the left shoulder with the
  head tucked, from the crouch it dives out of; it comes up into a run on the
  archive's roll into a run, mirrored. At 0.85 s into the first and 0.95 s
  into the second their poses are 10 cm apart, joint for joint, and the two
  are crossfaded over the next 0.1 s, the second turned and moved to go on
  from the first. The archive's other rolls from a run go over the head.
- Roll from standing: the same shoulder roll alone, from its crouch to where
  it stands still again.
- The rolls go up to 5 cm higher while they are on the floor, because the clips
  put the head and the shoulder through it on a body this size.
- Jumps: a foot that comes down out of the air holds the floor from then until
  it lifts, though the leap's recording lets it slide 13 cm on.
- All: when each foot holds the floor is recorded, as shares of the stretch's
  seconds, and rotations are 16-bit
  integers beside the source skeleton's rest pose, so one file serves every
  body.

## Rebuild

From the repository root, with the folders that hold the FBX files:

```powershell
node scripts/gait/bake-gait-clips.mjs <folder with FBX sources> <another>
```

Each file's `sources` list carries each FBX's checksum, so a rebuild from other
sources shows.
