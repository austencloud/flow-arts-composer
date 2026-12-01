import { SIMPLEX_GLSL } from "./rainbow-world-shaders";

/**
 * GLSL for the Pride lakeside at blue hour. The sky function is shared by the
 * sky dome and by the cheap water on lower tiers, so the lake always mirrors
 * the same sky the camera sees. Colours are linear; every full-screen shader
 * here ends with the renderer's tone mapping and colour space chunks.
 */

export const PRIDE_HASH_GLSL = /* glsl */ `
  float prideHash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float prideHash13(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
  }
  vec3 prideHash33(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.xxy + p.yxx) * p.zyx);
  }
`;

/** Blue-hour sky: deep blue overhead, a warm band low behind the far shore. */
export const PRIDE_SKY_GLSL = /* glsl */ `
  uniform vec3 uSunset;
  vec3 prideSkyBase(vec3 dir) {
    float e = dir.y;
    float up = clamp(e, 0.0, 1.0);
    vec3 horizon = vec3(0.105, 0.082, 0.215);
    vec3 high = vec3(0.028, 0.040, 0.150);
    vec3 zenith = vec3(0.006, 0.012, 0.062);
    vec3 c = mix(horizon, high, smoothstep(0.0, 0.22, up));
    c = mix(c, zenith, smoothstep(0.22, 0.9, up));
    vec2 flat2 = dir.xz;
    float flatLength = max(length(flat2), 1e-4);
    float facing = max(dot(flat2 / flatLength, normalize(uSunset.xz)), 0.0);
    float band = pow(facing, 3.0) * exp(-max(e - 0.005, 0.0) * 16.0);
    float wide = pow(facing, 1.4) * exp(-max(e, 0.0) * 4.5);
    c += vec3(1.0, 0.36, 0.11) * band * 0.62;
    c += vec3(0.62, 0.17, 0.30) * wide * 0.16;
    c += vec3(0.08, 0.06, 0.16) * exp(-max(e, 0.0) * 7.0);
    c = mix(c, vec3(0.025, 0.025, 0.06), smoothstep(0.0, -0.12, e));
    return c;
  }
  float prideWarmth(vec3 dir) {
    vec2 flat2 = dir.xz;
    float flatLength = max(length(flat2), 1e-4);
    return pow(max(dot(flat2 / flatLength, normalize(uSunset.xz)), 0.0), 3.0);
  }
`;

