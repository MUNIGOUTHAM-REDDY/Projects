// Procedural beech wood. Every tree is a hierarchy: trunk -> scaffold limbs -> branches -> branchlets
// -> twigs, and foliage only ever grows from twigs:
//   hero trees  : real leaf geometry, alternate along each twig in the twig's own plane
//   forest trees: twig-spray cards rooted on branches and aligned with them (boughs for the far ring)
// Limbs carry a sway weight that accumulates down the hierarchy so the wind moves the tree as one.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ImprovedNoise } from 'three/addons/math/ImprovedNoise.js';
import { heightAt, river, bankE, pathDist, rng, fbm, clamp, lerp, smoothstep, HERO_TREES, ROCKS } from './world.js';
import { tex, pbr, A } from './textures.js';
import { chain, wind, underwater, dapple, worldPos, G } from './shaders.js';
import { leafGeometry, cardGeometry, leafMaterials, cardMaterials, Instances, thinned } from './foliage.js';
import { registerMesh } from './chunks.js';
import { TIER } from './tier.js';

// Which tree the wood being built belongs to: lets the wood be merged per forest cell, so it can be culled.
let CUR = null;
let twigN = 0;
import { LAYOUT } from './layout.js';

// Hand edits to the locked layout: { at: [x, z], remove | to: [x, z] | type }.
const EDITS = [
  { at: [-3.25, -12.08], remove: true },          // spindly shrub in front of the far-bank viewpoint
  { at: [10.94, -11.23], remove: true },          // sapling hiding the snag
  { at: [-8.47, -12.52], to: [-11.4, -15.6] },
  { at: [-9.5, -14], to: [-12.5, -18.5] },
  { at: [-6.85, -10.78], to: [-9.5, -9.5] },      // young tree whose limbs hung over the river in the view from above, and stood at the left edge of the water's-edge view    // heavy trunk at the left edge of the water's-edge view
];
// Dead standing trunks placed where the main views see them.
const SNAGS = [];
// Extra trees: [x, z, lod, type].
const ADDS = [
  [7.56, -3.0, 'near', 'young'],    // a crown over the right bank (trunk hidden behind the right-hand hero tree from the trail), down-sun of the pool, for the top of the portrait view
  [-6.4, 10.0, 'near', 'young'],    // fills the upper left of the canopy view
  [7.75, -1.0, 'near', 'young'], [9.2, 0.6, 'near', 'young'],   // close the sky gap at the right of the trail view
];

const perlin = new ImprovedNoise();
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const _a = V(0, 0, 0), _b = V(0, 0, 0), _c = V(0, 0, 0), _m = new THREE.Matrix4();

// --- Paths -------------------------------------------------------------------
class Path {
  constructor(pts) {
    this.p = pts;
    const n = pts.length;
    this.cum = new Float32Array(n);
    for (let i = 1; i < n; i++) this.cum[i] = this.cum[i - 1] + pts[i].distanceTo(pts[i - 1]);
    this.L = this.cum[n - 1];
    this.tan = pts.map((_, i) => V(0, 0, 0).subVectors(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)]).normalize());
  }
  seg(t) {
    const d = clamp(t, 0, 1) * this.L, c = this.cum;
    let i = 0;
    while (i < c.length - 2 && c[i + 1] < d) i++;
    return [i, (d - c[i]) / Math.max(1e-6, c[i + 1] - c[i])];
  }
  at(t, out = V(0, 0, 0)) { const [i, f] = this.seg(t); return out.lerpVectors(this.p[i], this.p[i + 1], f); }
  tangent(t, out = V(0, 0, 0)) { const [i, f] = this.seg(t); return out.lerpVectors(this.tan[i], this.tan[i + 1], f).normalize(); }
}
const smoothPath = (ctrl, perMetre = 5) => {
  const c = new THREE.CatmullRomCurve3(ctrl, false, 'centripetal');
  c.arcLengthDivisions = 60;
  return new Path(c.getSpacedPoints(Math.max(3, Math.ceil(c.getLength() * perMetre))));
};

// A trunk: rings packed close together where it meets the ground (so the root flare is real geometry on every
// tier), then evenly spaced. `under` is how far below the ground the first control point sits.
const smoothTrunk = (ctrl, perMetre, under = 0.6) => {
  const c = new THREE.CatmullRomCurve3(ctrl, false, 'centripetal');
  c.arcLengthDivisions = 80;
  const L = c.getLength(), ds = [0];
  for (const h of [0, 0.1, 0.24, 0.45, 0.8, 1.35]) ds.push(under + h);
  const step = 1 / perMetre;
  let d = under + 1.35;
  while (d + step * 1.4 < L) { d += step; ds.push(d); }
  ds.push(L);
  return new Path(ds.map((x) => c.getPointAt(Math.min(1, x / L))));
};
// Every `stride`-th point of a path (always keeping both ends): cheaper tubes for distant or tiny wood.
const thin = (path, stride) => {
  if (stride <= 1 || path.p.length <= 3) return path;
  const pts = path.p.filter((_, i) => i % stride === 0 || i === path.p.length - 1);
  return new Path(pts);
};

class Limb {
  constructor(path, r0, r1, s0, s1, level) { this.path = path; this.r0 = r0; this.r1 = r1; this.s0 = s0; this.s1 = s1; this.level = level; }
  radiusAt(t) { return this.r0 + (this.r1 - this.r0) * Math.pow(t, 0.85); }
  swayAt(t) { return this.s0 + (this.s1 - this.s0) * t * t; }
}

// --- Tube mesh along a limb -------------------------------------------------------
function tube(limb, { radial = 8, flare = 0, flareLobes = 5, flareH = 0.5, seed = 0, lumps = 0, collar = 0, knots = null, barkTile = 1.2, ground = null, tintV = null, tip = true, stride = 1, minRadial = 3 } = {}) {
  let path = thin(limb.path, stride);
  radial = Math.max(minRadial, Math.round(radial * TIER.woodDetail));
  // Where a limb leaves its parent it is grown, not stuck on: it starts as a closed point a little way back along
  // the parent's own axis, runs inside the parent, and turns outward, so it emerges gradually the way a real
  // union does and no open end can ever show. Where it comes out (about one parent radius along) it carries a
  // collar, a swelling stretched along the parent; that stretch runs straight, so the rings of the swollen base
  // cannot fold over each other. Rings are added at exactly those places.
  const pT = limb.pT || null, pR = Math.min(limb.pR || limb.r0 * 1.6, limb.path.L * 0.25);
  const cLen = collar > 0 ? Math.max(limb.r0 * 2.4, pR * 1.25) : 0;
  let off = 0, i0 = 0;
  if (collar > 0) {
    const L = path.L, base = [0, pR * 0.9, pR + cLen * 0.8, pR + cLen * 1.7].filter((d) => d < L * 0.7);
    const last = base[base.length - 1], pts = base.map((d) => path.at(d / L));
    for (let i = 1; i < path.p.length; i++) if (path.cum[i] > last + cLen * 0.5) pts.push(path.p[i]);
    if (pT) { off = Math.max(limb.r0 * 2.2, pR * 0.9); i0 = 1; pts.unshift(pts[0].clone().addScaledVector(pT, -off)); }
    path = new Path(pts);
  }
  const P = path.p, n = P.length;
  const Tb = V(0, 0, 0);
  if (collar > 0) { let k = i0 + 1; while (k < n - 1 && path.cum[k] - off < pR + cLen * 1.5) k++; Tb.subVectors(P[k], P[i0]).normalize(); }
  const pos = [], uv = [], sway = [], col = [], idx = [];
  const uRep = Math.max(1, Math.round((2 * Math.PI * limb.r0) / barkTile));
  const N = V(0, 0, 0), B = V(0, 0, 0), T = V(0, 0, 0);
  T.copy(path.tan[0]);
  N.copy(Math.abs(T.y) < 0.9 ? UP : V(1, 0, 0)).addScaledVector(T, -T.dot(Math.abs(T.y) < 0.9 ? UP : V(1, 0, 0))).normalize();
  for (let i = 0; i < n; i++) {
    const dist = path.cum[i] - off, t = Math.max(0, dist) / (path.L - off);
    T.copy(path.tan[i]);
    if (collar > 0 && i > i0) T.lerp(Tb, 1 - smoothstep(pR + cLen * 0.8, pR + cLen * 2.2, dist)).normalize();
    N.addScaledVector(T, -N.dot(T)).normalize();
    B.crossVectors(T, N);
    let r = limb.radiusAt(t);
    const ce = collar > 0 ? (dist <= pR ? smoothstep(0, pR, dist) : Math.exp(-(((dist - pR) / cLen) ** 2))) : 0;
    if (collar > 0) r *= (1 + collar * ce) * (pT ? Math.max(0.04, smoothstep(-off, pR * 0.85, dist)) : Math.max(0.03, Math.min(1, dist / (pR * 0.9))));
    if (tip && i === n - 1) r *= 0.04;                       // limbs end in a point, never an open cut
    const sw = limb.swayAt(t);
    const hy = ground === null ? 1e9 : P[i].y - ground;
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      let rr = r, ao = 1;
      if (flare > 0) {
        // buttress roots: uneven lobes that swell toward the ground
        const f = Math.exp(-Math.max(0, hy) / flareH);
        const lobe = 0.5 + 0.5 * Math.sin(a * flareLobes + seed + 0.7 * Math.sin(a * 2 + seed * 3));
        const lobe2 = 0.5 + 0.5 * Math.sin(a * (flareLobes + 3) - seed * 2);
        rr *= 1 + flare * f * (0.25 + 0.75 * Math.pow(lobe, 1.6) + 0.2 * lobe2) + 0.1 * flare * Math.exp(-Math.max(0, hy) / (flareH * 4));
        ao *= 1 - 0.3 * f * (1 - lobe);
      }
      if (lumps > 0) {
        const q = j === radial ? 0 : a; // keep the seam closed
        rr *= 1 + lumps * (perlin.noise(Math.cos(q) * 1.3 + seed, dist * 0.55, Math.sin(q) * 1.3) + 0.45 * perlin.noise(Math.cos(q) * 3.1, dist * 1.6 + seed, Math.sin(q) * 3.1));
      }
      if (knots) for (const k of knots) {
        let da = a - k.a; da = Math.atan2(Math.sin(da), Math.cos(da));
        const dd = ((dist - k.d) / (k.s * 1.2)) ** 2 + ((da * r) / k.s) ** 2;
        if (dd < 6) { const e = Math.exp(-dd); rr += k.s * 0.42 * (e - 0.55 * Math.exp(-dd * 7)); ao *= 1 - 0.3 * Math.exp(-dd * 5); }
      }
      if (collar > 0) ao *= 1 - 0.22 * ce;
      let ox = rr * (ca * N.x + sa * B.x), oy = rr * (ca * N.y + sa * B.y), oz = rr * (ca * N.z + sa * B.z);
      if (pT && ce > 0.01) { const k = (ox * pT.x + oy * pT.y + oz * pT.z) * 1.1 * Math.min(1, collar * 2) * ce; ox += pT.x * k; oy += pT.y * k; oz += pT.z * k; }
      pos.push(P[i].x + ox, P[i].y + oy, P[i].z + oz);
      uv.push((j / radial) * uRep, dist / barkTile);
      sway.push(sw); if (tintV) col.push(ao * tintV[0], ao * tintV[1], ao * tintV[2]); else col.push(ao, ao, ao);
    }
  }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < radial; j++) {
    const a = i * (radial + 1) + j, b = a + radial + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aSway', new THREE.Float32BufferAttribute(sway, 1));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.userData.at = CUR;
  g.computeVertexNormals();
  // close the shading seam
  const nr = g.attributes.normal;
  for (let i = 0; i < n; i++) {
    const a = i * (radial + 1), b = a + radial;
    const x = nr.getX(a) + nr.getX(b), y = nr.getY(a) + nr.getY(b), z = nr.getZ(a) + nr.getZ(b), l = Math.hypot(x, y, z) || 1;
    nr.setXYZ(a, x / l, y / l, z / l); nr.setXYZ(b, x / l, y / l, z / l);
  }
  return g;
}

