# Create Method Previews

**Date:** 2026-10-06
**Status:** Approved by Austen 2026-10-06
**Owner:** Austen Cloud
**Builds on:** `2026-09-01-create-front-door-design.md`

## Problem

The Create front door asks **How do you want to create?** and gives each
method a card with a small icon, its name, and one line of description. The
icon names the method but does not show what happens inside it, so a newcomer
chooses from vocabulary alone.

The cards also leave most of their room unused. At the opened Galaxy Z Fold
6's screen size, each card is 336×207 CSS px. Its icon is an 18px glyph in a
44px box, and more than half of the card is empty.

## Outcome

Each card's icon box becomes a small live preview that acts out the method
with the app's own renderers and data. The method icon moves beside the name,
so the cards still match the sidebar.

The cards take turns. One card at a time plays its scene, then rests on the
finished picture the scene ends on, so a resting card still shows what its
method makes.

## Decisions

Austen chose these on 2026-10-06:

| Question                | Choice                                                                    |
| ----------------------- | ------------------------------------------------------------------------- |
| How previews move       | Take turns, one card at a time, in board order                            |
| Where a preview sits    | Room-based: it takes the icon's place and grows into room the text leaves |
| What each card acts out | The six scenes under **Scenes**                                           |

Three details were settled while writing this spec, and Austen approved them
in review the same day:

1. **Turns stop after two rounds.** Each time the front door opens, the cards
   take two rounds of turns, about 45 seconds in all, and then rest. See
   **Turns**.
2. **No pause button.** The motion stops by itself, and both reduce-motion
   settings turn it off. See **Turns** for the accessibility tradeoff.
3. **The Tunnel fallback adds a step strip.** The formation ring alone cannot
   show a performer getting a new sequence, so the fallback pairs the ring
   with that performer's steps. See **Tunnel**.

## Evidence: Card Sizes Today

Measured on `/create` on 2026-10-06 in the agent browser, emulating each
viewport. The two Fold viewports use the Fold 6's own screen sizes, read from
the phone over wireless debugging. Spare height is the card height left after
padding, icon, and text. It varies within a tier because descriptions differ
in length; Shape's is the longest.

| Viewport  | Device               | Card (W×H)                     | Icon today     | Icon box / glyph | Spare height |
| --------- | -------------------- | ------------------------------ | -------------- | ---------------- | ------------ |
| 375×667   | iPhone SE            | 174×188                        | above text     | 40 / 16          | 1–61         |
| 369×850   | Fold cover           | 171×204                        | above text     | 40 / 16          | 18–58        |
| 707×823   | Fold open, portrait  | 336×207                        | beside text    | 44 / 18          | 90–130       |
| 823×707   | Fold open, landscape | 394×172                        | beside text    | 49 / 18          | 67–90        |
| 960×412   | short landscape      | 427×105                        | beside text    | 36 / 16          | 31–48        |
| 820×1180  | tablet portrait      | 392×315                        | beside text    | 49 / 18          | 210–232      |
| 1440×900  | laptop               | primary 632×200, other 306×229 | beside / above | 72 / 28, 48 / 20 | 64 / 1–24    |
| 1920×1080 | 4K at 200%           | primary 710×200, other 345×229 | beside / above | 72 / 28, 48 / 20 | 64 / 1–24    |
| 2560×1440 | 4K at 150%           | primary 790×200, other 385×208 | beside / above | 72 / 28, 48 / 20 | 64 / 3–26    |
| 3840×2160 | 4K at 100%           | same as 2560×1440              | beside / above | 72 / 28, 48 / 20 | 64 / 3–26    |

The iPhone SE board already scrolls: 737 px of content in a 623 px board. No
other measured board scrolls. From 1440×900 up, the six cards sit in two rows
about 430–450 px tall in total (448 px measured at 2560×1440 and 3840×2160),
on boards 900–2160 px tall, so desktop has vertical room to spare.

## Placement

