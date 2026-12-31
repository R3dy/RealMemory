/** GLSL for the brain scene. Colours are the RealHax palette in linear light. */

/** How many memories can warm the tissue around them at once. */
export const HOT_SPOTS = 8;

const COMMON = /* glsl */ `
  #define STEEL vec3(0.610, 0.680, 0.716)
  #define BONE vec3(0.905, 0.888, 0.856)
  // Steel held against the night: cooler and deeper, for the glass.
  #define GLASS vec3(0.440, 0.560, 0.665)
  #define NIGHT vec3(0.034, 0.046, 0.058)
  #define RED vec3(0.955, 0.028, 0.072)
  #define EMBER vec3(0.407, 0.024, 0.053)
`;

const HEAT = /* glsl */ `
  uniform vec4 uHot[${HOT_SPOTS}];
  float heatAt(vec3 p, float reach) {
    float h = 0.0;
    for (int i = 0; i < ${HOT_SPOTS}; i++) {
      vec3 d = p - uHot[i].xyz;
      h += uHot[i].w * exp(-dot(d, d) / (reach * reach));
    }
    return min(h, 1.6);
  }
`;

export const BACKDROP_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/** Night around the brain. Falls to the page colour at the edges, so no frame shows. */
export const BACKDROP_FRAG = /* glsl */ `
  ${COMMON}
  uniform vec2 uCentre;
  uniform float uAspect;
  uniform float uRadius;
  uniform float uGrow;
  varying vec2 vUv;
  float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  void main() {
    vec2 d = (vUv - uCentre) * vec2(uAspect, 1.0);
    float r = length(d) / uRadius;
    vec3 page = vec3(0.00335, 0.00478, 0.00700);
    vec3 halo = vec3(0.0075, 0.0112, 0.0155) * exp(-r * r * 2.0);
    vec3 warm = EMBER * 0.022 * exp(-dot(d - vec2(0.02, -0.02), d - vec2(0.02, -0.02)) / (uRadius * uRadius * 0.16));
    float edge = smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.86, vUv.y);
    vec3 c = page + (halo + warm) * edge * uGrow;
    c += (grain(gl_FragCoord.xy) - 0.5) * 0.0011;
    gl_FragColor = vec4(c, 1.0);
  }
`;

export const SHELL_VERT = /* glsl */ `
  attribute float aDepth;
  varying float vDepth;
  varying vec3 vNormal;
  varying vec3 vView;
  varying vec3 vPos;
  void main() {
    vDepth = aDepth;
    vPos = position;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vView = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

export const SHELL_FRAG = /* glsl */ `
  ${COMMON}
  ${HEAT}
  uniform float uGrow;
  uniform float uLife;
  varying float vDepth;
  varying vec3 vNormal;
  varying vec3 vView;
  varying vec3 vPos;
  void main() {
    vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
    vec3 v = normalize(vView);
    float facing = clamp(dot(n, v), 0.0, 1.0);
    float rim = pow(1.0 - facing, 2.6);
    // The surface forms from the stem upwards behind a bright edge.
    float level = (vPos.y + 80.0) / 160.0;
    float front = uGrow * 1.35 - 0.1;
    float made = smoothstep(front, front - 0.10, level);
    float edge = exp(-pow((level - front) * 26.0, 2.0)) * step(uGrow, 0.999);

    float open = smoothstep(0.85, 0.12, vDepth);
    vec3 key = normalize(vec3(-0.55, 0.70, 0.48));
    vec3 low = normalize(vec3(0.80, -0.30, 0.30));
    float lit = max(dot(n, key), 0.0);
    float gloss = pow(max(dot(reflect(-key, n), v), 0.0), 26.0);
    float under = pow(max(dot(n, low), 0.0), 2.0);

    // Dark glass: the folds read by light on their crowns, the grooves stay night.
    vec3 c = NIGHT * (0.10 + 1.25 * lit * lit * open);
    c += GLASS * (pow(rim, 1.25) * 0.62 + rim * 0.10) * open;
    c += BONE * gloss * 0.17 * open;
    c += EMBER * under * under * 0.20 * open;
    float heat = heatAt(vPos, 15.0);
    c += RED * heat * (0.045 + 0.20 * lit * open + 0.62 * rim * open);
    float body = 0.62 + 0.3 * rim;
    c = c * made + (STEEL * 0.5 + BONE * 0.5) * edge * (0.3 + rim) * 0.8;
    c *= 0.34 + 0.66 * uLife;
    gl_FragColor = vec4(c, body * made);
  }
