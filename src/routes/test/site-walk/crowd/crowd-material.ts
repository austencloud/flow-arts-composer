/**
 * The crowd's materials: three.js's own standard material, taught to read its
 * bones from one picture that holds every guest's pose, so one draw call can
 * show the same person in several places doing different things.
 */

import {
  DoubleSide,
  MeshDepthMaterial,
  MeshStandardMaterial,
  ShaderChunk,
  Vector2,
  Vector3,
  type DataTexture,
  type Material,
  type Texture,
  type WebGLProgramParametersWithUniforms,
} from "three";
import { GARMENTS } from "./crowd-outfits";
import { NUMBERS_PER_BONE } from "./crowd-motion";

export interface PersonShape {
  pose: DataTexture;
  bones: number;
  low: Vector3;
  high: Vector3;
}

/** Where hair stops being hair, in its picture's fourth channel: in the sun's shadow, and to the eye, from a wisp to a full strand. */
const CUT = 0.26;
const WISP = 0.12;
const STRAND = 0.5;
/** Added to a garment's number where its inside is never on show, as in a sleeve: a fold turned inside out there is shaded as the outside. */
const SHUT = 8;
const TEXELS_PER_BONE = NUMBERS_PER_BONE / 4;
/** How many pixels wide the pose picture is: every bone's rows, then the garments' colours. */
export const poseWidth = (bones: number) => bones * TEXELS_PER_BONE + GARMENTS;

const VERTEX_HEAD = /* glsl */ `
  attribute vec4 aBones;
  attribute vec4 aWeights;
  attribute float aGuest;
  uniform highp sampler2D uPose;
  uniform vec3 uLow;
  uniform vec3 uHigh;
  vec4 crowdRow0;
  vec4 crowdRow1;
  vec4 crowdRow2;
  void crowdBones() {
    int guest = int( aGuest + 0.5 );
    crowdRow0 = vec4( 0.0 );
    crowdRow1 = vec4( 0.0 );
    crowdRow2 = vec4( 0.0 );
    for ( int i = 0; i < 4; i ++ ) {
      float w = aWeights[ i ];
      if ( w <= 0.0 ) continue;
      int at = int( aBones[ i ] + 0.5 ) * ${TEXELS_PER_BONE};
      crowdRow0 += w * texelFetch( uPose, ivec2( at, guest ), 0 );
      crowdRow1 += w * texelFetch( uPose, ivec2( at + 1, guest ), 0 );
      crowdRow2 += w * texelFetch( uPose, ivec2( at + 2, guest ), 0 );
    }
  }
`;

const PLACE = /* glsl */ `
  crowdBones();
  vec4 crowdAt = vec4( mix( uLow, uHigh, position * 0.5 + 0.5 ), 1.0 );
  vec3 transformed = vec3( dot( crowdRow0, crowdAt ), dot( crowdRow1, crowdAt ), dot( crowdRow2, crowdAt ) );
`;

function teach(material: Material, shape: PersonShape, name: string, change: (shader: WebGLProgramParametersWithUniforms) => void): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPose = { value: shape.pose };
    shader.uniforms.uLow = { value: shape.low };
    shader.uniforms.uHigh = { value: shape.high };
    change(shader);
  };
  material.customProgramCacheKey = () => `site-walk-crowd:${name}:${shape.bones}`;
}

/**
 * The page's soft shadow scatters five samples differently in every pixel, which
 * draws a screen-door pattern over a face. Twelve samples in one fixed ring do not.
 */
