import {
  Color,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Vector3,
  Vector4,
  type WebGLProgramParametersWithUniforms,
} from "three";

/**
 * Runtime surfaces of the lifted Blossom garden. Everything is shaded in
 * world metres, so stone, moss and gravel keep their size as the terrace
 * grows, and nothing here needs a texture download.
 *
 * Lantern light is shared through one uniform block: `uLanterns[i]` holds a
 * lantern's light position (xyz) and how much of its pool the shader must
 * paint itself (w). A lantern with a real light has w = 0 on the high tier;
 * on tiers without that light the shader paints a soft warm pool instead, so
 * the place still reads as lantern-lit on a phone.
 *
 * All shader positions (vBlWorld, uLanterns) are garden-local: metres from
 * the terrace centre with y = 0 at the garden's ground reference, so the
 * patterns follow the stage when groundY or the stage's z offset moves.
 */

export const BLOSSOM_MAX_LANTERNS = 24;

export interface BlossomLanternUniforms {
  uLanterns: { value: Vector4[] };
  uLanternColor: { value: Color };
  uMoonDirection: { value: Vector3 };
  uTime: { value: number };
  /** World position of the garden's centre at terrace-floor level minus
   * the terrace top: shaders work in garden metres from here. */
  uOrigin: { value: Vector3 };
}

export function createBlossomLanternUniforms(
  moonDirection: Vector3
): BlossomLanternUniforms {
  return {
    uLanterns: {
      value: Array.from(
        { length: BLOSSOM_MAX_LANTERNS },
        () => new Vector4(0, -100, 0, 0)
      ),
    },
    uLanternColor: { value: new Color("#ffad66") },
    uMoonDirection: { value: moonDirection.clone().normalize() },
    uTime: { value: 0 },
    uOrigin: { value: new Vector3() },
  };
}

const NOISE_GLSL = /* glsl */ `
  float bl_hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  vec2 bl_hash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
  }
  float bl_noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(bl_hash12(i), bl_hash12(i + vec2(1, 0)), f.x),
      mix(bl_hash12(i + vec2(0, 1)), bl_hash12(i + vec2(1, 1)), f.x), f.y);
  }
  float bl_fbm(vec2 p) {
    float n = 0.0, w = 0.5;
    for (int i = 0; i < 4; i++) { n += bl_noise(p) * w; p = p * 2.03 + 7.1; w *= 0.5; }
    return n;
  }
  // Flagstones: distance to the nearest cell edge (x) and the cell's id (yz).
  vec3 bl_voronoi(vec2 p) {
    vec2 n = floor(p), f = fract(p);
    vec2 mg, mr; float md = 8.0;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = 0.15 + 0.7 * bl_hash22(n + g);
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < md) { md = d; mr = r; mg = g; }
    }
    md = 8.0;
    for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
      vec2 g = mg + vec2(float(i), float(j));
      vec2 o = 0.15 + 0.7 * bl_hash22(n + g);
      vec2 r = g + o - f;
      if (dot(mr - r, mr - r) > 0.00001)
        md = min(md, dot(0.5 * (mr + r), normalize(r - mr)));
    }
    return vec3(md, n + mg);
  }
`;

const LANTERN_GLSL = /* glsl */ `
  uniform vec4 uLanterns[${BLOSSOM_MAX_LANTERNS}];
  uniform vec3 uLanternColor;
  uniform vec3 uMoonDirection;
  uniform float uTime;
  // Warmth a point gets from lanterns the renderer does not light for real.
  float bl_painted_lantern(vec3 p, float reach) {
    float sum = 0.0;
    for (int i = 0; i < ${BLOSSOM_MAX_LANTERNS}; i++) {
      vec4 l = uLanterns[i];
      if (l.w <= 0.0) continue;
      vec3 d = p - l.xyz;
      sum += l.w / (1.0 + dot(d, d) / (reach * reach));
    }
    return sum;
  }
  // A soft warm pool on the ground round every lantern, lit or painted.
  float bl_pool(vec3 p, float reach) {
    float sum = 0.0;
    for (int i = 0; i < ${BLOSSOM_MAX_LANTERNS}; i++) {
      vec4 l = uLanterns[i];
      if (l.y < -50.0) continue;
      vec3 d = p - l.xyz;
      d.y *= 0.5;
      sum += 1.0 / (1.0 + dot(d, d) / (reach * reach));
    }
    return sum;
  }
  // Warmth from every lantern, for surfaces lit only by this term.
  float bl_any_lantern(vec3 p, float reach) {
    float sum = 0.0;
    for (int i = 0; i < ${BLOSSOM_MAX_LANTERNS}; i++) {
      vec4 l = uLanterns[i];
      if (l.y < -50.0) continue;
      vec3 d = p - l.xyz;
      sum += exp(-dot(d, d) / (reach * reach));
    }
    return sum;
  }
`;