`;

export const FIBRE_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uMotion;
  attribute float aAlong;
  attribute float aSeed;
  attribute vec3 aDir;
  attribute vec4 aFire;
  varying vec4 vFire;
  varying float vAlong;
  varying float vSeed;
  varying float vSheen;
  varying float vNear;
  varying vec3 vPos;
  void main() {
    vAlong = aAlong;
    vSeed = aSeed;
    vFire = aFire;
    vPos = position;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vec3 d = normalize(normalMatrix * aDir);
    // Threads shine where they run across the light, like silk.
    float along = dot(d, normalize(vec3(-0.45, 0.75, 0.55)));
    vSheen = pow(1.0 - along * along, 3.0);
    vNear = clamp((modelViewMatrix * vec4(position, 1.0)).z - (modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).z, -80.0, 80.0) / 160.0 + 0.5;
    gl_Position = projectionMatrix * mv;
  }
`;

export const FIBRE_FRAG = /* glsl */ `
  ${COMMON}
  ${HEAT}
  uniform float uTime;
  uniform float uMotion;
  uniform float uGrow;
  uniform float uLife;
  varying vec4 vFire;
  varying float vAlong;
  varying float vSeed;
  varying float vSheen;
  varying float vNear;
  varying vec3 vPos;
  void main() {
    // Grow from the stem and the middle out to the folds.
    float reach = uGrow * 1.7 - vSeed * 0.5;
    float back = 1.0 - vAlong;
    float grown = smoothstep(reach, reach - 0.08, back);
    float tip = exp(-pow((back - reach) * 18.0, 2.0)) * step(uGrow, 0.999);
    float drift = uMotion * pow(0.5 + 0.5 * sin((vAlong * 1.6 + vSeed * 7.0) * 6.2831 - uTime * 0.7), 10.0);
    // Where they bundle up on the way to the stem they would burn out: thin them.
    float bundle = 1.0 - 0.82 * smoothstep(0.35, 0.95, vAlong);
    float base = (0.010 + 0.070 * vSheen) * (0.30 + 1.0 * vNear) * (0.6 + 0.8 * vSeed) * bundle;
    float heat = heatAt(vPos, 13.0);
    vec3 c = GLASS * base * (1.25 + drift * 1.1);
    c = mix(c, RED * (base * 4.5 + 0.02), clamp(heat, 0.0, 1.0) * 0.9);
    // An impulse leaves the memory that fired, both ways, with a fading trail.
    float age = vFire.x > 0.0 ? mod(uTime + vFire.y, vFire.x) : 99.0;
    float away = abs(vAlong - vFire.z);
    float head = age * 0.85;
    float trail = away < head ? exp(-(head - away) * 6.5) : exp(-(away - head) * 70.0);
    float pulse = trail * exp(-age * 1.15) * vFire.w * uMotion * uLife * step(1.0, uGrow);
    c += mix(GLASS, BONE, 0.55) * pulse * (0.30 + 0.70 * vNear) * 0.62;
    c = c * grown * (0.25 + 0.75 * uLife) + BONE * tip * 0.5;
    gl_FragColor = vec4(c, 1.0);
  }
`;

