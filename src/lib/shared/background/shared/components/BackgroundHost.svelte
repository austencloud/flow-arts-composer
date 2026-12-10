<!--
  BackgroundHost - Thin Svelte wrapper around shared package BackgroundController

  Uses @austencloud/backgrounds for all rendering. The controller singleton
  survives HMR via import.meta.hot.data. This component just provides a
  mount point and bridges Svelte reactive props to the controller's API.

  Pattern matches Ringmaster's BackgroundCanvas.svelte which is proven stable.
-->
<script lang="ts">
	import '@austencloud/backgrounds/css/backgrounds.css';
	import { browser } from '$app/env';
	import { onMount, onDestroy } from 'svelte';
	import { BackgroundType, getBackgroundController } from '@austencloud/backgrounds';
	import { markLanding } from '#lib/shared/performance/landing-marks.js';
	import {
		createJellyfishChime,
		buildPentatonicNotes,
		midiToFreq
	} from '#lib/shared/3d/environments/scenes/ocean/runtime/fauna/jellyfish/jellyfish-chime.js';
	import {
		isBackgroundInteractionBlocked,
		toBackgroundCoordinates
	} from '../background-interaction-routing';
	import { createOceanBubblePop } from '../ocean-bubble-pop';
	import { isBackgroundSuppressed } from '../state/background-suppression.svelte';
	import {
		holdBackground,
		registerBackgroundFreezeTarget,
		releaseBackground
	} from '../state/background-hold.svelte';
	import { createRenderActivityGate } from '#lib/shared/render-gating/render-activity-gate.js';
	import { sharedAnimationState } from '#lib/shared/animation-engine/state/shared-animation-state.svelte.js';
	import { mountBackgroundAtDisplayResolution } from '../background-canvas-resolution';
	import { installBackgroundQualityRecovery } from '../background-quality-recovery';
	import { holdBackgroundBehindBootScreen, BOOT_SCREEN_HOLD_KEY } from '../background-boot-hold';
	import {
		bootScreenCovers,
		runAfterBootScreen
	} from '#lib/shared/application/services/boot-screen.js';

	const {
		backgroundType = BackgroundType.COSMIC,
		backgroundColor = '#000000',
		gradientColors,
		gradientDirection,
		thumbnailMode = false,
		pauseDuringPlayback = false,
		onReady
	} = $props<{
		backgroundType?: BackgroundType;
		backgroundColor?: string;
		gradientColors?: string[];
		gradientDirection?: number;
		thumbnailMode?: boolean;
		/** Pause the background's rAF while any animation player is playing
		 *  (sharedAnimationState.isPlaying). The background loop repaints a
		 *  viewport-sized canvas every frame, and its bursty entities (cosmic
		 *  comets/UFOs, ocean fish) steal enough main thread to visibly stutter
		 *  playback — measured 37.9fps/40.7% hitch frames vs 59.9fps/0.1% with
		 *  the loop stopped. The app shell opts in; marketing surfaces
		 *  (MarketingChrome, shop) keep their backdrop alive. */
		pauseDuringPlayback?: boolean;
		onReady?: () => void;
	}>();

	let containerRef: HTMLDivElement | undefined = $state();
	const controller = browser ? getBackgroundController() : null;
	// This component is the only owner of the controller singleton. Publishing it
	// here is what lets background-hold.svelte.ts stay free of a static
	// @austencloud/backgrounds import — that module is small enough for Rollup to
	// merge into the root layout's chunk, which put the whole shared `vendor`
	// chunk on every route's hydration path. See the note in that file.
	if (controller) registerBackgroundFreezeTarget(controller);
	let mounted = $state(false);

	// Layout-readiness gate. Bumped from a deferred frame to re-run the lifecycle
	// $effect once the container has actually laid out to a real size. See the gate
	// in that effect for why seeding before layout permanently breaks the cosmic
	// background. layoutRetries bounds the wait so a legitimately zero-size host
	// (if one ever exists) still mounts instead of spinning rAF forever.
	let layoutReadyTick = $state(0);
	let layoutRetries = 0;
	let pendingLayoutRaf: number | null = null;
	const MAX_LAYOUT_RETRIES = 60; // ~1s at 60fps before we give up and mount anyway

	// True while the tab is hidden (switched away, minimized, screen off). Short
	// pauses freeze the controller in place so its systems and last painted frame
	// survive. Fullscreen suppression still owns destructive unmounting below.
	let pageHidden = $state(false);
	const PAGE_HIDDEN_HOLD_KEY = 'background-host:page-hidden';
	const PLAYBACK_HOLD_KEY = 'background-host:playback';

	function foregroundOwnsPointer(event: PointerEvent): boolean {
		// Pointer capture can retarget a move to the element where a drag began.
		// elementFromPoint asks what is visibly on top at the pointer's current
		// coordinates, while naturally ignoring the pointer-events:none canvas.
		return isBackgroundInteractionBlocked(document.elementFromPoint(event.clientX, event.clientY));
	}

	function backgroundCoordinates(event: PointerEvent, rect: DOMRect): { x: number; y: number } {
		const canvas =
			containerRef?.querySelector<HTMLCanvasElement>('canvas.background-canvas.active') ??
			containerRef?.querySelector<HTMLCanvasElement>('canvas.background-canvas');
		return toBackgroundCoordinates(event.clientX, event.clientY, rect, {
			width: canvas?.width ?? rect.width,
			height: canvas?.height ?? rect.height
		});
	}

	onMount(() => {
		if (!browser || !containerRef || !controller) return;
		mounted = true;
		const disposeQualityRecovery = installBackgroundQualityRecovery(controller);
		// Nothing under the opaque boot screen is seen; keep its frames for the
		// app's own start (see background-boot-hold.ts).
		const cancelBootHold = holdBackgroundBehindBootScreen({
			isReady: () => controller.isReady(),
			covers: bootScreenCovers,
			runAfter: runAfterBootScreen,
			hold: () => holdBackground(BOOT_SCREEN_HOLD_KEY),
			release: () => releaseBackground(BOOT_SCREEN_HOLD_KEY),
			frame: (cb) => requestAnimationFrame(cb),
			cancelFrame: (id) => cancelAnimationFrame(id)
		});
		markLanding('background:first-frame');
		onReady?.();

		// Dev-only escape hatch so automated verification (DevTools MCP) can query
		// the live background state — jelly positions, hoverGlow, active system —
		// without guessing canvas pixels. Stripped from prod builds by the DEV gate.
		if (import.meta.env.DEV) {
			(window as unknown as Record<string, unknown>).__tkaBackgroundController = controller;
		}

		// App-wide cursor flee: the container is pointer-events:none, so listen on
		// window and map client coords to backing-canvas px. This preserves accurate
		// hit targets when a constrained device uses a smaller internal buffer.
		// setPointer is method-optional-chained: it no-ops for
		// non-ocean backgrounds (their systems lack setPointer) AND for a stale
		// HMR-persisted controller singleton from a pre-0.6.2 build that predates
		// the setPointer API. Safe app-wide; a hard reload picks up the new method.
		// Desktop-only: show a pointer cursor while hovering a pokeable 2D jelly or
		// bubble, so a mouse user can tell the ocean is interactive (the pointerdown
		// works window-wide). Touch has no hover state, so gate to a fine pointer with
		// hover. The container is pointer-events:none behind the app, so the cursor is
		// set on <body> — an inherited property, so descendants that don't set their
		// own cursor pick it up, while buttons/inputs keep theirs. On desktop the canvas
		// usually renders 1:1 with the container; backgroundCoordinates also covers
		// the constrained-resolution path.
		const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
		let cursorOverJelly = false;
		const setJellyCursor = (over: boolean) => {
			if (over === cursorOverJelly) return;
			cursorOverJelly = over;
			document.body.style.cursor = over ? 'pointer' : '';
		};

		const onPointerMove = (e: PointerEvent) => {
			if (!controller || !containerRef) return;
			const rect = containerRef.getBoundingClientRect();
			const { x, y } = backgroundCoordinates(e, rect);
			const inside =
				e.clientX >= rect.left &&
				e.clientY >= rect.top &&
				e.clientX <= rect.right &&
				e.clientY <= rect.bottom;
			controller.setPointer?.(x, y, inside, e.pointerType);
			if (finePointer.matches) {
				// Only claim the pointer cursor where a poke would actually fire — not
				// over a control sitting on top of the jelly (it owns its own cursor).
				setJellyCursor(
					inside && !foregroundOwnsPointer(e) && controller.interactionAt?.(x, y) != null
				);
			}
		};
		const onPointerLeaveWin = () => {
			controller.setPointer?.(0, 0, false);
			setJellyCursor(false);
		};
		window.addEventListener('pointermove', onPointerMove, { passive: true });
		window.addEventListener('pointerleave', onPointerLeaveWin);

		// Jellyfish "ding": tap a 2D ocean jelly to ring a warm pentatonic bell,
		// pitch by screen height, pan by screen X — mirrors the 3D JellyfishSwarm.
		// The chime is a pure-WebAudio synth shared with the 3D scene (no-op when
		// Web Audio is unavailable). A fixed 16-note table covers the swarm; the
		// poked jelly's pitch01 indexes it. pokeAt is method-optional-chained, so
		// this is a safe no-op for non-ocean backgrounds and for a stale
		// HMR-persisted controller from a pre-0.6.3 build that predates pokeAt.
		const chime = createJellyfishChime();
		const bubblePop = createOceanBubblePop();
		const notes = buildPentatonicNotes(16);
		const onPointerDown = (e: PointerEvent) => {
			if (!controller || !containerRef) return;
			// Every visible foreground surface owns its full area, not just the buttons
			// inside it. Empty drawer and viewer space must never ring the ocean behind.
			// A pointerdown starts before any capture, so its target already is the
			// element on top; a second hit test cost 4-12 ms per tap.
			if (isBackgroundInteractionBlocked(e.target)) return;
			const rect = containerRef.getBoundingClientRect();
			const { x, y } = backgroundCoordinates(e, rect);
			const r = controller.pokeAt?.(x, y);
			if (r?.hit) {
				const idx = Math.round(r.pitch01 * (notes.length - 1));
				chime.play(midiToFreq(notes[idx]!), r.pan);
				return;
			}

			const bubble = controller.popBubbleAt?.(x, y);
			if (bubble?.hit) {
				bubblePop.play(bubble.size01, bubble.pan);
			}
		};
		window.addEventListener('pointerdown', onPointerDown);

		// Freeze the background's animation loop while the tab is hidden, then
		// resume the same live systems when the tab returns. The hidden-tab
		// signal comes from the canonical render gate rather than a private
		// `visibilitychange` listener, so every animated surface in the app
		// reads one owner. `ignoreViewport` because this backdrop is a fixed
		// full-viewport layer: intersection tells us nothing it doesn't already
		// know, and observing <body> would just cost an observer.
		const visibilityGate = createRenderActivityGate({
			ignoreViewport: true,
			name: 'background-host'
		});
		pageHidden = !visibilityGate.active;
		const unsubscribeVisibility = visibilityGate.subscribe((active) => {
			pageHidden = !active;
		});

		return () => {
			cancelBootHold();
			disposeQualityRecovery();
			window.removeEventListener('pointermove', onPointerMove);
			window.removeEventListener('pointerleave', onPointerLeaveWin);
			window.removeEventListener('pointerdown', onPointerDown);
			unsubscribeVisibility();
			visibilityGate.dispose();
			setJellyCursor(false); // never leave a stray pointer cursor on <body>
			chime.dispose();
			bubblePop.dispose();
		};
	});

	onDestroy(() => {
		// Don't unmount the controller - it persists for HMR and
		// survives component remounts. Only unmount if the app is
		// truly closing, which SvelteKit handles via navigation.
	});

	// Hidden tabs and foreground playback need the frame budget, but neither is a
	// reason to destroy an initialized background. Keyed holds compose with panel
	// transitions and each other, so one caller cannot resume the loop early.
	$effect(() => {
		const shouldHold = mounted && pageHidden;
		if (shouldHold) holdBackground(PAGE_HIDDEN_HOLD_KEY);
		else releaseBackground(PAGE_HIDDEN_HOLD_KEY);

		return () => {
			if (shouldHold) releaseBackground(PAGE_HIDDEN_HOLD_KEY);
		};
	});

	$effect(() => {
		const shouldHold = mounted && pauseDuringPlayback && sharedAnimationState.isPlaying;
		if (shouldHold) holdBackground(PLAYBACK_HOLD_KEY);
		else releaseBackground(PLAYBACK_HOLD_KEY);

		return () => {
			if (shouldHold) releaseBackground(PLAYBACK_HOLD_KEY);
		};
	});

	// Single owner of the controller's mount/unmount/background lifecycle.
	// Re-runs on: initial mount, background prop changes, and suppression toggles.
	//
	// Suppression: a fullscreen-opaque scene (e.g. the museum) registers a
	// suppressor so we unmount the controller while it's fully occluded. The
	// controller's rAF runs even when its canvas is covered, so an un-paused
	// ocean background burned ~40% of the main thread behind the museum and
	// stalled the 2D->3D flip. unmount() stops that loop; mount() restores it.
	$effect(() => {
		if (!mounted || !controller || !containerRef) return;

		// A fullscreen-opaque scene can remain open for minutes, so suppression is
		// the one lifecycle that should free canvases and systems. Short pauses are
		// handled by the non-destructive holds above.
		if (isBackgroundSuppressed.current) {
			if (controller.isReady()) controller.unmount();
			return;
		}

		// Don't mount/seed until the container has laid out to a real size. The
		// cosmic star & nebula fields are generated ONCE at the system's
		// initialize() from the canvas dimensions, and they cannot grow back from a
		// zero-area seed: ParallaxStarSystem.adaptToNewDimensions() adds stars
		// proportional to the CURRENT count (≈count*0.5 per resize), so an empty
		// field stays empty no matter how large the canvas later becomes. A mount
		// that runs before layout — e.g. the HMR-persisted controller singleton
		// remounting between frames, or createCanvases() measuring the container
		// before it has been laid out — therefore seeds an empty field and leaves a
		// permanent gradient-only background (the symptom: "every once in a while it
		// just gives me the placeholder gradient"). Wait for a real size first.
		void layoutReadyTick; // dependency: a deferred frame bumps this to re-run us
		const rect = containerRef.getBoundingClientRect();
		if ((rect.width < 1 || rect.height < 1) && layoutRetries < MAX_LAYOUT_RETRIES) {
			// Re-run on the next frame once layout settles. The rAF handle is held on
			// the component (not returned as effect cleanup) so every branch of this
			// effect returns void — a mixed void/cleanup return trips noImplicitReturns.
			if (pendingLayoutRaf !== null) cancelAnimationFrame(pendingLayoutRaf);
			pendingLayoutRaf = requestAnimationFrame(() => {
				pendingLayoutRaf = null;
				layoutRetries += 1;
				layoutReadyTick += 1;
			});
			return;
		}
		layoutRetries = 0;

		// Mount is idempotent and follows a new host after navigation. Gating it
		// on isReady() would leave a remounted host showing only its fallback.
		mountBackgroundAtDisplayResolution(controller, containerRef);
		controller.setBackground(backgroundType, {
			backgroundColor,
			gradientColors,
			gradientDirection,
			thumbnailMode
		});
	});
</script>

<div
	bind:this={containerRef}
	class="background-canvas-container"
	aria-hidden="true"
></div>

<style>
	.background-canvas-container {
		/* behind the status bar: a decorative canvas behind everything, with no words or buttons */
		position: fixed;
		inset: 0;
		z-index: -1;
		overflow: hidden;
		pointer-events: none;
	}
</style>
