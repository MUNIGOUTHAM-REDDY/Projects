/* The game: turns, computer, clocks, scoresheet, review, sound and saving. */
async function startGame(THREE, OrbitControls, handed) {
'use strict';
const $ = id => document.getElementById(id), kit = ChessKit(), book = openingBook(kit), { from, to, promo, flag, taken, LET, LEVELS } = kit;
const wait = ms => new Promise(r => setTimeout(r, ms)), SAVE = 'tournament-chess-1', store = { get() { try { return JSON.parse(localStorage.getItem(SAVE)); } catch { return null; } }, set(v) { try { localStorage.setItem(SAVE, JSON.stringify(v)); } catch {} } };
const NAMES = { 1: 'pawn', 2: 'knight', 3: 'bishop', 4: 'rook', 5: 'queen', 6: 'king' }, WORTH = [0, 1, 3, 3, 5, 9, 0];
const TIMES = { none: ['No clock', null], '3+2': ['3 min + 2 s', [180, 2]], '5+0': ['5 min', [300, 0]], '10+5': ['10 min + 5 s', [600, 5]], '15+10': ['15 min + 10 s', [900, 10]], '90+30': ['90 min + 30 s', [5400, 30]] };

/* ── Workers ── */
const blobWorker = src => new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
function thinker() { // one engine in its own thread; asking again or stopping abandons the old question
  let w = null, open = null, n = 0;
  const stop = () => { if (open) { w?.terminate(); w = null; open = null; } };
  return { stop, ask(q) {
    stop(); const id = ++n;
    return new Promise((res, rej) => {
      open = id;
      try { w ||= blobWorker(`const kit=(${ChessKit})();onmessage=e=>postMessage(kit.answer(e.data))`); }
      catch { setTimeout(() => { if (open === id) { open = null; res(kit.answer({ ...q, ms: Math.min(q.ms || 500, 500) })); } }, 30); return; }
      w.onmessage = e => { if (open === id) { open = null; res(e.data); } }; w.onerror = e => { open = null; w = null; rej(e); }; w.postMessage(q);
    });
  } };
}
const player = thinker(), analyst = thinker();
const small = Math.min(innerWidth, innerHeight) < 600 || matchMedia('(pointer:coarse)').matches;
async function carveAll() {
  const T = ['pawn', 'knight', 'bishop', 'rook', 'queen', 'king'], out = []; let done = 0; const coarse = small ? 1.7 : 1.25;
  const note = () => $('load').textContent = `Carving the pieces… ${done} of 6`;
  await Promise.all([['knight'], ['king', 'rook'], ['queen', 'bishop', 'pawn']].map(l => new Promise((res, rej) => {
    const w = blobWorker(`const kit=(${PieceKit})();onmessage=e=>{for(const t of e.data[0]){const g=kit.build(t,e.data[1]);postMessage([t,g],[g.P.buffer,g.N.buffer,g.A.buffer,g.I.buffer])}}`);
    let left = l.length; w.onerror = rej; w.onmessage = e => { out[T.indexOf(e.data[0])] = e.data[1]; done++; note(); if (!--left) { w.terminate(); res(); } }; w.postMessage([l, coarse]);
  }))).catch(async () => { const k = PieceKit(); for (const t of T) { out[T.indexOf(t)] = k.build(t, coarse); done++; note(); await wait(20); } });
  return out;
}

/* ── Sound: small resonant knocks, made on the spot ── */
const sound = (() => {
  let ac; const on = () => { if (!P.sound) return null; try { ac ||= new AudioContext(); if (ac.state === 'suspended') ac.resume(); return ac; } catch { return null; } };
  function knock(f, vol, dec = .07, at = 0) {
    const a = on(); if (!a || a.state !== 'running') return; const t = a.currentTime + at, n = a.createBuffer(1, a.sampleRate * .16, a.sampleRate), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / a.sampleRate * 160);
    for (const [k, g] of [[1, 1], [2.3, .5], [4.1, .28]]) { const s = a.createBufferSource(), b = a.createBiquadFilter(), v = a.createGain(); s.buffer = n; b.type = 'bandpass'; b.frequency.value = f * k * (.96 + Math.random() * .08); b.Q.value = 9; v.gain.setValueAtTime(vol * g * 5, t); v.gain.exponentialRampToValueAtTime(.0008, t + dec / Math.sqrt(k) * 2.4); s.connect(b).connect(v).connect(a.destination); s.start(t); }
  }
  const tone = (f, at, len, vol) => { const a = on(); if (!a || a.state !== 'running') return; const t = a.currentTime + at, o = a.createOscillator(), v = a.createGain(); o.frequency.value = f; v.gain.setValueAtTime(0, t); v.gain.linearRampToValueAtTime(vol, t + .012); v.gain.exponentialRampToValueAtTime(.0005, t + len); o.connect(v).connect(a.destination); o.start(t); o.stop(t + len); };
  return { wake: on, move: () => knock(420, .5), take: () => { knock(620, .5, .05); knock(380, .55, .08, .06); }, press: () => knock(1500, .12, .02), thud: () => { knock(240, .8, .12); knock(330, .4, .08, .11); }, check: () => tone(660, .02, .35, .06), end: () => { tone(392, .1, .9, .06); tone(523, .28, 1.1, .06); } };
})();

