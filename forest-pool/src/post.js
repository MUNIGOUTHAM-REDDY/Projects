// Frame pipeline:
//   scene (no water) -> HDR colour + depth
//   GTAO from depth, multiplied in
//   river surface on top (refracts the colour buffer, reflects via its own mirror pass)
//   volumetric sunlight ray-marched through the sun's shadow map (half resolution)
//   depth of field + composite -> bloom -> tone map -> FXAA -> grade / vignette / grain
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { G, NOISE_GLSL, GOBO_GLSL } from './shaders.js';
import { TIER } from './tier.js';

const FS_VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const VolumetricShader = {
  uniforms: {
    tDepth: { value: null }, uShadowMap: { value: null }, uShadowMatrix: { value: new THREE.Matrix4() }, uShadowOn: { value: 0 },
    uProjInv: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() },
    uSunDir: G.uSunDir, uTime: G.uTime, uStrength: { value: 1 }, uShadowCentre: G.uShadowCentre, uShadowRadius: G.uShadowRadius,
    uSeed: { value: 0 },
  },
  vertexShader: FS_VERT,
  fragmentShader: /* glsl */ `
    #include <common>
    #include <packing>
    uniform sampler2D tDepth, uShadowMap;
    uniform mat4 uShadowMatrix, uProjInv, uCamWorld;
    uniform vec3 uSunDir, uShadowCentre; uniform float uTime, uStrength, uShadowOn, uShadowRadius, uSeed;
    varying vec2 vUv;
    ${NOISE_GLSL}
    ${GOBO_GLSL}
    float sunVis(vec3 wp) {
      float far = smoothstep(uShadowRadius * 0.72, uShadowRadius * 0.98, length(wp.xz - uShadowCentre.xz));
      float g = canopyGobo(wp, uSunDir, far);
      // individual holes in the high canopy: narrow, well-separated beams rather than an even veil
      vec2 pc = wp.xz + uSunDir.xz / max(uSunDir.y, 0.2) * (16.0 - wp.y);
      float holes = vnoise(pc * 0.75 + 5.0) * 0.6 + vnoise(pc * 1.9 - 2.0) * 0.4;
      g *= 0.1 + 3.2 * smoothstep(0.6, 0.69, holes);
      vec4 sc = uShadowMatrix * vec4(wp, 1.0); sc.xyz /= sc.w;
      if (uShadowOn < 0.5 || sc.x < 0.0 || sc.x > 1.0 || sc.y < 0.0 || sc.y > 1.0 || sc.z > 1.0) return g;
      return step(sc.z - 0.001, unpackRGBAToDepth(texture2D(uShadowMap, sc.xy))) * g;
    }
    void main() {
      float d = texture2D(tDepth, vUv).x;
      vec4 clip = vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
      vec4 vp = uProjInv * clip; vp /= vp.w;
      vec3 wp = (uCamWorld * vec4(vp.xyz, 1.0)).xyz;
      vec3 ro = (uCamWorld * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      vec3 rd = wp - ro;
      float len = min(length(rd), 46.0);
      rd = normalize(rd);
      const int N = VOL_STEPS;
      float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy + uSeed * 17.0, vec2(0.06711056, 0.00583715))));
      float acc = 0.0;
      float dt = len / float(N);
      for (int i = 0; i < N; i++) {
        float t = (float(i) + jit) * dt;
        vec3 p = ro + rd * t;
        if (p.y < 0.0) break;
        // thin ground mist, thicker over the water and low down
        float dens = (0.3 + 0.7 * exp(-max(p.y, 0.0) * 0.14)) * (0.75 + 0.5 * vnoise(p.xz * 0.21 + uTime * 0.03 + p.y * 0.3));
        acc += sunVis(p) * dens * dt * exp(-t * 0.05);
      }
      float mu = dot(rd, uSunDir);
      float g = 0.85;
      float phase = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5) * 0.25 + 0.1;
      phase = min(phase, 2.0);                          // looking straight into the sun must not white out the crown
      // against open sky the glow stays near-white and restrained, so it never turns the blue green
      // open sky already contains the sun's glare: adding in-scatter there only veils the branches in front of it
      vec3 col = (d >= 1.0 ? vec3(1.0, 0.97, 0.9) * 0.12 : vec3(1.0, 0.88, 0.62)) * acc * phase * 0.021 * uStrength;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

const CompositeShader = {
  uniforms: {
    tColor: { value: null }, tDepth: { value: null }, tVol: { value: null },
    uRes: { value: new THREE.Vector2() }, uNear: { value: 0.1 }, uFar: { value: 400 },
    uFocus: { value: 8 }, uAperture: { value: 1 }, uDof: { value: 1 }, uVolOn: { value: 1 },
    uProjInv: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() }, uSunDir: G.uSunDir, uMist: { value: 1 },
  },
  vertexShader: FS_VERT,
  fragmentShader: /* glsl */ `
    #include <common>
    #include <packing>
    float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
    float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h12(i),h12(i+vec2(1,0)),f.x), mix(h12(i+vec2(0,1)),h12(i+vec2(1,1)),f.x), f.y); }
    uniform sampler2D tColor, tDepth, tVol;
    uniform vec2 uRes; uniform float uNear, uFar, uFocus, uAperture, uDof, uVolOn, uMist;
    uniform mat4 uProjInv, uCamWorld; uniform vec3 uSunDir;
    varying vec2 vUv;
    float viewZ(vec2 uv){ return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, uNear, uFar); }
    float coc(float z){
      // thin-lens-like: sharp around the focus distance, soft far background and very near foreground
      float c = abs(1.0 / uFocus - 1.0 / max(z, 0.1)) * uFocus;
      if (z < uFocus) c *= 0.3;                      // keep the foreground readable; only very close things soften
      return clamp(c * 0.5 - 0.2, 0.0, 0.8) * uAperture;
    }
    void main() {
      vec3 col = texture2D(tColor, vUv).rgb;
      if (uDof > 0.5) {
        float z0 = viewZ(vUv);
        float c0 = coc(z0);
        float maxR = uRes.y * 0.0055;
        vec3 acc = col; float wsum = 1.0;
        const float GA = 2.39996323;
        for (int i = 1; i <= 22; i++) {
          float fi = float(i);
          float r = sqrt(fi / 22.0);
          vec2 o = vec2(cos(fi * GA), sin(fi * GA)) * r * maxR / uRes;
          vec2 uv = vUv + o * max(c0, 0.2);
          float zs = viewZ(uv);
          float cs = coc(zs);
          // a sample contributes if its own blur reaches this pixel, or it lies behind a blurred pixel
          float w = clamp(max(cs, c0 * step(z0, zs + 0.05)) * 3.0 - r * 1.5, 0.0, 1.0);
          acc += texture2D(tColor, uv).rgb * w; wsum += w;
        }
        col = acc / wsum;
      }
      // Low mist: cool, pooled near the ground and over the water, thickening with distance; it warms toward the sun.
      float dz = texture2D(tDepth, vUv).x;
      if (dz < 1.0) {
        vec4 vp = uProjInv * vec4(vUv * 2.0 - 1.0, dz * 2.0 - 1.0, 1.0); vp /= vp.w;
        vec3 ro = (uCamWorld * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vec3 rd = (uCamWorld * vec4(vp.xyz, 1.0)).xyz - ro;
        float t = length(rd); rd /= t;
        float b = 0.5;                                      // thick in the first few metres, gone in the crowns
        float ry = abs(rd.y) < 1e-3 ? 1e-3 : rd.y;
        float od = 0.0075 * (0.7 + 0.6 * vnoise(vp.xy * 0.0 + (ro + rd * min(t, 30.0)).xz * 0.07)) * exp(-b * max(ro.y, 0.0)) * (1.0 - exp(-b * ry * t)) / (b * ry);
        float f = (1.0 - exp(-max(od, 0.0))) * uMist;
        float mu = max(dot(rd, uSunDir), 0.0);
        vec3 mist = vec3(0.105, 0.17, 0.165) + vec3(0.3, 0.23, 0.11) * pow(mu, 3.0);
        col = mix(col, mist, clamp(f, 0.0, 0.55) * smoothstep(5.0, 24.0, t));   // near foliage keeps its colour
      }
      if (uVolOn > 0.5) {
        vec2 px = 1.0 / uRes;
        // depth-aware upsample: light scattered in front of sky must not bleed onto nearer branches
        float zc = texture2D(tDepth, vUv).x;
        #define VT(o) (texture2D(tVol, vUv + px * o).rgb * (abs(texture2D(tDepth, vUv + px * o).x - zc) < 0.002 ? 1.0 : 0.25))
        vec3 v = texture2D(tVol, vUv).rgb * 0.4;
        v += VT(vec2(1.6, 0.8)) * 0.15;
        v += VT(vec2(-1.6, -0.8)) * 0.15;
        v += VT(vec2(0.8, -1.6)) * 0.15;
        v += VT(vec2(-0.8, 1.6)) * 0.15;
        col += v;
      }
      gl_FragColor = vec4(col, 1.0);
    }`,
};

const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uVig: { value: 0.34 }, uSat: { value: 1.07 }, uGrain: { value: 0.02 }, uTime: { value: 0 }, uPx: { value: new THREE.Vector2(1, 1) }, uSharp: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uVig, uSat, uGrain, uTime, uSharp; uniform vec2 uPx; varying vec2 vUv;
    float h(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      if (uSharp > 0.0) {
        // contrast-adaptive sharpening: strongest on soft detail, backing off where contrast is already high (no halos)
        vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, uPx.y)).rgb, s = texture2D(tDiffuse, vUv - vec2(0.0, uPx.y)).rgb;
        vec3 e = texture2D(tDiffuse, vUv + vec2(uPx.x, 0.0)).rgb, w = texture2D(tDiffuse, vUv - vec2(uPx.x, 0.0)).rgb;
        vec3 mn = min(c, min(min(n, s), min(e, w))), mx = max(c, max(max(n, s), max(e, w)));
        vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, vec3(1e-4)), 0.0, 1.0));
        vec3 wgt = amp * (-1.0 / mix(8.0, 5.0, uSharp));
        c = clamp((c + (n + s + e + w) * wgt) / (1.0 + 4.0 * wgt), 0.0, 1.0);
      }
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      // filmic toe/shoulder, then a gentle split tone: cool green-teal shadows, warm highlights
      c = max(c - 0.014, 0.0) * 1.014;                  // seat the blacks
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.42);
      c = mix(vec3(l), c, uSat);
      c += vec3(-0.016, 0.004, 0.016) * (1.0 - smoothstep(0.0, 0.45, l));
      c *= mix(vec3(1.0), vec3(1.035, 1.005, 0.95), smoothstep(0.5, 1.0, l));
      // rein in neon yellow-greens: pull strongly saturated greens toward a deeper, bluer leaf green
      float gExc = max(c.g - max(c.r, c.b), 0.0);
      c.r -= gExc * 0.10; c.g -= gExc * 0.06;
      vec2 d = vUv - 0.5;
      float v = dot(d, d);
      c *= 1.0 - uVig * v * 1.9 - uVig * v * v * 2.0;
      float g = h(gl_FragCoord.xy + fract(uTime) * 91.7) + h(gl_FragCoord.xy * 1.31 + 7.0 + fract(uTime * 1.7) * 53.0) - 1.0;
      c += g * uGrain * (0.5 + 0.9 * (1.0 - l));
      gl_FragColor = vec4(c, 1.0);
    }`,
};

