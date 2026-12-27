import { DoubleSide, RepeatWrapping, ShaderMaterial, TextureLoader } from 'three'
import { WIDTH, HEIGHT } from '../sim/current.js'
import { GRAIN } from '../sim/swash.js'
import { basins, highestLip } from '../sim/habitat.js'
import { sites, SPAN } from '../sim/grazing.js'
import { mussels, stars, urchins } from '../sim/reef-life.js'

const valveSlots = Math.ceil(mussels.length / 4)

export const localWater = /* glsl */ `
  uniform vec4 basins[${basins.length}];
  uniform float retained[${basins.length}];
  uniform float banks[${basins.length}];
  uniform sampler2D shoreMap;
  uniform bool hasWash;
  vec4 shoreAt(vec2 pos) {
    if (!hasWash) return vec4(0.);
    return texture2D(shoreMap,.5+pos/vec2(${WIDTH / 5},${HEIGHT / 5}));
  }
  vec3 tideAt(vec2 pos, float rise) {
    float level = water + .5 * rise;
    if (level < ${highestLip}) {
      for (int i=0; i<${basins.length};i++) {
        vec2 d = (pos-basins[i].xy) * basins[i].zw;
        float r2 = dot(d,d);
        // Moisture wicks beyond the irregular waterline and fades into sand.
        if (r2<1.6) {
          float bank = (1.-smoothstep(.65,1.6,r2))*smoothstep(0.,.085,retained[i]-level);
          return vec3(r2<1. ? max(level,retained[i]) : level, banks[i], bank);
        }
      }
    }
    return vec3(level,0.,0.);
  }
`