const WORLD_VARYING_VERTEX = /* glsl */ `
  #include <project_vertex>
  #ifdef USE_INSTANCING
    vBlWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz - uOrigin;
  #else
    vBlWorld = (modelMatrix * vec4(transformed, 1.0)).xyz - uOrigin;
  #endif
`;

function shareUniforms(
  shader: WebGLProgramParametersWithUniforms,
  uniforms: object
): void {
  Object.assign(shader.uniforms, uniforms);
}

function addWorldVarying(shader: WebGLProgramParametersWithUniforms): void {
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vBlWorld;\nuniform vec3 uOrigin;")
    .replace("#include <project_vertex>", WORLD_VARYING_VERTEX);
  shader.fragmentShader = shader.fragmentShader.replace(
    "#include <common>",
    `#include <common>\nvarying vec3 vBlWorld;\n${NOISE_GLSL}`
  );
}

/** Bump a surface from a height field the fragment shader just computed. */
const BUMP_GLSL = /* glsl */ `
  vec3 bl_bump(vec3 surfPos, vec3 surfNorm, float h, float scale) {
    vec3 vSigmaX = normalize(dFdx(surfPos));
    vec3 vSigmaY = normalize(dFdy(surfPos));
    vec3 vN = surfNorm;
    vec3 R1 = cross(vSigmaY, vN);
    vec3 R2 = cross(vN, vSigmaX);
    float fDet = dot(vSigmaX, R1);
    vec2 dHdxy = vec2(dFdx(h), dFdy(h)) * scale;
    vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
    return normalize(abs(fDet) * surfNorm - vGrad);
  }
`;

/**
 * The terrace: fitted dark stone, very slightly wet, with a kerb of cut
 * blocks round its edge. `uRadius` is the terrace radius; stones are about
 * 0.6 m across whatever its size.
 */
export function createBlossomTerraceMaterial(
  lanterns: BlossomLanternUniforms
): MeshStandardMaterial & { userData: { uRadius: { value: number } } } {
  const material = new MeshStandardMaterial({
    name: "BL_TerraceStone",
    color: "#ffffff",
    roughness: 0.5,
    metalness: 0,
  }) as MeshStandardMaterial & { userData: { uRadius: { value: number } } };
  const uRadius = { value: 4.6 };
  material.userData.uRadius = uRadius;
  material.onBeforeCompile = (shader) => {
    shareUniforms(shader, { ...lanterns, uRadius });
    addWorldVarying(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\nuniform float uRadius;\n${LANTERN_GLSL}\n${BUMP_GLSL}\nfloat blRough; float blHeight;`
      )
      .replace(
        "#include <color_fragment>",
        /* glsl */ `#include <color_fragment>
        {
          vec2 p = vBlWorld.xz;
          float r = length(p);
          float kerb = smoothstep(uRadius - 0.33, uRadius - 0.31, r);
          vec3 tone;
          float edge;
          if (kerb > 0.5) {
            // Cut kerb blocks about 0.9 m long round the rim.
            float arc = atan(p.y, p.x) * uRadius;
            float block = floor(arc / 0.9);
            float joint = abs(fract(arc / 0.9) - 0.5) * 0.9;
            edge = min(joint, min(r - (uRadius - 0.32), uRadius - r) );
            float v = bl_hash12(vec2(block, 3.7));
            tone = vec3(0.30, 0.30, 0.29) * (0.85 + 0.3 * v);
          } else {
            vec3 cell = bl_voronoi(p / 0.62);
            edge = cell.x * 0.62;
            float v = bl_hash12(cell.yz);
            float w = bl_hash12(cell.yz + 17.0);
            tone = mix(vec3(0.19, 0.19, 0.2), vec3(0.25, 0.235, 0.215), v);
            tone = mix(tone, vec3(0.17, 0.19, 0.21), w * 0.6);
          }
          float grain = bl_fbm(p * 7.0);
          float stain = bl_fbm(p * 0.55 + 3.0);
          tone *= 0.82 + 0.3 * grain;
          tone *= 0.85 + 0.25 * stain;
          float grout = 1.0 - smoothstep(0.012, 0.035, edge);
          tone = mix(tone, vec3(0.06, 0.065, 0.06), grout);
          // A darker, greyer stone: lantern-lit, it is a mid-tone, never tan
          // brighter than the prop trails (Jace, 2026-12-03).
          tone = mix(tone, vec3(dot(tone, vec3(0.3333))), 0.3) * 0.55;
          diffuseColor.rgb *= tone;
          // Damp: the joints and a few shallow pools hold water.
          float pool = smoothstep(0.62, 0.78, bl_fbm(p * 0.42 + 11.0));
          blRough = mix(0.84 - 0.06 * grain, 0.68, pool);
          diffuseColor.rgb *= 1.0 - 0.2 * pool;
          blHeight = smoothstep(0.0, 0.05, edge) * 0.6 + grain * 0.15;
        }`
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>\nroughnessFactor = blRough;`
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>\nnormal = bl_bump(-vViewPosition, normal, blHeight, 0.012);`
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>\ntotalEmissiveRadiance += uLanternColor * diffuseColor.rgb * (bl_painted_lantern(vBlWorld, 3.2) * 0.9 + bl_pool(vBlWorld, max(3.0, uRadius * 0.42)) * 0.32);`
      );
  };
  material.customProgramCacheKey = () => "blossom-terrace-r2";
  return material;
}

