import {
  Color,
  HalfFloatType,
  LinearFilter,
  Matrix4,
  Mesh,
  Object3D,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  SpotLight,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
  type WebGLRenderer,
} from "three";
import {
  OCEAN_BOAT_BEAM,
  OCEAN_BOAT_LENGTH,
  OCEAN_SUN_DIRECTION,
  OCEAN_SURFACE_HEIGHT,
} from "./ocean-plaza-layout";

/**
 * The sun under water. One spot light stands far up the sun vector and lights
 * the whole shelf almost in parallel. Its light map is the caustic net: a
 * rippling web of bright lines drawn each frame into a small render target,
 * so the light itself ripples, and it ripples on everything it reaches: the
 * floor, the coral, the columns and the performer. The same light casts the
 * scene's one shadow. The net drifts along the sun's ground direction and the
 * boat's shadow is cut into it where the hull blocks the sun.
 */

export interface OceanSunlightTier {
  /** Caustic map edge in texels. */
  mapSize: number;
  /** Redraw the caustic map every Nth frame. */
  mapEvery: number;
  shadows: boolean;
  shadowMapSize: number;
}

export const OCEAN_SUNLIGHT_TIERS = {
  ultra: { mapSize: 1536, mapEvery: 1, shadows: true, shadowMapSize: 2048 },
  medium: { mapSize: 1024, mapEvery: 2, shadows: true, shadowMapSize: 1024 },
  low: { mapSize: 512, mapEvery: 3, shadows: false, shadowMapSize: 512 },
} as const satisfies Record<string, OceanSunlightTier>;

/** The light stands this far up the sun vector from the plaza centre. */
const SUN_DISTANCE = 70;
/** Size of one caustic cell on the floor, metres. */
export const OCEAN_CAUSTIC_CELL = 1.7;
/** One repeat of the caustic net on the ground, metres. */
export const OCEAN_CAUSTIC_PERIOD = 3.4;
/** The net fades to plain light beyond this radius, where fog takes over. */
const CAUSTIC_FADE_START = 22;
const SUN_COLOR = new Color("#f2fbff");
// The map averages 1.0 over the net, the value three.js uses outside it,
// so the edge of the map never shows as a seam on the far floor.
const SUN_INTENSITY = 2.1;

/** Coverage radius at the plaza centre for a plaza of the given radius. */
/**
 * The light map's state, for the sand that draws the net beyond the map's
 * edge: the map's projection (the light's shadow matrix, world to uv), its
 * real half-width, and the time it was last drawn at.
 */
export const oceanCausticUniforms = {
  uCausticMatrix: { value: new Matrix4() },
  uCausticTime: { value: 0 },
  uCausticCoverage: { value: 12 },
  uCausticDrift: { value: new Vector2(1, 0) },
  uCausticPeriod: { value: OCEAN_CAUSTIC_PERIOD },
  uCausticBase: { value: 0.55 },
  uCausticPeak: { value: 2.2 },
  uCausticFadeStart: { value: 22 },
};

export function oceanSunCoverage(plazaRadius: number): number {
  return Math.max(36, plazaRadius + 26);
}

/** The direction the net drifts in, on the ground: the way the light travels. */
export function oceanCausticDrift(sunDirection: Readonly<Vector3>): Vector2 {
  return new Vector2(-sunDirection.x, -sunDirection.z).normalize();
}

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// The caustic web is the classic iterated-sine water caustic. p is in caustic
// cells, so cell size stays fixed in metres whatever the coverage.
/**
 * The caustic net, shared by the light map and by the sand beyond it.
 * Points are in the light map's own metres: its uv, centred, times the
 * half-width it really covers on the ground. The map is projected through
 * the light's shadow camera, which is narrowed round the plaza for a sharp
 * shadow, so past that edge the sand draws the same net itself.
 */
export const OCEAN_CAUSTIC_GLSL = /* glsl */ `
  float oceanCaustic(vec2 p, float t) {
    const float TAU = 6.28318530718;
    vec2 q = mod(p * TAU, TAU) - 250.0;
    vec2 i = q;
    float c = 1.0;
    float inten = 0.005;
    for (int n = 0; n < 5; n++) {
      float tt = t * (1.0 - (3.5 / float(n + 1)));
      i = q + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
      c += 1.0 / length(vec2(q.x / (sin(i.x + tt) / inten), q.y / (cos(i.y + tt) / inten)));
    }
    c /= 5.0;
    c = 1.17 - pow(c, 1.4);
    return pow(abs(c), 8.0);
  }
  /** The sun the net lets through at a point, before any fade. */
  float oceanCausticLight(vec2 metres, float time, vec2 drift, float period, float base, float peak) {
    vec2 p = (metres + drift * time * 0.06) / period;
    float net = oceanCaustic(p, time * 0.45);
    // A second, finer layer drifting a little differently breaks the tiling.
    float fine = oceanCaustic(p * 1.9 + 0.37, time * 0.6 + 2.0);
    float web = clamp(net * 0.75 + fine * 0.4, 0.0, 2.5);
    return base + peak * web - base * 0.35;
  }
  /** 1 well inside the light map, 0 at its square edge, where the sand takes over. */
  float oceanCausticMapKeep(vec2 uv) {
    vec2 e = abs(uv - 0.5) * 2.0;
    return 1.0 - smoothstep(0.7, 0.94, max(e.x, e.y));
  }
  /** The net gives way to plain light far out, where the water takes over. */
  float oceanCausticReach(vec2 metres, float fadeStart) {
    return 1.0 - smoothstep(fadeStart, fadeStart + 10.0, length(metres));
  }
`;

