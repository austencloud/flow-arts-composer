# Canonical Capability Index

Search this file with `rg` for the concept being changed; do not read it
wholesale. Each row names the behavior owner. Verify the path in current code
before relying on it. Add a row only for shared behavior or an intentional
keep-separate decision, not for every component.

Native Unreal character catalog and family-motion acceptance live in
`unreal/Shared/Tools/character-catalog.mjs` and `motion-contract.mjs`.
Searches: Unreal, Museum Game, Flow Fest, native performers, capture provenance,
shared runtime. The catalog evaluates scene-3d's production definitions; the
motion contract verifies exact rig/equipment/routine, timing, basis and source
provenance. Both games consume these helpers and the shared runtime at
`unreal/Shared/FlowArtsRuntime`. Its avatar, animation, equipment and footstep
components own native playback and synchronized prop motion. Museum maps its
authored sequence IDs to captures through the common capture/conversion tools. See
`unreal/Shared/README.md` for ownership, compatibility and migration order.

Theme canvas sizing lives in
`shared/background/shared/background-canvas-resolution.ts`. Searches: theme
preview, background resolution, enlarged fish, zoomed blossoms, canvas scale.
It extracts the existing `BackgroundHost` resolution adapter; both that host
and `ThemePreview` compose it. It mounts `@austencloud/backgrounds` at one canvas
pixel per CSS pixel, preserving the existing reduced-data cap. The package
still owns rendering, resize observation, quality, and transitions.

LOOP extension completion lives in
`packages/sequence-engine/src/loop/execution/complete-loop-extension.ts`.
Searches: extend sequence, LOOP execution, seed admission, orientation closure,
minimal loop, quartered. `completeLOOPExtension` owns immutable seed validation,
structural execution, closure, and derived-pass reduction;
`isLegacyLOOPSeedValid` supplies the app's placement admission rule. App and MCP
adapters preserve their presentation fields and recover letters. Explicit
generation specs and QR recipe expansion retain their engine structural path;
they must not inherit extension-only reduction or legacy translation. See
`docs/architecture/loop-execution.md` for the compatibility contract.

Isolation pose teaching extends `/test/grip-lab` and `ContactIsolationPerformer`.
Searches: negative space, isolation keyframe, pose handle, torso turn, elbow
route, tip drift. `shared/3d/performers/isolation-keyframes.ts` owns the cyclic
smoothstep sampling extracted from the negative-space reach page; that page
and `routes/test/grip-lab/isolation-teaching.ts` both consume it. The latter
owns bounded teaching channels and URL serialization. `PoseHandles` composes
Three.js `TransformControls` with semantic proxy objects, never animated bones.
Its native lifecycle bypasses the extras wrapper: that wrapper's reactive
attach/change feedback detached a handle mid-drag and froze pose editing.
Only native `objectChange` events author poses; raycasting and gizmos remain
owned by Three.js. `AuthoredContactPose` in the scene-3d patch
extends the existing strict contact animator with opt-in body inputs.
Relaxed staff holding extends those same authored inputs with grip amount and
shaft angle. `FingerAnimator` owns thumb/index contact and relaxed free fingers;
`AvatarAnimator` owns the matching hand frame and socket. Grip Lab's existing
pose channels, interpolation, URL state, and editor own the transition timing.
Grip Lab's right-hand palm roll is an anticipatory phase path: it starts at
South, faces stage left at North, stays there through NW, then returns by West.
It is separate from finger relaxation because half-rolling the wrist at NW
pulls the hand off the shaft.
Searches: pinch grip, relaxed grip, North wrist, finger contact, grip transition.
Legacy pose links retain their closed grip until explicitly edited.
The production `collision/stance-yaw-track.ts` remains the automatic anticipatory
stance owner; it does not author these user-taught poses. This lab intentionally
eases to rest at each taught pose instead of choosing anticipation itself.

Moving the body off the point its staffs isolate around lives in
`src/lib/shared/3d/collision/body-clearance.ts` (`buildBodyClearanceTrack`,
`sampleBodyClearanceTrack`). Searches: body clearance, body offset, chest
clears the isolation point, hip shift, step off the staffs.
`resolvePerformerContact` owns the opt-in (`clearBody`) beside hard-beat
displacement, and the scene-3d `AvatarAnimator` applies it (`setBodyOffset`,
planted feet). It moves the body, never the staff or the grid; see step 5 of
`docs/architecture/performer-grid-styles.md`.

Grip Lab's `KeyframeTimeline.svelte` presents these whole-pose keys at their
actual phase and plots the same shared lean sampler. It extends the existing
`contact-inspection-state.svelte.ts` owner for add, delete, retime, undo/redo,
and previous/next keyframe selection;
it does not own another animation clock. Searches: timeline, keyframe,
ScrubbableNumber, unified playback. `UnifiedTimeline` owns sequence playback,
not authored pose timing; the lab retains its existing `TransportControls`
and composes `PanelButton` and `ScrubbableNumber` for keyframe actions and
retiming. Closely spaced markers use separate rows so each remains selectable.
Grip Lab shortcuts compose `KeyboardShortcutManager`, `ShortcutRegistry`,
`registerEditHistoryShortcuts`, and `EditHistoryShortcutBridge`. Searches:
hotkeys, keyboard deletion, redo, editable focus. The test route has no app
shortcut coordinator, so `GripLabShortcuts.svelte` owns a page-lifetime registry
and disposes it on navigation. `grip-lab-shortcuts.ts` supplies lab actions and
reuses shared editable/widget/layer target guards. Help uses the same binding
definitions with the shared `Drawer` and `KeyboardKeyDisplay` primitives.

Sequence sharing extends `shared/share/components/PostShareSheet.svelte`.
Read `docs/architecture/sharing-export-experience.md` for the retained research,
entry-context decisions, browser constraints, and acceptance checks.
Searches: share, download, export, send to a friend, transfer to phone, caption.
The compact menu offers Copy link, an inbox attachment, and one file path.
Download and external file sharing use the same preview and prepared file;
they must not become competing setup flows. Both the menu's Download and an
Export shortcut open file settings. Download video owns preparation and delivery;
opening settings does not render. Cancel clears pending delivery and restores
editable settings.
Copy progress and results stay
inside the Copy link action. `sequence-viewer/state/viewer-shell-share-state.svelte.ts`
owns the source session; the sheet composes existing card preview and viewer
export owners, then reuses `shared/share/services/post-handoff.ts` for delivery.
Download is explicit; sharing to another app is capability-based on desktop
and mobile. Transfer to phone explains that it uploads the prepared file.
Export shortcuts enter that same sheet. Live scene recording retains its stage
controls. Account connection and publishing use a separate explicitly entered,
developer-gated publishing view; they do not occupy ordinary download settings.
Do not add another renderer or delivery modal for a new sharing entry point.

Sidebar prop pairs compose `SelectedPropPreview.svelte` with
`PropCompositionPreview.svelte`. Searches: prop button, paired composition,
fan appearance, primary prop colors. `prop-look.ts` owns build artwork and
`prop-composition-recipes.ts` owns placement; the Prop Button Lab tunes those
same recipes. Navigation reads the existing app settings for both hands,
chirality and colors. Drawer activation, haptics and navigation geometry keep
their existing owners.

Prop selection and appearance use
`shared/settings/components/tabs/prop-type/PropGrid.svelte` for the gallery,
family drill-down, Back/Escape navigation, and animated decision screens.
`BentoPropGrid.svelte` connects that presentation to account settings;
`PropSelectionSheet.svelte` provides the bounded Change Prop drawer.
Searches: prop variants, Change Prop, fan styles, triangle grip.
`shared/pictograph/prop/components/PropPairPicker.svelte` is the one left and
right prop choice; `PropPairDialog.svelte` and the viewer's dots menu host it.
`shared/browse/components/PropViewingPanel.svelte` is the my props or as saved
choice, hosted by the dots menu and `PropViewingControl.svelte`. Searches: viewing
props, as saved, change my props, show this sequence with.
Each prop has one look, its notation artwork. Austen removed the Version 1 /
Version 2 prop versions on 2026-10-27; do not add a second look back. Saved
settings, tunnels and Post Studio drafts that still carry `propArtwork` or
`propLook` load and ignore it. The triangle grip (`AppSettings.triangleGrip`)
goes from `PropSvgLoader` through `triangleGrip` on the prepare, cell and
export options. `renderedTriangleGrip` keys it only when a triangle is drawn
with the side grip. Printed and scanned cards stay notation artwork: the deck
profile and the scan card's cloud cells omit the grip, as they omit the fan
build (decided 2026-09-27).
`FanStyleOptionsCore.svelte` composes the existing
`FanAppearancePicker.svelte` for fan builds and covers. The effect tuner and
viewer reuse this gallery; `ScenePropPicker.svelte` adds scene-specific finish
controls. Extend these owners instead of appending another appearance picker
or creating a separate variant catalogue.

Hand identity colors reuse `packages/render-composition/src/hand-colors.ts` for
cross-runtime normalization and `mandala-palette.ts` for overlap blending.
`viewer-custom-colors.ts` retains the app-facing compatibility API. Searches: primary prop colors,
hand-color key, mandala overlap, start-placement legend. `packages/render-core`
owns the hand key's geometry plus its shared Canvas painter and standalone SVG
serialization (`calculateHandColorKeyLayout`, `drawHandColorKey`, and
`renderHandColorKeySvg`); callers supply their resolved colors and canvas context.
The user toggle is the
`handColorKey` glyph in `VisibilityStateManager` (export panel `Hand key` chip),
carried as `showHandColorKey` through `PreviewCellRenderOptions`,
`LayerRenderOptions` and `visibilityOverrides`. `PictographRenderer`
draws it in the live DOM (viewer start cell), `LayerCompositor` draws it into
the rasterized step-0 cell for card fronts, exports and thumbnails through
`drawHandColorKey`, and the MCP `StandaloneRenderer` draws it for
`generate_pictograph` and the sequence image start cell, so every surface
bakes in the same key.
The prop timing-and-direction glyph (`propTndGlyph` visibility key, `showPropTnD` render flag, `Prop TnD` chip, default off) reuses the same element art as the hand glyph but sits in the top-right slot. `derivePropElementalTypeForStep` in `shape-matrix/domain/prop-relationship.ts` classifies one step's props (null for a start position, float, or unequal turn rates) by delegating the bearings, the phase rule and the timing bands to the engine's `classifyPropRelationship` in `packages/sequence-engine/src/generation/prop-relationship.ts`, so the generator's prop constraint and every glyph agree; `getElementalGlyphBox` in `elemental-glyph-layout.ts` owns the slot geometry; `ElementalGlyph` (`corner="top-right"`) draws it in the DOM, `drawPropElementalGlyph` in `canvas-2d-glyph-renderer.ts` draws it for card fronts and exports, and the MCP `StandaloneRenderer` draws it through `renderPropTnDGlyph` under the `showPropTnD` option. The 2D animation canvas draws it in `GlyphOverlay` behind the animation engine's own `propElementalGlyph` setting ("Prop TnD" in both animation display panels).