// --- Growth ------------------------------------------------------------------------
// Sprout child limbs from a parent. Children alternate left/right in a (roughly horizontal) plane when
// `planar`, otherwise spiral with the golden angle. They bend toward the light and sag under their own weight.
function sprout(parent, spec, r) {
  const { count, t0 = 0.3, t1 = 0.95, angle = [45, 60], len, rRatio = 0.5, rTip = 0.004, up = 0, droop = 0, planar = true, wiggle = 0.1, segs = 4, flex = 0.02, twist = 0 } = spec;
  const out = [];
  const n = Math.max(1, Math.round(count * (0.8 + r() * 0.4)));
  let side = r() < 0.5 ? 1 : -1, az = r() * 6.28;
  const P = V(0, 0, 0), T = V(0, 0, 0), perp = V(0, 0, 0), d = V(0, 0, 0);
  for (let k = 0; k < n; k++) {
    const t = t0 + (t1 - t0) * (k + 0.5 + (r() - 0.5) * 0.6) / n;
    parent.path.at(t, P); parent.path.tangent(t, T);
    if (planar) {
      perp.crossVectors(T, UP);
      if (perp.lengthSq() < 0.02) perp.set(Math.cos(az), 0, Math.sin(az));
      perp.normalize().multiplyScalar(side);
      perp.applyAxisAngle(T, (r() - 0.5) * 0.7 + twist * side);
      side = -side;
    } else {
      az += 2.39996 + (r() - 0.5) * 0.6;
      _a.copy(Math.abs(T.y) < 0.95 ? UP : V(1, 0, 0));
      perp.crossVectors(T, _a).normalize().applyAxisAngle(T, az);
    }
    const ang = (angle[0] + (angle[1] - angle[0]) * r()) * Math.PI / 180;
    d.copy(T).multiplyScalar(Math.cos(ang)).addScaledVector(perp, Math.sin(ang)).normalize();
    const L = (typeof len === 'function' ? len(t, parent) : len) * (0.75 + r() * 0.5);
    if (L < 0.08) continue;
    const pts = [P.clone()];
    const step = L / segs;
    const cur = P.clone();
    for (let i = 1; i <= segs; i++) {
      const f = i / segs;
      d.y += up * step * (1 - 0.4 * f) - droop * step * f;
      d.x += (r() - 0.5) * wiggle; d.y += (r() - 0.5) * wiggle * 0.6; d.z += (r() - 0.5) * wiggle;
      d.normalize();
      cur.addScaledVector(d, step);
      pts.push(cur.clone());
    }
    const pr = parent.radiusAt(t);
    const r0 = Math.max(rTip * 1.5, Math.min(pr * rRatio, 0.006 + L * 0.02));
    const s0 = parent.swayAt(t);
    const child = new Limb(new Path(pts), r0, rTip, s0, s0 + flex * L * L, parent.level + 1);
    child.tp = t; child.pT = T.clone(); child.pR = pr;
    out.push(child);
  }
  return out;
}

// Basis for something lying in a twig's plane: Y along `dir`, Z as close to `nrm` as possible.
function basis(pos, dir, nrm, sx, sy, sz, out) {
  _b.copy(nrm).addScaledVector(dir, -nrm.dot(dir));
  if (_b.lengthSq() < 1e-4) _b.set(1, 0, 0).addScaledVector(dir, -dir.x);
  _b.normalize();
  _a.crossVectors(dir, _b);
  return out.makeBasis(_c.copy(_a).multiplyScalar(sx), _a.copy(dir).multiplyScalar(sy), _b.multiplyScalar(sz)).setPosition(pos);
}

// Real leaves along a twig: alternate and roughly in the twig's plane, but as untidy as the real thing:
// uneven spacing bunched toward the tip, missing leaves, every size, each rolled and pitched its own way.
function leafTwig(limb, leaves, r, tint, { spacing = 0.034, size = 0.1, from = 0.1, shade = 1 } = {}) {
  const n = Math.max(2, Math.floor(limb.path.L * (1 - from) / spacing));
  const P = V(0, 0, 0), T = V(0, 0, 0), side = V(0, 0, 0), dir = V(0, 0, 0), nrm = V(0, 0, 0);
  let s = r() < 0.5 ? 1 : -1;
  const twigHue = r(), twigV = 0.85 + r() * 0.3;
  for (let k = 0; k <= n; k++) {
    const last = k === n;
    const u = (k + (r() - 0.5) * 0.9) / n;
    const t = last ? 1 : from + (1 - from) * Math.pow(clamp(u, 0, 1), 0.72);
    s = -s;
    if (!last && r() < 0.3 - 0.27 * t) continue;            // gaps, mostly on the older wood
    limb.path.at(t, P); limb.path.tangent(t, T);
    side.crossVectors(T, UP);
    if (side.lengthSq() < 0.02) side.set(1, 0, 0);
    side.normalize().multiplyScalar(s);
    const ang = last ? 0.3 * (r() - 0.5) : (0.5 + r() * 0.85);
    dir.copy(T).multiplyScalar(Math.cos(ang)).addScaledVector(side, Math.sin(ang));
    dir.y += 0.12 - r() * 0.62;                            // most petioles sag, a few reach up
    dir.x += (r() - 0.5) * 0.3; dir.z += (r() - 0.5) * 0.3;
    dir.normalize();
    nrm.copy(UP).addScaledVector(side, (r() - 0.5) * 1.7).addScaledVector(T, (r() - 0.5) * 1.2);
    if (r() < 0.06) nrm.multiplyScalar(-1);                 // the odd leaf hangs twisted, pale side out
    nrm.normalize();
    const sc = size * (0.72 + 0.4 * Math.sin(Math.PI * Math.min(1, t * 1.1))) * (0.6 + r() * 0.8);
    basis(P, dir, nrm, sc * (0.85 + r() * 0.3), sc, sc, _m);
    const v = (0.72 + r() * 0.42) * twigV * shade, hue = twigHue * 0.6 + r() * 0.4;
    const variant = r() < 0.08 ? 3 : Math.floor(r() * 3);
    const yel = r() < 0.03 ? 1.35 : 1;
    leaves.add(_m, tint[0] * v * (0.86 + hue * 0.32) * yel, tint[1] * v * (0.96 + hue * 0.08), tint[2] * v * (0.7 + hue * 0.5), limb.swayAt(t), r(), variant);
  }
}