const vertex = /* glsl */ `
  varying vec3 P, N, C;
  varying vec2 UV;
  varying vec3 local;
  uniform float time, water;
  uniform sampler2D currentMap;

  #ifdef SAND
    uniform sampler2D reliefMap;
    varying float ridge;
    float sandHeight(vec2 uv) {
      return (texture2D(reliefMap,uv).r*255.-128.)*${GRAIN};
    }
  #endif
  #ifdef ANEMONE
    attribute vec4 armTip, strike;
    varying vec2 tissue;
  #endif
  #ifdef SHOAL
    uniform float beats[8], banks[8], gapes[8];
    varying vec2 markings;
  #endif
  #ifdef WRACK
    attribute vec4 tear;
  #endif
  #ifdef SHRIMP
    attribute float joint;
    uniform mat4 joints[SHRIMP];
  #endif
  #ifdef SPINES
    uniform vec4 crowns[${urchins.length}];
    uniform vec3 spineShade[${urchins.length}];
  #endif
  #ifdef STAR
    attribute vec4 gait;
    uniform vec3 contacts[${stars.length}];
  #endif
  #ifdef MUSSEL
    attribute vec4 valve;
    uniform vec4 gaps[${valveSlots}];
  #endif
  #ifdef FRONDS
    uniform vec4 walkers[3];
  #endif
  #if defined(ANEMONE) || defined(FRONDS)
    uniform vec4 swimmers[8];
  #endif
  void main() {
    vec3 p = position;
    vec3 n = normal;
    #ifdef SHRIMP
      mat4 bone = joints[int(joint)];
      p = (bone * vec4(p,1.)).xyz;
      n = mat3(bone) * n;
    #endif
    #ifdef MUSSEL
      int slot = int(valve.w);
      p += valve.xyz * gaps[slot / 4][slot % 4];
    #endif
    #ifdef STAR
      // A travelling arch lifts the tip. Suckers stay planted through
      // the power stroke, then tuck up and reach ahead in sequence.
      float wet = smoothstep(-.04,.24,water-position.y);
      float wave = .83*time + 4.*gait.x + 7.*gait.y;
      float rise = smoothstep(-.1,.97,sin(wave));
      float stepUp = smoothstep(.01,.93,sin(2.*wave));
      float lift = mix(.073*rise*gait.y,.061*stepUp,gait.w);
      // The integer part indexes the animal, the fraction is its radius.
      vec3 grip = contacts[int(gait.z)];
      float stride = fract(gait.z) * wet * (1.-grip.z*(1.-smoothstep(.04,.19,distance(p.xz,grip.xy))));
      p.y += stride * lift;
      p.xz += vec2(cos(gait.x),sin(gait.x)) * stride * gait.w * .045 * stepUp * cos(2.*wave);
    #endif
    #ifdef SHOAL
      float beat = beats[gl_InstanceID], bank = banks[gl_InstanceID];
      float side = sign(p.x), id = float(gl_InstanceID);
      float gape = gapes[gl_InstanceID];
      markings = vec2(sin(id*2.37+.62), cos(id*3.84));
      if (uv.x < 1.5 && p.z < .126) {
        float breath = .5+.5*sin(time*(6.2+.44*cos(id)) + id*2.4);
        float flap = smoothstep(-.002,.001,uv.y)*(1.-smoothstep(.001,.036,uv.y));
        float lift = (.001+.004*breath+.003*gape)*flap*(1.-smoothstep(.017,.042,abs(p.y)));
        p.x += side*lift;
        n.z += lift*29.;
      } else if (uv.x >= 2. && uv.x < 3.5) {
        float stroke = .5+.5*cos(beat*.68+side*.35);
        float spread = clamp(.14+.61*stroke+bank*side,0.,1.);
        p.x += side*.032*spread*uv.y;
        p.y += .012*sin(beat*.68)*uv.y;
        p.z += .026*spread*uv.y;
        p.z += .005*uv.y*uv.y*sin(5.*uv.x - beat*.68);
      } else if (uv.x >= 4. && uv.x < 7.5) {
        p.x += .005*uv.y*uv.y*sin(beat+(uv.x < 5.5 ? -2.6 : 1.2));
      } else if (p.z > .139) {
        float lip = gape*smoothstep(.139,.174,p.z);
        p.y += lip*(.012*smoothstep(-.003,.002,p.y)-.010);
        p.z += .006*lip;
      }
      mat2 lean = mat2(cos(bank),-sin(bank),sin(bank),cos(bank));
      p.xy = lean * p.xy;
      n.xy = lean * n.xy;
      float along = clamp((p.z+.23)/.303,0.,1.);
      float tail = 1.-smoothstep(0.,1.,along);
      float wave = beat+p.z*11.8, sway = .008+.056*tail*tail;
      p.x += sway*sin(wave);
      // Transform the normal by the slope of the bending centreline.
      float bend = 11.8*sway*cos(wave)-2.218*tail*along*(1.-along)*sin(wave);
      n.z -= n.x*bend;
    #endif
    #ifdef ANEMONE
      float radius = length(instanceMatrix[0].xyz);
      float open = length(instanceMatrix[1].xyz) / radius;
      float bend = 0., drift = 0.;
      tissue = vec2(0.);
      if (armTip.w > 0.) {
        float t = uv.y, phase = armTip.w + instanceMatrix[3].x * 6.;
        float fold = (1. - open) / .72;
        vec3 tip = armTip.xyz;
        float sway = sin(time*(1.38+.29*sin(phase)) + phase + t*2.6);
        float pulse = cos(time*1.73 - phase + t*1.7);
        vec2 outward = normalize(tip.xz);
        vec2 loose = vec2(sway,pulse)*.086 + outward*.051*sway;
        vec3 shift = vec3(0.);
        float handle = t*t*(1.65-.65*t);
        if (strike.w >= 0.) {
          // The contact side bends first. More distant arms catch up as
          // the morsel travels from its actual strike point to the mouth.
          vec3 food = mix(strike.xyz,vec3(0.,.57,0.),smoothstep(.06,1.36,strike.w));
          float gap = length(strike.xz-tip.xz);
          float lag = .59*smoothstep(.12,1.88,gap)+.047*(1.+sway);
          float grasp = smoothstep(lag,lag+.38,strike.w);
          float release = strike.w>1.36 ? smoothstep(.54,.98,open) : 0.;
          bend = grasp * (1.-release);
          float reach = 1.-smoothstep(.21,1.64,gap);
          vec3 rim = vec3(outward.x*.22,.65+.16*pulse,outward.y*.22);
          vec3 goal = mix(rim,food+.094*(tip-food),reach);
          shift = (goal-tip)*bend;
          // Lift the middle of a folding arm over the disc. Leave the
          // roots fixed and the far side extended until its own turn.
          p.y += .23*sin(t*3.14159)*bend + .46*fold*t*(1.-grasp);
        } else {
          shift.xz = -tip.xz * fold * .77;
          shift.y = (.78-tip.y)*fold;
        }
        p += shift*handle;
        drift = handle * open * (1.-.92*bend);
        p.xz += loose * drift;
        p.y -= .036*drift*(sway+pulse);
        tissue = vec2(1., armTip.w);
      }
    #endif
    C = color;
    local = position;
    UV = uv;
    #ifdef WRACK
      // The two sides of a tear share a jagged cut across the midrib.
      // x is the side attacked, y selects the base (-1) or tip (+1).
      float across = 2.*uv.x-1.;
      float along = uv.y-.5;
      float cut = abs(tear.y);
      float edge = cut*(.5-along*tear.y);
      float wound = smoothstep(.51,1.,edge);
      float split = .028*sin(uv.x*16.)+.014*cos(uv.x*29.)-.027*tear.x*across;
      p.z += wound*split;
      p.x += wound*across*.048;
      float nick = smoothstep(.01,1.,tear.x*across) *
        (1.-smoothstep(.024,.19,abs(along+tear.y*.48)));
      p.x -= .042*tear.x*nick;
      C = mix(C,vec3(.89,.85,.25),.68*max(nick,smoothstep(.92,1.,edge)));
      // Stranded edges curl upward and lose green. A moving sheet
      // straightens the crease again without restoring the missing edge.
      float bend = tear.z*(.4*across*across + 1.7*along*along);
      p.y += .11*bend;
      p.xz *= 1.-.29*bend;
      n.xz -= n.y*tear.z*vec2(.47*across,1.1*along);
      C = mix(C,C*vec3(1.46,.62,.38),tear.w);
    #endif
    #ifdef USE_INSTANCING
      p = (instanceMatrix * vec4(p, 1.)).xyz;
      mat3 m = mat3(instanceMatrix);
      n = m * (n / vec3(dot(m[0],m[0]), dot(m[1],m[1]), dot(m[2],m[2])));
      C *= instanceColor;
    #endif
    P = (modelMatrix * vec4(p,1.)).xyz;
    N = normalize(mat3(modelMatrix) * n);
    #ifdef SAND
      vec2 texel = 1./vec2(${WIDTH}.,${HEIGHT}.);
      vec2 at = .5 + P.xz * 5. * texel;
      float slip = sandHeight(at);
      P.y += slip;
      ridge = slip * 50.;
      vec2 stepX = vec2(.5*texel.x,0.), stepZ = vec2(0.,.5*texel.y);
      N.x -= 5.*(sandHeight(at+stepX)-sandHeight(at-stepX));
      N.z -= 5.*(sandHeight(at+stepZ)-sandHeight(at-stepZ));
    #endif
    #if defined(ANEMONE) || defined(FRONDS) || defined(SPINES)
      vec2 current=(255.*texture2D(currentMap,.5+P.xz/vec2(${WIDTH / 5},${HEIGHT / 5})).rg-128.)/76.;
    #endif
    #ifdef SPINES
      if (uv.x >= 1. && uv.y > 0.) {
        int id = int(uv.x) - 1;
        vec4 crown = crowns[id];
        vec3 shade = spineShade[id];
        vec3 stem = P - crown.xyz;
        vec3 axis = normalize(stem);
        float alert = clamp(shade.z + 1.4 * dot(axis.xz, shade.xy), 0., 1.);
        vec2 push = current * .087 * smoothstep(-.06, .06, water - P.y);
        float flex = .024 * sin(1.3*time + 7.*axis.x - 4.*axis.z);
        vec3 lean = vec3(push.x + flex * axis.z, .32 * alert, push.y - flex * axis.x);
        vec3 tilt = normalize(axis + lean) - axis;
        P += tilt * max(0., length(stem) - .34 * crown.w);
        N = normalize(N - axis * dot(tilt, N));
      }
    #endif
    #ifdef ANEMONE
      P.xz += drift * radius * .35 * current;
      P.y -= drift * radius * .11 * min(length(current), 1.);
    #endif
    #ifdef FRONDS
      float sway = UV.y * UV.y;
      float immersed = smoothstep(-.19,.18,water - P.y + .27 * UV.y);
      float lag = 1.84*UV.y + .35*UV.x;
      P.x += sway * (.124 * sin(time*1.46 + P.z*2.8 + P.x*1.6 - lag) + .032 * sin(time*3.44 + P.x*7. - lag*1.9)) * immersed;
      P.z += sway * .075 * cos(P.x * 2.86 + time * 1.45 - lag) * immersed;
      P.xz += .24 * current * sway * immersed;
      P.y -= .08*min(1.2,length(current))*sway*immersed;
      P.y -= sway * (1. - immersed) * .21;
      // The carapace presses soft blades flat and parts their free ends.
      // Leave the holdfasts pinned and the high canopy undisturbed.
      for (int i=0; i<3; i++) {
        vec3 gap = (P - walkers[i].xyz) * walkers[i].w;
        float overlap = 1. - smoothstep(.115, .53, dot(gap.xz,gap.xz));
        if (overlap > 0. && gap.y > 0.) {
          float press = overlap * smoothstep(0.,.19,UV.y) * (1.-smoothstep(1.,1.43,gap.y));
          P.y -= press * min(.62, P.y - walkers[i].y);
          P.xz += .27 * press * gap.xz;
          N = normalize(mix(N,vec3(0.,sign(N.y),0.),.66*press));
        }
      }
    #endif
    #if defined(ANEMONE) || defined(FRONDS)
      // Soft tips part around a passing minnow. Leave the holdfast and
      // the disc in place, and do not pull a captured leaf out of a grasp.
      #ifdef ANEMONE
        float flex = drift;
      #else
        float flex = smoothstep(0., .41, UV.y);
      #endif
      if (flex > 0.) {
        vec3 yieldToFish = vec3(0.);
        for (int i=0; i<8; i++) {
          vec3 gap = (P - swimmers[i].xyz) * swimmers[i].w;
          float d2 = dot(gap,gap);
          yieldToFish += gap * (1.-smoothstep(.003,.053,d2));
        }
        P += .64*flex*yieldToFish / max(1., 5.*length(yieldToFish));
      }
    #endif
    gl_Position = projectionMatrix * viewMatrix * vec4(P,1.);
  }
`

