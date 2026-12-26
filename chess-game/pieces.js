/* The tournament pieces as pure geometry: no three.js, no DOM, so the same source
   can run in Web Workers and all six shapes are carved in parallel. */
function PieceKit() {
'use strict';
/* All dimensions are millimetres. Profiles were traced from side-on photographs
   of the World Championship set, scaled so that the king is 95 mm tall. */

/* ───────────── 1. Lathe profiles ─────────────
   [radius, height] from the foot up. A third value of 1 marks a hard edge;
   everything between hard edges is a smooth curve. */
const FELT = 0.7;
const PROFILE = {
  king: [[0,FELT,1],[19.9,FELT,1],[20.5,1.2],[20.7,2.1],[20.5,3.2],[19.8,3.9],[19.3,4.15,1],[20.0,5.2],[20.45,6.7],[20.5,8.2],[19.7,10.3],[17.2,14.1],[14.6,17.9],[13.9,18.8],[12.9,19.5,1],[12.3,19.6,1],[11.35,22.2],[10.5,25],[9.75,28],[9.05,31.2],[8.4,35.3],[7.95,40.5],[7.75,46],[7.8,51],[8.05,54.2,1],[8.6,54.5,1],[8.75,56.2],[9.4,58.2],[10.4,59.3],[11.6,59.85],[12.7,60.05,1],[13.5,60.25],[13.85,60.9],[13.85,62],[13.5,62.65],[12.8,62.85,1],[0,63.3,1]],
  queen: [[0,FELT,1],[18.6,FELT,1],[19.2,1.2],[19.4,2.1],[19.2,3.2],[18.7,3.9],[18.25,4.4,1],[18.8,5.6],[19.0,7],[18.8,8.8],[18.0,10.6],[15.8,14.4],[14.0,17.8],[13.4,18.8],[12.6,19.5,1],[12.0,19.6,1],[11.1,22.6],[10.2,25.4],[9.3,28.8],[8.6,32],[8.0,35.8],[7.55,40],[7.3,45],[7.4,50],[7.7,52.8,1],[8.2,53.1,1],[8.35,55.4],[9.0,56.6],[10.2,57.2],[11.8,57.5],[13.1,57.65,1],[13.9,57.85],[14.3,58.5],[14.3,59.6],[13.9,60.25],[13.2,60.45,1],[0,60.9,1]],
  bishop: [[0,FELT,1],[16.2,FELT,1],[16.9,1.2],[17.1,2],[16.95,2.9],[16.4,3.6],[15.95,4.1,1],[16.6,5.4],[16.9,6.8],[16.8,8.4],[16.0,10.2],[13.8,13.8],[12.0,16.7],[11.3,17.5],[10.5,18.05,1],[9.95,18.15,1],[9.2,20.5],[8.4,23.2],[7.8,26],[7.3,29],[6.9,32.5],[6.7,37],[6.75,41.5,1],[7.25,41.8,1],[7.4,43],[7.8,44.6],[8.6,45.4],[9.6,45.85],[10.8,46.1,1],[11.4,46.3],[11.75,46.8],[11.7,47.6],[11.35,48.1],[10.8,48.25,1],[0,48.6,1]],
  rook: [[0,FELT,1],[17.9,FELT,1],[18.6,1.2],[18.8,2],[18.6,3],[18.1,3.6],[17.75,4.05,1],[18.3,5.6],[18.55,7],[18.35,8.5],[17.6,10.2],[15.8,13.3],[14.4,16.2],[13.7,17.3],[13.0,17.95,1],[12.45,18.05,1],[11.8,22],[11.0,26.6],[10.4,31],[10.05,36],[9.9,41],[10.0,43.9,1],[10.65,44.2,1],[10.8,46],[11.1,47.6],[11.8,48.35],[12.9,48.7,1],[13.8,48.9],[14.35,49.4],[14.35,50.2],[14.0,50.8],[13.4,51.1,1],[0,51.2,1]],
  pawn: [[0,FELT,1],[14.8,FELT,1],[15.45,1.2],[15.65,2],[15.5,2.9],[15.0,3.6],[14.6,4.1,1],[15.2,5.3],[15.55,6.7],[15.45,8.1],[14.6,9.6],[12.6,12.3],[10.6,14.9],[9.9,15.6],[9.2,16.05,1],[8.7,16.15,1],[7.8,18.6],[6.9,21.6],[6.25,24.6],[5.85,27.6],[5.7,31],[5.85,34.1,1],[6.35,34.4,1],[6.6,36.4],[7.2,37.7],[8.2,38.3],[9.6,38.65],[10.5,38.8,1],[11.05,39.1],[11.35,39.7],[11.25,40.6],[10.8,41.05],[10.3,41.15,1],[7.9,41.4,1],[7.5,41.9],[6.75,42.7,1],[7.9,44.4],[8.85,46.5],[9.25,48.9],[9.15,51.1],[8.3,53.6],[6.7,55.75],[4.4,57.1],[2.2,57.6],[0,57.7,1]],
  knight: [[0,FELT,1],[16.2,FELT,1],[16.9,1.2],[17.1,2.2],[16.95,3.1],[16.4,3.7],[15.75,4.15,1],[16.3,5.2],[16.8,6.6],[16.75,8.2],[15.9,10.1],[14.2,13],[12.4,16.3],[11.5,17.6],[10.8,18.05,1],[10.45,18.15,1],[10.75,18.75],[10.45,19.35,1],[11.0,19.6],[11.2,20.2],[10.95,20.8,1],[0,20.8,1]],
};
/* Parts above the collar: turned to these profiles, then carved in section 3. */
const HEAD = {
  king: [[0,62.2,1],[9.9,62.2,1],[9.8,63.3],[9.1,63.9],[7.8,64.3,1],[7.5,66],[7.6,68.6],[8.9,71.1],[11.0,73.3],[12.5,75.2],[13.45,77.3],[13.75,78.8],[13.55,80.3],[12.9,81.6],[11.8,82.7],[9.9,83.55],[7.6,84.05],[4,84.6],[0,84.8,1]],
  queen: [[0,59.8,1],[9.5,59.8,1],[9.4,60.9],[8.9,61.5],[8.1,61.9,1],[7.75,64],[7.75,67],[7.95,70.2],[8.9,73.6],[10.1,76],[11.5,77.8],[13.2,79.1],[13.95,79.9],[13.95,80.6],[13.1,81.7],[12.4,82.25],[11.7,82.4,1],[11.2,81.6],[10.6,79.9],[9.9,78.4,1],[8,79.9],[5.5,81.3],[2.5,82,1],[2.15,82.5],[2.4,83.1],[3.55,84.4],[3.8,85],[3.35,85.9],[2.4,86.7],[1.3,87.05],[0,87.1,1]],
  bishop: [[0,47.4,1],[9.5,47.4,1],[9.45,48.5],[9.1,49.0,1],[8.85,49.7],[8.1,50.4,1],[8.1,51.6],[8.45,53.4],[9.15,55.8],[9.75,58.2],[10.15,60.8],[10.35,63.6],[10.3,66],[9.85,68.2],[8.85,70.5],[7.7,72.1],[6.2,73.3],[4.3,74.3],[2.3,75,1],[2.05,75.8],[2.25,77],[2.65,78.3],[2.5,78.85],[2.1,79,1],[0,79.05,1]],
  rook: [[0,50,1],[13.2,50,1],[13.2,56],[13.45,62.2],[13.3,63.1],[12.6,63.6],[11.7,63.8],[11.0,63.2],[10.75,62.2],[10.7,60],[10.6,57.6,1],[0,58,1]],
};

/* open centripetal Catmull-Rom curve through pts, as n + 1 points */
function curve(pts, n) {
  const L = pts.length, out = [], ext = (a, b) => [2 * a[0] - b[0], 2 * a[1] - b[1]];
  for (let k = 0; k <= n; k++) {
    const u = k / n * (L - 1), i = Math.min(u | 0, L - 2), t = u - i, p1 = pts[i], p2 = pts[i + 1], p0 = i ? pts[i - 1] : ext(p1, p2), p3 = i < L - 2 ? pts[i + 2] : ext(p2, p1);
    const dt = (a, b) => Math.sqrt(Math.hypot(a[0] - b[0], a[1] - b[1])) || 1, d0 = dt(p0, p1), d1 = dt(p1, p2), d2 = dt(p2, p3);
    out.push([0, 1].map(c => {
      const m1 = ((p1[c] - p0[c]) / d0 - (p2[c] - p0[c]) / (d0 + d1) + (p2[c] - p1[c]) / d1) * d1, m2 = ((p2[c] - p1[c]) / d1 - (p3[c] - p1[c]) / (d1 + d2) + (p3[c] - p2[c]) / d2) * d1;
      return p1[c] + m1 * t + (3 * (p2[c] - p1[c]) - 2 * m1 - m2) * t * t + (2 * (p1[c] - p2[c]) + m1 + m2) * t * t * t;
    }));
  }
  return out;
}
function smoothProfile(pts, step) {
  // Catmull-Rom between hard edges. Returns runs of [r,y] sharing smooth normals.
  const runs = []; let run = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    run.push(pts[i]);
    if (pts[i][2]) { runs.push(run); run = [pts[i]]; }
  }
  return runs.map(r => {
    if (r.length === 2) return [r[0].slice(0, 2), r[1].slice(0, 2)];
    let len = 0; for (let i = 1; i < r.length; i++) len += Math.hypot(r[i][0] - r[i - 1][0], r[i][1] - r[i - 1][1]);
    return curve(r, Math.max(r.length * 2, Math.ceil(len / step))).map(p => [Math.max(p[0], 0), p[1]]);
  });
}