// Spray cards along a branch: alternate, lying in the branch's plane with some roll and sag.
function sprayBranch(limb, cards, r, tint, { spacing = 0.42, size = 0.8, from = 0.2, variants = 4, sag = 0.25, terminal = true, shade = 1 } = {}) {
  const n = Math.max(1, Math.floor(limb.path.L * (1 - from) / spacing));
  const P = V(0, 0, 0), T = V(0, 0, 0), side = V(0, 0, 0), dir = V(0, 0, 0), nrm = V(0, 0, 0);
  let s = r() < 0.5 ? 1 : -1;
  for (let k = 0; k <= n; k++) {
    const last = k === n;
    if (last && !terminal) break;
    const t = last ? 0.97 : from + (1 - from) * (k + 0.4 * r()) / n;
    limb.path.at(t, P); limb.path.tangent(t, T);
    side.crossVectors(T, UP);
    if (side.lengthSq() < 0.02) side.set(1, 0, 0);
    side.normalize().multiplyScalar(s); s = -s;
    const ang = last ? 0.2 * (r() - 0.5) : 0.7 + r() * 0.5;
    dir.copy(T).multiplyScalar(Math.cos(ang)).addScaledVector(side, Math.sin(ang));
    dir.y -= sag * (0.3 + r());
    dir.normalize();
    nrm.copy(UP).addScaledVector(side, (r() - 0.5) * 1.1).addScaledVector(T, (r() - 0.5) * 0.6).normalize();
    const sc = size * (0.8 + r() * 0.45);
    basis(P, dir, nrm, sc, sc, sc, _m);
    const v = (0.74 + r() * 0.4) * shade * (0.46 + 0.62 * t), hue = r();
    cards.add(_m, tint[0] * v * (0.92 + hue * 0.22), tint[1] * v, tint[2] * v * (0.8 + hue * 0.3), limb.swayAt(t), r(), Math.floor(r() * variants));
  }
}

// --- Bark ---------------------------------------------------------------------------
function barkMaterial(name, { tint = [1, 1, 1], desat = 0.3, moss = 1, lichen = 0.5, normal = 1.2, mossHeight = 1.6, fade = null } = {}) {
  const b = pbr(name);
  const mossTex = tex(A('forest_leaves_02_diff.jpg'));
  const mat = new THREE.MeshStandardMaterial({
    map: b.map, normalMap: b.normal, roughness: 0.9, color: new THREE.Color(...tint), vertexColors: true,
    normalScale: new THREE.Vector2(normal, normal), envMapIntensity: 0.8,
  });
  underwater(mat);
  chain(mat, 'bark' + name + moss + lichen + desat + mossHeight + fade, (s) => {
    Object.assign(s.uniforms, { tMossB: { value: mossTex }, tBakeB: G.tBake, uBakeB: G.uBake, uEyeB: G.uEye });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBN;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvBN = normalize(mat3(modelMatrix) * objectNormal);');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vBN; uniform sampler2D tMossB, tBakeB; uniform vec4 uBakeB; uniform vec3 uEyeB; float bMoss;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        ${fade ? `{
          // fine wood dissolves with distance instead of blinking out
          float fd = smoothstep(${fade[0].toFixed(1)}, ${fade[1].toFixed(1)}, distance(vUW, uEyeB));
          if (fd > fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 0.98 + 0.01) discard;
        }` : ''}
        {
          vec3 c = diffuseColor.rgb;
          float l = dot(c, vec3(0.3, 0.59, 0.11));
          c = mix(c, vec3(l), ${desat.toFixed(2)});
          vec3 N = normalize(vBN);
          float ang = atan(N.z, N.x);
          // stem-flow streaks and pale lichen blotches, as on old beech
          float streak = vnoise(vec2(ang * 2.0 + vUW.x, vUW.y * 0.35));
          c *= mix(0.72, 1.08, smoothstep(0.25, 0.7, streak));
          float li = vnoise(vec2(ang * 1.6, vUW.y * 1.3) + vUW.xz * 0.7) * 0.6 + vnoise(vec2(ang * 5.0, vUW.y * 4.0) + vUW.xz * 2.0) * 0.4;
          li = smoothstep(0.56, 0.7, li) * ${lichen.toFixed(2)};
          c = mix(c, vec3(0.40, 0.45, 0.36) * (0.5 + l * 1.4), li);
          // moss: thick at the base, creeping up the damp north side and along the tops of limbs
          float ground = texture2D(tBakeB, (vUW.xz - uBakeB.xy) * uBakeB.z).r;
          float hRel = vUW.y - max(ground, 0.0);
          float low = smoothstep(${mossHeight.toFixed(2)}, 0.05, hRel) * smoothstep(-0.35, 0.45, N.y);
          float northish = dot(normalize(N.xz + 1e-4), normalize(vec2(0.55, 0.83))) * 0.5 + 0.5;
          float top = smoothstep(0.15, 0.85, N.y);
          float mn = vnoise(vUW.xz * 3.0 + vUW.y * 2.0) * 0.6 + vnoise(vUW.xy * 9.0 + vUW.z * 7.0) * 0.4;
          float m = ${moss.toFixed(2)} * (low * (0.55 + 0.7 * northish) + top * 0.8 * smoothstep(14.0, 2.0, hRel) + 0.35 * northish * smoothstep(7.0, 1.0, hRel)) + (mn - 0.5) * 0.9 - (l - 0.35) * 0.5;
          bMoss = smoothstep(0.38, 0.62, m);
          vec3 mt = texture2D(tMossB, vec2(ang * 0.7 + vUW.x * 0.3, vUW.y * 0.8)).rgb;
          vec3 mc = mt * vec3(0.34, 0.6, 0.17) * (0.75 + 0.5 * mn);
          c = mix(c, mc, bMoss);
          c *= mix(0.7, 1.0, smoothstep(0.0, 0.3, hRel));         // dirt-dark where trunk meets soil
          diffuseColor.rgb = c;
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 1.0, bMoss);`);
  });
  dapple(mat);
  wind(mat, { mode: 'attr' });
  return mat;
}

function barkDepth() {
  const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  if (!TIER.staticShadows) wind(d, { mode: 'attr' });
  return d;
}

// --- Hero trees -----------------------------------------------------------------------
function addKnots(r, L, n, rad) {
  const k = [];
  for (let i = 0; i < n; i++) k.push({ d: 0.5 + r() * (L - 0.6), a: r() * 6.28, s: rad * (0.12 + r() * 0.16) });
  return k;
}

// Surface roots: snake outward from the flare, half buried, diving into the soil (or the river).
function roots(x, z, y0, r, geos, { count = 6, len = 2.2, rad = 0.11, seed = 0, heading = null, spread = 0.9, tintV = null }) {
  for (let i = 0; i < count; i++) {
    let a = heading === null ? seed + (i / count) * 6.283 + (r() - 0.5) * 0.5 : heading + ((i + 0.5) / count - 0.5) * 2 * spread + (r() - 0.5) * 0.3;
    const L = len * (0.55 + r() * 0.7), n = 7, pts = [];
    let px = x + Math.cos(a) * 0.1, pz = z + Math.sin(a) * 0.1;
    pts.push(V(px, y0 + 0.5, pz));
    for (let k = 1; k <= n; k++) {
      const f = k / n;
      a += (r() - 0.5) * 1.0;
      px += Math.cos(a) * L / n; pz += Math.sin(a) * L / n;
      const g = heightAt(px, pz);
      const rr = rad * (1 - 0.8 * f);
      pts.push(V(px, Math.max(g, -0.25) + rr * (0.85 - 2.0 * f * f) + (k === 1 ? 0.12 : 0) - 0.14 * f * f * f, pz));   // the far end dives into the soil
    }
    const limb = new Limb(smoothPath(pts, 6), rad * (0.8 + r() * 0.5), 0.012, 0, 0, 1);
    geos.push(tube(limb, { radial: heading === null ? 9 : 8, lumps: 0.07, seed: seed + i * 3.1, collar: 0.5, barkTile: 0.7, tintV }));
  }
}