const common = /* glsl */ `
  varying vec3 P, N, C, local;
  varying vec2 UV;
  uniform float time, water, damp, day, warmth, dawn;
  uniform sampler2D grain;
  uniform highp sampler2DShadow shadowMapSun;
  uniform mat4 sunPV;
  uniform vec3 sun;

  float hash(vec2 p) {
    vec3 q = fract(p.xyx * .1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y)*q.z);
  }
  float field(vec2 p) { return texture2D(grain, p).b; }

  float castShadow(vec3 normal) {
    vec3 q = (sunPV * vec4(P + normal * .006, 1.)).xyz * .5 + .5;
    if (max(abs(q.x-.5),abs(q.y-.5)) >= .498) return 1.;
    // Four bilinear depth comparisons, rotated to avoid a square penumbra.
    q.z -= .00025;
    vec2 r = vec2(.84,.38)/2048.;
    return .25*(texture(shadowMapSun,q+vec3(r,0.)) + texture(shadowMapSun,q-vec3(r,0.))
          +texture(shadowMapSun,q+vec3(-r.y,r.x,0.)) + texture(shadowMapSun,q+vec3(r.y,-r.x,0.)));
  }

  vec3 shade(vec3 base, vec3 n, float gloss, float spec, float ao) {
    vec3 V = normalize(cameraPosition - P);
    vec3 L = sun;
    vec3 H = normalize(V + L);
    float nv = max(.0,dot(n, V));
    float nl = max(.0,dot(n, L));
    float up = max(0., n.y * .5 + .5);
    float clear = castShadow(n);
    vec3 sky = mix(vec3(.14,.125,.09),vec3(.376,.514,.612),up);
    vec3 ambient = mix(vec3(.116,.217,.392)*(.5+.5*up),sky,day*(1.-.24*dawn));
    // Sand bounce and light transmitted through shallow water onto downward-facing planes.
    ambient += (1.-up)*mix(vec3(.17,.116,.07),vec3(.06,.18,.16),
                           smoothstep(-.11,.41,water-P.y))*(.24+.76*day);
    vec3 key = mix(vec3(.48,.75,1.15),vec3(1.82,1.55,1.19),day);
    key *= mix(vec3(1.),vec3(1.56,.74,.36),warmth);
    key *= mix(vec3(1.),vec3(1.52,1.18,.84),dawn);
    float fresnel = pow(1.-nv,4.);
    float specular = pow(max(0.,dot(n,H)),gloss) * spec;
    vec3 reflected = reflect(-V,n);
    float env = smoothstep(-.15,.74,reflected.y) * (.36 + .64 * up);
    vec3 shine = sky * spec * (.16 + .65 * fresnel) * env;
    vec3 color = base * (ambient * ao + nl * clear * key * (.42 + ao * .58))
               + (key * clear * specular + shine * (.38+.62*day)) * ao;
    // A soft shoulder keeps shell highlights bright without bleaching the sand.
    vec3 peak = max(vec3(0.), color - .56);
    color = min(color, vec3(.56)) + peak / (1. + 1.78 * peak);
    return pow(max(color,vec3(0.)),vec3(.457));
  }
`

