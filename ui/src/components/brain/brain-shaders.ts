/** GLSL for the brain scene. Colours are the RealHax palette in linear light. */

/** How many memories can warm the tissue around them at once. */
export const HOT_SPOTS = 8;

const COMMON = /* glsl */ `
  #define STEEL vec3(0.610, 0.680, 0.716)
  #define BONE vec3(0.905, 0.888, 0.856)
  // A thread: steel in cold light. Where many cross they add up to white.
  #define THREAD vec3(0.430, 0.580, 0.770)
  #define RED vec3(0.955, 0.028, 0.072)
  // What happened. What is true is RED, how to do things is BONE.
  #define ICE vec3(0.070, 0.400, 1.000)
`;

const HEAT = /* glsl */ `
  uniform vec4 uHot[${HOT_SPOTS}];
  float heatAt(vec3 p, float reach) {
    float h = 0.0;
    for (int i = 0; i < ${HOT_SPOTS}; i++) {
      vec3 d = p - uHot[i].xyz;
      // Close to exp(-d2 / reach2), at a fraction of the cost.
      float q = max(0.0, 1.0 - dot(d, d) / (reach * reach * 6.0));
      h += uHot[i].w * q * q * q * q * q * q;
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
    vec3 page = vec3(0.00212, 0.00273, 0.00367);
    vec3 halo = vec3(0.0010, 0.0026, 0.0052) * exp(-r * r * 2.4);
    float edge = smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.86, vUv.y);
    vec3 c = page + halo * edge * uGrow;
    c += (grain(gl_FragCoord.xy) - 0.5) * 0.0011;
    gl_FragColor = vec4(c, 1.0);
  }
`;

export const THREAD_VERT = /* glsl */ `
  ${COMMON}
  ${HEAT}
  uniform float uTime;
  uniform float uMotion;
  uniform float uGrow;
  uniform float uFine;
  uniform float uSeen;
  uniform float uRoadStart;
  uniform float uRoads;
  attribute float aAlong;
  attribute float aSeed;
  // How bright it is at all, and how this stretch of it shines. See threadLook().
  attribute vec2 aLook;
  attribute vec3 aDir;
  attribute vec2 aRoad;
  varying vec3 vColour;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vec4 mid = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    float near = clamp((mv.z - mid.z) / 150.0 + 0.5, 0.0, 1.0);
    // Seen end-on a thread is a dot: without this it would burn out.
    float across = length(cross(normalize(normalMatrix * aDir), normalize(mv.xyz)));
    // They draw themselves from the stem upwards, each at its own pace.
    float level = (position.y + 105.0) / 175.0 + (aSeed - 0.5) * 0.24;
    float front = uGrow * 1.42 - 0.14;
    float grown = smoothstep(front, front - 0.07, level);
    float tip = exp(-(level - front) * (level - front) * 700.0) * step(uGrow, 0.999);
    float drift = uMotion * pow(0.5 + 0.5 * sin((aAlong * 1.6 + aSeed * 7.0) * 6.2831 - uTime * 0.6), 12.0);
    float lit = aLook.x * aLook.y * (0.08 + 0.92 * across * across) * (0.45 + 0.75 * near) * (1.0 + 0.55 * drift);
    // While one kind is shown its lights lead and the threads step back.
    vec3 c = THREAD * lit * (0.55 + 0.45 * uRoads);
    // Red runs along the threads a recall travelled, and around the memories it brought back.
    float since = uTime - uRoadStart - aRoad.y;
    float road = aRoad.x * smoothstep(0.0, 0.25, since);
    float heat = clamp(heatAt(position, 9.0) * 0.85 + road, 0.0, 1.0) * uRoads;
    c = mix(c, RED * lit * 3.2, heat);
    c = c * grown + STEEL * tip * aLook.x * 2.6;
    vColour = c * uFine * uSeen;
    gl_Position = projectionMatrix * mv;
  }
`;

/** How bright each group of threads is: folds, cerebellum, stem, the web between them, the net outside. */
const THREAD_BASE = [0.12, 0.074, 0.072, 0.07, 0.034];

const smoothstep = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** What never changes about the light of a thread at one point: worked out once, not in every frame. */
export function threadLook(kind: number, seed: number, along: number, x: number, y: number, z: number): [number, number] {
  const fade = kind === 2 ? smoothstep(1, 0.35, along) * smoothstep(0, 0.25, along) : kind === 3 ? 1.15 - 0.85 * along : 1;
  // Most threads are faint and a few are bright; and some stretches catch more light than others.
  const catches = 0.62 + 0.8 * (0.5 + 0.5 * Math.sin(x * 0.1 + 2 * Math.sin(y * 0.07)) * Math.sin(y * 0.12 + z * 0.09));
  return [THREAD_BASE[kind] * fade, (0.34 + 3.4 * seed ** 5) * catches];
}

export const THREAD_FRAG = /* glsl */ `
  varying vec3 vColour;
  void main() {
    gl_FragColor = vec4(vColour, 1.0);
  }
`;