/* Signed distance to a closed outline. `axis` skips the edge lying on x = 0. */
function outline(poly, axis) {
  const n = poly.length, X = new Float64Array(n), Y = new Float64Array(n), EX = new Float64Array(n), EY = new Float64Array(n), IL = new Float64Array(n), skip = new Uint8Array(n);
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % n];
    X[i] = p[0]; Y[i] = p[1]; EX[i] = q[0] - p[0]; EY[i] = q[1] - p[1];
    IL[i] = 1 / (EX[i] ** 2 + EY[i] ** 2 || 1);
    skip[i] = axis && p[0] < 1e-6 && q[0] < 1e-6 ? 1 : 0;
  });
  return (x, y) => {
    let best = 1e9, inside = false;
    for (let i = 0; i < n; i++) {
      const px = x - X[i], py = y - Y[i];
      if ((py >= 0) !== (py - EY[i] >= 0) && px < EX[i] * py / EY[i]) inside = !inside;
      if (skip[i]) continue;
      let t = (px * EX[i] + py * EY[i]) * IL[i]; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dx = px - EX[i] * t, dy = py - EY[i] * t, d = dx * dx + dy * dy;
      if (d < best) best = d;
    }
    return inside ? -Math.sqrt(best) : Math.sqrt(best);
  };
}
const flat = runs => runs.flatMap((r, i) => i ? r.slice(1) : r);
const turned = (pts, step = .5) => outline(flat(smoothProfile(pts, step)), true);