The preview replaces the icon box. The board's existing `create-entry`
container tiers choose the arrangement, so every card in a row gets the same
one and nothing is measured per card.

| Board tier                                      | Card shape there     | Preview                                                    |
| ----------------------------------------------- | -------------------- | ---------------------------------------------------------- |
| Narrow, icon above text (iPhone SE, Fold cover) | 171–174 wide         | Full-width strip where the icon row is today               |
| 480–1199 px, portrait board (Fold, tablet)      | 336–392 × 207–315    | Strip on top, text below                                   |
| 480–1199 px, landscape and 960 px tall or more  | 551×317 at 1197×1167 | Strip on top, text below (2026-10-10; was a 140 px square) |
| 480–1199 px, landscape board (Fold landscape)   | 394×172              | Square beside the text, up to 18% of the board's height    |
| Short landscape (existing height rule)          | 427×105              | Square beside the text                                     |
| 1200 px and up, first two cards                 | 557–790 wide         | Strip four steps wide on top (2026-10-09; was a square)    |
| 1200 px and up, other rows                      | 306–385 wide         | Strip on top; these cards grow into the spare board height |

The top card (Austen, 2026-12-10: "A now") is the method this visitor used
last, or Assemble for someone who has not used one. It was Construct for
everyone. The other methods follow in one order: Construct, Generate, Shape,
Fuse, Tunnel, Assemble, LOOP (`shared/domain/method-board-order.ts`). The top
card is the wide one on a phone and a tablet held upright, with its square
beside its words; on a desktop it is the first of the two larger cards. The
order is read as the board opens, so no card changes place while the visitor
looks at it, and a method counts as used when it is picked, not when the board
opens.

These rules hold everywhere:

- Text keeps its type sizes and is never clipped or truncated. With the icon
  beside the name, text in a strip layout gets the card's full width, so
  descriptions wrap less than today.
- When room is tight, text comes first, then the board's height, then the
  preview's size. A square beside the text shrinks before it pushes the card
  taller.
- A preview is never smaller than that tier's icon box today.
- Previews in one row share one size: the room the row's longest text leaves.
  Previews and names line up across the row.
- No board gains scrolling. The iPhone SE board scrolls no further than now.
- The preview is an artifact under the 4K rule: its drawing scales with its
  box, while the name, description, and badges stay on the global type roles.
- The **Last used** and **Free account** badges keep their pinned top-right
  place on the border. A strip on top starts below the badge's overhang.
- Each box is reserved from first paint and shows the method's tint until its
  scene is ready. `Crossfade` then brings in the scene's finished picture.
  Nothing around it moves.
- The cards arrive together (2026-10-14). Each holds its tint until every
  scene is ready, or until 3 s after the first one is, then the ready cards
  fade in as one wave in board order, 80 ms apart. A scene that misses the
  wave fades in on its own when it is ready. Before this, each card swapped
  on its own clock: three separate arrivals in no order on a desktop, the
  first turn starting mid-fade, and Shape arriving 15 s late on a slow phone.

### Composition

**A, inset stage.** The preview sits inside the card's padding with the small
corner radius, like the icon box it replaces. The card's tint and border frame
it, and the badge never touches it.

Review: separate reviewer, rubric VR-1, research checked 2026-09-21, reviewer
not calibrated. Frames: the bench at 707×823 and 823×707, DPR 2.625, resting
and mid-turn, signed out and as a guest. Two rounds; both chose A. The table
records the second, after each scene got its own resting steps and the bench
cards lined up their names.

| Dimension                   | A                                                                                  | B                                                                              |
| --------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Project specificity         | supported                                                                          | supported                                                                      |
| Hierarchy                   | concern: the green dice tile outweighs the Generate title                          | concern: a larger dice tile; Generate's landscape 3x3 grid is the busiest card |
| Grouping and spacing        | supported                                                                          | concern: only some cards bleed, so tiles read as a card inside a card          |
| Real evidence and artifacts | concern: Fuse, Assemble, and Tunnel rest pictures do not show their method         | concern: the same rest pictures; Generate's landscape cells shrink             |
| Craft                       | concern: the dice tiles read as controls; Assemble's description breaks after "(6" | concern: art presses against the border and its glow is cut off                |
| Product continuity          | supported                                                                          | concern: art runs into the method-colored border                               |