/* ── State ── */
const P = { sound: true, dots: true, coords: true, bar: false, turn: false, evening: false, rosewood: false, folded: innerWidth <= 860 };   // preferences
const S = { mode: 'cpu', level: 2, human: 0, tc: 'none' };                                                       // how the game is set up
const saved = handed.G ? handed : store.get() || {};
Object.assign(P, saved.P); Object.assign(S, saved.S);
if (!TIMES[S.tc]) S.tc = 'none'; S.level = Math.min(Math.max(S.level | 0, 0), LEVELS.length - 1);
let G, live, shown, V = 0, picked = -1, legal = [], cursor = -1, busy = false, paused = false, hinting = false, lastScore = 0, studying = false, stage, faces, token = 0;
const fresh = (start = kit.START) => ({ start, moves: [], sans: [], marks: [], t: TIMES[S.tc][1] ? [TIMES[S.tc][1][0], TIMES[S.tc][1][0]] : null, clk: [], result: null, review: null });
const save = () => store.set({ P, S, G });
window.claude?.hot?.snapshot?.(() => ({ P, S, G }));

const at = n => { const p = kit.Position(G.start); for (let i = 0; i < n; i++) p.make(G.moves[i]); return p; };
const isCpu = side => S.mode === 'watch' || S.mode === 'cpu' && side !== S.human;
const pairs = m => { const f = from(m), t = to(m); return flag(m) === kit.CASTLE ? [[f, t], (t & 7) === 6 ? [t + 1, t - 1] : [t - 2, t + 1]] : [[f, t]]; };
const colour = c => c ? 'Black' : 'White';
const who = c => S.mode === 'pair' ? colour(c) : isCpu(c) ? `Computer, ${LEVELS[S.level].name.toLowerCase()}` : 'You';