export const LIGHT_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uMotion;
  uniform float uGrow;
  uniform float uPx;
  uniform float uView;
  uniform float uUntil;
  uniform float uPicking;
  uniform float uWave;
  uniform vec3 uWaveFrom;
  uniform float uSize;
  attribute float aStrength;
  attribute float aArchived;
  attribute float aTurn;
  attribute float aSaved;
  attribute float aDim;
  attribute float aPicked;
  attribute float aFlash;
  attribute vec2 aFire;
  attribute float aMark;
  uniform float uLife;
  varying float vBright;
  varying float vMark;
  varying float vRed;
  varying float vCool;
  varying float vRing;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vec4 mid = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    float near = clamp((mv.z - mid.z) / 160.0 + 0.5, 0.0, 1.0);

    // Arrival: they switch on in the order they were saved.
    float turn = (uGrow - 0.32) / 0.68 - aTurn * 0.86;
    float on = smoothstep(0.0, 0.03, turn);
    float spark = exp(-max(turn, 0.0) * 16.0) * on * step(uGrow, 0.999);
    float saved = step(aSaved, uUntil);
    float fresh = saved * exp(-max(uUntil - aSaved, 0.0) / 90.0) * step(uUntil, 1.0e12);

    // A recall searches outwards from the front of the brain.
    float swept = 0.0;
    if (uWave > 0.0) {
      float age = uTime - uWave;
      swept = exp(-pow((distance(position, uWaveFrom) - age * 150.0) / 13.0, 2.0)) * smoothstep(1.6, 1.0, age);
    }
    float since = uTime - aPicked;
    float picked = aPicked > 0.0 && since > 0.0 && uUntil > 1.0e12 ? 1.0 : 0.0;
    float pop = picked * exp(-since * 2.6);
    float flashAge = uTime - aFlash;
    float flash = flashAge > 0.0 ? exp(-flashAge * 1.1) : 0.0;

    // A neuron fires: a sharp rise, a slower fall.
    float beat = aFire.x > 0.0 ? mod(uTime + aFire.y, aFire.x) : 99.0;
    float fire = uMotion * uLife * step(1.0, uGrow) * step(1.0e12, uUntil) * (1.0 - aDim) * smoothstep(0.0, 0.05, beat) * exp(-max(beat - 0.05, 0.0) * 4.0);
    vMark = aMark;

    float breathe = 1.0 + uMotion * 0.10 * sin(uTime * 0.9 + aTurn * 90.0);
    float quiet = (1.0 - 0.86 * aDim) * (1.0 - 0.30 * uPicking * (1.0 - picked) * step(1.0e12, uUntil)) * mix(1.0, 0.25, aArchived);
    vRed = clamp(picked + flash, 0.0, 1.0);
    vBright = on * saved * (quiet * (0.55 + 1.25 * aStrength) * (0.45 + 0.75 * near) * breathe + spark * 1.4 + fresh * 1.1 + swept * 0.9 + fire * (1.1 + 0.9 * near) + aMark * 0.8 + picked * 0.9 + pop * 2.0 + flash * 2.0) * (0.12 + 0.88 * uLife);
    vCool = 1.0 - aStrength;
    vRing = picked > 0.5 ? since : (flash > 0.02 ? flashAge : (fire > 0.01 ? beat * 1.5 + 0.12 : -1.0));
    float size = (3.8 + 5.4 * aStrength) * uSize * (1.0 + 0.7 * spark + 0.5 * swept + 0.95 * fire + 0.9 * aMark + 1.1 * picked + 1.5 * pop + 1.4 * flash);
    // Room for the glow around the core.
    gl_PointSize = clamp(size * 3.6 * uPx * (uView / -mv.z), 2.0, 160.0);
    gl_Position = projectionMatrix * mv;
  }
`;

export const LIGHT_FRAG = /* glsl */ `
  ${COMMON}
  varying float vBright;
  varying float vRed;
  varying float vCool;
  varying float vRing;
  varying float vMark;
  void main() {
    if (vBright < 0.004) discard;
    float d = length(gl_PointCoord * 2.0 - 1.0);
    if (d > 1.0) discard;
    float core = smoothstep(0.24, 0.10, d);
    float glow = exp(-d * d * 9.0) * 0.34 * (1.0 - d);
    float ring = 0.0;
    if (vRing >= 0.0) {
      float r = 0.25 + vRing * 0.85;
      ring = smoothstep(0.05, 0.0, abs(d - r)) * exp(-vRing * 2.2) * 0.8;
    }
    ring += vMark * smoothstep(0.045, 0.0, abs(d - 0.46)) * 0.55;
    vec3 tint = mix(BONE, STEEL * 0.8, vCool);
    vec3 c = mix(tint, RED, vRed);
    vec3 heart = mix(tint * 1.15, vec3(1.0, 0.52, 0.50), vRed);
    gl_FragColor = vec4((heart * core + c * glow + c * ring) * vBright, 1.0);
  }
