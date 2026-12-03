import {
  Color,
  CylinderGeometry,
  DoubleSide,
  FogExp2,
  Group,
  InstancedMesh,
  Mesh,
  MeshStandardMaterial,
  NormalBlending,
  ShaderMaterial,
  TextureLoader,
  type Camera,
  type Object3D,
  type Texture,
} from "three";
import { QualityTier } from "../../../effects/types";
import {
  createRainbowParticleField,
  type RainbowParticleField,
} from "../rainbow/rainbow-particle-field";
import {
  BASE_PERFORMER_STAGE_RADIUS,
  resolveCircularStageRadius,
} from "../../domain/performer-stage-bounds";
import {
  createDefaultWinterConfig,
  type WinterSceneConfig,
} from "../../domain/models/scene-configs";
import {
  capWinterDetailTier,
  winterDetailTierFromAmount,
  winterMountainIsVisible,
  type WinterDetailTier,
} from "../../scenes/winter/authored/winter-layout";
import { getWinterQualityConfig } from "../../scenes/winter/quality/winter-quality";
import { createWinterPond } from "./winter-pond";
import { createWinterSky } from "./winter-sky";
import { createWinterStarfield } from "./winter-starfield";
import {
  isWinterFarRangeMaterial,
  patchWinterMountainMaterial,
  type WinterMountainLook,
} from "./winter-mountain-material";
import {
  WINTER_SUNSET_DIRECTION,
  winterChimneyTop,
  winterIceRadius,
} from "./winter-pond-layout";
import { createWinterGroundLightUniforms } from "./winter-ground-light";
import { patchWinterSnowMaterial } from "./winter-snow-material";
import { createWinterSnowApron } from "./winter-snow-apron";
import { createWinterEdgeItems } from "./winter-edge-items";
import { createWinterLightRig } from "./winter-light-rig";

export interface WinterEnvironmentWorldOptions {
  environmentRoot: Object3D;
  config?: WinterSceneConfig;
  groundY: number;
  stageRadius?: number;
  stageRadiusGrowth?: number;
  /** @deprecated The pond is centred on the stage; kept for older callers. */
  stageZOffset?: number;
  platformVisible?: boolean;
  deviceTier: WinterDetailTier;
  motionScale?: number;
  random?: () => number;
  outputColorSpace?: Texture["colorSpace"];
  assetUrl?: (path: string) => string;
  loadTexture?: (url: string) => Texture;
  /** Benches at the pond's edge. */
  seating?: boolean;
}

export interface WinterEnvironmentWorld {
  root: Group;
  fog: FogExp2;
  background: Color;
  tier: WinterDetailTier;
  update(deltaSeconds: number, camera: Camera): void;
  setGroundY(groundY: number): void;
  setMotionScale(scale: number): void;
  setLayout(
    groundY: number,
    radius: number,
    growth: number,
    worldYOffset?: number
  ): void;
  dispose(): void;
}

/** The blue-hour pond: lodge, spruces, ground and the movable pond pieces. */
export const WINTER_ENVIRONMENT_URL = "/models/winter/blue-hour-pond.glb";
/** The ice's scratches, cracks and bubbles (scripts/build-winter-ice-detail.mjs). */
export const WINTER_ICE_DETAIL_URL = "/textures/winter/pond-ice-detail.webp";
/** Every texture the world loads beside the GLB, for the worker's preload. */
export const WINTER_TEXTURE_PATHS = [WINTER_ICE_DETAIL_URL] as const;

/** The stage radius the pond is built round: 3 m solo, growing with the cast. */
export function winterStageRadius(radius: number, growth = 0): number {
  return resolveCircularStageRadius(
    radius,
    BASE_PERFORMER_STAGE_RADIUS,
    undefined,
    growth
  );
}

const SKY_AFTERGLOW = {
  sunsetDirection: WINTER_SUNSET_DIRECTION.clone(),
  rose: "#b9708a",
  amber: "#e39a6a",
  strength: 1,
};
/** Last light on the highest peaks. */
const ALPENGLOW = "#f3a49a";

