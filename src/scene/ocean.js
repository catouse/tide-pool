import {
  AdditiveBlending,
  DataTexture,
  DepthTexture,
  DoubleSide,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  OrthographicCamera,
  PlaneGeometry,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three'
import { clamp, ease, mix, randomStream } from '../sim/math.js'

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
  uniform vec3 from;
  uniform vec2 clip, pixel, spread;
  uniform float time, water, day, warmth, focus, closeUp;
  uniform mat4 eye;
  uniform sampler2D colorMap, depthMap, grain, caustic;
  uniform vec4 rings[6];
  uniform int ringCount;

  float depth(vec2 uv) {
    float z = texture2D(depthMap,uv).r;
    return clip.x*clip.y / (clip.y-z*(clip.y-clip.x));
  }
  vec3 seabed(vec2 uv, float z) {
    vec3 c = texture2D(colorMap,uv).rgb;
    float blur = smoothstep(.42, 1.78, abs(z-focus)) * closeUp;
    if (blur>.022) {
      vec2 d = pixel * blur*2.9;
      c = (c * 2. + texture2D(colorMap,uv+vec2(d.x,.5*d.y)).rgb
        + texture2D(colorMap,uv+vec2(-d.x,-.5*d.y)).rgb
        + texture2D(colorMap,uv+vec2(-.55*d.x,d.y)).rgb
        + texture2D(colorMap,uv+vec2(.55*d.x,-d.y)).rgb
        + texture2D(colorMap,uv+d*.42).rgb + texture2D(colorMap,uv-d*.42).rgb)*.125;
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
  vec3 swells(vec2 p) {
    vec3 a = texture2D(grain, p * vec2(.19,.36) + time * vec2(.033,-.064)).rgb - .5;
    vec3 b = texture2D(grain, vec2(p.x*.29+p.y*.13,p.y*.42-p.x*.18) - time * vec2(.051,.073)).rgb - .5;
    vec3 c = texture2D(grain, p *.96 + time * vec2(.041,-.088)).rgb - .5;
    vec3 s = a + .64*b + .26*c;
    float swell = p.y*4.5 + p.x*1.55 - time*2.1 + a.z*1.85;
    s.z += .52*sin(swell);
    s.xy += vec2(.076,.22)*cos(swell);
    for (int i=0; i<6; i++) {
      if (i>=ringCount) break;
      vec4 hit = rings[i];
      vec2 dir = p - hit.xy;
      float r = max(.0001,length(dir));
      float x = r - hit.z * 1.36;
      float f = exp(-x*x*17.) * hit.w * (1.-smoothstep(.02,2.4,hit.z));
      s.xy += f * cos(x*32.) * dir/r * 2.68;
      s.z += f*sin(x*32.);
    }
    return s;
  }

  void main() {
    float z = depth(coord);
    vec3 world = from + z * ray;
    vec2 uv = coord;
    vec3 rgb;
    float dy = max(.03,-ray.y);
    float toWater = max(0., (from.y - water) / dy);
    vec2 hit = from.xz + ray.xz * toWater;
    vec3 wave = swells(hit);
    float surface = water + wave.z * .046;
    float sub = surface - world.y;
    vec3 V = -normalize(ray);
    if (sub > 0.) {
      vec2 rip = wave.xy * .166;
      vec3 normal = normalize(vec3(rip.x,1.,rip.y));
      vec2 bend = vec2(dot(eye[0].xz,rip),dot(eye[1].xz,rip));
      vec2 offset = bend*.29 * min(1.4,sub) / (spread*z) * (1.-.87*closeUp);
      offset += vec2(.0,.0015) * wave.z;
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
      float near = smoothstep(.0,.095,sub);
      vec3 transmit = exp(-path * vec3(1.14,.412,.382) * (1.-.68*closeUp));
      vec2 causticUV = (world.xz + sub*vec2(-.43,-.31))*.255 + wave.xy*.008;
      float rays = texture2D(caustic,causticUV).r;
      float causticGain = (rays-.13)*(.64+.26*day)*smoothstep(.015,.34,sub);
      float bright = smoothstep(.13,.67,floorColor.g);
      floorColor *= 1.+causticGain*(.46+.54*bright);
      vec3 deep = mix(vec3(.012,.213,.29),vec3(.006,.335,.388),day);
      rgb = floorColor * transmit + deep * (1.-transmit);
      rgb.g += min(.128,path*.134)*(.52+.48*day)*(1.-.36*closeUp);
      rgb.b += min(.18,path*.17)*(.57+.43*day)*(1.-.32*closeUp);
      vec3 R = reflect(-V,normal);
      float skyMap = texture2D(grain,R.xz * 1.12).b;
      float sky = smoothstep(.12,.73,R.y+.31*skyMap-.12);
      vec3 reflection = mix(vec3(.045,.119,.108),vec3(.57,.82,.9),sky);
      reflection *= (.34 + .66 * day) * (.6+.64*skyMap);
      float fresnel = .037 + .7*pow(1.-max(.0,dot(V,normal)),3.55);
      float glare = smoothstep(.11,.66,-hit.y*.087+.095*hit.x+.15*wave.z);
      float lobe = max(.0,dot(R,normalize(vec3(.29,.74,-.52))));
      float sun = pow(lobe,680.)*.93+pow(lobe,138.)*.12;
      float glints = smoothstep(.34,.68,abs(wave.y-.42*wave.x)) * (.035 + .72*glare);
      float visible = near*(1.-.91*closeUp)*smoothstep(.0,.17,from.y-water);
      rgb = mix(rgb,reflection,(fresnel+.106*glare)*visible);
      rgb += (glints+sun*glare)*visible*vec3(1.,.98,.86)*(.32+.68*day);
      float froth = texture2D(grain,hit*1.22 + wave.xy*.037 - time*vec2(.01,.052)).b;
      float edge = 1.-smoothstep(.0,.032+.079*froth,sub);
      float foam = edge * (.07 + .52*smoothstep(.41,.83,froth)) + .29*exp(-sub*172.);
      if(sub<.19) {
        vec2 p = hit * 21. + wave.xy*.25;
        vec2 id = floor(p);
        vec2 seed = texture2D(grain,(mod(id,256.)+.5)/256.).ar;
        vec2 f = fract(p)-.5+(seed-.5)*.61;
        float r = length(f);
        float bubble = 1.-smoothstep(.014,.095,abs(r-.09-.13*seed.x));
        foam += .53*bubble*smoothstep(.38,.79,froth+.14*seed.x)*(1.-smoothstep(.03,.19,sub));
      }
      rgb = mix(rgb,vec3(.875,.973,.97)*(.44+.56*day),foam*(1.-closeUp*.87));
    } else {
      rgb = seabed(uv,z);
    }
    rgb *= contact(uv, z);
    rgb = mix(vec3(dot(rgb,vec3(.214,.701,.085))),rgb,1.105);
    rgb = (rgb - .5)*1.057+.5;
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
  const sun = new Vector3(-0.57, 1, -0.37).normalize()
  const light = new OrthographicCamera(-8, 8, 8, -8, 0.3, 32)
  light.position.copy(sun).multiplyScalar(15)
  light.lookAt(0, 0, 0)
  light.updateMatrixWorld()
  const shadowMat = new MeshBasicMaterial({ side: DoubleSide, colorWrite: false })
  const shared = {
    grain: { value: waves() },
    shadowMapSun: { value: shadow.depthTexture },
    sun: { value: sun },
    sunPV: { value: new Matrix4().multiplyMatrices(light.projectionMatrix, light.matrixWorldInverse) },
    water: { value: 0 },
    damp: { value: 0 },
    time: { value: 0 },
    day: { value: 1 },
    warmth: { value: 0 },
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
    ringCount: { value: 0 },
    closeUp: { value: 0 },
    focus: { value: 1 },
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
  let previous = -1
  function draw(p, camera, focus, closeUp) {
    renderer.info.reset()
    shared.water.value = p.level
    shared.damp.value = p.wet
    shared.day.value = p.day
    shared.warmth.value = 4 * p.day * (1 - p.day)
    shared.time.value = p.time
    uniforms.ringCount.value = p.ripples.length
    p.ripples.forEach((r, i) => uniforms.rings.value[i].set(r.x, r.z, Math.max(0, p.time - r.time), r.strength))
    uniforms.from.value.copy(camera.position)
    uniforms.eye.value.copy(camera.matrixWorld)
    uniforms.clip.value.set(camera.near, camera.far)
    uniforms.spread.value.set(1 / camera.projectionMatrix.elements[0], 1 / camera.projectionMatrix.elements[5])
    uniforms.focus.value = focus
    uniforms.closeUp.value = closeUp
    if (previous !== p.tick) {
      renderer.setRenderTarget(caustic)
      renderer.render(grid, light)
      renderer.setRenderTarget(shadow)
      scene.overrideMaterial = shadowMat
      renderer.render(scene, light)
      scene.overrideMaterial = null
      previous = p.tick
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
    uniforms.pixel.value.set(1 / w, 1 / h)
  }
  return { renderer, scene, shared, draw, resize }
}
