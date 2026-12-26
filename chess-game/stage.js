/* The 3D table: board, pieces, clock, lighting, camera, picking and animation.
   Knows nothing about the rules; game.js tells it which piece stands where.
   Units are millimetres. Table and board shaders come from the display set. */
function createStage(THREE, OrbitControls, canvas, geo, opts) {
'use strict';
const FELT = .7, SQ = 55, HALF = SQ * 4, EDGE = 275, THICK = 20, TAU = Math.PI * 2;
const FOOT = [0, 15.7, 17.1, 17.1, 18.8, 19.4, 20.7], TALL = [0, 58, 75, 79, 64, 87, 95], CROWN = [0, 9.2, 19, 10.3, 14.4, 14.3, 13.8];
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v, ease = t => t * t * (3 - 2 * t);
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const markData = new Uint8Array(8 * 16 * 4), markTex = new THREE.DataTexture(markData, 8, 16); markTex.needsUpdate = true;
const contacts = { pcs: { value: Array.from({ length: 40 }, () => new THREE.Vector3(1e5, 1e5, 1)) } };
const contactFn = `uniform vec3 pcs[40];
float contact(vec2 p){float o=1.;for(int i=0;i<40;i++){float d=max(length(p-pcs[i].xy)-pcs[i].z,-3.);o*=1.-.62*exp(-(d+3.)/5.5);}return o;}`;

/* ── Wood ── */
const NOISE = `
float h13(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float vn(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(mix(h13(i),h13(i+vec3(1,0,0)),f.x),mix(h13(i+vec3(0,1,0)),h13(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(h13(i+vec3(0,0,1)),h13(i+vec3(1,0,1)),f.x),mix(h13(i+vec3(0,1,1)),h13(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fb(vec3 p){return vn(p)*.55+vn(p*2.03+7.1)*.3+vn(p*4.1+3.3)*.15;}
/* fade detail finer than a pixel towards its mean */
float fine(vec3 p){vec3 w=fwidth(p);return mix(vn(p),.5,smoothstep(.35,1.1,max(w.x,max(w.y,w.z))));}
`;
function patch(mat, { vert = '', vertMain = '', head = '', color, rough = '', bump = '', occ = '1.', uniforms = {} }) {
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vP;varying vec3 vNo;\n${vert}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvP=position;vNo=normal;\n${vertMain}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vP;varying vec3 vNo;\n${NOISE}${head}`)
      .replace('#include <color_fragment>', `float gloss=0.;float oc=1.;${color}\noc=${occ};`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor=clamp(roughness+gloss,.05,1.);${rough}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${bump}`)
      .replace('#include <aomap_fragment>', `reflectedLight.indirectDiffuse*=oc;reflectedLight.indirectSpecular*=oc*oc;reflectedLight.directDiffuse*=mix(1.,oc,.45);reflectedLight.directSpecular*=mix(1.,oc,.6);
#ifdef USE_CLEARCOAT
 clearcoatSpecularIndirect*=oc*oc;
#endif`);
  };
  mat.customProgramCacheKey = () => color + head + occ;
  return mat;
}
/* Turned timber: growth rings about an off-centre pith, so flanks show long
   straight grain while cones and domes show the cathedral figure. */
const timber = `
 vec3 q=vP+vec3(seed*13.7,seed*41.,seed*7.3);
 vec3 lean=vec3(vP.x+vP.y*.10,vP.y,vP.z+vP.y*.05*sin(seed));
 vec2 pith=vec2(cos(seed*2.4),sin(seed*2.4))*(24.+8.*fract(seed*3.1));
 float rr=length(lean.xz-pith)+3.2*fb(q*vec3(.05,.018,.05))+.6*vn(q*vec3(.3,.05,.3));
 float ph=rr/2.6,ring=fract(ph);ring=smoothstep(0.,.78,ring)*(1.-smoothstep(.86,1.,ring));
 ring=mix(ring,.5,smoothstep(.25,.9,fwidth(ph)));
 ring*=.45+.9*vn(vec3(floor(ph)*3.7,seed,1.));
 float fibre=fine(q*vec3(3.2,.16,3.2)),cloud=fb(q*vec3(.09,.035,.09)+5.);
`;
const pieceWood = (dark, uniforms) => {
  const m = new THREE.MeshPhysicalMaterial(dark
    ? { roughness: .42, clearcoat: .6, clearcoatRoughness: .24, specularIntensity: .8 }
    : { roughness: .5, clearcoat: .4, clearcoatRoughness: .25, specularIntensity: .7 });
  return patch(m, {
    uniforms,
    vert: 'attribute float occ;uniform float grain;varying float vO;varying float seed;',
    vertMain: 'vO=occ;seed=grain;',
    head: 'varying float vO;varying float seed;uniform float rosewood;',
    color: timber + (dark ? `
 vec3 c=mix(vec3(.0085,.0068,.0062),vec3(.019,.0125,.0095),ring*.5+cloud*.5-.15);
 vec3 rose=mix(vec3(.20,.052,.026),vec3(.062,.016,.010),clamp(ring*.75+(cloud-.4)*1.1,0.,1.));
 c=mix(c,rose,rosewood);
 c*=.8+.4*fibre;gloss=(fibre-.5)*.16+ring*.05;` : `
 vec3 c=mix(vec3(.745,.485,.235),vec3(.60,.345,.145),clamp(ring*.62+(cloud-.45)*.9,0.,1.));
 c*=.93+.14*fibre;c=mix(c,c*vec3(1.,.9,.76),(1.-vO)*.8);gloss=(fibre-.5)*.12+ring*.06;`) + 'diffuseColor.rgb=c;',
    occ: 'vO',
  });
};

