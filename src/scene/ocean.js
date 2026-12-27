import {
  AdditiveBlending,
  DataTexture,
  DepthTexture,
  DoubleSide,
  LessEqualCompare,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  OrthographicCamera,
  PlaneGeometry,
  RedFormat,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three'
import { clamp, ease, mix, randomStream, smooth } from '../sim/math.js'
import { WIDTH, HEIGHT, writeCurrent } from '../sim/current.js'
import { basins, pocket, waterAt } from '../sim/habitat.js'
import { localWater } from './materials.js'
import { RIPPLE_SPEED } from '../sim/pool.js'
import { shadeSpines } from './reef.js'
import { sunlight, urchins } from '../sim/reef-life.js'

function waves() {
  const n = 256,
    random = randomStream(3242)
  const heights = new Float32Array(n * n)
  const pixels = new Uint8Array(n * n * 4)
  for (let cells = 4; cells <= 128; cells *= 2) {
    const grid = Float32Array.from({ length: cells * cells }, () => random() - 0.5)
    const sample = (i, j) => grid[(i % cells) + (j % cells) * cells]
    for (let y = 0; y < n; y++) {
      const v = (y * cells) / n,
        j = Math.floor(v),
        t = ease(v - j)
      for (let x = 0; x < n; x++) {
        const u = (x * cells) / n,
          i = Math.floor(u),
          s = ease(u - i)
        heights[x + y * n] +=
          mix(mix(sample(i, j), sample(i + 1, j), s), mix(sample(i, j + 1), sample(i + 1, j + 1), s), t) *
          (4 / cells) ** 1.39
      }
    }
  }
  const h = (x, y) => heights[(x & 255) + (y & 255) * n]
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = (x + y * n) * 4
      pixels[i] = 255 * clamp(0.5 + 8.9 * (h(x + 1, y) - h(x - 1, y)))
      pixels[i + 1] = 255 * clamp(0.5 + 8.9 * (h(x, y + 1) - h(x, y - 1)))
      pixels[i + 2] = 255 * clamp(0.5 + h(x, y) * 0.93)
      pixels[i + 3] = 255 * random()
    }
  }
  const texture = new DataTexture(pixels, n, n)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.magFilter = LinearFilter
  texture.minFilter = LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}

const rays = /* glsl */ `
  varying vec2 coord;
  varying vec3 ray;
  uniform mat4 eye;
  uniform vec2 spread;
  void main() {
    coord = uv;
    ray = mat3(eye) * vec3(position.xy * spread, -1.);
    gl_Position = vec4(position.xy, 0., 1.);
  }
`

// Trace rays through a moving surface onto a repeating patch of seabed.
// Folds of the projected grid add light from several triangles at once.
const focusVertex = /* glsl */ `
  varying vec2 origin;
  uniform sampler2D grain;
  uniform float time;
  void main() {
    origin = position.xy * .55 + .5;
    vec2 a = textureLod(grain,origin + time * vec2(.026,.018), 1.8).rg - .5;
    vec2 b = textureLod(grain,origin.yx + time * vec2(.012,-.031), 1.8).gr - .5;
    vec2 p = origin + (a+b*.72) * .060;
    gl_Position = vec4(p*2.-1.,0.,1.);
  }
`

const focusFragment = /* glsl */ `
  varying vec2 origin;
  void main() {
    vec2 x = dFdx(origin) * 512., y = dFdy(origin) * 512.;
    float light = abs(x.x*y.y-x.y*y.x);
    gl_FragColor = vec4(vec3(min(.71, light*.155)),1.);
  }
`