const CALM_SHADOW = ShaderChunk.shadowmap_pars_fragment.replace(/float phi = [^;]*;/, "const float phi = 0.7;").replace(
  /shadow = \(\s*texture\([\s\S]*?\) \* 0\.2;/,
  `shadow = 0.0;
  for ( int i = 0; i < 12; i ++ ) shadow += texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( i, 12, phi ) * radius, shadowCoord.z ) );
  shadow /= 12.0;`,
);

const NORMAL = /* glsl */ `
  crowdBones();
  vec3 objectNormal = normalize( vec3( dot( crowdRow0.xyz, normal ), dot( crowdRow1.xyz, normal ), dot( crowdRow2.xyz, normal ) ) );
`;

/** Skin, clothes, shoes and eyes: one opaque sheet with roughness in its fourth channel. */
export function bodyMaterial(shape: PersonShape, colour: Texture, bumps: Texture): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ map: colour, normalMap: bumps, normalScale: new Vector2(1, -1), side: DoubleSide, metalness: 0, roughness: 1 });
  teach(material, shape, "body", (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        ${VERTEX_HEAD}
        attribute float aPart;
        attribute float aSky;
        flat varying float vShut;
        varying float vSky;
        flat varying vec4 vDress;`,
      )
      .replace("#include <beginnormal_vertex>", NORMAL)
      .replace(
        "#include <begin_vertex>",
        `${PLACE}
        int crowdPart = int( aPart + 0.5 );
        vShut = crowdPart >= ${SHUT} ? 1.0 : 0.0;
        crowdPart = crowdPart % ${SHUT};
        vSky = aSky;
        vDress = crowdPart == 0 ? vec4( 0.0 ) : texelFetch( uPose, ivec2( ${shape.bones * TEXELS_PER_BONE} + crowdPart - 1, int( aGuest + 0.5 ) ), 0 );`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        flat varying float vShut;
        varying float vSky;
        flat varying vec4 vDress;
        vec3 crowdDress( vec3 c ) {
          if ( vDress.w > 0.5 ) return min( vDress.rgb * dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ), vec3( 0.85 ) );
          if ( vDress.w < - 0.5 ) {
            vec3 k = vec3( 0.57735 );
            return clamp( ( c * vDress.x + cross( k, c ) * vDress.y + k * dot( k, c ) * ( 1.0 - vDress.x ) ) * vDress.z, 0.002, 0.85 );
          }
          return c;
        }`,
      )
      .replace(
        "#include <map_fragment>",
        `vec4 crowdSheet = texture2D( map, vMapUv );
        diffuseColor = vec4( diffuse * crowdDress( crowdSheet.rgb ), 1.0 );`,
      )
      .replace("#include <shadowmap_pars_fragment>", CALM_SHADOW)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = clamp( crowdSheet.a, 0.06, 1.0 );")
      .replace(
        "#include <normal_fragment_maps>",
        ShaderChunk.normal_fragment_maps.replace(
          "vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;",
          `vec3 mapN = vec3( texture2D( normalMap, vNormalMapUv ).xy * 2.0 - 1.0, 0.0 );
          mapN.z = sqrt( max( 0.04, 1.0 - dot( mapN.xy, mapN.xy ) ) );`,
        ),
      )
      .replace(
        "#include <aomap_fragment>",
        `// A lining is seen from its inside, where the outside's shading says nothing.
        float crowdSky = gl_FrontFacing || vShut > 0.5 ? mix( 0.08, 1.0, clamp( vSky, 0.0, 1.0 ) ) : 0.5;
        reflectedLight.indirectDiffuse *= crowdSky;
        reflectedLight.indirectSpecular *= crowdSky * crowdSky;
        // Too small a hollow for the shadow map: no sun inside a nostril or between lips.
        float crowdDeep = gl_FrontFacing ? smoothstep( 0.03, 0.24, vSky ) : 1.0;
        reflectedLight.directDiffuse *= mix( 1.0, crowdSky, 0.3 ) * crowdDeep;
        reflectedLight.directSpecular *= crowdSky * crowdDeep;`,
      );
  });
  return material;
}

/** Hair, beards and lashes: cards with a cut-out, lit as one rounded head of hair whichever way a card faces. */
export function hairMaterial(shape: PersonShape, cards: Texture): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ map: cards, side: DoubleSide, metalness: 0, roughness: 0.62, alphaTest: CUT, alphaToCoverage: true });
  teach(material, shape, "hair", (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${VERTEX_HEAD}`)
      .replace("#include <beginnormal_vertex>", NORMAL)
      .replace("#include <begin_vertex>", PLACE);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <normal_fragment_maps>", "normal = normalize( vNormal );")
      .replace("#include <shadowmap_pars_fragment>", CALM_SHADOW)
      .replace(
        "#include <alphatest_fragment>",
        `diffuseColor.a = smoothstep( ${WISP}, ${STRAND}, diffuseColor.a );
        if ( diffuseColor.a < 0.02 ) discard;`,
      );
  });
  return material;
}

/** What the sun sees of them. `nudge` stands the shadow a little further from the light than the body, so it does not speckle it. */
export function shadowMaterial(shape: PersonShape, nudge: { value: Vector3 }, cards: Texture | null): MeshDepthMaterial {
  const material = new MeshDepthMaterial({ side: DoubleSide, ...(cards ? { map: cards, alphaTest: CUT } : {}) });
  teach(material, shape, cards ? "shadow-hair" : "shadow", (shader) => {
    shader.uniforms.uNudge = nudge;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${VERTEX_HEAD}\nuniform vec3 uNudge;`)
      .replace("#include <begin_vertex>", `${PLACE}\ntransformed += uNudge;`);
  });
  return material;
}