/* Bilinear lookup of an outline, used wherever exactness does not matter. */
function tabulate(f, x0, x1, y0, y1, h = .14) {
  const nx = Math.ceil((x1 - x0) / h) + 2, ny = Math.ceil((y1 - y0) / h) + 2, T = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) T[j * nx + i] = f(x0 + i * h, y0 + j * h);
  return (x, y) => {
    let u = (x - x0) / h, v = (y - y0) / h;
    u = u < 0 ? 0 : u > nx - 1.001 ? nx - 1.001 : u; v = v < 0 ? 0 : v > ny - 1.001 ? ny - 1.001 : v;
    const i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * nx + i;
    return (T[k] * (1 - a) + T[k + 1] * a) * (1 - b) + (T[k + nx] * (1 - a) + T[k + nx + 1] * a) * b;
  };
}

/* ───────────── 2. Meshing ───────────── */
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
const smin = (a, b, k) => { if (k < 1e-3) return Math.min(a, b); const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * .25; };
const soft = t => { t = clamp(t); return t * t * (3 - 2 * t); };
const smax = (a, b, k) => -smin(-a, -b, k);
const lerpTable = (t, v) => { // piecewise-linear through [[v,out],…]
  if (v <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) if (v <= t[i][0]) { const a = t[i - 1], b = t[i]; return a[1] + (b[1] - a[1]) * (v - a[0]) / (b[0] - a[0]); }
  return t[t.length - 1][1];
};

/* Ambient occlusion from the piece's own distance field plus the ground. */
function occlusion(f, x, y, z, nx, ny, nz) {
  let o = 0, w = 1;
  for (const d of [.7, 1.6, 3.2, 6, 10]) {
    const py = y + ny * d, s = Math.min(f(x + nx * d, py, z + nz * d), Math.max(py, 0));
    o += w * Math.max(0, d - s) / d; w *= .72;
  }
  return clamp(1 - o * .42, .12, 1);
}