const sand = /* glsl */ `
  ${localWater}
  uniform sampler2D sandColor, sandNormal, gravelColor, gravelNormal, currentMap;
  varying float ridge;
  void main() {
    vec2 p = P.xz, uv = p * vec2(.26,-.26);
    float mixin = smoothstep(.39,.78,field(p*.081+3.) * .75 + field(p*.32)*.25);
    float rubble = clamp(.48*mixin + .85*(1.-C.r) + .17 * (1.-smoothstep(-.5,.29,P.y)),0.,1.);
    vec2 g = vec2(uv.x*.77+uv.y*.63,uv.y*.77-uv.x*.63) * 1.14;
    vec3 base = mix(texture2D(sandColor,uv).rgb * vec3(1.34,1.41,1.54),
                    texture2D(gravelColor,g).rgb * vec3(1.29,1.38,1.49),rubble);
    base *= .95 + .1 * field(p*.14) + .05 * texture2D(grain,uv*1.45).a;
    vec3 bump = mix(texture2D(sandNormal,uv).rgb,texture2D(gravelNormal,g).rgb,rubble) - .5;
    vec3 n = normalize(N);
    if(n.y < 0.) n = -n;
    n = normalize(n + vec3(bump.x,.0,-bump.y)*1.65);
    // A receding tide leaves a reflective film below the last wash mark.
    float height = P.y + .095*(field(p*.31)-.5) + .036*(field(p*1.34)-.5);
    vec4 swash = shoreAt(p);
    vec3 tide = tideAt(p,swash.r);
    float level = tide.x;
    float filmTop = mix(max(damp,level+.03),tide.y,tide.z);
    float recent = smoothstep(.06,.94,swash.g * (.79+.42*field(p*.97)+.29*bump.x));
    float wet = max(recent,1. - smoothstep(filmTop-.06,filmTop+.084,height));
    float shore = smoothstep(level-.063,level+.052,P.y);
    float film = wet*shore*max(recent,1.-smoothstep(.016,.33,height-level));
    float margin = tide.z * shore * (1.-smoothstep(.016,.11,abs(height-tide.y)));
    base *= 1. - margin * wet * (.16+.13*bump.x);
    film *= 1. + .28 * margin;
    // Narrow streaks of coarser grains on the draining side of the bank.
    float wash = dot(p,vec2(.84,-.54))+.153*field(p*.69);
    float furrows=field(vec2(wash*3.14,p.y*.48));
    float trickle = smoothstep(.54,.82,.46*furrows+.39*field(p*.82+.13*furrows)+.15*mixin+.2*swash.b);
    // Only banks crossed by backwash keep a channel. The centre holds
    // moisture longest, with a pale ridge of sifted sand on the low side.
    float bedload = texture2D(currentMap,.5+p/vec2(${WIDTH / 5},${HEIGHT / 5})).a;
    float gutter = (wash + .033*field(p*2.2) + .027*furrows)*6.7;
    float bank = abs(fract(gutter)-.5);
    float line = (1.-smoothstep(.02,.18,bank))*smoothstep(.04,.52,bedload);
    float trace = line * (1.-smoothstep(.18,.52,level-P.y));
    float fines = smoothstep(.43,.93,bedload)*smoothstep(.33,.82,furrows + .29*bump.y);
    float gloss = clamp(.44*wet + recent + swash.b,0.,1.);
    // The fine, pale crest dries first. The exposed groove still glints
    // when the last moving sheet is gone.
    float groove = smoothstep(.04,.68,-ridge+.06*bump.x);
    float berm = smoothstep(.03,.6,ridge+.07*bump.y);
    base *= 1. + berm*(.17+.16*bump.x) - groove*(.19+.1*furrows);
    film = max(film,groove*shore*gloss*(.57+.3*trickle));
    wet = max(wet,groove*gloss);
    float run = .5+.5*sin(p.y*49.+wash*13.+time*13.);
    base *= 1.+.13*fines-.17*trace+.058*swash.b*trace*run;
    wet = max(wet,trace*gloss);
    film = max(film,(.56+.27*run*swash.b)*trace*gloss*shore);
    n = normalize(n+vec3(.84,0.,-.54)*sin(gutter*6.283)*trace*.17);
    film *= 1. + recent * (.25*trickle-.19);
    base *= 1. - .12*recent*shore*(1.-trickle);
    base *= 1. + wet*shore*.39*(furrows-.5)*smoothstep(.27,.83,mixin+.15);
    base *= mix(vec3(1.05,1.015,.94),vec3(.72,.73,.72),wet*shore);
    // Grains pushed out of a furrow retain a darker foot and a rough,
    // pale crest. The green vertex channel is zero on the bank only.
    if (C.g < .5) {
      float crest = sin(UV.x * 3.14159) * sin(UV.y * 3.14159);
      base *= .86 + crest * (.27 + .29 * texture2D(grain,p*1.94).a);
      film *= 1. - .82 * crest;
    }
    n = normalize(mix(n,vec3(0.,1.,0.),film*.56));
    vec3 light = shade(base * base, n, mix(48.,137.,film), .025 + wet*shore*.09 + .44*film, .48+.52*C.r);
    vec3 reflection = reflect(normalize(P-cameraPosition),n);
    float sheen = .13 + .21*pow(1.-max(0.,reflection.y),2.) + recent*(.011+.16*trickle);
    light = mix(light, mix(vec3(.22,.34,.43),vec3(.75,.92,1.),day),
                film * sheen * (.47+.53*C.r) * smoothstep(-.2,.6,reflection.y));
    gl_FragColor = vec4(light,1.);
  }
`