Timing and direction as a generator setting lives on the Generate bento's TnD card. `shared/create/domain/hand-relationship.ts` owns the vocabulary (`TnDSelection` is `"free"` or a `VtgMode`, `describeTnDSelection`, `handModeToEngine`, `propModeToEngine`); `features/choreo-card/components/TnDModeGrid.svelte` is the one 3x2 mode picker (the Fuse picker wraps it); `features/create/generate/components/cards/TnDPanel.svelte` and `TnDCard.svelte` are the workspace and the card; `tndLoopCompatibility` and `handModesBlockedByLoop` in `shared/create/services/loop-type-utils.ts` own the cross-disabling between a hand mode and a LOOP. Searches: hand relationship, prop relationship, TnD card, together same, quarter opposite, match turns. Do not add a second mode grid or a second compatibility table.

Joined grids in still pictographs (one grid per hand, side by side) live in
`packages/render-core/src/calculations/grid-join-layout.ts`. Searches:
conjoined, joined grids, GridJoin, two grids, grid join. `GridJoin` in
`@tka/tka-types` is the schema: `SequenceData.conjoined` joins a whole
sequence, and a sequence has exactly one join for every cell, the Start cell
included. Steps and the start placement carry no join of their own: changing
the join between two steps would make a hand jump, so any layout switch is left
to a future junction model. `gridJoinCellResolver` sets every card cell to the
sequence's join (one-grid cards pass through untouched, keeping their cache
keys; a stray per-cell join is stripped), `getGridJoinLayout` owns the merged and hidden points and the fit scale,
and `gridJoinPropNudges` parts two flat props on one line by their beta offset.
3D playback extends those owners through `shared/3d/services/grid-join-3d.ts`:
the sequence converter attaches the aligned join to every motion and start
configuration, and the interpolator and `Grid3D` use the same per-hand center
offset in the motion plane. `joined-grid-points-3d.ts` reuses the shared point
plan and tint in card units before drawing in meters. Contact radial movement
uses each hand's grid center; the shared viewer camera includes joined reach.
Both viewer renderers consume these authored prop states. Saved scene recipes
retain `sequenceGridJoin`; `/test/viewer-3d?join=e2` exercises the production
scene with visible grids (`renderer=worker` hides markers for worker review).
`PictographPreparer` prepares each hand alone on its grid,
`render/services/joined-grid-painter.ts` paints the points for
`Canvas2DDirectRenderer` and the `LayerCompositor` overlay, and
`image-composer.ts` and `choreo-card-render-engine.ts` give each card cell the
sequence's join. The MCP `StandaloneRenderer` draws joins too, and its picture tools take
a `conjoined` option. The live Svelte `PictographRenderer` draws joined grids
too (`joined-grid-markup.ts`), so a joined `ChoreoCard` keeps live cells.

The join is part of the sequence, never a viewer setting. In Create the Grid
group of Sequence Actions (the "Grid join" tile, `subView: "gridJoin"`) and
the step cells' right-click "Grid join" submenu change it through the
`GridJoinController` that `CreateModule` provides, which records an undoable
`SET_GRID_JOIN` edit. `GridJoinSection` is the one join picker. The viewer is
look-only: `SequenceViewerOrchestrator` clears the controller context, and old
`gj` or `an` links still open joined through its override. Two authoring
owners may lay a join of their own over a copy of the sequence, saved with
their scene or project rather than as a preference, each with the same
tri-state (undefined follows the sequence, null is one grid, a join is the
pair): a 3D performer (`3d/components/controls/PerformerGridPanel.svelte`
over `CharacterInstanceState.settings.gridJoin`) and a Studio arrangement
cell (`ArrangementCell.gridJoin`, resolved by
`media-composition/domain/arrangement-grid-join.ts` and applied once in
`arrangementCellSequence`; the cell's Grids panel in
`post-studio-plugin/ui/PostArrangementTool.svelte` edits it through
`setArrangementCellGridJoin`, one undo step). Both reuse `GridJoinSection`
in controlled mode. Do not add a third owner or a second picker.

The join slide is owned by `shared/grid-join/join-slide.svelte.ts`
(`followJoinSlide`) on top of `GridJoinTween` in `grid-join-tween.ts`. When
the same drawing's join changes, `PictographRenderer` glides each hand's
grid, props and arrows from the old layout to the new one over
`GRID_JOIN_TWEEN_MS` through `motionDuration`; a different drawing snaps, and
an interrupted slide restarts from the shown frame. Every live pictograph
(step cells, start tile, pickers, live card cells) gets it from the renderer.
Searches: join slide, grid join tween, re-join animation. Do not animate a
join anywhere else.

The in-place travel for sequence edits (rotate, mirror, flip, swap hands,
invert) is owned by `shared/pictograph/shared/state/pictograph-edit-motion.svelte.ts`
(`announcePictographEdit`, one shared clock) with paths from
`shared/pictograph/shared/services/pictograph-edit-travel.ts`;
`PictographContainer` joins it and plays the props through
`calculatePictographMotionPositions`. Searches: edit travel, transform
animation, rotate arc, mirror animation. Do not add per-cell position caches
or transform transitions to `PropSvg` or `ArrowSvg`.