/* ── Showing a position ── */
function refresh(info = {}) {
  const st = shown.status(), m = V ? G.moves[V - 1] : 0;
  const mine = picked >= 0 ? legal.filter(x => from(x) === picked) : [];
  stage.mark({ last: m ? [from(m), to(m)] : [], picked, check: shown.check() ? shown.kings[shown.side >> 3] : -1, targets: P.dots ? mine.filter(x => !taken(x)).map(to) : [], captures: P.dots ? mine.filter(taken).map(to) : [], cursor: info.over ?? cursor });
  /* plates */
  let bal = 0; for (let s = 0; s < 120; s++) if (!(s & 136) && shown.bd[s]) bal += WORTH[shown.bd[s] & 7] * (shown.bd[s] & 8 ? -1 : 1);
  for (const [id, c] of [['near', stage.seat], ['far', stage.seat ^ 8]]) { const e = $(id), b = c ? -bal : bal; e.classList.toggle('turn', !G.result && live.side === c); e.children[0].textContent = who(c); e.children[1].textContent = b > 0 ? `+${b}` : ''; }
  clockFace();
  /* status */
  const back = V < G.moves.length; let t;
  if (studying) t = $('status').textContent; else if (back) t = V ? `After ${Math.ceil(moveNo(V - 1))}${sideAt(V - 1) ? '…' : '.'} ${G.sans[V - 1]}` : 'Start of the game';
  else if (G.result) t = endText(); else if (paused) t = 'Paused. Tap the board to go on.';
  else if (isCpu(live.side)) t = S.mode === 'watch' ? `${colour(live.side)} is thinking` : 'Computer is thinking'; else t = S.mode === 'pair' ? `${colour(live.side)} to move` : 'Your move';
  if (!studying && !back && !G.result && !paused && shown.check()) t = t === 'Your move' ? 'You are in check' : `${t}, in check`;
  if ($('status').textContent !== t) $('status').textContent = t; $('status').classList.toggle('done', !!G.result);
  let name = ''; if (G.start === kit.START) { const p = kit.Position(); name = ''; for (let i = 0; i < Math.min(V, 40); i++) { p.make(G.moves[i]); name = book.name(p.key) || name; } } $('opening').textContent = name;
  /* buttons */
  const over = !!G.result, n = G.moves.length; for (const [id, v] of [['undo', S.mode !== 'watch' ], ['hint', !over && S.mode !== 'watch'], ['draw', !over && S.mode !== 'watch'], ['resign', !over && S.mode !== 'watch'], ['again', over], ['study', over]]) $(id).hidden = !v;
  $('undo').disabled = !n || S.mode === 'cpu' && n < (S.human ? 2 : 1); $('hint').disabled = back || isCpu(live.side) || hinting; $('draw').disabled = back || isCpu(live.side) || n < 2; $('resign').disabled = n < 1; $('study').disabled = studying || n < 2; $('study').textContent = G.review ? 'Analyse again' : 'Analyse game';
  $('draw').textContent = !over && live.status().claim ? 'Claim draw' : 'Offer draw';
  for (const b of $('steps').children) { const g = b.dataset.go; b.disabled = g === 'first' || g === '-1' ? !V : V === n; }
  for (const b of $('moves').querySelectorAll('button')) { const on = +b.dataset.n === V; if (on) { b.setAttribute('aria-current', 'true'); const l = $('moves'), r = b.getBoundingClientRect(), q = l.getBoundingClientRect(); if (r.top < q.top) l.scrollTop -= q.top - r.top; else if (r.bottom > q.bottom) l.scrollTop += r.bottom - q.bottom; } else b.removeAttribute('aria-current'); }
  $('v-top').setAttribute('aria-pressed', stage.view === 'top'); $('v-seat').setAttribute('aria-pressed', stage.view === 'seat');
  verdict(); graph();
}
const base = () => { const p = G.start.split(' '); return { side: p[1] === 'b' ? 8 : 0, n: +p[5] || 1 }; };
const sideAt = i => { const b = base(); return (i & 1 ? 8 : 0) ^ b.side; }, moveNo = i => { const b = base(); return b.n + (i + (b.side ? 1 : 0) >> 1); };
function sheet() {
  const l = $('moves'), GLY = { '?!': 'so', '?': 'bad', '??': 'bad' }; l.replaceChildren(); let li;
  G.sans.forEach((s, i) => {
    if (!li || !sideAt(i)) { li = document.createElement('li'); const n = document.createElement('span'); n.textContent = moveNo(i) + '.'; li.append(n); l.append(li); if (sideAt(i)) li.append(Object.assign(document.createElement('span'), { textContent: '…' })); }
    const b = document.createElement('button'); b.type = 'button'; b.dataset.n = i + 1; b.textContent = s; const g = G.review?.[i + 1]?.mark; if (g) { const e = document.createElement('em'); e.textContent = g; e.className = GLY[g]; b.append(e); } li.append(b);
  });
}
$('moves').onclick = e => { const b = e.target.closest('button'); if (b) go(+b.dataset.n); };
function go(n, { quiet } = {}) {
  n = Math.max(0, Math.min(G.moves.length, n)); if (n === V) return; const step = n - V, m = step === 1 ? G.moves[n - 1] : step === -1 ? G.moves[V - 1] : 0;
  V = n; shown = at(n); picked = -1; legal = n === G.moves.length && !G.result ? shown.moves() : []; stage.arrow([]);
  stage.sync(shown.bd, m ? pairs(m).map(([a, b]) => step > 0 ? [a, b] : [b, a]) : [], { onland: quiet ? null : () => step > 0 && taken(m) ? sound.take() : sound.move() });
  if (G.result?.tip != null && n === G.moves.length) stage.tipKing(G.result.tip);
  refresh(); showBest(); evalBar();
}
$('steps').onclick = e => { const g = e.target.dataset?.go; if (g) { sound.wake(); go(g === 'first' ? 0 : g === 'last' ? G.moves.length : V + +g); } };

