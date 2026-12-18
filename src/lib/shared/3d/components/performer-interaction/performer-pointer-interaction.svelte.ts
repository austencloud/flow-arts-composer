import { getHapticFeedback } from "#lib/shared/application/get-haptic-feedback.js";
import {
  createLiveBodyPick,
  raycastBodyPickSegments,
} from "#lib/shared/3d/domain/performer-body-pick.js";
import type CameraControls from "camera-controls";
import {
  Camera,
  Object3D,
  Plane,
  Raycaster,
  Triangle,
  Vector2,
  Vector3,
  type Intersection,
  type Material,
} from "three";

export const POINTER_DRAG_THRESHOLD_PX = 8;
export const TOUCH_HOLD_MS = 250;
export const TOUCH_MOVE_TOLERANCE_PX = 5;
export const MIN_TOUCH_TARGET_PX = 44;
export const PERFORMER_CLEARANCE_METRES = 0.5;
export const DIRECT_PERFORMER_SELECTION_EVENT =
  "tka-performer-direct-selection";
const GRAZING_RAY_EPSILON = 0.001;
const TOUCH_FALLBACK_PICK_HEIGHT_METRES = 1;
const EIGHT_DIRECTION_STEP_RADIANS = Math.PI / 4;
const POSITION_EPSILON = 1e-10;

export type PointerIntent = "click" | "drag";
export type TouchIntent = "tap" | "drag" | "camera";
export type PerformerPointerTarget = "character";

export interface DirectPerformerSelectionDetail {
  performerIndex: number | null;
  selectedPerformerIndices: readonly number[];
  openInspector: boolean;
}

export interface Point2 {
  x: number;
  y: number;
}

export interface StagePosition {
  x: number;
  z: number;
}

export interface StageBounds {
  width: number;
  depth: number;
  zOffset?: number;
}

export function isWithinMinimumTouchTarget(
  pointer: Point2,
  projectedCenter: Point2,
  minimumSizePx = MIN_TOUCH_TARGET_PX
): boolean {
  return (
    Math.hypot(pointer.x - projectedCenter.x, pointer.y - projectedCenter.y) <=
    minimumSizePx / 2
  );
}

export function getPointerIntent(
  start: Point2,
  current: Point2
): PointerIntent {
  return Math.hypot(current.x - start.x, current.y - start.y) >
    POINTER_DRAG_THRESHOLD_PX
    ? "drag"
    : "click";
}

export function resolveTouchIntent(input: {
  selected: boolean;
  heldMs: number;
  travelPx: number;
}): TouchIntent {
  if (input.selected && input.travelPx > TOUCH_MOVE_TOLERANCE_PX) return "drag";
  if (!input.selected && input.travelPx > TOUCH_MOVE_TOLERANCE_PX)
    return "camera";
  if (!input.selected && input.heldMs >= TOUCH_HOLD_MS) return "drag";
  return "tap";
}

export function intersectHorizontalPlane(
  origin: { x: number; y: number; z: number },
  direction: { x: number; y: number; z: number },
  planeY: number,
  grabOffset: StagePosition
): StagePosition | null {
  if (Math.abs(direction.y) < GRAZING_RAY_EPSILON) return null;
  const distance = (planeY - origin.y) / direction.y;
  if (distance < 0) return null;
  return {
    x: origin.x + direction.x * distance + grabOffset.x,
    z: origin.z + direction.z * distance + grabOffset.z,
  };
}

export function clampPerformerPosition(
  position: StagePosition,
  bounds: StageBounds,
  clearance = PERFORMER_CLEARANCE_METRES
): StagePosition {
  const halfWidth = Math.max(0, bounds.width / 2 - clearance);
  const halfDepth = Math.max(0, bounds.depth / 2 - clearance);
  const centerZ = bounds.zOffset ?? 0;
  return {
    x: Math.max(-halfWidth, Math.min(halfWidth, position.x)),
    z: Math.max(centerZ - halfDepth, Math.min(centerZ + halfDepth, position.z)),
  };
}

/** Clamp one shared translation so every performer remains on the stage. */
export function clampGroupTranslation(
  positions: readonly StagePosition[],
  desired: StagePosition,
  bounds: StageBounds,
  clearance = PERFORMER_CLEARANCE_METRES
): StagePosition {
  if (positions.length === 0) return { x: 0, z: 0 };
  const halfWidth = Math.max(0, bounds.width / 2 - clearance);
  const halfDepth = Math.max(0, bounds.depth / 2 - clearance);
  const centerZ = bounds.zOffset ?? 0;
  const minimumX = Math.max(
    ...positions.map((position) => -halfWidth - position.x)
  );
  const maximumX = Math.min(
    ...positions.map((position) => halfWidth - position.x)
  );
  const minimumZ = Math.max(
    ...positions.map((position) => centerZ - halfDepth - position.z)
  );
  const maximumZ = Math.min(
    ...positions.map((position) => centerZ + halfDepth - position.z)
  );
  return {
    x: Math.max(minimumX, Math.min(maximumX, desired.x)),
    z: Math.max(minimumZ, Math.min(maximumZ, desired.z)),
  };
}