The 2D animation draws the join its sequence carries, never a viewer
preference: `animation-engine/services/animation-grid-join.ts`
(`resolveAnimationGridJoin`) reads `conjoined` off the sequence data the
animation plays and lines it up with the grid drawn, so the animation, the
cards and every picture made from the sequence show the same pair of grids.
Layers overlaid on the sequence (the viewer's Tunnel copies, Studio's tunnel
hook, an arrangement cell's performers) share its join:
`FrameSystem.applyGridJoin` moves every layer's hands by the same per-hand
offsets as the base pair through `shiftLayerProps` (a pooled copy; the host's
layer objects are never written), trails and effects read the shifted tips,
and the motion sub-sampler shifts its layer samples to match
(`MotionPlanInput.gridJoinOffsets`). Do not null the join for layers
anywhere. The viewer's old Conjoined switch is gone; the viewer offers no
join, and below it only an arrangement cell's own join (above) changes what
is drawn. A link that carried the switch's choice still opens
joined: `sequence-viewer/services/viewer-url-slices/gj-slice.ts` turns a `gj`
payload into a join, and `legacyConjoinedOverride` turns the retired switch's
`an.visibility.gridLayout: "conjoined"` into east, one point, when the
sequence has no join of its own. `SequenceViewerOrchestrator` layers that
join over the saved sequence through `withSequenceGridJoin`
(`grid-join/sequence-grid-join.ts`) and re-captures it as seeded, so the
address bar stays stable, nothing is written to storage, and another sequence
arriving in the viewer starts from its own saved join.

A join saved on a sequence travels with it.
`foundation/domain/models/grid-join-token.ts` spells the sequence's join as text
(`e1`) for the content hashers and the public wire schema. `sequence-encoder.ts`
closes a link's header with `J<toward><steps>`; beats carry no join, and the
decoder skips the fourth beat segment an unreleased build once wrote. The
public projection and loaders, the arena repository and the short-code
payloads carry the sequence's join too. A sequence with no join writes nothing anywhere, so its
links, short codes, QR digests and hashes stay as they were; a joined sequence
mints its own. `create/services/grid-join-transforms.ts` turns the join with
the sequence transforms: mirror, flip and rotate (and the deck's
`rotateSequenceGeometry`) turn `toward` the way they move a hand location,
Swap Hands points it back because the blue grid takes red's place, and rewind
keeps it. A transform aimed at one hand leaves the grids, and the join, where
they are.

`ChoreoCard` resolves its palette once for cells and `CardGridLayout` mandalas.
Animation frame parameters carry the same hand pair independently of effect
styling, and `mandala-guide-painter.ts` derives overlap from its actual path
colors. New color-bearing annotations consume that resolved pair rather than
introducing baked blue/red or purple. Explicit artwork palettes retain their
existing override semantics.

Compact turn/ratio pickers reuse
`shared/shape-matrix/app/components/TurnNotationControls.svelte`. Searches:
turn notation, ratios picker, left turn, right turn. It composes the canonical
matrix turn labels and `ShapeMatrixValueScroller`; callers provide their turn
palette, colors, and selection callbacks.

Tunnel performer colors extend `sequence-viewer/tunnel/tunnel-prop-colors.ts`.
Searches: performer colors, shared hue, custom prop pair, layer colors.
`TunnelViewController` maps stable performer IDs to rendered stage order.
Textures, trails, LED sampling, prop-matched effects, and export consume that
resolved palette through `tunnelPerformerPair`. `TunnelColorSettings` composes
`LabeledColorPairPicker`, `SegmentedControl`, and `ScrubbableNumber` for editing.

Pair color editing is owned by `shared/ui/components/LabeledColorPairPicker.svelte`.
Searches: color picker, color pair, prop colors, swatch, preset, hex, eyedropper, hue.
Its saturation/hue surface is `svelte-awesome-color-picker` (MIT) rendered
inline through `color-picker/BareWrapper.svelte`; the swatch matrix is
generated by `scripts/generate-color-presets.mjs` into `shared/ui/color-presets.ts`.
Callers pass `onswap` for a one-call swap and may pass a `preview` snippet.
`ProfileColorPicker` reuses the presets for a single color.

Standalone 3D workspaces compose `shared/3d/components/Viewer3DFullscreen.svelte`,
which owns the scene canvas, adaptive `SceneControlWorkspace`, and shared
timeline/tempo controls. Local character generators extend its HUD and inspector
slots. `shared/3d/context/character-catalog-context.ts` supplies a reactive,
host-scoped catalog to the existing `PerformerCharacterPicker`; other hosts keep
the standard catalog. Searches: scene workspace, environment picker, performer
selection, BPM, generated characters. Sequence selection remains with
`shared/components/sequence-picker/SequencePickerModal.svelte`.

Static placement transforms reuse `PictographContainer`'s `motionStartData`,
`motionStep`, and `motionProgress` seam. `pictograph-motion-positioner` maps the
2D animator's paths onto exact prepared start/end poses; `prop-placement-view-model`
builds paired arc/linear transitions, and `createPropPlacementMotionState` owns
the readiness-gated clock. Construct's arrival and placement editor keep their
existing consumers. Searches: static pictograph animation, mirror, flip, swap,
rotation, arrival motion. Learn queues actions and shares one clock across its
three examples; it does not own another renderer or interpolation system.
For synchronized grid rotation, `PictographContainer.gridRotation` carries that
clock's cumulative angle through `PictographRenderer` to `GridSvg.rotationOverride`.
This opt-in bypasses the grid's independent mode-change animation and global
direction setting; other pictograph consumers retain their existing behavior.

Timing-and-direction route continuity composes the existing `HandMotionPlayer`,
`reparentToInspector` mounted-node action (also consumed by `ArtPane`), and
`navigationMorphs`/`runNamedRouteMorph` route driver. Searches: persistent player,
canvas handoff, reparent, shared element. The TnD `+layout.svelte` owns one player
and context state across the hub and articles; route slots move its host without
remounting it. `MarketingChrome` keeps one content key for this subtree only.

Playback continuity between the Sequence Viewer and Post Studio keeps one
mounted compact `UnifiedTimeline`, including its scrubber and play button.
Its `reparentToInspector` flight opts into `createLayoutMotion` with
`resize: "layout"`: the row changes width without scaling its controls. Other
surface flights retain transform scaling. Searches: playback continuity,
scrubber replacement, transport resizing.

A card growing into its workspace (the Generate bento's Customize, LOOP,
Setups and TnD cards) routes through `startMorph` from
`shared/transitions/results-morph.ts` with names stamped by
`claimedViewTransitionName`; the feature seam is
`features/create/generate/shared/services/generate-card-morph.ts` and the
host is `ExpandedCardStage.svelte`. Searches: card morph, expand card, grow
card, bento expand, settings panel morph. Do not FLIP a card into a panel by
hand; claim the name on both ends and wrap the state change.

The effects roster changing arrangement when an effect is turned on or off
(two wide picture tiles per row to four small ones, or a name list to an icon
grid) also routes through `startMorph`. `EffectsPanel.svelte` (`morphRoster`)
wraps the change and `EffectSelector.svelte` claims a name for each tile's
box, picture, icon and name only while it runs. This is a view transition
rather than `createLayoutMotion` because the tiles halve in width: a scale
flight would squash their names, and a layout flight cannot resize the grid's
auto rows. Searches: effect roster, effect catalog, effects on off, tile
morph.

The chosen Construct start placement flying from the start picker into the
workspace start cell also routes through `startMorph`; the seam is
`features/create/construct/start-placement-picker/services/start-placement-morph.ts`.
The name moves in two phases (the tapped card before the old capture, the
start cell inside the update), and the flight is re-keyed as translate plus
scale so the option picker's mount doesn't stall it mid-air. Layouts that size
themselves from a ResizeObserver read `isStartPlacementMorphCapturing()` and
measure synchronously, since no observer fires while the update is pending.
A workspace outside Create, such as the /composer Construct demo, joins by
marking its grid's host `data-start-morph-landing` and passing
`morphIntoWorkspace` to the picker.
The second half of that beat is `emanate` (`shared/transitions/emanate.ts`):
when the option sheet first paints, the bar and section headers `flyFade` in
and every card fades up while gliding outward from the landed start cell,
nearest first, finished about 610 ms after the sheet's first paint. The origin
comes from `findLandedStartCell()` in the morph seam, and
`OptionPickerContent.svelte` provides the `optionSheetOpening` context
(`option-picker/context/option-sheet-opening-context.ts`) so cards mounting
after that window take the plain `arrive`. Opacity and transform only.
Searches: start placement morph, start card flight, start position into
workspace, option sheet arrival, emanate, options ripple from start.

A tap on the Create board into a method is `createEntryChoreography`
(`features/create/shared/services/create-entry-choreography.ts`): the other cards
file into their drawers, the sidebar icon on a desktop or the bottom pill
elsewhere (`filingTiming`), and each drawer nods as they go in; the tapped
card's name files into its own drawer while the card shrinks. The gate opens as
soon as the pieces are laid out (`piecesReady`, `isEntryLayerLaidOut`), with no
fixed wait. The card condenses onto a miniature of the workspace's own pieces
inside it (`CreateEntryFlight.svelte`, `miniatureOf`), and the real pieces and
the rest of the layer fly out in one wave (`splitTiming`, `playEmanate`), each
at its turn in the method's order. All six methods play it; each has a
`Landing` in `LANDINGS`: its pieces, its order (`nearestFirst` by default), its
spread and an optional signature (Shape's diagonal ripple, Assemble's rings).
Off-screen elements stay out of the wave. A workspace with nothing to land on
crossfades after the filing, and reduced motion keeps the plain crossfade.
Spec: `docs/superpowers/specs/2026-11-07-create-entry-one-motion-design.md`.
A motion that is itself waiting for something to load holds deferred work with
`holdDeferredWorkForMotion({ neededWorkRuns: true })`, and work a screen may wait
on passes `whenMotionSettled({ needed: true })`.
`scripts/record-create-entry.mjs` records one press frame by frame.
Searches: create entry, front door transition, method card flight, board to
workspace, generate entry, tap into method, entry choreography, cards file into
drawer, sidebar nod, method landing.

Create's Play holds the stage with a poster while the player mounts:
`PlaybackPoster` in
`features/create/shared/workspace-panel/components/playback-poster.ts`, driven
by `CreationWorkspaceArea.svelte`. A copy of the grid's already drawn start
picture flies from its cell to the canvas's place (`playerCanvasBox`, which
mirrors `.playback-layout` in `WorkspacePlayback.svelte`) while the grid steps
back. The host holds `DualSourceCrossfade` on neither source until the poster
has landed, so the player's controls arrive around the landed picture and the
poster then dissolves into the canvas: the picture becomes the player instead
of settling onto one already there. Stop before the dissolve ends sends it
back to its cell. The poster is Play's only. Stop after the player has been
on screen is owned by `PlaybackReturn` in `playback-return.ts` beside it: the
player as a whole shrinks until its canvas square fits the step grid's visible
box, while the grid comes in from the canvas's size around it, both scaling by
the same ratio about one travelling centre (`returnTransforms`). It starts in
the same update that ends playback and holds no fill, so the crossfade's own
end state shows when it ends. It falls back to the plain fade under reduced
motion, in theater mode, when either source, the canvas or the grid surface is
missing or has no size, or when the shrink ratio is outside (0, 1.5]. A new
Play finishes it before the poster measures. Both are Web Animations on
transform and opacity with `DURATION` and the motion.ts easings, not a view transition, because the poster must
stay up for an unbounded load without freezing input. Theater mode is left
out. Searches: play blank stage, player first frame, playback placeholder,
start picture poster, canvas not ready, stop return, player shrinks into grid.

The controls around a piece of work step aside and come back through
`controlArrive` and `controlLeave` (`shared/transitions/control-presence.ts`).
A family reads as one movement: leaving is quick and starts at the press, each
control dropping toward its home edge; arriving waits until the panel carrying
the control has nearly landed, then runs as a short wave outward from the primary
control. Both directions walk one path, so a reversal turns the same controls
around without a jump. Consumers pass `|global` so a parent block toggling still
plays them, with `animate` to stay silent on a lazy mount, and a `lead` from one
shared landing clock so the top row and the bottom bar arrive together
(`StandardWorkspaceLayout.svelte`, `ButtonPanel.svelte`,
`CreationWorkspaceArea.svelte`). Searched: presence, flyFade, stagger, arrive,
emanate. Closest matches: `flyFade` and `arrive`/`leave` have no edge travel,
lead or reversal continuity, and `emanate` is a one-way sheet. Decision: create.
Searches: button presence, buttons appear and disappear, control wave, bottom
bar arriving, controls step aside, mode change buttons.

Shared-surface stacking extends `reparentToInspector`: control flights use the
controls layer and may wait for the canvas to dock, using viewer-local
`canvasMoving` rather than the aggregate moving flag. Canvas raster sizing
remains owned by `CanvasResizer`; it measures untransformed layout pixels, not
the flight's painted rectangle. Searches: blurry canvas, backing-store density,
scrubber occlusion, flight stacking.

Sequence Viewer ↔ Post Studio surface continuity uses the same
`reparentToInspector` action with `createLayoutMotion`. Viewer-local
`createViewerStudioSurfaces` owns the canvas/inspector/Card/transport loan and composition-clock
handoff; Studio slots request the mounted surfaces through its optional context.
Standalone Studio and additional simultaneous animation slots retain their own
renderers. Desktop motion and Card settings stay in the shell's persistent layers;
`inspectorContent` remembers the selected Studio source kind across mode changes.
Card-to-Studio switches fade between different settings or retain the same Card
settings, without reparenting their contents into an outgoing hidden layer.
The desktop inspector keeps its original outer track; compact Studio
uses destinations for the same surfaces. The canvas flight captures its visual
child before the transport changes allocation. Searches: Post Studio, persistent
canvas, shared inspector, shared Choreo Card, shared playback bar, live handoff.

Post Studio's editor keeps a post as a `PostProject`, defined in
`core/project/schema.ts` of `@austencloud/video-editor` (tka's own kinds and
fields are in `shared/post-studio-plugin/`): a main track of clips and
cards laid end to end, overlay tracks drawn above it, and anchors that tie an
overlay to its clip. Searches: post editor, video timeline, clip, split, trim,
overlay track, layer, look, Tutorial preset, raw take. The package's `core/project/normalize.ts`
owns layout and runs after every edit. The package's `core/edit/project-edits.ts`
owns the generic pure edit operations, and tka's `domain/post-project-edits.ts`
the titles, opening tunnel and recovered-PIP edits only tka has;
`post-project-looks.ts` owns the dual, breakdown and
video-only looks plus the Tutorial preset. Looks are ordinary overlay items, so
each part stays movable. The package's `state/video-editor-state.svelte.ts`
(`createVideoEditorState`) owns selection, drag gestures and undo steps over
those operations, and tka's `state/post-editor-state.svelte.ts` wraps it with
the timing. The package's `store/history-storage.ts` keeps those steps in the
tab's sessionStorage so a reload restores them for the same save; tka's
`services/post-editor-history-store.ts` gives it tka's key and timing effect.
The package's `core/compile/compiler.ts` feeds the renderer, and `post-project-migration.ts` converts saved v1 act
plans. `timingVideoAt` in the package's `core/project/schema.ts` owns overlap clock selection: anchored
layers keep their own take while it covers them; unanchored layers follow the
incoming take. The compiler and effort timing summary share it. The timeline
UI is `share/components/post-studio/editor/timeline/`, and
its ruler is the shared `shared/timeline/TimeRuler.svelte`. Ctrl+Z and Ctrl+Y
reach the editor through `data-edit-history-shortcut-scope` and
`registerEditHistoryShortcuts`; do not bind them locally.