/* ── Making moves ── */
const yours = () => !G.result && !busy && V === G.moves.length && !isCpu(live.side) && !studying;
async function attempt(f, t, dropped) {
  let c = legal.filter(m => from(m) === f && to(m) === t); if (!c.length) return false;
  if (c.length > 1) { const p = await askPromotion(live.side); if (!p || !yours()) { stage.sync(shown.bd, []); picked = -1; refresh(); return true; } c = c.filter(m => promo(m) === p); }
  commit(c[0], dropped); return true;
}
function commit(m, dropped) {
  const side = live.side, san = live.san(m), i = side >> 3; hinting = false; analyst.stop(); resume();
  if (G.t) { G.clk[G.moves.length] = [...G.t]; if (G.moves.length > 0) G.t[i] += TIMES[S.tc][1][1]; }
  live.make(m); G.moves.push(m); G.sans.push(san); G.review = null; V = G.moves.length; shown = at(V); picked = -1; stage.arrow([]);
  const st = live.status(); legal = st.over ? [] : live.moves();
  let landed = false; stage.sync(shown.bd, pairs(m), { dropped, onland: () => { taken(m) && !landed ? sound.take() : sound.move(); landed = true; if (st.check) sound.check(); } });
  setTimeout(() => { stage.clock.press(side ? 1 : -1); if (G.t) sound.press(); }, dropped ? 120 : 480);
  sheet(); if (st.over) finish(st.score, st.why, st.why === 'checkmate' ? live.side : null); else { save(); refresh(); evalBar(); next(); }
}
async function next() {
  const me = ++token; if (G.result || paused || !isCpu(live.side)) { if (S.mode === 'pair' && P.turn && !G.result) { await wait(700); if (me === token && stage.seat !== live.side) { stage.setSeat(live.side); refresh(); } } return; }
  const st = live.status(); if (st.claim && (S.mode === 'watch' || lastScore < -20)) return finish('½-½', st.claim);
  const t0 = performance.now(), q = { fen: G.start, moves: [...G.moves], level: S.level }; let r = 0, score = lastScore;
  if (S.level > 0 && G.moves.length < 24 && G.start === kit.START) r = book.reply(live.key);
  if (!r) {
    if (G.t) q.ms = Math.max(60, Math.min(6000, G.t[live.side >> 3] * 1000 / 32 + TIMES[S.tc][1][1] * 600)); if (S.mode === 'watch') q.ms = Math.min(q.ms || 9e9, 1500);
    try { const a = await player.ask(q); if (me !== token) return; r = a.move; score = a.score; } catch (e) { console.error(e); if (me !== token) return; r = legal[Math.random() * legal.length | 0]; }
  }
  const hurry = G.t && G.t[live.side >> 3] < 30; await wait(Math.max(0, (hurry ? 350 : S.mode === 'watch' ? 1100 : 850) - (performance.now() - t0))); if (me !== token || G.result || !live.moves().includes(r)) return;
  lastScore = score; if (V !== G.moves.length) go(G.moves.length, { quiet: true }); commit(r);
}
function finish(score, why, tip = null) {
  token++; player.stop(); G.result = { score, why, tip }; picked = -1; legal = []; if (V !== G.moves.length) go(G.moves.length, { quiet: true });
  if (tip != null) stage.tipKing(tip); setTimeout(sound.end, 700); save(); refresh(); evalBar();
}
function endText() {
  const { score, why } = G.result; if (score === '½-½') return why === 'stalemate' ? 'Stalemate. It’s a draw.' : `Draw by ${why}.`;
  const w = score === '1-0' ? 0 : 8, name = S.mode === 'cpu' ? w === S.human ? 'You win' : 'Computer wins' : `${colour(w)} wins`; return why === 'checkmate' ? `Checkmate. ${name}.` : `${name} ${why}.`;
}

/* ── Clock ── */
const face = t => { t = Math.max(0, t); if (t < 20) return (Math.floor(t * 10) / 10).toFixed(1); const s = Math.ceil(t); return `${s / 60 | 0}:${String(s % 60).padStart(2, '0')}`; };
let tickAt = performance.now();
function clockFace() {
  const run = G.t && !G.result && !paused && G.moves.length ? live.side ? 1 : -1 : 0, past = V < G.moves.length && G.clk[V], t = G.t && (past || G.t);
  for (const [id, c] of [['near', stage.seat], ['far', stage.seat ^ 8]]) { const e = $(id).lastElementChild; e.hidden = !G.t; if (t) { const v = t[c >> 3], x = face(v); if (e.textContent !== x) e.textContent = x; e.classList.toggle('low', v < 20); } }
  if (G.t) stage.clock.draw(face(G.t[0]), face(G.t[1]), run);
}
setInterval(() => {
  const now = performance.now(), dt = (now - tickAt) / 1000; tickAt = now; if (!G?.t || G.result || paused || !G.moves.length || !stage) return;
  const i = live.side >> 3; G.t[i] -= dt;
  if (G.t[i] <= 0) { G.t[i] = 0; const w = live.side ^ 8; live.lone(w) || live.dead() ? finish('½-½', 'time out against a bare king') : finish(w ? '0-1' : '1-0', 'on time'); return; }
  clockFace();
}, 100);
setInterval(() => { if (G?.t && !G.result && G.moves.length && !paused) save(); }, 3000);
function pause() { if (G.t && G.moves.length && !G.result) paused = true; }
function resume() { if (!paused) return false; paused = false; tickAt = performance.now(); return true; }