const basalt = /* glsl */ `
  uniform sampler2D stoneColor, stoneNormal, veinColor, veinNormal;
  uniform sampler2D grazed;
  void main() {
    vec3 n = normalize(N);
    if(dot(n, cameraPosition-P) < 0.) n = -n;
    vec3 v = n * n;
    v *= v;
    v /= max(.001, v.x + v.y + v.z);
    vec3 p = P * .412;
    vec2 x = p.zy * vec2(1.,1.36);
    vec2 y = p.xz * vec2(1.,-1.);
    vec2 z = p.xy * vec2(1.,1.36);
    vec3 albedo = texture2D(stoneColor,x).rgb*v.x + texture2D(stoneColor,y).rgb*v.y + texture2D(stoneColor,z).rgb*v.z;
    vec2 detailUV = vec2(p.x + p.z * .37, p.y - p.z * .86 + p.x * .12)*.81;
    vec3 face = texture2D(veinColor,detailUV).rgb;
    vec3 base = albedo * (vec3(.55,.58,.6) + face * vec3(1.12,1.35,1.59));
    float ao = clamp(C.g,.18,1.);
    base *= mix(vec3(.87,.95,1.04),vec3(1.35,1.22,1.13),C.b);
    vec2 nx = texture2D(stoneNormal,x).rg - .5, ny = texture2D(stoneNormal,y).rg - .5, nz = texture2D(stoneNormal,z).rg - .5;
    vec3 bump = vec3(0., nx.y,nx.x) * v.x + vec3(ny.x,0.,-ny.y) * v.y + vec3(nz,0.) * v.z;
    vec2 vein = texture2D(veinNormal,detailUV).rg-.5;
    n = normalize(n + bump * 2.24 + vec3(vein, -vein.y*.54) * 1.91);
    float m = .52*field(p.xz*.47 + p.y*.21) + .31*field(p.xy*1.6+p.z*1.23) + .17*albedo.g;
    float algae = smoothstep(.43,.59,m + .065*C.r) * (1.-smoothstep(1.31,2.04,P.y));
    ${sites
      .map(
        (r, i) => `{
      vec2 uv = (P.xz - vec2(${r.x},${r.z})) / ${SPAN};
      if (dot(uv,uv)<.21) {
        vec2 tile = vec2((uv.x+.5+${i}.0)/${sites.length}.0,uv.y+.5);
        float track = texture2D(grazed,tile).r;
        float fleck = clamp(.5 + 1.7*vein.x + 1.2*bump.z, 0., 1.);
        track = mix(track, smoothstep(.04+.34*fleck,.64+.29*fleck,track), .8);
        float crown = 1.-smoothstep(.18,.44,length(uv));
        algae=mix(algae,max(algae,.48+.36*m),crown)*(1.-track);
        base *= 1.+track*(.39-.16*fleck);
      }
    }`,
      )
      .join('')}
    vec3 green = mix(vec3(.18,.207,.086), vec3(.53,.61,.19), smoothstep(.39,.72,m));
    base = mix(base,green*(.18+albedo*2.67),algae*.93);
    float wet = 1.-smoothstep(damp,damp+.18,P.y + .06 * albedo.g);
    base *= 1. -.215 * wet;
    gl_FragColor=vec4(shade(base*base,n, mix(27.,105.,wet),.106+.46*wet,ao),1.);
  }
`

