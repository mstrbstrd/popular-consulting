// One point per source cell. IDs persist across frames, including the flight
// from Radiant Lattice. Every tenth cell peels off to form the solar disc.
export const HALFTONE_SUN_VERTEX = `#version 300 es
precision highp float;
uniform vec2 u_res, u_pointer, u_grid;
uniform float u_time, u_light, u_energy, u_seed, u_printWidth, u_flight;
uniform vec3 u_waves[4];
uniform highp sampler2D u_lattice;
out vec4 v_ink;
out float v_round;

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
  float offset = mod(row*7.,10.);
  bool sun = mod(col+offset,10.) < .5;
  vec2 pos;
  float size;
  float alpha = 1.;
  vec3 ink;
  float x;
  float y;

  if (sun) {
    // Equal area orbits. Each grain has its own angular speed and radial drift.
    float i = row*(u_grid.x/10.) + floor(col/10.);
    float count = u_grid.x*u_grid.y/10.;
    float r = sqrt((i+.5)/count);
    float angle = i*2.399963 + u_time*(.18-.29*r+.047*(b-.5));
    float radius = min(.316,width*(.13+.042*portrait));
    float orbit = r + .018*sin(phase) + .12*pow(r,12.)*pow(c,5.);
    vec2 center = vec2(.79-.055*portrait,.46+.038*portrait+.018*cos(t));
    vec2 ray = vec2(cos(angle),sin(angle));
    vec2 solar = ray*orbit;
    x = center.x + solar.x*radius/width;
    y = center.y + solar.y*radius;
    size = radius*u_res.y*sqrt(3.14159/count)*(.92+.36*a+.14*sin(phase));
    float hot = clamp(.49-.44*solar.y+.28*(c-.5)+.09*sin(phase),0.,1.);
    ink = mix(mix(vec3(1.,.12,.49),vec3(1.,.89,.51),hot),
              mix(vec3(.99,.10,.69),vec3(1.,.54,.89),hot),u_light);
  } else {
    // Unroll the other nine cells into streams. Neighbours advect at different
    // speeds and cross their streamlines, while the ridges stay in place.
    float lane = (floor(row/3.)*3.+1.5+(mod(row,3.)-1.)*.48)/u_grid.y;
    float slot = col-floor(col/10.)-step(9.5-offset,mod(col,10.));
    float speed = (.018+.043*b)*cos(8.*lane+u_seed*2.);
    float travel = fract((slot+.5)/(u_grid.x*.9) + speed*u_time + .009*sin(phase));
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
    night *= .48+.39*bell((density-.54)*4.)+.2*c;
    vec3 day = mix(vec3(.017,.014,.026),night,.19*bell((density-.46)*6.)*b);
    ink = mix(night,day,u_light);
    size *= (.24+1.52*density)*(.77+.37*c+.12*sin(phase));
    alpha *= smoothstep(.012,.105,density);
  }

  pos = vec2(x*u_printWidth,y);
  vec2 delta = (pos-vec2(u_pointer.x,1.-u_pointer.y))*scale;
  float wake = u_energy*exp(-dot(delta,delta)*22.);
  pos += (delta*.37 + vec2(-delta.y,delta.x)*(.45+.7*c))*wake/scale;
  float shine = wake;
  for (int i=0; i<4; ++i) {
    float age = u_time-u_waves[i].z;
    if (age>=3.6) break;
    vec2 d = (pos-vec2(u_waves[i].x,1.-u_waves[i].y))*scale;
    float r = length(d);
    float dist = r-age*(.54+.1*b);
    float envelope = bell(dist*7.)*(1.-smoothstep(.1,3.6,age));
    pos += d/max(.001,r)/scale*envelope*(.023+.052*c)*cos(dist*26.);
    shine += envelope;
  }
  ink = mix(ink,mix(vec3(.2,.94,1.),vec3(1.,.23,.77),a),min(1.,shine)*.85);

  float progress = smoothstep(.37*source.x+.18*b,.66+.30*a,u_flight);
  if (progress<1.) {
    vec3 original = textureLod(u_lattice,source,0.).rgb;
    float arc = sin(3.14159*progress);
    pos = mix(source,pos,progress) + arc*vec2(.09*sin(phase),-.21+.28*c);
    size = mix(pitch+1.,size,progress)*(1.-.54*arc);
    ink = mix(original,ink,smoothstep(.18,.96,progress));
    alpha = mix(1.,alpha,smoothstep(.52,1.,progress));
  }
  v_ink = vec4(ink,alpha);
  v_round = smoothstep(0.,.24,progress);
  gl_Position = vec4(pos*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
  gl_PointSize = max(1.,size);
}`;

export const HALFTONE_SUN_SHADER = `#version 300 es
precision highp float;
in vec4 v_ink;
in float v_round;
uniform highp sampler2D u_lattice;
uniform vec2 u_res;
out vec4 fragColor;
void main() {
  float d = length(gl_PointCoord-.5);
  float edge = min(.23,fwidth(d)*.6);
  float mask = 1.-v_round*smoothstep(.5-edge,.5,d);
  vec3 pigment = v_ink.rgb;
  if (v_round < 1.) {
    vec2 uv = gl_FragCoord.xy/u_res;
    pigment = mix(textureLod(u_lattice,vec2(uv.x,1.-uv.y),0.).rgb,pigment,v_round);
  }
  fragColor = vec4(pigment,v_ink.a*mask);
}`;