A frames all six cards the same way and keeps the full method border, at the
cost of somewhat smaller pictographs; if size matters on the Fold, trim A's
inset rather than going edge to edge.

## Scenes

Every scene follows one contract:

- It is built from the renderers and data its method uses, so a card cannot
  promise something the method does not do.
- A turn is about three seconds: the scene clears, builds for about two
  seconds, and settles on its finished picture. That picture is the card's
  resting state.
- Props use the app's prop artwork from settings, like every other surface.
- It is decorative. It contains no buttons, links, or focusable elements, and
  the card stays one native button.
- It composes for three box shapes: a short strip, a roomy strip, and a
  square. Square drawings (Tunnel, Assemble) sit centered in a strip.
- Taps are shown by the shared `GhostPointer`, the same demo finger the
  Composer page's Construct and Generate demos use.
- Its component header names the method flow it mirrors.

Data is local. Scenes use the 16-step demo sequence the home page already
ships (`demo-sequence.json`) and `drawMatrixRealization()`, the Firebase-free
source of real Shape Matrix sequences behind the home hero. No Firestore
reads, no workers. Construct, Fuse, and Generate each start at their own step
of the demo sequence (`DEMO_STEP_START`), so cards resting side by side never
show the same pictograph.

### Construct

A tap picks a start position. Steps then join a short strip one at a time,
each with its own small tap, as the option picker adds steps to the step grid.
Drawn with `PictographContainer` from the demo sequence's start position and
first steps.

Each box offers three small choices in a row before it fills (2026-10-10):
the real step and two other moves Construct really offers there. The start
box offers the start position picker's α and β placements beside the demo's
γ; each step box offers moves from the option picker's list after the steps
before it. The finger taps the real one, it grows to fill the box, and the
other two fade, while the next box shows its choices. The real step's spot
moves box to box and turn to turn, one spot left per box, and the finger
starts on the first pick, so the last pick lands before the three-second turn
ends on the largest stages. The other moves are baked from the
production options pipeline into `method-preview-construct-choices.json`, so
the front door never loads the pictograph dataset; a test rebuilds them and
fails on drift.

A picked step plays its move as it grows in (2026-10-10), as the step grid's
arrival plays each new step: its props travel from the pose before it, along
its arrow, for the arrival's base pace of 0.85 s. The arrival slows moves
with turns; the preview keeps every move at the base pace so two fit the turn.
The picked step lands without its arrows, and they fade in as its props
travel (2026-10-11), as the arrival shows a step picked from the options; the
choices on offer, the start position, and every step at rest show theirs
whole. The finger moves on to the next box while a move plays, and lifts away after
the last tap so it never sits on the last move.

Every shape holds the start and two steps (2026-10-10; it held up to four
before moves played). A strip lines them up; a square sets the start and the
first step side by side and centers the second step under them. The finished
picture is the start position with its steps.

### Generate

The Generate button is pressed and the steps wash in at once, in the step
grid's own diagonal wave: each cell's band is its row plus its column,
staggered by CSS animation delay. The finger starts on the button and taps
once; a real sequence washes in still, as the step grid shows a roll. Each
roll is a real sequence from `drawMatrixRealization()`, a closed four-step
loop, drawn between turns; if that source fails, rolls step through the demo
sequence instead. The button is drawn for `GhostPointer` to press, never a
real button.

Every box shows the roll's whole four-step loop (2026-10-11): a row of four,
or a 2×2 in a square. The button sits centered under the steps, small and
without a glow: the dice and the word Generate, as the real button sits under
its settings. The word needs the canon's 12px floor, which makes the button
about 90px wide, wider than two of a phone card's steps; so it shows only
beside steps at least 64px, and strips, phones and the Fold's landscape grid
show just the dice. Before this, a green dice tile led the row and
the roll showed only its first three steps; Austen found the tile loud, and
the composition review had already flagged it outweighing the card's title.