function growHero(mains, r, out, tint, { branchCount = 14, twigDensity = 1 } = {}) {
  const cards = TIER.heroCards;      // phones: whole twig sprays on the branchlets instead of single leaves on twigs
  for (const main of mains) {
    const big = main.path.L > 4;
    const t0 = main.r0 > 0.15 ? 0.34 : 0.12;               // heavy leaders stay clean near the fork
    const l1 = big ? sprout(main, { count: branchCount * main.path.L / 7, t0, t1: 0.97, angle: [42, 68], len: (t, p) => Math.min(2.6, 0.5 + p.path.L * 0.32) * (1 - 0.45 * t), rRatio: 0.42, up: 0.12, droop: 0.1, planar: true, wiggle: 0.2, segs: 6, flex: 0.012, twist: 0.5 }, r) : [];
    const tail = new Limb(new Path(main.path.p.slice(-3)), main.radiusAt(0.9), 0.004, main.swayAt(0.9), main.s1, main.level + 1);
    tail.tp = 1; tail.isTail = true;
    l1.push(tail);
    if (!big) { main.tp = 0.7; l1.push(main); }
    for (const b1 of l1) {
      if (b1 !== main && !b1.isTail) out.geos.push(tube(b1, { radial: 6, minRadial: 5, collar: 0.45, barkTile: 0.6 }));
      const outer1 = 0.72 + 0.3 * (b1.tp ?? 0.7);
      const l2 = sprout(b1, { count: Math.max(2, b1.path.L * 5.6 * (cards ? 0.6 : 1)), t0: 0.18, t1: 0.96, angle: [38, 62], len: (t, p) => Math.min(1.0, 0.25 + p.path.L * 0.38) * (1 - 0.4 * t), rRatio: 0.5, rTip: 0.003, up: 0.05, droop: 0.22, planar: true, wiggle: 0.2, segs: 4, flex: 0.02 }, r);
      const t2 = new Limb(new Path(b1.path.p.slice(-2)), b1.radiusAt(0.85), 0.003, b1.swayAt(0.85), b1.s1, b1.level + 1);
      t2.tp = 1; l2.push(t2);
      for (const b2 of l2) {
        // leaves deep inside the crown sit in the shade of the shell
        const shade = outer1 * (0.48 + 0.58 * b2.tp);
        out.twigs.push(tube(b2, { radial: 3, barkTile: 0.5, stride: TIER.fineStride }));
        if (cards) { sprayBranch(b2, out.sprays, r, tint, { spacing: 0.22, size: 0.5, from: 0.08, sag: 0.3, shade }); continue; }
        const l3 = sprout(b2, { count: Math.max(1, b2.path.L * 8.5 * twigDensity), t0: 0.15, t1: 0.92, angle: [30, 62], len: (t, p) => Math.min(0.5, 0.16 + p.path.L * 0.45), rRatio: 0.6, rTip: 0.002, droop: 0.35, planar: true, wiggle: 0.18, segs: 3, flex: 0.03 }, r);
        for (const tw of l3) { out.twigs.push(tube(tw, { radial: 3, barkTile: 0.5, stride: 2 })); leafTwig(tw, out.leaves, r, tint, { shade: shade * (0.85 + 0.2 * tw.tp) }); }
        leafTwig(b2, out.leaves, r, tint, { from: 0.45, shade });
      }
    }
  }
}

// A hand-placed limb: find where on the parent it starts, and take the parent's direction and girth there.
function union(limb, parent) {
  const p0 = limb.path.p[0], P = parent.path.p;
  let best = 0, bd = 1e9;
  for (let i = 0; i < P.length; i++) { const d = P[i].distanceToSquared(p0); if (d < bd) { bd = d; best = i; } }
  limb.pT = parent.path.tan[best].clone();
  limb.pR = Math.max(parent.radiusAt(parent.path.cum[best] / parent.path.L), limb.r0 * 1.1);
}

// Limbs are never smooth arcs: jog the control points so they kink where old side branches were shed.
function kinked(pts, r, amt = 0.1) {
  return pts.map((p, i) => {
    if (i === 0 || i === pts.length - 1) return p;
    const seg = p.distanceTo(pts[i - 1]) * amt;
    return V(p.x + (r() - 0.5) * 2 * seg, p.y + (r() - 0.5) * 1.4 * seg, p.z + (r() - 0.5) * 2 * seg);
  });
}

function heroLeft(out, r) {
  const { x, z } = HERO_TREES.left;
  const y0 = heightAt(x, z);
  const P = (dx, dy, dz) => V(x + dx, y0 + dy, z + dz);
  // The trunk sweeps straight into the leading limb; two more leaders split off at the fork.
  const trunkPath = smoothPath([P(0, -2.6, 0), P(0, -0.7, 0), P(0.02, 0.5, -0.02), P(0.08, 1.5, -0.08), P(0.2, 2.5, -0.22), P(0.12, 3.7, -0.62), P(-0.25, 5.2, -1.2), P(-0.85, 7.2, -1.7), P(-1.15, 9.6, -2.3), P(-0.9, 12.4, -2.9), P(-1.4, 15.4, -3.3)], TIER.name === 'mobile' ? 4.5 : 7);
  const trunk = new Limb(trunkPath, 0.37, 0.04, 0, 0.5, 0);
  trunk.radiusAt = (t) => { const d = Math.max(0, t * trunkPath.L - 1.9); return d < 3.2 ? lerp(0.37, 0.3, d / 3.2) : lerp(0.25, 0.04, Math.pow((d - 3.2) / (trunkPath.L - 5.1), 0.8)) + 0.05 * Math.exp(-(d - 3.2) * 1.5); };
  trunk.swayAt = (t) => 0.5 * Math.pow(Math.max(0, t - 0.12), 2);
  out.geos.push(tube(trunk, { radial: 30, flare: 1.15, flareLobes: 5, flareH: 0.42, seed: 1.3, lumps: 0.07, knots: addKnots(r, 6, 9, 0.36).map((k) => ({ ...k, d: k.d + 1.9 })), barkTile: 1.5, ground: y0 }));
  roots(x, z, y0, r, out.geos, { count: 7, len: 2.4, rad: 0.12, seed: 0.4 });
  roots(x, z, y0, r, out.geos, { count: 2, len: 5.6, rad: 0.085, seed: 7.7, heading: 0.31, spread: 0.3 });   // across the trail
  const leader = (pts, r0, r1, s1) => new Limb(smoothPath(kinked(pts, r, r0 > 0.15 ? 0.05 : 0.16), 6), r0, r1, 0.004, s1, 1);
  const mains = [
    // arches right, across the path and the top of the frame
    leader([P(0.16, 2.15, -0.16), P(0.72, 3.15, -0.12), P(1.6, 4.15, 0.08), P(2.75, 4.95, 0.2), P(4.05, 5.55, 0.02), P(5.4, 6.3, -0.4), P(6.7, 7.5, -0.9)], 0.24, 0.035, 0.55),
    // back-left leader
    leader([P(0.06, 1.95, -0.02), P(-0.55, 2.95, 0.28), P(-1.45, 3.95, 0.66), P(-2.6, 4.75, 0.9), P(-3.8, 5.8, 1.0), P(-5.0, 7.3, 0.8)], 0.21, 0.035, 0.5),
    // long low limb reaching out over the water
    leader([P(0.14, 3.3, -0.5), P(0.32, 3.75, -1.3), P(0.62, 3.95, -2.5), P(0.82, 3.9, -3.9), P(1.25, 4.3, -5.4)], 0.11, 0.02, 0.4),
    // a thin low branch drooping toward the viewer
    leader([P(1.25, 3.82, 0.0), P(1.75, 3.7, 0.75), P(2.2, 3.35, 1.6), P(2.5, 3.05, 2.5)], 0.055, 0.008, 0.3),
    leader([P(-0.7, 6.6, -1.6), P(-1.8, 7.4, -1.1), P(-3.0, 8.3, -0.9), P(-4.1, 9.6, -1.0)], 0.1, 0.02, 0.5),
    leader([P(-1.05, 8.8, -2.1), P(-0.2, 9.9, -2.9), P(0.9, 10.8, -3.6), P(2.0, 12.1, -4.0)], 0.09, 0.02, 0.5),
    leader([P(-1.0, 11.0, -2.6), P(-2.0, 12.0, -3.2), P(-3.0, 13.4, -3.4)], 0.07, 0.015, 0.5),
  ];
  mains.forEach((m) => union(m, trunk));
  mains.forEach((m, i) => out.geos.push(tube(m, { radial: i < 2 ? 18 : 10, minRadial: 6, collar: i < 2 ? 0.3 : 0.5, lumps: 0.05, seed: i * 2.1, knots: i < 2 ? addKnots(r, 4, 4, m.r0) : null, barkTile: i < 2 ? 1.5 : 0.75 })));
  const top = new Limb(new Path(trunkPath.p.filter((_, i) => trunkPath.cum[i] > 7.4)), 0.17, 0.04, 0.03, 0.5, 1);
  growHero([...mains, top], r, out, [1.0, 1.0, 0.9], { twigDensity: out.twigDensity });
}

