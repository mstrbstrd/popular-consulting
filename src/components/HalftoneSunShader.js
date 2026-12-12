// One point per source cell. IDs persist across frames, including the flight
// from Radiant Lattice. Every fifth cell peels off to form the solar disc.
export const HALFTONE_SUN_VERTEX = `#version 300 es
precision highp float;
uniform vec2 u_res, u_pointer, u_grid;
uniform float u_time, u_light, u_energy, u_seed, u_printWidth, u_flight;
uniform vec3 u_waves[4];
uniform highp sampler2D u_lattice;
out vec4 v_ink;
out float v_round;
out vec4 v_sun;

float hash(float n) {
  vec3 p = fract(vec3(n)*vec3(.1031,.1030,.0973));
  p += dot(p,p.yzx+33.33);
  return fract((p.x+p.y)*p.z);
}
float bell(float x) { return exp(-x*x); }

void main() {
  float id = float(gl_VertexID);
  float row = floor(id/u_grid.x);
  float col = mod(id,u_grid.x);
  float originCol = mod(col + floor(.14*u_grid.x*sin(row*.094)), u_grid.x);
  vec2 source = (vec2(originCol,row)+.5)/u_grid;
  vec2 cell = u_res/u_grid;
  float pitch = max(cell.x,cell.y);
  float aspect = u_res.x/u_res.y;
  vec2 scale = vec2(aspect,1.);
  float width = aspect*u_printWidth;
  float portrait = 1.-smoothstep(.55,1.45,aspect);
  float a = hash(id+17.), b = hash(id+791.), c = hash(id+1877.);
  float phase = 6.283185*a + u_time*(.42+1.15*b);
  float t = u_time*.43 + 6.283185*u_seed;
  float offset = mod(row*3.,5.);
  bool sun = mod(col+offset,5.) < .5;
  vec2 pos;
  float size;
  float alpha = 1.;
  vec3 ink;
  float x;
  float y;

  v_sun = vec4(0.);
  if (sun) {
    // Rotate a tightly packed sunflower lattice. Bound the differential
    // motion to a fraction of a grain to keep the disc intact while revealing fine gaps.
    float i = row*(u_grid.x/5.) + floor(col/5.);
    float count = u_grid.x*u_grid.y/5.;
    float r = sqrt((i+.5)/count);
    float spacing = sqrt(3.141593/count);
    float radius = min(.316,width*(.13+.042*portrait));
    float angle = i*2.39996323 + .105*u_time + .085*sin(t+3.*r);
    vec2 ray = vec2(cos(angle),sin(angle));
    vec2 solar = r*ray + spacing*.075*vec2(sin(phase),cos(phase*1.13));
    vec2 center = vec2(.79-.055*portrait,.46+.038*portrait+.014*cos(t));
    // Clip only the outside edge of the packed points. No disc is drawn
    // underneath them, so the incoming particles still assemble visibly.
    v_sun = vec4(center.x*u_printWidth*u_res.x,(1.-center.y)*u_res.y,radius*u_res.y,1.);
    x = center.x + solar.x*radius/width;
    y = center.y + solar.y*radius;
    size = radius*u_res.y*spacing*(1.43+.16*a+.10*portrait);
    float hot = clamp(.46-.48*solar.y+.15*(1.-r)+.022*sin(phase)+.048*(c-.5),0.,1.);
    ink = mix(mix(vec3(1.,.105,.46),vec3(1.,.89,.48),hot),
              mix(vec3(.99,.29,.78),vec3(1.,.43,.87),hot),u_light);

  } else {
    // Unroll the other four cells into streams. Neighbours advect at different
    // speeds and cross their streamlines, while the ridges stay in place.
    float lane = (floor(row/3.)*3.+1.5+(mod(row,3.)-1.)*.48)/u_grid.y;
    float slot = col-floor(col/5.)-step(4.5-offset,mod(col,5.));
    float speed = (.022+.024*hash(row))*cos(8.*lane+u_seed*2.);
    // Keep individual drift bounded even after a long idle period.
    float travel = fract((slot+.5)/(u_grid.x*.8) + speed*u_time + .0038*sin(phase) + .003*cos(.7*phase+t));
    x = (travel*1.06-.03)/u_printWidth;
    y = lane*1.32-.16 + .119*sin(10.*x+lane*1.6-2.55) + .004*sin(phase) + .026*cos(t+lane*12.+x*6.);
    ink = vec3(0.);
    size = pitch;
  }

  float crest = .69-.295*bell((x-.68)*5.8)-.215*bell((x-.08)*6.);
  crest = mix(crest,.51+(crest-.4)*.54,portrait);
  float depth = y-crest;
  if (sun) {
    alpha *= 1.-smoothstep(-.009,.009,depth);
  } else {
    float rear = x-.30-.16*y+.045*sin(y*6.+t*.6);
    float backInk = bell(rear*6.9)+.54*bell(x*5.)*bell(y*3.);
    float shadow = x-.69+depth*.32+.051*sin(depth*9.+t);
    float frontInk = .97*bell(shadow*7.7)+.92*bell((x-.085+depth*.14)*6.3)
                     *smoothstep(-.18,.46,depth)+.32*bell((depth-.46)*5.)+.09;
    frontInk *= 1.-.86*bell((x-.312)*6.8)*bell(depth*5.8);
    float density = clamp(mix(backInk,frontInk,smoothstep(-.008,.008,depth)),0.,1.);
    float flow = x*9.+y*4.+sin(6.*y-t)*1.7-t*1.2+.55*sin(phase);
    vec3 night = mix(vec3(.13,.88,1.),vec3(1.,.24,.7),.5+.5*sin(flow));
    night = mix(night,vec3(.39,.32,1.),.5+.5*cos(flow*.82));
    float gleam = bell(4.*sin(phase*.53+flow));
    night *= .49+.39*bell((density-.54)*4.)+.22*c;
    night += vec3(.17,.19,.22)*gleam*density;
    vec3 day = mix(vec3(.017,.014,.026),night,.19*bell((density-.46)*6.)*b);
    ink = mix(night,day,u_light);
    size *= (.26+1.27*density)*(.81+.29*c+.11*sin(phase));
    alpha *= smoothstep(.012,.105,density);
  }

  pos = vec2(x*u_printWidth,y);
  vec2 delta = (pos-vec2(u_pointer.x,1.-u_pointer.y))*scale;
  float wake = u_energy*exp(-dot(delta,delta)*22.);
  vec2 drift = (delta*.25 + vec2(-delta.y,delta.x)*(.42+.49*c))*wake;
  vec2 wave = vec2(0.);
  float shine = wake;
  for (int i=0; i<4; ++i) {
    float age = u_time-u_waves[i].z;
    if (age>=3.6) break;
    vec2 d = (pos-vec2(u_waves[i].x,1.-u_waves[i].y))*scale;
    float r = length(d);
    float dist = r-age*(.54+.1*b);
    float envelope = bell(dist*7.)*(1.-smoothstep(.1,3.6,age));
    wave += d/max(.001,r)*envelope*(.018+.031*c)*cos(dist*26.);
    shine += envelope;
  }
  // Let taps pass through the sun as light. Only the loose wave grains
  // scatter, with a bounded excursion even where four fronts intersect.
  vec2 displacement = drift + wave;
  displacement /= 1.+length(displacement)*4.;
  if (sun) {
    ink = mix(ink,vec3(1.,.91,.72),min(1.,shine)*.46);
  } else {
    pos += displacement/scale;
    ink = mix(ink,mix(vec3(.2,.94,1.),vec3(1.,.23,.77),a),min(1.,shine)*.74);
  }

  // Release in a travelling front. The sun gathers first, followed by
  // the foreground streams. Stagger arrivals to avoid a single hard cut.
  float release = .25*source.x+.08*b+.045*sin(source.y*8.)+.05;
  float arrival = sun ? .6+.17*a : .76+.23*a;
  float progress = smoothstep(release,arrival,u_flight);
  if (progress<1.) {
    vec3 original = textureLod(u_lattice,source,0.).rgb;
    float arc = sin(3.14159*progress);
    vec2 bend = sun ? vec2(.085*sin(source.y*6.),-.22+.09*b)
                    : vec2(.048*sin(phase),.11*sin(8.*source.x+4.*source.y)+.085*(c-.5));
    pos = mix(source,pos,progress) + arc*bend;
    size = mix(pitch+1.,size,progress)*(1.-.39*arc);
    ink = mix(original,ink,smoothstep(.1,.88,progress));
    alpha = mix(1.,alpha,smoothstep(.52,1.,progress));
  }
  v_sun.w *= smoothstep(.94,1.,progress);
  v_ink = vec4(ink,alpha);
  v_round = smoothstep(0.,.24,progress);
  gl_Position = vec4(pos*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
  gl_PointSize = max(1.,size);
}`;

export const HALFTONE_SUN_SHADER = `#version 300 es
precision highp float;
in vec4 v_ink;
in float v_round;
in vec4 v_sun;
uniform highp sampler2D u_lattice;
uniform vec2 u_res;
out vec4 fragColor;
void main() {
  float d = length(gl_PointCoord-.5);
  float edge = min(.23,fwidth(d)*.6);
  float mask = 1.-v_round*smoothstep(.5-edge,.5,d);
  if (v_sun.w > 0.) {
    float rim = length(gl_FragCoord.xy-v_sun.xy)-v_sun.z;
    mask *= 1.-v_sun.w*smoothstep(-.45,.65,rim);
  }
  vec3 pigment = v_ink.rgb;
  if (v_round < 1.) {
    vec2 uv = gl_FragCoord.xy/u_res;
    pigment = mix(textureLod(u_lattice,vec2(uv.x,1.-uv.y),0.).rgb,pigment,v_round);
  }
  fragColor = vec4(pigment,v_ink.a*mask);
}`;
