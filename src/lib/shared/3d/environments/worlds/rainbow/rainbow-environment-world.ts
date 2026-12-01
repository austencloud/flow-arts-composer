import {
  AdditiveBlending,
  BackSide,
  Color,
  DirectionalLight,
  DoubleSide,
  FogExp2,
  Group,
  HemisphereLight,
  InstancedMesh,
  Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  PointLight,
  ShaderMaterial,
  SphereGeometry,
  SpotLight,
  Points,
  Vector3,
  BufferGeometry as GlowGeometry,
  Float32BufferAttribute,
  type BufferGeometry,
  type Camera,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import {
  createDefaultRainbowConfig,
  type RainbowSceneConfig,
} from "../../domain/models/scene-configs/rainbow-scene-config";
import { createPrideBoardwalk, createPrideDeck } from "./pride-deck";
import { createPrideHaloMaterial } from "./pride-materials";
import {
  getPrideBoardwalkDirection,
  getPrideCanopyScale,
  getPrideDeckRadius,
  getPrideKeyDirection,
  getPrideKeyLampBase,
  getPridePushDistance,
  getPrideSailCorners,
  prideRimPoint,
  PRIDE_BANK_NEAREST,
  PRIDE_DECK_RADIUS,
  PRIDE_DECK_TOP,
  PRIDE_KEY_LAMP_HEAD_HEIGHT,
  PRIDE_KEY_LAMPS,
  PRIDE_KEY_TARGET_HEIGHT,
  PRIDE_RIM_POST_AZIMUTHS,
  PRIDE_RIM_POST_OFFSET,
  PRIDE_SAIL_COLORS,
  PRIDE_SHADOW_LAMP_INDEX,
  PRIDE_SUNSET_DIRECTION,
} from "./pride-lakeside-layout";
import {
  createPrideBeams,
  createPrideCampLights,
  createPrideFestoons,
  createPrideFireflies,
  createPrideFloatingLanterns,
  placePrideTemplate,
} from "./pride-lights";
import {
  addPrideDeckGrain,
  addPridePlantWind,
  createPrideFarShoreMaterial,
  createPrideSailMaterial,
  type PrideSailMaterial,
} from "./pride-materials";
import {
  PRIDE_MIRROR_COPY_FRAGMENT,
  PRIDE_MIRROR_COPY_VERTEX,
  PRIDE_MIRROR_WATER_FRAGMENT,
  PRIDE_SKY_FRAGMENT,
  PRIDE_SKY_VERTEX,
  PRIDE_SKY_WATER_FRAGMENT,
  PRIDE_SKY_WATER_VERTEX,
  PRIDE_WATER_VERTEX,
} from "./pride-world-shaders";

/**
 * Pride: a lakeside festival stage at blue hour, under six lit sails.
 *
 * The authored model (`scripts/build-pride-lakeside.py`) carries the masts and
 * sails, the landing and its benches, reeds, the bank, the far shore and a few
 * templates. This world lays the round deck and the boardwalk for the cast's
 * size, places the edge things at their distance from the rim, hangs the
 * festoons, lights the lamps and draws the lake by quality tier: a real mirror
 * on high, mirrored copies of the bright things on the lower tiers.
 */

export const RAINBOW_VENUE_URL = "/models/rainbow/pride-lakeside.glb";
/** The authored solo deck radius. */
export const RAINBOW_COURT_RADIUS = PRIDE_DECK_RADIUS;

export type PrideQualityTier = "low" | "medium" | "high";

export interface RainbowEnvironmentWorldOptions {
  config?: RainbowSceneConfig;
  groundY: number;
  stageRadius?: number;
  stageRadiusGrowth?: number;
  worldYOffset?: number;
  motionScale?: number;
  reflectionResolution?: number;
  qualityTier?: PrideQualityTier;
}

export interface RainbowEnvironmentWorld {
  root: Group;
  fog: FogExp2;
  background: Color;
  update(deltaSeconds: number, elapsedSeconds: number, camera: Camera): void;
  setLayout(
    groundY: number,
    stageRadius: number,
    stageRadiusGrowth: number,
    worldYOffset?: number
  ): void;
  setMotionScale(scale: number): void;
  setConfig(config?: RainbowSceneConfig): void;
  setQualityTier(tier: PrideQualityTier): void;
  getDeckRadius(): number;
  dispose(): void;
}

/** How much larger than the authored solo deck the cast's deck is. */
export function getRainbowVenueScale(
  stageRadius: number,
  minimumRadius: number,
  stageRadiusGrowth = 0
): number {
  return (
    getPrideDeckRadius(stageRadius, minimumRadius, stageRadiusGrowth) /
    PRIDE_DECK_RADIUS
  );
}

const SAIL_GLOW = 0.85;
const KEY_COLOUR = new Color("#ffd2a0");
const KEY_INTENSITY = 42;
const WATER_DEEP = new Color(0.006, 0.01, 0.03);
const WATER_KEY = new Color(1.0, 0.72, 0.42).multiplyScalar(0.8);
const MIRROR_STRETCH = 1.25;

interface MirrorCopy {
  copy: Mesh;
  source: () => Mesh;
}

function materialsOf(mesh: Mesh): Material[] {
  return Array.isArray(mesh.material) ? mesh.material : [mesh.material];
}

export function createRainbowEnvironmentWorld(
  options: RainbowEnvironmentWorldOptions,
  venue: Object3D
): RainbowEnvironmentWorld {
  let config = options.config ?? createDefaultRainbowConfig();
  let tier: PrideQualityTier = options.qualityTier ?? "high";
  const root = new Group();
  root.name = "rainbow-environment-world";
  // The stage group's origin is the still water level under the performer.
  const ground = new Group();
  ground.name = "rainbow-pavilion-layout";
  root.add(ground);
  const canopy = new Group();
  canopy.name = "rainbow-canopy";
  ground.add(canopy);
  venue.name ||= "rainbow-lakeside-venue";
  ground.add(venue);
  const fog = new FogExp2(config.fog.color, config.fog.density);
  const background = new Color(config.fog.color);
  const time = { value: 0 };
  const waterTime = { value: 0 };
  const waterY = { value: 0 };
  let motionScale = options.motionScale ?? 1;
  const replaced = new Set<Material>();

  // ---- The authored model: sort its nodes by role.
  const templates = new Group();
  const pushed: { node: Object3D; base: Vector3; direction: Vector3 }[] = [];
  const sails: { node: Object3D; sail: PrideSailMaterial; index: number }[] =
    [];
  const swayClones = new Map<string, MeshStandardMaterial>();
  for (const child of [...venue.children]) {
    const role = child.userData.prRole as string | undefined;
    if (role === "template") {
      venue.remove(child);
      templates.add(child);
    } else if (role === "push") {
      pushed.push({
        node: child,
        base: child.position.clone(),
        direction: new Vector3(
          Number(child.userData.pushX) || 0,
          0,
          Number(child.userData.pushZ) || 0
        ).normalize(),
      });
    } else if (role === "mast" || role === "sail") {
      canopy.add(child);
    }
  }

  const processMesh = (object: Object3D) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh) return;
    const swaying = Boolean(mesh.geometry.getAttribute("_sway"));
    const next = materialsOf(mesh).map((material) => {
      const name = material.name;
      const standard = material as MeshStandardMaterial;
      const sailMatch = /^PR_Sail_(\d)/.exec(name);
      if (sailMatch) {
        const index = Number(sailMatch[1]);
        const sail = createPrideSailMaterial(
          new Color(PRIDE_SAIL_COLORS[index] ?? "#ffffff"),
          time,
          SAIL_GLOW * config.platform.glowIntensity
        );
        sail.material.vertexColors = standard.vertexColors;
        const node = mesh.userData.prRole === "sail" ? mesh : mesh.parent!;
        node.userData.prideSail = sail;
        mesh.userData.prideSail = sail;
        sails.push({ node: mesh, sail, index });
        replaced.add(material);
        return sail.material;
      }
      if (/^PR_UpLight_(\d)/.test(name)) {
        const index = Number(/^PR_UpLight_(\d)/.exec(name)![1]);
        replaced.add(material);
        const lens = new MeshBasicMaterial({
          color: new Color(PRIDE_SAIL_COLORS[index] ?? "#ffffff")
            .multiplyScalar(2.4)
            .lerp(new Color(2.4, 2.2, 2.0), 0.35),
        });
        lens.name = name;
        return lens;
      }
      if (name === "PR_FarShore") {
        const node = mesh.userData.prRole === "far" ? mesh : mesh.parent!;
        replaced.add(material);
        return createPrideFarShoreMaterial(
          Number(node.userData.prLayer) || 0,
          PRIDE_SUNSET_DIRECTION as Vector3
        );
      }
      if (swaying && standard.isMeshStandardMaterial) {
        const amplitude =
          name === "PR_Reed" ? 0.07 : name === "PR_Bunting" ? 0.06 : 0.04;
        let clone = swayClones.get(material.uuid);
        if (!clone) {
          clone = standard.clone();
          addPridePlantWind(clone, time, amplitude, `pride-wind-${name}-v1`);
          swayClones.set(material.uuid, clone);
          replaced.add(material);
        }
        return clone;
      }
      if (name === "PR_PaperLantern" && standard.isMeshStandardMaterial) {
        standard.emissive.setRGB(1.0, 0.52, 0.18);
        standard.emissiveIntensity = 1.6;
      } else if (name === "PR_KeyLampLens" && standard.isMeshStandardMaterial) {
        standard.emissive.set("#fff0d8");
        standard.emissiveIntensity = 4;
      } else if (name === "PR_Fixture" && standard.isMeshStandardMaterial) {
        // Lamp cans and stands: dark gunmetal with a faint sheen, so a key
        // lamp seen from behind reads as a fixture rather than a black hole.
        standard.color.set("#4a4e58");
        standard.metalness = 0.35;
        standard.roughness = 0.45;
        standard.emissive.set("#151821");
        standard.emissiveIntensity = 1;
      } else if (name === "PR_DeckWood" && standard.isMeshStandardMaterial) {
        addPrideDeckGrain(standard);
      }
      return material;
    });
    mesh.material = Array.isArray(mesh.material) ? next : next[0]!;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
  };
  venue.traverse(processMesh);
  canopy.traverse(processMesh);
  for (const name of ["PR_Push_Landing", "PR_Push_Steps"])
    venue.getObjectByName(name)?.traverse((object) => {
      object.receiveShadow = true;
    });

  // ---- Runtime deck, boardwalk and fixtures.
  const deck = createPrideDeck();
  ground.add(deck.group);
  const boardwalk = createPrideBoardwalk();
  ground.add(boardwalk.group);

  const template = (name: string) => templates.getObjectByName(name);
  const lamps = PRIDE_KEY_LAMPS.map((_, index) => {
    const stand = placePrideTemplate(template("PR_TPL_KeyLampStand"));
    stand.name = `rainbow-key-lamp-${index}-stand`;
    const head = placePrideTemplate(template("PR_TPL_KeyLampHead"));
    head.name = `rainbow-key-lamp-${index}-head`;
    const light = new SpotLight(
      KEY_COLOUR,
      KEY_INTENSITY,
      16,
      0.62,
      0.75,
      2
    );
    light.name = `rainbow-key-lamp-${index}-light`;
    light.target.name = `rainbow-key-lamp-${index}-target`;
    ground.add(stand, head, light, light.target);
    return { stand, head, light };
  });
  // A soft glow round each lamp head, so the lamps read as lit from any side.
  const lampGlowGeometry = new GlowGeometry();
  lampGlowGeometry.setAttribute(
    "position",
    new Float32BufferAttribute(new Float32Array(lamps.length * 3), 3)
  );
  lampGlowGeometry.setAttribute(
    "aPhase",
    new Float32BufferAttribute(new Float32Array(lamps.length).fill(-1), 1)
  );
  const lampGlowMaterial = createPrideHaloMaterial(new Color("#ffb878"), 0.6);
  const lampGlow = new Points(lampGlowGeometry, lampGlowMaterial);
  lampGlow.name = "rainbow-key-lamp-glow";
  lampGlow.frustumCulled = false;
  ground.add(lampGlow);
  // A warm wash from high over the middle, no shadow. Near nothing on the
  // default deck; it carries the planks once the cast outgrows the key pool.
  const deckFill = new PointLight(KEY_COLOUR, 0, 30, 2);
  deckFill.name = "rainbow-deck-fill";
  ground.add(deckFill);
  const shadowLamp = lamps[PRIDE_SHADOW_LAMP_INDEX]!.light;
  shadowLamp.shadow.mapSize.set(1024, 1024);
  shadowLamp.shadow.bias = -0.0004;
  shadowLamp.shadow.normalBias = 0.02;
  shadowLamp.shadow.camera.near = 0.3;
  shadowLamp.shadow.camera.far = 14;

  const rimPosts = PRIDE_RIM_POST_AZIMUTHS.map((_, index) => {
    const post = placePrideTemplate(template("PR_TPL_RimPost"));
    post.name = `rainbow-rim-post-${index}`;
    ground.add(post);
    return post;
  });

  const festoons = createPrideFestoons(time);
  ground.add(festoons.group);
  const beams = createPrideBeams();
  ground.add(beams.group);
  const campLights = createPrideCampLights(time);
  ground.add(campLights.group);
  const lanterns = createPrideFloatingLanterns(
    template("PR_TPL_FloatLantern"),
    time
  );
  ground.add(lanterns.group);
  const fireflies = createPrideFireflies(26, time);
  ground.add(fireflies.group);

  // Coloured light reaches the performer only from behind, as rim and spill
  // from the sails' side.
  const rimLights = (
    [
      [-30, "#ff4f8a"],
      [30, "#4f6dff"],
    ] as const
  ).map(([azimuth, colour]) => {
    const light = new PointLight(colour, 9, 12, 2);
    light.name = `rainbow-rim-light-${azimuth < 0 ? "left" : "right"}`;
    light.userData.azimuth = azimuth;
    ground.add(light);
    return light;
  });
  const hemisphere = new HemisphereLight(
    config.hemisphereLight.skyColor,
    config.hemisphereLight.groundColor,
    config.hemisphereLight.intensity
  );
  ground.add(hemisphere);
  // The last of the dusk: a cool back light from the sunset side, no shadow.
  const dusk = new DirectionalLight("#7f9ce6", 0.35);
  dusk.name = "rainbow-dusk-back-light";
  dusk.position.set(
    PRIDE_SUNSET_DIRECTION.x * 30,
    9,
    PRIDE_SUNSET_DIRECTION.z * 30
  );
  ground.add(dusk, dusk.target);

  // ---- Sky.
  const skySunset = { value: (PRIDE_SUNSET_DIRECTION as Vector3).clone() };
  const sky = new Mesh(
    new SphereGeometry(450, 32, 20),
    new ShaderMaterial({
      name: "PR_Sky",
      uniforms: { uTime: time, uSunset: skySunset },
      vertexShader: PRIDE_SKY_VERTEX,
      fragmentShader: PRIDE_SKY_FRAGMENT,
      side: BackSide,
      depthWrite: false,
      fog: false,
    })
  );
  sky.name = "rainbow-sky-gradient";
  sky.renderOrder = -1;
  sky.frustumCulled = false;
  root.add(sky);

  // ---- Lake.
  const lakeGeometry = new PlaneGeometry(900, 900);
  const skyWater = new ShaderMaterial({
    name: "PR_SkyWater",
    uniforms: {
      uTime: { value: 0 },
      uDeep: { value: WATER_DEEP.clone() },
      uKeyDirection: { value: getPrideKeyDirection() },
      uKeyColor: { value: WATER_KEY.clone() },
      uSunset: { value: (PRIDE_SUNSET_DIRECTION as Vector3).clone() },
    },
    vertexShader: PRIDE_SKY_WATER_VERTEX,
    fragmentShader: PRIDE_SKY_WATER_FRAGMENT,
  });
  let lake: Mesh = new Mesh(lakeGeometry, skyWater);
  let reflector: Reflector | null = null;
  let keyDirection = getPrideKeyDirection();

  function makeLake(nextTier: PrideQualityTier) {
    if (lake.parent) ground.remove(lake);
    if (reflector) {
      reflector.dispose();
      reflector = null;
    }
    if (nextTier === "high") {
      const resolution = options.reflectionResolution ?? 512;
      reflector = new Reflector(lakeGeometry, {
        clipBias: 0.003,
        textureWidth: resolution,
        textureHeight: resolution,
        color: new Color("#b8c4e0"),
        shader: {
          name: "PrideMirrorWater",
          uniforms: {
            color: { value: null },
            tDiffuse: { value: null },
            textureMatrix: { value: null },
            uTime: { value: 0 },
            uDeep: { value: WATER_DEEP.clone() },
            uKeyDirection: { value: new Vector3() },
            uKeyColor: { value: WATER_KEY.clone() },
            uWaterY: { value: 0 },
          },
          vertexShader: PRIDE_WATER_VERTEX,
          fragmentShader: PRIDE_MIRROR_WATER_FRAGMENT,
        },
      });
      lake = reflector;
    } else {
      lake = new Mesh(lakeGeometry, skyWater);
    }
    lake.name = "rainbow-lake";
    lake.rotation.x = -Math.PI / 2;
    lake.renderOrder = -0.5;
    ground.add(lake);
    setLakeUniforms();
  }

  function setLakeUniforms() {
    const uniforms = (lake.material as ShaderMaterial).uniforms;
    if (uniforms.uTime) uniforms.uTime.value = waterTime.value;
    if (uniforms.uKeyDirection)
      (uniforms.uKeyDirection.value as Vector3).copy(keyDirection);
    if (uniforms.uWaterY) uniforms.uWaterY.value = waterY.value;
  }

  // ---- Mirrored copies of the bright things, for the tiers without a mirror.
  const mirrors: MirrorCopy[] = [];
  const mirrorGroup = new Group();
  mirrorGroup.name = "rainbow-mirror-copies";
  root.add(mirrorGroup);
  function addMirror(
    source: () => Mesh,
    colour: Color,
    strength: number,
    sway: boolean
  ) {
    const first = source();
    const material = new ShaderMaterial({
      name: "PR_MirrorCopy",
      uniforms: {
        uTime: waterTime,
        uSwayTime: time,
        uWaterY: waterY,
        uColor: { value: colour },
        uStrength: { value: strength },
      },
      defines: sway ? { PRIDE_SWAY: "" } : {},
      vertexShader: PRIDE_MIRROR_COPY_VERTEX,
      fragmentShader: PRIDE_MIRROR_COPY_FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: AdditiveBlending,
    });
    const instanced = (first as InstancedMesh).isInstancedMesh === true;
    const copy = instanced
      ? new InstancedMesh(first.geometry, material, 1)
      : new Mesh(first.geometry, material);
    copy.name = `rainbow-mirror-${first.name}`;
    copy.matrixAutoUpdate = false;
    copy.matrixWorldAutoUpdate = false;
    copy.frustumCulled = false;
    copy.renderOrder = 1;
    mirrorGroup.add(copy);
    mirrors.push({ copy, source });
  }
  for (const { node, index } of sails)
    addMirror(
      () => node as Mesh,
      new Color(PRIDE_SAIL_COLORS[index] ?? "#ffffff").multiplyScalar(0.55),
      1,
      true
    );
  addMirror(() => festoons.bulbs, new Color(1.0, 0.62, 0.28), 1.2, false);
  for (const lantern of lanterns.lanterns)
    lantern.traverse((object) => {
      const mesh = object as Mesh;
      if (
        mesh.isMesh &&
        materialsOf(mesh).some((m) => m.name === "PR_PaperLantern")
      )
        addMirror(() => mesh, new Color(1.0, 0.5, 0.18), 1.0, false);
    });

  const mirrorMatrix = new Matrix4();
  const stretch = new Matrix4();
  const lift = new Matrix4();
  function syncWorld() {
    root.updateMatrixWorld(true);
    waterY.value = ground.getWorldPosition(new Vector3()).y;
    for (const { sail, index } of sails) {
      const corners = getPrideSailCorners(index, deckRadius);
      sail.glowCentre.value.copy(ground.localToWorld(corners.glowCentre));
      sail.upLight.value.copy(ground.localToWorld(corners.upLight));
    }
    setLakeUniforms();
    if (tier === "high") return;
    mirrorMatrix
      .makeTranslation(0, waterY.value, 0)
      .multiply(stretch.makeScale(1, -MIRROR_STRETCH, 1))
      .multiply(lift.makeTranslation(0, -waterY.value, 0));
    for (const { copy, source } of mirrors) {
      const from = source();
      if (copy.geometry !== from.geometry) copy.geometry = from.geometry;
      if ((from as InstancedMesh).isInstancedMesh) {
        const instanced = copy as InstancedMesh;
        instanced.instanceMatrix = (from as InstancedMesh).instanceMatrix;
        instanced.count = (from as InstancedMesh).count;
      }
      from.updateWorldMatrix(true, false);
      copy.matrixWorld.multiplyMatrices(mirrorMatrix, from.matrixWorld);
    }
  }

  function applyTier(nextTier: PrideQualityTier) {
    tier = nextTier;
    makeLake(tier);
    for (const { copy } of mirrors) copy.visible = tier !== "high";
    shadowLamp.castShadow = tier !== "low";
    deck.setShadows(tier !== "low");
  }

  // ---- Layout.
  let disposed = false;
  let deckRadius = PRIDE_DECK_RADIUS;
  let layout: [number, number, number, number] = [
    options.groundY,
    options.stageRadius ?? 3,
    options.stageRadiusGrowth ?? 0,
    options.worldYOffset ?? 0,
  ];
  const chest = new Vector3();
  function setLayout(
    groundY: number,
    stageRadius: number,
    growth: number,
    worldYOffset = 0
  ) {
    if (disposed) return;
    layout = [groundY, stageRadius, growth, worldYOffset];
    deckRadius = getPrideDeckRadius(
      stageRadius,
      config.platform.radius,
      growth
    );
    const push = getPridePushDistance(deckRadius);
    ground.position.y =
      groundY + worldYOffset + config.platform.height - PRIDE_DECK_TOP;
    root.updateMatrixWorld(true);

    deck.setRadius(deckRadius);
    deck.group.visible = config.platform.enabled;
    boardwalk.setRadius(deckRadius);
    const { horizontal, vertical } = getPrideCanopyScale(deckRadius);
    canopy.scale.set(horizontal, vertical, horizontal);
    for (const { node, base, direction } of pushed)
      node.position.copy(base).addScaledVector(direction, push);

    chest.set(0, PRIDE_DECK_TOP + PRIDE_KEY_TARGET_HEIGHT, 0);
    lamps.forEach(({ stand, head, light }, index) => {
      const base = getPrideKeyLampBase(index, deckRadius);
      stand.position.copy(base);
      stand.rotation.set(0, Math.atan2(-base.x, -base.z), 0);
      head.position.set(
        base.x,
        PRIDE_DECK_TOP + PRIDE_KEY_LAMP_HEAD_HEIGHT,
        base.z
      );
      head.lookAt(ground.localToWorld(chest.clone()));
      light.position.copy(head.position);
      light.target.position.copy(chest);
      // The key pool grows with the stage: more reach, a wider cone and
      // enough power that the far side of the cast still reads.
      const grow = Math.max(1, deckRadius / PRIDE_DECK_RADIUS);
      light.intensity = KEY_INTENSITY * grow * grow;
      light.distance = Math.max(16, deckRadius * 2 + 8);
      light.angle = Math.min(0.95, 0.62 + 0.035 * (deckRadius - PRIDE_DECK_RADIUS));
      const glow = lampGlowGeometry.getAttribute("position");
      glow.setXYZ(index, head.position.x, head.position.y, head.position.z);
      glow.needsUpdate = true;
    });
    const spread = Math.max(0, deckRadius - PRIDE_DECK_RADIUS);
    deckFill.position.set(0, PRIDE_DECK_TOP + 3 + deckRadius * 0.6, 0);
    deckFill.intensity = spread * spread * 2.2;
    deckFill.distance = deckRadius * 3 + 10;
    keyDirection = getPrideKeyDirection(deckRadius);
    rimPosts.forEach((post, index) => {
      post.position.copy(
        prideRimPoint(
          PRIDE_RIM_POST_AZIMUTHS[index] ?? 0,
          deckRadius,
          PRIDE_RIM_POST_OFFSET
        ).setY(PRIDE_DECK_TOP)
      );
    });
    const rimGrow = Math.max(1, (deckRadius + 0.8) / (PRIDE_DECK_RADIUS + 0.8));
    for (const light of rimLights) {
      light.intensity = 9 * rimGrow * rimGrow;
      light.distance = Math.max(12, (deckRadius + 0.8) * 2.4);
      light.position.copy(
        prideRimPoint(light.userData.azimuth as number, deckRadius, 0.8).setY(
          PRIDE_DECK_TOP + 2.6
        )
      );
    }
    festoons.setRadius(deckRadius);
    beams.setRadius(deckRadius);
    lanterns.setRadius(deckRadius);
    const walk = getPrideBoardwalkDirection();
    const side = new Vector3(walk.z, 0, -walk.x);
    fireflies.setAnchors([
      prideRimPoint(-112, deckRadius, 3.6),
      prideRimPoint(-96, deckRadius, 4.4),
      prideRimPoint(-62, deckRadius, 3.4),
      prideRimPoint(-52, deckRadius, 4.6),
      walk.clone().multiplyScalar(PRIDE_BANK_NEAREST).addScaledVector(side, 3.4),
      walk.clone().multiplyScalar(PRIDE_BANK_NEAREST).addScaledVector(side, -3.2),
    ]);
    syncWorld();
  }

  applyTier(tier);
  setLayout(...layout);

  function disposeAll() {
    const geometries = new Set<BufferGeometry>();
    const materials = new Set<Material>(replaced);
    const instanced: InstancedMesh[] = [];
    const collect = (object: Object3D) =>
      object.traverse((child) => {
        const mesh = child as Mesh;
        if ((mesh as unknown as InstancedMesh).isInstancedMesh)
          instanced.push(mesh as unknown as InstancedMesh);
        if (mesh.geometry) geometries.add(mesh.geometry);
        if (mesh.material)
          for (const material of materialsOf(mesh)) materials.add(material);
      });
    collect(root);
    collect(templates);
    for (const mesh of instanced) mesh.dispose();
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
  }

  return {
    root,
    fog,
    background,
    setLayout,
    setMotionScale(scale) {
      motionScale = scale;
    },
    setQualityTier(nextTier) {
      if (disposed || nextTier === tier) return;
      applyTier(nextTier);
      syncWorld();
    },
    getDeckRadius: () => deckRadius,
    setConfig(next) {
      if (disposed) return;
      config = next ?? createDefaultRainbowConfig();
      fog.color.set(config.fog.color);
      fog.density = config.fog.density;
      background.set(config.fog.color);
      hemisphere.color.set(config.hemisphereLight.skyColor);
      hemisphere.groundColor.set(config.hemisphereLight.groundColor);
      hemisphere.intensity = config.hemisphereLight.intensity;
      for (const { sail } of sails)
        sail.glowGain.value = SAIL_GLOW * config.platform.glowIntensity;
      setLayout(...layout);
    },
    update(deltaSeconds, _elapsedSeconds, camera) {
      if (disposed) return;
      time.value += deltaSeconds * motionScale * config.platform.spectrumSpeed;
      waterTime.value = time.value * 0.35;
      festoons.update(time.value);
      lanterns.update(time.value);
      fireflies.update(time.value);
      campLights.update(camera, waterY.value, time.value);
      sky.position.copy(camera.position);
      syncWorld();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (reflector) {
        ground.remove(reflector);
        reflector.getRenderTarget().dispose();
        (reflector.material as Material).dispose();
        reflector = null;
      }
      skyWater.dispose();
      lakeGeometry.dispose();
      if (lake.parent) lake.parent.remove(lake);
      deck.dispose();
      lampGlowGeometry.dispose();
      lampGlowMaterial.dispose();
      boardwalk.dispose();
      festoons.dispose();
      beams.dispose();
      campLights.dispose();
      lanterns.dispose();
      fireflies.dispose();
      for (const { copy } of mirrors) (copy.material as Material).dispose();
      mirrorGroup.clear();
      disposeAll();
      for (const { light } of lamps) light.shadow.map?.dispose();
      root.clear();
      templates.clear();
    },
  };
}

export async function createLoadedRainbowEnvironmentWorld(
  options: RainbowEnvironmentWorldOptions & {
    onProgress?: (fraction: number) => void;
  }
): Promise<RainbowEnvironmentWorld> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const url = new URL(RAINBOW_VENUE_URL, globalThis.location.href).href;
  const gltf = await loader.loadAsync(url, (event) => {
    options.onProgress?.(event.total > 0 ? event.loaded / event.total : 0.3);
  });
  options.onProgress?.(1);
  return createRainbowEnvironmentWorld(options, gltf.scene);
}