function heroRight(out, r) {
  const { x, z } = HERO_TREES.right;
  const y0 = heightAt(x, z);
  const P = (dx, dy, dz) => V(x + dx, y0 + dy, z + dz);
  const trunkPath = smoothPath([P(0.05, -2.6, 0.03), P(0.05, -0.8, 0.03), P(0, 0.6, 0), P(-0.06, 2.2, -0.05), P(-0.2, 4.5, -0.16), P(-0.42, 7.5, -0.3), P(-0.6, 11, -0.42), P(-0.66, 15, -0.5), P(-0.55, 19, -0.6), P(-0.7, 23, -0.7)], TIER.name === 'mobile' ? 4 : 6);
  const trunk = new Limb(trunkPath, 0.31, 0.05, 0, 0.9, 0);
  trunk.swayAt = (t) => 0.9 * Math.pow(Math.max(0, t - 0.1), 2.2);
  out.geos.push(tube(trunk, { radial: 26, flare: 1.5, flareLobes: 4, flareH: 0.55, seed: 4.1, lumps: 0.06, knots: addKnots(r, 9, 10, 0.3).map((k) => ({ ...k, d: k.d + 1.8 })), barkTile: 1.5, ground: y0 }));
  roots(x, z, y0, r, out.rootGeos, { count: 8, len: 2.9, rad: 0.13, seed: 2.2, tintV: [0.6, 0.57, 0.52] });
  roots(x, z, y0, r, out.geos, { count: 2, len: 5.8, rad: 0.08, seed: 5.1, heading: 2.48, spread: 0.3 });
  const leader = (pts, r0, r1, s1) => new Limb(smoothPath(kinked(pts, r, r0 > 0.15 ? 0.05 : 0.16), 6), r0, r1, 0.004, s1, 1);
  const mains = [
    // low branches sweeping out over the pool
    leader([P(-0.08, 2.9, -0.06), P(-0.7, 3.4, -0.3), P(-1.6, 3.6, -0.75), P(-2.7, 3.45, -1.2), P(-3.8, 3.6, -1.5)], 0.075, 0.012, 0.4),
    leader([P(-0.18, 4.3, -0.15), P(-0.5, 4.9, -1.0), P(-0.9, 5.2, -2.2), P(-1.2, 5.1, -3.4), P(-1.3, 5.5, -4.5)], 0.085, 0.012, 0.45),
    leader([P(-0.25, 5.4, -0.2), P(0.4, 6.0, 0.5), P(1.2, 6.4, 1.3), P(1.9, 6.5, 2.3)], 0.07, 0.012, 0.4),
    leader([P(-0.3, 6.2, -0.24), P(-1.2, 7.0, 0.3), P(-2.4, 7.5, 0.9), P(-3.6, 7.6, 1.6), P(-4.6, 8.1, 2.2)], 0.09, 0.012, 0.5),
  ];
  // scaffold limbs of the crown, spiralling up the trunk
  let az = 0.6;
  for (let h = 8.2; h < 22; h += 1.15 + r() * 0.5) {
    az += 2.4 + (r() - 0.5) * 0.5;
    const t = h / 24, len = lerp(6.2, 2.4, smoothstep(0.35, 0.95, t)) * (0.8 + r() * 0.4);
    const base = trunkPath.at((h + 1.8) / trunkPath.L * 1.02 + 0.03);
    const dir = V(Math.cos(az), 0.45 + t * 0.6, Math.sin(az)).normalize();
    const pts = [base.clone()], cur = base.clone();
    for (let i = 1; i <= 5; i++) { dir.y += 0.07 - 0.02 * i; dir.x += (r() - 0.5) * 0.3; dir.z += (r() - 0.5) * 0.3; dir.normalize(); cur.addScaledVector(dir, len / 5); pts.push(cur.clone()); }
    mains.push(leader(pts, lerp(0.12, 0.05, t), 0.012, 0.3 + t * 0.4));
  }
  mains.forEach((m) => union(m, trunk));
  mains.forEach((m, i) => out.geos.push(tube(m, { radial: 10, minRadial: 6, collar: 0.5, lumps: 0.04, seed: i, barkTile: 0.75 })));
  growHero(mains, r, out, [0.8, 0.9, 0.85], { branchCount: 12, twigDensity: out.twigDensity });
}

// --- Forest ---------------------------------------------------------------------------
// One crown axis (a trunk or a co-dominant leader) carrying scaffold limbs that spiral up it.
function crown(axis, r, out, { t0, nL, lenBase, far, mid, tint, tintV, H }) {
  let az = r() * 6.28;
  for (let k = 0; k < nL; k++) {
    const f = (k + r() * 0.6) / nL;
    const t = lerp(t0, 0.97, Math.pow(f, 0.9));
    az += 2.39996 + (r() - 0.5) * 0.9;
    const base = axis.path.at(t);
    const len = lerp(lenBase, lenBase * 0.32, smoothstep(0.15, 1, f)) * (0.6 + r() * 0.8);
    const dir = V(Math.cos(az), 0.25 + f * 0.8 + (r() - 0.5) * 0.3, Math.sin(az)).normalize();
    const pts = [base.clone()], cur = base.clone(), segs = far ? 3 : 5;
    for (let i = 1; i <= segs; i++) { dir.y += 0.09 - 0.03 * i * (5 / segs); dir.x += (r() - 0.5) * 0.3; dir.z += (r() - 0.5) * 0.3; dir.normalize(); cur.addScaledVector(dir, len / segs); pts.push(cur.clone()); }
    const s0 = axis.swayAt(t);
    const limb = new Limb(new Path(pts), Math.min(axis.radiusAt(t) * 0.55, 0.014 + len * 0.016), 0.012, s0, s0 + 0.35, 1);
    limb.pT = axis.path.tangent(t); limb.pR = axis.radiusAt(t);
    out.geos.push(tube(limb, { radial: far ? 3 : 6, minRadial: far ? 3 : mid ? 4 : 5, collar: far || mid ? 0 : 0.5, barkTile: 0.8, tintV }));
    const shade = lerp(0.66, 1.05, f);                      // lower crown sits in the shade of the upper
    if (far) { sprayBranch(limb, out.boughs, r, tint, { spacing: 0.8, size: 2.7, from: 0.2, variants: 2, sag: 0.2, shade }); continue; }
    const branches = sprout(limb, { count: (mid ? 5 : 8.5) * len / 5.5, t0: 0.2, t1: 0.95, angle: [40, 65], len: (tt) => (0.9 + len * 0.26) * (1 - 0.4 * tt), rRatio: 0.45, rTip: 0.006, up: 0.04, droop: 0.12, planar: true, wiggle: 0.2, segs: 3, flex: 0.02, twist: 0.4 }, r);
    for (const b of branches) {
      out.small.push(tube(b, { radial: 3, barkTile: 0.6, tintV, stride: TIER.fineStride }));
      if (mid) sprayBranch(b, out.boughs, r, tint, { spacing: 0.9, size: 1.9, from: 0.2, variants: 2, shade });
      else sprayBranch(b, out.sprays, r, tint, { spacing: 0.3, size: 0.85, from: 0.12, shade });
    }
    if (!mid) sprayBranch(limb, out.sprays, r, tint, { spacing: 0.4, size: 0.9, from: 0.5, shade });
    if (k % 2 === 0) sprayBranch(limb, out.boughs, r, tint, { spacing: 1.5, size: 2.3, from: 0.3, variants: 2, terminal: false, shade: shade * 0.8 });
  }
}