/* ── Input ── */
const canGrab = l => { if (!stage || !yours()) return -1; for (const s of l) { const p = live.bd[s]; if (p && (p & 8) === live.side) return picked >= 0 && s !== picked && l.some(q => legal.some(m => from(m) === picked && to(m) === q)) ? -1 : s; if (p) return -1; } return -1; };
function tap(l) {
  sound.wake(); if (resume()) { refresh(); next(); } if (!yours()) { if (V < G.moves.length && !G.result) go(G.moves.length); return; } cursor = -1;
  if (picked >= 0 && l[0] === picked) { picked = -1; stage.arrow([]); refresh(); return; } // a second tap puts it back, whatever square lies behind
  if (picked >= 0) { const t = l.find(s => legal.some(m => from(m) === picked && to(m) === s)); if (t != null) { attempt(picked, t); return; } }
  const s = l.find(q => live.bd[q] && (live.bd[q] & 8) === live.side); picked = s == null || s === picked ? -1 : s; stage.arrow([]); refresh();
}
$('c').addEventListener('keydown', e => {
  const D = { ArrowUp: 16, ArrowDown: -16, ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (D) { e.preventDefault(); const d = stage.seat ? -D : D; if (cursor < 0) cursor = stage.seat ? 0x64 : 0x14; else if (!(cursor + d & 136)) cursor += d; const p = shown.bd[cursor]; $('c').setAttribute('aria-label', `${kit.name(cursor)}, ${p ? colour(p & 8) + ' ' + NAMES[p & 7] : 'empty'}`); refresh(); }
  else if ((e.key === 'Enter' || e.key === ' ') && cursor >= 0) { e.preventDefault(); const c = cursor; tap([c]); cursor = c; refresh(); }
  else if (e.key === 'Escape') { picked = -1; refresh(); } else if (e.key === '+' || e.key === '=') stage.zoom(.9); else if (e.key === '-') stage.zoom(1.1);
});
addEventListener('keydown', e => { if (e.target.closest?.('canvas,textarea,input,dialog,select')) return; const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); go(V + d); } });

