// The dot screen is the final print pass. Bayer quantization would add a
// second grid, tinting the paper and breaking up the solid solar disc.
export const HALFTONE_SUN_SHADER = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 fragColor;
uniform vec2 u_res, u_pointer, u_pulseOrigin;
uniform float u_time, u_pulseAge, u_printWidth;

float bell(float x) { return exp(-x*x); }

void main() {
  vec2 p = vec2(v_uv.x, 1.0 - v_uv.y);
  float aspect = u_res.x / u_res.y;
  p.x /= u_printWidth;
  float portrait = 1.0 - smoothstep(0.55, 1.6, aspect);
  float t = u_time * 0.32;
  float x = p.x + 0.016 * sin(t) + 0.045 * (u_pointer.x - 0.5);
  float distanceToTap = length((v_uv - u_pulseOrigin) * vec2(aspect, 1.0));
  float ripple = 0.044 * bell((distanceToTap - u_pulseAge * 0.38) * 12.0)
                 * (1.0 - smoothstep(0.0, 3.0, u_pulseAge));
  float y = p.y + ripple + 0.018 * sin(9.0*x + t) + 0.06 * (u_pointer.y - 0.5);

  vec3 paper = vec3(0.956, 0.942, 0.904);
  vec2 solar = (p - vec2(0.795 - portrait*0.056, 0.47 + portrait*0.035))
               * vec2(aspect*u_printWidth, 1.0);
  float radius = min(0.318, aspect * u_printWidth * (0.127 + portrait*0.03));
  float edge = 1.0 / u_res.y;
  float disc = 1.0 - smoothstep(radius-edge, radius+edge, length(solar));
  vec3 sky = mix(paper, vec3(1.0, 0.369, 0.852), disc);

  // Two folds in paper space. The rear shadow curls toward the valley.
  float rear = x - 0.315 - 0.175*y + 0.028*sin(y*6.0 + t);
  float backInk = 0.938*bell(rear*7.0) + 0.62*bell((x+0.12-y*0.1)*4.0)*bell(y*3.2);
  backInk *= 1.0 - smoothstep(0.56, 0.72, x);
  float crest = 0.69 - 0.29*bell((x-0.68)*5.8) - 0.21*bell((x-0.092)*6.0)
                + 0.024*sin(x*14.0-t);
  crest = mix(crest, 0.515 + (crest-0.40)*0.54, portrait);
  float depth = y - crest;
  float front = smoothstep(-edge, edge, depth);
  float shadow = x - 0.69 + depth*0.32;
  float frontInk = 0.89*bell(shadow*8.3) + 0.94*bell((x-0.085+depth*0.14)*6.3)
                   * smoothstep(-0.18, 0.46, depth)
                   + 0.28*bell((depth-0.46)*5.0) + 0.082;
  frontInk *= 1.0 - 0.88*bell((x-0.312)*6.8)*bell(depth*5.8);
  float ink = mix(backInk, frontInk, front);

  // Warp the screen along the cloth. A cosine pair joins black dots into
  // diamonds at half tone, then closes the remaining white pinholes.
  vec2 sheet = vec2(x*aspect*u_printWidth, y);
  sheet.x += 0.034*sin(y*4.2 + x*5.0 + t*0.55);
  sheet.y -= 0.138*sin(x*10.0 + y*1.65 - t*0.42) * min(1.0,aspect);
  float pitch = max(5.8, u_res.x*u_printWidth/105.0);
  vec2 grid = mat2(0.84,0.543,-0.543,0.84)*sheet*(6.283185*u_res.y/pitch);
  float screen = (cos(grid.x)+cos(grid.y))*0.25 + 0.5;
  float aa = clamp(0.5*fwidth(screen), 0.025, 0.19);
  float dots = smoothstep(0.0, 0.09, ink) * smoothstep(screen-aa,screen+aa,ink*1.04-0.045);
  vec3 base = mix(sky, paper, front);
  fragColor = vec4(mix(base, vec3(0.016,0.014,0.022), dots), 1.0);
}`;