// Forest trees come in several characters: tall clean-boled beeches, heavy old trees that fork into
// co-dominant leaders, slender leaning poles with low crowns, and the occasional dead snag.
function forestTree(x, z, r, out, kind, force = null, special = false) {
  CUR = { x, z };
  const y0 = heightAt(x, z);
  const far = kind === 'far', mid = kind === 'mid';
  const k = r();
  const type = force ? force : far ? (k < 0.08 ? 'snag' : k < 0.3 ? 'old' : k < 0.5 ? 'young' : 'beech') : k < 0.08 ? 'snag' : k < 0.22 ? 'old' : k < 0.36 ? 'young' : 'beech';
  let H = 21 + r() * 9, R = 0.15 + Math.pow(r(), 3) * 0.42;        // many slim stems, few stout ones
  if (type === 'old') { H = 25 + r() * 8; R = 0.4 + r() * r() * 0.22; }
  if (type === 'young') { H = 10 + r() * 7; R = 0.07 + H * 0.006 + r() * 0.03; }
  if (type === 'snag') { H = special ? 6.6 + r() * 1.0 : 7 + r() * 9; R = special ? 0.3 : 0.2 + r() * 0.2; }
  // Trees on the bank lean out over the water toward the light; everything else leans a few degrees its own way.
  const rv = river(x, z);
  const e = Math.abs(rv.d) - rv.w;
  const toward = -Math.sign(rv.d) * smoothstep(9, 1.5, e) * (0.05 + r() * 0.13) * (special && type !== 'snag' ? 0.25 : 1);
  const la = r() * 6.283, lm = (type === 'young' ? 0.06 + r() * 0.16 : 0.02 + r() * 0.1) * (far ? 1.7 : 1);
  const lx = -rv.tz * toward + Math.cos(la) * lm, lz = rv.tx * toward + Math.sin(la) * lm;
  const ctrl = [];
  const bend = (r() - 0.5) * (type === 'young' ? 2.2 : 1.9), ba = r() * 6.28, bend2 = (r() - 0.5) * (type === 'snag' ? 0.2 : 0.6), bb = r() * 6.28;
  for (let i = 0; i <= 6; i++) {
    const f = i / 6, h = f * H;
    const sb = Math.sin(f * Math.PI) * bend * (type === 'snag' ? 0.3 : 1), sc2 = Math.sin(f * Math.PI * 2.3) * bend2 * f;
    const j = i > 0 ? 0.36 : 0;
    ctrl.push(V(x + lx * h * (0.6 + f) + Math.cos(ba) * sb + Math.cos(bb) * sc2 + (r() - 0.5) * j, y0 + (i ? h - 0.6 : -2.2), z + lz * h * (0.6 + f) + Math.sin(ba) * sb + Math.sin(bb) * sc2 + (r() - 0.5) * j));
  }
  const path = smoothTrunk(ctrl, far ? 0.4 : 1.3 * (0.4 + 0.6 * TIER.woodDetail) * 0.8, 2.2);
  const trunk = new Limb(path, R, R * 0.16, 0, 1.0, 0);
  const snag = type === 'snag';
  // a snag keeps its girth and ends in a splintered break
  trunk.radiusAt = (t) => (snag ? R * (1 - 0.3 * t) * (1 - 0.8 * smoothstep(0.9, 1.0, t)) : R * (1 - 0.84 * Math.pow(t, 1.25)));
  trunk.swayAt = (t) => (snag ? 0 : (type === 'young' ? 1.4 : 1.0) * Math.pow(Math.max(0, t - 0.1), 2.3));
  // every trunk its own shade of grey: some weathered pale, some dark and wet-looking, a few green with algae
  const bv = snag ? (special ? 1.12 : 0.9) : 0.72 + r() * 0.4, bh = r();
  const tintV = [bv * (0.96 + bh * 0.08), bv * (0.98 + (1 - bh) * 0.06), bv * (0.9 + bh * 0.1)];
  (snag ? out.snags : out.geos).push(tube(trunk, { radial: far ? 7 : type === 'young' ? 9 : 14, flare: far ? 0.8 : type === 'old' ? 1.6 : 1.15, flareLobes: 4 + Math.floor(r() * 3), flareH: 0.45 + R * 0.9, seed: r() * 10, lumps: far ? 0 : snag ? 0.2 : 0.06, knots: far || type === 'young' ? null : addKnots(r, Math.min(8, H * 0.4), 5, R), barkTile: 1.3, ground: y0, tintV }));
  out.contacts.push({ x, z, r: R * 2.6, dark: 0.5, moss: 0.6 });
  // roots exposed where the bank has been washed out from under the tree
  if (!far && e < 3.4 && type !== 'young') {
    const heading = Math.atan2(rv.tx * -Math.sign(rv.d), -rv.tz * -Math.sign(rv.d));
    roots(x, z, y0, r, out.roots, { count: 2 + Math.floor(r() * 2), len: e + 1.6, rad: 0.06 + R * 0.2, seed: r() * 9, heading, spread: 0.6, tintV: [0.62, 0.58, 0.52] });
  }
  if (snag) {
    // broken stubs and one or two dead limbs
    const stubs = sprout(trunk, { count: special ? 9 : 7, t0: 0.3, t1: 0.98, angle: [50, 85], len: () => (special ? 1.0 : 0.5) + r() * (special ? 2.4 : 1.6), rRatio: 0.4, rTip: 0.02, planar: false, wiggle: 0.3, segs: 3, droop: 0.15 }, r);
    for (const b of stubs) out.snags.push(tube(b, { radial: 5, collar: 0.5, barkTile: 0.7, tintV }));
    return;
  }
  // species and site: most crowns mid-green, some deep blue-green, some olive, some yellow-green, a few much darker (alder)
  const ph = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1, pv = 0.86 + 0.22 * (Math.abs(Math.sin(x * 39.3 + z * 11.1) * 9631.7) % 1);
  const pal = ph < 0.16 ? [0.5, 0.7, 0.56] : ph < 0.36 ? [0.66, 0.86, 0.78] : ph < 0.54 ? [0.98, 0.92, 0.5] : ph < 0.7 ? [1.06, 1.02, 0.56] : [0.86, 0.96, 0.74];
  const tint = [(0.86 + r() * 0.3) * pal[0] * pv, (0.94 + r() * 0.14) * pal[1] * pv, (0.72 + r() * 0.4) * pal[2] * pv];
  // a second, darker species with feathery compound leaves, about a quarter of the stand
  const sp2 = !far && ph < 0.26;
  if (sp2) { tint[0] = 0.68 * pv; tint[1] = 0.76 * pv; tint[2] = 0.7 * pv; }
  { const c = path.at(0.78); out.crowns.push({ x: c.x, z: c.z, r: Math.max(3, (type === 'young' ? 4.4 * 0.9 : type === 'old' ? 8.5 * H / 26 : 7.0 * H / 26) * 0.95) }); }
  const crown0 = type === 'young' ? 0.25 + r() * 0.2 : type === 'old' ? 0.3 + r() * 0.12 : 0.34 + r() * 0.26;
  const lenBase = (type === 'young' ? 4.4 : type === 'old' ? 8.5 : 7.0) * (H / 26) * (type === 'young' ? 26 / H * 0.9 : 1);
  const nL = far ? 10 : type === 'young' ? 13 + Math.floor(r() * 4) : 13 + Math.floor(r() * 5);
  const o = { far, mid, tint, tintV, H };
  if (sp2) out = { ...out, sprays: out.sprays2, boughs: out.boughs2 };
  else if (far && out.boughsFar) out = { ...out, boughs: out.boughsFar };
  if (type === 'old' && !far) {
    // co-dominant leaders split off low in the crown and carry their own limbs
    const nLead = 1 + Math.floor(r() * 2);
    const leaders = sprout(trunk, { count: nLead, t0: crown0 - 0.02, t1: crown0 + 0.12, angle: [18, 32], len: () => H * (0.42 + r() * 0.12), rRatio: 0.8, rTip: 0.03, up: 0.1, planar: false, wiggle: 0.12, segs: 6, flex: 0.004 }, r);
    for (const l of leaders) {
      l.r0 = trunk.radiusAt(l.tp) * 0.72;
      out.geos.push(tube(l, { radial: 10, minRadial: 6, collar: 0.3, lumps: 0.05, barkTile: 1.3, tintV }));
      crown(l, r, out, { ...o, t0: 0.3, nL: 8, lenBase: lenBase * 0.75 });
    }
    crown(trunk, r, out, { ...o, t0: crown0 + 0.12, nL: nL - 3, lenBase });
  } else crown(trunk, r, out, { ...o, t0: crown0, nL, lenBase });
}

// Understory beech saplings: thin whippy stems with flat layered sprays, the bright mid-level green.
// Near the places people stand, understory plants get real leaves on real twigs instead of spray cards.
function leafyBranch(b, r, out, tint, shade) {
  const tw = sprout(b, { count: Math.max(2, b.path.L * 7), t0: 0.12, t1: 0.95, angle: [32, 62], len: (t, p) => Math.min(0.34, 0.12 + p.path.L * 0.3), rRatio: 0.6, rTip: 0.002, droop: 0.3, planar: true, wiggle: 0.18, segs: 3, flex: 0.04 }, r);
  for (const t of tw) { out.small.push(tube(t, { radial: 3, barkTile: 0.4 })); leafTwig(t, out.leaves, r, tint, { size: 0.074, shade }); }
  leafTwig(b, out.leaves, r, tint, { from: 0.4, size: 0.074, shade });
}
const nearViewer = (x, z) => Math.hypot(x - 0.3, z - 6.5) < 14 || Math.hypot(x - 0.8, z + 1.5) < 13 || Math.hypot(x + 5.4, z + 6.4) < 9;

function sapling(x, z, r, out) {
  CUR = { x, z };
  const y0 = heightAt(x, z);
  const H = 0.9 + r() * r() * 5.2, R = 0.012 + H * 0.007;
  const lean = r() * 6.28, la = 0.1 + r() * 0.25;
  const ctrl = [];
  for (let i = 0; i <= 4; i++) { const f = i / 4; ctrl.push(V(x + Math.cos(lean) * la * H * f * f + (i ? (r() - 0.5) * 0.12 : 0), y0 - 0.1 + H * f, z + Math.sin(lean) * la * H * f * f + (i ? (r() - 0.5) * 0.12 : 0))); }
  const stem = new Limb(smoothPath(ctrl, 3), R, 0.004, 0, 0.12 * H * 0.4, 0);
  out.stems.push(tube(stem, { radial: 5, minRadial: 4, barkTile: 0.4 }));
  const dk = 0.6 + r() * 0.3;
  const tint = [(0.9 + r() * 0.2) * dk, (0.98 + r() * 0.1) * dk, (0.72 + r() * 0.25) * dk];
  const real = out.realNear && nearViewer(x, z);
  const br = sprout(stem, { count: 5 + H * 3.4, t0: 0.2, t1: 0.97, angle: [50, 80], len: (t) => (0.4 + H * 0.2) * (1 - 0.55 * t), rRatio: 0.5, rTip: 0.003, up: 0.02, droop: 0.1, planar: false, wiggle: 0.16, segs: 3, flex: 0.05 }, r);
  for (const b of br) {
    out.small.push(tube(b, { radial: 3, barkTile: 0.4, stride: TIER.fineStride }));
    if (real) leafyBranch(b, r, out, tint, 0.8 + 0.25 * b.tp);
    else sprayBranch(b, out.sprays, r, tint, { spacing: 0.17, size: 0.5, from: 0.1, sag: 0.15, shade: 0.9 });
  }
  if (real) leafTwig(stem, out.leaves, r, tint, { from: 0.6, size: 0.074 });
  else sprayBranch(stem, out.sprays, r, tint, { spacing: 0.22, size: 0.5, from: 0.55, shade: 0.95 });
}

// Understory shrubs: several arching stems from one stool, densely leafed, 2-4 m tall.
function shrub(x, z, r, out) {
  CUR = { x, z };
  const y0 = heightAt(x, z);
  const n = 4 + Math.floor(r() * 5);
  const tint = [0.8 + r() * 0.2, 0.92 + r() * 0.12, 0.62 + r() * 0.25];
  out.contacts.push({ x, z, r: 0.5, dark: 0.45, moss: 0.3 });
  const real = out.realNear && nearViewer(x, z);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.283 + r(), H = 1.6 + r() * 2.4, out0 = 0.5 + r() * 1.1;
    const ctrl = [];
    for (let q = 0; q <= 4; q++) { const f = q / 4; ctrl.push(V(x + Math.cos(a) * (0.08 + out0 * f * f * 1.4) + (q ? (r() - 0.5) * 0.15 : 0), y0 - 0.08 + H * (f - 0.22 * f * f), z + Math.sin(a) * (0.08 + out0 * f * f * 1.4) + (q ? (r() - 0.5) * 0.15 : 0))); }
    const stem = new Limb(smoothPath(ctrl, 3), 0.014 + H * 0.005, 0.004, 0, 0.1 * H, 0);
    out.stems.push(tube(stem, { radial: 4, minRadial: 4, barkTile: 0.4 }));
    const br = sprout(stem, { count: 5 + H * 3, t0: 0.22, t1: 0.97, angle: [45, 75], len: (t) => (0.35 + H * 0.16) * (1 - 0.5 * t), rRatio: 0.5, rTip: 0.003, droop: 0.12, planar: false, wiggle: 0.18, segs: 3, flex: 0.05 }, r);
    for (const b of br) {
      out.small.push(tube(b, { radial: 3, barkTile: 0.4, stride: TIER.fineStride }));
      if (real) leafyBranch(b, r, out, tint, 0.7 + 0.3 * b.tp);
      else sprayBranch(b, out.sprays, r, tint, { spacing: 0.15, size: 0.44, from: 0.1, sag: 0.2, shade: 0.72 + 0.3 * b.tp });
    }
    if (real) leafTwig(stem, out.leaves, r, tint, { from: 0.55, size: 0.074 });
    else sprayBranch(stem, out.sprays, r, tint, { spacing: 0.2, size: 0.46, from: 0.5, shade: 0.95 });
  }
}