/* ── Dialogs ── */
function askPromotion(side) {
  const d = $('d-promo'), box = d.querySelector('.men'); box.replaceChildren(); busy = true;
  return new Promise(res => { let v = 0; for (const t of [5, 4, 3, 2]) { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('aria-label', NAMES[t]); const i = new Image(); i.src = faces[t | side]; i.alt = ''; b.append(i); b.onclick = () => { v = t; d.close(); }; box.append(b); } d.onclose = () => { busy = false; res(v); }; d.showModal(); });
}
function confirmed(q) { const d = $('d-ask'); d.querySelector('h2').textContent = q; d.returnValue = 'no'; return new Promise(r => { d.onclose = () => r(d.returnValue === 'yes'); d.showModal(); }); }
const radios = (id, name, list, val) => { const box = $(id); box.replaceChildren(); for (const [v, text, img] of list) { const l = document.createElement('label'), i = document.createElement('input'), s = document.createElement('span'); i.type = 'radio'; i.name = name; i.value = v; i.id = `${name}-${v}`; i.checked = String(v) === String(val); if (img) { const p = new Image(); p.src = img; p.alt = ''; s.append(p); } s.append(text); l.append(i, s); box.append(l); } };
const chosen = n => document.querySelector(`input[name=${n}]:checked`).value;
let sideWish = 'white';
function newDialog() {
  radios('p-mode', 'mode', [['cpu', 'The computer'], ['pair', 'A friend, same screen'], ['watch', 'Watch the computer']], S.mode); radios('p-level', 'level', LEVELS.map((l, i) => [i, l.name]), S.level);
  radios('p-side', 'side', [['white', 'White', faces[6]], ['black', 'Black', faces[14]], ['random', 'Either']], sideWish); radios('p-tc', 'tc', Object.entries(TIMES).map(([k, v]) => [k, v[0]]), S.tc);
  const f = () => { const m = chosen('mode'); $('f-level').hidden = m === 'pair'; $('f-side').hidden = m !== 'cpu'; $('lnote').textContent = LEVELS[chosen('level')].note + '.'; }; $('d-new').onchange = f; f();
  const d = $('d-new'); d.returnValue = 'no'; d.onclose = () => { if (d.returnValue !== 'go') return; S.mode = chosen('mode'); S.level = +chosen('level'); S.tc = chosen('tc'); sideWish = chosen('side'); S.human = sideWish === 'random' ? (Math.random() < .5 ? 0 : 8) : sideWish === 'black' ? 8 : 0; begin(); }; d.showModal();
}
function begin(start) {
  token++; player.stop(); analyst.stop(); studying = false; paused = false; hinting = false; lastScore = 0; G = fresh(start); live = at(0); shown = at(0); V = 0; picked = cursor = -1; const st = live.status(); legal = live.moves();
  sound.wake(); stage.arrow([]); stage.clock.show(!!G.t); stage.setSeat(S.mode === 'cpu' ? S.human : 0); stage.sync(shown.bd, []); sheet(); if (st.over) return finish(st.score, st.why, st.why === 'checkmate' ? live.side : null); save(); refresh(); evalBar(); setTimeout(next, 500);
}
$('new').onclick = newDialog; $('again').onclick = () => { if (S.mode === 'cpu') S.human ^= 8; begin(); };
$('undo').onclick = () => {
  token++; player.stop(); analyst.stop(); hinting = false; let n = G.moves.length - 1; if (S.mode === 'cpu') while (n > 0 && sideAt(n) !== S.human) n--; if (n < 0) return;
  if (G.t && G.clk[n]) G.t = [...G.clk[n]]; G.moves.length = G.sans.length = n; G.clk.length = Math.min(G.clk.length, n); G.result = G.review = null; live = at(n); V = -1; go(n); sheet(); refresh(); save(); next();
};
$('hint').onclick = async () => {
  if (!yours()) return; hinting = true; const me = token; refresh(); $('status').textContent = 'Looking for a good move…';
  try { const r = await analyst.ask({ fen: G.start, moves: [...G.moves], ms: 1200 }); if (me === token && V === G.moves.length && r.move && hinting) { stage.arrow([[from(r.move), to(r.move)]]); hinting = false; refresh(); $('status').textContent = `Try ${live.san(r.move)}`; } } catch {} hinting = false; $('hint').disabled = false;
};
$('draw').onclick = async () => {
  const c = live.status().claim; if (c) return finish('½-½', c);
  if (S.mode === 'pair') { if (await confirmed(`${colour(live.side ^ 8)}, do you accept a draw?`)) finish('½-½', 'agreement'); return; }
  const n = G.moves.length; if (lastScore < -40 && n > 16 || Math.abs(lastScore) <= 20 && n > 60) finish('½-½', 'agreement'); else $('status').textContent = 'The computer plays on.';
};
$('resign').onclick = async () => { const c = S.mode === 'cpu' ? S.human : live.side; if (await confirmed(S.mode === 'cpu' ? 'Resign this game?' : `${colour(c)}, resign this game?`) && !G.result) finish(c ? '1-0' : '0-1', 'by resignation', c); };
$('v-seat').onclick = () => { stage.look('seat'); refresh(); }; $('v-top').onclick = () => { stage.look('top'); refresh(); }; $('v-flip').onclick = () => { stage.setSeat(stage.seat ^ 8); refresh(); evalBar(); };
const TOG = { sound: 'Sound', dots: 'Show where a piece can go', bar: 'Evaluation bar', coords: 'Letters and numbers on the frame', turn: 'Turn the board after each move (two players)', evening: 'Evening light', rosewood: 'Rosewood instead of black pieces' };
for (const k in TOG) { const l = document.createElement('label'), i = document.createElement('input'); i.type = 'checkbox'; i.id = 'o-' + k; i.checked = P[k]; i.onchange = () => { P[k] = i.checked; prefs(k); save(); refresh(); }; l.append(i, TOG[k]); $('toggles').append(l); }
function prefs(k) { document.documentElement.classList.toggle('evening', P.evening); stage.evening(P.evening); stage.coords(P.coords); stage.rosewood(P.rosewood); if (k === 'rosewood') faces = stage.portraits(); $('bar').hidden = !P.bar; if (!k || k === 'bar') evalBar(); }
function fold() { document.querySelector('main').classList.toggle('folded', P.folded); $('fold').textContent = P.folded ? 'Menu' : 'Hide'; $('fold').setAttribute('aria-expanded', !P.folded); }
$('fold').onclick = () => { P.folded = !P.folded; fold(); save(); refresh(); }; fold();
$('opts').onclick = () => $('d-opts').showModal();