function latheGeometry(pts, segs, field) {
  const pos = [], nor = [], ao = [], idx = [];
  for (const run of smoothProfile(pts, .75)) {
    const base = pos.length / 3, m = run.length;
    run.forEach((p, i) => {
      const a = run[Math.max(i - 1, 0)], b = run[Math.min(i + 1, m - 1)];
      let nx = b[1] - a[1], ny = a[0] - b[0]; const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
      const occ = occlusion(field, p[0], p[1], 0, nx, ny, 0);
      for (let s = 0; s <= segs; s++) {
        const t = s / segs * Math.PI * 2, c = Math.cos(t), q = Math.sin(t);
        pos.push(p[0] * c, p[1], p[0] * q); nor.push(nx * c, ny, nx * q); ao.push(occ);
      }
    });
    for (let i = 0; i < m - 1; i++) for (let s = 0; s < segs; s++) {
      const a = base + i * (segs + 1) + s, b = a + segs + 1;
      if (run[i][0] > 1e-4) idx.push(a, b, a + 1);
      if (run[i + 1][0] > 1e-4) idx.push(a + 1, b, b + 1);
    }
  }
  return { pos, nor, ao, idx };
}

/* Naive surface nets over a sparse grid; vertices are then pulled exactly onto
   the surface and given normals from the field, so carved edges stay crisp. */
function carve(fast, exact, [x0, y0, z0, x1, y1, z1], h, aoField) {
  const nx = Math.ceil((x1 - x0) / h) + 1, ny = Math.ceil((y1 - y0) / h) + 1, nz = Math.ceil((z1 - z0) / h) + 1;
  const sx = nx, sxy = nx * ny, V = new Float32Array(sxy * nz).fill(NaN), B = 4, live = [];
  for (let k = 0; k < nz - 1; k += B) for (let j = 0; j < ny - 1; j += B) for (let i = 0; i < nx - 1; i += B) {
    const c = B / 2 * h;
    if (Math.abs(fast(x0 + i * h + c, y0 + j * h + c, z0 + k * h + c)) > B * h * 1.5) continue;
    live.push(i, j, k);
    for (let c2 = k; c2 <= Math.min(k + B, nz - 1); c2++) for (let b = j; b <= Math.min(j + B, ny - 1); b++) for (let a = i; a <= Math.min(i + B, nx - 1); a++) {
      const q = a + b * sx + c2 * sxy;
      if (V[q] !== V[q]) V[q] = fast(x0 + a * h, y0 + b * h, z0 + c2 * h);
    }
  }
  const id = new Int32Array(sxy * nz).fill(-1), pos = [], nor = [], ao = [], idx = [], cells = [];
  const E = [0, 1, 0, 2, 0, 4, 1, 3, 1, 5, 2, 3, 2, 6, 3, 7, 4, 5, 4, 6, 5, 7, 6, 7], g = new Float64Array(8), e = .13;
  for (let l = 0; l < live.length; l += 3)
    for (let k = live[l + 2]; k < Math.min(live[l + 2] + B, nz - 1); k++) for (let j = live[l + 1]; j < Math.min(live[l + 1] + B, ny - 1); j++) for (let i = live[l]; i < Math.min(live[l] + B, nx - 1); i++) {
      const q = i + j * sx + k * sxy; let mask = 0;
      for (let c = 0; c < 8; c++) { g[c] = V[q + (c & 1) + (c >> 1 & 1) * sx + (c >> 2) * sxy]; if (g[c] < 0) mask |= 1 << c; }
      if (mask === 0 || mask === 255) continue;
      let px = 0, py = 0, pz = 0, n = 0;
      for (let m = 0; m < 24; m += 2) {
        const a = E[m], b = E[m + 1]; if ((mask >> a & 1) === (mask >> b & 1)) continue;
        const t = g[a] / (g[a] - g[b]); n++;
        px += (a & 1) + ((b & 1) - (a & 1)) * t; py += (a >> 1 & 1) + ((b >> 1 & 1) - (a >> 1 & 1)) * t; pz += (a >> 2) + ((b >> 2) - (a >> 2)) * t;
      }
      let x = x0 + (i + px / n) * h, y = y0 + (j + py / n) * h, z = z0 + (k + pz / n) * h, gx, gy, gz;
      for (let it = 0; it < 3; it++) {
        const F = it === 2 ? exact : fast, d = fast(x, y, z);
        gx = (F(x + e, y, z) - F(x - e, y, z)) / (2 * e); gy = (F(x, y + e, z) - F(x, y - e, z)) / (2 * e); gz = (F(x, y, z + e) - F(x, y, z - e)) / (2 * e);
        const l2 = gx * gx + gy * gy + gz * gz || 1; if (it === 2) break;
        const s = clamp(d / Math.max(l2, .1), -h * .6, h * .6); x -= gx * s; y -= gy * s; z -= gz * s;
      }
      const l1 = Math.hypot(gx, gy, gz) || 1; gx /= l1; gy /= l1; gz /= l1;
      id[q] = pos.length / 3; pos.push(x, y, z); nor.push(gx, gy, gz); ao.push(occlusion(aoField, x, y, z, gx, gy, gz)); cells.push(i, j, k);
    }
  const quad = (a, b, c, d, f) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; f ? idx.push(a, b, c, a, c, d) : idx.push(a, c, b, a, d, c); };
  for (let l = 0; l < cells.length; l += 3) {
    const i = cells[l], j = cells[l + 1], k = cells[l + 2], q = i + j * sx + k * sxy, s = V[q] < 0;
    if (j && k && s !== V[q + 1] < 0) quad(id[q], id[q - sx], id[q - sx - sxy], id[q - sxy], s);
    if (i && k && s !== V[q + sx] < 0) quad(id[q], id[q - sxy], id[q - 1 - sxy], id[q - 1], s);
    if (i && j && s !== V[q + sxy] < 0) quad(id[q], id[q - 1], id[q - 1 - sx], id[q - sx], s);
  }
  return { pos, nor, ao, idx };
}