const FRAGMENT = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform float uTime;
  uniform float uCoverage;
  uniform float uPeriod;
  uniform vec2 uDrift;
  uniform float uFadeStart;
  uniform vec4 uBoat;      // xy centre (uv), z half-length (uv), w half-beam (uv)
  uniform vec2 uBoatAxis;  // unit axis of the hull in uv
  uniform float uBase;
  uniform float uPeak;
  ${OCEAN_CAUSTIC_GLSL}

  void main() {
    vec2 metres = (vUv - 0.5) * 2.0 * uCoverage;
    float fade = oceanCausticMapKeep(vUv) * oceanCausticReach(metres, uFadeStart);
    float light = mix(1.0, oceanCausticLight(metres, uTime, uDrift, uPeriod, uBase, uPeak), fade);
    // The hull's shadow: a soft-edged ellipse along the boat's axis.
    vec2 rel = vUv - uBoat.xy;
    vec2 local = vec2(dot(rel, uBoatAxis), dot(rel, vec2(-uBoatAxis.y, uBoatAxis.x)));
    float hull = length(local / max(uBoat.zw, vec2(1e-5)));
    float shade = smoothstep(1.35, 0.7, hull);
    // The map ends where the light's narrowed frustum ends (three.js projects
    // a spot light's map through its shadow camera), and outside it the
    // light is plain. The shadow fades with the net, so the map's edge never
    // cuts it into a hard dark wedge on the sand.
    light *= 1.0 - 0.82 * shade * fade;
    gl_FragColor = vec4(vec3(light), 1.0);
  }