/**
 * The band round the terrace: moss against the kerb, then raked pale gravel
 * whose rake lines run round the terrace, fading into the garden floor.
 */
export function createBlossomBandMaterial(
  lanterns: BlossomLanternUniforms,
  mossWidth: number,
  bandWidth: number
): MeshStandardMaterial & { userData: { uRadius: { value: number } } } {
  const material = new MeshStandardMaterial({
    name: "BL_MossGravel",
    color: "#ffffff",
    roughness: 0.95,
    transparent: true,
    depthWrite: false,
  }) as MeshStandardMaterial & { userData: { uRadius: { value: number } } };
  const uRadius = { value: 4.6 };
  material.userData.uRadius = uRadius;
  material.onBeforeCompile = (shader) => {
    shareUniforms(shader, { ...lanterns, uRadius });
    addWorldVarying(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\nuniform float uRadius;\n${LANTERN_GLSL}\n${BUMP_GLSL}\nfloat blHeight;`
      )
      .replace(
        "#include <color_fragment>",
        /* glsl */ `#include <color_fragment>
        {
          vec2 p = vBlWorld.xz;
          float d = length(p) - uRadius;
          float n = bl_fbm(p * 1.3);
          float mossEdge = ${mossWidth.toFixed(3)} + 0.12 * (n - 0.5);
          float moss = 1.0 - smoothstep(mossEdge - 0.06, mossEdge + 0.06, d);
          vec3 mossColor = mix(vec3(0.07, 0.12, 0.05), vec3(0.13, 0.2, 0.07), bl_fbm(p * 5.0));
          float grain = bl_hash12(floor(p * 90.0));
          float rake = 0.5 + 0.5 * cos(d * 6.2831 / 0.075);
          vec3 gravel = vec3(0.36, 0.355, 0.335) * (0.78 + 0.3 * grain) * (0.82 + 0.18 * rake);
          diffuseColor.rgb *= mix(gravel, mossColor, moss);
          blHeight = mix(rake * 0.5 + grain * 0.3, bl_fbm(p * 9.0), moss);
          float outer = ${bandWidth.toFixed(3)};
          diffuseColor.a *= 1.0 - smoothstep(outer - 0.35 - 0.2 * n, outer, d);
        }`
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>\nnormal = bl_bump(-vViewPosition, normal, blHeight, 0.01);`
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>\ntotalEmissiveRadiance += uLanternColor * diffuseColor.rgb * (bl_painted_lantern(vBlWorld, 2.6) * 0.9 + bl_pool(vBlWorld, 2.4) * 0.3);`
      );
  };
  material.customProgramCacheKey = () =>
    `blossom-band-r2-${mossWidth}-${bandWidth}`;
  return material;
}

/** The garden floor: moss and earth from the model's vertex colours, broken
 * up in world metres, with painted lantern pools on tiers without lights. */
export function patchBlossomGroundMaterial(
  material: MeshStandardMaterial,
  lanterns: BlossomLanternUniforms
): void {
  material.vertexColors = true;
  material.roughness = 0.96;
  material.metalness = 0;
  material.onBeforeCompile = (shader) => {
    shareUniforms(shader, lanterns);
    addWorldVarying(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\n${LANTERN_GLSL}\n${BUMP_GLSL}\nfloat blHeight;`
      )
      .replace(
        "#include <color_fragment>",
        /* glsl */ `#include <color_fragment>
        {
          vec2 p = vBlWorld.xz;
          float n = bl_fbm(p * 0.9);
          float fine = bl_noise(p * 11.0);
          // Moonlit blue-green, darker than the stone, with soft relief.
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.12, 0.2, 0.23), 0.7);
          diffuseColor.rgb *= 0.42 * (0.7 + 0.55 * n) * (0.85 + 0.3 * fine);
          blHeight = n * 0.8 + bl_fbm(p * 3.1) * 0.35;
        }`
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>\nnormal = bl_bump(-vViewPosition, normal, blHeight, 0.05);`
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>\ntotalEmissiveRadiance += uLanternColor * diffuseColor.rgb * (bl_painted_lantern(vBlWorld, 4.5) * 0.8 + bl_pool(vBlWorld, 3.0) * 0.55);`
      );
  };
  material.customProgramCacheKey = () => "blossom-ground-r3";
  material.needsUpdate = true;
}