// Optional dithered look: ordered (Bayer 8x8) dither on chunky screen cells, 1-bit ink/paper or a small green palette.
const DitherShader = {
  uniforms: { tDiffuse: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uCell: { value: 3 }, uMode: { value: 2 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform vec2 uRes; uniform float uCell, uMode; varying vec2 vUv;
    float bayer2(vec2 a){ a = floor(a); return fract(a.x * 0.5 + a.y * a.y * 0.75); }
    float bayer8(vec2 a){ return (bayer2(a * 0.25) * 0.25 + bayer2(a * 0.5)) * 0.25 + bayer2(a); }
    float lum(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
    void main(){
      vec2 cell = floor(gl_FragCoord.xy / uCell);
      vec2 uv = (cell + 0.5) * uCell / uRes;
      vec2 px = uCell / uRes;
      vec3 src = texture2D(tDiffuse, uv).rgb;
      float l = lum(src);
      // light edge darkening so shapes still read after quantising
      float e = abs(lum(texture2D(tDiffuse, uv + vec2(px.x, 0.0)).rgb) - lum(texture2D(tDiffuse, uv - vec2(px.x, 0.0)).rgb))
              + abs(lum(texture2D(tDiffuse, uv + vec2(0.0, px.y)).rgb) - lum(texture2D(tDiffuse, uv - vec2(0.0, px.y)).rgb));
      l = clamp(pow(l, 0.85) * 1.12 - 0.04 - e * 0.6, 0.0, 1.0);
      float t = bayer8(cell) - 0.5;
      vec3 c;
      if (uMode > 1.5) {
        // LED dot matrix: one round dot per cell in the cell's real colour, on a dark backing
        vec3 col = mix(vec3(l), src, 1.5);              // extra saturation, like lit LEDs
        col = clamp(pow(max(col, 0.0), vec3(0.78)) * 1.22, 0.0, 1.0);
        col *= vec3(1.06, 1.04, 0.92);                  // warm the greens toward a sunlit yellow-green
        const float N = 7.0;                            // soft quantise with the ordered dither for a slight sparkle
        col = floor(col * (N - 1.0) + 0.5 + t * 0.6) / (N - 1.0);
        vec2 f = fract(gl_FragCoord.xy / uCell) - 0.5;
        float r = mix(0.34, 0.47, smoothstep(0.02, 0.45, l)); // brighter cells get slightly bigger dots
        float aa = 1.2 / uCell;
        float dot = 1.0 - smoothstep(r - aa, r + aa, length(f));
        vec3 back = vec3(0.012, 0.02, 0.016) + col * 0.06;
        c = mix(back, col, dot);
      } else if (uMode < 0.5) {
        vec3 ink = vec3(0.055, 0.075, 0.06), paper = vec3(0.90, 0.92, 0.84);
        float m = smoothstep(0.10, 0.55, l);          // spread the forest's mid-tones across the full range
        m = clamp(m - smoothstep(0.08, 0.25, e) * 0.7, 0.0, 1.0); // strong edges become ink lines
        c = m + t > 0.5 ? paper : ink;
      } else {
        vec3 p0 = vec3(0.05, 0.08, 0.07), p1 = vec3(0.13, 0.27, 0.19), p2 = vec3(0.36, 0.56, 0.36), p3 = vec3(0.80, 0.86, 0.66);
        float q = clamp(l * 3.0 + t, 0.0, 2.999);
        float i = floor(q + 0.5);
        c = i < 0.5 ? p0 : i < 1.5 ? p1 : i < 2.5 ? p2 : p3;
      }
      gl_FragColor = vec4(c, 1.0);
    }`,
};

class ScenePass extends Pass {
  constructor(renderer, scene, camera, water, sun, quality) {
    super();
    this.scene = scene; this.camera = camera; this.water = water; this.sun = sun; this.quality = quality;
    const depth = () => { const d = new THREE.DepthTexture(1, 1); d.type = THREE.UnsignedIntType; d.format = THREE.DepthFormat; d.minFilter = d.magFilter = THREE.NearestFilter; return d; };
    this.depthTexture = depth();
    const opt = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    // Multisampled where the tier affords it: clean edges without a blur pass, and alpha-to-coverage for the foliage.
    this.rtScene = new THREE.WebGLRenderTarget(1, 1, { ...opt, depthTexture: this.depthTexture, samples: TIER.msaa });
    this.rtComp = new THREE.WebGLRenderTarget(1, 1, { ...opt, depthTexture: this.depthTexture });
    this.rtVol = new THREE.WebGLRenderTarget(1, 1, { ...opt, depthBuffer: false });
    this.aoScale = 0.5;                               // AO is low-frequency: half resolution, then a depth-aware blur
    this.gtao = new GTAOPass(scene, camera, 4, 4);
    this.gtao.setGBuffer(this.depthTexture, undefined);
    this.gtao.normalRenderTarget.dispose();
    this.gtao.normalRenderTarget = { setSize() {}, dispose() {} };
    this.gtao.updateGtaoMaterial({ radius: 0.9, distanceExponent: 1.2, thickness: 1.3, scale: 1.5, samples: TIER.name === 'high' ? 12 : 8, distanceFallOff: 1, screenSpaceRadius: false });
    this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, radiusExponent: 1.5, rings: 2, samples: TIER.name === 'high' ? 12 : 8 });
    this.gtao.blendIntensity = 1.0;
    this.volMat = new THREE.ShaderMaterial({ ...VolumetricShader, defines: { VOL_STEPS: Math.max(1, TIER.volumetric) } });
    this.compMat = new THREE.ShaderMaterial(CompositeShader);
    this.copyMat = new THREE.ShaderMaterial({ uniforms: { t: { value: null } }, vertexShader: FS_VERT, fragmentShader: 'uniform sampler2D t; varying vec2 vUv; void main(){ gl_FragColor = texture2D(t, vUv); }', depthTest: false, depthWrite: false });
    for (const m of [this.volMat, this.compMat]) { m.depthTest = false; m.depthWrite = false; }
    this.fsq = new FullScreenQuad(this.volMat);
    this.ao = TIER.ao; this.volumetrics = TIER.volumetric > 0; this.dof = TIER.dof;
    this.needsSwap = true;
    this.frame = 0;
  }
  setSize(w, h) {
    this.rtScene.setSize(w, h); this.rtComp.setSize(w, h);
    if (TIER.volumetric > 0) this.rtVol.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
    if (TIER.ao) this.gtao.setSize(Math.ceil(w * this.aoScale), Math.ceil(h * this.aoScale));
    this.compMat.uniforms.uRes.value.set(w, h);
    this.water.material.uniforms.uRes.value.set(w, h);
  }
  render(renderer, writeBuffer) {
    const { scene, camera, water, sun } = this;
    const oldAuto = renderer.autoClear;
    // The sun does not move, so the shadow camera never does either (no shimmer from a sliding shadow frustum).
    // Desktop redraws the map every other frame (branches sway in it), alternating with the water's mirror.
    // Phones draw it only when the set of casters changes; their casters hold still in the shadow pass.
    const f = (this.frame2 = (this.frame2 || 0) + 1);
    if (this.still || G.shadowDirty || (TIER.shadowEvery > 0 && f % TIER.shadowEvery === 1)) {
      renderer.shadowMap.needsUpdate = true; G.shadowDirty = false;
      (window.__stat ||= { shadow: 0, mirror: 0 }).shadow++;
    }
    camera.layers.set(0);
    renderer.autoClear = true;
    renderer.setRenderTarget(this.rtScene);
    renderer.render(scene, camera);
    const shadowTex = sun.shadow.map ? sun.shadow.map.texture : null;

    // ambient occlusion -> rtComp (shares the depth buffer, so the water can depth-test against the scene)
    if (this.ao) this.gtao.render(renderer, this.rtComp, this.rtScene);
    else { this.copyMat.uniforms.t.value = this.rtScene.texture; this.fsq.material = this.copyMat; renderer.autoClear = false; renderer.setRenderTarget(this.rtComp); this.fsq.render(renderer); }   // no clear: the depth buffer is shared, the water must still be hidden by what stands in front of it

    // river surface
    const wu = water.material.uniforms;
    wu.tRefr.value = this.rtScene.texture;
    wu.uShadowMap.value = shadowTex; wu.uShadowOn.value = shadowTex ? 1 : 0;
    camera.layers.set(1);
    renderer.autoClear = false;
    renderer.setRenderTarget(this.rtComp);
    renderer.render(scene, camera);
    camera.layers.set(0);

    // volumetric sunlight
    if (this.volumetrics) {
      const u = this.volMat.uniforms;
      u.tDepth.value = this.depthTexture;
      u.uShadowMap.value = shadowTex; u.uShadowOn.value = shadowTex ? 1 : 0;
      u.uShadowMatrix.value.copy(sun.shadow.matrix);
      u.uProjInv.value.copy(camera.projectionMatrixInverse);
      u.uCamWorld.value.copy(camera.matrixWorld);
      u.uSeed.value = 0;                                // a fixed sampling pattern: no crawling noise in the light shafts
      this.fsq.material = this.volMat;
      renderer.setRenderTarget(this.rtVol);
      this.fsq.render(renderer);
    }

    const c = this.compMat.uniforms;
    c.tColor.value = this.rtComp.texture; c.tDepth.value = this.depthTexture; c.tVol.value = this.rtVol.texture;
    c.uNear.value = camera.near; c.uFar.value = camera.far;
    c.uProjInv.value.copy(camera.projectionMatrixInverse); c.uCamWorld.value.copy(camera.matrixWorld);
    c.uDof.value = this.dof ? 1 : 0; c.uVolOn.value = this.volumetrics ? 1 : 0;
    this.fsq.material = this.compMat;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.fsq.render(renderer);
    renderer.autoClear = oldAuto;
  }
}

export function createPipeline({ renderer, scene, camera, water, sun, quality, still }) {
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }));
  const scenePass = new ScenePass(renderer, scene, camera, water, sun, quality);
  scenePass.still = still;
  composer.addPass(scenePass);
  const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.22, 0.4, 0.95);
  if (TIER.bloom) composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const fxaa = new ShaderPass(FXAAShader);
  if (TIER.fxaa) composer.addPass(fxaa);
  const grade = new ShaderPass(GradeShader);
  grade.uniforms.uSharp.value = TIER.sharpen;
  composer.addPass(grade);
  const dither = new ShaderPass(DitherShader);
  dither.enabled = false;
  composer.addPass(dither);
  renderer.shadowMap.autoUpdate = false;
  return {
    composer, scenePass, bloom, grade, dither,
    setSize(w, h) {
      composer.setSize(w, h);
      const pr = renderer.getPixelRatio();
      fxaa.material.uniforms.resolution.value.set(1 / (w * pr), 1 / (h * pr));
      grade.uniforms.uPx.value.set(1 / (w * pr), 1 / (h * pr));
      dither.uniforms.uRes.value.set(w * pr, h * pr);
      dither.uniforms.uCell.value = dither.uniforms.uMode.value > 1.5 ? Math.max(2, Math.round(2 * pr)) : Math.max(2, Math.round(2.5 * pr));
    },
    render(dt, time) {
      grade.uniforms.uTime.value = still ? 0.37 : time;
      composer.render(dt);
    },
  };
}
