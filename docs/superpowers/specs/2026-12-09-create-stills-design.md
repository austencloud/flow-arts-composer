# Create's board: still pictures first

**Date:** 2026-12-09
**Status:** Built on `codex/otis-create-stills` for Austen's review; not merged
**Owner:** Austen Cloud (chosen 2026-12-09: "Still pictures first"); startup desk (Otis)
**Builds on:** `2026-10-06-create-method-previews-design.md`, `2026-10-15-boot-composed-reveal.md`

## Intent

On a first visit to Create, the opening screen stayed up until every method
card's live preview had loaded and drawn. On a mid Android (d2, 4x processor
slowdown) the board was built at about 5.5 s and the screen lifted at 8 to
9 s. Visitor recordings show Instagram first-timers leaving during that wait.

Austen's standing call (2026-10-31) is that the screen leaves on a whole,
finished view, never on empty boxes or loading bars. The fix has to keep it.

## Approaches considered

- **Plain early lift.** Let the screen go when the board is built and let
  each card's scene arrive when it can. Fastest, but the screen would leave
  on tinted boxes that fill in one by one, which the 10-31 call rules out.
- **Keep the wait.** Leaves the 2.5 to 3.5 s that visitors abandon in.
- **Stills first (chosen).** Each card shows a pre-rendered still of its
  scene's finished picture; the screen lifts when the stills are in; the
  scenes load after and replace the stills with no visible change. The
  board is whole at the lift, and the lift comes about when the board is
  built.

## What was decided

- **Who gets stills.** Only a board that is the visit's first view behind
  the opening screen, with nobody signed in (auth already settled), a
  left-to-right language, and a look that equals the one its still was
  captured in. The look is everything the scenes read that changes their
  drawing: the prop pair and its colors, grip and style settings, the
  pictographs' dark or light drawing, and the theme's colors (which follow
  the background). `previewLookSignature()` in `method-preview-stills.ts`
  builds it. A fresh phone and a fresh desktop start on different
  backgrounds, so the capture records the look per reference window and the
  board only considers references in its own look. Everyone else keeps the
  scenes-only board and its hold, unchanged.
- **Geometry.** A scene composes for its box's exact pixel size (cell
  counts, gaps, centering), and real boards come in many sizes. So stills
  are captured on real boards at reference windows (phones: 5 widths by 6
  heights; desktop: 5 sizes), and a card that starts from a still draws its
  scene at the still's own box size too, with both scaled together to fit
  the card's box. The board takes the reference whose boxes fit its own
  best; a fit must keep each box's shape (strip, roomy, square), scale by
  0.85 to 1.15 and leave at most 8% of the box empty, or the board uses no
  stills. The swap is then the same picture at the same place.
- **Two boards (2026-12-10).** The top card is the method used last, or
  Assemble on a first visit, and a card's box depends on its place. So the
  stills are captured twice: with Assemble on top and with Construct on top.
  Each reference records its top card and only serves that board. A board with
  any other method on top has no stills and keeps the scenes-only wait. When a
  method takes or leaves the top card later in the visit, its box changes
  shape, and its scene stops drawing at the still's size and draws at its own.
- **Words.** Only Generate's labelled button holds a word, and only in the
  roomier boxes. Those boxes are captured once per language; a language
  without its picture gets no stills. Arabic (right to left) gets none.
- **The hold.** With stills, `create-previews` releases when every still has
  decoded or failed (a failed still leaves its card on today's tint), with
  the same `FIRST_VIEW_WAIT_MS` cap. Mark: `create:stills:ready`.
- **After the lift.** The scenes load one at a time in board order with a
  yield between them, and at once when their turn comes: the boxes' usual
  wait for an idle moment (up to 2.4 s) would be spent on every card, since
  the scenes already playing leave none. A press on a card pauses them, a tap keeps them paused
  until the board opens again. A scene replaces its still at once (no fade).
  The reveal and the turns keep their code paths.
- **Same picture.** No scene picks its first picture at random (demo
  sequence, first Matrix page, fixed choices), so nothing needed pinning.
- **Staleness.** The capture writes a hash of the scene sources into the
  manifest; `tests/unit/create/method-preview-stills.test.ts` fails when
  they change without a new capture. The scene contract says so.
- **The capture photographs only the scenes.** Everything else on the page
  is hidden (the first try caught the background's stars) and each scene is
  drawn in a whole-pixel frame. The pictures are near-lossless WebP: plain
  WebP dulled the thin red and blue lines, which showed at the swap.
  Desktops are captured at one and at two device pixels per CSS pixel,
  because a thin line draws dimmer on a normal-density screen. The script stops if anything outside the
  scenes shows, or if the build it photographs already has stills.
- **Files.** `static/images/create-stills/*.webp` (served from the existing
  `/images/*` static rule, not in the offline precache; 30 phone and 10
  desktop references, 353 pictures, 2 MB in all, 29 to 59 KB for any one
  phone board), manifest
  `method-preview-stills.json` beside the scenes. Capture:
  `scripts/create-stills-d2.ps1 -Mode capture` on d2; swap check:
  `-Mode swap`.

## Results

d2, mid Android profile (4x processor slowdown), 2026-12-10, three runs each
way, alternating, d2 at about 14% load. Base is main at the branch point.

| Median                                             | Main   | Stills  |
| -------------------------------------------------- | ------ | ------- |
| Screen starts to lift                              | 7.68 s | 5.34 s  |
| Last live scene drawn                              | 7.65 s | 14.90 s |
| Tap on Assemble 0.3 s after the lift: pressed look | 70 ms  | 56 ms   |
| Tap on Assemble: entry starts                      | 156 ms | 32 ms   |

- **The swap.** On a window that equals a reference (360x800) no pixel
  differs by more than 8 of 255. On windows between references the stills
  are scaled a little, and 0 to 3.4% of a card's pixels, all on line edges,
  differ by more than 24.
- **A changed prop** keeps the scenes-only board and its hold.
- **The cost.** The cards hold still for longer: the first live scene arrives
  about 2.6 s after the lift and the last about 9.5 s after it.

## Not in scope

Browse's home (its box takes no still and does not change), the cards'
look, order and words, the opening screen itself, the "board viewed" event,
and any new first screen.
