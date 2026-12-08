// Builds one object of the scene on its own: the same geometry generators, models and materials the scene uses,
// a single instance, base at the origin.
import * as THREE from 'three';
import { loadModel } from '../models.js';
import { treeSpecimen } from '../trees.js';
import { rockMaterial, pebbleGeometry, pebbleMaterial, logMaterial } from '../rocks.js';
import { PLANT_LOOK, stickMaterial } from '../vegetation.js';
import { plantMaterials, litterMaterials, leafMaterials, cardMaterials, leafGeometry, cardGeometry } from '../foliage.js';
import { createMotes } from '../atmosphere.js';
import { OBJECTS } from './list.js';

// One instance of an instanced material: an InstancedMesh of one, so per-instance colour, variant and wind work as in the scene.
function single(geo, mat, { color = [1, 1, 1], matrix = new THREE.Matrix4(), attrs = {}, depth = null } = {}) {
  const g = geo.clone();
  for (const k in attrs) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(attrs[k]), attrs[k].length));
  const m = new THREE.InstancedMesh(g, mat, 1);
  m.setMatrixAt(0, matrix);
  m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(color), 3);
  if (depth) m.customDepthMaterial = depth;
  return m;
}

async function piece(model, name) {
  const list = await loadModel(model);
  return list.find((v) => v.name === name) || list[0];
}

const TREES = { 'hero-old-beech': 'heroLeft', 'hero-tall-beech': 'heroRight', beech: 'beech', 'forked-beech': 'old', 'young-beech': 'young', 'dark-tree': 'sp2', snag: 'snag', sapling: 'sapling', shrub: 'shrub' };

// Returns { object, clip (cut at the ground: trees grow from below it), elev (camera elevation, degrees), ground, bounds }
export async function buildObject(id) {
  const o = OBJECTS.find((x) => x.id === id);
  if (!o) throw new Error('unknown object ' + id);
  const S = (s, sy = s, sz = s) => new THREE.Matrix4().makeScale(s, sy, sz);

  if (TREES[id]) return { object: treeSpecimen(TREES[id]), clip: true, elev: 6 };

  if (o.cat === 'Rocks' && o.piece) {
    const set = o.piece.slice(0, 16);
    const v = await piece(set, o.piece);
    return { object: new THREE.Mesh(v.geo, rockMaterial(set)), elev: 18 };
  }
  switch (id) {
    case 'cobble': {
      const g = pebbleGeometry(1.3);
      g.computeBoundingBox();
      const s = new THREE.Vector3(0.32, 0.2, 0.27);
      const m = new THREE.Matrix4().makeTranslation(0, -g.boundingBox.min.y * s.y * 0.8, 0).multiply(S(s.x, s.y, s.z));
      return { object: single(g, pebbleMaterial(), { matrix: m, color: [0.88, 0.84, 0.73] }), elev: 26 };
    }
    case 'trunk': case 'stump': {
      const model = id === 'trunk' ? 'dead_tree_trunk' : 'tree_stump_01';
      const [v] = await loadModel(model);
      const m = new THREE.Mesh(v.geo, logMaterial(model));
      if (id === 'trunk') m.scale.setScalar(2.3);          // as placed in the riffle
      return { object: m, elev: id === 'trunk' ? 24 : 16 };
    }
    case 'branch': {
      const v = await piece('dry_branches_medium_01', o.piece);
      return { object: single(v.geo, stickMaterial(), { color: [0.9, 0.87, 0.81] }), elev: 38 };
    }
    case 'fern-lush': case 'fern-light': case 'grass-tall': case 'grass-tiny': case 'celandine': {
      const model = o.src.split(' · ')[1];
      const v = await piece(model, o.piece);
      const mats = plantMaterials(model, PLANT_LOOK[model]);
      const color = model === 'grass_medium_01' ? [0.92, 0.9, 0.68] : model === 'fern_02' ? [1, 1, 0.95] : [0.97, 0.97, 0.97];
      return { object: single(v.geo, mats.mat, { color, depth: mats.depth }), elev: model === 'fern_02' ? 22 : 20 };
    }
    case 'beech-leaf': {
      const lm = leafMaterials();
      const m = new THREE.Matrix4().makeRotationX(-0.5).premultiply(new THREE.Matrix4().makeTranslation(0, 0.004, 0)).multiply(S(0.1));
      return { object: single(leafGeometry({ petiole: false }), lm.mat, { matrix: m, color: [0.76, 0.75, 0.64], attrs: { aSway: [0, 0], aVar: [0] }, depth: lm.depth }), elev: 32 };
    }
    case 'spray': case 'spray2': case 'bough': case 'bough2': {
      const bough = id.startsWith('bough');
      const mats = bough ? cardMaterials('boughs_all', 4, 1) : cardMaterials('sprays_all', 4, 2);
      const geo = bough ? cardGeometry(2, 0.12, 0.08, 1) : cardGeometry(2, 0.16, 0.1, 1);
      const sp2 = id.endsWith('2');
      const color = sp2 ? [0.53, 0.59, 0.54] : [0.67, 0.75, 0.53];
      const m = new THREE.Matrix4().makeRotationX(0.25).multiply(S(bough ? 2.3 : 0.85));
      return { object: single(geo, mats.mat, { matrix: m, color, attrs: { aSway: [0, 0], aVar: [sp2 ? 2 : 0] }, depth: mats.depth }), elev: 10 };
    }
    case 'dead-leaf': {
      const lm = litterMaterials();
      // lying on the ground, gently curled, as in the litter
      const sc = 0.065;
      const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(sc * 0.9, 0, 0), new THREE.Vector3(0, 0, -sc), new THREE.Vector3(0, sc * 1.2, 0)).setPosition(0, 0.004, 0);
      return { object: single(leafGeometry({ petiole: false, flat: true }), lm.mat, { matrix: m, color: [0.4 * 0.85, 0.27 * 0.85, 0.14 * 0.85], attrs: { aVar: [1] } }), elev: 48 };
    }
    case 'motes': {
      const pts = createMotes(220);
      const pos = pts.geometry.attributes.position.array, seed = pts.geometry.attributes.seed.array;
      let s = 7;
      const r = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
      for (let i = 0; i < pos.length / 3; i++) { pos[i * 3] = (r() - 0.5) * 3; pos[i * 3 + 1] = 2.5 + (r() - 0.5) * 1.5; pos[i * 3 + 2] = (r() - 0.5) * 3; seed[i] = r(); }
      pts.material.uniforms.uScale.value = 14;
      return { object: pts, elev: 4, ground: false, bounds: new THREE.Sphere(new THREE.Vector3(0, 2.5, 0), 3.2) };
    }
  }
  throw new Error('no builder for ' + id);
}
