// The Objects page's 3D view: one object at a time on a plain background, studio light, orbit + zoom.
// Also renders the card thumbnails (tools/render_thumbs.mjs drives it through window.__thumb).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { TIER, TIERS } from '../tier.js';
import { G } from '../shaders.js';
import { manager, setAnisotropy } from '../textures.js';
import { buildObject } from './objects.js';

// Every object is shown at the desktop detail level (real leaves on the hero trees, full-size textures), the
// same on every device, so the live view matches its card.
Object.assign(TIER, TIERS.high, { name: 'high' });

// Neutral stand-ins for what the scene bakes: flat ground at y = 0, no water (no wet band, no absorption).
G.tBake.value = new THREE.DataTexture(new Float32Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat, THREE.FloatType);
G.tBake.value.needsUpdate = true;
G.uWaterY.value = -1000;
G.uWind.value = 0;
const KEY_DIR = new THREE.Vector3(-0.55, 0.85, 0.6).normalize();
G.uSunDir.value.copy(KEY_DIR);              // the leaves' back-lighting follows the key light

export const BG = new THREE.Color('#3b3d3a');

// Canopy dapple is the forest's light, not the object's: drop that patch so objects are lit by the studio only.
// Also drop the shadow-pass enlargement of leaves (it stands in for the leaves the scene thins out).
function studio(mat) {
  const p = mat && mat.userData && mat.userData._patches;
  if (!p) return;
  for (let i = p.length - 1; i >= 0; i--) if (p[i].key.startsWith('dapple') || p[i].key.startsWith('grow')) p.splice(i, 1);
}

// Loader bookkeeping: the scene's texture manager, watched until it has nothing in flight.
let loaded = 0, total = 0;
manager.onStart = (_, l, t) => { loaded = l; total = t; };
manager.onProgress = (_, l, t) => { loaded = l; total = t; };
manager.onLoad = () => { loaded = total; };
const idle = () => new Promise((res) => {
  let calm = 0;
  const check = () => { if (loaded >= total) { if (++calm >= 3) return res(); } else calm = 0; setTimeout(check, 60); };
  check();
});

function contactTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(0.45, 'rgba(0,0,0,0.25)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createViewer(canvas, { thumbs = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: thumbs, powerPreference: 'high-performance' });
  renderer.setPixelRatio(thumbs ? 1 : Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.9;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(BG, 1);
  setAnisotropy(Math.min(8, renderer.capabilities.getMaxAnisotropy()));

  const scene = new THREE.Scene();
  scene.background = BG;
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.45;
  pmrem.dispose();
  const hemi = new THREE.HemisphereLight(0xf2f4ff, 0x3a3428, 0.4);
  const key = new THREE.DirectionalLight(0xfff4e6, 3.2);
  key.castShadow = true;
  key.shadow.mapSize.setScalar(thumbs ? 2048 : 1536);
  key.shadow.radius = 4;
  key.shadow.bias = -0.0004;
  const rim = new THREE.DirectionalLight(0xdfe8ff, 0.9);
  scene.add(hemi, key, key.target, rim, rim.target);

  const shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.32, depthWrite: false }));
  shadowPlane.receiveShadow = true;
  const contact = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: contactTexture(), transparent: true, depthWrite: false, toneMapped: false }));
  contact.renderOrder = -1;
  scene.add(shadowPlane, contact);

  const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 500);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.rotateSpeed = 0.8;
  controls.enablePan = false;
  controls.autoRotateSpeed = 0.7;
  controls.addEventListener('start', () => { controls.autoRotate = false; });

  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.002);     // keeps y >= -0.002
  let current = null, fit = null, raf = 0, live = false, token = 0;
  const clock = new THREE.Clock();

  function size(w, h) {
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function frame(spec) {
    const obj = spec.object;
    obj.updateMatrixWorld(true);
    let sphere = spec.bounds;
    const box = new THREE.Box3().setFromObject(obj);
    if (spec.clip) box.min.y = Math.max(box.min.y, 0);
    if (!sphere) sphere = box.getBoundingSphere(new THREE.Sphere());
    const r = sphere.radius;
    fit = { centre: sphere.center.clone(), r, elev: THREE.MathUtils.degToRad(spec.elev ?? 18) };
    // light and shadow sized to the object
    key.position.copy(sphere.center).addScaledVector(KEY_DIR, r * 4);
    key.target.position.copy(sphere.center);
    const sc = key.shadow.camera;
    sc.left = sc.bottom = -r * 1.15; sc.right = sc.top = r * 1.15; sc.near = r * 1.5; sc.far = r * 7;
    sc.updateProjectionMatrix();
    key.shadow.normalBias = r * 0.0015;
    rim.position.copy(sphere.center).add(new THREE.Vector3(0.7, 0.5, -0.9).multiplyScalar(r * 4));
    rim.target.position.copy(sphere.center);
    const showGround = spec.ground !== false;
    shadowPlane.visible = contact.visible = showGround;
    const foot = Math.max(box.max.x - box.min.x, box.max.z - box.min.z);
    shadowPlane.scale.setScalar(r * 6);
    shadowPlane.position.set(sphere.center.x, 0, sphere.center.z);
    contact.scale.setScalar(Math.max(foot * 0.9, r * 0.35));
    contact.position.set((box.min.x + box.max.x) / 2, 0.0005 * r, (box.min.z + box.max.z) / 2);
    renderer.clippingPlanes = spec.clip ? [ground] : [];
    camera.near = r * 0.02; camera.far = r * 30;
    controls.minDistance = r * 0.6; controls.maxDistance = r * 6;
    controls.maxPolarAngle = showGround ? Math.PI * 0.5 - 0.02 : Math.PI;
    reset();
  }

  function fitDistance() {
    const v = THREE.MathUtils.degToRad(camera.fov);
    const h = 2 * Math.atan(Math.tan(v / 2) * camera.aspect);
    return fit.r / Math.sin(Math.min(v, h) / 2) * 1.0;
  }

  function reset(az = 0.55) {
    if (!fit) return;
    const d = fitDistance();
    camera.position.set(fit.centre.x + Math.sin(az) * Math.cos(fit.elev) * d, fit.centre.y + Math.sin(fit.elev) * d, fit.centre.z + Math.cos(az) * Math.cos(fit.elev) * d);
    controls.target.copy(fit.centre);
    camera.updateProjectionMatrix();
    controls.update();
  }

  function clear() {
    if (!current) return;
    scene.remove(current.object);
    current.object.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.isInstancedMesh) o.dispose(); });
    current = null;
  }

  async function load(id) {
    const my = ++token;
    clear();
    const spec = await buildObject(id);
    if (my !== token) return null;
    spec.object.traverse((o) => {
      if (!o.isMesh && !o.isPoints) return;
      for (const m of [].concat(o.material)) studio(m);
      studio(o.customDepthMaterial);
      if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; }
      if (o.isPoints && o.material.uniforms?.uScale) o.material.uniforms.uScale.value *= renderer.getPixelRatio();   // point sizes are in pixels
    });
    current = spec;
    scene.add(spec.object);
    frame(spec);
    await idle();
    if (my !== token) return null;
    return spec;
  }

  function loop() {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.05, clock.getDelta());
    G.uTime.value += dt;
    controls.update(dt);
    renderer.render(scene, camera);
  }

  return {
    renderer,
    async show(id, w, h) {
      size(w, h);
      G.uWind.value = 0.5;
      controls.autoRotate = true;
      if (!live) { live = true; clock.getDelta(); loop(); }
      return load(id);
    },
    resize(w, h) { size(w, h); },
    reset() { reset(); },
    stop() { live = false; cancelAnimationFrame(raf); token++; clear(); renderer.render(scene, camera); },
    // a still for the card: no wind, fixed time, square
    async thumb(id, px) {
      size(px, px);
      G.uWind.value = 0; G.uTime.value = 10;
      const spec = await load(id);
      window.__spec = spec; window.__renderer = renderer; window.__sc = scene; window.__cam = camera;
      renderer.compile(scene, camera);
      for (let i = 0; i < 3; i++) renderer.render(scene, camera);
      await idle();
      renderer.render(scene, camera);
      return canvas.toDataURL('image/png');
    },
  };
}