const solid = /* glsl */ `
  #ifdef SHOAL
    varying vec2 markings;
    uniform float fishDetail;
  #endif
  #ifdef ANEMONE
    varying vec2 tissue;
  #endif
  uniform float gloss, spec;
  uniform bool shadowPass;
  void main() {
    if (shadowPass) { gl_FragColor=vec4(0.); return; }
    vec3 n = normalize(N);
    if(dot(n, cameraPosition-P) < 0.) n = -n;
    vec3 base = C;
    float ao = 1.;
    #ifdef MUSSEL
      float ridge = 170.*UV.y+1.6*cos(3.14*UV.x);
      float growth = cos(ridge)*(1.-smoothstep(1.,3.2,fwidth(ridge)));
      float graze = pow(1.-abs(dot(n,normalize(cameraPosition-P))),2.);
      if (UV.x <= 1.) {
        base *= .97 + .21*growth;
        base += vec3(.025,.052,.081)*(.14+.86*graze)*(.7+.3*sin(27.*UV.y));
      } else {
        base *= .62+.16*growth;
      }
    #endif
    #ifdef MOTTLE
      vec2 p = local.xz * 6. + local.y * vec2(2.34,4.3);
      vec3 noise = texture2D(grain,p).rgb;
      n = normalize(n + (noise-.5)*.21);
      base *= .65+noise.g*.61;
    #endif
    #ifdef STAR
      vec2 skin = local.xz*1.7 + local.y*vec2(.67,-1.74);
      vec3 pores = texture2D(grain,skin*12.).rgb;
      float grains = smoothstep(.37,.81,pores.b);
      base *= .89 + .32*grains;
      base += vec3(.09,.053,.02)*smoothstep(.68,.86,pores.g);
      n = normalize(n + (pores-.5)*.32);
    #endif
    #ifdef FRONDS
      float ridge = abs(UV.x-.5);
      float vein = (1. - smoothstep(.009,.047,ridge)) * .45;
      float blotch = field(local.xz*1.47+local.y*3.);
      float threads = sin(91.*UV.x+2.62*blotch);
      float fiber = 84.*UV.y-11.*ridge+blotch;
      float veins = pow(.5+.5*cos(fiber),6.)*(1.-smoothstep(.8,2.7,fwidth(fiber)));
      n = normalize(n + (texture2D(grain,local.xz*1.8).rgb-.5)*.17);
      base *= .78+blotch*.41+.055*threads+.14*veins;
      base *= (.78 + .23*sin(ridge*25.+.8*sin(UV.y*12.)) + vein + .19*UV.y);
      float scatter = max(0.,-dot(sun,n));
      base += C*vec3(.63,.78,.26)*(scatter+.09)*UV.y*(.67+.88*ridge);
    #endif
    #ifdef SHOAL
      vec3 view = normalize(cameraPosition-P);
      if (UV.x > 7.5) {
        vec2 eye = (local.zy - vec2(.115,.009))/vec2(.0147,.0143);
        float r = length(eye);
        float aa = clamp(fwidth(r),.013,.24);
        float pupil = 1.-smoothstep(.515-aa,.515+aa,length(eye-vec2(.065,.046)));
        vec3 iris = mix(vec3(.22,.14,.043),vec3(.91,.69,.24),.46+.33*eye.y+.18*markings.y);
        if (fishDetail > .5) {
          float a = atan(eye.y,eye.x+.00001);
          float fibers = sin(41.*a+3.*r)+.53*sin(73.*a-4.*r)+.5*cos(17.*a+6.*r);
          iris *= 1.+.17*fibers*(1.-smoothstep(.025,.11,aa));
          iris += vec3(.42,.31,.09)*(1.-smoothstep(.01,.08,abs(r-.63)));
          iris = mix(iris,vec3(.035,.058,.064),smoothstep(.75,.96,r));
          iris *= .91+.18*eye.y;
        }
        vec3 eyeColor = mix(iris,vec3(.002,.006,.008),pupil);
        vec3 light = shade(eyeColor,n,107.,.07,.88);
        if (fishDetail > .5) {
          // The reflected sky and the sun slide across the same cornea
          // while the animal banks. Keep the lower half of the pupil dark.
          vec3 sky = reflect(-view,n);
          float glint = pow(max(0.,dot(sky,normalize(vec3(-.38,.87,.32)))),51.);
          float soft = smoothstep(.32,.88,sky.y);
          float horizon = sky.y+.024*sin(18.*sky.x+time*1.35)+.022*sin(27.*sky.z-time);
          float glimmer = 1.-smoothstep(.0,.083+aa,abs(horizon-.51));
          float sunspot = pow(max(0.,dot(sky,sun)),110.);
          light += (.37+.63*day)*(vec3(.10,.18,.23)*soft + vec3(.13,.18,.21)*glimmer*pupil +
            vec3(.71,.85,.9)*glint + vec3(.94,.85,.72)*sunspot);
        }
        gl_FragColor = vec4(light,1.);
        return;
      }
      if (UV.x < 1.5) {
        float side = smoothstep(.001,.017,abs(local.x))*(1.-smoothstep(.118,.158,local.z));
        float flank = side*(1.-smoothstep(.034,.047,abs(local.y)));
        float flash = pow(max(0.,dot(n,normalize(sun+view))),9.);
        float back = 1.-smoothstep(-.006,.003,UV.y);
        float line = local.y-.026*local.z+.0012*sin(local.z*34.+markings.y);
        float band = 1.-smoothstep(.0008,.008,abs(line));
        float stripe = 1.-smoothstep(.0005,.0021,abs(line-.0055));
        base *= 1.-(.17+.095*markings.x)*band*flank;
        base += vec3(.075,.116,.104)*flank*stripe*back;
        if (fishDetail > .5) {
          // Offset alternating rows. The overlapping, curved edges lose
          // contrast as soon as a scale is smaller than a few pixels.
          vec2 st = vec2(local.z*(141.+11.*markings.x),line*(184.+15.*markings.y));
          float detail = 1.-smoothstep(.25,.68,length(fwidth(st)));
          st.x += .5*mod(floor(st.y),2.);
          float row = fract(st.y)-.5;
          float face = fract(st.x + row*row*1.05);
          float glimmer = smoothstep(.66,.98,face)*(1.-1.4*row*row);
          float pigment = hash(vec2(floor(st.x+row*row*1.05),floor(st.y)))-.5;
          float scales = detail*back*flank;
          base *= 1. + scales*(.14*glimmer+.19*pigment-.06*row-.05);
          base += scales*glimmer*vec3(.13,.195,.20)*(.17+flash);
          float freckle = field(local.zy*4.3+.15*markings);
          float bars = sin(182.*local.z+freckle*4.+markings.x*6.);
          float broken = smoothstep(.35,.94,bars)*smoothstep(.37,.76,freckle+.12*markings.x);
          float dorsal = smoothstep(.002,.029,local.y);
          base *= 1.+(.58*(freckle-.5)-.3*broken)*dorsal;
          float iridescence = .5+.5*sin(7.*abs(dot(n,view))+markings.x+line*73.);
          base += flank*back*mix(vec3(.053,.035,.006),vec3(.0,.047,.075),iridescence);
          float pores = 1.-smoothstep(.00018,.00067,abs(line+.0018+.00065*bars));
          base *= 1.-.34*pores*scales*smoothstep(.01,.63,.5+pigment);
          float spot = length((local.zy-vec2(-.117,.003*markings.x))/vec2(.010,.0058));
          base *= 1.-smoothstep(-.25,.76,markings.y)*(.52-.15*flash)*(1.-smoothstep(.5,1.2,spot));
          // A thin blood-dark crescent behind the pearl edge of the gill.
          float cheek = (1.-smoothstep(.018,.043,abs(local.y)))*(1.-smoothstep(.101,.135,local.z));
          float rim = 1.-smoothstep(.0003,.0023,abs(UV.y+.001));
          float pearl = 1.-smoothstep(.0004,.0034,abs(UV.y-.002));
          float blush = (1.-smoothstep(.004,.041,abs(UV.y)))*cheek;
          base = mix(base,vec3(.61,.37,.22),.34*blush);
          base = mix(base,vec3(.118,.049,.035),rim*cheek*.59);
          base += vec3(.17,.19,.148)*pearl*cheek;
        }
        base += vec3(.27,.47,.54)*flank*(.083+.7*flash);
      }
    #endif
    vec3 light = shade(base,n,gloss,spec,ao);
    #ifdef FILAMENT
      float rim = pow(1.-abs(dot(n,normalize(cameraPosition-P))),1.55);
      float thin = smoothstep(.12,.93,UV.y);
      float band = cos(UV.y*151.)*(1.-smoothstep(.64,2.6,fwidth(UV.y)*151.));
      vec3 through = sqrt(C)*vec3(.62,.41,.21)*(.25+.75*max(0.,-dot(n,sun)));
      light = light*(.98+.13*band) + through*(.16+.39*thin+.46*rim)*(.29+.71*day);
    #endif
    #ifdef ANEMONE
      if (tissue.x > .5) {
        vec3 view = normalize(cameraPosition-P);
        float thin = pow(max(0.,1.-dot(n,view)),1.74);
        float through = .24 + .76*max(0.,-dot(n,sun));
        float crown = smoothstep(.73,.98,UV.y);
        float stripe = .5+.5*sin(58.*UV.y+tissue.y*2.1);
        vec3 pearl = mix(sqrt(max(C,vec3(0.))),vec3(.98,.96,.79),.35+.34*crown);
        light = mix(light,pearl*(.48+.52*day),.14*thin+.08*crown);
        light += pearl*(.05+.14*thin+.074*crown)*through*(.34+.66*day);
        light *= .94+.052*stripe+.045*sin(tissue.y);
      }
    #endif
    #ifdef EYES
      // Reflected sky and the bright sun move together over each dark dome.
      if (base.r<.045) {
        vec3 v = normalize(cameraPosition-P), r = reflect(-v,n);
        float sky = smoothstep(-.06,.36,r.y+.14*field(r.xz*.41));
        float catchlight = smoothstep(.971,.995,dot(n,normalize(.63*v+vec3(-.46,.57,.24))));
        light = light*.62 + (vec3(.072,.127,.156)*sky + vec3(.77,.87,.92)*catchlight*catchlight)*(.44+.56*day);
        // Hexagonal corneal facets move with the stalk beneath the reflection.
        vec3 dome = normalize(local - vec3(sign(local.x)*.023,.148,.072));
        vec2 grid = vec2(atan(dome.z, dome.x)*5.093,asin(clamp(dome.y,-1.,1.))*6.);
        float sharp = 1.-smoothstep(.36,.82,length(fwidth(grid)));
        grid.x += .5*mod(floor(grid.y),2.);
        vec2 q = abs(fract(grid)-.5);
        float rim = smoothstep(.37,.51,max(q.x,q.x*.5+.866*q.y));
        light += vec3(.018,.038,.047)*sharp*(1.-rim)*(.25+.75*sky)*(.4+.6*day);
      }
    #endif
    gl_FragColor = vec4(light,1.);
  }
`