const ocean = /* glsl */ `
  varying vec2 coord;
  varying vec3 ray;
  uniform vec3 from, sun;
  uniform vec2 clip, pixel, spread;
  uniform float time, water, day, warmth, dawn, closeUp, flow;
  uniform highp sampler2DShadow shadowMapSun;
  uniform mat4 sunPV;
  uniform vec3 focus;
  ${localWater}
  uniform mat4 eye;
  uniform sampler2D colorMap, depthMap, grain, caustic, currentMap;
  uniform vec4 rings[6];
  uniform float ringPocket[6], fingerPocket;
  uniform vec3 finger;
  uniform int ringCount;

  float depth(vec2 uv) {
    float z = texture2D(depthMap,uv).r;
    return clip.x*clip.y / (clip.y-z*(clip.y-clip.x));
  }
  vec3 seabed(vec2 uv, float z) {
    vec3 c = texture2D(colorMap,uv).rgb;
    float foreground = smoothstep(.12*focus.z,.86*focus.z,focus.x-z);
    float blur = smoothstep(focus.y,focus.y+focus.z*(1.-.29*foreground),abs(z-focus.x))*closeUp;
    if (blur>.04) {
      // Depth-aware pupil samples keep an in-focus antenna or lip from
      // leaking across the out-of-focus sand behind it.
      float radius=blur*clamp(.0051/pixel.y,2.3,6.)*(1.+.65*foreground);
      float sum = 1.;
      vec2 axis = vec2(1.,0.);
      mat2 spin=mat2(-.737,.676,-.676,-.737);
      for(int i=0;i<8;i++){
        vec2 sampleUV=uv+pixel*axis*radius*sqrt((float(i)+.5)*.125);
        float z2=depth(sampleUV);
        float weight = 1.-smoothstep(.06*focus.z,.42*focus.z,z-z2);
        c+=texture2D(colorMap,sampleUV).rgb*weight;
        sum+=weight;
        axis=spin*axis;
      }
      c/=sum;
    }
    return c;
  }
  float contact(vec2 uv, float z) {
    vec2 d = vec2(.019) / (spread * z);
    float s = 0.;
    vec2 a = vec2(.43,.17);
    mat2 spin = mat2(-.737,.676,-.676,-.737);
    for(int i=0; i<9; i++) {
      a = spin*a*1.18;
      float diff = z-depth(uv+a*d);
      s += smoothstep(.008,.087,diff)*(1.-smoothstep(.14,.68,diff));
    }
    return clamp(1.-s*.084,.52,1.);
  }
  // Trace the first part of a reflected ray against the visible bank.
  // A miss or the edge of the frame fades back to the sky.
  vec3 bank(vec3 sky, vec3 R, float z, out float weight) {
    vec3 dir = R * mat3(eye);
    vec2 origin = (coord - .5) * z;
    vec2 slope = dir.xy * .5 / spread;
    float d = .072;
    vec2 hit = coord;
    weight = 0.;
    for (int i=0; i<4; i++) {
      float expected = max(.04,z-dir.z*d);
      vec2 uv = .5 + (origin+slope*d)/expected;
      float delta = expected - depth(uv);
      float edge = max(abs(uv.x-.5),abs(uv.y-.5));
      float w = smoothstep(.003,.04,delta) * (1.-smoothstep(.08+.19*d,.22+.56*d,delta))
              * (1.-smoothstep(.43,.5,edge));
      if (w>weight) { weight=w; hit=uv; }
      d *= 2.47;
    }
    return mix(sky,texture2D(colorMap,hit).rgb,weight);
  }
  vec3 swells(vec2 p, float still, float basin, out float wake, out float crest) {
    vec3 jet=texture2D(currentMap, .5+p/vec2(${WIDTH / 5},${HEIGHT / 5})).rgb;
    vec2 velocity=(255.*jet.xy-128.)/76.;
    p-=.15*velocity;
    vec3 a = texture2D(grain, p * vec2(.19,.36) + time * vec2(.033,-.064)).rgb - .5;
    vec3 b = texture2D(grain, vec2(p.x*.29+p.y*.13,p.y*.42-p.x*.18) - time * vec2(.051,.073)).rgb - .5;
    vec3 c = texture2D(grain, p *.96 + time * vec2(.041,-.088)).rgb - .5;
    vec3 s = a + .64*b + .26*c;
    // A longer surge crosses the mouth of the pool. Shorter, oblique waves
    // ride up the sloping beach and break into the returning wash.
    float swell = p.y*3.63 + p.x*1.77 - time*1.96 + a.z*1.48;
    float crossWave = p.y*5.4 - p.x*3.5 - time*2.64 + b.z*1.19;
    float lift = .63+.17*sin(time*.94-p.x*.73)+.2*abs(flow);
    s.z = .76*s.z + lift*sin(swell) + .22*sin(crossWave);
    s.xy -= vec2(.16,.33)*lift*cos(swell)+vec2(-.064,.099)*cos(crossWave);
    crest=smoothstep(.11,.98,jet.z*(.92+.51*b.z+.31*c.z));
    s.xy-=.22*velocity*(.5+a.z)+velocity*.49*s.z;
    s.z+=crest*(1.76+.77*a.z);
    s *= 1.-.93*still;
    wake = 0.;
    if (finger.z >= 0. && basin == fingerPocket) {
      vec2 dir = p - finger.xy;
      float r = max(.0001,length(dir));
      float down = exp(-r*r*63.) * smoothstep(.0,.12,finger.z);
      float t = mod(finger.z,1.14);
      float d = r - .075 - t*.48;
      float rim = exp(-d*d*490.)*smoothstep(.0,.12,t)*(1.-smoothstep(.25,1.14,t));
      s.z -= .71*down;
      s.xy += dir/r * (down*4.6*r-.32*rim);
      wake += .54*rim+.21*down;
    }
    for (int i=0; i<6; i++) {
      if (i>=ringCount) break;
      if (basin != ringPocket[i]) continue;
      vec4 hit = rings[i];
      vec2 dir = p - hit.xy;
      float r = max(.0001,length(dir));
      float x = r - hit.z * ${RIPPLE_SPEED} + min(hit.z,.5)*(.079*a.z+.045*b.z);
      float f = exp(-x*x*15.) * hit.w * (1.-smoothstep(.02,2.4,hit.z))/(1.+r*.86);
      float phase = x*28.-hit.z*4.+x*x*13.;
      float slope = cos(phase);
      s.xy -= f * slope * dir/r * 1.62;
      s.z += f*sin(phase);
      float facing = dot(dir/r,sun.xz);
      wake += f * smoothstep(.64,.99,slope) * clamp(.49+.71*facing+b.z*.58,.14,1.);
    }
    return s;
  }

  // Irregular rings of trapped air. A smaller population follows the
  // receding sheet, fading before the wet mark itself disappears.
  float bubblesAt(vec2 p) {
    vec2 cell = floor(p);
    vec3 h = texture2D(grain,(cell+.47)*.067).rgb;
    vec2 d = fract(p)-.5+(h.rg-.5)*.36;
    float r = (.11+.23*h.b);
    float edge = abs(length(d)-r);
    return (1.-smoothstep(.022,.047+min(.17,fwidth(p.x)*.67),edge)) * (.51+.49*h.r);
  }
  void main() {
    float z = depth(coord);
    vec3 world = from + z * ray;
    vec2 uv = coord;
    vec3 rgb;
    float dy = max(.03,-ray.y);
    vec4 swash = shoreAt(world.xz);
    float level = tideAt(world.xz,swash.r).x;
    float still = smoothstep(.0,.064,level-water-.5*swash.r);
    float toWater = max(0., (from.y - level) / dy);
    vec2 hit = from.xz + ray.xz * toWater;
    float wake, crest;
    float basin = 0.;
    if (still > 0. && (ringCount > 0 || finger.z >= 0.)) {
      for (int i=0; i<${basins.length}; i++) {
        vec2 gap = (world.xz-basins[i].xy)*basins[i].zw;
        if (dot(gap,gap) < 1.) basin = float(i+1);
      }
    }
    vec3 wave = swells(hit,still,basin,wake,crest);
    float surface = level + wave.z * .051*(1.-.78*smoothstep(.01,.24,swash.r));
    float sub = surface - world.y;
    vec3 V = -normalize(ray);
    if (sub > 0.) {
      vec2 rip = wave.xy * .179;
      vec3 normal = normalize(vec3(rip.x,1.,rip.y));
      vec2 bend = vec2(dot(eye[0].xz,rip),dot(eye[1].xz,rip));
      float above = smoothstep(.0,.17,from.y-level);
      vec2 offset = bend*.244 * min(1.38,sub) / (spread*z) * (1.-.87*closeUp);
      offset = (offset+vec2(.0,.0011)*wave.z) * above;
      vec2 look = clamp(coord+offset, pixel, 1.-pixel);
      float next = depth(look);
      if(next>toWater && abs(z-next)<.66) {
        uv = look;
        z = next;
        world = from + z * (ray + mat3(eye)*vec3(2.*(uv-coord)*spread,0.));
        sub = max(0.,surface-world.y);
      }
      vec3 floorColor = seabed(uv,z);
      float path = min(sub / max(.38,V.y), length(world-from));
      float near = smoothstep(.0,.095-.052*still,sub);
      vec3 transmit = exp(-path * vec3(1.08,.322,.312) * (1.-.72*closeUp));
      vec2 causticUV = (world.xz + sub*sun.xz*.79)*.255 + wave.xy*.006;
      causticUV += (texture2D(grain,world.xz*.114).rg-.5)*.038;
      float rays = texture2D(caustic,causticUV).r;
      float direct = 1.;
      if (dawn > 0.) {
        // Only the wave crests that have cleared the reef catch the sun.
        vec3 q = (sunPV * vec4(hit.x,surface,hit.y,1.)).xyz*.5+.5;
        float lit = texture(shadowMapSun,q);
        direct = mix(1., .12 + .88*lit, dawn);
      }
      float causticGain = (rays-.158)*(.55+.63*day)*smoothstep(.015,.34,sub);
      float bright = smoothstep(.13,.67,floorColor.g);
      floorColor *= 1.+direct*causticGain*(.30+.70*bright)*(1.-.9*still);
      vec3 deep = mix(vec3(.012,.18,.24),vec3(.003,.315,.344),day);
      rgb = floorColor * transmit + deep * (1.-transmit);
      rgb.g += min(.132,path*.172)*(.36+.64*day)*(1.-.41*closeUp);
      rgb.b += min(.159,path*.172)*(.53+.47*day)*(1.-.41*closeUp);
      vec3 R = reflect(-V,normal);
      float skyMap = texture2D(grain,R.xz*.82+hit*.037).b;
      float sky = smoothstep(.21,.74,R.y+.55*(skyMap-.5));
      vec3 tint = mix(vec3(.48,.8,1.),vec3(1.,.975,.85),day)*mix(vec3(1.),vec3(1.,.69,.38),warmth);
      vec3 reflection = mix(vec3(.02,.095,.094),vec3(.56,.86,1.),sky);
      reflection *= (.245 + .755 * day) * (.55+.7*skyMap);
      float bankHit = 0.;
      if(above>.1 && sub<1.5) {
        reflection = bank(reflection,R,max(.03,(from.y-surface)/dy),bankHit);
        bankHit *= 1.-smoothstep(.75,1.5,sub);
      }
      float fresnel = .024 + .84*pow(1.-max(.0,dot(V,normal)),4.);
      float glare = smoothstep(-.07,.64,-hit.y*.117+.095*hit.x+.14*wave.z);
      float lobe = max(.0,dot(R,sun));
      float glitter = (pow(lobe,2430.)*.69+pow(lobe,148.)*.081)*(.4+.6*bright);
      float glints = smoothstep(.38,.81,abs(wave.y-.52*wave.x)) * (.018+.39*glare);
      float visible = near*(1.-(.94-.39*still)*closeUp)*above;
      float sheen = (fresnel+.115*glare+.24*still)*visible + bankHit*above*near*.27*(1.-.61*closeUp);
      rgb = mix(rgb,reflection,min(.8,sheen));
      rgb += direct*(glints+glitter)*visible*tint*(.44+.56*day)*(1.-.86*bankHit)*(1.-.65*rgb);
      rgb += min(1.,wake)*above*near*.18*tint;
      float air = max(crest,swash.a+.46*swash.b);
      if(air>.02 && above>.1) {
        vec2 laceCoord = hit*vec2(.97,1.7) - time*vec2(.22,.58);
        vec2 drift = (255.*texture2D(currentMap,.5+hit/vec2(${WIDTH / 5},${HEIGHT / 5})).rg-128.)/76.;
        laceCoord += wave.yx*.032 - .22*drift;
        float cells=texture2D(grain,laceCoord+wave.xy*.086).b;
        vec4 flecks=texture2D(grain,laceCoord*3.68+cells*.11);
        float lace=1.-smoothstep(.0,.076,abs(cells+.37*flecks.b-.69));
        float lather=smoothstep(.57,.86,cells*.44+flecks.b*.41+flecks.a*.15+.075*wave.z-.13);
        rgb=mix(rgb,tint,crest*(.038+.42*lather+.21*lace)*above*near*(1.-closeUp*.76));
        vec2 froth = hit - drift*.15 + .023*wave.yx - .029*time*vec2(.61,1.);
        float beads = .62*bubblesAt(froth*8.9)+.38*bubblesAt(froth*17.3+.3);
        float cluster = smoothstep(.38,.69,.61*cells+.39*flecks.a+.18*swash.a);
        float spray = cluster*(.17+.67*beads)*air*smoothstep(.003,.037,sub);
        rgb=mix(rgb,vec3(.82,.94,1.)*(.41+.59*day),spray*above*(1.-.57*closeUp));
      }
      if(sub<.096 && above>0.) {
        // A thin meniscus wraps the rocks. Only the advancing wave crests
        // leave flecks of foam further out on the water.
        vec2 q = hit*vec2(.72,1.04) + wave.xy*.036 - time*vec2(.009,.024);
        float froth = texture2D(grain,q).b;
        vec4 fleck = texture2D(grain,q*.49+wave.xy*.022);
        float lace = texture2D(grain,q*6.72+wave.xy*.16).b;
        float foam = smoothstep(.44,.78,.67*froth+.33*lace+.14*wave.z);
        float lip = 1.-smoothstep(.0005,.005+.008*lace,sub);
        float fringe = 1.-smoothstep(.001,.026+.061*froth,sub);
        float streak = smoothstep(.53,.75,fleck.a+.27*(lace-.5));
        float bubbles = lip*(.16+.24*foam)+fringe*foam*streak*(.55+.21*abs(flow))*(1.-.93*still);
        float strand = 1.-smoothstep(.003,.023,abs(sub-.043*froth));
        bubbles += (fringe+.74*strand) * (swash.a + swash.b*.43)*(.39+foam*.61)*(.44+.56*lace);
        bubbles += still*(1.-smoothstep(.0,.012,abs(sub-.007)))*(.17+.28*lace);
        // Bright foam should not read as a luminous seam inside a shell.
        bubbles *= mix(1.,.21+.79*smoothstep(.04,.34,floorColor.g),closeUp);
        rgb = mix(rgb,vec3(.893,.989,1.)*(.37+.63*day),
                  clamp(bubbles,0.,.89)*above*(1.-closeUp*(.78-.46*still)));
      }
    } else {
      rgb = seabed(uv,z);
    }
    rgb *= contact(uv, z);
    rgb = mix(vec3(dot(rgb,vec3(.214,.701,.085))),rgb,1.123);
    rgb = (rgb - .5)*1.068+.5;
    rgb *= mix(vec3(1.),vec3(1.055,.948,.92),warmth);
    vec2 edge = (coord-.5)*2.;
    rgb *= 1.-.085*dot(edge,edge);
    gl_FragColor = vec4(rgb,1.);
  }
`