/* ── Board ── */
function boardGeometry() {
  // square section lofted outwards: playing face, eased arris, side, undercut
  const sec = [[0, 0], [EDGE - 2.2, 0], [EDGE - .6, -.7], [EDGE, -2.4], [EDGE, -12], [EDGE - 9, -THICK], [0, -THICK]];
  const pos = [], nor = [], idx = [];
  for (let s = 0; s < 4; s++) {
    const c = Math.cos(s * Math.PI / 2), q = Math.sin(s * Math.PI / 2);
    for (let i = 0; i < sec.length - 1; i++) {
      const [a, ya] = sec[i], [b, yb] = sec[i + 1], l = Math.hypot(b - a, yb - ya), nx = (ya - yb) / l, ny = (b - a) / l, n = pos.length / 3;
      for (const [r, y, w] of [[a, ya, -1], [a, ya, 1], [b, yb, -1], [b, yb, 1]]) { const X = r, Z = r * w; pos.push(X * c - Z * q, y, X * q + Z * c); nor.push(nx * c, ny, nx * q); }
      idx.push(n, n + 1, n + 2, n + 1, n + 3, n + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  return g;
}
const boardMat = patch(new THREE.MeshPhysicalMaterial({ roughness: .5, clearcoat: .1, clearcoatRoughness: .4, specularIntensity: .45 }), {
  uniforms: { ...contacts, marks: { value: markTex } },
  head: contactFn + `uniform sampler2D marks;
float aaStep(float e,float v){float w=fwidth(v)*.7+1e-4;return smoothstep(e-w,e+w,v);}
float hexd(vec2 p,float r){p=abs(p);return max(dot(p,vec2(.5,.8660254)),p.x)-r;}
/* g.x runs across the grain, g.y along it */
vec3 walnut(vec2 g,float s,out float gl){
 float w=g.x+5.*fb(vec3(g.x*.02,g.y*.006,s))+1.2*vn(vec3(g.x*.1,g.y*.02,s+4.));
 float band=vn(vec3(w*.16,g.y*.002,s)),line=vn(vec3(w*.62,g.y*.004,s+9.)),f=fine(vec3(w*2.6,g.y*.035,s));
 float pore=smoothstep(.70,.86,fine(vec3(w*3.4,g.y*.11,s+2.)));
 vec3 c=mix(vec3(.052,.0215,.0135),vec3(.165,.073,.043),clamp(band*.55+line*.5-.05,0.,1.));
 c*=.82+.36*f;c*=1.-.42*pore;gl=pore*.2+(f-.5)*.12;return c;}
vec3 maple(vec2 g,float s,out float gl){
 float w=g.x+6.*fb(vec3(g.x*.02,g.y*.008,s));
 float band=vn(vec3(w*.11,g.y*.002,s)),line=vn(vec3(w*.5,g.y*.004,s+9.)),f=fine(vec3(w*2.4,g.y*.05,s));
 float fleck=smoothstep(.74,.9,fine(vec3(g.x*1.3,g.y*.28,s+5.)));
 vec3 c=mix(vec3(.72,.49,.275),vec3(.56,.345,.17),clamp(band*.6+line*.45-.2,0.,1.));
 c*=.94+.12*f;c*=1.-.09*fleck;gl=(f-.5)*.1;return c;}`,
  color: `
 vec2 p=vP.xz;vec2 a=abs(p);float m=max(a.x,a.y);vec3 c;float g1,g2;
 if(m<${HALF}.){
  vec2 id=floor(p/${SQ}.),l=fract(p/${SQ}.);float s=h13(vec3(id,3.))*60.;
  vec2 g=p+vec2(h13(vec3(id,1.)),h13(vec3(id,2.)))*400.;
  bool dk=mod(id.x+id.y,2.)>.5;
  c=dk?walnut(g,s,g1):maple(g,s,g1);
  c*=.93+.14*h13(vec3(id,8.));gloss=g1;
  vec2 e=min(l,1.-l)*${SQ}.;float w=fwidth(p.x)+fwidth(p.y);
  c*=1.-.35*(1.-smoothstep(.05,.22+w*.5,min(e.x,e.y)))/(1.+w*2.);
 }else{
  bool side=a.x>a.y;
  vec2 g=side?vec2(p.x+vP.y*1.3,p.y):vec2(p.y+vP.y*1.3,p.x);
  c=walnut(g+vec2(0.,777.),side?sign(p.x)*7.+20.:sign(p.y)*9.+50.,g1);gloss=g1;
  float mi=abs(a.x-a.y);c*=1.-.55*(1.-smoothstep(.1,.45+fwidth(mi),mi))/(1.+fwidth(mi)*2.);
  c=mix(vec3(.006,.005,.005),c,aaStep(${HALF + 1.8},m));
  if(vP.y>-.1){float hx=1.-aaStep(0.,hexd(vec2(p.x,a.y-247.),4.6));
   vec3 hc=p.y>0.?maple(p,3.,g2):vec3(.008,.007,.007);c=mix(c,hc,hx);}
 }
 if(m<${HALF}.&&vP.y>-.1){
  ivec2 q=ivec2(floor(p/${SQ}.)+4.);vec2 l=(fract(p/${SQ}.)-.5)*${SQ}.;float w=fwidth(p.x)+fwidth(p.y)+.2;
  vec4 t=texelFetch(marks,q,0),k=texelFetch(marks,q+ivec2(0,8),0);
  float lum=dot(c,vec3(.3,.59,.11));
  c=mix(c,t.rgb*(.55+lum*1.1),t.a);
  float dd=length(l),bx=max(abs(l.x),abs(l.y));
  float dot_=(1.-smoothstep(7.-w,7.+w,dd))*k.r,ring_=smoothstep(22.-w,22.+w,dd)*(1.-smoothstep(25.5-w,25.5+w,dd))*k.g;
  c=mix(c,vec3(.02,.10,.16),max(dot_,ring_)*.82);
  c=mix(c,vec3(.02,.22,.42),smoothstep(23.6-w,23.6+w,bx)*k.b);
 }
 diffuseColor.rgb=c;`,
  occ: 'vNo.y>.5?contact(vP.xz):smoothstep(-26.,-4.,vP.y)',
});


/* ── Renderer and light ── */
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, opts.small ? 1.75 : 2));
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 1, 40, 6000), controls = new OrbitControls(camera, canvas);
Object.assign(controls, { enableDamping: true, dampingFactor: .09, minDistance: 220, maxDistance: 3400, maxPolarAngle: 1.45, enablePan: false });
{
  const env = new THREE.Scene(); env.background = new THREE.Color(.17, .18, .2);
  const card = (w, h, x, y, z, i, t = [1, 1, 1]) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(...t).multiplyScalar(i), side: 2 })); m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m); };
  card(7, 5, -2, 9, 1, 5.5, [1, .98, .95]); card(1.6, 8, -9, 4, 4, 9, [1, .97, .92]); card(1.4, 7, 9, 4, -3, 6, [.9, .95, 1]); card(6, 2, 1, 3.5, 10, 1.6); card(6, 2, 0, 3.5, -10, 1.8); card(40, 40, 0, -6, 0, .32);
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(env, .02).texture;
}
const key = new THREE.DirectionalLight(0xfff1de, 2.7), rim = new THREE.DirectionalLight(0xdfe9ff, .7);
key.position.set(-420, 760, 160); key.castShadow = true; key.shadow.mapSize.setScalar(opts.small ? 2048 : 4096);
key.shadow.radius = opts.small ? 2 : 3.5; key.shadow.bias = -.0004; key.shadow.normalBias = .6;
Object.assign(key.shadow.camera, { left: -470, right: 470, top: 500, bottom: -500, near: 200, far: 1500 });
rim.position.set(500, 380, -500); scene.add(key, rim);