`;

export const PATH_VERT = /* glsl */ `
  uniform vec2 uScreen;
  attribute vec3 aNext;
  attribute float aSide;
  attribute float aAlong;
  attribute float aLane;
  attribute float aRed;
  varying float vRed;
  varying float vAlong;
  varying float vSide;
  varying float vLane;
  void main() {
    vAlong = aAlong;
    vSide = aSide;
    vLane = aLane;
    vRed = aRed;
    vec4 a = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    vec4 b = projectionMatrix * modelViewMatrix * vec4(aNext, 1.0);
    vec2 d = (b.xy / b.w - a.xy / a.w) * uScreen;
    vec2 across = normalize(vec2(-d.y, d.x) + 1e-5);
    a.xy += across * aSide * 5.0 / uScreen * a.w;
    gl_Position = a;
  }
`;

export const PATH_FRAG = /* glsl */ `
  ${COMMON}
  uniform float uTime;
  uniform float uStart;
  uniform float uLoop;
  varying float vAlong;
  varying float vSide;
  varying float vLane;
  varying float vRed;
  void main() {
    float t = uTime - uStart - vLane * 0.16;
    if (t < 0.0) discard;
    float head = uLoop > 0.5 ? t / 0.95 : 2.0;
    float drawn = smoothstep(head, head - 0.03, vAlong);
    // Then a pulse now and again, while the recall is on screen.
    float again = uLoop > 0.5 ? fract((t - 1.6) / 4.2) * 2.4 : 3.0;
    float lead = t > 1.6 ? again : head;
    float tail = vAlong < lead ? exp(-(lead - vAlong) * 7.0) : exp(-(vAlong - lead) * 60.0);
    float beam = exp(-vSide * vSide * 26.0);
    float halo = exp(-vSide * vSide * 4.0) * 0.22;
    float ends = smoothstep(0.0, 0.05, vAlong);
    vec3 ink = mix(STEEL * 0.8, RED, vRed);
    vec3 c = ink * (beam * 0.34 + halo * 0.25) * drawn;
    c += (ink + mix(vec3(0.25), vec3(0.35, 0.22, 0.20), vRed) * beam) * (beam + halo) * tail * 1.5 * drawn;
    gl_FragColor = vec4(c * ends, 1.0);
  }
`;

export const SPARK_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uMotion;
  uniform float uGrow;
  uniform float uLife;
  uniform float uPx;
  uniform float uView;
  uniform float uHush;
  uniform float uSteps;
  uniform sampler2D uFibres;
  attribute vec2 aWhich;
  attribute vec4 aFire;
  varying float vBright;
  void main() {
    float age = aFire.x > 0.0 ? mod(uTime + aFire.y, aFire.x) : 99.0;
    float at = aFire.z + aWhich.y * age * 0.85;
    float alive = step(0.0, at) * step(at, 1.0) * exp(-age * 1.0) * aFire.w * uMotion * uLife * uHush * step(1.0, uGrow);
    float x = clamp(at, 0.0, 1.0) * (uSteps - 1.0);
    int i = int(floor(x));
    int f = int(aWhich.x);
    vec3 p = mix(texelFetch(uFibres, ivec2(i, f), 0).xyz, texelFetch(uFibres, ivec2(min(i + 1, int(uSteps) - 1), f), 0).xyz, fract(x));
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vec4 mid = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    float near = clamp((mv.z - mid.z) / 160.0 + 0.5, 0.0, 1.0);
    vBright = alive * (0.35 + 0.8 * near);
    gl_PointSize = vBright < 0.01 ? 0.0 : clamp((5.0 + 7.0 * alive) * uPx * (uView / -mv.z), 2.0, 40.0);
    gl_Position = vBright < 0.01 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
  }
`;

export const SPARK_FRAG = /* glsl */ `
  ${COMMON}
  varying float vBright;
  void main() {
    float d = length(gl_PointCoord * 2.0 - 1.0);
    if (d > 1.0) discard;
    float glow = exp(-d * d * 11.0) + 0.14 * (1.0 - d);
    gl_FragColor = vec4(mix(STEEL, BONE, 0.7) * glow * vBright * 1.25, 1.0);
  }
`;