export const PRIDE_SKY_VERTEX = /* glsl */ `
  varying vec3 vSkyDirection;
  void main() {
    vSkyDirection = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const PRIDE_SKY_FRAGMENT = /* glsl */ `
  uniform float uTime;
  varying vec3 vSkyDirection;
  ${PRIDE_HASH_GLSL}
  ${SIMPLEX_GLSL}
  ${PRIDE_SKY_GLSL}

  float prideStars(vec3 dir) {
    vec3 p = dir * 150.0;
    vec3 cell = floor(p);
    float h = prideHash13(cell);
    if (h < 0.955) return 0.0;
    vec3 centre = prideHash33(cell) * 0.6 + 0.2;
    float d = length(fract(p) - centre);
    float w = max(fwidth(d), 0.02);
    float size = 0.06 + 0.1 * pow((h - 0.955) / 0.045, 3.0);
    float star = 1.0 - smoothstep(size - w, size + w, d);
    // A slow shimmer, never a blink.
    float shimmer = 0.85 + 0.15 * sin(uTime * 0.9 + h * 90.0);
    return star * shimmer * (0.35 + 1.6 * pow((h - 0.955) / 0.045, 2.0));
  }

  void main() {
    vec3 dir = normalize(vSkyDirection);
    vec3 color = prideSkyBase(dir);
    float e = dir.y;
    float warm = prideWarmth(dir);
    // First stars: none in the warm band or near the horizon.
    float starMask = smoothstep(0.06, 0.32, e) * (1.0 - 0.85 * warm * exp(-e * 3.0));
    color += vec3(0.85, 0.9, 1.0) * prideStars(dir) * starMask;
    // A few thin clouds, lit underneath by the last of the sun.
    if (e > 0.015 && e < 0.42) {
      vec2 q = dir.xz / max(e, 0.04) * 0.55;
      float drift = uTime * 0.006;
      float n = snoise(vec3(q.x * 0.35 + drift, q.y * 1.6, 3.0)) * 0.65
        + snoise(vec3(q.x * 1.1 + drift * 2.0, q.y * 4.0, 7.0)) * 0.35;
      float cloud = smoothstep(0.32, 0.82, n) * smoothstep(0.015, 0.07, e)
        * (1.0 - smoothstep(0.22, 0.42, e));
      vec3 lit = mix(vec3(0.09, 0.07, 0.2), vec3(1.0, 0.45, 0.32), warm * 0.85 + 0.08);
      lit = mix(lit, vec3(0.32, 0.16, 0.34), (1.0 - warm) * 0.35);
      color = mix(color, lit, cloud * 0.55);
    }
    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** Ripples whose slopes run mostly across the view: reflections break into
 * soft vertical streaks rather than wobbling as a whole. */
export const PRIDE_RIPPLE_GLSL = /* glsl */ `
  vec2 prideRippleSlope(vec2 p, float t) {
    return vec2(
      sin(p.x * 1.9 + p.y * 0.3 + t * 0.9) * 0.45
        + sin(p.x * 4.7 - p.y * 0.8 + t * 1.7) * 0.32
        + sin(p.x * 11.3 + p.y * 1.9 - t * 2.3) * 0.18
        + sin(p.x * 23.0 - p.y * 3.1 + t * 3.1) * 0.08,
      sin(p.y * 1.3 - t * 0.6) * 0.3 + sin((p.x + p.y) * 3.3 + t * 1.2) * 0.18
    );
  }
`;

/** Shared by both water paths: the far hills, mirrored as a dark band. */
export const PRIDE_FAR_SHORE_REFLECTION_GLSL = /* glsl */ `
  float prideFarShoreHeight(vec3 dir) {
    float az = atan(dir.x, -dir.z);
    return 0.072 + 0.018 * sin(az * 5.0 + 1.3) + 0.012 * sin(az * 13.0)
      + 0.006 * sin(az * 31.0);
  }
`;

export const PRIDE_WATER_VERTEX = /* glsl */ `
  uniform mat4 textureMatrix;
  varying vec4 vProjectedUv;
  varying vec3 vWorld;
  #include <common>
  #include <logdepthbuf_pars_vertex>
  void main() {
    vProjectedUv = textureMatrix * vec4(position, 1.0);
    vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    #include <logdepthbuf_vertex>
  }
`;

/** High tier: a real mirrored render, smeared into vertical streaks. */
export const PRIDE_MIRROR_WATER_FRAGMENT = /* glsl */ `
  uniform vec3 color;
  uniform sampler2D tDiffuse;
  uniform float uTime;
  uniform vec3 uDeep;
  uniform vec3 uKeyDirection;
  uniform vec3 uKeyColor;
  uniform float uWaterY;
  varying vec4 vProjectedUv;
  varying vec3 vWorld;
  #include <logdepthbuf_pars_fragment>
  ${PRIDE_RIPPLE_GLSL}
  void main() {
    #include <logdepthbuf_fragment>
    vec3 toEye = cameraPosition - vWorld;
    float distanceToEye = length(toEye);
    vec3 view = toEye / distanceToEye;
    vec2 slope = prideRippleSlope(vWorld.xz * 0.8, uTime);
    // Ripples shrink with distance on screen; keep their effect in proportion.
    float calm = 1.0 / (1.0 + distanceToEye * 0.035);
    vec2 base = vProjectedUv.xy / vProjectedUv.w;
    vec2 offset = vec2(slope.x * 0.011, slope.y * 0.004) * calm;
    float streak = 0.0045 * calm + 0.0015;
    vec3 reflected = vec3(0.0);
    reflected += texture2D(tDiffuse, base + offset + vec2(0.0, -2.0 * streak)).rgb * 0.12;
    reflected += texture2D(tDiffuse, base + offset + vec2(0.0, -1.0 * streak)).rgb * 0.22;
    reflected += texture2D(tDiffuse, base + offset).rgb * 0.32;
    reflected += texture2D(tDiffuse, base + offset + vec2(0.0, 1.0 * streak)).rgb * 0.22;
    reflected += texture2D(tDiffuse, base + offset + vec2(0.0, 2.0 * streak)).rgb * 0.12;
    float cosTheta = clamp(view.y, 0.0, 1.0);
    float fresnel = 0.02 + 0.98 * pow(1.0 - cosTheta, 5.0);
    // Still water at dusk: the mirror carries well above Schlick's minimum.
    fresnel = clamp(0.28 + fresnel * 0.82, 0.0, 1.0);
    vec3 normal = normalize(vec3(-slope.x * 0.05 * calm, 1.0, -slope.y * 0.05 * calm));
    vec3 halfVector = normalize(uKeyDirection + view);
    float glint = pow(max(dot(normal, halfVector), 0.0), 320.0) * 0.6;
    vec3 water = uDeep * (0.75 + 0.25 * slope.x);
    vec3 result = mix(water, reflected * color, fresnel) + uKeyColor * glint;
    gl_FragColor = vec4(result, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export const PRIDE_SKY_WATER_VERTEX = /* glsl */ `
  varying vec3 vWorld;
  #include <common>
  #include <logdepthbuf_pars_vertex>
  void main() {
    vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
    #include <logdepthbuf_vertex>
  }
`;

/**
 * Lower tiers and phones: the water reflects the sky and the far hills by
 * itself; the sails, bulbs and lanterns are drawn again as mirrored copies
 * under it, through the ripple shader below.
 */
export const PRIDE_SKY_WATER_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uDeep;
  uniform vec3 uKeyDirection;
  uniform vec3 uKeyColor;
  varying vec3 vWorld;
  #include <logdepthbuf_pars_fragment>
  ${PRIDE_HASH_GLSL}
  ${PRIDE_SKY_GLSL}
  ${PRIDE_RIPPLE_GLSL}
  ${PRIDE_FAR_SHORE_REFLECTION_GLSL}
  void main() {
    #include <logdepthbuf_fragment>
    vec3 toEye = cameraPosition - vWorld;
    float distanceToEye = length(toEye);
    vec3 view = toEye / distanceToEye;
    float calm = 1.0 / (1.0 + distanceToEye * 0.035);
    vec2 slope = prideRippleSlope(vWorld.xz * 0.8, uTime);
    vec3 normal = normalize(vec3(-slope.x * 0.06 * calm, 1.0, -slope.y * 0.03 * calm));
    vec3 reflected = reflect(-view, normal);
    reflected.y = abs(reflected.y);
    vec3 sky = prideSkyBase(reflected);
    float hill = 1.0 - smoothstep(-0.004, 0.004, reflected.y - prideFarShoreHeight(reflected));
    sky = mix(sky, vec3(0.012, 0.014, 0.03), hill * 0.92);
    float cosTheta = clamp(view.y, 0.0, 1.0);
    float fresnel = 0.02 + 0.98 * pow(1.0 - cosTheta, 5.0);
    fresnel = clamp(0.28 + fresnel * 0.82, 0.0, 1.0);
    vec3 halfVector = normalize(uKeyDirection + view);
    float glint = pow(max(dot(normal, halfVector), 0.0), 320.0) * 0.6;
    vec3 water = uDeep * (0.75 + 0.25 * slope.x);
    gl_FragColor = vec4(mix(water, sky, fresnel) + uKeyColor * glint, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** Mirrored copies of the bright things, broken by the same ripples. */
export const PRIDE_MIRROR_COPY_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uSwayTime;
  uniform float uWaterY;
  #ifdef PRIDE_SWAY
  attribute float _sway;
  #endif
  varying vec3 vWorld;
  varying float vDepth;
  #include <common>
  #include <logdepthbuf_pars_vertex>
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    #ifdef USE_INSTANCING
      world = modelMatrix * instanceMatrix * vec4(position, 1.0);
    #endif
    #ifdef PRIDE_SWAY
      float phase = world.x * 0.21 + world.z * 0.17;
      // The source is mirrored, so its sway is too: y flips.
      world.xyz += _sway * vec3(
        sin(uSwayTime * 0.9 + phase) * 0.14,
        -sin(uSwayTime * 1.3 + phase * 1.7) * 0.12,
        cos(uSwayTime * 0.7 + phase) * 0.12);
    #endif
    float depth = max(uWaterY - world.y, 0.0);
    vDepth = depth;
    world.x += sin(world.y * 2.6 + uTime * 1.4 + world.z * 0.3) * 0.05 * depth
      + sin(world.y * 7.0 - uTime * 2.2) * 0.02 * depth;
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
    // Depth-test the copy where its view ray meets the water, not at its
    // mirrored place under it: the opaque water then lets it through, and the
    // deck, masts and performers in front of that water still hide it.
    float rise = cameraPosition.y - world.y;
    if (rise > 0.001) {
      float t = clamp((cameraPosition.y - uWaterY) / rise, 0.0, 1.0) * 0.998;
      vec4 surface = projectionMatrix * viewMatrix *
        vec4(cameraPosition + (world.xyz - cameraPosition) * t, 1.0);
      gl_Position.z = surface.z / surface.w * gl_Position.w;
    }
    #include <logdepthbuf_vertex>
  }
`;

export const PRIDE_MIRROR_COPY_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uStrength;
  varying vec3 vWorld;
  varying float vDepth;
  #include <logdepthbuf_pars_fragment>
  ${PRIDE_HASH_GLSL}
  void main() {
    #include <logdepthbuf_fragment>
    // Break the image into soft vertical streaks that drift with the ripples.
    float lane = vWorld.x * 9.0 + sin(vWorld.y * 1.7 + uTime * 0.8) * 1.2;
    float streaks = 0.55 + 0.45 * sin(lane) * sin(lane * 0.37 + uTime * 0.6);
    float fade = exp(-vDepth * 0.12);
    gl_FragColor = vec4(uColor * uStrength * streaks * fade, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;