`;

export interface OceanSunlight {
  /** The light, its target, and nothing else; add to the ground group. */
  object: Object3D;
  light: SpotLight;
  /** The vector everything sunlit reads. */
  readonly sunDirection: Readonly<Vector3>;
  readonly coverage: number;
  readonly mapMaterial: ShaderMaterial;
  setPlazaRadius(plazaRadius: number): void;
  /** Where the boat floats (ground coordinates), so its shadow follows. */
  setBoat(x: number, z: number, yaw: number): void;
  setShadows(enabled: boolean): void;
  update(deltaSeconds: number, motionScale: number): void;
  dispose(): void;
}

export function createOceanSunlight(options: {
  renderer: WebGLRenderer;
  tier: OceanSunlightTier;
  plazaRadius: number;
  sunDirection?: Readonly<Vector3>;
}): OceanSunlight {
  const sunDirection = options.sunDirection ?? OCEAN_SUN_DIRECTION;
  const tier = options.tier;
  const object = new Object3D();
  object.name = "OceanSunlight";

  const target = new Object3D();
  target.name = "OceanSunTarget";
  const light = new SpotLight(SUN_COLOR, SUN_INTENSITY, 0, 0.5, 0.18, 0);
  light.name = "OceanSunLight";
  light.target = target;
  light.position.copy(sunDirection).multiplyScalar(SUN_DISTANCE);

  const renderTarget = new WebGLRenderTarget(tier.mapSize, tier.mapSize, {
    type: HalfFloatType,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: false,
    generateMipmaps: false,
  });
  renderTarget.texture.name = "OceanCausticMap";
  light.map = renderTarget.texture;

  const drift = oceanCausticDrift(sunDirection);
  const mapMaterial = new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uCoverage: { value: 12 },
      uPeriod: { value: OCEAN_CAUSTIC_PERIOD },
      uDrift: { value: drift },
      uFadeStart: { value: CAUSTIC_FADE_START },
      uBoat: { value: new Vector4(-10, -10, 0, 0) },
      uBoatAxis: { value: new Vector2(1, 0) },
      uBase: { value: 0.55 },
      uPeak: { value: 2.2 },
    },
  });
  const quad = new Mesh(new PlaneGeometry(2, 2), mapMaterial);
  quad.frustumCulled = false;
  const mapScene = new Scene();
  mapScene.add(quad);
  const mapCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

  let coverage = 36;
  let frame = 0;
  let mapDrawn = false;
  const boat = { x: 0, z: 0, yaw: 0, set: false };
  const scratch = new Vector3();
  const scratchB = new Vector3();

  function setShadows(enabled: boolean): void {
    light.castShadow = enabled && tier.shadows;
    if (!light.castShadow) return;
    light.shadow.mapSize.set(tier.shadowMapSize, tier.shadowMapSize);
    light.shadow.bias = -0.0004;
    light.shadow.normalBias = 0.035;
    light.shadow.radius = 4;
    light.shadow.blurSamples = 12;
  }

  function setPlazaRadius(plazaRadius: number): void {
    coverage = oceanSunCoverage(plazaRadius);
    light.angle = Math.atan(coverage / SUN_DISTANCE) * 1.08;
    light.shadow.camera.near = SUN_DISTANCE - 40;
    light.shadow.camera.far = SUN_DISTANCE + 50;
    // The shadow only needs the plaza and its edge: narrowing its frustum
    // keeps the performer's shadow fine enough to soften, not blocky.
    const shadowReach = Math.atan((plazaRadius + 7) / SUN_DISTANCE);
    light.shadow.focus = Math.min(1, shadowReach / light.angle);
    light.shadow.camera.updateProjectionMatrix();
    // The map is projected through that narrowed frustum (three.js), so it
    // covers this half-width on the ground, not the cone's.
    const footprint = SUN_DISTANCE * Math.tan(light.angle * light.shadow.focus);
    mapMaterial.uniforms.uCoverage!.value = footprint;
    oceanCausticUniforms.uCausticCoverage.value = footprint;
  }

  /**
   * Project a ground-group point into the light map's uv, as three.js does:
   * spotLightMatrix times the world position, divided by w (applyMatrix4
   * divides).
   */
  function toMapUv(local: Vector3, out: Vector3): Vector3 {
    const parent = object.parent;
    out.copy(local);
    if (parent) {
      parent.updateWorldMatrix(true, false);
      parent.localToWorld(out);
    }
    light.updateMatrixWorld(true);
    target.updateMatrixWorld(true);
    light.shadow.updateMatrices(light);
    return out.applyMatrix4(light.shadow.matrix);
  }

  function updateBoatShadow(): void {
    if (!boat.set) return;
    // The hull floats at the surface: project bow and stern into the map.
    const half = OCEAN_BOAT_LENGTH / 2;
    const ax = Math.cos(boat.yaw);
    const az = -Math.sin(boat.yaw);
    const bow = toMapUv(
      scratch.set(boat.x + ax * half, OCEAN_SURFACE_HEIGHT, boat.z + az * half),
      scratch
    );
    const stern = toMapUv(
      scratchB.set(boat.x - ax * half, OCEAN_SURFACE_HEIGHT, boat.z - az * half),
      scratchB
    );
    const axis = new Vector2(bow.x - stern.x, bow.y - stern.y);
    const halfLength = axis.length() / 2;
    axis.normalize();
    const uniforms = mapMaterial.uniforms;
    (uniforms.uBoat!.value as Vector4).set(
      (bow.x + stern.x) / 2,
      (bow.y + stern.y) / 2,
      halfLength,
      halfLength * (OCEAN_BOAT_BEAM / OCEAN_BOAT_LENGTH)
    );
    (uniforms.uBoatAxis!.value as Vector2).copy(axis);
  }

  function drawMap(): void {
    const renderer = options.renderer as WebGLRenderer & {
      setRenderTarget?: WebGLRenderer["setRenderTarget"];
    };
    if (typeof renderer.setRenderTarget !== "function") return;
    const previous = renderer.getRenderTarget();
    const previousAutoClear = renderer.autoClear;
    const previousXr = renderer.xr?.enabled ?? false;
    if (renderer.xr) renderer.xr.enabled = false;
    renderer.autoClear = true;
    renderer.setRenderTarget(renderTarget);
    renderer.render(mapScene, mapCamera);
    renderer.setRenderTarget(previous);
    renderer.autoClear = previousAutoClear;
    if (renderer.xr) renderer.xr.enabled = previousXr;
    mapDrawn = true;
    oceanCausticUniforms.uCausticTime.value = mapMaterial.uniforms.uTime!.value as number;
  }

  // The sand beyond the map reads the map's own projection, kept current by
  // three.js each frame while the light carries a map.
  oceanCausticUniforms.uCausticMatrix.value = light.shadow.matrix;
  oceanCausticUniforms.uCausticDrift.value.copy(drift);
  oceanCausticUniforms.uCausticFadeStart.value = CAUSTIC_FADE_START;
  setPlazaRadius(options.plazaRadius);
  setShadows(true);
  object.add(light, target);

  return {
    object,
    light,
    sunDirection,
    get coverage() {
      return coverage;
    },
    mapMaterial,
    setPlazaRadius,
    setBoat(x, z, yaw) {
      boat.x = x;
      boat.z = z;
      boat.yaw = yaw;
      boat.set = true;
    },
    setShadows,
    update(deltaSeconds, motionScale) {
      mapMaterial.uniforms.uTime!.value += deltaSeconds * Math.max(0, motionScale);
      frame += 1;
      // With motion off the net is drawn once and then held.
      const due = motionScale > 0 ? frame % tier.mapEvery === 0 : !mapDrawn;
      if (!due) return;
      updateBoatShadow();
      drawMap();
    },
    dispose() {
      renderTarget.dispose();
      mapMaterial.dispose();
      quad.geometry.dispose();
      light.shadow.map?.dispose();
      light.dispose();
      object.clear();
    },
  };
}