export function snapStagePositionToEightDirections(
  origin: StagePosition,
  target: StagePosition
): StagePosition {
  const deltaX = target.x - origin.x;
  const deltaZ = target.z - origin.z;
  if (Math.hypot(deltaX, deltaZ) < POSITION_EPSILON) return { ...origin };

  const snappedAngle =
    Math.round(Math.atan2(deltaZ, deltaX) / EIGHT_DIRECTION_STEP_RADIANS) *
    EIGHT_DIRECTION_STEP_RADIANS;
  const directionX = cleanPositionValue(Math.cos(snappedAngle));
  const directionZ = cleanPositionValue(Math.sin(snappedAngle));
  const projectedDistance = Math.max(
    0,
    deltaX * directionX + deltaZ * directionZ
  );

  return {
    x: cleanPositionValue(origin.x + directionX * projectedDistance),
    z: cleanPositionValue(origin.z + directionZ * projectedDistance),
  };
}

export function resolvePerformerDragPosition(
  start: StagePosition,
  target: StagePosition,
  bounds: StageBounds,
  constrainToEightDirections: boolean,
  clearance = PERFORMER_CLEARANCE_METRES
): StagePosition {
  if (!constrainToEightDirections)
    return clampPerformerPosition(target, bounds, clearance);

  const origin = clampPerformerPosition(start, bounds, clearance);
  const snapped = snapStagePositionToEightDirections(origin, target);
  const deltaX = snapped.x - origin.x;
  const deltaZ = snapped.z - origin.z;
  const halfWidth = Math.max(0, bounds.width / 2 - clearance);
  const halfDepth = Math.max(0, bounds.depth / 2 - clearance);
  const centerZ = bounds.zOffset ?? 0;
  const minX = -halfWidth;
  const maxX = halfWidth;
  const minZ = centerZ - halfDepth;
  const maxZ = centerZ + halfDepth;
  let scale = 1;

  if (deltaX > POSITION_EPSILON)
    scale = Math.min(scale, (maxX - origin.x) / deltaX);
  else if (deltaX < -POSITION_EPSILON)
    scale = Math.min(scale, (minX - origin.x) / deltaX);
  if (deltaZ > POSITION_EPSILON)
    scale = Math.min(scale, (maxZ - origin.z) / deltaZ);
  else if (deltaZ < -POSITION_EPSILON)
    scale = Math.min(scale, (minZ - origin.z) / deltaZ);

  const boundedScale = Math.max(0, Math.min(1, scale));
  return {
    x: cleanPositionValue(origin.x + deltaX * boundedScale),
    z: cleanPositionValue(origin.z + deltaZ * boundedScale),
  };
}

function cleanPositionValue(value: number): number {
  return Math.abs(value) < POSITION_EPSILON ? 0 : value;
}

export function resolveCameraRelativeNudge(
  key: string,
  cameraAzimuth: number,
  distance: number
): StagePosition | null {
  const forward = Math.round(cameraAzimuth / (Math.PI / 2)) * (Math.PI / 2);
  const fx = -Math.sin(forward);
  const fz = -Math.cos(forward);
  const rx = Math.cos(forward);
  const rz = -Math.sin(forward);
  const clean = (value: number) => (Math.abs(value) < 1e-10 ? 0 : value);
  if (key === "ArrowUp")
    return { x: clean(fx * distance), z: clean(fz * distance) };
  if (key === "ArrowDown")
    return { x: clean(-fx * distance), z: clean(-fz * distance) };
  if (key === "ArrowRight")
    return { x: clean(rx * distance), z: clean(rz * distance) };
  if (key === "ArrowLeft")
    return { x: clean(-rx * distance), z: clean(-rz * distance) };
  return null;
}

interface PerformerPositionSource {
  position: StagePosition;
}

interface InteractionViewer {
  primaryPerformerIndex: number | null;
  selectedPerformerIndices: readonly number[];
  performerSelectionMode: boolean;
  isCameraDragging: boolean;
  /**
   * The performer edit view is open: a tap on empty stage keeps the
   * selection, so the view stays on the performer being edited. A tap on
   * another performer still switches to them.
   */
  performerEditViewOpen?: boolean;
  performerManager: {
    performers: PerformerPositionSource[];
    handleDrag(index: number, position: StagePosition): void;
  };
  replacePerformerSelection(index: number): void;
  togglePerformerSelection(index: number): void;
  clearPerformerSelection(): void;
  setPerformerSelectionMode(value: boolean): void;
  beginSpatialEdit(): void;
  endSpatialEdit(): void;
  cancelSpatialEdit(): void;
  markFormationCustom(): void;
  cameraChoreography: { controls: CameraControls | null };
}

interface InteractionOptions {
  canvas: HTMLCanvasElement;
  camera: () => Camera | null;
  viewer: InteractionViewer;
  groundY: () => number;
  stageBounds: () => StageBounds;
  onHintDismissed?: () => void;
}

interface SurfaceTriangleAnchor {
  a: number;
  b: number;
  c: number;
  barycentric: Vector3;
}

interface VisualSurfaceAnchor {
  object: Object3D;
  localPoint: Vector3;
  triangle: SurfaceTriangleAnchor | null;
}