/* ── PGN and FEN ── */
function pgn() {
  const d = new Date(), H = { Event: 'Casual game', Site: '?', Date: `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`, Round: '-', White: who(0), Black: who(8), Result: G.result ? G.result.score.replace(/½/g, '1/2') : '*' };
  if (TIMES[S.tc][1]) H.TimeControl = TIMES[S.tc][1].join('+'); if (G.start !== kit.START) { H.SetUp = '1'; H.FEN = G.start; }
  const w = []; G.sans.forEach((s, i) => { if (!sideAt(i)) w.push(moveNo(i) + '.'); else if (!i) w.push(moveNo(i) + '...'); w.push(s + (G.review?.[i + 1]?.mark || '')); }); w.push(H.Result);
  let t = '', line = ''; for (const x of w) { if (line.length + x.length > 78) { t += line.trimEnd() + '\n'; line = ''; } line += x + ' '; } return Object.entries(H).map(([k, v]) => `[${k} "${v}"]`).join('\n') + '\n\n' + t + line.trimEnd();
}
$('share').onclick = () => { $('pgn').value = pgn(); $('perr').textContent = ''; $('d-share').showModal(); };
const copy = async (t, b) => { const o = b.textContent; try { await navigator.clipboard.writeText(t); b.textContent = 'Copied'; } catch { $('pgn').value = t; $('pgn').select(); b.textContent = 'Press Ctrl+C'; } setTimeout(() => b.textContent = o, 1600); };
$('copy').onclick = e => copy(pgn(), e.target); $('copyfen').onclick = e => copy(shown.fen(), e.target);
$('loadpgn').onclick = () => {
  const t = $('pgn').value.trim(); try {
    if (/^[1-8pnbrqkPNBRQK]+\/\S+(\s+[wb].*)?$/.test(t)) { const f = kit.Position(t).fen(); $('d-share').close(); if (S.mode === 'watch') S.mode = 'pair'; if (S.mode === 'cpu') S.human = f.split(' ')[1] === 'b' ? 8 : 0; begin(f); return; }
    const tag = n => t.match(new RegExp(`\\[${n}\\s+"([^"]*)"\\]`))?.[1]; let b = t.replace(/^\s*\[[^\n]*\]\s*$/gm, ' ').replace(/\{[^}]*\}/g, ' ').replace(/;[^\n]*/g, ' '); for (let o; o !== b;) { o = b; b = b.replace(/\([^()]*\)/g, ' '); }
    const p = kit.Position(tag('FEN')), start = p.fen(), ms = [], sans = []; let res = null;
    for (const w of b.replace(/\$\d+/g, ' ').replace(/\d+\.+/g, ' ').split(/\s+/)) { if (!w) continue; if (/^(1-0|0-1|1\/2-1\/2|½-½|\*)$/.test(w)) { res = w; break; } if (/^[?!]+$/.test(w)) continue; const m = p.parse(w); if (!m) throw new Error(`Move ${sans.length + 1}, “${w.slice(0, 12)}”, is not legal there.`); sans.push(p.san(m)); ms.push(m); p.make(m); }
    if (!ms.length) throw new Error('There are no moves in that text.');
    token++; player.stop(); analyst.stop(); studying = false; S.tc = 'none'; S.mode = 'pair'; G = fresh(start); G.moves = ms; G.sans = sans; live = at(ms.length); const st = live.status(); if (st.over) G.result = { score: st.score, why: st.why, tip: st.why === 'checkmate' ? live.side : null }; else if (res && res !== '*') G.result = { score: res.replace(/1\/2/g, '½'), why: res[1] === '/' || res[0] === '½' ? 'agreement' : 'by resignation or on time', tip: null };
    $('d-share').close(); stage.clock.show(false); sheet(); V = -1; go(ms.length); save();
  } catch (e) { $('perr').textContent = e.message; }
};