const seedOf = (x, z) => (Math.floor((x * 73.13 + z * 191.7 + 1000) * 1000) >>> 0) || 1;

export function createTrees() {
  const hi = TIER.name === 'high';
  const r = rng(1234);
  // Weaker tiers lose whole twigs (with their leaves) rather than random leaves, so no leaf ever hangs in the air.
  const twigDensity = TIER.twigDensity;
  // Both species share one spray atlas and one bough atlas (species 2 in the right half), so a chunk is one batch.
  const spraysI = new Instances(), boughsI = new Instances(), leavesI = new Instances(), heroSpraysI = new Instances();
  const remap = (inst, f) => ({ add: (m, cr, cg, cb, sw, ph, v) => inst.add(m, cr, cg, cb, sw, ph, f(v)), get count() { return inst.count; } });
  const mkHero = () => { const raw = new Instances(); return { geos: [], twigs: [], raw, leaves: thinned(raw, TIER.heroLeaves), twigDensity, rootGeos: [], sprays: remap(heroSpraysI, (v) => (v >> 1) * 4 + (v & 1)) }; };
  const heroL = mkHero(), heroR = mkHero();
  CUR = null;
  heroLeft(heroL, r);
  heroRight(heroR, r);

  const mkForest = (sprays, boughs, leaves) => ({
    geos: [], small: [], stems: [], snags: [], roots: [], contacts: [], crowns: [], realNear: TIER.realUnderstory,
    sprays: remap(sprays, (v) => (v >> 1) * 4 + (v & 1)), sprays2: remap(sprays, (v) => (v >> 1) * 4 + (v & 1) + 2),
    boughs: remap(boughs, (v) => v), boughs2: remap(boughs, (v) => v + 2), leaves: thinned(leaves, Math.min(1, TIER.heroLeaves * 1.3)),
  });
  const forest = mkForest(spraysI, boughsI, leavesI);
  // The forest is planted from a locked list (src/layout.js) and every plant grows from its own seed, so moving,
  // removing or adding one tree changes nothing else.
  const hash = (x, z) => Math.abs(Math.sin(x * 51.7 + z * 13.3) * 9973.1) % 1;
  const keep = (x, z, frac) => hi || hash(x, z) < frac;
  const moved = (x, z) => {
    for (const e of EDITS) if (Math.hypot(x - e.at[0], z - e.at[1]) < 0.06) return e;
    return null;
  };
  const nearK = TIER.name === 'mobile' ? 0.4 : 0.56;
  let nNear = 0, nFar = 0, nSap = 0, nShrub = 0;
  const farList = [];
  for (let [x, z, kind, type, special] of LAYOUT.t) {
    const e = moved(x, z);
    if (e) { if (e.remove) continue; if (e.to) { x = e.to[0]; z = e.to[1]; } if (e.type) type = e.type; }
    if (kind === 'far') {
      // beyond ~150 m the fog has swallowed everything
      if (Math.hypot(x, z) > 150 || hash(x + 7, z) > TIER.farTrees) continue;
      farList.push([x, z, type]); nFar++;
      continue;
    }
    if (!keep(x, z, nearK) && !special) continue;
    if (kind === 'near' && Math.hypot(x + 1, z + 3) > TIER.sprayRadius) kind = 'mid';
    nNear++;
    forestTree(x, z, rng(seedOf(x, z)), forest, kind, type, !!special);
  }
  for (const a of ADDS) { nNear++; forestTree(a[0], a[1], rng(seedOf(a[0], a[1])), forest, Math.hypot(a[0] + 1, a[1] + 3) > TIER.sprayRadius ? 'mid' : a[2], a[3]); }
  for (const s of SNAGS) forestTree(s[0], s[1], rng(seedOf(s[0], s[1])), forest, 'near', 'snag', true);
  for (const [x, z] of LAYOUT.s) {
    const e = moved(x, z);
    if ((e && e.remove) || !keep(x, z, TIER.name === 'mobile' ? 0.3 : 0.47)) continue;
    nSap++; sapling(x, z, rng(seedOf(x, z)), forest);
  }
  for (const [x, z] of LAYOUT.b) {
    const e = moved(x, z);
    if ((e && e.remove) || !keep(x, z, TIER.name === 'mobile' ? 0.22 : 0.34)) continue;
    nShrub++; shrub(x, z, rng(seedOf(x, z)), forest);
  }
  CUR = null;

  const barkHero = barkMaterial('japanese_hackberry_bark', { tint: [1.5, 1.5, 1.38], desat: 0.5, moss: 0.85, lichen: 0.6, normal: 1.7, mossHeight: 1.3 });
  const barkForest = barkMaterial('japanese_hackberry_bark', { tint: [1.12, 1.12, 1.04], desat: 0.5, moss: 0.9, lichen: 0.4, normal: 1.4, mossHeight: 1.4 });
  const depth = barkDepth();

  const group = new THREE.Group();
  // Wood is merged per forest cell (or into one mesh for the hero trees) and each cell is culled and LOD-managed on its own.
  const addWood = (target, geos, mat, lod, cell = 0, scaleCell = true) => {
    if (!geos.length) return;
    const cells = new Map();
    for (const g of geos) {
      const at = g.userData.at;
      const cs = cell * (scaleCell ? TIER.cellScale : 1);
      const k = cell && at ? Math.floor(at.x / cs) + ',' + Math.floor(at.z / cs) : 'all';
      let a = cells.get(k); if (!a) cells.set(k, (a = []));
      a.push(g);
    }
    for (const list of cells.values()) {
      const merged = mergeGeometries(list);
      for (const g of list) g.dispose();
      merged.computeBoundingSphere();
      merged.boundingSphere.radius += 1.5;                    // room for wind sway
      const m = new THREE.Mesh(merged, mat);
      m.receiveShadow = true; m.customDepthMaterial = depth;
      registerMesh(m, lod);
      target.add(m);
    }
  };
  const TRUNKS = { tag: 'wood', shadow: 1, mirror: 1, mirrorDist: TIER.name === 'mobile' ? 36 : 70, zero: 190, full: 190 };
  // Twigs and branchlets are thinner than a pixel beyond a few tens of metres: they dissolve (dithered, per pixel,
  // in the bark shader) toward TIER.fineDist and the mesh is dropped past it.
  const FD = TIER.fineDist;
  const FINE = { tag: 'twigs', shadow: 0, mirror: 0, full: FD, zero: FD, abs: true };
  const fade = [FD * 0.7, FD];
  const barkHeroFine = barkMaterial('japanese_hackberry_bark', { tint: [1.5, 1.5, 1.38], desat: 0.5, moss: 0.85, lichen: 0.6, normal: 1.7, mossHeight: 1.3, fade });
  const barkForestFine = barkMaterial('japanese_hackberry_bark', { tint: [1.12, 1.12, 1.04], desat: 0.5, moss: 0.9, lichen: 0.4, normal: 1.4, mossHeight: 1.4, fade });
  addWood(group, [...heroL.geos, ...heroR.geos], barkHero, TRUNKS);
  addWood(group, heroL.twigs, barkHeroFine, FINE);
  addWood(group, heroR.twigs, barkHeroFine, FINE);
  addWood(group, forest.stems, barkForest, { tag: 'stems', shadow: 0, mirror: 0, full: 70, zero: 70 }, 48);
  addWood(group, forest.geos, barkForest, TRUNKS, 48);
  // dead standing trunks: bark gone, wood bleached silver-grey
  addWood(group, forest.snags, TIER.halfTextures ? barkForest : barkMaterial('tree_bark_03', { tint: [1.25, 1.2, 1.1], desat: 0.85, moss: 0.55, lichen: 0, normal: 2.2, mossHeight: 1.6 }), TRUNKS);
  // washed-out bank roots: bare, dark, wet wood rather than mossy
  addWood(group, [...forest.roots, ...heroR.rootGeos], barkMaterial('japanese_hackberry_bark', { tint: [0.9, 0.85, 0.78], desat: 0.3, moss: 0.12, lichen: 0, normal: 1.6, mossHeight: 0.5 }), { tag: 'roots', shadow: 1, mirror: 0, full: 60, zero: 60 });
  addWood(group, forest.small, barkForestFine, FINE, TIER.name === 'mobile' ? 28 : 20, false);

  const leafGeo = leafGeometry({ petiole: false });
  const lm = leafMaterials();
  const LEAVES = { tag: 'leaves', full: 13, zero: 42, min: 0.35, shadow: 0.3, mirror: 0, adaptive: true, keepFar: true };
  group.add(heroL.raw.build(leafGeo, lm, { cell: 11, lod: LEAVES }), heroR.raw.build(leafGeo, lm, { cell: 11, lod: LEAVES }));
  const underLeaves = leavesI.count;
  if (leavesI.count) group.add(leavesI.build(leafGeo, lm, { cell: 16, lod: { ...LEAVES, zero: 40, min: 0.25, shadow: 0.25 } }));
  const sprayM = cardMaterials('sprays_all', 4, 2);
  const boughM = cardMaterials('boughs_all', 4, 1);
  const cs = TIER.name === 'mobile' ? 1 : 2;     // phones: flat two-triangle cards
  const sprayGeo = cardGeometry(cs, 0.16, 0.1, 1), boughGeo = cardGeometry(cs, 0.12, 0.08, 1);
  const SPRAYS = { tag: 'sprays', full: 24, zero: 65, min: 0.3, shadow: 0.45, mirror: 0.25, mirrorDist: 40, adaptive: true, keepFar: true };
  const BOUGHS = { tag: 'boughs', full: 80, zero: 150, min: 0.45, shadow: 0.25, mirror: 0.5, mirrorDist: 90, adaptive: true, keepFar: true };
  if (heroSpraysI.count) group.add(heroSpraysI.build(sprayGeo, sprayM, { cell: 14, lod: { tag: 'herosprays', full: 60, zero: 150, min: 0.5, shadow: 0.45, mirror: 0.3, mirrorDist: 60, adaptive: true, keepFar: true } }));
  const counts = { near: nNear, far: nFar, saplings: nSap, heroLeaves: heroL.raw.count + heroR.raw.count, underLeaves, sprays: spraysI.count, boughs: boughsI.count };
  group.add(spraysI.build(sprayGeo, sprayM, { cell: 26, lod: SPRAYS }), boughsI.build(boughGeo, boughM, { cell: 40, lod: BOUGHS }));

  // The far ring is grown after the first frames, one 48 m cell at a time, so the scene appears with what is near.
  const farCells = new Map();
  for (const t of farList) {
    const k = Math.floor(t[0] / 96) + ',' + Math.floor(t[1] / 96);
    let a = farCells.get(k); if (!a) farCells.set(k, (a = []));
    a.push(t);
  }
  const queue = [...farCells.values()].sort((a, b) => Math.hypot(a[0][0], a[0][1]) - Math.hypot(b[0][0], b[0][1]));
  const growCell = (list) => {
    const b = new Instances();
    const f = mkForest(b, b, b);
    f.sprays = f.boughs; f.sprays2 = f.boughs2;
    for (const [x, z, type] of list) forestTree(x, z, rng(seedOf(x, z)), f, 'far', type);
    CUR = null;
    addWood(group, [...f.geos, ...f.snags], barkForest, { tag: 'farwood', shadow: 0, mirror: 1, mirrorDist: 50, full: 170, zero: 170 });
    group.add(b.build(boughGeo, boughM, { cell: 1000, lod: { ...BOUGHS, tag: 'farboughs', shadow: 0, mirror: 0.4, mirrorDist: 60, zero: 170, min: 0.4, full: 60 } }));
  };
  group.userData.stream = (sync) => {
    if (sync) { for (const c of queue) growCell(c); queue.length = 0; return; }
    const step = () => { const c = queue.shift(); if (!c) return; growCell(c); setTimeout(step, 30); };
    setTimeout(step, 200);
  };

  // far crowns are approximated for the canopy-shade map (they are grown later)
  group.userData.crowns = [...forest.crowns, ...farList.map(([x, z]) => ({ x, z, r: 6 })), { x: HERO_TREES.left.x - 0.5, z: HERO_TREES.left.z - 1.2, r: 7.5 }, { x: HERO_TREES.right.x - 0.5, z: HERO_TREES.right.z - 0.4, r: 6.5 }];
  group.userData.contacts = forest.contacts;
  group.userData.counts = counts;
  console.info('trees', JSON.stringify(counts));
  return group;
}