Once the first step has landed, all four steps play their moves one at a time
(2026-10-11), as the workspace's Play steps through a sequence: each step's
props travel from the pose before it (the start position before a sequence's
first step), along its arrow, at Construct's 0.85 s pace, and the loop ends
where it began. They land with their props at the start of their moves, so
none jumps back to start, and without their arrows: each step's arrows fade in
as its props travel, as the step grid's arrival shows a step picked from the
options (2026-10-11). Four moves do not fit a three-second turn, so Generate's
turn runs 4.6 s. The run ends as the last move starts, and that move plays on
into the turn's end, so a slow draw costs only the end of a move, never a cut.

Turns rolled twice before (2026-10-10), and for a day each cell played its
move as the wave reached it. That was dropped: the real tool brings steps in
one after another and never plays them all at once.

Before its first turn, the card rests on four of the demo sequence's steps,
from its eighth. After each turn it rests on the latest roll, so its second
turn shows a new one.

### Shape

A corner of the real matrix: blue-hand flowers down the side, red-hand flowers
across the top, and cells drawn by `ShapeMatrixMandalaArt` from
`loadShapeMatrix()` for the user's prop. A highlight lands on one cell. The
cell grows and draws its mandala from start to finish. Each turn is a Surprise
roll (2026-10-10), as the Matrix's own Surprise button rolls one: the corner
turns to a different page (another pair of turn bands from the level the
Matrix opens on, less the zero band, whose first flower is a single point and
reads as an empty tile) and the light lands on a different crossing. The next page's
paths and tiles paint in the background between turns; a turn whose page is
not painted yet rolls only a new crossing.

The drawing reuses the Matrix's own guide painter, `paintMandalaGuide`, with
its progressive reveal (`reveal` and `progress`). The live mandala overlay
traces mandalas with that same reveal, and the matrix tiles are painted by
the same painter, so the drawing finishes as exactly the tile's picture. If
the scene needs an entry point that paints one reveal frame at a given size,
the way `renderMandalaGuideImage` paints a still, it is added beside that
function.

A short strip has no room to grow, so it shows one blue flower and the cells
that fit, and the chosen cell draws in place. The finished picture is the
latest roll's corner with its chosen mandala drawn. Loading the matrix here also warms the
cache Shape uses, so Shape opens faster afterward.

### Fuse

A blue one-hand path and a red one-hand path slide together and play once as a
two-prop sequence. The paths are the demo sequence's two hands over its fourth
and fifth steps, past Construct's, shown one hand
at a time with `PictographContainer`'s `visibleHand`, as `FuseSourceCard`
shows Fuse's inputs. Each half shows its arrow from the start, as Fuse's
source cards do, with its prop where the move begins (2026-10-10: arrows that
appeared only after the halves met read as something new arriving). After they
merge, the combined steps play once, one at a time, the props traveling their
real paths along the arrows already shown (`motionStartData` and
`motionProgress`), at Construct's and Generate's 0.85 s pace (2026-10-11; at
0.65 s they were quick enough to miss). The run ends as the last step starts,
so a slow draw costs only the end of its move, never a cut. A hand
alone is laid out as one hand, and the combined letter can place its arrow or
prop elsewhere, so while the halves slide, each arrow and prop glides to where
the combined step draws it instead of snapping there at the merge.

Each turn is a Regenerate (2026-10-10), as Fuse's Regenerate button plays one:
one hand gets a new path from Fuse's own path maker (`generateSoloLoop` with
its default recipe) while the other keeps its own, red first, then blue. The
pair fuses at Fuse's default length of eight steps through `fuseSequences`,
and its letters come from `deriveLettersForSequence`. At eight steps the path
maker reads the bundled motion tables, never the Firestore flower catalog,
and it loads only after the card first draws. The card always shows the fused
pair's fourth and fifth steps, so the kept hand shows the very steps it showed
before. The next pair is made and drawn into the hidden sources while the card
rests; the new hand's halves arrive a beat after the kept hand's with a small
pop. A pair that is not ready, or a maker that fails, replays the current
pair.

