import { describe, expect, it } from "vitest";
import {
  DataTexture,
  MeshStandardMaterial,
  ShaderChunk,
  ShaderLib,
  type WebGLProgramParametersWithUniforms,
} from "three";
import {
  createOceanSurfaceMaterial,
  OCEAN_MOSAIC_LIGHTS,
} from "#lib/shared/3d/environments/worlds/ocean/ocean-plaza-materials.js";
import {
  OCEAN_LIP_EYE_FAR,
  OCEAN_LIP_EYE_NEAR,
  OCEAN_WATER_GLSL,
} from "#lib/shared/3d/environments/worlds/ocean/ocean-water-colour.js";
import { prepareOceanReefMaterial } from "#lib/shared/3d/environments/worlds/ocean/ocean-reef.js";

/**
 * The Ocean's materials are three's own standard material with lines spliced
 * in at named chunks. If three renames a chunk the splice silently does
 * nothing: the reef stops swaying or loses its water. These tests run each
 * splice against the real shader source.
 */
function compile(material: MeshStandardMaterial): WebGLProgramParametersWithUniforms {
  const shader = {
    vertexShader: ShaderLib.physical.vertexShader,
    fragmentShader: ShaderLib.physical.fragmentShader,
    uniforms: {},
    defines: {},
  } as unknown as WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, undefined as never);
  return shader;
}

/**
 * The water must mix in linear light, before the tone map and the output
 * conversion: drawn straight to the screen (the low tier has no composer),
 * a fade applied after them leaves distant ground the water's raw linear
 * colour, a dark band at eye level the dome never shows.
 */
function waterBeforeToneMap(fragment: string, water: string): void {
  const at = fragment.indexOf(water);
  expect(at).toBeGreaterThan(-1);
  expect(at).toBeLessThan(fragment.indexOf("#include <tonemapping_fragment>"));
  expect(at).toBeLessThan(fragment.indexOf("#include <colorspace_fragment>"));
}

describe("the reef's material splices", () => {
  it("sways the plants, gives everything the water, and dissolves near the eye", () => {
    const grass = new MeshStandardMaterial();
    grass.name = "OR_grass";
    grass.emissive.setRGB(1, 0, 0);
    prepareOceanReefMaterial(grass, { uReefFade: { value: 1 } });
    const shader = compile(grass);
    expect(shader.defines).toHaveProperty("OR_SWAY");
    expect((shader.uniforms.uOrSway as { value: number }).value).toBeGreaterThan(0);
    expect(shader.vertexShader).toContain("orPush");
    expect(shader.vertexShader).toContain("orWorld =");
    expect(shader.fragmentShader).toContain("oceanWaterApply(gl_FragColor.rgb, orWorld)");
    expect(shader.fragmentShader).not.toContain("#include <fog_fragment>");
    waterBeforeToneMap(shader.fragmentShader, "oceanWaterApply(gl_FragColor.rgb, orWorld)");
    expect(shader.fragmentShader).toContain("orKeep");
    // Low pieces stay whole under an orbit; only tall ones clear the view.
    expect(shader.fragmentShader).toContain("orTall");
    expect(shader.fragmentShader).toContain("roughnessFactor = clamp(");
    // Nothing on the reef glows of its own accord.
    expect(grass.emissive.getHex()).toBe(0);
  });

  it("keeps rock still", () => {
    const rock = new MeshStandardMaterial();
    rock.name = "OR_boulder_far";
    prepareOceanReefMaterial(rock, { uReefFade: { value: 1 } });
    const shader = compile(rock);
    expect(shader.defines).not.toHaveProperty("OR_SWAY");
    expect(shader.fragmentShader).toContain("oceanWaterApply(gl_FragColor.rgb, orWorld)");
  });
});

