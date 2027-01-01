/** GLSL shared by the pictures. Colours are linear light. */

export const COLORS = /* glsl */ `
  #define STEEL vec3(0.610, 0.680, 0.716)
  #define BONE vec3(0.905, 0.888, 0.856)
  #define GLASS vec3(0.440, 0.560, 0.665)
  #define NIGHT vec3(0.034, 0.046, 0.058)
  #define RED vec3(0.955, 0.028, 0.072)
  #define EMBER vec3(0.407, 0.024, 0.053)
  #define FLAME vec3(1.000, 0.150, 0.035)
  #define ICE vec3(0.120, 0.470, 0.800)
  #define GOLD vec3(1.000, 0.440, 0.050)
  #define PAGE vec3(0.00212, 0.00273, 0.00367)
`;

/**
 * The photo studio every picture stands in: a tall cold lamp on the left, a
 * tall red one on the right and a white strip above. `d` is where a ray goes
 * as seen from the camera, `soft` how blurred the lamps are.
 */
export const STUDIO = /* glsl */ `
  float lampAt(vec3 d, vec3 at, vec2 size, float soft) {
    vec3 n = normalize(at);
    float f = dot(d, n);
    if (f <= 0.02) return 0.0;
    vec3 r = normalize(cross(vec3(0.0, 1.0, 0.001), n));
    vec3 u = cross(n, r);
    vec2 p = abs(vec2(dot(d, r), dot(d, u))) / f;
    vec2 q = smoothstep(size + soft, max(size - soft, 0.0), p);
    return q.x * q.y;
  }
  vec3 studio(vec3 d, float soft) {
    vec3 c = mix(vec3(0.0022, 0.0030, 0.0042), vec3(0.012, 0.017, 0.024), smoothstep(-0.5, 1.0, d.y));
    c += vec3(0.74, 0.90, 1.00) * 2.3 * lampAt(d, vec3(-0.95, 0.42, 0.34), vec2(0.26, 0.80), 0.05 + soft);
    c += RED * 3.6 * lampAt(d, vec3(0.98, 0.06, -0.06), vec2(0.42, 1.05), 0.10 + soft);
    c += vec3(1.00, 0.95, 0.90) * 2.7 * lampAt(d, vec3(0.12, 1.0, 0.30), vec2(0.60, 0.10), 0.05 + soft);
    c += RED * 0.55 * lampAt(d, vec3(-0.4, -0.5, -0.9), vec2(0.8, 0.35), 0.4 + soft);
    return c;
  }
`;

export const NOISE = /* glsl */ `
  float hash1(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noise(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash1(i), hash1(i + vec3(1, 0, 0)), f.x), mix(hash1(i + vec3(0, 1, 0)), hash1(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hash1(i + vec3(0, 0, 1)), hash1(i + vec3(1, 0, 1)), f.x), mix(hash1(i + vec3(0, 1, 1)), hash1(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  float fbm(vec3 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + vec3(11.3, 4.7, 8.1); a *= 0.5; }
    return s;
  }
`;

/** Position, normal and view direction as the camera sees them. */
export const LIT_VERT = /* glsl */ `
  varying vec3 vN;
  varying vec3 vV;
  varying vec3 vP;
  varying vec2 vUv2;
  void main() {
    vP = position;
    vUv2 = uv;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;