export function material(shared, body, extra = {}, defines = {}) {
  return new ShaderMaterial({
    // Deforming geometry uses the same vertex program for its silhouette.
    allowOverride: !(defines.FRONDS || defines.SHOAL || defines.ANEMONE || defines.SPINES ||
      defines.STAR || defines.MUSSEL || defines.SHRIMP || defines.WRACK),
    vertexShader: vertex,
    fragmentShader: common + body,
    side: DoubleSide,
    vertexColors: true,
    defines,
    uniforms: { ...shared, ...Object.fromEntries(Object.entries(extra).map(([key, value]) => [key, { value }])) },
  })
}

// Fine rays share a deforming, transparent membrane. Write its depth so
// refraction and macro focus use the fin rather than the sand behind it.
export function finMaterial(body) {
  const fin = material(body.uniforms, /* glsl */ `
    varying vec2 markings;
    void main() {
      vec3 n = normalize(N);
      vec3 V = normalize(cameraPosition-P);
      if (dot(n,V)<0.) n = -n;
      float reach = UV.y;
      float u = UV.x - (UV.x < 3.5 ? 2. : UV.x < 5.5 ? 4. : 6.);
      float count = UV.x < 3.5 ? 11. : UV.x < 5.5 ? 9. : 13.;
      float phase = u*count+.12*sin(3.4*reach+u*6.)*reach;
      float width = max(.014,fwidth(phase)*.56);
      float line = abs(fract(phase+.5)-.5);
      float ray = 1.-smoothstep(.035,.077+width,line);
      ray = mix(ray,.18,smoothstep(.17,.48,width));
      float fork = abs(line-.17*smoothstep(.58,.94,reach));
      ray += .48*(1.-smoothstep(.014,.06+width,fork))*smoothstep(.59,.85,reach)*(1.-smoothstep(.08,.26,width));
      float lip = smoothstep(.93,.99,reach);
      float leading = 1.-smoothstep(.0,.09,u);
      float beam = max(ray,.69*leading);
      float through = max(0.,-dot(n,sun));
      float grazing = 1.-abs(dot(n,V));
      vec3 amber = mix(vec3(.22,.34,.29),vec3(.68,.42,.126),.55+.4*markings.x);
      vec3 membrane = mix(C*.48,amber,.17+.44*reach);
      membrane += vec3(.24,.205,.109)*beam + vec3(.16,.16,.107)*lip;
      vec3 lit = shade(membrane,n,51.,.16,.9);
      lit += vec3(.18,.144,.11)*through*(.22+.78*day)*(.7+.3*beam);
      float alpha = .39+.21*(1.-reach)+.30*beam+.12*grazing;
      alpha *= 1.-lip*(.37-.13*markings.y);
      gl_FragColor = vec4(lit,clamp(alpha,.16,.9));
    }
  `, {}, { SHOAL: 1 })
  fin.transparent = true
  fin.forceSinglePass = true
  return fin
}