A strip shows two blue and two red steps meeting as two combined steps. A
square stacks the blue row over the red row and merges them into one. The
finished picture is the latest pair's combined steps. After a turn, each
combined step stays on the last frame of its play rather than switching back
to the still pictograph: a prop can end its play a full turn from the still
picture's angle, and the switch spun it round once.

### Tunnel

A tunnel plays. The dice on one performer is pressed, that performer gets a
new sequence, and the tunnel redraws. In the Tunnel tool, a performer card's
dice does exactly this.

The redraw shows what a tunnel is (2026-10-10): the copies fold back into the
one performer, which dips out over its tile and comes back alone with its new
sequence, and its copies then bloom out around it with the viewer's own bloom
(`revealTunnelCopies`, `TUNNEL_REVEAL_DURATION`). The tile stays; only the
performer leaves. Before, the whole tile faded out and back, which read as a
reload.

The tunnel is drawn by the real `TunnelArtView`: one instance, for this card
only, with a formation from `TUNNEL_PRESETS` and its trail overlay off. Its
own `playing` prop follows the card's turn, so it is still between turns. It
must pass the cost gate under **Performance**.

If it fails the gate, the scene falls back to the real `PerformerRing` from
Stage settings, whose accent halo marks the base performer, beside that
performer's step strip. The dice re-rolls that performer, and its strip
washes in again with the step grid's wave.

The tunnel sits centered in a strip. The finished picture is the redrawn
tunnel.

### Assemble

On the real grid (`GridSvg`), a blue prop hops from point to point. A red prop
then makes the same number of hops while the blue prop moves with it as a dim
ghost, and both settle. Hops use Assemble's own arc motion (`SvgPropAnimator`),
so they curve as they do in the tool. The points come from the demo sequence's
hand locations.

`InteractiveGrid` itself is not reused, because it is interactive and needs a
live Assemble state. The finished picture shows both props on their final
points, as Assemble does on **Complete**.

Beside the grid, or under it in a square box, sit the two beats the taps
write, because Assemble writes its sequence as you tap. Each blue tap writes a
beat that has only blue in it. Each red tap fills that beat in: the whole beat,
letter and all, fades in over it while blue's arrow and prop glide to their
two-hand places. The beats clear when a turn starts, and the finished picture
shows both whole beats, N and M. They are the demo's third N and M: each
other pair shares a step with Construct, Fuse, or Generate's usual cells.
Only Generate's widest strip and its grid of eight show them too, until
Generate's first roll (added 2026-10-10).

## Turns

- Cards take turns in board order. A turn is one scene, about three seconds,
  then a gap of about half a second before the next card. Generate's turn runs
  4.6 s so its four steps can play their moves (2026-10-11). One constant in the
  turn coordinator owns these timings, including the hover delay below.
- A scene still playing when its turn's time is up finishes before the turn
  passes on, for up to three seconds more, and then settles as it does on a
  fast device. On a slowed phone Assemble's 2.7 s run ran up to 0.6 s past
  its 3 s turn; cutting it faded the card through its tint, so the card went
  empty for a moment (2026-12-11). A held card still cuts whatever plays.
- Turns begin after the board has painted, the browser is idle, any chooser
  crossfade has finished, and the cards' arrival wave has settled, so opening
  Create is not slowed and no card starts moving while others fade in.
- Each time the front door opens, the cards take two rounds of turns, then all
  rest on their finished pictures.
- With a mouse or trackpad, resting the pointer on a card for a moment, or
  reaching it by keyboard, plays that card now. A card cut off mid-scene
  crossfades to its finished picture. Automatic turns wait while the pointer
  stays on that card or it keeps focus, then resume where they left off,
  restarting the interrupted card's turn. These extra turns do not count
  toward the two rounds, and they keep working after the rounds end.