// --- Objects page ---------------------------------------------------------------------
// One plant of each kind, grown by the same code from the same seed as in the scene, with the same materials,
// but as plain meshes (no chunks, no distance fades) and moved so the base of its stem sits at the origin.
// [x, z, type] are real places in the layout, so the seed (and the tree) is the one standing there.
export const TREE_SPECIMENS = {
  heroLeft: { hero: 'left' },
  heroRight: { hero: 'right' },
  beech: { at: [-27.67, -20.47], type: 'beech' },
  old: { at: [4.14, 23.83], type: 'old' },
  young: { at: [4.84, 14.31], type: 'young' },
  sp2: { at: [13.01, 19.19], type: 'beech' },
  snag: { at: [-12.5, -18.5], type: 'snag', special: true },
  sapling: { at: [-7.07, 9.32], plant: sapling },
  shrub: { at: [7.9, 2.2], plant: shrub },
};
export function treeSpecimen(kind) {
  const spec = TREE_SPECIMENS[kind];
  const spraysI = new Instances(), boughsI = new Instances(), leavesI = new Instances();
  const remap = (inst, f) => ({ add: (m, cr, cg, cb, sw, ph, v) => inst.add(m, cr, cg, cb, sw, ph, f(v)), get count() { return inst.count; } });
  const barkOpts = spec.hero
    ? { tint: [1.5, 1.5, 1.38], desat: 0.5, moss: 0.85, lichen: 0.6, normal: 1.7, mossHeight: 1.3 }
    : { tint: [1.12, 1.12, 1.04], desat: 0.5, moss: 0.9, lichen: 0.4, normal: 1.4, mossHeight: 1.4 };
  const bark = barkMaterial('japanese_hackberry_bark', barkOpts);
  const parts = [];       // [geometries, material]
  let x, z;
  if (spec.hero) {
    const r = rng(1234);
    const mk = () => { const raw = new Instances(); return { geos: [], twigs: [], raw, leaves: thinned(raw, TIER.heroLeaves), twigDensity: TIER.twigDensity, rootGeos: [], sprays: remap(spraysI, (v) => (v >> 1) * 4 + (v & 1)) }; };
    const L = mk(), R = mk();
    heroLeft(L, r);                                   // the right-hand tree grows from the same random stream, after the left
    const h = spec.hero === 'left' ? L : spec.hero === 'right' ? (heroRight(R, r), R) : null;
    ({ x, z } = HERO_TREES[spec.hero]);
    parts.push([h.geos, bark], [h.twigs, bark],
      [h.rootGeos, barkMaterial('japanese_hackberry_bark', { tint: [0.9, 0.85, 0.78], desat: 0.3, moss: 0.12, lichen: 0, normal: 1.6, mossHeight: 0.5 })]);
    leavesI.m = h.raw.m; leavesI.c = h.raw.c; leavesI.s = h.raw.s; leavesI.v = h.raw.v; leavesI.count = h.raw.count;
  } else {
    [x, z] = spec.at;
    const out = {
      geos: [], small: [], stems: [], snags: [], roots: [], contacts: [], crowns: [], realNear: TIER.realUnderstory,
      sprays: remap(spraysI, (v) => (v >> 1) * 4 + (v & 1)), sprays2: remap(spraysI, (v) => (v >> 1) * 4 + (v & 1) + 2),
      boughs: remap(boughsI, (v) => v), boughs2: remap(boughsI, (v) => v + 2), leaves: thinned(leavesI, Math.min(1, TIER.heroLeaves * 1.3)),
    };
    if (spec.plant) spec.plant(x, z, rng(seedOf(x, z)), out);
    else forestTree(x, z, rng(seedOf(x, z)), out, 'near', spec.type, !!spec.special);
    parts.push([[...out.geos, ...out.stems, ...out.small], bark],
      [out.snags, barkMaterial('tree_bark_03', { tint: [1.25, 1.2, 1.1], desat: 0.85, moss: 0.55, lichen: 0, normal: 2.2, mossHeight: 1.6 })],
      [out.roots, barkMaterial('japanese_hackberry_bark', { tint: [0.9, 0.85, 0.78], desat: 0.3, moss: 0.12, lichen: 0, normal: 1.6, mossHeight: 0.5 })]);
  }
  CUR = null;
  const group = new THREE.Group();
  const depth = barkDepth();
  for (const [geos, mat] of parts) {
    if (!geos.length) continue;
    const m = new THREE.Mesh(mergeGeometries(geos), mat);
    m.customDepthMaterial = depth;
    group.add(m);
  }
  const one = { cell: 1e6, lod: {} };
  if (leavesI.count) group.add(leavesI.build(leafGeometry({ petiole: false }), leafMaterials(), one));
  const cs = TIER.name === 'mobile' ? 1 : 2;
  if (spraysI.count) group.add(spraysI.build(cardGeometry(cs, 0.16, 0.1, 1), cardMaterials('sprays_all', 4, 2), one));
  if (boughsI.count) group.add(boughsI.build(cardGeometry(cs, 0.12, 0.08, 1), cardMaterials('boughs_all', 4, 1), one));
  group.position.set(-x, -heightAt(x, z), -z);
  const root = new THREE.Group();
  root.add(group);
  return root;
}