interface PressedPointer {
  pointerId: number;
  pointerType: string;
  performerIndex: number;
  target: PerformerPointerTarget;
  start: Point2;
  startedAt: number;
  startPosition: StagePosition;
  startPositions: Map<number, StagePosition>;
  dragPlaneY: number;
  grabOffset: StagePosition;
  anchorSource: "visual" | "proxy" | "touch" | "body";
  visualAnchor: VisualSurfaceAnchor | null;
  additive: boolean;
  longPressSelected: boolean;
  captureTarget: Element;
}

interface PerformerHit {
  performerIndex: number;
  dragPlaneY: number;
  anchorSource: "visual" | "proxy" | "touch" | "body";
  visualAnchor: VisualSurfaceAnchor | null;
}

export interface PerformerDragDiagnostic {
  performerIndex: number;
  anchorSource: PressedPointer["anchorSource"];
  pointer: Point2;
  projectedAnchor: Point2;
  errorPx: number;
}

export function createPerformerPointerInteraction(options: InteractionOptions) {
  const raycaster = new Raycaster();
  const pointer = new Vector2();
  const anchorVertexA = new Vector3();
  const anchorVertexB = new Vector3();
  const anchorVertexC = new Vector3();
  const anchorLocalPoint = new Vector3();
  const pickTargets = new Set<Object3D>();
  const visualPickTargets = new Map<number, Object3D>();
  // Per performer: the current world-space body capsules, or null while the
  // body shape is not known. Read only at hit-test time.
  const bodyPickSources = new Map<number, () => Float32Array | null>();
  const activePointers = new Set<number>();
  let pressed = $state<PressedPointer | null>(null);
  let hoveredIndex = $state<number | null>(null);
  let draggingIndex = $state<number | null>(null);
  let placing = $state(false);
  let moveHintClaimed = false;
  let announcement = $state("");
  let emptyPress = $state<{
    pointerId: number;
    start: Point2;
    placing: boolean;
  } | null>(null);
  let holdTimer: ReturnType<typeof setTimeout> | null = null;
  let diagnosticFrame: number | null = null;
  let cameraWasEnabled = true;

  function isSelected(index: number): boolean {
    return options.viewer.selectedPerformerIndices.includes(index);
  }

  function announceSelection(openInspector: boolean): void {
    placing = false;
    const selected = options.viewer.selectedPerformerIndices;
    const primary = options.viewer.primaryPerformerIndex;
    window.dispatchEvent(
      new CustomEvent<DirectPerformerSelectionDetail>(
        DIRECT_PERFORMER_SELECTION_EVENT,
        {
          detail: {
            performerIndex: primary,
            selectedPerformerIndices: selected,
            openInspector,
          },
        }
      )
    );
    announcement =
      selected.length === 0
        ? "Performer selection cleared"
        : selected.length === 1
          ? `Performer ${(selected[0] ?? 0) + 1} selected`
          : `${selected.length} performers selected`;
    window.dispatchEvent(
      new CustomEvent("tka-performer-interaction-announcement", {
        detail: announcement,
      })
    );
  }

  function setRayFromEvent(event: PointerEvent): boolean {
    const camera = options.camera();
    if (!camera) return false;
    const rect = options.canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return false;
    pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1
    );
    raycaster.setFromCamera(pointer, camera);
    return true;
  }

  function performerIndexFromObject(object: Object3D | null): number | null {
    let current = object;
    while (current) {
      if (typeof current.userData.performerIndex === "number") {
        return current.userData.performerIndex as number;
      }
      current = current.parent;
    }
    return null;
  }

  function screenSpaceTouchFallback(event: PointerEvent): number | null {
    if (event.pointerType !== "touch") return null;
    const camera = options.camera();
    if (!camera) return null;
    const rect = options.canvas.getBoundingClientRect();
    let nearest: { index: number; distance: number } | null = null;
    const performers = options.viewer.performerManager.performers;
    for (let index = 0; index < performers.length; index++) {
      const performer = performers[index];
      if (!performer) continue;
      const projected = new Vector3(
        performer.position.x,
        options.groundY() + TOUCH_FALLBACK_PICK_HEIGHT_METRES,
        performer.position.z
      ).project(camera);
      const x = rect.left + ((projected.x + 1) * rect.width) / 2;
      const y = rect.top + ((1 - projected.y) * rect.height) / 2;
      const distance = Math.hypot(event.clientX - x, event.clientY - y);
      if (
        isWithinMinimumTouchTarget(
          { x: event.clientX, y: event.clientY },
          { x, y }
        ) &&
        (!nearest || distance < nearest.distance)
      )
        nearest = { index, distance };
    }
    return nearest?.index ?? null;
  }

  function coarseHitFromCurrentRay(event: PointerEvent): PerformerHit | null {
    const hit = raycaster.intersectObjects([...pickTargets], false)[0];
    const performerIndex = performerIndexFromObject(hit?.object ?? null);
    if (hit && performerIndex !== null)
      return {
        performerIndex,
        dragPlaneY: hit.point.y,
        anchorSource: "proxy",
        visualAnchor: null,
      };

    const touchIndex = screenSpaceTouchFallback(event);
    return touchIndex === null
      ? null
      : {
          performerIndex: touchIndex,
          dragPlaneY: options.groundY() + TOUCH_FALLBACK_PICK_HEIGHT_METRES,
          anchorSource: "touch",
          visualAnchor: null,
        };
  }

  function isBadgeProxy(object: Object3D): boolean {
    return (object as Object3D & { isSprite?: boolean }).isSprite === true;
  }

  /**
   * Mouse and pen: the pointer counts only over the performer's body. A
   * performer with fitted body segments is tested against those, straight
   * from the ray (an outstretched arm lies outside the capsule). One with no
   * segments yet keeps the capsule so it is never ungrabbable. Badges are
   * visible things and always count. The nearest hit wins.
   */
  function bodyHitFromCurrentRay(): PerformerHit | null {
    const origin = raycaster.ray.origin;
    const direction = raycaster.ray.direction;
    const withBody = new Set<number>();
    let best: { performerIndex: number; distance: number; y: number } | null =
      null;

    for (const [performerIndex, source] of bodyPickSources) {
      const segments = source();
      if (!segments || segments.length === 0) continue;
      withBody.add(performerIndex);
      const hit = raycastBodyPickSegments(origin, direction, segments);
      if (hit && (!best || hit.distance < best.distance))
        best = { performerIndex, distance: hit.distance, y: hit.point.y };
    }

    for (const hit of raycaster.intersectObjects([...pickTargets], false)) {
      const performerIndex = performerIndexFromObject(hit.object);
      if (performerIndex === null) continue;
      if (!isBadgeProxy(hit.object) && withBody.has(performerIndex)) continue;
      if (!best || hit.distance < best.distance)
        best = { performerIndex, distance: hit.distance, y: hit.point.y };
      break;
    }

    if (!best) return null;
    const bodyHit = withBody.has(best.performerIndex);
    return {
      performerIndex: best.performerIndex,
      dragPlaneY: best.y,
      anchorSource: bodyHit ? "body" : "proxy",
      visualAnchor: null,
    };
  }

  function isRenderedMesh(
    hit: Intersection<Object3D>,
    root: Object3D
  ): boolean {
    const { object } = hit;
    let current: Object3D | null = object;
    while (current) {
      if (!current.visible) return false;
      if (current.userData.performerInteractionExcluded === true) return false;
      if (current === root) break;
      current = current.parent;
    }
    if (current !== root) return false;

    const mesh = object as Object3D & {
      isMesh?: boolean;
      material?: Material | Material[];
    };
    if (!mesh.isMesh || !mesh.material) return false;
    const material = Array.isArray(mesh.material)
      ? mesh.material[hit.face?.materialIndex ?? 0]
      : mesh.material;
    return Boolean(
      material?.visible &&
      material.colorWrite &&
      (!material.transparent || material.opacity > 0.001)
    );
  }

  function createVisualSurfaceAnchor(
    hit: Intersection<Object3D>
  ): VisualSurfaceAnchor {
    const localPoint = hit.object.worldToLocal(hit.point.clone());
    const mesh = hit.object as Object3D & {
      getVertexPosition?: (index: number, target: Vector3) => Vector3;
    };
    if (!hit.face || !mesh.getVertexPosition)
      return { object: hit.object, localPoint, triangle: null };

    mesh.getVertexPosition(hit.face.a, anchorVertexA);
    mesh.getVertexPosition(hit.face.b, anchorVertexB);
    mesh.getVertexPosition(hit.face.c, anchorVertexC);
    const barycentric = Triangle.getBarycoord(
      localPoint,
      anchorVertexA,
      anchorVertexB,
      anchorVertexC,
      new Vector3()
    );
    return {
      object: hit.object,
      localPoint,
      triangle: barycentric
        ? {
            a: hit.face.a,
            b: hit.face.b,
            c: hit.face.c,
            barycentric,
          }
        : null,
    };
  }

  function getVisualAnchorWorldPoint(anchor: VisualSurfaceAnchor): Vector3 {
    const mesh = anchor.object as Object3D & {
      getVertexPosition?: (index: number, target: Vector3) => Vector3;
    };
    if (anchor.triangle && mesh.getVertexPosition) {
      mesh.getVertexPosition(anchor.triangle.a, anchorVertexA);
      mesh.getVertexPosition(anchor.triangle.b, anchorVertexB);
      mesh.getVertexPosition(anchor.triangle.c, anchorVertexC);
      anchorLocalPoint
        .set(0, 0, 0)
        .addScaledVector(anchorVertexA, anchor.triangle.barycentric.x)
        .addScaledVector(anchorVertexB, anchor.triangle.barycentric.y)
        .addScaledVector(anchorVertexC, anchor.triangle.barycentric.z);
    } else {
      anchorLocalPoint.copy(anchor.localPoint);
    }
    anchor.object.updateWorldMatrix(true, false);
    return anchor.object.localToWorld(anchorLocalPoint);
  }

  function visualHitFromCurrentRay(bodyOnly = false): PerformerHit | null {
    const hits = raycaster.intersectObjects(
      [...visualPickTargets.values()],
      true
    );
    for (const hit of hits) {
      const performerIndex = performerIndexFromObject(hit.object);
      if (performerIndex === null) continue;
      const root = visualPickTargets.get(performerIndex);
      if (!root || !isRenderedMesh(hit, root)) continue;
      // Once a performer's body is known, a held prop is not the body.
      if (bodyOnly && !isBodySurface(performerIndex, hit.object)) continue;
      return {
        performerIndex,
        dragPlaneY: hit.point.y,
        anchorSource: "visual",
        visualAnchor: createVisualSurfaceAnchor(hit),
      };
    }
    return null;
  }

  function performerHasBody(performerIndex: number): boolean {
    const segments = bodyPickSources.get(performerIndex)?.();
    return Boolean(segments && segments.length > 0);
  }

  function isBodySurface(performerIndex: number, object: Object3D): boolean {
    if (!performerHasBody(performerIndex)) return true;
    return (
      (object as Object3D & { isSkinnedMesh?: boolean }).isSkinnedMesh === true
    );
  }

  function hitTest(event: PointerEvent): PerformerHit | null {
    if (!setRayFromEvent(event)) return null;
    if (event.pointerType === "touch") return coarseHitFromCurrentRay(event);
    return bodyHitFromCurrentRay();
  }

  function pressHitTest(event: PointerEvent): PerformerHit | null {
    if (!setRayFromEvent(event)) return null;
    // The capsule makes acquisition forgiving, but it is not the thing the
    // user sees. A single precise pick at press time gives the visible knee,
    // hand, or prop the same direct-manipulation contract as the cursor.
    if (event.pointerType === "touch")
      return visualHitFromCurrentRay() ?? coarseHitFromCurrentRay(event);
    return visualHitFromCurrentRay(true) ?? bodyHitFromCurrentRay();
  }

  function dragTarget(): StagePosition | null {
    if (!pressed) return null;
    if (pressed.visualAnchor) {
      const performer =
        options.viewer.performerManager.performers[pressed.performerIndex];
      if (performer) {
        const anchorWorld = getVisualAnchorWorldPoint(pressed.visualAnchor);
        return intersectHorizontalPlane(
          raycaster.ray.origin,
          raycaster.ray.direction,
          anchorWorld.y,
          {
            x: performer.position.x - anchorWorld.x,
            z: performer.position.z - anchorWorld.z,
          }
        );
      }
    }
    return intersectHorizontalPlane(
      raycaster.ray.origin,
      raycaster.ray.direction,
      pressed.dragPlaneY,
      pressed.grabOffset
    );
  }

  function clearHoldTimer(): void {
    if (holdTimer) clearTimeout(holdTimer);
    holdTimer = null;
  }

  function scheduleDragDiagnostic(
    event: PointerEvent,
    pointerPress: PressedPointer
  ): void {
    if (!import.meta.env.DEV || !pointerPress.visualAnchor) return;
    if (diagnosticFrame !== null) cancelAnimationFrame(diagnosticFrame);
    const pointerPosition = { x: event.clientX, y: event.clientY };
    const { performerIndex, anchorSource } = pointerPress;
    const visualAnchor = pointerPress.visualAnchor;
    diagnosticFrame = requestAnimationFrame(() => {
      diagnosticFrame = null;
      const camera = options.camera();
      if (!camera) return;
      const projected = getVisualAnchorWorldPoint(visualAnchor).project(camera);
      const rect = options.canvas.getBoundingClientRect();
      const projectedAnchor = {
        x: rect.left + ((projected.x + 1) * rect.width) / 2,
        y: rect.top + ((1 - projected.y) * rect.height) / 2,
      };
      const detail: PerformerDragDiagnostic = {
        performerIndex,
        anchorSource,
        pointer: pointerPosition,
        projectedAnchor,
        errorPx: Math.hypot(
          pointerPosition.x - projectedAnchor.x,
          pointerPosition.y - projectedAnchor.y
        ),
      };
      options.canvas.dataset.performerDragAnchorSource = anchorSource;
      options.canvas.dataset.performerDragErrorPx = detail.errorPx.toFixed(3);
      options.canvas.dataset.performerDragPointer = `${pointerPosition.x.toFixed(1)},${pointerPosition.y.toFixed(1)}`;
      options.canvas.dataset.performerDragProjectedAnchor = `${projectedAnchor.x.toFixed(1)},${projectedAnchor.y.toFixed(1)}`;
      window.dispatchEvent(
        new CustomEvent<PerformerDragDiagnostic>(
          "tka-performer-drag-diagnostic",
          { detail }
        )
      );
    });
  }

  function startDrag(): void {
    if (!pressed || draggingIndex !== null) return;
    placing = false;
    clearHoldTimer();
    if (!isSelected(pressed.performerIndex)) {
      if (pressed.additive || options.viewer.performerSelectionMode) {
        options.viewer.togglePerformerSelection(pressed.performerIndex);
      } else {
        options.viewer.replacePerformerSelection(pressed.performerIndex);
      }
    }
    const dragIndices = options.viewer.selectedPerformerIndices.includes(
      pressed.performerIndex
    )
      ? options.viewer.selectedPerformerIndices
      : [pressed.performerIndex];
    pressed.startPositions = new Map(
      dragIndices.flatMap((index) => {
        const performer = options.viewer.performerManager.performers[index];
        return performer ? [[index, { ...performer.position }] as const] : [];
      })
    );
    draggingIndex = pressed.performerIndex;
    options.viewer.beginSpatialEdit();
    const controls = options.viewer.cameraChoreography.controls;
    if (controls) {
      cameraWasEnabled = controls.enabled;
      controls.enabled = false;
    }
    options.canvas.style.cursor = "grabbing";
    options.onHintDismissed?.();
  }

  function cancelDrag(): void {
    clearHoldTimer();
    if (pressed && draggingIndex !== null) {
      for (const [index, position] of pressed.startPositions) {
        options.viewer.performerManager.handleDrag(index, position);
      }
      options.viewer.cancelSpatialEdit();
    }
    finishPointer(false);
  }

  function finishPointer(commit: boolean): void {
    clearHoldTimer();
    if (draggingIndex !== null && commit) {
      options.viewer.markFormationCustom();
      options.viewer.endSpatialEdit();
    }
    const controls = options.viewer.cameraChoreography.controls;
    if (controls) controls.enabled = cameraWasEnabled;
    const pointerId = pressed?.pointerId;
    const captureTarget = pressed?.captureTarget;
    draggingIndex = null;
    pressed = null;
    if (
      pointerId !== undefined &&
      captureTarget?.hasPointerCapture?.(pointerId)
    ) {
      captureTarget.releasePointerCapture(pointerId);
    }
    options.canvas.style.cursor = hoveredIndex === null ? "" : "grab";
  }

  function togglePlacement(): void {
    if (options.viewer.selectedPerformerIndices.length === 0) return;
    placing = !placing;
    // The Performer panel closes on entry; keep Escape on the stage.
    if (placing) options.canvas.focus({ preventScroll: true });
    announcement = placing
      ? "Tap the floor to move the selection. Press Escape to cancel."
      : "Move cancelled";
    window.dispatchEvent(
      new CustomEvent("tka-performer-interaction-announcement", {
        detail: announcement,
      })
    );
  }

  function placeSelectedAt(event: PointerEvent): void {
    if (!setRayFromEvent(event)) return;
    const target = intersectHorizontalPlane(
      raycaster.ray.origin,
      raycaster.ray.direction,
      options.groundY(),
      { x: 0, z: 0 }
    );
    if (!target) return;
    const selected = options.viewer.selectedPerformerIndices;
    const positions = selected.flatMap((index) => {
      const performer = options.viewer.performerManager.performers[index];
      return performer ? [[index, { ...performer.position }] as const] : [];
    });
    const anchor =
      positions.find(
        ([index]) => index === options.viewer.primaryPerformerIndex
      ) ?? positions[0];
    if (!anchor) {
      placing = false;
      return;
    }
    const delta = clampGroupTranslation(
      positions.map(([, position]) => position),
      { x: target.x - anchor[1].x, z: target.z - anchor[1].z },
      options.stageBounds()
    );
    placing = false;
    if (Math.abs(delta.x) + Math.abs(delta.z) < POSITION_EPSILON) return;
    options.viewer.beginSpatialEdit();
    for (const [index, position] of positions) {
      options.viewer.performerManager.handleDrag(index, {
        x: position.x + delta.x,
        z: position.z + delta.z,
      });
    }
    options.viewer.markFormationCustom();
    options.viewer.endSpatialEdit();
    options.onHintDismissed?.();
  }

  function onPointerDown(event: PointerEvent): void {
    if (event.button !== 0) return;
    activePointers.add(event.pointerId);
    if (activePointers.size > 1) {
      cancelDrag();
      return;
    }
    if (options.viewer.isCameraDragging) return;
    const hit = pressHitTest(event);
    if (hit === null) {
      emptyPress = {
        pointerId: event.pointerId,
        start: { x: event.clientX, y: event.clientY },
        placing,
      };
      if (placing) {
        options.canvas.setPointerCapture(event.pointerId);
        event.stopImmediatePropagation();
      }
      return;
    }
    const { performerIndex } = hit;
    const performer =
      options.viewer.performerManager.performers[performerIndex];
    if (!performer) return;
    const dragPoint = intersectHorizontalPlane(
      raycaster.ray.origin,
      raycaster.ray.direction,
      hit.dragPlaneY,
      { x: 0, z: 0 }
    );
    pressed = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      performerIndex,
      target: "character",
      start: { x: event.clientX, y: event.clientY },
      startedAt: performance.now(),
      startPosition: { ...performer.position },
      startPositions: new Map(),
      dragPlaneY: hit.dragPlaneY,
      grabOffset: dragPoint
        ? {
            x: performer.position.x - dragPoint.x,
            z: performer.position.z - dragPoint.z,
          }
        : { x: 0, z: 0 },
      anchorSource: hit.anchorSource,
      visualAnchor: hit.visualAnchor,
      additive: event.ctrlKey || event.metaKey || event.shiftKey,
      longPressSelected: false,
      captureTarget: options.canvas,
    };
    if (import.meta.env.DEV)
      options.canvas.dataset.performerDragAnchorSource = hit.anchorSource;
    options.canvas.setPointerCapture(event.pointerId);
    if (event.pointerType !== "touch") {
      // Orbit controls listen on this same canvas in the bubble phase; this
      // handler runs first (capture phase). A mouse press on a performer is
      // select-or-drag, never a camera orbit, so the press must not reach
      // the controls — otherwise controlstart flags a camera drag and every
      // subsequent guard in this interaction sees it. Touch keeps
      // propagating: an unselected touch that moves is a camera pan.
      event.stopImmediatePropagation();
    }
    if (event.pointerType === "touch" && !isSelected(performerIndex)) {
      holdTimer = setTimeout(() => {
        if (pressed?.pointerId === event.pointerId) {
          getHapticFeedback().trigger("selection");
          pressed.longPressSelected = true;
          options.viewer.setPerformerSelectionMode(true);
          if (!isSelected(performerIndex)) {
            options.viewer.togglePerformerSelection(performerIndex);
          }
          announceSelection(false);
        }
      }, TOUCH_HOLD_MS);
    }
  }

  function onPointerMove(event: PointerEvent): void {
    if (pressed?.pointerId === event.pointerId) {
      if (!setRayFromEvent(event)) return;
      const travel = Math.hypot(
        event.clientX - pressed.start.x,
        event.clientY - pressed.start.y
      );
      if (pressed.pointerType === "touch") {
        if (pressed.longPressSelected) return;
        const intent = resolveTouchIntent({
          selected: isSelected(pressed.performerIndex),
          heldMs: performance.now() - pressed.startedAt,
          travelPx: travel,
        });
        if (intent === "camera") {
          finishPointer(false);
          return;
        }
        if (intent === "drag") startDrag();
      } else if (
        getPointerIntent(pressed.start, {
          x: event.clientX,
          y: event.clientY,
        }) === "drag"
      ) {
        startDrag();
      }
      if (draggingIndex !== null) {
        event.preventDefault();
        const target = dragTarget();
        if (target && pressed) {
          const pointerPress = pressed;
          const anchorStart = pressed.startPositions.get(draggingIndex);
          if (!anchorStart) return;
          const constrainedTarget = event.shiftKey
            ? snapStagePositionToEightDirections(anchorStart, target)
            : target;
          const delta = clampGroupTranslation(
            [...pressed.startPositions.values()],
            {
              x: constrainedTarget.x - anchorStart.x,
              z: constrainedTarget.z - anchorStart.z,
            },
            options.stageBounds()
          );
          for (const [index, start] of pressed.startPositions) {
            options.viewer.performerManager.handleDrag(index, {
              x: start.x + delta.x,
              z: start.z + delta.z,
            });
          }
          scheduleDragDiagnostic(event, pointerPress);
        }
      }
      return;
    }
    if (options.viewer.isCameraDragging || activePointers.size > 0) return;
    const next = hitTest(event)?.performerIndex ?? null;
    if (next !== hoveredIndex) {
      hoveredIndex = next;
      options.canvas.style.cursor = next === null ? "" : "grab";
    }
  }

  function onPointerUp(event: PointerEvent): void {
    activePointers.delete(event.pointerId);
    if (emptyPress?.pointerId === event.pointerId) {
      const isClick =
        getPointerIntent(emptyPress.start, {
          x: event.clientX,
          y: event.clientY,
        }) === "click";
      if (emptyPress.placing) {
        if (isClick && placing && !options.viewer.isCameraDragging) {
          placeSelectedAt(event);
        }
        if (options.canvas.hasPointerCapture?.(event.pointerId))
          options.canvas.releasePointerCapture(event.pointerId);
      } else if (
        isClick &&
        !options.viewer.isCameraDragging &&
        !options.viewer.performerEditViewOpen
      ) {
        options.viewer.clearPerformerSelection();
        announceSelection(false);
      }
      emptyPress = null;
      return;
    }
    if (pressed?.pointerId !== event.pointerId) return;
    if (draggingIndex !== null) finishPointer(true);
    else if (!pressed.longPressSelected) {
      const additive =
        pressed.additive || options.viewer.performerSelectionMode;
      if (additive) {
        options.viewer.togglePerformerSelection(pressed.performerIndex);
      } else {
        options.viewer.replacePerformerSelection(pressed.performerIndex);
      }
      announceSelection(!options.viewer.performerSelectionMode && !additive);
      options.onHintDismissed?.();
      finishPointer(false);
    } else finishPointer(false);
  }

  function onPointerCancel(event: PointerEvent): void {
    activePointers.delete(event.pointerId);
    if (emptyPress?.pointerId === event.pointerId) emptyPress = null;
    if (pressed?.pointerId === event.pointerId) cancelDrag();
  }

  function onPointerLeave(): void {
    if (!pressed) {
      hoveredIndex = null;
      options.canvas.style.cursor = "";
    }
  }

  function onKeyDown(event: KeyboardEvent): void {
    const selected = options.viewer.selectedPerformerIndices;
    if (event.key === "Escape") {
      if (draggingIndex !== null) cancelDrag();
      else if (placing) {
        placing = false;
        if (emptyPress) {
          const pointerId = emptyPress.pointerId;
          emptyPress = null;
          if (options.canvas.hasPointerCapture?.(pointerId))
            options.canvas.releasePointerCapture(pointerId);
        }
      } else if (options.viewer.performerSelectionMode) {
        options.viewer.setPerformerSelectionMode(false);
      } else if (selected.length > 0) {
        options.viewer.clearPerformerSelection();
        announceSelection(false);
      } else return;
      // Consumed: cancel-drag and deselect must not also reach the viewer
      // shell's Escape handler, which closes the whole viewer.
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (selected.length === 0) return;
    const distance = event.altKey ? 0.05 : event.shiftKey ? 1 : 0.25;
    const controls = options.viewer.cameraChoreography.controls;
    const delta = resolveCameraRelativeNudge(
      event.key,
      controls?.azimuthAngle ?? 0,
      distance
    );
    if (!delta) return;
    const selectedPerformers = selected.flatMap((index) => {
      const performer = options.viewer.performerManager.performers[index];
      return performer ? [[index, performer] as const] : [];
    });
    if (selectedPerformers.length === 0) return;
    event.preventDefault();
    options.viewer.beginSpatialEdit();
    const clampedDelta = clampGroupTranslation(
      selectedPerformers.map(([, performer]) => performer.position),
      delta,
      options.stageBounds()
    );
    let finalPosition: StagePosition | null = null;
    for (const [index, performer] of selectedPerformers) {
      const next = {
        x: performer.position.x + clampedDelta.x,
        z: performer.position.z + clampedDelta.z,
      };
      options.viewer.performerManager.handleDrag(index, next);
      if (index === options.viewer.primaryPerformerIndex) finalPosition = next;
    }
    options.viewer.markFormationCustom();
    options.viewer.endSpatialEdit();
    announcement =
      selected.length === 1 && finalPosition
        ? `Performer ${(selected[0] ?? 0) + 1} moved to ${finalPosition.x.toFixed(2)}, ${finalPosition.z.toFixed(2)}`
        : `${selected.length} performers moved`;
    window.dispatchEvent(
      new CustomEvent("tka-performer-interaction-announcement", {
        detail: announcement,
      })
    );
  }

  function attach(): () => void {
    options.canvas.style.touchAction = "none";
    // Capture phase so this runs before the orbit controls' bubble-phase
    // pointerdown on the same canvas — otherwise controlstart fires first
    // and the camera-drag guard rejects every performer press.
    options.canvas.addEventListener("pointerdown", onPointerDown, {
      capture: true,
    });
    options.canvas.addEventListener("pointermove", onPointerMove);
    options.canvas.addEventListener("pointerup", onPointerUp);
    options.canvas.addEventListener("pointercancel", onPointerCancel);
    options.canvas.addEventListener("lostpointercapture", onPointerCancel);
    options.canvas.addEventListener("pointerleave", onPointerLeave);
    options.canvas.addEventListener("keydown", onKeyDown);
    return () => {
      clearHoldTimer();
      if (diagnosticFrame !== null) cancelAnimationFrame(diagnosticFrame);
      options.canvas.removeEventListener("pointerdown", onPointerDown, {
        capture: true,
      });
      options.canvas.removeEventListener("pointermove", onPointerMove);
      options.canvas.removeEventListener("pointerup", onPointerUp);
      options.canvas.removeEventListener("pointercancel", onPointerCancel);
      options.canvas.removeEventListener("lostpointercapture", onPointerCancel);
      options.canvas.removeEventListener("pointerleave", onPointerLeave);
      options.canvas.removeEventListener("keydown", onKeyDown);
      options.canvas.style.cursor = "";
    };
  }

  return {
    get placing() {
      return placing;
    },
    togglePlacement,
    takeMoveHint() {
      if (moveHintClaimed) return false;
      moveHintClaimed = true;
      return true;
    },
    get hoveredIndex() {
      return hoveredIndex;
    },
    get draggingIndex() {
      return draggingIndex;
    },
    cancelPointer: onPointerCancel,
    get announcement() {
      return announcement;
    },
    registerPickTarget(object: Object3D): () => void {
      pickTargets.add(object);
      return () => pickTargets.delete(object);
    },
    registerVisualPickTarget(
      performerIndex: number,
      object: Object3D
    ): () => void {
      visualPickTargets.set(performerIndex, object);
      // The rendered Character lives under this group on the application
      // thread, so its body capsules can be fitted from it when first needed.
      const source = createLiveBodyPick(object);
      bodyPickSources.set(performerIndex, source);
      return () => {
        if (visualPickTargets.get(performerIndex) === object)
          visualPickTargets.delete(performerIndex);
        if (bodyPickSources.get(performerIndex) === source)
          bodyPickSources.delete(performerIndex);
      };
    },
    /**
     * A performer's current world-space body capsules (see
     * `performer-body-pick.ts`), for a renderer whose Character is not on this
     * thread. The getter returns null while the body shape is unknown.
     */
    registerBodyPick(
      performerIndex: number,
      source: () => Float32Array | null
    ): () => void {
      bodyPickSources.set(performerIndex, source);
      return () => {
        if (bodyPickSources.get(performerIndex) === source)
          bodyPickSources.delete(performerIndex);
      };
    },
    attach,
  };
}

export type PerformerPointerInteraction = ReturnType<
  typeof createPerformerPointerInteraction
>;