export const LIGHT_VERT = /* glsl */ `
  ${COMMON}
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
  attribute float aTone;
  varying float vBright;
  varying float vRed;
  varying vec3 vTone;
  varying float vRing;
  varying float vSpin;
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
      float off = (distance(position, uWaveFrom) - age * 150.0) / 13.0;
      // The white ones sit so close together that they would flare up as one.
      swept = exp(-off * off) * smoothstep(1.6, 1.0, age) * (aTone > 1.5 ? 0.3 : 0.8);
    }
    float since = uTime - aPicked;
    float picked = aPicked > 0.0 && since > 0.0 && uUntil > 1.0e12 ? 1.0 : 0.0;
    float pop = picked * exp(-since * 2.6);
    float flashAge = uTime - aFlash;
    float flash = flashAge > 0.0 ? exp(-flashAge * 1.1) : 0.0;

    float breathe = 1.0 + uMotion * 0.10 * sin(uTime * 0.9 + aTurn * 90.0);
    float quiet = (1.0 - 0.86 * aDim) * (1.0 - 0.15 * uPicking * (1.0 - picked) * step(1.0e12, uUntil)) * mix(1.0, 0.25, aArchived);
    vRed = clamp(picked + flash, 0.0, 1.0);
    vBright = on * saved * (quiet * (0.75 + 1.25 * aStrength) * (0.30 + 0.90 * near) * breathe + spark * 1.4 + fresh * 1.1 + swept * 0.9 + picked * 0.25 * (1.0 - aDim) + pop * 1.6 + flash * 1.6);
    vBright = min(vBright, mix(vBright, 1.25 + pop + flash, vRed));
    vTone = aTone < 0.5 ? ICE : (aTone < 1.5 ? RED : BONE);
    vSpin = aTurn * 37.0;
    // Blue is the darkest of the three to the eye, white the brightest, and the white ones sit closest together.
    float even = aTone < 0.5 ? 1.95 : (aTone < 1.5 ? 1.05 : 0.62);
    vBright *= mix(even, 1.0, vRed);
    vRing = picked > 0.5 ? since : (flash > 0.02 ? flashAge : -1.0);
    float size = (aTone > 1.5 ? 0.82 : (aTone < 0.5 ? 1.22 : 1.0)) * (5.0 + 6.2 * aStrength) * uSize * (1.0 + 0.7 * spark + 0.5 * swept + 0.9 * picked + 1.3 * pop + 1.4 * flash);
    // Room for the glow around the core.
    gl_PointSize = clamp(size * 3.6 * uPx * (uView / -mv.z), 2.0, 160.0);
    gl_Position = projectionMatrix * mv;
  }
`;

export const LIGHT_FRAG = /* glsl */ `
  ${COMMON}
  varying float vBright;
  varying float vRed;
  varying vec3 vTone;
  varying float vRing;
  varying float vSpin;
  void main() {
    if (vBright < 0.004) discard;
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float d = length(p);
    if (d > 1.0) discard;
    float core = smoothstep(0.24 - 0.07 * vRed, 0.10 - 0.05 * vRed, d);
    float glow = exp(-d * d * 8.0) * 0.52 * (1.0 - d);
    // Fine rays, where threads meet in it.
    float a = atan(p.y, p.x) + vSpin;
    float rays = pow(0.5 + 0.5 * cos(a * 5.0), 18.0) + 0.7 * pow(0.5 + 0.5 * cos(a * 3.0 + 1.3), 26.0);
    glow += rays * exp(-d * 4.2) * (1.0 - d) * (0.45 + 0.55 * vRed);
    float ring = 0.0;
    if (vRing >= 0.0) {
      float r = 0.25 + vRing * 0.85;
      ring = smoothstep(0.05, 0.0, abs(d - r)) * exp(-vRing * 2.2) * 0.8;
    }
    vec3 c = mix(vTone, RED, vRed);
    // What a recall brought back burns white inside, so it never looks like a red light at rest.
    vec3 heart = mix(mix(vTone, BONE, vTone.b > vTone.r * 4.0 ? 0.16 : 0.38) * 1.3, vec3(1.35, 1.02, 1.02), vRed);
    gl_FragColor = vec4((heart * core + c * glow + c * ring) * vBright, 1.0);
  }
`;

export const PATH_VERT = /* glsl */ `
  uniform vec2 uScreen;
  attribute vec3 aNext;
  attribute float aSide;
  attribute float aAlong;
  attribute float aLane;
  varying float vAlong;
  varying float vSide;
  varying float vLane;
  void main() {
    vAlong = aAlong;
    vSide = aSide;
    vLane = aLane;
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
  uniform float uRoads;
  varying float vAlong;
  varying float vSide;
  varying float vLane;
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
    vec3 c = RED * (beam * 0.34 + halo * 0.25) * drawn;
    c += (RED + vec3(0.35, 0.22, 0.20) * beam) * (beam + halo) * tail * 1.5 * drawn;
    gl_FragColor = vec4(c * ends * uRoads, 1.0);
  }
`;