const tableTone = { value: new THREE.Color() };
const table = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2), patch(new THREE.MeshStandardMaterial({ roughness: .85, transparent: true }), {
  uniforms: { ...contacts, tone: tableTone }, head: contactFn + 'uniform vec3 tone;',
  color: 'diffuseColor.rgb=tone;diffuseColor.a=1.-smoothstep(250.,1150.,length(vP.xz));',
  occ: `min(contact(vP.xz),1.-.8*exp(-max(length(max(abs(vP.xz)-${EDGE - 8}.,0.)),0.)/14.))`,
}));
table.position.y = -THICK; table.receiveShadow = true;
const board = new THREE.Mesh(boardGeometry(), boardMat); board.castShadow = board.receiveShadow = true;
scene.add(table, board);

/* Coordinates inlaid in the frame, readable from both seats. */
const coords = (() => {
  const c = document.createElement('canvas'), n = c.width = c.height = 2048, g = c.getContext('2d'), k = n / (EDGE * 2);
  const paint = () => { g.clearRect(0, 0, n, n); g.font = `600 ${15 * k}px "Zilla Slab",Rockwell,Georgia,serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#e2bd86';
  for (const turn of [0, 1]) { g.save(); g.translate(n / 2, n / 2); if (turn) g.rotate(Math.PI); for (let i = 0; i < 8; i++) { const a = (i - 3.5) * SQ * k, j = turn ? 7 - i : i; g.fillText('abcdefgh'[j], a, 236 * k); g.fillText(String(turn ? i + 1 : 8 - i), -236 * k, a); } g.restore(); } };
  paint();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  document.fonts?.load('600 40px "Zilla Slab"').then(() => { paint(); t.needsUpdate = true; dirty = 2; }, () => {});
  const m = new THREE.Mesh(new THREE.PlaneGeometry(EDGE * 2, EDGE * 2).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: .6, polygonOffset: true, polygonOffsetFactor: -2 }));
  m.position.y = .12; m.receiveShadow = true; scene.add(m); return m;
})();

/* ── Digital clock ── */
const clock = (() => {
  const g = new THREE.Group(), W = 168, H = 62, D = 62, c = document.createElement('canvas'); c.width = 1024; c.height = 288;
  const s = new THREE.Shape(); s.moveTo(-D / 2, 0); s.lineTo(D / 2, 0); s.lineTo(D / 2 - 3, 13); s.lineTo(D / 2 - 26, H - 6); s.quadraticCurveTo(D / 2 - 29, H, D / 2 - 35, H); s.lineTo(-D / 2 + 5, H); s.quadraticCurveTo(-D / 2, H, -D / 2, H - 5);
  const body = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: W - 4, bevelSize: 2, bevelThickness: 2, bevelSegments: 4, curveSegments: 8 }).translate(0, 0, -W / 2 + 2).rotateY(-Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: 0x23272d, roughness: .5, clearcoat: .25, clearcoatRoughness: .4 }));
  const a = Math.atan2(23, H - 19), glass = new THREE.CanvasTexture(c); glass.colorSpace = THREE.SRGBColorSpace; glass.anisotropy = 8;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(146, 41), new THREE.MeshPhysicalMaterial({ map: glass, roughness: .3, clearcoat: .7, clearcoatRoughness: .08, emissive: 0xffffff, emissiveMap: glass, emissiveIntensity: .28 }));
  face.rotation.x = -a; face.position.set(0, 34.4, D / 2 - 12.6 + 1.9);
  const bar = new THREE.Group(), b = new THREE.Mesh(new THREE.CapsuleGeometry(4.6, W - 26, 6, 16).rotateZ(Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: 0xcfd4da, roughness: .4, clearcoat: .3 }));
  b.scale.z = 1.5; bar.add(b); bar.position.set(0, H + 3.4, -9);
  for (const m of [body, b]) m.castShadow = m.receiveShadow = true; g.add(body, face, bar); g.position.set(0, -THICK, -392); scene.add(g);
  const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', '-': 'g' };
  let last = '';
  function draw(l, r, run) {
    const id = l + r + run; if (id === last) return false; last = id; const q = c.getContext('2d'); q.fillStyle = '#9fae9c'; q.fillRect(0, 0, 1024, 288);
    const digits = (t, x0) => {
      const w = 76, h = 150, th = 19, y = 78; let x = x0;
      const bars = { a: [th * .6, 0, w - th * 1.2, th], g: [th * .6, h / 2 - th / 2, w - th * 1.2, th], d: [th * .6, h - th, w - th * 1.2, th], f: [0, th * .6, th, h / 2 - th * .9], b: [w - th, th * .6, th, h / 2 - th * .9], e: [0, h / 2 + th * .3, th, h / 2 - th * .9], c: [w - th, h / 2 + th * .3, th, h / 2 - th * .9] };
      q.save(); for (const ch of t) { if (ch === ':' || ch === '.') { q.fillStyle = '#1a211c'; if (ch === ':') q.fillRect(x + 2, y + 42, 17, 17); q.fillRect(x + 2, y + (ch === ':' ? 96 : h - 17), 17, 17); x += 36; continue; }
        for (const k in bars) { q.fillStyle = (SEG[ch] || '').includes(k) ? '#1a211c' : 'rgba(26,33,28,.055)'; const v = bars[k]; q.beginPath(); q.roundRect(x + v[0], y + v[1], v[2], v[3], 6); q.fill(); } x += w + 20; } q.restore();
    };
    digits(l.padStart(5), 40); digits(r.padStart(5), 562); q.fillStyle = '#1a211c'; q.fillRect(508, 24, 4, 240); q.font = '600 34px "Zilla Slab",Georgia,serif'; q.textAlign = 'center'; q.fillText('White', 250, 52); q.fillText('Black', 772, 52);
    if (run) { const x = (run < 0 ? 250 : 772) + 76; q.beginPath(); q.moveTo(x - 20, 22); q.lineTo(x + 20, 22); q.lineTo(x, 50); q.fill(); }
    glass.needsUpdate = true; return true;
  }
  let tilt = 0; return { g, bar, draw, press(d) { tilt = d; }, step() { const d = tilt * .055 - bar.rotation.z; if (Math.abs(d) < .001) return false; bar.rotation.z += d * .45; return true; } };
})();

/* ── Pieces ── */
const GEO = [null, ...geo.map(g => { const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.BufferAttribute(g.P, 3)); b.setAttribute('normal', new THREE.BufferAttribute(g.N, 3)); b.setAttribute('occ', new THREE.BufferAttribute(g.A, 1)); b.setIndex(new THREE.BufferAttribute(g.I, 1)); b.computeBoundingSphere(); return b; })];
const feltMat = new THREE.MeshStandardMaterial({ color: 0x101312, roughness: 1 }), PAD = FOOT.map(r => r && new THREE.CylinderGeometry(r - .8, r - .8, FELT, 48).translate(0, FELT / 2, 0));
const rosewood = { value: 0 }, men = []; let count = 0;
function man(type, col, extra) {
  const g = new THREE.Group(), m = new THREE.Mesh(GEO[type], pieceWood(!!col, { grain: { value: 1 + (count++ * 3.77) % 9 }, rosewood }));
  m.castShadow = m.receiveShadow = true; g.add(m, new THREE.Mesh(PAD[type], feltMat)); scene.add(g);
  const face = type === 2 ? (col ? 1 : -1) * Math.PI / 2 : type === 3 ? (col ? -1 : 1) * Math.PI / 2 + .5 : 0;
  const o = { type, col, g, extra, sq: -1, slot: -1, ry: face + (Math.random() - .5) * .16, anim: null, tip: 0 }; g.rotation.y = o.ry; men.push(o); return o;
}
const spot = sq => new THREE.Vector3(((sq & 7) - 3.5) * SQ, 0, (3.5 - (sq >> 4)) * SQ);
/* Captured men stay with whoever took them, in the order they fell. On a wide
   screen they line that player's right-hand side of the board, from their own
   corner; on a narrow one they stand in a row along that player's edge. */
const ROW = 318, SIDE = 300; let wideTable = false;
function layTrays(quick) {
  for (const col of [0, 8]) {
    const side = col ? 1 : -1; let x = -272;
    men.filter(o => o.col === col && o.slot >= 0).sort((a, b) => a.slot - b.slot).forEach((o, i) => {
      o.slot = i; const w = FOOT[o.type]; x += w; const p = wideTable ? new THREE.Vector3(SIDE * side, -THICK, -x * side) : new THREE.Vector3(x * side, -THICK, ROW * side); x += w + 1.2;
      if (quick) { o.anim = null; o.g.position.copy(p); o.g.visible = true; }
      else if (o.fresh) sendTo(o, p, { lift: 125, dur: 620, delay: o.fresh - 1 });
      else if ((o.anim ? o.anim.to : o.g.position).distanceTo(p) > .5) sendTo(o, p, { lift: 0, dur: 300 });
      o.fresh = 0;
    });
  }
}

let dirty = 3, shadows = true;
function sendTo(o, p, { dur = 420, lift = 7, delay = 0, done, hide } = {}) {
  if (calm.matches || document.hidden) dur = delay = 0;
  o.g.visible = true; o.anim = { t: performance.now() + delay, dur, from: o.g.position.clone(), to: p, lift, done, hide }; dirty = 2;
}
/* Rearrange the men to match a board. Known moves are honoured first, then
   nearest matching men are used, spares come from the captured pile, and new
   men appear only for a second queen and the like. */
function sync(bd, moved = [], { quick, onland, dropped } = {}) {
  const need = new Map(); for (let s = 0; s < 120; s++) if (!(s & 136) && bd[s]) need.set(s, bd[s]);
  const free = new Set(men), at = new Map(); const fits = (o, p) => o.type === (p & 7) && o.col === (p & 8);
  const take = (o, s) => { at.set(o, s); free.delete(o); need.delete(s); };
  for (const [f, t] of moved) { const o = men.find(o => o.sq === f && free.has(o)); if (o && need.has(t) && fits(o, need.get(t))) take(o, t); }
  for (const o of men) if (o.sq >= 0 && free.has(o) && need.has(o.sq) && fits(o, need.get(o.sq))) take(o, o.sq);
  for (const [s, p] of [...need]) {
    const c = [...free].filter(o => fits(o, p)), v = spot(s); c.sort((a, b) => (a.sq < 0) - (b.sq < 0) || !!a.extra - !!b.extra || a.g.position.distanceTo(v) - b.g.position.distanceTo(v));
    let o = c[0]; if (!o) { o = man(p & 7, p & 8, true); o.g.position.set(560, -THICK, (p & 8 ? -1 : 1) * 160); } take(o, s);
  }
  let k = 0; const moves = [];
  for (const o of men) {
    if (o.tip) { o.tip = 0; o.g.rotation.set(0, o.ry, 0); o.g.position.y = 0; }
    if (at.has(o)) {
      const s = at.get(o), was = o.sq; o.sq = s; o.slot = -1; if (was === s && !o.anim && !(dropped && o === held0)) { const d = o.g.position; if (d.y === 0) continue; }
      moves.push([o, was]);
    } else if (o.sq >= 0 || o.slot < 0) {
      if (o.extra) { if (o.sq >= 0) sendTo(o, new THREE.Vector3(560, -THICK, o.g.position.z), { lift: 120, dur: quick ? 0 : 520, hide: true }); else o.g.visible = false; o.sq = -1; continue; }
      const from = o.sq; o.sq = -1; o.slot = 100 + men.filter(m => m.slot >= 100).length; o.fresh = from >= 0 && moved.length === 1 && dropped ? 1 : 61; k++;
    }
  }
  layTrays(quick);
  moves.forEach(([o, was], i) => {
    const p = spot(o.sq); p.x += (Math.random() - .5) * 2; p.z += (Math.random() - .5) * 2;
    if (quick) { o.anim = null; o.g.position.copy(p); o.g.visible = true; return; }
    const drop = dropped && o === held0, hop = o.type === 2 ? 98 : was < 0 ? 120 : o.type === 4 && moved.length > 1 ? 112 : 7;
    sendTo(o, p, { lift: drop ? 0 : hop, dur: drop ? 130 : was < 0 ? 620 : 300 + Math.min(p.distanceTo(o.g.position), 400) * .55, delay: drop ? 0 : (k ? 130 : 0) + (o.type === 4 && moved.length > 1 ? 260 : 0), done: i === 0 || moved.length > 1 ? onland : null });
  });
  held0 = null; dirty = 3; shadows = true;
}
function tipKing(col) { const o = men.find(o => o.type === 6 && o.col === col); if (o) { 
  // fall towards whichever side has the most room
  const c = o.sq, room = d => { let n = 0; for (let i = 1; i < 3; i++) { const q = c + d * i; if (q & 136) { n += i === 1 ? .6 : 1; continue; } if (men.some(m => m.sq === q)) break; n++; } return n; };
  o.fall = [1, -1, 16, -16].map(d => [room(d), d]).sort((a, b) => b[0] - a[0])[0][1]; o.tipT = performance.now() + 500; o.tip = .001; dirty = 2; } }
const settled = () => !men.some(o => o.anim || o.tip && o.tip < 1);

/* ── Marks on the squares, and arrows ── */
function mark({ last = [], picked = -1, targets = [], captures = [], check = -1, cursor = -1 } = {}) {
  markData.fill(0); const px = (s, r = 0) => ((r + 7 - (s >> 4)) * 8 + (s & 7)) * 4, tint = (s, r, g, b, a) => { const i = px(s); markData[i] = r; markData[i + 1] = g; markData[i + 2] = b; markData[i + 3] = a; };
  for (const s of last) tint(s, 215, 92, 8, 112); if (check >= 0) tint(check, 225, 20, 10, 165); if (picked >= 0) tint(picked, 40, 130, 190, 140);
  for (const s of targets) markData[px(s, 8)] = 255; for (const s of captures) markData[px(s, 8) + 1] = 255; if (cursor >= 0) markData[px(cursor, 8) + 2] = 255;
  markTex.needsUpdate = true; dirty = Math.max(dirty, 1);
}
const arrows = new THREE.Group(); scene.add(arrows);
function arrow(list) {
  for (const a of arrows.children) { a.geometry.dispose(); a.material.dispose(); } arrows.clear();
  for (const [f, t, tone = 0x1f8f5f] of list) {
    const a = spot(f), b = spot(t), L = a.distanceTo(b) - 12, s = new THREE.Shape(); s.moveTo(16, -5.5); s.lineTo(L - 24, -5.5); s.lineTo(L - 24, -15); s.lineTo(L, 0); s.lineTo(L - 24, 15); s.lineTo(L - 24, 5.5); s.lineTo(16, 5.5);
    const m = new THREE.Mesh(new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: tone, transparent: true, opacity: .8, depthWrite: false }));
    m.position.set(a.x, 1.2, a.z); m.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x); m.renderOrder = 2; arrows.add(m);
  }
  dirty = Math.max(dirty, 1);
}

/* ── Camera ── */
let seat = 0, view = 'seat', fly = null, clockOn = true;
/* Move in until the board, both rows of captured men and the clock just fit. */
/* the 3D clock is left out where it would only shrink the board (the times still show) */
const clockVisible = () => clockOn && view !== 'top' && (wideTable || camera.aspect < 1);
const probe = new THREE.PerspectiveCamera(30, 1, 40, 9000);
function goal() {
  const s = seat ? -1 : 1, r = camera.aspect, H = canvas.clientHeight || 1, top = view === 'top', roomy = wideTable;
  const tilt = top ? .002 : !roomy && r >= 1 ? .58 : clamp(.3 + (r - .5) * .5, .3, .72), lo = -1 + (roomy ? 20 : 116) / H, hi = 1 - (roomy ? (r > 1.3 ? 16 : 100) : r < 1 ? 116 : 134) / H, wide = .985;
  const pts = [[275, 0, 275], [275, 0, -275], [30, 78, -192]]; pts.push(...(roomy ? [[SIDE + 19, 0, 272], [SIDE + 19, 30, -262]] : [[272, 0, ROW + 20], [272, 60, -ROW]])); if (clockVisible()) pts.push(roomy ? [67, 34, -345] : [84, 48, -400]);
  probe.aspect = r; probe.updateProjectionMatrix(); const v = new THREE.Vector3(); let z = 0, near = 500, far = 3300;
  const place = d => { probe.position.set(0, d * Math.cos(tilt), s * (z + d * Math.sin(tilt))); probe.lookAt(0, 0, s * z); probe.updateMatrixWorld(); };
  const span = () => { let x = 0, a = 9, b = -9; for (const [px, py, pz] of pts) { v.set(px, py, s * pz).project(probe); x = Math.max(x, Math.abs(v.x)); a = Math.min(a, v.y); b = Math.max(b, v.y); } return [x, a, b]; };
  for (let i = 0; i < 22; i++) {
    const d = (near + far) / 2; let q; for (let j = 0; j < 5; j++) { place(d); q = span(); z -= ((q[1] + q[2]) - (lo + hi)) / 2 * d * .268 / Math.cos(tilt); } place(d); q = span();
    if (q[0] <= wide && q[2] - q[1] <= hi - lo) far = d; else near = d;
  }
  return [[0, far * Math.cos(tilt), s * (z + far * Math.sin(tilt))], [0, 0, s * z]];
}
function look(v = view, quick) {
  view = v; clock.g.visible = clockVisible(); const [p, t] = goal(), P = new THREE.Vector3(...p), T = new THREE.Vector3(...t); clock.g.rotation.y = seat ? Math.PI : 0; { const z = wideTable ? 338 : 392; clock.g.position.z = seat ? z : -z; clock.g.scale.setScalar(wideTable ? .8 : 1); } shadows = true; dirty = 3;
  if (quick || calm.matches) { fly = null; camera.position.copy(P); controls.target.copy(T); controls.update(); return; }
  const a = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target)), b = new THREE.Spherical().setFromVector3(P.clone().sub(T));
  if (b.theta - a.theta > Math.PI) b.theta -= TAU; if (a.theta - b.theta > Math.PI + 1e-6) b.theta += TAU; fly = { t: performance.now(), a, b, c: controls.target.clone(), T };
}

/* ── Picking and dragging ── */
const ray = new THREE.Raycaster(), box = new THREE.Box3(), hitP = new THREE.Vector3(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function aim(e) { const r = canvas.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), camera); }
function onSquare(y = 0) { plane.constant = -y; const p = ray.ray.intersectPlane(plane, hitP); if (!p || Math.abs(p.x) >= HALF || Math.abs(p.z) >= HALF) return -1; return (7 - Math.floor((p.z + HALF) / SQ)) * 16 + Math.floor((p.x + HALF) / SQ); }
/* squares under the pointer, most likely first: the man it touches, then the square itself */
function under(e) {
  aim(e); const l = [];
  for (const o of men) if (o.sq >= 0) { const q = o.g.position, F = FOOT[o.type] * .86, C = CROWN[o.type] * .84; // a broad foot and a slimmer body, so men behind stay reachable
    for (const [R, a, b] of [[F, 0, 17], [C, 17, TALL[o.type]]]) { box.min.set(q.x - R, q.y + a, q.z - R); box.max.set(q.x + R, q.y + b, q.z + R); const h = ray.ray.intersectBox(box, hitP); if (h) { l.push([h.distanceTo(camera.position), o.sq]); break; } } }
  l.sort((a, b) => a[0] - b[0]); const r = l.map(x => x[1]), s = onSquare(); if (s >= 0 && !r.includes(s)) r.push(s); return r;
}
let held = null, held0 = null, down = null;
canvas.addEventListener('pointerdown', e => {
  if (e.button || down) return; fly = null; const l = under(e), g = opts.canGrab(l); down = { x: e.clientX, y: e.clientY, l, g, id: e.pointerId, moved: false };
  if (g >= 0) { controls.enabled = false; canvas.setPointerCapture(e.pointerId); }
}, true);
canvas.addEventListener('pointermove', e => {
  if (!down) { if (e.pointerType === 'mouse') canvas.style.cursor = opts.canGrab(under(e)) >= 0 ? 'pointer' : 'grab'; return; }
  if (e.pointerId !== down.id) return;
  if (!down.moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 7) { down.moved = true; if (down.g >= 0) { held = men.find(o => o.sq === down.g); if (held) { held.anim = null; opts.onGrab(down.g); canvas.style.cursor = 'grabbing'; } } }
  if (held) { aim(e); plane.constant = -26; const p = ray.ray.intersectPlane(plane, hitP); if (p) { held.g.position.set(clamp(p.x, -420, 420), 24, clamp(p.z, -330, 330)); dirty = 2; shadows = true; } const s = onSquare(26); if (s !== down.over) opts.onHover(down.over = s); }
});
const drop = e => {
  if (!down || e.pointerId !== down.id) return; const d = down; down = null; controls.enabled = true; canvas.style.cursor = '';
  if (held) { const o = held; held = null; held0 = o; aim(e); const s = e.type === 'pointerup' ? onSquare(26) : -1; if (!opts.onDrop(d.g, s)) { held0 = null; sendTo(o, spot(o.sq), { dur: 220, lift: 12 }); } }
  else if (!d.moved && e.type === 'pointerup') opts.onTap(d.l);
};
canvas.addEventListener('pointerup', drop); canvas.addEventListener('pointercancel', drop);
controls.addEventListener('change', () => { dirty = Math.max(dirty, 1); });

/* ── Frame ── */
function resize() { const r = canvas.parentElement.getBoundingClientRect(); if (!r.width || !r.height) return; renderer.setSize(r.width, r.height, false); camera.aspect = r.width / r.height; camera.updateProjectionMatrix(); const w = camera.aspect > 1.08; if (w !== wideTable) { wideTable = w; layTrays(true); } look(view, true); }
new ResizeObserver(resize).observe(canvas.parentElement);
function frame(now) {
  requestAnimationFrame(frame); now = performance.now(); let landed = null;
  for (const o of men) {
    const a = o.anim; if (a) {
      const t = a.dur ? clamp((now - a.t) / a.dur) : 1, k = ease(t); dirty = 2; shadows = true; if (now < a.t && a.dur) continue;
      o.g.position.lerpVectors(a.from, a.to, k); o.g.position.y += a.lift * Math.min(1, Math.sin(Math.PI * t) * 1.35);
      if (t >= 1) { o.g.position.copy(a.to); o.anim = null; if (a.hide) o.g.visible = false; if (a.done) (landed ||= []).push(a.done); }
    } else if (o.tip && o.tip < 1) { // topple about the edge of the foot, ending on its side
      const t = clamp((now - o.tipT) / 900); if (t > 0) { const R = FOOT[6], bounce = t < .72 ? (t / .72) ** 2.4 : 1 - .06 * Math.sin((t - .72) / .28 * Math.PI), A = bounce * (Math.PI / 2 + .09), p = spot(o.sq), dx = o.fall === 1 ? 1 : o.fall === -1 ? -1 : 0, dz = o.fall === 16 ? -1 : o.fall === -16 ? 1 : 0, k = R * (1 - Math.cos(A)); o.g.rotation.set(dz * A, 0, -dx * A); o.g.position.set(p.x + dx * k, R * Math.sin(A), p.z + dz * k); o.tip = Math.max(t, .001); if (t >= 1) opts.onThud(); } dirty = 2; shadows = true;
    }
  }
  if (clock.step()) { dirty = 2; shadows = true; }
  if (fly) { const t = clamp((now - fly.t) / 1000), k = ease(t), m = (a, b) => a + (b - a) * k; controls.target.lerpVectors(fly.c, fly.T, k); camera.position.setFromSpherical(new THREE.Spherical(m(fly.a.radius, fly.b.radius), m(fly.a.phi, fly.b.phi), m(fly.a.theta, fly.b.theta))).add(controls.target); dirty = 2; if (t === 1) fly = null; }
  controls.update();
  if (dirty > 0) {
    dirty--; const v = contacts.pcs.value; let i = 0;
    for (const o of men) if (o.g.visible && i < v.length) { const p = o.g.position, h = o.slot >= 0 ? p.y + THICK : Math.max(p.y, 0); if (o.tip > .5) v[i++].set(p.x + (Math.abs(o.fall) === 1 ? o.fall * 45 : 0), p.z - (Math.abs(o.fall) === 16 ? o.fall / 16 * 45 : 0), 12); else v[i++].set(p.x, p.z, FOOT[o.type] - h * .9); }
    while (i < v.length) v[i++].set(1e5, 1e5, 1);
    if (shadows) { renderer.shadowMap.needsUpdate = true; shadows = false; } renderer.render(scene, camera);
  }
  if (landed) for (const f of landed) f();
}
function evening(on) {
  tableTone.value.setRGB(...(on ? [.055, .062, .075] : [.35, .405, .485])); key.color.set(on ? 0xffd6a0 : 0xfff1de); key.intensity = on ? 3 : 2.7; rim.intensity = on ? .35 : .7; scene.environmentIntensity = on ? .24 : .5; dirty = 2;
}
/* small portraits of the men for buttons and captured rows */
function portraits() {
  const out = {}, s = new THREE.Scene(), c = new THREE.PerspectiveCamera(18, 1, 10, 2000), k = key.clone(), r = rim.clone(), d = document.createElement('canvas'), pr = renderer.getPixelRatio(); d.width = d.height = 128;
  k.castShadow = false; k.position.set(-300, 500, 500); s.add(k, r); s.environment = scene.environment; s.environmentIntensity = .7; renderer.setPixelRatio(1); renderer.setSize(128, 128, false); c.position.set(0, 90, 345); c.lookAt(0, 46, 0);
  const far = contacts.pcs.value.length; for (const col of [0, 8]) for (let t = 1; t < 7; t++) { const m = new THREE.Mesh(GEO[t], pieceWood(!!col, { grain: { value: 4 }, rosewood })); if (t === 2) m.rotation.y = -.35; s.add(m); renderer.render(s, c); const g = d.getContext('2d'); g.clearRect(0, 0, 128, 128); g.drawImage(renderer.domElement, 0, 0); out[t | col] = d.toDataURL(); s.remove(m); m.material.dispose(); }
  renderer.setPixelRatio(pr); resize(); return out;
}
for (const col of [0, 8]) for (const [t, n] of [[6, 1], [5, 1], [4, 2], [3, 2], [2, 2], [1, 8]]) for (let i = 0; i < n; i++) man(t, col);
evening(false); resize(); requestAnimationFrame(frame);
return { sync, mark, arrow, look, evening, tipKing, portraits, settled, clock: { draw(...a) { if (clock.draw(...a)) dirty = Math.max(dirty, 1); }, press: d => { clock.press(d); dirty = 2; }, show: v => { clockOn = v; clock.g.visible = clockVisible(); shadows = true; dirty = 2; } },
  coords: v => { coords.visible = v; dirty = 2; }, rosewood: v => { rosewood.value = v ? 1 : 0; dirty = 2; }, setSeat(s, quick) { seat = s; look(view, quick); }, zoom(k) { const v = camera.position.clone().sub(controls.target); v.setLength(clamp(v.length() * k, controls.minDistance, controls.maxDistance)); camera.position.copy(controls.target).add(v); dirty = 2; },
  screen(sq, h = 0) { const p = spot(sq).setY(h).project(camera), r = canvas.getBoundingClientRect(); return [r.left + (p.x + 1) / 2 * r.width, r.top + (1 - p.y) / 2 * r.height]; }, get seat() { return seat; }, get view() { return view; }, men, scene, camera, controls };
}