- On touch screens a tap opens the method, so cards only take automatic turns.
- Turns pause while the page is hidden or the board is off screen, then resume
  where they stopped.
- Choosing a method ends the turns. Coming back to the front door starts two
  new rounds.
- With reduced motion on, in the system or in the app's own Reduce Motion
  setting, no scene plays. Every card shows its finished picture and the
  pointer never appears.
- Locked cards, such as account-only methods for guests, take turns like the
  rest. The **Free account** badge explains the lock.

Why two rounds: the previews explain the methods to someone deciding. Two
rounds do that. Endless motion beside text distracts and drains phone
batteries.

Why no pause button: WCAG 2.2.2 (Pause, Stop, Hide) asks for a way to pause,
stop, or hide automatic motion that lasts more than five seconds. This design
bounds the motion to about 45 seconds and relies on the system and app
reduce-motion settings as the stop. The shipped notation-caps redesign
(`2026-07-20-notation-caps-redesign-design.md`) made the same call for a
looping demo, at Austen's direction. A board-level pause button would meet the
criterion more strictly; the Browse mandala detail preview
(`MandalaDetailPreview.svelte`) has one. Adding it later does not change the
rest of this design.

## Performance

The front door must open as fast as it does now.

- The first paint carries no scene code. Scene modules load by dynamic import
  after first paint, in idle time, while the reserved boxes hold their tint.
  They load only while the board is open: a method chosen before the idle
  wait leaves them unloaded until the front door opens again.
- Generate and Tunnel draw each turn's sequence ahead, between turns. Under
  reduced motion no turn plays, so they draw nothing.
- No Firestore, workers, or WebGL. Data is the demo sequence (41 KB, loaded
  with the scenes), two small static files (`tnd-base-words.json`, 88 KB, and
  `DiamondPictographDataframe.csv`, 33 KB), and the pictograph assets the
  methods already load.
- Only the card whose turn it is animates. Resting cards are static: SVG, DOM,
  or a stopped canvas.
- The turn coordinator composes the canonical render gate
  (`createRenderActivityGate`, `renderGateTarget`) for the hidden-page and
  off-screen pauses. Each scene stops its own motion between turns; Tunnel
  does it through `TunnelArtView`'s `playing` prop.
- Cost gate on the Fold: previews add no main-thread task over 50 ms after
  first paint, a turn holds 60 fps, and cards become tappable as soon as they
  do today. `TunnelArtView` and `loadShapeMatrix()` are the likeliest misses.
  Tunnel has its fallback. For Shape, the matrix build moves into idle-sized
  chunks inside its owner, which also helps Shape open faster.

## Accessibility

- Cards stay native buttons with their current accessible names. The preview
  adds nothing to the name.
- The preview is `aria-hidden="true"`, holds no focusable or interactive
  elements, and ignores pointer events, so the whole card stays one target.
- Essential text stays at least 14px, supporting text at least 12px, and
  targets at least 44px.
- Reduced motion is read through `reducedMotion()` and the global
  reduced-motion CSS, which cover both the system and the app setting.
- The description text stays, so the preview is never the only explanation.
- The board stays usable at 200% browser zoom. The narrow tier's strip rule
  applies when zoom pushes the board into that tier.

## Ownership

### Discovery

Searched on 2026-10-06 for `preview`, `previews/`, `attract`, `GhostPointer`,
`ghost pointer`, `round robin`, `take turns`, `turnIndex`, `spotlight`,
`LiveSlots`, `data-paused`, `renderGateTarget`, `reducedMotion`,
`--wave-band`, `diagonal wave`, `stroke-dashoffset`, `pathLength`, `reveal`,
`paintMandalaGuide`, `PerformerRing`, `tunnel-poster`, `demo-sequence`,
`drawMatrixRealization`, `loadPreviewSequence`, `SvgPropAnimator`, and
`LastUsedBadge`.