function createMist(color: string): { object: Group; dispose(): void } {
  const object = new Group();
  object.name = "winter-valley-mist";
  const geometries: CylinderGeometry[] = [];
  const materials: ShaderMaterial[] = [];
  for (const [radius, height, opacity] of [
    [70, 9, 0.32],
    [125, 16, 0.42],
  ] as const) {
    const geometry = new CylinderGeometry(radius, radius, height, 96, 1, true);
    geometry.translate(0, height / 2 - 1.5, 0);
    const material = new ShaderMaterial({
      uniforms: {
        uColor: { value: new Color(color) },
        uOpacity: { value: opacity },
        uHeight: { value: height },
      },
      vertexShader: /* glsl */ `
        varying float vH;
        varying vec3 vWorld;
        void main() {
          vH = position.y;
          vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
          gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        uniform float uHeight;
        varying float vH;
        varying vec3 vWorld;
        void main() {
          float t = clamp((vH + 1.5) / uHeight, 0.0, 1.0);
          float a = (1.0 - smoothstep(0.0, 1.0, t)) * smoothstep(0.0, 0.08, t);
          float drift = 0.75 + 0.25 * sin(vWorld.x * 0.05 + vWorld.z * 0.031);
          gl_FragColor = vec4(uColor, a * uOpacity * drift);
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: NormalBlending,
      fog: false,
    });
    const mesh = new Mesh(geometry, material);
    mesh.name = "winter-valley-mist-band";
    mesh.renderOrder = 5;
    object.add(mesh);
    geometries.push(geometry);
    materials.push(material);
  }
  return {
    object,
    dispose() {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}

/** Renderer-neutral owner of Winter's blue-hour pond and its living air. */
export function createWinterEnvironmentWorld(
  options: WinterEnvironmentWorldOptions
): WinterEnvironmentWorld {
  const root = new Group();
  root.name = "winter-environment-world";
  const land = new Group();
  land.name = "winter-cast-layout";
  root.add(land);
  const config = options.config ?? createDefaultWinterConfig();
  const tier = capWinterDetailTier(
    winterDetailTierFromAmount(config.forestDetail ?? 1),
    options.deviceTier
  );
  const quality = getWinterQualityConfig(tier);
  const assetUrl = options.assetUrl ?? ((path: string) => path);
  const textureLoader = new TextureLoader();
  const textures = new Set<Texture>();
  const particles: RainbowParticleField[] = [];
  let groundY = options.groundY;
  let worldYOffset = 0;
  let motionScale = options.motionScale ?? 1;
  let disposed = false;

  function loadTexture(path: string): Texture {
    const url = assetUrl(path);
    const value = options.loadTexture
      ? options.loadTexture(url)
      : textureLoader.load(url);
    textures.add(value);
    return value;
  }

  let stageRadius = winterStageRadius(
    options.stageRadius ?? BASE_PERFORMER_STAGE_RADIUS,
    options.stageRadiusGrowth ?? 0
  );
  let rim = winterIceRadius(stageRadius);

  // ---- Sky: blue hour, the first stars, the afterglow low over the range.
  const sky = createWinterSky(config.sky, config.moon, null, SKY_AFTERGLOW);
  root.add(sky.object);
  const starfield = createWinterStarfield(config.starfield, 1, options.random);
  if (config.starfield.enabled) root.add(starfield.object);

  const uniforms = createWinterGroundLightUniforms();
  uniforms.uIceRim.value = rim;

  // ---- The authored place.
  const mountainLook: WinterMountainLook = {
    moonDirection: [WINTER_SUNSET_DIRECTION.x, 0.16, WINTER_SUNSET_DIRECTION.z],
    hazeColor: config.mountainHaze ?? config.sky.midColor ?? config.fog.color,
  };
  const environment = options.environmentRoot;
  environment.name ||= "winter-authored-environment";
  environment.position.y = groundY;
  let snowMaterial: MeshStandardMaterial | null = null;
  environment.traverse((child: Object3D) => {
    const role = child.userData.bluehourRole as string | undefined;
    if ("isInstancedMesh" in child && child.isInstancedMesh) {
      const instance = child as InstancedMesh;
      const maximumCount =
        typeof instance.userData.winterMaximumCount === "number"
          ? instance.userData.winterMaximumCount
          : instance.count;
      instance.userData.winterMaximumCount = maximumCount;
      // The near spruces frame the pond on every tier; the depths thin out.
      const keep = role === "spruce" ? 1 : quality.sceneryMultiplier;
      instance.count = Math.max(1, Math.ceil(maximumCount * keep));
    }
    if (!("isMesh" in child) || !child.isMesh) return;
    const mesh = child as Mesh;
    mesh.castShadow = quality.shadows && (role === "spruce" || role === "lodge" || role === "roof");
    mesh.receiveShadow = role !== "mountain" && role !== "farSpruce";
    const material = Array.isArray(mesh.material)
      ? mesh.material[0]
      : mesh.material;
    if (role === "mountain" && material instanceof MeshStandardMaterial) {
      const far = isWinterFarRangeMaterial(material);
      mesh.visible = winterMountainIsVisible(far, tier);
      const look = patchWinterMountainMaterial(material, {
        far,
        tier,
        look: mountainLook,
      });
      look.moonColor.value.set(ALPENGLOW);
      look.moonStrength.value = far ? 0.35 : 0.7;
    }
    // The lodge is lit inside: the plaster behind the glass glows warm, which
    // is what the windows show and the ice reflects.
    if (material instanceof MeshStandardMaterial) {
      if (material.name === "Warm interior plaster") {
        material.emissive.set("#ffb06a");
        material.emissiveIntensity = 1.35;
      } else if (material.name === "Warm interior glazing") {
        material.emissive.set("#ffa45a");
        material.emissiveIntensity = 0.55;
      }
    }
    if (role === "terrain" && material instanceof MeshStandardMaterial) {
      snowMaterial = material;
      patchWinterSnowMaterial(material, uniforms);
    }
  });
  land.add(environment);

  const groundMaterial: MeshStandardMaterial =
    snowMaterial ??
    new MeshStandardMaterial({ name: "Winter pond snow", color: "#9aa7bd" });
  if (!snowMaterial) patchWinterSnowMaterial(groundMaterial, uniforms);
  const ownsGroundMaterial = !snowMaterial;

  const apron = createWinterSnowApron(groundMaterial, rim, groundY);
  land.add(apron.mesh);

  // ---- The stage: the pond.
  const pondEnabled = options.platformVisible !== false && config.platform.enabled;
  const pond = createWinterPond({
    groundY,
    rimRadius: rim,
    detail: loadTexture(WINTER_ICE_DETAIL_URL),
    mirror: tier === "high",
    uniforms,
    skyTop: new Color(config.sky.topColor),
    skyHorizon: new Color(config.sky.midColor ?? config.sky.bottomColor),
  });
  pond.setVisible(pondEnabled);
  land.add(pond.object);

  // ---- Pond edge: fire baskets, lanterns, benches.
  const edge = createWinterEdgeItems({
    environment,
    groundY,
    rimRadius: rim,
    fireTier: tier === "high" ? QualityTier.MEDIUM : QualityTier.LOW,
    castShadows: quality.shadows,
  });
  edge.setSeating(options.seating !== false);
  land.add(edge.object);

  // ---- Light.
  const lighting = createWinterLightRig({
    groundY,
    rimRadius: rim,
    shadows: quality.shadows,
    keyColor: config.moonLight?.color,
    keyIntensity: config.moonLight?.enabled === false ? 0 : config.moonLight?.intensity,
    skyColor: config.hemisphereLight.skyColor,
    groundColor: config.hemisphereLight.groundColor,
    skyIntensity: config.hemisphereLight.intensity,
  });
  land.add(lighting.object);

  // ---- What moves: snowfall, chimney smoke, mist.
  const snow = createRainbowParticleField({
    ...config.snow,
    count: Math.round(config.snow.count * quality.snowMultiplier),
    spin: config.snow.spin ?? true,
    motionScale: 1,
    random: options.random,
  });
  snow.points.name = "winter-snow";
  particles.push(snow);
  root.add(snow.points);

  const chimney = winterChimneyTop();
  const cabinSmoke =
    config.cabin.enabled && config.cabin.smoke.enabled
      ? createRainbowParticleField({
          type: "smoke",
          count: config.cabin.smoke.count,
          area: config.cabin.smoke.area,
          speed: config.cabin.smoke.speed,
          colors: config.cabin.smoke.colors,
          sizeRange: config.cabin.smoke.sizeRange,
          spin: false,
          opacity: config.cabin.smoke.opacity,
          emissionShape: "ellipse",
          motionScale: 1,
          random: options.random,
        })
      : null;
  const cabinSmokeGroup = new Group();
  cabinSmokeGroup.name = "winter-cabin-smoke-group";
  if (cabinSmoke) {
    cabinSmoke.points.name = "winter-cabin-smoke";
    cabinSmokeGroup.add(cabinSmoke.points);
    particles.push(cabinSmoke);
  }
  land.add(cabinSmokeGroup);

  const mist = createMist(config.mountainHaze ?? config.fog.color);
  land.add(mist.object);

  const fog = new FogExp2(config.fog.color, config.fog.density);
  const background = new Color(config.fog.color);

  function syncFireUniforms(): void {
    edge.firePositions.forEach((position, index) => {
      uniforms.uFirePositions.value[index]!
        .copy(position)
        .setY(position.y + worldYOffset);
    });
  }

  function applyRim(nextRim: number): void {
    rim = nextRim;
    uniforms.uIceRim.value = rim;
    pond.setRim(rim);
    apron.setRim(rim);
    edge.setRim(rim);
    lighting.setRim(rim);
    syncFireUniforms();
  }

  function setGroundY(nextGroundY: number): void {
    groundY = nextGroundY;
    environment.position.y = groundY;
    pond.setGroundY(groundY);
    apron.setGroundY(groundY);
    edge.setGroundY(groundY);
    lighting.setGroundY(groundY);
    mist.object.position.y = groundY;
    cabinSmokeGroup.position.set(
      chimney[0],
      groundY + chimney[1] + 0.3,
      chimney[2]
    );
    syncFireUniforms();
  }
  setGroundY(groundY);

  function setLayout(
    nextGroundY: number,
    radius: number,
    growth: number,
    nextWorldYOffset = 0
  ): void {
    worldYOffset = nextWorldYOffset;
    land.position.y = worldYOffset;
    setGroundY(nextGroundY);
    stageRadius = winterStageRadius(radius, growth);
    const nextRim = winterIceRadius(stageRadius);
    if (nextRim !== rim) applyRim(nextRim);
  }
  setLayout(
    groundY,
    options.stageRadius ?? BASE_PERFORMER_STAGE_RADIUS,
    options.stageRadiusGrowth ?? 0
  );

  return {
    root,
    fog,
    background,
    tier,
    update(deltaSeconds, camera) {
      if (disposed) return;
      const motionDelta = deltaSeconds * motionScale;
      sky.update(camera);
      starfield.update(motionDelta);
      for (const field of particles) field.update(motionDelta);
      const flicker = edge.update(deltaSeconds, motionScale);
      uniforms.uFireStrength.value = flicker;
      lighting.setFlicker(flicker);
    },
    setGroundY,
    setMotionScale(scale) {
      motionScale = Number.isFinite(scale) ? Math.max(0, scale) : 1;
    },
    setLayout,
    dispose() {
      if (disposed) return;
      disposed = true;
      sky.dispose();
      starfield.dispose();
      for (const field of particles) field.dispose();
      pond.dispose();
      apron.dispose();
      edge.dispose();
      lighting.dispose();
      mist.dispose();
      if (ownsGroundMaterial) groundMaterial.dispose();
      for (const texture of textures) texture.dispose();
      root.clear();
    },
  };
}