export async function materials(shared) {
  const loader = new TextureLoader()
  const textures = await Promise.all(
    ['coast_sand_02', 'low_tide_rocks', 'seaside_rock', 'rock_face_03'].flatMap((name) =>
      ['', '_normal'].map(async (suffix) => {
        const texture = await loader.loadAsync(import.meta.env.BASE_URL + 'textures/' + name + suffix + '.webp')
        texture.wrapS = texture.wrapT = RepeatWrapping
        texture.anisotropy = 4
        return texture
      }),
    ),
  )
  const [sandColor, sandNormal, gravelColor, gravelNormal, stoneColor, stoneNormal, veinColor, veinNormal] =
    textures
  return {
    sand: material(shared, sand, { sandColor, sandNormal, gravelColor, gravelNormal }, { SAND: 1 }),
    basalt: material(shared, basalt, { stoneColor, stoneNormal, veinColor, veinNormal, grazed: null }),
    matte: material(shared, solid, { gloss: 38, spec: 0.045 }, { MOTTLE: 1 }),
    wet: material(shared, solid, { gloss: 83, spec: 0.28 }, { MOTTLE: 1 }),
    wrack: material(shared, solid, { gloss: 65, spec: 0.2 }, { WRACK: 1 }),
    gloss: material(shared, solid, { gloss: 161, spec: 0.64 }, { EYES: 1 }),
    filament: material(shared, solid, { gloss: 84, spec: 0.22 }, { FILAMENT: 1 }),
    plant: material(shared, solid, { gloss: 62, spec: 0.15 }, { FRONDS: 1 }),
    fish: material(shared, solid, {
      gloss: 70, spec: 0.48, beats: new Float32Array(8), banks: new Float32Array(8), gapes: new Float32Array(8),
    }, { SHOAL: 1 }),
    anemone: material(shared, solid, { gloss: 63, spec: 0.29 }, { ANEMONE: 1 }),
    spines: material(shared, solid, { gloss: 30, spec: 0.08, crowns: urchins.flat() }, { SPINES: 1 }),
    star: material(shared, solid, {
      gloss: 63, spec: 0.19, contacts: new Float32Array(3 * stars.length),
    }, { STAR: 1, MOTTLE: 1 }),
    mussel: material(shared, solid, { gloss: 96, spec: 0.39, gaps: new Float32Array(valveSlots * 4) }, { MUSSEL: 1 }),
    soft: material(shared, solid, { gloss: 30, spec: 0.08 }),
  }
}