/** Stone set pieces (lanterns, benches, rocks, stepping stones). */
export function createBlossomStoneMaterial(
  lanterns: BlossomLanternUniforms,
  name: string,
  color: string,
  roughness = 0.82
): MeshStandardMaterial {
  const material = new MeshStandardMaterial({
    name,
    color,
    roughness,
    vertexColors: true,
  });
  material.onBeforeCompile = (shader) => {
    shareUniforms(shader, lanterns);
    addWorldVarying(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${LANTERN_GLSL}`)
      .replace(
        "#include <color_fragment>",
        /* glsl */ `#include <color_fragment>
        {
          vec3 p = vBlWorld;
          float n = bl_fbm(p.xz * 3.0 + p.y * 2.0);
          float lichen = smoothstep(0.58, 0.72, bl_fbm(p.xz * 1.6 + p.y * 1.3 + 5.0));
          diffuseColor.rgb *= 0.78 + 0.4 * n;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.2, 0.1), lichen * 0.45);
        }`
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>\ntotalEmissiveRadiance += uLanternColor * diffuseColor.rgb * bl_painted_lantern(vBlWorld, 2.2) * 0.9;`
      );
  };
  material.customProgramCacheKey = () => `blossom-stone-r2-${name}`;
  return material;
}

/** Lantern paper: unlit warm glow, slightly flickering. */
export function createBlossomWashiMaterial(name: string): MeshBasicMaterial {
  return new MeshBasicMaterial({
    name,
    color: new Color("#ffc888").multiplyScalar(2.6),
    toneMapped: false,
  });
}

/**
 * The blossom's payoff. Where lantern light reaches a crown from below it
 * glows warm pink and each card keeps its own pattern; higher up it cools to
 * pale moonlit pink, then gives way to silhouette against the sky.
 */
export function patchBlossomFlowerMaterial(
  material: MeshStandardMaterial,
  lanterns: BlossomLanternUniforms
): void {
  material.transparent = false;
  material.alphaTest = 0.38;
  material.depthWrite = true;
  material.emissive.set("#000000");
  material.emissiveIntensity = 1;
  material.onBeforeCompile = (shader) => {
    shareUniforms(shader, lanterns);
    addWorldVarying(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${LANTERN_GLSL}`)
      .replace(
        "#include <emissivemap_fragment>",
        /* glsl */ `#include <emissivemap_fragment>
        {
          vec3 p = vBlWorld;
          float warm = bl_any_lantern(p, 3.4);
          float cluster = 0.65 + 0.7 * bl_noise(p.xz * 1.7 + p.y * 1.3);
          vec3 lit = vec3(1.0, 0.62, 0.62) * diffuseColor.rgb * 2.6 * cluster;
          // Moonlit pale pink in the middle of a crown, cooling with height.
          float mid = smoothstep(1.0, 4.0, p.y) * (1.0 - smoothstep(9.0, 16.0, p.y));
          vec3 moon = vec3(0.62, 0.6, 0.78) * diffuseColor.rgb * (0.07 + 0.3 * mid);
          totalEmissiveRadiance += lit * min(warm, 1.5) * 0.55 + moon;
        }`
      );
  };
  material.customProgramCacheKey = () => "blossom-flower-r2";
  material.needsUpdate = true;
}

/** Falling and settled petals: pale pink, catching lantern light as they
 * pass, whatever the tier. */
export function createBlossomPetalMaterial(
  lanterns: BlossomLanternUniforms,
  name: string
): MeshStandardMaterial {
  const material = new MeshStandardMaterial({
    name,
    color: "#ffffff",
    roughness: 0.92,
    side: 2,
  });
  material.onBeforeCompile = (shader) => {
    shareUniforms(shader, lanterns);
    addWorldVarying(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${LANTERN_GLSL}`)
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.7, 0.62) * diffuseColor.rgb * (0.24 + min(bl_any_lantern(vBlWorld, 2.8), 1.2) * 1.1);`
      );
  };
  material.customProgramCacheKey = () => `blossom-petal-r2-${name}`;
  return material;
}
