import { DoubleSide, RepeatWrapping, ShaderMaterial, TextureLoader } from 'three'

const vertex = /* glsl */ `
  varying vec3 P, N, C;
  varying vec2 UV;
  varying vec3 local;
  uniform float time, water;

  #ifdef SHOAL
    uniform float beats[8];
  #endif
  void main() {
    vec3 p = position;
    #ifdef SHOAL
      float tail = 1.-smoothstep(-.23,.073,p.z);
      p.x += (.008 + .056 * tail * tail) * sin(beats[gl_InstanceID] + p.z*11.8);
    #endif
    #ifdef ANEMONE
      float open = length(instanceMatrix[1].xyz) / length(instanceMatrix[0].xyz);
      p.xz *= (1. - uv.y * .76 * (1.-open));
    #endif
    vec3 n = normal;
    C = color;
    local = p;
    UV = uv;
    #ifdef USE_INSTANCING
      p = (instanceMatrix * vec4(p, 1.)).xyz;
      mat3 m = mat3(instanceMatrix);
      n = m * (n / vec3(dot(m[0],m[0]), dot(m[1],m[1]), dot(m[2],m[2])));
      C *= instanceColor;
    #endif
    P = (modelMatrix * vec4(p,1.)).xyz;
    N = normalize(mat3(modelMatrix) * n);
    #ifdef ANEMONE
      float flex = uv.y*uv.y * open * length(instanceMatrix[0].xyz);
      P.x += flex * .18 * sin(time * 1.77 + P.z*14.2);
      P.z += flex * .13 * cos(time * 1.98 - P.x*11.2);
    #endif
    #ifdef FRONDS
      float sway = UV.y * UV.y;
      float immersed = smoothstep(-.19,.18,water - P.y + .27 * UV.y);
      P.x += sway * (.124 * sin(time * 1.46 + P.z * 2.8 + P.x * 1.6) + .032 * sin(time * 3.44 + P.x * 7.)) * immersed;
      P.z += sway * .075 * cos(P.x * 2.86 + time * 1.45) * immersed;
      P.y -= sway * (1. - immersed) * .21;
    #endif
    gl_Position = projectionMatrix * viewMatrix * vec4(P,1.);
  }
`

const common = /* glsl */ `
  varying vec3 P, N, C, local;
  varying vec2 UV;
  uniform float time, water, damp, day, warmth;
  uniform sampler2D shadowMapSun, grain;
  uniform mat4 sunPV;
  uniform vec3 sun;

  float hash(vec2 p) {
    vec3 q = fract(p.xyx * .1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y)*q.z);
  }
  float field(vec2 p) { return texture2D(grain, p).b; }

  float castShadow(vec3 normal) {
    vec3 q = (sunPV * vec4(P + normal * .007, 1.)).xyz * .5 + .5;
    if (max(abs(q.x-.5),abs(q.y-.5)) >= .498) return 1.;
    float z = q.z - .00028;
    vec2 uv = q.xy * 2048. - .5, f = fract(uv);
    vec2 base = floor(uv) + .5;
    float a = step(z, texture2D(shadowMapSun, base/2048.).r);
    float b = step(z, texture2D(shadowMapSun, (base+vec2(1.,0.))/2048.).r);
    float c = step(z, texture2D(shadowMapSun, (base+vec2(0.,1.))/2048.).r);
    float d = step(z, texture2D(shadowMapSun, (base+vec2(1.))/2048.).r);
    return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);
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
    vec3 ambient = mix(vec3(.115,.235,.405)*(.47+.53*up),sky,day);
    vec3 key = mix(vec3(.32,.61,.97),vec3(1.79,1.57,1.25),day);
    key *= mix(vec3(1.),vec3(1.33,.74,.45),warmth);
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
  uniform sampler2D sandColor, sandNormal, gravelColor, gravelNormal;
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
    float wet = 1. - smoothstep(damp-.021,damp+.115,P.y);
    float shore = smoothstep(water-.045,water+.02,P.y);
    base *= mix(1.,.74,wet*shore);
    vec3 light = shade(base * base, n, 64., .025 + wet*.15*shore, .48+.52*C.r);
    gl_FragColor = vec4(light,1.);
  }
`

const basalt = /* glsl */ `
  uniform sampler2D stoneColor, stoneNormal, veinColor, veinNormal;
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
    vec3 green = mix(vec3(.18,.207,.086), vec3(.53,.61,.19), smoothstep(.39,.72,m));
    base = mix(base,green*(.18+albedo*2.67),algae*.93);
    float wet = 1.-smoothstep(damp,damp+.18,P.y + .06 * albedo.g);
    base *= 1. -.26 * wet;
    gl_FragColor=vec4(shade(base*base,n, mix(27.,105.,wet),.106+.46*wet,ao),1.);
  }
`

const solid = /* glsl */ `
  uniform float gloss, spec;
  void main() {
    vec3 n = normalize(N);
    if(dot(n, cameraPosition-P) < 0.) n = -n;
    vec3 base = C;
    float ao = 1.;
    #ifdef MOTTLE
      vec2 p = local.xz * 6. + local.y * vec2(2.34,4.3);
      vec3 noise = texture2D(grain,p).rgb;
      n = normalize(n + (noise-.5)*.21);
      base *= .65+noise.g*.61;
    #endif
    #ifdef FRONDS
      float ridge = abs(UV.x-.5);
      float vein = (1. - smoothstep(.009,.047,ridge)) * .45;
      float blotch = field(local.xz*1.47+local.y*3.);
      float threads = sin(91.*UV.x+2.62*blotch);
      n = normalize(n + (texture2D(grain,local.xz*1.8).rgb-.5)*.17);
      base *= .80+blotch*.41+.055*threads;
      base *= (.78 + .23*sin(ridge*25.+.8*sin(UV.y*12.)) + vein + .19*UV.y);
      base += .18*C*max(0.,-dot(sun,n));
    #endif
    gl_FragColor = vec4(shade(base,n,gloss,spec,ao),1.);
  }
`

export function material(shared, body, extra = {}, defines = {}) {
  return new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: common + body,
    side: DoubleSide,
    vertexColors: true,
    defines,
    uniforms: { ...shared, ...Object.fromEntries(Object.entries(extra).map(([key, value]) => [key, { value }])) },
  })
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
    sand: material(shared, sand, { sandColor, sandNormal, gravelColor, gravelNormal }),
    basalt: material(shared, basalt, { stoneColor, stoneNormal, veinColor, veinNormal }),
    matte: material(shared, solid, { gloss: 38, spec: 0.045 }, { MOTTLE: 1 }),
    wet: material(shared, solid, { gloss: 83, spec: 0.28 }, { MOTTLE: 1 }),
    gloss: material(shared, solid, { gloss: 124, spec: 0.48 }),
    plant: material(shared, solid, { gloss: 62, spec: 0.15 }, { FRONDS: 1 }),
    fish: material(shared, solid, { gloss: 70, spec: 0.63, beats: new Float32Array(8) }, { SHOAL: 1 }),
    anemone: material(shared, solid, { gloss: 63, spec: 0.29 }, { ANEMONE: 1 }),
    soft: material(shared, solid, { gloss: 30, spec: 0.08 }),
  }
}
