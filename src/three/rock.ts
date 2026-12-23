import type { Rock } from "../lib/kinds";

export const FAMILY: Record<Rock, number> = {
  video: 0, image: 1, audio: 2, archive: 3, text: 4, program: 5, data: 6, other: 7,
};

export const ROCK_GLSL = `
float hash31(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}
float vnoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash31(i), hash31(i + vec3(1, 0, 0)), f.x), mix(hash31(i + vec3(0, 1, 0)), hash31(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash31(i + vec3(0, 0, 1)), hash31(i + vec3(1, 0, 1)), f.x), mix(hash31(i + vec3(0, 1, 1)), hash31(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
float fbm(vec3 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * vnoise(p);
    p = p * 2.03 + 7.1;
    a *= 0.5;
  }
  return s;
}
float stroke(float d, float w) {
  float aa = fwidth(d);
  return 1.0 - smoothstep(w, w + aa, abs(fract(d) - 0.5));
}
float marking(int family, vec2 p) {
  if (family == 0) return stroke((p.x + p.y) * 0.725, 0.07);
  if (family == 6) return stroke((p.x - p.y) * 0.725, 0.07);
  if (family == 4) return stroke(p.y, 0.06);
  if (family == 1) {
    vec2 q = p + vec2(0.5 * mod(floor(p.y), 2.0), 0.0);
    float d = length(fract(q) - 0.5);
    return 1.0 - smoothstep(0.13, 0.13 + fwidth(d), d);
  }
  if (family == 2) {
    float gate = step(0.42, fract(p.x * 0.55 + 0.5 * mod(floor(p.y), 2.0)));
    return stroke(p.y, 0.06) * gate;
  }
  if (family == 3) {
    float row = floor(p.y);
    float up = stroke(p.x * 0.5 + 0.5 * mod(row, 2.0), 0.03);
    return max(stroke(p.y + 0.5, 0.05), up);
  }
  if (family == 5) {
    vec2 q = p + vec2(0.5 * mod(floor(p.y), 2.0), 0.0);
    vec2 c = abs(fract(q) - 0.5);
    float d = min(max(c.x, c.y * 5.0), max(c.y, c.x * 5.0));
    return 1.0 - smoothstep(0.24, 0.24 + fwidth(d), d);
  }
  return 0.0;
}
float relief3(vec3 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    s += a * vnoise(p);
    p = p * 2.03 + 7.1;
    a *= 0.5;
  }
  return s;
}
float rockRelief(vec3 p) {
  return relief3(p * vec3(2.4, 7.5, 2.4)) * 0.055 + vnoise(p * vec3(1.5, 26.0, 1.5)) * 0.014 + vnoise(p * 24.0) * 0.009;
}
vec3 bumped(vec3 pos, vec3 n, vec3 rock, float amount) {
  float here = rockRelief(rock);
  float hx = rockRelief(rock + dFdx(rock)) - here;
  float hy = rockRelief(rock + dFdy(rock)) - here;
  vec3 dx = dFdx(pos);
  vec3 dy = dFdy(pos);
  vec3 r1 = cross(dy, n);
  vec3 r2 = cross(n, dx);
  float det = dot(dx, r1);
  vec3 g = sign(det) * (hx * r1 + hy * r2) * amount;
  return normalize(abs(det) * n - g);
}
`;

export function webglWorks(): boolean {
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return Boolean(gl);
  } catch {
    return false;
  }
}

let checked: boolean | null = null;
export const canRender3d = () => (checked ??= webglWorks());