/* ── Evaluation and review ── */
const chance = cp => 100 / (1 + Math.exp(-.00368208 * cp)), human = cp => Math.abs(cp) > 29000 ? `M${Math.ceil((30000 - Math.abs(cp)) / 2)}` : (Math.abs(cp) / 100).toFixed(1);
let barFor = '';
async function evalBar() {
  if (!P.bar || !stage || hinting || studying) return; const k = shown.fen(), n = V; if (barFor === k) return; barFor = k;
  const put = cp => { const w = chance(cp), b = $('bar').lastElementChild; $('bar').firstElementChild.style.width = w + '%'; b.textContent = human(cp); b.className = cp < 0 ? 'dark' : ''; $('bar').title = `${cp < 0 ? 'Black' : 'White'} is better by ${human(cp)}`; };
  if (G.review?.[n]) return put(G.review[n].cp); if (G.result && n === G.moves.length) return put({ '1-0': 30000, '0-1': -30000 }[G.result.score] || 0);
  try { const s = shown.side, r = await analyst.ask({ fen: G.start, moves: G.moves.slice(0, n), ms: 450 }); if (barFor === k) put(s ? -r.score : r.score); } catch {} if (barFor === k && hinting) barFor = '';
}
$('study').onclick = async () => {
  if (studying) return; studying = true; analyst.stop(); const me = ++token, n = G.moves.length, R = []; refresh();
  for (let i = 0; i <= n; i++) {
    $('status').textContent = `Analysing, ${Math.round(i / (n + 1) * 100)}%`; const p = at(i), st = p.status(); let cp, best = 0;
    if (st.over) cp = { '1-0': 30000, '0-1': -30000 }[st.score] || 0; else { try { const r = await analyst.ask({ fen: G.start, moves: G.moves.slice(0, i), ms: 280 }); cp = p.side ? -r.score : r.score; best = r.move; } catch { cp = R[i - 1]?.cp || 0; } }
    if (me !== token) return; R.push({ cp, best });
  }
  const P0 = p => G.start === kit.START && book.name(p.key);
  for (let i = 1; i <= n; i++) { const w = !sideAt(i - 1), a = chance(R[i - 1].cp), b = chance(R[i].cp), d = R[i - 1].best === G.moves[i - 1] ? 0 : Math.max(0, w ? a - b : b - a); R[i].loss = d; R[i].mark = d >= 15 ? '??' : d >= 10 ? '?' : d >= 5 ? '?!' : ''; }
  G.review = R; studying = false; save(); sheet(); $('status').textContent = ''; refresh(); showBest(); barFor = ''; evalBar();
};
function verdict() {
  const e = $('verdict'), r = G.review; e.hidden = !r; if (!r) return;
  if (V && r[V].mark) { const p = at(V - 1); e.textContent = `${G.sans[V - 1]} was ${{ '??': 'a blunder', '?': 'a mistake', '?!': 'an inaccuracy' }[r[V].mark]}. ${r[V - 1].best ? `${p.san(r[V - 1].best)} was better.` : ''}`; return; }
  const acc = c => { const l = r.slice(1).filter((_, i) => sideAt(i) === c); return l.length ? Math.round(l.reduce((s, x) => s + Math.max(0, Math.min(100, 103.1668 * Math.exp(-.04354 * x.loss) - 3.1669)), 0) / l.length) : 0; }, bad = c => r.slice(1).filter((x, i) => sideAt(i) === c && x.mark === '??').length, say = c => `${colour(c)} ${acc(c)}% accurate, ${bad(c)} blunder${bad(c) === 1 ? '' : 's'}`;
  e.textContent = `${say(0)}. ${say(8)}.`;
}
function showBest() { const r = G.review; if (!r || !V || !r[V].mark || !r[V - 1].best) return; const b = r[V - 1].best; stage.arrow([[from(b), to(b)]]); }
function graph() {
  const g = $('graph'), r = G.review; g.toggleAttribute('hidden', !r); if (!r) return; const w = g.clientWidth || 300, h = g.clientHeight || 74, x = i => i / Math.max(r.length - 1, 1) * w, y = c => h - chance(c) / 100 * h;
  g.setAttribute('viewBox', `0 0 ${w} ${h}`); const dots = r.map((q, i) => q.mark && q.mark !== '?!' ? `<circle cx="${x(i)}" cy="${y(q.cp)}" r="4" fill="#d8402a" stroke="#fff"/>` : '').join('');
  g.innerHTML = `<path d="M0 ${h}${r.map((q, i) => `L${x(i).toFixed(1)} ${y(q.cp).toFixed(1)}`).join('')}L${w} ${h}Z" fill="#fbf3e4"/><path d="M0 ${h / 2}H${w}" stroke="#8e9aa8" stroke-dasharray="3 4"/><path d="M${x(V)} 0V${h}" stroke="#1c6fb8" stroke-width="2"/>${dots}`;
}
$('graph').onclick = e => { const b = $('graph').getBoundingClientRect(); go(Math.round((e.clientX - b.left) / b.width * G.moves.length)); };
new ResizeObserver(() => { if (G?.review) graph(); }).observe($('graph'));

/* ── Open the table ── */
const geo = await carveAll();
try { stage = createStage(THREE, OrbitControls, $('c'), geo, { small, canGrab, onTap: tap, onGrab(s) { sound.wake(); resume(); picked = s; stage.arrow([]); refresh(); }, onHover(s) { refresh({ over: s }); }, onDrop(f, t) { if (t < 0 || t === f || !legal.some(m => from(m) === f && to(m) === t)) { picked = -1; refresh(); return false; } attempt(f, t, true); return true; }, onThud: () => sound.thud() }); }
catch (e) { $('load').textContent = 'This game needs WebGL, which is turned off or missing in this browser.'; throw e; }
faces = stage.portraits(); G = fresh(); live = at(0);
if (saved.G?.moves) { // pick up where the last visit left off, checking every move
  try { const p = kit.Position(saved.G.start); for (const m of saved.G.moves) { if (!p.moves().includes(m)) throw 0; p.make(m); } G = { ...fresh(), ...saved.G }; if (!TIMES[S.tc][1]) G.t = null; } catch { G = fresh(); }
}
live = at(G.moves.length); V = G.moves.length; shown = at(V); legal = G.result ? [] : live.moves(); pause();
stage.setSeat(S.mode === 'cpu' ? S.human : 0, true); stage.sync(shown.bd, [], { quick: true }); stage.clock.show(!!G.t); if (G.result?.tip != null) stage.tipKing(G.result.tip);
prefs(); sheet(); refresh(); $('load').hidden = true; if (S.mode !== 'watch' || G.moves.length === 0) next(); else { paused = true; refresh(); }
window.chess = { stage, kit, get game() { return G; }, begin, S, P, picked: () => picked };   // for tinkering in the console
}