describe("the plaza's material splices", () => {
  it("lays the textured sand with ripples and the water", () => {
    const sand = createOceanSurfaceMaterial("sand", {
      sand: { map: new DataTexture(), normalMap: new DataTexture() },
    });
    const shader = compile(sand);
    expect(shader.defines).toHaveProperty("OP_SAND_TEX");
    expect(shader.fragmentShader).toContain("texture2D(uSandMap");
    expect(shader.fragmentShader).toContain("sandWorldNormal");
    // The seabed's own water: it sinks wholly into the blue before its edge.
    expect(shader.fragmentShader).toContain("oceanWaterApplyGround(gl_FragColor.rgb, opWorld)");
    expect(shader.fragmentShader).not.toContain("#include <fog_fragment>");
    waterBeforeToneMap(shader.fragmentShader, "oceanWaterApplyGround(gl_FragColor.rgb, opWorld)");
    expect(shader.vertexShader).toContain("opWorld = (modelMatrix * instanceMatrix");
  });

  it("works without the sand texture too", () => {
    const shader = compile(createOceanSurfaceMaterial("sand"));
    expect(shader.defines).not.toHaveProperty("OP_SAND_TEX");
    expect(shader.fragmentShader).toContain("opRipple(opWorld.xz)");
  });

  it("cuts the boat at the waterline", () => {
    const hull = compile(createOceanSurfaceMaterial("hull"));
    expect(hull.fragmentShader).toContain("if (opWorld.y > uWaterSurface) discard;");
    // Only the hull gets the cut.
    const slab = compile(createOceanSurfaceMaterial("slab"));
    expect(slab.fragmentShader).not.toContain("uWaterSurface) discard;");
  });

  it("eases the caustics over the medallion only", () => {
    // The splice replaces one line of three's own light loop; if three
    // rewrites that line the replace silently does nothing.
    expect(OCEAN_MOSAIC_LIGHTS).not.toBe(ShaderChunk.lights_fragment_begin);
    const mosaic = compile(createOceanSurfaceMaterial("mosaic"));
    expect(mosaic.fragmentShader).toContain("length(opWorld.xz - uOpCentre)");
    expect(mosaic.fragmentShader).not.toContain("#include <lights_fragment_begin>");
    const slab = compile(createOceanSurfaceMaterial("slab"));
    expect(slab.fragmentShader).toContain("#include <lights_fragment_begin>");
  });

  it("sinks the drop-off's ground into the water only when seen from afar", () => {
    // An orbit at its widest stands near the lip: there the sand stays sand.
    const ground = OCEAN_WATER_GLSL.slice(OCEAN_WATER_GLSL.indexOf("oceanWaterApplyGround"));
    const lip = ground.slice(ground.indexOf("float lip ="), ground.indexOf("t *= 1.0 - lip;"));
    expect(lip).toContain(
      `smoothstep(${OCEAN_LIP_EYE_NEAR.toFixed(1)}, ${OCEAN_LIP_EYE_FAR.toFixed(1)}, eye)`
    );
    expect(OCEAN_LIP_EYE_NEAR).toBeLessThan(OCEAN_LIP_EYE_FAR);
  });

  it("gives the slabs their relief and the mosaic its design", () => {
    const slab = compile(createOceanSurfaceMaterial("slab"));
    expect(slab.fragmentShader).toContain("opSlabHeight(opWorld.xz, vOpEdge)");
    expect(slab.fragmentShader.indexOf("float opSlabHeight")).toBeLessThan(
      slab.fragmentShader.indexOf("void main()")
    );
    const mosaic = compile(createOceanSurfaceMaterial("mosaic"));
    expect(mosaic.fragmentShader).toContain("opMosaicDesign(stoneAt, 0.0)");
    expect(mosaic.fragmentShader.indexOf("vec3 opMosaicDesign")).toBeLessThan(
      mosaic.fragmentShader.indexOf("void main()")
    );
  });
});

describe("the Ocean's fish shader", () => {
  it("swaps the shared fish shader's flat fog for the Ocean's water", async () => {
    const { default: source } = await import(
      "#lib/shared/3d/environments/scenes/ocean/shaders/fish/fish-fragment.frag?raw"
    );
    const { oceanFishFragment } = await import(
      "#lib/shared/3d/environments/worlds/ocean/ocean-fish-boids.js"
    );
    const ocean = oceanFishFragment(source as string);
    expect(ocean).not.toBe(source);
    expect(ocean).toContain("oceanWaterApply(lit, vWorldPos)");
    expect(ocean).toContain("#include <colorspace_fragment>");
    expect(ocean).not.toContain("mix(lit, uFogColor, fog)");
    // The water's functions are declared before main uses them.
    expect(ocean.indexOf("vec3 oceanWaterApply")).toBeLessThan(ocean.indexOf("void main()"));
  });

  it("holds a fish near the lens to a fifth of the performer's height", async () => {
    const { default: source } = await import(
      "#lib/shared/3d/environments/scenes/ocean/shaders/fish/fish-vertex.vert?raw"
    );
    const { oceanFishVertex } = await import(
      "#lib/shared/3d/environments/worlds/ocean/ocean-fish-boids.js"
    );
    const ocean = oceanFishVertex(source as string);
    expect(ocean).not.toBe(source);
    expect(ocean).toContain("fishScale = min(fishScale, uFishMaxAngle");
    expect(ocean.indexOf("uniform float uFishMaxAngle")).toBeLessThan(ocean.indexOf("void main()"));
  });
});