| Capability                    | Closest existing owner                          | Decision                                  |
| ----------------------------- | ----------------------------------------------- | ----------------------------------------- |
| Live preview in a choice card | Play hub previews                               | Compose; record the second use            |
| Taking turns across cards     | None (`LiveSlots` differs)                      | Create `createMethodPreviewTurns()`       |
| Hidden and off-screen pauses  | `createRenderActivityGate`, `renderGateTarget`  | Reuse                                     |
| Reduced motion                | `reducedMotion()`, reduced-motion CSS           | Reuse                                     |
| Tint-to-scene swap            | `Crossfade`                                     | Reuse                                     |
| Demo taps                     | `GhostPointer`                                  | Reuse; compact size only if needed        |
| Pictographs                   | `PictographContainer`                           | Reuse                                     |
| Diagonal wave                 | Step grid reveal                                | Extend so the Generate scene shares it    |
| Shape cells                   | `ShapeMatrixMandalaArt`, `loadShapeMatrix()`    | Reuse                                     |
| Mandala drawing               | `paintMandalaGuide` reveal                      | Reuse; reveal-frame entry point if needed |
| Tunnel drawing                | `TunnelArtView`; fallback `PerformerRing`       | Reuse, gated by cost                      |
| Assemble hops                 | `GridSvg`, `SvgPropAnimator`                    | Compose                                   |
| Sequences without Firebase    | `demo-sequence.json`, `drawMatrixRealization()` | Reuse                                     |

Notes on the decisions:

- **Play hub previews** (`learn/play/components/previews/`, `preview-map.ts`,
  `GameCard`) already put a decorative stage inside a button card, drawn with
  real renderers, with a finished frame under reduced motion. This is the
  pattern's second use, so `canonical-capabilities.md` records it with both
  consumers. A third consumer extracts a shared stage.
- **`LiveSlots`** grants concurrent live tiles by distance from the viewport
  center, and Play previews all loop at once. Neither passes one turn around
  in board order. The new coordinator lives in
  `features/create/shared/state/`, owned by Create.
- **Render gate:** PlayHub's local IntersectionObserver is not copied.
- **Diagonal wave:** the band math lives in `step-grid-display-state.svelte.ts`
  and the `--wave-band` keyframe in `WorkspaceGrid.svelte`. Both move where
  the step grid and the Generate scene use them, so there is one wave.
- **`InteractiveGrid`** is interactive and needs live Assemble state, so the
  Assemble scene composes its parts instead.
- **Play's `loadPreviewSequence()`** reads Firestore, so it is not used.

Required reports:

- Composing `PictographContainer`, `GhostPointer`, `Crossfade`, and the render
  gate in new feature components `CreateMethodPreview` and six scene
  components.
- Creating preview turn-taking with `createMethodPreviewTurns()` as owner;
  closest match `LiveSlots` differs because it grants concurrent live tokens
  by viewport distance instead of passing one turn around in board order.
- Reusing `paintMandalaGuide`'s progressive reveal for the Shape scene's
  drawing, extending `mandala-guide-image.ts` with a reveal-frame entry point
  only if the scene needs one.
- Extending the step grid's diagonal wave so the Generate scene shares it.

### Front Door Owners

| Owner                                                            | Outcome                                                         |
| ---------------------------------------------------------------- | --------------------------------------------------------------- |
| Selection: `onSelect`, `onLockedSelect`, locked methods          | Keep                                                            |
| Input: native button, focus ring                                 | Keep; hover and focus also request a turn                       |
| Chooser and workspace handoff: `DualSourceCrossfade`             | Keep                                                            |
| Haptics on select                                                | Keep                                                            |
| Analytics: `logCreateFrontDoorViewed`, `logCreateMethodSelected` | Keep; no new events                                             |
| Badges: `LastUsedBadge` for Last used and Free account           | Keep                                                            |
| Responsive layout: `create-entry` container tiers                | Extend with the placement rule                                  |
| Typography: global type roles                                    | Keep                                                            |
| Color: `CREATE_TABS` color, whole-surface tint, full border      | Keep; the preview takes the method color as its accent          |
| Method icon from `CREATE_TABS`                                   | Extend: moves beside the name at name size, in the method color |