function merge(parts) {
  const nv = parts.reduce((s, p) => s + p.pos.length / 3, 0);
  const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), A = new Float32Array(nv), I = new Uint32Array(parts.reduce((s, p) => s + p.idx.length, 0));
  let v = 0, t = 0;
  for (const p of parts) {
    P.set(p.pos, v * 3); N.set(p.nor, v * 3); A.set(p.ao, v);
    for (let i = 0; i < p.idx.length; i++) I[t++] = p.idx[i] + v;
    v += p.pos.length / 3;
  }
  return { P, N, A, I };
}

/* ───────────── 3. Carving ───────────── */
const TAU = Math.PI * 2;
/* distance from angle t to the nearest of n evenly spaced spokes */
const spoke = (t, n, o = 0) => { const s = TAU / n; let a = (t - o) % s; if (a < 0) a += s; return a > s / 2 ? a - s : a; };

const CROSS = outline([[-4.5,83],[4.5,83],[4.55,84.35],[5.9,85.2],[6.3,85.8],[6.3,89.6],[5.95,90.35],[5.2,90.8],[2,91.7],[-2,91.7],[-5.2,90.8],[-5.95,90.35],[-6.3,89.6],[-6.3,85.8],[-5.9,85.2],[-4.55,84.35]]);
const FINIAL = outline([[0,91],[1.95,91],[1.9,92.2],[2.35,93.6],[2.3,94.6],[1.9,95],[0,95]], true);
const kingCut = head => (x, y, z) => {
  const r = Math.hypot(x, z), t = Math.atan2(z, x);
  let d = head(r, y);
  // eight flutes, each the bite of a V-edged wheel
  const a = spoke(t, 8, .2), rr = r * Math.cos(a), tt = r * Math.sin(a);
  d = smax(d, -(Math.hypot(rr - 19.9, y - 81) - 8.6 + Math.abs(tt)) * .7, .25);
  // cross pattée block with bowed faces, and its button
  const bow = 3.5 - x * x * .03;
  d = smin(d, smax(CROSS(x, y), Math.abs(z) - bow, .5), .35);
  return smin(d, FINIAL(r, y), .2);
};
const queenCut = head => (x, y, z) => {
  const r = Math.hypot(x, z), a = spoke(Math.atan2(z, x), 9, .1);
  return smax(head(r, y), r < 7 ? -9 : -(Math.hypot(r * Math.sin(a), y - 83.5) - 2.85), .3);
};
const bishopCut = head => (x, y, z) => {
  // straight kerf through the mitre, ending in a drilled hole
  const ax = -4.15, ay = 60.9, bx = -7.6, by = 81, ex = bx - ax, ey = by - ay;
  const t = clamp(((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey));
  const kerf = Math.min(Math.hypot(x - ax - ex * t, y - ay - ey * t) - .72, Math.hypot(x - ax, y - ay) - 1.25);
  return smax(head(Math.hypot(x, z), y), -kerf, .22);
};
const rookCut = head => (x, y, z) => {
  const r = Math.hypot(x, z), a = spoke(Math.atan2(z, x), 6, .5);
  return smax(head(r, y), -Math.max(Math.abs(r * Math.sin(a)) - 1.1, 61.35 - y, 6 - r), .22);
};

const smoothLine = (pts) => curve(pts, pts.length * 5);
const BACK = [[27,15.5],[30,17.1],[32.5,18.4],[35,19.1],[38,19.35],[44,19.4],[50,19.45],[54,19.3],[58,18.9],[61,18.0],[64,16.95],[66.5,15.6],[68.5,14.2],[70,12.75],[72,10.1],[73.5,8]];
const KNIGHT_SIDE = [
  [-22,18],[-22,29.6],[-17.3,29.75],
  ...smoothLine([[-17.1,29.9],[-12.6,34.4],[-8.7,37.9],[-5.3,41.3],[-3.1,43.8],[-2.35,46.2],[-2.35,49.5],[-2.75,51.7],[-3.4,53.1]]).slice(1),
  ...smoothLine([[-3.9,53.35],[-6.6,52.95],[-9.6,52.6],[-11.2,51.6],[-12.8,50.7],[-14.8,50.2],[-15.7,50.0]]),
  [-16.2,50.2],[-16.7,51.1],[-17.4,51.35],
  ...smoothLine([[-18.5,51.15],[-19.15,51.8],[-19.35,53.3],[-19.25,55.2],[-19.05,57.0]]),
  ...smoothLine([[-18.6,57.5],[-15.4,59.8],[-12.3,62.5],[-9.7,65.1],[-7.2,68.0],[-5.5,69.9]]),
  ...smoothLine([[-4.9,70.2],[-3,70.6],[-.6,70.6],[.35,71.0]]),
  ...smoothLine([[.6,71.6],[.65,73.8],[1.2,74.85],[2.1,75.15],[4.2,75.0],[6.9,74.2],[10.1,72.0],[13.0,69.7]]),
  ...smoothLine(BACK.slice(2, 13).reverse().map(([y, x]) => [x, y])),
  [22,29.8],[22,18],
];
/* The turned blank the knight is cut from: bowl below, back outline above. */
const BLANK = [[0,20.6,1],[10.8,20.6,1],[11.9,21.2],[13.3,21.95],[14.0,22.9],[15.1,25.2],[16.1,27.3],[17.1,29.7],[18.3,32.4],[19.05,35],[19.35,38],[19.6,44],[19.6,80,1],[0,80,1]];
const BACK_FINE = smoothLine(BACK);
/* outline of the scoop cut into each flank */
const SCOOP = [[-60,29.9],...smoothLine([[30,-6],[30.6,1.5],[31.5,6.5],[32.8,9.8],[34.6,12.3],[37.4,14],[41,14.7],[50,14.9],[58,14.5],[64,12.9],[70,9.5]].map(([y, x]) => [x, y])),[0,110],[-60,110]];
const JAW = [[-15.4,56.2],[-13.5,57],[-11.2,57.6],[-8.6,57.6],[-6.4,56.9],[-4.4,55.6],[-2.8,53.6]];
const segDist = (x, y, ax, ay, bx, by) => { const ex = bx - ax, ey = by - ay, t = clamp(((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey)); return Math.hypot(x - ax - ex * t, y - ay - ey * t); };

const knightCut = (side, blank, scoop) => (x, y, z) => {
  const s = side(x, y), az = Math.abs(z);
  if (s > 4) return s;
  // half-thickness of the flat-sided neck and head
  const full = 7 - 1.2 * clamp((-5 - x) / 14) - .045 * Math.max(0, y - 69) ** 2;
  let h = full;
  if (x < 1) {
    // long facet from eye to nose, stopped by the brow
    const u = (x + 3.3) * -.4447 + (y - 64) * .8957;          // height above the eye–nose line
    const v = -(x + 3.3) * .9563 - (y - 64) * .2924;          // distance in front of the brow
    if (u > 0) h = smin(h, full - Math.min(u * 1.25, 3.3) + Math.max(0, -v) * 3 + Math.max(0, -16.6 - x) * 2, .5);
    // undercut jaw below the cheek arc
    const j = lerpTable(JAW, x) - y;
    if (j > 0 && y > 49 && x < -2.6) h = smin(h, full - Math.min(j * .75, 1.9) + Math.max(0, -15 - x) * 1.2, .5);
    h = Math.min(h, full - 1.1 + 1.1 * Math.hypot((x + 18.6) * .8, y - 55.4));   // nostril
    h = Math.min(h, full - .8 + 1.2 * segDist(x, y, -19, 52.6, -15.6, 53.4));    // lips
  }
  h = Math.min(h, full - 1.35 * clamp((5 - x) / 5) + 1.2 * segDist(x, y, -3, 53.6, 4, 54.8)); // jaw line
  h = smin(h, full - .9 + .8 * segDist(x, y, 11, 71.5, 12.6, 66.4), .4);                     // back of the ear
  // mane: a wider back edge, chamfered to the centre and saw-cut
  const back = lerpTable(BACK_FINE, y), tb = back - x;
  {
    const f = clamp((y - 35.5) / 3) * clamp((68.5 - y) / 2);
    const p = y / 1.12, saw = 1 - Math.abs((p - Math.floor(p)) * 2 - 1);
    const tooth = saw * .8 * f * clamp(1 - (tb - 1.5) / 1.2);
    const low = clamp((52 - y) / 21), chamfer = 2.3 + 17 * low * low + (tb - tooth) * 1.35;
    if (x > 6) h = smin(h, chamfer, .5);
    const wide = 8.3 + 9 * low * low - Math.max(0, y - 63) * .3;
    const wall = Math.max(0, -scoop(x, y));
    h = smax(h, smin(wide, chamfer, .7) - wall * (1.5 + low), 1.2 - .7 * low);
  }
  let d = (az - h) * .62;
  const r = Math.hypot(x, z);
  // shoulder: the dished cone the neck rises from
  d = smin(d, (r - (17.1 - (y - 29.7) * .98)) * .71, 5.5 * soft((y - 29.8) / 14));
  d = smax(d, blank(r, y), .7);
  d = smax(d, s, .55);
  // groove down the crest and the channel between the ears
  if (x > 6 && y > 33) d = smax(d, -(az - (.95 * clamp((y - 33) / 5) - tb * .5)) * .8, .3);
  const floor = 71.2 - Math.max(0, x) * .36;
  if (y > floor - 2) d = smax(d, -Math.max(floor - y, (az - 2.3 - .3 * (y - floor)) * .95), .6);
  return d;
};

/* `coarse` multiplies the carving grid: 1 for close-ups, more for speed */
function build(type, coarse = 1) {
  const stem = turned(PROFILE[type]), H = 100;
  const stemT = tabulate(stem, 0, 34, -4, H), rad = f => (x, y, z) => f(Math.hypot(x, z), y);
  if (type === 'pawn') return merge([latheGeometry(PROFILE.pawn, Math.round(88 / Math.sqrt(coarse)), rad(stemT))]);
  let exact, fast, box, h = .3;
  if (type === 'knight') {
    const o = outline(KNIGHT_SIDE);
    const bl = turned(BLANK), sc = outline(SCOOP);
    exact = knightCut(o, bl, sc); fast = knightCut(tabulate(o, -26, 26, 18, 82), tabulate(bl, 0, 32, 18, 82), tabulate(sc, -26, 26, 18, 82));
    box = [-20.6, 20, -20.2, 20.8, 76, 20.2]; h = .26;
  } else {
    const p = turned(HEAD[type]), cut = { king: kingCut, queen: queenCut, bishop: bishopCut, rook: rookCut }[type];
    exact = cut(p); fast = cut(tabulate(p, 0, 34, 40, H));
    const ys = HEAD[type].map(q => q[1]), R = Math.max(...HEAD[type].map(q => q[0])) + .8;
    box = [-R, ys[0] - .8, -R, R, (type === 'king' ? 95 : Math.max(...ys)) + .8, R];
  }
  const all = (x, y, z) => Math.min(stemT(Math.hypot(x, z), y), fast(x, y, z));
  return merge([latheGeometry(PROFILE[type], Math.round(104 / Math.sqrt(coarse)), all), carve(fast, exact, box, h * coarse, all)]);
}

return { build, PROFILE, FELT };
}
if (typeof module !== 'undefined') module.exports = PieceKit;
