// The camera always faces the centre. Reflection across its vertical plane
// preserves gravity, disk crossings and capture, but NOT the disk or sky colour.
import {
  DARK_BAYER_GLSL,
  DARK_GEODESIC_GLSL,
  DARK_MATERIAL_GLSL,
} from "../utils/visualRuntimeDarkShaders";

export const BLACK_HOLE_PAIRED_SHADER = `#version 300 es
precision highp float;
uniform float u_time;
uniform vec2 u_res;
uniform vec2 u_mouse;
uniform float u_zoom;
layout(location=0) out vec4 leftColor;
layout(location=1) out vec4 rightColor;

#define TAU 6.28318530718
#define BH_MASS 1.0
#define SCHWARZSCHILD_R (2.0 * BH_MASS)
#define PHOTON_SPHERE_R (1.5 * SCHWARZSCHILD_R)
#define DISK_INNER 2.8
#define DISK_OUTER 12.0
#define NUM_STEPS 200
#define STEP_SIZE 0.08

${DARK_GEODESIC_GLSL}
${DARK_MATERIAL_GLSL}

void addHit(inout vec4 disk, vec3 hit, vec3 camera) {
  if (disk.a >= 0.95) return;
  vec3 color = diskColor(hit, camera, u_time);
  float opacity = clamp(length(color) * 0.7, 0.0, 0.9);
  disk += vec4(color, 1.0) * (1.0 - disk.a) * opacity;
}

vec4 shadeRay(vec3 direction, vec4 disk, float minR, bool absorbed) {
  vec3 sky = absorbed
    ? psychePalette(u_time * 0.15, 0.0) * exp(-(minR - SCHWARZSCHILD_R * 0.48) * 4.0) * 0.15
    : stars(normalize(direction), u_time);
  vec3 color = mix(sky, disk.rgb / max(disk.a, 0.001), disk.a);
  float d = abs(minR - PHOTON_SPHERE_R);
  float ring = exp(-d * d * 8.0) * 0.8 + exp(-d * 20.0) * 1.5;
  color += psychePalette(u_time * 0.12 + minR * 0.3, 0.15) * ring;
  if (minR < PHOTON_SPHERE_R * 1.3 && !absorbed) {
    color *= 1.0 + 2.0 * exp(-(minR - PHOTON_SPHERE_R) * 3.0);
  }
  // Tone-map before storing in RGBA8. Reserve 51 levels below black for
  // negative palette components that contribute to the final saturation.
  color = max(color, vec3(-0.13));
  return vec4(0.2 + 0.8 * color / (color + 0.65), 1.0);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - u_res * 0.5) / min(u_res.x, u_res.y);
  float angle = u_time * 0.06 + u_mouse.x * 2.0 - 1.0;
  float elevation = 0.35 + u_mouse.y - 0.5 + 0.1 * sin(u_time * 0.05);
  vec3 camera = u_zoom * vec3(cos(angle) * cos(elevation), sin(elevation), sin(angle) * cos(elevation));
  vec3 forward = normalize(-camera);
  vec3 right = normalize(cross(forward, vec3(0, 1, 0)));
  vec3 up = cross(right, forward);
  vec3 pos = camera;
  vec3 vel = normalize(uv.x * right + uv.y * up + 1.4 * forward);
  float minR = 100.0;
  bool absorbed = false;
  vec4 leftDisk = vec4(0.0), rightDisk = vec4(0.0);

  for (int i = 0; i < NUM_STEPS; i++) {
    float r = length(pos);
    minR = min(minR, r);
    if (r < SCHWARZSCHILD_R * 0.48) { absorbed = true; break; }
    float prevY = pos.y;
    float h = STEP_SIZE * clamp(r * 0.3, 0.3, 4.0);
    rk4Step(pos, vel, h);
    if (prevY * pos.y < 0.0) {
      float frac = abs(prevY) / (abs(prevY) + abs(pos.y) + 0.0001);
      vec3 hit = pos - vel * h * (1.0 - frac);
      float radius = length(hit.xz);
      if (radius > DISK_INNER && radius < DISK_OUTER) {
        addHit(leftDisk, hit, camera);
        addHit(rightDisk, reflect(hit, right), camera);
      }
    }
    if (r > 120.0) break;
  }
  leftColor = shadeRay(vel, leftDisk, minR, absorbed);
  rightColor = shadeRay(reflect(vel, right), rightDisk, minR, absorbed);
}`;

export const BLACK_HOLE_COMPOSITE_SHADER = `#version 300 es
precision highp float;
precision highp int;
in vec2 v_uv;
out vec4 fragColor;
uniform sampler2D u_frame;
uniform sampler2D u_right;
uniform float u_time;
uniform vec2 u_res;

${DARK_BAYER_GLSL}

// Reconstruct the full raster before applying subpixel chromatic offsets.
// Integer fetches keep the seam continuous for both even and odd widths.
vec3 sampleRay(int x) {
  int width = int(u_res.x);
  int y = int(gl_FragCoord.y);
  x = clamp(x, 0, width - 1);
  if (x < (width + 1) / 2) return texelFetch(u_frame, ivec2(x, y), 0).rgb;
  return texelFetch(u_right, ivec2(width - 1 - x, y), 0).rgb;
}

void main() {
  int x = int(gl_FragCoord.x);
  float offset = (0.006 + 0.003 * sin(u_time * 1.8)) * min(u_res.x, u_res.y);
  int lo = int(floor(offset));
  float weight = fract(offset);
  vec3 color = vec3(
    mix(sampleRay(x + lo).r, sampleRay(x + lo + 1).r, weight),
    sampleRay(x).g,
    mix(sampleRay(x - lo).b, sampleRay(x - lo - 1).b, weight)
  );
  color = (color - 0.2) * 1.25;
  float gray = dot(color, vec3(0.299, 0.587, 0.114));
  color = mix(vec3(gray), color, 1.3);

  // Feather the boundaries of the original three-level ordered dither.
  vec3 level = color * 3.0 + bayer4(gl_FragCoord.xy);
  vec3 nearest = floor(level + 0.5);
  vec3 dithered = (nearest - 1.0 + smoothstep(vec3(-0.09), vec3(0.09), level - nearest)) / 3.0;
  color = mix(color, dithered, 0.62);
  color *= 0.78 * (0.96 + 0.022 * sin(gl_FragCoord.y * 0.5 + u_time * 14.0));
  vec2 cv = v_uv * 2.0 - 1.0;
  color *= clamp(1.0 - 0.35 * dot(cv * cv, cv * cv), 0.0, 1.0);
  float lum = dot(color, vec3(0.299, 0.587, 0.114));
  color += color * smoothstep(0.4, 1.0, lum) * 0.3;
  fragColor = vec4(color, 1.0);
}`;