function target(size) {
  const t = new WebGLRenderTarget(size, size)
  t.depthTexture = new DepthTexture(size, size)
  t.depthTexture.magFilter = t.depthTexture.minFilter = NearestFilter
  return t
}

export function sunDirection(hour, sun) {
  return sun.copy(sunlight(hour)).normalize()
}

export function createOcean(canvas) {
  const renderer = new WebGLRenderer({ canvas, alpha: false, powerPreference: 'high-performance' })
  renderer.info.autoReset = false
  const scene = new Scene()
  const color = target(1),
    shadow = target(2048)
  const caustic = new WebGLRenderTarget(512, 512, {
    depthBuffer: false,
    minFilter: LinearMipmapLinearFilter,
    generateMipmaps: true,
  })
  caustic.texture.wrapS = caustic.texture.wrapT = RepeatWrapping
  shadow.depthTexture.compareFunction = LessEqualCompare
  shadow.depthTexture.magFilter = shadow.depthTexture.minFilter = LinearFilter
  const sun = new Vector3()
  const light = new OrthographicCamera(-7.5, 7.5, 7.5, -7.5, 0.3, 32)
  const shadowMat = new MeshBasicMaterial({ side: DoubleSide, colorWrite: false })
  const currents = new DataTexture(new Uint8Array(WIDTH * HEIGHT * 4), WIDTH, HEIGHT)
  currents.magFilter = currents.minFilter = LinearFilter
  const shore = new DataTexture(new Uint8Array(WIDTH * HEIGHT * 4), WIDTH, HEIGHT)
  shore.magFilter = shore.minFilter = LinearFilter
  shore.needsUpdate = true
  const relief = new DataTexture(null, WIDTH, HEIGHT, RedFormat)
  relief.magFilter = relief.minFilter = LinearFilter
  const shared = {
    screenHeight: { value: 1 },
    currentMap: { value: currents },
    shoreMap: { value: shore },
    reliefMap: { value: relief },
    hasWash: { value: false },
    grain: { value: waves() },
    shadowMapSun: { value: shadow.depthTexture },
    shadowPass: { value: false },
    sun: { value: sun },
    spineShade: { value: new Float32Array(3 * urchins.length) },
    walkers: { value: [new Vector4(), new Vector4(), new Vector4()] },
    swimmers: { value: Array.from({ length: 8 }, () => new Vector4()) },
    sunPV: { value: new Matrix4() },
    water: { value: 0 },
    basins: { value: basins.map((b) => new Vector4(b.x, b.z, 1 / b.w, 1 / b.d)) },
    retained: { value: new Float32Array(basins.length) },
    banks: { value: new Float32Array(basins.length) },
    damp: { value: 0 },
    time: { value: 0 },
    day: { value: 1 },
    warmth: { value: 0 },
    dawn: { value: 0 },
    flow: { value: 0 },
  }
  const uniforms = {
    ...shared,
    clip: { value: new Vector2() },
    pixel: { value: new Vector2() },
    from: { value: new Vector3() },
    spread: { value: new Vector2() },
    eye: { value: new Matrix4() },
    colorMap: { value: color.texture },
    depthMap: { value: color.depthTexture },
    caustic: { value: caustic.texture },
    rings: { value: Array.from({ length: 6 }, () => new Vector4()) },
    ringPocket: { value: new Float32Array(6) },
    fingerPocket: { value: 0 },
    ringCount: { value: 0 },
    finger: { value: new Vector3(0, 0, -1) },
    closeUp: { value: 0 },
    focus: { value: new Vector3() },
  }
  const quad = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({ uniforms, vertexShader: rays, fragmentShader: ocean, depthTest: false }),
  )
  const grid = new Mesh(
    new PlaneGeometry(2, 2, 160, 160),
    new ShaderMaterial({
      uniforms: shared,
      vertexShader: focusVertex,
      fragmentShader: focusFragment,
      transparent: true,
      side: DoubleSide,
      forceSinglePass: true,
      blending: AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    }),
  )
  quad.frustumCulled = grid.frustumCulled = false
  let previous = -1,
    sandTick = -1,
    shellCount = 0
  function draw(p, camera, focus, closeUp, still, press) {
    renderer.info.reset()
    if (relief.image.data !== p.sand || sandTick !== p.sandTick) {
      relief.image.data = p.sand
      relief.needsUpdate = true
      sandTick = p.sandTick
    }
    if (still || previous !== p.tick) {
      writeCurrent(p, currents.image.data)
      currents.needsUpdate = true
      if (p.swash) {
        shore.image.data = p.swash
        shore.needsUpdate = true
      }
    }
    shared.hasWash.value = !!p.swash
    shared.water.value = p.level
    shared.retained.value.set(p.retained)
    shared.banks.value.set(p.banks)
    shared.damp.value = p.wet
    shared.day.value = p.day
    shared.warmth.value = 4 * p.day * (1 - p.day)
    shared.dawn.value = p.hour < 12 ? shared.warmth.value : 0
    shared.time.value = p.time
    for (let i = 0; i < p.crabs.length; i++) {
      const c = p.crabs[i]
      const d = (0.13 - c.tuck * 0.14) * c.size
      shared.walkers.value[i].set(
        c.x + d * Math.sin(c.yaw),
        c.y + 0.035 * c.size,
        c.z + d * Math.cos(c.yaw),
        1 / c.size,
      )
    }
    for (let i = 0; i < p.fish.length; i++) {
      const f = p.fish[i]
      shared.swimmers.value[i].set(f.x, f.y, f.z, 1 / f.size)
    }
    uniforms.finger.value.set(press?.x ?? 0, press?.z ?? 0, press?.age ?? -1)
    uniforms.fingerPocket.value = press ? pocket(p, press.x, press.z) : 0
    uniforms.flow.value = clamp((p.surge || 0) * 540, -1, 1)
    uniforms.ringCount.value = p.ripples.length
    p.ripples.forEach((r, i) => {
      uniforms.rings.value[i].set(r.x, r.z, Math.max(0, p.time - r.time), r.strength)
      uniforms.ringPocket.value[i] = pocket(p, r.x, r.z)
    })
    for (let i = p.tracks.length - 1; i >= 0 && uniforms.ringCount.value < 6; i--) {
      const mark = p.tracks[i],
        age = p.time - mark.time
      if (age > 0.51) break
      const depth = (waterAt(p, mark.x, mark.z) - mark.y) / mark.size
      if (age < 0 || depth <= 0 || depth > 0.115) continue
      const strength = 0.138 * mark.size * (1 - age / 0.51) * Math.sin((Math.PI * depth) / 0.115)
      const index = uniforms.ringCount.value++
      uniforms.rings.value[index].set(mark.x, mark.z, age * 0.61, strength)
      uniforms.ringPocket.value[index] = pocket(p, mark.x, mark.z)
    }
    uniforms.from.value.copy(camera.position)
    uniforms.eye.value.copy(camera.matrixWorld)
    uniforms.clip.value.set(camera.near, camera.far)
    uniforms.spread.value.set(1 / camera.projectionMatrix.elements[0], 1 / camera.projectionMatrix.elements[5])
    uniforms.focus.value.copy(focus)
    uniforms.closeUp.value = closeUp
    // During playback several interpolated poses can share one simulation
    // tick. Resolve the light maps at the exact pose when the camera stops.
    if (still || previous !== p.tick || shellCount !== p.shells.length) {
      sunDirection(p.hour, sun)
      shadeSpines(p, sun, shared.spineShade.value)
      light.position.copy(sun).multiplyScalar(15)
      light.lookAt(0, 0, 0)
      light.updateMatrixWorld()
      shared.sunPV.value.multiplyMatrices(light.projectionMatrix, light.matrixWorldInverse)
      renderer.setRenderTarget(caustic)
      renderer.render(grid, light)
      renderer.setRenderTarget(shadow)
      scene.overrideMaterial = shadowMat
      // The animated meshes cast their actual moving outlines. Unbind the
      // depth sampler while writing that same texture.
      shared.shadowMapSun.value = null
      shared.shadowPass.value = true
      renderer.render(scene, light)
      shared.shadowPass.value = false
      shared.shadowMapSun.value = shadow.depthTexture
      scene.overrideMaterial = null
      previous = p.tick
      shellCount = p.shells.length
    }
    renderer.setRenderTarget(color)
    renderer.render(scene, camera)
    renderer.setRenderTarget(null)
    renderer.render(quad, light)
  }
  function resize(w, h) {
    if (w === color.width && h === color.height) return
    renderer.setSize(w, h, false)
    color.setSize(w, h)
    shared.screenHeight.value = h
    uniforms.pixel.value.set(1 / w, 1 / h)
  }
  return { renderer, scene, shared, draw, resize }
}