## Canon Update

`visual-design-canon.md` §15 says the tiles avoid "invented workflow
graphics". Previews built from the methods' own renderers are not invented,
and §8 already calls for "sequence and pictograph previews for creation or
browsing choices." The motion belongs to the artifact, which §9 allows. §15
gains one paragraph: each tile shows a live preview built from its method's
real renderers and data, the tiles take turns and rest on a finished picture,
and the icon sits beside the name. The ban on invented workflow graphics
stays.

## Files and Systems

New, under `src/lib/features/create/shared/`:

- `components/method-previews/CreateMethodPreview.svelte`: reserved box,
  scene loading, and turn wiring
- `components/method-previews/ConstructScene.svelte`, `GenerateScene.svelte`,
  `ShapeScene.svelte`, `FuseScene.svelte`, `TunnelScene.svelte`, and
  `AssembleScene.svelte`
- `state/method-preview-turns.svelte.ts`: `createMethodPreviewTurns()`

Also new: `src/routes/test/create-method-previews/+page.svelte`, a prototype
route for the composition comparison and device checks.

Changed:

- `CreateFrontDoor.svelte`: icon beside the name, preview slot, placement CSS
- `step-grid-display-state.svelte.ts` and `WorkspaceGrid.svelte`: shared wave
- `mandala-guide-image.ts`: reveal-frame entry point, only if needed
- `GhostPointer.svelte`: compact size, only if needed
- `docs/architecture/visual-design-canon.md` §15 and
  `docs/architecture/canonical-capabilities.md`

## Verification

1. Unit tests for the turn coordinator: board order, two rounds then rest,
   hover and focus turns and the resume that follows, pauses for a hidden page
   and an off-screen board, new rounds on return, and no turns under reduced
   motion.
2. Unit tests showing the step grid and the Generate scene get the same wave
   bands, and for the reveal-frame entry point if one is added.
3. Composition before production code, on the prototype route with real
   scenes: ui-bust in Plan mode with rubric VR-1, comparing at least two
   compositions within the approved placement. For example, the preview as an
   inset stage inside the card's padding, against the preview running to the
   card's edge. The evidence ledger was last refreshed 2026-09-21 and the
   reviewer is not calibrated. Use a separate reviewer where the runtime
   allows; otherwise label the review a less independent self-review, as the
   ui-bust skill requires.
4. Full viewport pass at 375×667, 960×412, 820×1180, 1440×900, 1920×1080,
   2560×1440, and 3840×2160, plus the real Fold (open in both orientations,
   and the cover screen) and 200% zoom. Each frame checks clipping, row
   alignment, scrolling, and the reserved boxes before load.
5. Motion checks: a full round on desktop and on the Fold, hover and keyboard
   replays, a turn interrupted mid-scene, a return from a method, and both
   reduce-motion settings.
6. A Fold performance trace from opening Create through the first round,
   against the cost gate.
7. A clean console, no Firestore requests from the front door in the network
   log, and unchanged selection analytics.

## Risks

- **Phone performance.** Mitigated by one animating card at a time, scenes
  loaded after first paint, and the Fold trace as a gate.
- **Tunnel weight.** `TunnelArtView` is the heaviest piece. The fallback is
  defined.
- **Tiny boxes.** On the iPhone SE and the Fold cover, strips are roughly
  40–58 px tall, where pictographs read only as small shapes. If the prototype
  shows them unreadable, those tiers show fewer, larger items. Cards do not
  grow.
- **Drift.** The drawings come from the methods' own components, so they
  follow visual changes. The scripted beats can still fall behind a method's
  flow. Each scene's header names the flow it mirrors, so a change to that
  flow can be checked against it.