Local development manifest edits go through `replaceManifestFromDev` in
`state/post-editor-state.svelte.ts` for schema validation and normalization;
the package state it wraps commits them, so undo and persistence are the
package's. The dev-only
`server/post-project-dev-bridge.ts` queues exact-session replacements and
archives the previous snapshot; `services/post-project-dev-client.ts` polls
from the open editor. `domain/post-project-ops.ts` maps named CLI edits
(add-hook, hook-speed, appearance, trim, canvas...) onto the existing pure
edits. `scripts/post-project.mjs` is the local CLI. See
`docs/development/post-studio-manifest-bridge.md` for the command contract.

Feature videos, such as the 1.0 promo, are Post Studio projects kept as
folders on this computer, apart from any sequence's own post.
`domain/feature-video-url.ts` owns slugs and media URLs, and
`domain/feature-video.ts` the file format.
`server/feature-video-store.ts` owns the folders, revisions, history and
copies; `server/feature-video-media.ts` serves media with byte ranges; the
routes live under `src/routes/api/dev/feature-videos/`, guarded like every dev
route by `server/dev-loopback.ts`. In the browser,
`services/feature-video-client.ts` keeps an open feature video in step with
its folder through the editor's storage port, `services/post-editor-store.ts`,
and `features/post/state/post-module-state.svelte.ts` opens one with
`openFeature`. The CLI reaches them with `--feature`, and
`scripts/feature-video/media-import.mjs` probes and converts takes. When disk
and the editor disagree, disk wins and Undo brings back the editor's version.
Searches: feature video, promo video, project folder, media route, byte range,
revision, disk wins.

A feature video's music is one file under the whole post. In
`@austencloud/video-editor`, `core/music/post-music.ts` owns its schema,
`core/music/music-grid.ts` bars, beats and the times that name a bar, and
`core/music/audio-plan.ts` plans its sound with `planMusicAudio` for the export
and the preview alike, and `core/edit/music-edits.ts` owns its edits.
The package's `render/music-preview-sync.ts` and tka's `PostMusicPreview.svelte`
keep the preview's player and clock on the music; the timeline lane is
`timeline/PostTimelineMusicLane.svelte` and its panel `PostMusicTool.svelte`.
The CLI's music commands use `scripts/feature-video/music-import.mjs`,
`align-take.mjs`, `loudness.mjs` and `time-args.mjs`. Searches: music,
soundtrack, beat grid, bar, downbeat, align take, loudness, LUFS.

App recordings for a feature video come from `scripts/feature-video/capture.mjs`,
the one runner for them. It starts a private headless Chrome per recording
(`launchHeadlessChrome` in `scripts/lib/chrome-cdp.mjs`, events through
`cdp-event-buffer.mjs`),
`scripts/demo-capture/browser-director.mjs` owns the pointer and the screencast,
`scripts/demo-capture/encode-frames.py` owns the encode, and
`scripts/feature-video/capture-files.mjs` owns recording names. The project
changes only through `post-project.mjs link-capture`, which sends
`relink-take` (`relinkTake` in the package's `core/edit/project-edits.ts`) or
`add-take`.
Scripts read a feature video media URL with `featureMediaUrlParts` in
`align-take.mjs`. Do not add a second recorder; extend these.

A feature video's end card keeps its scan link as `qrUrl` on the card item
(tka's card extension in `shared/post-studio-plugin/item-kinds.ts`, with the
link rule in `shared/post-studio-plugin/card-qr.ts`); the canvas hands it to
the Choreo Card's own `qrUrl`, so the code opens that link for anyone, signed
in or not. Renders use the editor's own exporter: `post-project.mjs render`
queues a job on the dev
bridge (`server/post-project-dev-bridge.ts`), the editor's
`services/post-project-dev-client.ts` runs it, and
`services/feature-video-client.ts` sends the MP4 to
`server/feature-video-exports.ts`, which saves it in `exports/` under a name
from `domain/feature-video-export.ts`. `scripts/feature-video/render.mjs`
finds or opens the editor, `stills.mjs` writes stills and contact sheets, and
`render-check.mjs` checks a render end to end. Do not add a second renderer or
a server-side encode; extend these. Searches: render, export, exports folder,
end card, QR, scan link, stills, contact sheet.

Post Studio keyframes live on the item: `core/project/keyframes.ts` in
`@austencloud/video-editor` owns content time, sampling, the auto-key rule,
easing presets and every keyframe edit, and the compiler turns them into the
preset's `motion` and `regionKeyframes` tracks, which the package's
`render/frame-evaluator.ts` samples for the preview and the export alike.
Bezier easing goes through `cssCubicBezier` in `core/project/ease.ts`, a copy of
`shared/transitions/ws-ease.ts`. The editor's curve editor is
`share/components/post-studio/editor/PostCurveEditor.svelte`, and
`PostKeyframeControls.svelte` presents the previous, toggle and next keyframe
actions. Searches: keyframe, animate, easing curve, bezier, zoom over time,
auto-key, hold, overshoot. Painters that cache per size use `paintSizeBucket`
from `render/layer-painter.ts` in the package, so a box that grows does not re-render
every frame.

Post Studio's editor shows the preview, the timeline and one row of tools that
changes with the selection. `post-editor-tools.ts` owns the rows, each row's
default tool and which panel shows. In `share/components/post-studio/editor/`,
`PostToolRow.svelte` draws the row, `PostToolPanel.svelte` frames the one open
panel, `PostItemTool.svelte` holds the item tools, and `PostAddPanel.svelte`
adds items with the placement rules in `post-editor-add.ts`.
`PostEditorWorkspace.svelte` places them: on a phone the open panel takes the
row's place in a dock at the bottom; on a wide or short landscape editor it
sits beside the preview. A tool takes a `ValueSlider` for an amount, a
`SegmentedControl` for a pick and a `PanelButton` for an action. Searches: tool
row, toolbar, dock, bottom sheet, side panel, inspector, crop tool.

The editor's numbers are typed in a `TypeableValue`: a `ValueSlider`'s value,
the clocks, trim points, the beat grid's offset and the Position tool's X, Y,
width, height and turn. The small readings inside timeline buttons (a clip's speed,
a lane's zoom or opacity) stay labels, typed in their tool. A clip's speed
reads the same on its badge and in its tool (0.98×) through `formatPostSpeed`
in `builder/post-builder-format.ts`. Where an item
shows on the frame, for the preview's handles and the typed position alike, is
`editor/post-item-rect.ts`; `typeBox` in `editor/post-box-drag.ts` applies a
typed side. Searches: typed value, exact value, numeric entry, type a time,
speed badge, speed label.

While a box, the picture or a pinch moves, `PostEditorCanvas.svelte` shows a
rule-of-thirds grid and, on a 9:16 post, the part of a Reel that Instagram's
header, buttons and caption leave clear. `postSafeArea` in
`core/project/canvas.ts` of `@austencloud/video-editor` owns that area, from Meta's Reels
guide. `dragBox` in `editor/post-box-drag.ts` snaps a moved box to the frame's
centre and edges and to the safe area's sides. Searches: safe area, safe zone,
Reels overlay, thirds grid, snapping guides, drag guides.

A Post Studio clip's rounded corners, border and drop shadow are its `edge`
(`core/project/clip-edge.ts` in `@austencloud/video-editor`), compiled onto the
region and measured by the package's `render/region-edge-painter.ts`, so the export
canvas and the preview's CSS draw the same edge. Searches: rounded corners,
border, stroke, drop shadow, picture in picture, PiP frame.

A Post Studio preview video keeps a canvas copy of its picture over it, so a
browser that stops drawing the video's own layer (seen 2026-09-30: decoder
healthy, slot black) still shows footage. The editor's media layer uses
`PreviewVideoFrameRecovery` in
`render/preview-frame-recovery.ts` of `@austencloud/video-editor`, which also
primes and re-seeks the decoder. The timing screen uses `videoMirror` in the
package's `render/video-mirror.ts`, kept separate on purpose: it only
watches, because the timing session reads the video's play and pause events
as the creator's own. Searches: black video, blackout, retained frame, video
surface, video to canvas, frame copy.

A media element taken off the page keeps playing, and keeps its download open
until its source goes. Over HTTP/2 a few such paused downloads hold the
connection's shared receive window, so a later fetch gets its headers but never
its body (seen 2026-10-10: a remounted Studio stuck on "Opening project…").
`releaseMediaDownload` in `media-composition/services/media-download-release.ts`
pauses the element, removes its source and calls `load()`. Post Studio's media
layer, music preview and timing session call it when their element goes. The
older inline copies in `post-video-color-grade.ts` and
`SeamlessLoopVideo.svelte` move to it when next touched. Searches: release
download, stop video download, video teardown, removeAttribute src, HTTP/2
receive window, stalled fetch, pending request, Opening project.

A Post Studio clip opens out only over footage its take's file holds:
`trimItem` stops at the file's first and last frames, so a clip linked to a
pre-cut file has nothing to reveal. `replaceTakeMedia` in the
package's `core/edit/project-edits.ts` points a take at a longer copy of its video, such as the
whole recording the clip was cut from, and moves every clip's source points,
its keyframes and the take's timing (`shiftTakeTiming` in `take-timing.ts`) by
the offset, so the post plays the same and each edge can then be dragged out.
`docs/superpowers/specs/tutorial-videos-scripts/use-whole-recording.ts` applies
it to a saved post. Searches: whole recording, replace media, relink, pre-cut
clip, extend clip, trim won't extend, reveal hidden footage.

A whole item turns with its box's `turn` (`PostBox` in
`core/project/schema.ts` of `@austencloud/video-editor`): degrees clockwise about the box's
centre, edge and all, compiled onto the region's `turn` and keyed like the
rest of the box. `turnAboutCentre` in the package's `render/region-edge-painter.ts` turns the
export's drawing, whose shadow still drops straight down the frame. The
preview's turn handle, turned resizing, hit testing and handle cursors are
`turnBox`, `dragBox`, `boxContains` and `handleCursor` in
`editor/post-box-drag.ts`; the Position tool types the turn. A picture's own
turn inside its box is its framing's `rotation`, set on the crop screen.
Searches: turn, rotate, rotation handle, tilt, spin a clip.

