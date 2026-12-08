// Objects page: a grid of pre-rendered cards; the 3D viewer (and three.js) only loads when a card is opened.
import { OBJECTS, CATEGORIES } from './list.js';

const $ = (s) => document.querySelector(s);
const grid = $('#grid'), chips = $('#chips'), view = $('#viewer');
const params = new URLSearchParams(location.search);
const THUMB = (id) => `assets/thumbs/${id}.webp`;

$('#count').textContent = `${OBJECTS.length} objects`;

// --- Category filter -------------------------------------------------------
let filter = 'All';
const cats = ['All', ...CATEGORIES.filter((c) => OBJECTS.some((o) => o.cat === c))];
for (const c of cats) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'chip'; b.textContent = c;
  const n = c === 'All' ? OBJECTS.length : OBJECTS.filter((o) => o.cat === c).length;
  b.insertAdjacentHTML('beforeend', ` <span>${n}</span>`);
  b.setAttribute('aria-pressed', c === filter);
  b.addEventListener('click', () => {
    filter = c;
    chips.querySelectorAll('.chip').forEach((x) => x.setAttribute('aria-pressed', x === b));
    grid.querySelectorAll('.card').forEach((el) => { el.hidden = c !== 'All' && el.dataset.cat !== c; });
  });
  chips.appendChild(b);
}

// --- Cards -------------------------------------------------------------------
OBJECTS.forEach((o, i) => {
  const a = document.createElement('a');
  a.className = 'card'; a.href = `#${o.id}`; a.dataset.cat = o.cat;
  a.innerHTML = `<div class="thumb"><img src="${THUMB(o.id)}" alt="" width="560" height="560" ${i > 7 ? 'loading="lazy"' : ''} decoding="async"></div>
    <div class="meta"><span class="name">${o.name}</span><span class="cat">${o.cat}</span></div>`;
  a.addEventListener('click', (e) => { e.preventDefault(); open(o.id, true); });
  grid.appendChild(a);
});

// --- Viewer --------------------------------------------------------------------
let viewer = null, viewerP = null;
const getViewer = () => (viewerP ||= import('./objects-viewer.js').then((m) => (viewer = m.createViewer($('#view-canvas')))));
const canvasSize = () => { const c = $('#view-stage'); return [c.clientWidth, c.clientHeight]; };
let openId = null, lastScroll = 0;

async function open(id, push) {
  const o = OBJECTS.find((x) => x.id === id);
  if (!o) return;
  if (push) history.pushState({ id }, '', `#${id}`);
  if (!openId) lastScroll = scrollY;
  openId = id;
  $('#view-name').textContent = o.name;
  $('#view-cat').textContent = o.cat;
  $('#view-src').textContent = o.src;
  $('#view-info').textContent = o.info;
  $('#view-ph').src = THUMB(id);
  view.classList.add('loading');
  view.hidden = false;
  document.body.classList.add('viewing');
  $('#view-back').focus({ preventScroll: true });
  try {
    const v = await getViewer();
    if (openId !== id) return;
    const spec = await v.show(id, ...canvasSize());
    if (openId === id && spec) view.classList.remove('loading');
  } catch (err) {
    console.error(err);
    view.classList.remove('loading');
    view.classList.add('failed');
  }
}
function close(pop) {
  if (!openId) return;
  openId = null;
  view.hidden = true;
  view.classList.remove('failed');
  document.body.classList.remove('viewing');
  viewer?.stop();
  scrollTo(0, lastScroll);
  if (!pop) history.pushState(null, '', location.pathname + location.search);
}
$('#view-back').addEventListener('click', () => (history.state?.id ? history.back() : close(false)));
$('#view-reset').addEventListener('click', () => viewer?.reset());
addEventListener('keydown', (e) => { if (e.key === 'Escape' && openId) $('#view-back').click(); });
addEventListener('popstate', () => { const id = location.hash.slice(1); if (id && OBJECTS.some((o) => o.id === id)) open(id, false); else close(true); });
addEventListener('resize', () => { if (openId && viewer) viewer.resize(...canvasSize()); });

// Deep link: objects.html#fern-lush opens that object.
if (location.hash.length > 1 && !params.has('thumbs')) open(location.hash.slice(1), false);

// Thumbnail rendering (tools/render_thumbs.mjs): objects.html?thumbs
if (params.has('thumbs')) {
  import('./objects-viewer.js').then((m) => {
    const c = document.createElement('canvas');
    c.style.cssText = 'position:fixed;left:0;top:0;width:560px;height:560px;z-index:99';
    document.body.appendChild(c);
    const v = m.createViewer(c, { thumbs: true });
    window.__ids = OBJECTS.map((o) => o.id);
    window.__thumb = (id, px = 560) => v.thumb(id, px);
    window.__ready = true;
  });
}