Canvas rounded-rectangle paths use `traceRoundedRect` in
`render/rounded-rect.ts` of `@austencloud/video-editor`, which keeps the radius within
half of each side and falls back to arcs without `roundRect`. Searches: round
rect, rounded clip, pill path, corner radius. The choreo card's older
`roundRect` in `info-card-canvas-renderer.ts` and `roundRectPath` in
`card-back-bitmaps-percard.ts` predate it; move them to it rather than adding
another.

| Search vocabulary                                                                                                                   | Canonical owner                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| status bar, notch, top inset, safe area, fixed layer under the clock | `--safe-top` in `src/app.css` (with `--safe-bottom`, `--safe-left`, `--safe-right`): the phone's inset, 0 on the web and desktop. A fixed layer that reaches the top adds it inside `calc()` or `min()`; the `status-bar-clear` rule of `scripts/layout/scan.mjs` fails one that does not. Decision: reuse. |
| scene boot, scene switch, persistent worker renderer, poster handoff, shader warmup, GLB prefetch                                   | `shared/3d/worker-renderer/` owns the persistent production worker for all ten environments; `shared/3d/scene-boot/` owns legacy main-thread boot (Record Scene); `shared/3d/rendering/viewer-lighting-rig.ts` owns viewer lighting; environment worlds under `shared/3d/environments/worlds/` stay renderer-neutral with thin Svelte and worker adapters                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| bottom card, install card, guest note, non-modal prompt above the bottom bar, one-time invitation | `shared/components/BottomNoteCard.svelte`: the fixed, non-modal card that rises above the bottom bar (picture, title, close, body, Not now and a strong button; Escape closes only with focus inside; `<aside>`, never a dialog; sits below drawers at `--z-drawer` minus one; optional `announce` string read out politely on open; compact row under 480px tall; bottom-right corner when the desktop sidebar shows). Companions in the same folder: `bottom-note-day.ts` (one automatic bottom card per local day, `tka-bottom-note-day`; menu-opened cards ignore it) and `idle-wait.ts` (`waitForIdle`: offer after 4 s without `pointerdown` or `keydown`, retry when a modal or the sign-up sheet is up). Owners keep timing, copy and events: `InstallNudgeCard` (`shared/pwa/install-nudge-state.svelte.ts`) and `GuestNoteCard` (`shared/guest-note/guest-note-state.svelte.ts`), which take turns so one shows at a time. Searched: install card, nudge, toast, bottom sheet. Decision: create, lifted from `InstallNudgeCard` at its second use. |
| action icon, back arrow, close, delete bin, share icon, settings gear, icon picture, right-to-left arrow, RTL flip | `shared/ui/icons/action-icons.ts` maps each action (back, forward, close, delete, share, settings, adjust, more, add, edit, save, undo, redo and the rest) to one Font Awesome picture and marks the navigation ones that turn around under right to left; `ActionIcon.svelte` draws one by name, `actionIconClass()` gives the class string for components that take one, and `.icon-mirror-rtl` in `src/app.css` does the flip. Arrows that point in space (prop directions, camera views) stay hand-typed and never flip. Canon: visual-design-canon section 8, "One picture per action". Decision: create. |
| filter, chip, pill, toggle row, segmented selector                                                                                  | `FilterChipBase` for independent toggles; `SegmentedControl` for exactly-one selection; see `.claude/rules/chip-primitives.md`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| settings form, setting row, one setting per row, label beside a segmented control, every choice visible, settings box that lists its values | `shared/ui/components/ChoiceRow.svelte`: one setting as a row, its name and a `SegmentedControl` of every choice, with an optional hint that never moves the row and a crossfade when the set of choices changes (`swapKey`). Consumers: `GenerationStylePanel` (`arrangement="rows"`) and Fuse's settings for new paths (`FuseRecipeForm`). Where a form does not fit, the settings sit in `settings-drill/SettingsDrillPanel.svelte`, and `SettingsDrillRow`'s `facts` lists what each box holds. Decision: create (composes `SegmentedControl`). |
| context menu as picture tiles, menu entries as tiles, display switches as tiles, one tile style across sections                     | `shared/components/context-menu/MenuItemTileGrid.svelte`: renders `ContextMenuItem` entries as `.rt-chip` picture tiles (icon as picture, label under it, pressed from `checked`) in the shared `.rt-tile-grid` from `animation-panel/bento/rail-tile.css`, which owns tile columns (`--tile-grid-cols`), gap and picture size (`--tile-grid-art`, a registered length). `DisplayPanel hostSized` joins the same grid. Consumers: Settings → Display pictograph and card sections (`CardContentToggles`). Searched: tile grid, rt-chip, chip grid, display tiles, picture toggles. Decision: compose (sibling of MenuItemChipGrid; same list, tile presentation).                                                                                                                                       |
| context menu as chips, menu entries as toggle chips, display switches as chips on a phone, one chip row across sections             | `shared/components/context-menu/MenuItemChipRow.svelte`: renders `ContextMenuItem` entries (label, icon via `menu-item-icon.ts`, pressed from `checked`, action) as `FilterChipBase mode="toggle" size="sm"` chips in a wrapping row, centred or start-aligned (`align`), gap from `--chip-row-gap`. Consumers: Settings → Display's drill-down screens on small screens (pictograph section, `DisplayPanel chips`, `CardContentToggles compact` rows). Searched: chip row, chip grid, MenuItemChipGrid (retired in 15e25e5a95), filter chip toggles. Decision: compose (sibling of MenuItemTileGrid; same list, chip presentation).                                                                                                                                                                    |
| card content switches, word / steps / level / LOOP / start / reversals / hand key, info cell QR / mandala / both, card theme        | `shared/share/components/CardContentToggles.svelte`. Groups from `buildCardContentToggles` (`share/domain/card-content-toggles.ts`): Header (word, level, LOOP), Steps (step numbers, reversals), Start (show, hand key); `cardMarkMenuItems` gives them as menu entries. Info cells: one chooser from `buildInfoCellChooser` (QR / Mandala / Both / None; Both needs two info cells, QR an account), writing through `planInfoCellPick` in `info-cell-display.ts`. Consumers: Settings → Display card section, `ExportImagePanel`, `ChoreoCardContextMenuHost`, `ChoreoCard`'s fallback menu. Decision: extend.                                                                                                                                                                                        |
| link, hyperlink, text link, reading list, source list, external link, inline mention, next step, navigation pill                    | `shared/ui/components/LinkChip.svelte`: every text link is a pill (`size="inline"` inside a sentence); external links open a new tab and say so. Closest matches kept separate: `FilterChipBase` (buttons, no href), `EntityCard`-style record boxes. See `.claude/rules/no-text-links.md`. Decision: create.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| sentence per line, centred text, balanced wrap, stranded word, Guide intro, section break                                           | `routes/(public)/guide/_components/Sentences.svelte` (with `sentences.ts`): centred Guide text, one balanced sentence per line, split at render time for every locale; `lead`/`tail` snippets keep an inline label or link in its sentence. Decision: create.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| slider, range input, amount, labeled value                                                                                          | `shared/ui/components/ValueSlider.svelte` for a named amount with a visible track and its value in a box beside it that types an exact value; `ScrubbableNumber` for dense scrub-to-change numbers in desktop tools                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| typed value, type a number, number field, exact value, editable readout, press to type, time entry                                  | `shared/ui/components/TypeableValue.svelte` shows a reading in a box that opens a text field: Enter or leaving sets the value, Escape keeps the old one, text with no value stays open and marked; `shared/ui/typed-number.ts` reads what was typed (decimal comma, typographic minus, units), `parseClock` in Post Studio's `post-builder-format.ts` reads a time                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| crossfade, keyed swap, canvas handoff, animated height                                                                              | `src/lib/shared/transitions/motion.ts` (`Crossfade` from `@austencloud/motion`) for cheap keyed content; `shared/components/DualSourceCrossfade.svelte` for heavy or stateful sources (`clip={false}` preserves stage-owned overflow controls); see `.claude/rules/crossfade-primitive.md`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| path redraw, unwind, draw in along its length, erase a path, redraw one hand | The mandala guide's per-hand reveal: `handReveal` (`MandalaHandRevealMap`, `shared/mandala/domain/mandala-overlay-types.ts`) on `paintMandalaGuide` and `MandalaOverlayCanvas.renderFrame`, reaching the animator as `mandalaHandReveal`. Fuse drives it from `features/fuse/services/fuse-redraw-timeline.ts`. Decision: reuse. |
| card redraw, new sequence on a card, regenerate a card, cells snap to a new path, redraw wave | `shared/sequence-viewer/services/card-redraw-wave.ts` sets the timing: one start time per card, a band per cell (`waveBandAt`), and the old drawing leaving (`stepWaveOut`) beneath the new one rising (`stepCascade`). The live choreo card gets it from the render engine's `live.wave` stamp (`LiveCardPictograph`). A grid of self-preparing pictographs wraps each cell in `CardRedrawCell.svelte` (Fuse's path cards do). Unchanged cells stay still; reduced motion swaps at once. Decision: reuse. |
| prop glide, pose glide, one hand glides, prop jumps on a sequence swap | `shared/animation-engine/services/pose-glide.ts` (`PoseGlide`): `start` for both hands (a host keeping its `transitionKey`), `startHands` per hand with its own duration and delay (the `transitionHands` animator prop; the other hand's trail carries through). Decision: reuse. |
| button words fit, labels when they fit, pill row overlap, translated button labels, words or icons, label threshold | `features/create/shared/workspace-panel/shared/components/row-label-fit.ts`: `fitRowLabels` lays out a hidden worded copy of Create's bottom button row (`ButtonPanel`) in the same container and sets `labels-fit` only while no two controls in it come closer than 10 px and none leaves the row, in every language; `rowHasRoom` is the pure collision test. Replaces a fixed 640 px row width. Decision: create. |
| Shape Engine action row, Open Save Share Customize, cut words in long languages, two-row buttons | `packages/shape-engine/src/components/action-row-fit.ts`: `fitActionRow` lays the drill's action row out at each rung in turn (icons go, then side padding, then widths by content, then two rows of two, never on the phone tier) and keeps the first where every word sits whole in its button, in any language; `chooseActionRowRung` is the pure chooser. The app's `row-label-fit.ts` is out of the package's reach and keeps icons while dropping words, the opposite of this row. Decision: create. |
| pages instead of scrolling, pager, page through a band, next page, page count, overflow onto pages, no scroll | `shared/components/paged-region/PagedRegion.svelte`: shows a fixed-height region one page at a time with 44 px previous and next buttons and a page count (beside it or under it, `controls`), a sideways swipe, and a slide between pages (snaps under reduced motion). It cuts only between whole items (`[data-page-item]`, buttons, sliders, rows; a `[data-page-heading]` goes over with what it heads) and opens on the page holding the current choice (`aria-pressed`, `aria-selected`, `aria-checked`, `aria-current`). The arithmetic is pure in `paged-region.ts` (`pageStarts`, `pageOfOffset`, `pageWindowHeight`, `clampPage`). Consumer: the phone performer edit view (`PerformerHubDetail layout="band"`); a panel that knows its tiles (Character, Effects) takes a `pageHeight` and sizes them to whole pages. Searched: pager, pagination, carousel, swipe, `HorizontalSwipeContainer` (a sideways strip of whole panes, which the brief rules out), `scrollEdges`. Decision: create. |
| scroll fade, overflow fade, more to scroll, sideways scroller, rail edges, scroll arrows                                            | `shared/ui/scroll-edges.ts`: the `scrollEdges` action reports which ends of a sideways scroller hide content, so the row fades (and may offer an arrow) only toward what is out of view. Consumers: `EffectLookChips` (look chips) and `EffectQuickSwitch` (the player's effect row, which adds mouse-only paging arrows). Decision: extend (lifted from `EffectLookChips` at its second use).                                                                                                                                                                                                                                                                                                                                                                                                          |
| settings section header, section band, workspace panel section, icon tile heading                                                   | `shared/settings/components/SettingsSectionHeader.svelte`: icon tile, title, optional description and action for each section of a settings workspace panel (Account, Preferences); compact and wide tweaks follow the tab's size container                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| month navigation, section jump, destination fade                                                                                    | `shared/transitions/motion.ts` extends the existing motion owner with `createDestinationFade`: a 150ms opacity cue on mounted content, used by `BrowsePanel`; preserves cards, replaces interrupted fades, and observes reduced motion. Crossfade remains the owner for true content swaps.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| swipe to dismiss, drag to close, sheet drag, not a swipe region, data-swipe-block, tray inside a sheet                              | `SwipeToDismiss` from `@austencloud/drawer` is the one swipe-to-dismiss handler; every `Drawer` uses it and a tray or panel that needs its own swipe-down creates one directly (`ControlDock.svelte`). Content that owns its own drags marks an ancestor `data-swipe-block`; range inputs and `[role="slider"]` are skipped without a marker. A handler living inside a blocked region passes `ignoreSwipeBlock` so markers above it do not stop it, while markers inside it still do. A drag that starts inside a fixed-position floating layer, menu, listbox or popover between the press and the sheet's root is never the sheet's. Each gesture is decided once: nothing moves until it passes a slop (10 px, 24 px from a control, 4 px on the handle), then it is claimed only for a straight drag along the sheet's axis toward closing, else released for good. Fix gesture rules in the package (`E:/shared-packages/packages/drawer`), never in a second copy. |
| swipe release, fling, release velocity, settle after drag, drawer dismiss                                                           | `shared/transitions/motion.ts` `releaseSettle(velocity, distance)` gives the duration and easing that continue a release at the hand's speed, within the motion tokens and off under reduced motion; the app `Drawer` wrapper samples drag velocity and sets it as the sheet's inline transition when a swipe closes it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| layout motion, reflow, panel presence, reorder, FLIP, intrinsic modal height                                                        | `shared/transitions/motion.ts` (`createIntrinsicHeightMotion` through `BaseModal.animateSize` for content-sized dialogs; `createIntrinsicSizeMotion` with `dimension: "width", release: true` for a control whose label changes width, as in `LessonStageControls`), `shared/panels/PanelGroup.svelte` (`revealContent` lays a growing panel out once at its settled size and slides it in pixels; `holdMotion` keeps that slide still until one-off work such as a first draw lands; `compositorEdge` takes the end layout at once and moves the last panel and its `data-panel-flip` riders by transform through `shared/panels/compositor-travel.ts`, which adds an interrupting change beside the running travel on a second channel, as in Create's Play and Stop; `shared/panels/panel-motion.ts` lets per-resize measurers wait for the `panelsettle` event), `growFade` with `standardEasing` for content that must move in step with a panel slide, Svelte `animate:flip` with `flipDuration()`, and `shared/transitions/layout-flip.ts`; see `.claude/rules/no-layout-shift.md` |
| step grid, pictograph preview swap, visual slot identity, difficulty and LOOP metadata                                              | `features/create/shared/workspace-panel/sequence-display/components/StepGrid.svelte` owns document-vs-slot identity; `SequenceMetadataRail.svelte` owns compact difficulty and LOOP indicators                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| arrival stage, picked option preview, hold to preview, full-screen arrival                                                          | `features/create/shared/workspace-panel/sequence-display/components/PictographArrivalStage.svelte` plays a picked or held step and lands it in its cell; on phone Construct, `../domain/pictograph-arrival-presentation.ts` moves it to a full-screen overlay that any tap sends to the cell                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| marked steps on one page, steps that close, filtered option list, page over the step list                                           | `features/create/construct/option-picker/components/OptionMarkedPage.svelte` stands every step a tab has marked (`option-mark-context.ts`) together over the option list while `onlyMarked` is true. `services/marked-page-layout.ts` fits the largest tiles the space allows, and `services/marked-page-homes.ts` finds the tiles in the list. Composes `createLayoutMotion`, `OptionCard` and `PanelButton`. Consumer: the LOOP tab's Make. Decision: create, because the list's own layouts split the steps by type. |
| Choreo Card image export, MCP sequence image, renderer profile, packaged glyph assets                                               | `packages/render-composition/src/sequence-card-pipeline.ts` owns card composition and `COMPOSER_CARD_EXPORT_PROFILE_V1`. Composer and both MCP adapters consume that profile. `static/images/letters_trimmed/` owns TKA glyph artwork; `mcp-server-pkg/scripts/sync-card-assets.mjs` generates the publishable package copy during builds. Extend these owners instead of copying layout logic, defaults, or glyph files.                                                                                                                                                                                                                                                                                                                                                                               |
| BPM, tempo, tap tempo, speed preset                                                                                                 | `shared/animation-engine/domain/tempo-behavior.ts` and `shared/animation-engine/domain/constants/timing.ts`; presentations are `BpmChips.svelte` and `TempoControl.svelte`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| poi speed, real speed, string speed, poi length, how fast a flower spins, slowest swing, string goes slack, swing clock, hand path, flower to hand path, two hands one round | `packages/shape-domain/src/poi/`: the poi layer both the QfT notation page and the Shape Engine can use. `poi-flower-bridge.ts` turns a Shape Engine flower into a hand path (`flowerToTrajectory`); `poi-trajectory.ts` is the path itself; `poi-string-swing.ts` times it by what a string alone allows (`slowestStringSwing`, `stringSwingFor`, `DEFAULT_POI_LENGTH`, `GRAVITY`); `poi-real-pace.ts` gives a pair of hands its shared round (`realPace`, `createRoundClock`); `poi-swing-clock.ts` times pendulums; `poi-hand-relation.ts` sets the second hand from a VTG mode. Framework-free (the package's dependency test). `shared/poi/poi-hand-track.ts` takes its gravity and default length from here. Moved from `shared/notation/qft/` 2026-11-24 at Austen's pick ("A, shared poi layer"). Decision: extend. |
| hold to repeat, press and hold, auto-repeat, stepper plus/minus, accelerating step                                                  | `shared/ui/hold-repeat.ts`: the `holdRepeat` action steps once on press, repeats after 500 ms, and takes a larger step after 2 s; a keyboard click steps once and the click after a pointer release is swallowed. Consumers: `TempoControl` (5, then 10), `BpmChips` (1, then 5) and Construct's `DurationControl` (0.1 then 0.5; the coarse pair stays at 0.5). Single-fire long-press menus (`ChoreoCard`, `InboxNavButton`) are a different interaction and stay separate. Decision: create, extracted from `TempoControl`.                                                                                                                                                                                                                                                                                                                                                      |
| keyboard open, on-screen keyboard, keyboard frame, form above the keys, input mode                                                  | `shared/mobile/utils/keyboard-open-frame.ts`: `computeKeyboardOpenFrame()` says when a focused form collapses to its fields and one main action above the keys (focus or a submit in flight, plus a keyboard: a touch device on iOS, a keyboard height above zero elsewhere). Height comes only from `keyboard-inset.svelte.ts`. Consumers: `QuickFeedbackPanel`, `SignInContent`, `ProfileTab` (personal-details editors). Decision: extend, promoted from feedback.                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| sideways phone, phone held sideways, short wide viewport, landscape cover screen, theater breakpoint, media query                   | `shared/ui/sideways-viewport.ts`: `SIDEWAYS_VIEWPORT_QUERY` (`(max-height: 480px) and (min-width: 700px)`) and the lazily built reactive `isSidewaysViewport()` (Svelte `MediaQuery`, false during SSR). Consumers: Create theater mode (`workspace-theater.ts`), Browse's side column, the guide's `watchSidewaysScreen` callback, and the sequence viewer's three-column layout (`viewer-shell-layout-state.svelte.ts` `sideways`). Stylesheets repeat the string literally. `layout.isLandscape` from the device detector is a different, wider signal. Decision: create, extracted on the fourth consumer.                                                                                                                                                                                          |
| BPM detection, song tempo, beat times, suggest BPM                                                                                  | `shared/audio/bpm-analyzer.ts`: `analyzeAudioBpm` estimates a song's tempo from its sound and `generateStepTimestamps` spaces beats at a tempo; Compose's timeline and the Post Studio music panel's Suggest BPM use it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| effect preview, preset lab, continuous demo                                                                                         | `InfiniteSequenceGenerator` and `isEffectPreviewLoop`; see `.claude/rules/sequence-generation.md`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| sequence transform, mirror, flip, invert, rotate, reset                                                                             | `shared/create/services/sequence-transformer.ts`; action tiles use `shared/create/components/SequenceTransformActions.svelte`; `singleSection` with `mobileColumns` (3, 4 or 8) shows every tile as one grid where two headed sections would leave part-empty rows (Fuse's edit screen) |
| contact juggling, contact ball, palm grid                                                                                           | `shared/3d/domain/prop-motion-discipline.ts` routes disciplines; contact state and poses belong to `features/contact-lab`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| performance video, collaborative video, upload, step map                                                                            | `shared/video-collaboration/state/sequence-videos-store.svelte.ts` owns the list; performance workspace state owns selection and mode                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 3D prop picker, prop family, prop build, finish, bare hands                                                                         | `shared/3d/components/controls/ScenePropPicker.svelte`, `shared/3d/domain/scene-prop-catalog.ts`, and `propFinishState`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| artifact revision, immutable subject, content digest                                                                                | `shared/artifact-revisions/domain/artifact-revision.ts`; tunnel and sequence persistence use their domain revision owners                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| nested motion, coordinate node, carrier track, world trajectory, arbitrary Mandala layers                                           | `shared/motion-composition/` owns recursive sampling and clock mapping; `shared/mandala/` owns trajectory baking, projection, layer adaptation, timed reveal and SVG export. `TrajectoryMandala.svelte` presents the stationary canvas.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| autocomplete, typeahead, async suggestion, combobox                                                                                 | `shared/ui/components/AsyncSuggestionCombobox.svelte`; callers supply search and row presentation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| translated emphasis, bold or italic in a translation, line break in a translation, markup or rich text in an i18n message           | `shared/i18n/message-markup.ts` reads `<strong>`, `<em>`, and `<br>` in a translated value and `shared/i18n/MessageMarkup.svelte` renders them as real elements without `{@html}`, so each locale wraps its own words; other tags stay literal text. Parents style the elements with `:global(strong)` and `:global(em)`. Closest matches kept separate: `ChangelogRichText` (changelog links and icons), `SanitizedHtml` (DOMPurify with `{@html}`), and split before/after keys, which cannot follow a translation's word order. Decision: create.                                                                                                                                                                                                                                                    |
| legacy tunnel, reopen saved tunnel, rebuild tunnel cast                                                                             | `features/tunnel-collection/domain/collected-tunnel-source.ts`; viewer and creator handoff owners consume it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| locomotion, exact steps, stops, turns, pivots, crossed stepping, foot IK, motion matching                                           | `shared/3d/locomotion/destination-walk-plan.ts`, `@austencloud/scene-3d` `LocomotionAnimator` and `FootPlanter`, and `features/stage/locomotion/motion-matching/`; see `.claude/rules/locomotion.md`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| run, sprint, gait tier, acceleration, braking, air control                                                                          | `@austencloud/scene-3d` `LocomotionAnimator`, `packages/camera-3d/src/lib/ground-velocity.ts`, and `shared/3d/diagnostics/gait/gait-verdicts.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 3D performer select, drag, floor-tap placement, pick proxy, spatial undo                                                            | `shared/3d/components/performer-interaction/`; worker adapter delegates placement to the same pointer owner; arbitrary-object editing with `TransformControls` remains separate                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 3D performer body hit, hover over the body only, grab hand over the character, pose-following pick volume | `shared/3d/domain/performer-body-pick.ts`: fits capsules to each Character's own skinned mesh once (one per major bone, bind pose), writes the current-pose world segments, and ray-tests them. The mouse and pen path in `performer-pointer-interaction.svelte.ts` uses it for hover, press and drag; the worker sends the segments with each frame (`WorkerPerformerStage.getBodyPickFrames`). Closest matches: `PerformerPickProxy` (coarse, pose-blind; still the touch target and the fallback) and `visualHitFromCurrentRay` (exact but legacy renderer and press only). Decision: create. |
| natural-language Stage direction, cast-wide appearance assignment, formation transition                                             | `features/stage/domain/tika-director.ts` owns the action contract, `features/stage/services/tika-director-service.ts` owns planning and assignment, and `features/film-director/domain/resolve-directives.ts` owns reusable constrained assignment                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| alpha-tested foliage, coverage-preserving mipmaps                                                                                   | `shared/3d/rendering/alpha-coverage-mipmaps.ts` and `prepareCoveragePreservingAlphaMipmaps()`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| standing stance, stance width, base of support                                                                                      | `@austencloud/scene-3d/src/lib/services/leg-geometry.ts`; see `.claude/rules/locomotion.md`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| staff through body, staff clearance, torso or head intrusion, turned torso, body volume                                             | `tests/unit/3d/performer-body-mesh.ts` measures staffs against each rig's skinned mesh for the contact scoreboard. Nothing at runtime keeps a staff out of the body yet; per-hand side-on lanes were tried and dropped (`docs/architecture/performer-contact-review.md`). The package `CollisionDetector` spheres misplace the face; do not plan against them.                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| performer score clock, static start pose, beat 1 timing                                                                             | `shared/3d/domain/performer-score-clock.ts`: every score-time read for a live performer (torso turn, contact displacement) goes through it, so the static start pose holds where beat 1 starts.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| rAF loop, offscreen pause, viewport gate, visibility state, frame budget                                                            | `shared/render-gating/render-activity-gate.ts`; specialized boot and export owners may hold or externally drive that gate                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| canvas2d effect, emitter tips, custom effect surface                                                                                | `shared/effects/services/canvas2d-effect-host.ts`; the render registry owns normal in-loop dispatch                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Firestore reads, query bounds, indexes, egress                                                                                      | `.claude/rules/firestore-cost-discipline.md` and `firestore.indexes.json`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| environment map, image-based lighting, IBL, RoomEnvironment, PMREM, scene.environment, specular fill, flat PBR, metal renders black | `shared/3d/rendering/room-environment.ts` owns the prefiltered neutral room: `getRoomEnvironmentTexture(renderer)` builds three.js `RoomEnvironment` through one `PMREMGenerator` per renderer and caches the texture. Consumers set `scene.environment` and `scene.environmentIntensity` themselves and clear both on teardown (the bake-off route, and Ocean through `ocean-scene-appearance.ts`). The production performer viewer has no environment map today; adding one is a viewer decision with visual verification. HDRI or scene-specific environments are a different owner. Do not build a second PMREM cache.                                                                                                                                                                              |
| quiet sign-in, deferred auth, saved session probe, returning visitor, public or headerless page sign-in, settings sync              | `shared/auth/services/deferred-sign-in.ts`: `signInWhenIdle` checks browser storage for a saved session without loading Firebase, then starts `authState.initialize()` at idle, which attaches settings sync. `SiteHeader.svelte` and the headerless `/shape-engine` and `/sequence/[id]` routes use `hasSavedFirebaseUser`, which looks for the saved user record in localStorage (Safari and iOS) and in Firebase's IndexedDB database. Never test only whether that database exists: Safari and iOS never create it, and it stays for signed-out visitors. Embeds (`/embed/*`) stay device-only.                                                                                                                                                                                                     |
| device copy, local mirror, stale-while-revalidate, instant list, cached Firestore list                                              | `shared/foundation/services/local-mirror.ts` (`readMirror`, `writeMirror`, `removeMirror`) keeps a versioned `{ v, savedAt, data }` localStorage copy so a panel paints its last-seen Firestore list before any await and refreshes behind it. Each list keeps its own serializer: `features/library/services/collection-cache-mirror.ts` (Library collections), `features/create/generate/services/setups-cache-mirror.ts` (Generate setups). Per-account copies are dropped on sign-out in auth-state's `releaseUserScopedListeners`. `storage-manager.ts` stays the plain key/value helper.                                                                                                                                                                                                          |
| sign-up window on a page without the app shell, guest save limit, auth drawer host                                                  | `shared/auth/components/AuthModalHost.svelte` listens to `authDrawerState` and loads `AuthModal` only when something opens it. `MainApplication` hosts the window inside the app; mount the host on routes outside it (`/shape-engine`, `/embed/spinner` opened directly), never on a component the app also uses.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| framed by another site, cross-site iframe, partitioned storage, embed account actions                                               | `shared/foundation/utils/embedded-in-another-site.ts`: `isEmbeddedInAnotherSite()` is true only inside another origin's frame. The canvas and card menus leave the library save out there, and the spinner page leaves out its sign-up window, since storage in that frame never reaches our own site.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| page stage, section glide, fly-through, scroll between sections, one section at a time                                              | `src/routes/(public)/composer/_glide/`: `ComposerGlide.svelte` stages the /composer sections and `glide-plan.ts` holds the math, timed by `DURATION.scene`. Smaller or zoomed windows, touch screens, and reduced motion keep the plain page; see that route's `src/routes/(public)/composer/presentation-guardrails.md`. /about renders the same sections unstaged.                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| live preview in a choice card, card preview, preview stage, method preview, game preview, animated button card                      | Two consumers, no shared stage yet: Play's `features/learn/play/components/previews/` with `preview-map.ts` (shown by `GameCard`) and Create's `features/create/shared/components/method-previews/CreateMethodPreview.svelte`. Each draws a decorative stage with real renderers inside a button card and shows a finished picture under reduced motion. A third consumer extracts a shared stage from these two. Decision: compose; record the second use.                                                                                                                                                                                                                                                                                                                                             |
| take turns, one card at a time, round robin, spotlight, attract loop, board order, hover hold, preview turns                        | `features/create/shared/state/method-preview-turns.svelte.ts`: `createMethodPreviewTurns()` passes one turn around the cards in board order for two rounds, then rests; hover and keyboard focus hold a card. `previewMotionReduced()` reads both the system setting and the app's Reduce Motion setting. Hidden and off-screen pauses stay with `shared/render-gating/render-activity-gate.ts`. Closest match kept separate: `LiveSlots` (`features/creators/components/profile/stage/live-slots.svelte.ts`) grants concurrent live tiles by viewport distance. Decision: create.                                                                                                                                                                                                                      |
| Assemble prop artwork, builder prop, prop hop, hop length, Assemble grid props                                                      | `features/assemble-lab/services/builder-prop-art.ts`: `builderPropType()` and `loadBuilderPropArt()` give each hand the user's prop type, look, and hand color for Assemble's `InteractiveGrid` and the Create front door's Assemble preview. `BUILDER_HOP_MS` in `features/assemble-lab/services/svg-prop-animator.ts` is the one hop length both use. Decision: extend these owners.                                                                                                                                                                                                                                                                                                                                                                                                                  |
| boot screen, boot splash, app-loading, wait for the splash, after the app loads, boot hold, composed, first view whole              | `shared/application/services/boot-screen.ts`: `runAfterBootScreen()` runs a callback once the `#app-loading` boot screen starts to leave; `holdBootScreen(name)` / `releaseBootHold(name)` keep it up through app.html's `__tkaBootHold` registry, which dismisses at the `composed` milestone (ready and every hold released, capped 4 s after ready). Holders: `MainApplication` (`module-view`, released by `BootHoldRelease` in `ModuleRenderer`), `MainInterface` (`nav`), `CreateFrontDoor` (`create-previews`). Spec: 2026-10-15-boot-composed-reveal.md. Decision: extend.                                                                                                                                                                                                                      |

When no owner exists, record the search evidence and establish one owner. A
different style or smaller API is not a separate capability.

Choreo Card handoffs extend `ChoreoCard.svelte` (`onReady`: decoded cells, QR,
and completed cell entrances). Published scan links extend its existing
`choreo-card-qr-state.svelte.ts` (`qrUrl`) and `getUrlQRCodeGenerator`, rather
than minting account-owned short codes. Discovery: `onRenderProgress`,
`onRenderSettled`, `generateForUrl`, and `showQRCode`; lesson cards compose
these owners with `createLayoutMotion` and `DualSourceCrossfade`.

QR display reuses `shared/qr/services/qr-code-generator.ts` and extends
`qr-image-cache.ts` with `prepared-qr-cache.ts`: a successful preparation stores
the artwork and short link locally and in `prepared-qrs/{contentHash}.json`.
The key includes `encodeSequence`, canonical cell keys for both themes, and QR
URL/style options. A cache hit bypasses warming and short-code allocation;
only a completed strict warm can publish a cache entry. `warm-sequence-cells.ts`
owns canonical cell enumeration and probes shared cells before rendering.
Gallery thumbnail QR upgrades extend `ThumbnailRenderOrchestrator`: a signed-in
reader first sees the no-QR preview, then one background job prepares the exact
scan-ready QR. Guests only ask `ThumbnailRenderer.hasPreparedQR` for public
prepared artwork. A miss, lookup failure, or background preparation failure
keeps the preview.
Discovery: `generateForSequence`, `qr-image-cache`, `prepared-scan-card`,
`warmSequenceCells`, `pictograph-cloud-cache`. Decision: extend these owners;
do not introduce a second QR renderer or scan-asset preparation pipeline.

Sign-in reads that must not load Firebase go through
`shared/auth/loaded-auth.ts` (`loadedAuth.currentUser`) and
`shared/auth/state/loaded-auth-state.svelte.ts` (`loadedAuthState.isAdmin`,
`loadedAuthState.isAuthenticated`, `loadedAuthState.userId`). `firebase.ts`
and `auth-state.svelte.ts` remain the owners and register a reader when they
load; before that nobody can be signed in, so the answers are null and false.
Public pages import settings,
feature flags, the premium prop check, the sequence thumbnails and the Level 1
guide's admin gate, and importing either owner there put Firebase Auth and
Firestore on their first download. Firebase calls on those paths (QR short
codes, card catalogs, guide overrides, learning progress, thumbnail uploads,
and the shop's products, cart and waitlist) load it with `import()` that names
the Firebase modules directly, because the small-chunk merge in
`vite.config.ts` can fold a small wrapper module back into the page. A screen
that brings Firebase with it mounts through `LazyMount` on a public page, as
the Learn tab's Play, TIKA and Guide screens do on the public concept course.
A public page that shows a few community cards without a click reads them with
`PublicSequencesLoader.loadPreviewSequenceMetadata` (one REST query through
`public-sequence-index-rest-reader.ts`, no Firestore SDK) and passes
`shareRender={false}` to `ChoreoCardThumbnail`, because uploading a render signs
a signed-out visitor in anonymously; the /composer gallery does both.
Code that follows sign-in changes without loading Firebase itself waits with
`whenAuthLoaded` in `loaded-auth.ts`. `hasSavedFirebaseUser`
(`shared/auth/services/saved-firebase-user.ts`, re-exported by
`deferred-sign-in.ts`) imports nothing and tells whether a saved session could
sign anyone in; the card layout settings (`image-composition-state.svelte.ts`)
and the choreo card's QR (`ChoreoCard.svelte`) load the bootstrap only when it
does. `ChoreoCardThumbnail` loads auth and its menu actions when the context
menu opens, so a page that shows cards does not download Firebase with them.
The workspace step cells read `loadedAuthState.isAdmin`, and the mandala
"Save to Collection" action loads its store when chosen, for the same reason.
The shared 3D scene controls read `loadedAuthState` too, the per-user
collection repository (`firebase-collection-repository.ts`) loads Firestore with
its first call, and the performer sequence picker mounts through LazyMount.
`scripts/verify-public-firebase.mjs` checks the listed public pages in the
built chunk graph, `tests/unit/landing/home-first-visit-firebase.test.ts`
follows the home page's LazyMount components and first-visit `import()` calls
in source, and `tests/unit/composer/composer-gallery-firebase.test.ts` walks
the imports of every /composer Glide stop, the 3D scene included. Searches:
currentUser, signed-in user, isAdmin, isAuthenticated, whenAuthLoaded, saved
session, public page Firebase, first download, LazyMount. Decision: extend the two owners; code
a public page loads at startup uses these readers instead of importing either
owner.

A figure that builds itself (pause, change state, tween 0 to 1, in order)
uses `createBuildSequence` in `shared/transitions/build-sequence.ts`, with
`whenOnScreen` to start it once the figure is on screen and
`BUILD_BEAT_PAUSE_MS` between beats. Reduced motion jumps to the finished
picture. The Guide front-page hero (`HubHeroBuild.svelte`) and the Hand
Motions map (`shared/guide-topics/MotionMapFigure.svelte`) use it. Searches:
self-build, hero build, build sequence, staged reveal, beats. Decision:
created on the second use (2026-10-11).

`PropPlacementGrid` also carries one-hand figures: `hands="left"` keeps a
single blue hand (its placement state never asks for the right hand),
`showProps` hides the hands while a figure builds, `onReady` reports the first
draw, and `figureLayer` draws figure art in the grid's own square under the
touch targets. A `motionMove` with `path: "dash"` travels straight through the
center (the default is the pro arc), for `durationMs`. Searches: one hand,
single hand, motion map, dash travel, figure layer, arrow overlay. Decision:
extend the owner (2026-10-11).

In-place copy editing lives in `shared/copy-edit/`. Searches: contenteditable,
"Save changes", editText, guide-edit, inline edit, EditableText, live edit. A
page opts in by keeping its strings in a flat `copy.json` beside its
`+page.svelte`, reading them through `createPageCopy`, rendering each with
`CopyText` (`{0}` marks an island, such as a `LinkChip`, that stays in source)
and mounting `CopyEditBar` through `LazyMount` in dev. Saves go through
`/api/dev/copy`, which only rewrites an existing `copy.json` under `src/`.
Markup inside a string reuses `shared/i18n/message-markup.ts`. Closest match:
`guide/level-1/_data/guide-edit.svelte.ts`, which stays the print guide's editor
because its text lives in Svelte source and it copies values to the clipboard
for pasting back; the two may merge later. Decision: new owner (2026-11-03).

One live hero player carried across pages lives in
`shared/landing/services/resident-player.svelte.ts` (claim, release, park,
destroy), rendered once by `ResidentPlayerHost.svelte` in `MarketingChrome`, with
the shared show in `getResidentHeroAct()`. A hero opts in with `resident` on
`SequenceHeroDemo`; the homepage and the Composer page body do. Searches: hero
player, keep playing across pages, carried animator, remount, persistent player,
moveBefore, parked player. Closest match: the `/timing-and-direction` layout, which
keeps one selection across the pages under one route and so never has to move a
live player between stages. Decision: new owner (2026-11-06).

A homepage tile opening into its page lives in
`shared/transitions/tile-flight.svelte.ts`, with its styles under TILE FLIGHT in
`view-transitions.css`. A plain press on a tile or chip arms it; `navigationMorphs`
asks it, so only a press flies. The motion is a depth push: `.mkt-content` in
`MarketingChrome` is named `page-leaving` on the way out and `page-arriving` on the
way in, in both directions, so the two pages stay separate pictures. Home sinks back
as the page comes forward, and Back is the mirror. The tile itself carries no name.
Pages carry no name for it either; a page whose first screen draws late uses
`holdPageReady`, which the flight honours.
It also owns the header and logo stillness in the resident player's glide. Searches:
launchpad morph, tile morph, shared element, view-transition-name, route morph,
named route morph, page transition, startViewTransition. Closest match:
`named-route-morph-state.svelte.ts` and `navigation-morphs.ts`, which run named morphs
generally and which the flight extends rather than replaces. It replaced the
per-tile `launchpad-*` names, which stretched snapshots between mismatched boxes.
Decision: new owner (2026-11-06).

Deferred start-up work steps aside for a watched motion through
`holdDeferredWorkForMotion()` and `whenMotionSettled()` in
`src/lib/shared/foundation/utils/background-scheduling.ts`. Searches: idle
callback, warm-up, prefetch, stutter, first open, morph frames. A motion owner
takes the hold; warm-ups await settling and must never be awaited by the motion.

The workspace word label's fit to its slot is decided by `fitWordLabel` in `src/lib/features/create/shared/workspace-panel/sequence-display/components/word-label-fit.ts`. Searches: word label overflow, long word shrink, letter floor, word ellipsis, label fit.

A flat site plan (feet, JSON) becomes world shapes, a banner wall, a stand per spot and a seeded guest crowd in `src/routes/test/site-walk/site-walk-plan.ts`; `site-walk-meshes.ts` draws it and the page at `/test/site-walk` walks it at eye level, reusing the jam's `peakedTent`, `JamCrowd` and light, the shared Rapier modules and `UnifiedCameraController`. Searches: site plan, walk the site, eye level, stand at the canopy, banner on the canopy, load a plan. Decision: create the plan reader; the walk scene is a thin wiring of existing owners (closest matches: the jam layout and the graybox walk scene).
