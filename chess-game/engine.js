/* Chess rules and a computer opponent, with no dependencies.
   ChessKit() returns the rules; the same source is run inside a Web Worker for
   thinking (see the message handler at the end).

   Squares are 0x88: rank * 16 + file, a1 = 0. A piece is type | colour, with
   types P1 N2 B3 R4 Q5 K6 and colour 0 for White, 8 for Black.
   A move is from | to << 7 | promotion << 14 | flag << 17 | captured << 20. */
function ChessKit() {
  'use strict';
  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const P = 1, N = 2, B = 3, R = 4, Q = 5, K = 6, LET = '.PNBRQK';
  const EP = 1, CASTLE = 2, DOUBLE = 4;
  const from = m => m & 127, to = m => m >> 7 & 127, promo = m => m >> 14 & 7, flag = m => m >> 17 & 7, taken = m => m >> 20 & 15;
  const STEP = { 2: [31, 33, 14, 18, -31, -33, -14, -18], 3: [15, 17, -15, -17], 4: [1, -1, 16, -16], 5: [1, -1, 16, -16, 15, 17, -15, -17], 6: [1, -1, 16, -16, 15, 17, -15, -17] };
  const name = s => 'abcdefgh'[s & 7] + ((s >> 4) + 1), square = t => (t.charCodeAt(1) - 49) * 16 + t.charCodeAt(0) - 97;
  const RIGHTS = new Uint8Array(128).fill(15); RIGHTS[0] = 13; RIGHTS[7] = 14; RIGHTS[4] = 12; RIGHTS[112] = 7; RIGHTS[119] = 11; RIGHTS[116] = 3;   // 1 K, 2 Q, 4 k, 8 q

  let seed = 1804289383; const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed | 0; };
  const ZL = new Int32Array(16 * 128).map(rnd), ZH = new Int32Array(16 * 128).map(rnd), CL = new Int32Array(16).map(rnd), CH = new Int32Array(16).map(rnd), EL = new Int32Array(128).map(rnd), EH = new Int32Array(128).map(rnd), SL = rnd(), SH = rnd();

  /* Piece-square values, a8 first, middlegame then endgame (the public PeSTO set). */
  const VAL = [[0, 82, 337, 365, 477, 1025, 0], [0, 94, 281, 297, 512, 936, 0]], PH = [0, 0, 1, 1, 2, 4, 0];
  const PST = [[
    [0,0,0,0,0,0,0,0,98,134,61,95,68,126,34,-11,-6,7,26,31,65,56,25,-20,-14,13,6,21,23,12,17,-23,-27,-2,-5,12,17,6,10,-25,-26,-4,-4,-10,3,3,33,-12,-35,-1,-20,-23,-15,24,38,-22,0,0,0,0,0,0,0,0],
    [-167,-89,-34,-49,61,-97,-15,-107,-73,-41,72,36,23,62,7,-17,-47,60,37,65,84,129,73,44,-9,17,19,53,37,69,18,22,-13,4,16,13,28,19,21,-8,-23,-9,12,10,19,17,25,-16,-29,-53,-12,-3,-1,18,-14,-19,-105,-21,-58,-33,-17,-28,-19,-23],
    [-29,4,-82,-37,-25,-42,7,-8,-26,16,-18,-13,30,59,18,-47,-16,37,43,40,35,50,37,-2,-4,5,19,50,37,37,7,-2,-6,13,13,26,34,12,10,4,0,15,15,15,14,27,18,10,4,15,16,0,7,21,33,1,-33,-3,-14,-21,-13,-12,-39,-21],
    [32,42,32,51,63,9,31,43,27,32,58,62,80,67,26,44,-5,19,26,36,17,45,61,16,-24,-11,7,26,24,35,-8,-20,-36,-26,-12,-1,9,-7,6,-23,-45,-25,-16,-17,3,0,-5,-33,-44,-16,-20,-9,-1,11,-6,-71,-19,-13,1,17,16,7,-37,-26],
    [-28,0,29,12,59,44,43,45,-24,-39,-5,1,-16,57,28,54,-13,-17,7,8,29,56,47,57,-27,-27,-16,-16,-1,17,-2,1,-9,-26,-9,-10,-2,-4,3,-3,-14,2,-11,-2,-5,2,14,5,-35,-8,11,2,8,15,-3,1,-1,-18,-9,10,-15,-25,-31,-50],
    [-65,23,16,-15,-56,-34,2,13,29,-1,-20,-7,-8,-4,-38,-29,-9,24,2,-16,-20,6,22,-22,-17,-20,-12,-27,-30,-25,-14,-36,-49,-1,-27,-39,-46,-44,-33,-51,-14,-14,-22,-46,-44,-30,-15,-27,1,7,-8,-64,-43,-16,9,8,-15,36,12,-54,8,-28,24,14],
  ], [
    [0,0,0,0,0,0,0,0,178,173,158,134,147,132,165,187,94,100,85,67,56,53,82,84,32,24,13,5,-2,4,17,17,13,9,-3,-7,-7,-8,3,-1,4,7,-6,1,0,-5,-1,-8,13,8,8,10,13,0,2,-7,0,0,0,0,0,0,0,0],
    [-58,-38,-13,-28,-31,-27,-63,-99,-25,-8,-25,-2,-9,-25,-24,-52,-24,-20,10,9,-1,-9,-19,-41,-17,3,22,22,22,11,8,-18,-18,-6,16,25,16,17,4,-18,-23,-3,-1,15,10,-3,-20,-22,-42,-20,-10,-5,-2,-20,-23,-44,-29,-51,-23,-15,-22,-18,-50,-64],
    [-14,-21,-11,-8,-7,-9,-17,-24,-8,-4,7,-12,-3,-13,-4,-14,2,-8,0,-1,-2,6,0,4,-3,9,12,9,14,10,3,2,-6,3,13,19,7,10,-3,-9,-12,-3,8,10,13,3,-7,-15,-14,-18,-7,-1,4,-9,-15,-27,-23,-9,-23,-5,-9,-16,-5,-17],
    [13,10,18,15,12,12,8,5,11,13,13,11,-3,3,8,3,7,7,7,5,4,-3,-5,-3,4,3,13,1,2,1,-1,2,3,5,8,4,-5,-6,-8,-11,-4,0,-5,-1,-7,-12,-8,-16,-6,-6,0,2,-9,-9,-11,-3,-9,2,3,-1,-5,-13,4,-20],
    [-9,22,22,27,27,19,10,20,-17,20,32,41,58,25,30,0,-20,6,9,49,47,35,19,9,3,22,24,45,57,40,57,36,-18,28,19,47,31,34,39,23,-16,-27,15,6,9,17,10,5,-22,-23,-30,-16,-16,-23,-36,-32,-33,-28,-22,-43,-5,-32,-20,-41],
    [-74,-35,-18,-18,-11,15,4,-17,-12,17,14,17,17,38,23,11,10,17,23,15,20,45,44,13,-8,22,24,27,26,33,26,3,-18,-4,21,24,27,23,9,-11,-19,-3,11,21,23,16,7,-9,-27,-11,4,13,14,4,-5,-17,-53,-34,-21,-11,-28,-14,-24,-43],
  ]];
  const MG = new Int16Array(16 * 128), EG = new Int16Array(16 * 128);
  for (let t = 1; t < 7; t++) for (let s = 0; s < 64; s++) {
    const sq = (s >> 3) * 16 + (s & 7);
    for (const [T, g] of [[MG, 0], [EG, 1]]) { T[t << 7 | sq] = VAL[g][t] + PST[g][t - 1][s ^ 56]; T[(t | 8) << 7 | sq] = -(VAL[g][t] + PST[g][t - 1][s]); }
  }

  function Position(initial) {
    const bd = new Uint8Array(128), kings = [4, 116], hist = [], KL = new Int32Array(4096), KH = new Int32Array(4096);
    let side = 0, castle = 0, ep = -1, half = 0, full = 1, lo = 0, hi = 0, mg = 0, eg = 0, phase = 0;
    const put = (s, p) => { bd[s] = p; const i = p << 7 | s; lo ^= ZL[i]; hi ^= ZH[i]; mg += MG[i]; eg += EG[i]; phase += PH[p & 7]; };
    const lift = s => { const p = bd[s], i = p << 7 | s; bd[s] = 0; lo ^= ZL[i]; hi ^= ZH[i]; mg -= MG[i]; eg -= EG[i]; phase -= PH[p & 7]; };

    function load(f) {
      const [b, s = 'w', c = '-', e = '-', h = '0', n = '1'] = f.trim().split(/\s+/), rows = b.split('/');
      if (rows.length !== 8) throw new Error('A FEN needs eight ranks.');
      bd.fill(0); hist.length = 0; lo = hi = mg = eg = phase = 0; const count = [0, 0];
      rows.forEach((row, i) => {
        let x = 0;
        for (const ch of row) {
          if (ch >= '1' && ch <= '8') { x += +ch; continue; }
          const t = LET.indexOf(ch.toUpperCase()); if (t < 1 || x > 7) throw new Error('That FEN has a rank that does not add up.');
          const col = ch === ch.toUpperCase() ? 0 : 8, sq = (7 - i) * 16 + x++;
          if (t === P && (i === 0 || i === 7)) throw new Error('Pawns cannot stand on the first or last rank.');
          put(sq, t | col); if (t === K) { kings[col >> 3] = sq; count[col >> 3]++; }
        }
        if (x !== 8) throw new Error('That FEN has a rank that does not add up.');
      });
      if (count[0] !== 1 || count[1] !== 1) throw new Error('Each side needs exactly one king.');
      side = s === 'b' ? 8 : 0; castle = 0;
      if (c.includes('K') && bd[4] === K && bd[7] === R) castle |= 1; if (c.includes('Q') && bd[4] === K && bd[0] === R) castle |= 2;
      if (c.includes('k') && bd[116] === 14 && bd[119] === 12) castle |= 4; if (c.includes('q') && bd[116] === 14 && bd[112] === 12) castle |= 8;
      ep = /^[a-h][36]$/.test(e) ? square(e) : -1;
      if (ep >= 0 && !epPossible(ep, side)) ep = -1;
      half = +h || 0; full = +n || 1;
      lo ^= CL[castle]; hi ^= CH[castle]; if (ep >= 0) { lo ^= EL[ep]; hi ^= EH[ep]; } if (side) { lo ^= SL; hi ^= SH; }
      if (attacked(kings[side ? 0 : 1], side)) throw new Error('The side to move could capture the king.');
      KL[0] = lo; KH[0] = hi;
    }
    /* is there a pawn of `by` able to take on e? */
    const epPossible = (e, by) => { const d = by ? 16 : -16, p = P | by; return !(e + d + 1 & 136) && bd[e + d + 1] === p || !(e + d - 1 & 136) && bd[e + d - 1] === p; };
    function fen() {
      let o = '';
      for (let r = 7; r >= 0; r--) { let g = 0; for (let f = 0; f < 8; f++) { const p = bd[r * 16 + f]; if (!p) { g++; continue; } if (g) o += g; g = 0; o += p & 8 ? LET[p & 7].toLowerCase() : LET[p]; } if (g) o += g; if (r) o += '/'; }
      return `${o} ${side ? 'b' : 'w'} ${(castle & 1 ? 'K' : '') + (castle & 2 ? 'Q' : '') + (castle & 4 ? 'k' : '') + (castle & 8 ? 'q' : '') || '-'} ${ep >= 0 ? name(ep) : '-'} ${half} ${full}`;
    }
    function attacked(s, by) {
      const d = by ? 16 : -16;
      let t = s + d + 1; if (!(t & 136) && bd[t] === (P | by)) return true; t = s + d - 1; if (!(t & 136) && bd[t] === (P | by)) return true;
      for (const o of STEP[2]) { t = s + o; if (!(t & 136) && bd[t] === (N | by)) return true; }
      for (let i = 0; i < 8; i++) {
        const o = STEP[5][i], sl = i < 4 ? R | by : B | by; t = s + o;
        if (t & 136) continue; if (bd[t] === (K | by)) return true;
        while (!(t & 136)) { const p = bd[t]; if (p) { if (p === sl || p === (Q | by)) return true; break; } t += o; }
      }
      return false;
    }
    const check = () => attacked(kings[side >> 3], side ^ 8);
    /* pseudo-legal moves; `noisy` limits it to captures and promotions */
    function gen(out, noisy) {
      let n = 0; const up = side ? -16 : 16, last = side ? 0 : 7, home = side ? 6 : 1;
      for (let s = 0; s < 120; s++) {
        if (s & 136) { s += 7; continue; }
        const p = bd[s]; if (!p || (p & 8) !== side) continue; const t = p & 7;
        if (t === P) {
          let d = s + up;
          if (!bd[d]) {
            if (d >> 4 === last) for (let q = Q; q > P; q--) out[n++] = s | d << 7 | q << 14;
            else if (!noisy) { out[n++] = s | d << 7; if (s >> 4 === home && !bd[d + up]) out[n++] = s | d + up << 7 | DOUBLE << 17; }
          }
          for (let k = -1; k < 2; k += 2) {
            d = s + up + k; if (d & 136) continue; const v = bd[d];
            if (v && (v & 8) !== side) { if (d >> 4 === last) for (let q = Q; q > P; q--) out[n++] = s | d << 7 | q << 14 | v << 20; else out[n++] = s | d << 7 | v << 20; }
            else if (d === ep) out[n++] = s | d << 7 | EP << 17 | (P | side ^ 8) << 20;
          }
          continue;
        }
        const st = STEP[t], slide = t > N && t < K;
        for (let i = 0; i < st.length; i++) {
          let d = s + st[i];
          while (!(d & 136)) { const v = bd[d]; if (v) { if ((v & 8) !== side) out[n++] = s | d << 7 | v << 20; break; } if (!noisy) out[n++] = s | d << 7; if (!slide) break; d += st[i]; }
        }
        if (t === K && !noisy) {
          const o = side ? 8 : 0, k = side ? castle >> 2 : castle, r = side ? 112 : 0, x = side ^ 8;
          if (k & 1 && !bd[r + 5] && !bd[r + 6] && !attacked(r + 4, x) && !attacked(r + 5, x)) out[n++] = s | r + 6 << 7 | CASTLE << 17;
          if (k & 2 && !bd[r + 1] && !bd[r + 2] && !bd[r + 3] && !attacked(r + 4, x) && !attacked(r + 3, x)) out[n++] = s | r + 2 << 7 | CASTLE << 17;
        }
      }
      return n;
    }
    function make(m) {
      const f = from(m), t = to(m), p = bd[f], fl = flag(m), v = taken(m);
      hist.push(m, castle, ep, half, lo, hi);
      if (v) lift(fl === EP ? t + (side ? 16 : -16) : t);
      lift(f); put(t, promo(m) ? promo(m) | side : p);
      if ((p & 7) === K) kings[side >> 3] = t;
      if (fl === CASTLE) { const r = (t & 7) === 6 ? [t + 1, t - 1] : [t - 2, t + 1]; lift(r[0]); put(r[1], R | side); }
      lo ^= CL[castle]; hi ^= CH[castle]; castle &= RIGHTS[f] & RIGHTS[t]; lo ^= CL[castle]; hi ^= CH[castle];
      if (ep >= 0) { lo ^= EL[ep]; hi ^= EH[ep]; } ep = -1;
      side ^= 8; lo ^= SL; hi ^= SH; if (!side) full++;
      if (fl === DOUBLE) { const e = f + t >> 1; if (epPossible(e, side)) { ep = e; lo ^= EL[e]; hi ^= EH[e]; } }
      half = v || (p & 7) === P ? 0 : half + 1;
      const h = hist.length / 6; KL[h] = lo; KH[h] = hi;
      return !attacked(kings[side ? 0 : 1], side);
    }
    function undo() {
      const h1 = hist.pop(), l1 = hist.pop(), hf = hist.pop(), e = hist.pop(), c = hist.pop(), m = hist.pop();
      if (!side) full--; side ^= 8; const f = from(m), t = to(m), fl = flag(m), v = taken(m);
      if (fl === CASTLE) { const r = (t & 7) === 6 ? [t + 1, t - 1] : [t - 2, t + 1]; lift(r[1]); put(r[0], R | side); }
      const p = promo(m) ? P | side : bd[t]; lift(t); put(f, p); if ((p & 7) === K) kings[side >> 3] = f;
      if (v) put(fl === EP ? t + (side ? 16 : -16) : t, v);
      castle = c; ep = e; half = hf; lo = l1; hi = h1; return m;
    }
    function pass() { hist.push(0, castle, ep, half, lo, hi); if (ep >= 0) { lo ^= EL[ep]; hi ^= EH[ep]; } ep = -1; side ^= 8; lo ^= SL; hi ^= SH; half++; const h = hist.length / 6; KL[h] = lo; KH[h] = hi; }
    function unpass() { hi = hist.pop(); lo = hist.pop(); half = hist.pop(); ep = hist.pop(); castle = hist.pop(); hist.pop(); side ^= 8; }
    /* how many earlier times this position has stood on the board */
    function repeats() { const h = hist.length / 6; let n = 0; for (let i = h - 2; i >= 0 && i >= h - half; i -= 2) if (KL[i] === lo && KH[i] === hi) n++; return n; }
    function moves() { const a = [], n = gen(a, false), o = []; for (let i = 0; i < n; i++) { if (make(a[i])) o.push(a[i]); undo(); } return o; }
    function san(m, legal = moves()) {
      const f = from(m), t = to(m), p = bd[f] & 7; let s;
      if (flag(m) === CASTLE) s = (t & 7) === 6 ? 'O-O' : 'O-O-O';
      else if (p === P) s = (taken(m) ? name(f)[0] + 'x' : '') + name(t) + (promo(m) ? '=' + LET[promo(m)] : '');
      else {
        const r = legal.filter(q => q !== m && to(q) === t && (bd[from(q)] & 7) === p); let d = '';
        if (r.length) d = r.every(q => (from(q) & 7) !== (f & 7)) ? name(f)[0] : r.every(q => from(q) >> 4 !== f >> 4) ? name(f)[1] : name(f);
        s = LET[p] + d + (taken(m) ? 'x' : '') + name(t);
      }
      make(m); if (check()) s += moves().length ? '+' : '#'; undo(); return s;
    }
    const bare = s => s.replace(/[+#!?=]/g, '').replace(/0/g, 'O').replace(/e\.?p\.?$/, '');
    const parse = s => { const l = moves(), b = bare(s); return l.find(m => bare(san(m, l)) === b) ?? l.find(m => name(from(m)) + name(to(m)) + (promo(m) ? LET[promo(m)].toLowerCase() : '') === s.toLowerCase()); };
    /* neither side could ever mate: K v K, K+minor v K, or only same-coloured bishops */
    function dead() { let n = 0, b = [0, 0]; for (let s = 0; s < 120; s++) { if (s & 136) continue; const t = bd[s] & 7; if (!t || t === K) continue; if (t === N) n++; else if (t === B) b[(s >> 4) + s & 1]++; else return false; } return n ? n === 1 && !b[0] && !b[1] : !b[0] || !b[1]; }
    const lone = col => { for (let s = 0; s < 120; s++) if (!(s & 136) && bd[s] && (bd[s] & 8) === col && (bd[s] & 7) !== K) return false; return true; };
    function status() {
      const any = moves().length > 0, c = check(), r = repeats();
      if (!any) return c ? { over: true, score: side ? '1-0' : '0-1', why: 'checkmate' } : { over: true, score: '½-½', why: 'stalemate' };
      if (dead()) return { over: true, score: '½-½', why: 'insufficient material' };
      if (r >= 4) return { over: true, score: '½-½', why: 'fivefold repetition' };
      if (half >= 150) return { over: true, score: '½-½', why: 'the 75-move rule' };
      return { over: false, check: c, claim: r >= 2 ? 'threefold repetition' : half >= 100 ? 'the 50-move rule' : null };
    }

    /* ── Evaluation, from the side to move, in centipawns ── */
    const files = [new Uint8Array(10), new Uint8Array(10)], lead = [new Uint8Array(10), new Uint8Array(10)], back = [new Uint8Array(10), new Uint8Array(10)], PASS = [0, 5, 10, 18, 38, 70, 120, 0];
    function evaluate() {
      let m = mg, e = eg; const bish = [0, 0], danger = [0, 0], hits = [0, 0];
      for (let c = 0; c < 2; c++) { files[c].fill(0); lead[c].fill(0); back[c].fill(9); }
      for (let s = 16; s < 104; s++) { if (s & 136) { s += 7; continue; } const p = bd[s]; if ((p & 7) !== P) continue; const c = p >> 3, f = (s & 7) + 1, r = c ? 7 - (s >> 4) : s >> 4; files[c][f]++; if (r > lead[c][f]) lead[c][f] = r; if (r < back[c][f]) back[c][f] = r; }
      for (let s = 0; s < 120; s++) {
        if (s & 136) { s += 7; continue; } const p = bd[s]; if (!p) continue;
        const c = p >> 3, t = p & 7, g = c ? -1 : 1, f = (s & 7) + 1, o = c ^ 1;
        if (t === P) {
          const r = c ? 7 - (s >> 4) : s >> 4, front = 7 - r;   // enemy pawns ahead would have rank (theirs) below `front`
          if (files[c][f] > 1) { m -= g * 5; e -= g * 11; } if (!files[c][f - 1] && !files[c][f + 1]) { m -= g * 8; e -= g * 10; }
          if (back[o][f] >= front && back[o][f - 1] >= front && back[o][f + 1] >= front) {
            const ahead = s + (c ? -16 : 16); let b = PASS[r]; if (bd[ahead]) b >>= 1;
            const near = q => Math.max(Math.abs((q >> 4) - (ahead >> 4)), Math.abs((q & 7) - (ahead & 7)));
            m += g * (b >> 1); e += g * (b + (r > 3 ? (near(kings[o]) * 5 - near(kings[c]) * 3) * (r - 3) >> 1 : 0));
          }
          continue;
        }
        if (t === K) {
          if (phase > 8) { const u = c ? -16 : 16; let sh = 0; for (let k = -1; k < 2; k++) { const a = s + u + k; if (!(a & 136)) { if (bd[a] === (P | c << 3)) sh += 10; else if (!(a + u & 136) && bd[a + u] === (P | c << 3)) sh += 5; } if (f + k > 0 && f + k < 9 && !files[c][f + k]) sh -= 9; } m += g * sh; }
          continue;
        }
        if (t === B) bish[c]++;
        if (t === R) { if (!files[c][f]) { m += g * (files[o][f] ? 12 : 24); e += g * 8; } }
        let mob = 0, near = 0; const st = STEP[t], ek = kings[o];
        for (let i = 0; i < st.length; i++) { let d = s + st[i]; while (!(d & 136)) { const v = bd[d]; if (!v || (v & 8) !== c << 3) mob++; if (Math.abs((d & 7) - (ek & 7)) < 2 && Math.abs((d >> 4) - (ek >> 4)) < 2) near++; if (v || t === N) break; d += st[i]; } }
        if (near) { hits[c]++; danger[c] += near * (t === Q ? 5 : t === R ? 4 : 3); }
        if (t === N) { m += g * (mob - 4) * 4; e += g * (mob - 4) * 3; } else if (t === B) { m += g * (mob - 6) * 4; e += g * (mob - 6) * 4; } else if (t === R) { m += g * (mob - 7) * 2; e += g * (mob - 7) * 4; } else { m += g * (mob - 13); e += g * (mob - 13) * 2; }
      }
      for (let c = 0; c < 2; c++) { const g = c ? -1 : 1; if (bish[c] > 1) { m += g * 28; e += g * 44; } if (hits[c] > 1) m += g * Math.min(danger[c] * danger[c] >> 2, 260); }
      const ph = phase > 24 ? 24 : phase; let v = (m * ph + e * (24 - ph)) / 24 | 0;
      if (phase <= 4) { // an extra minor alone does not win
        const w = v > 0 ? 0 : 1; if (!files[w].some(x => x)) { let mat = 0; for (let s = 0; s < 120; s++) if (!(s & 136) && bd[s] && bd[s] >> 3 === w) mat += [0, 0, 3, 3, 5, 9, 0][bd[s] & 7]; if (mat < 5) v = v / 8 | 0; } }
      return (side ? -v : v) + 10;
    }

    load(initial || START);
    return { bd, load, fen, make, undo, pass, unpass, gen, moves, san, parse, check, attacked, status, repeats, dead, lone, evaluate, kings,
      get side() { return side; }, get half() { return half; }, get full() { return full; }, get lo() { return lo; }, get hi() { return hi; }, get phase() { return phase; }, get ply() { return hist.length / 6; },
      get key() { return fen_key(); } };
    function fen_key() { return fen().split(' ').slice(0, 4).join(' '); }
  }

  /* ── Search: iterative deepening principal-variation search ── */
  const MATE = 30000, TTN = 1 << 20;
  let ttK, ttM, ttD, ttS;
  const VALUE = [0, 100, 320, 330, 500, 950, 20000], STOP = {};
  function Searcher(pos) {
    if (!ttK) { ttK = new Int32Array(TTN); ttM = new Int32Array(TTN); ttD = new Int16Array(TTN); ttS = new Int16Array(TTN); }
    const lists = Array.from({ length: 130 }, () => new Int32Array(256)), scores = Array.from({ length: 130 }, () => new Int32Array(256)), killers = new Int32Array(260), history = new Int32Array(16 * 128), bd = pos.bd;
    let nodes = 0, stopAt = Infinity;
    const tick = () => { if ((++nodes & 1023) === 0 && performance.now() > stopAt) throw STOP; };
    function order(l, s, n, hash, ply) {
      for (let i = 0; i < n; i++) {
        const m = l[i], v = taken(m);
        s[i] = m === hash ? 1e9 : v || promo(m) ? 1e7 + VALUE[v & 7] * 16 + VALUE[promo(m)] * 8 - VALUE[bd[from(m)] & 7] / 8 : m === killers[ply * 2] ? 9e6 : m === killers[ply * 2 + 1] ? 8e6 : history[bd[from(m)] << 7 | to(m)];
      }
    }
    const pick = (l, s, n, i) => { let b = i; for (let j = i + 1; j < n; j++) if (s[j] > s[b]) b = j; const m = l[b]; l[b] = l[i]; const t = s[b]; s[b] = s[i]; s[i] = t; return l[i] = m; };
    /* a cheap test that a capture does not simply lose material */
    const loses = m => { const v = VALUE[taken(m) & 7], a = VALUE[bd[from(m)] & 7]; if (v >= a - 30 || promo(m)) return false; const u = pos.side ? 16 : -16, t = to(m), e = P | pos.side ^ 8; /* defended by a pawn */ const d = -u; return !(t + d + 1 & 136) && bd[t + d + 1] === e || !(t + d - 1 & 136) && bd[t + d - 1] === e; };
    function quiet(alpha, beta, ply) {
      tick(); const inC = pos.check(); let best = -MATE + ply;
      if (!inC) { best = pos.evaluate(); if (best >= beta || ply > 120) return best; if (best > alpha) alpha = best; } else if (ply > 120) return pos.evaluate();
      const l = lists[ply], s = scores[ply], n = pos.gen(l, !inC), stand = best; order(l, s, n, 0, ply);
      for (let i = 0; i < n; i++) {
        const m = pick(l, s, n, i);
        if (!inC && (stand + VALUE[taken(m) & 7] + VALUE[promo(m)] + 200 < alpha || loses(m))) continue;
        if (!pos.make(m)) { pos.undo(); continue; }
        const v = -quiet(-beta, -alpha, ply + 1); pos.undo();
        if (v > best) { best = v; if (v > alpha) { alpha = v; if (v >= beta) break; } }
      }
      return best;
    }
    function search(depth, alpha, beta, ply, canPass) {
      const pv = beta - alpha > 1;
      if (ply) { if (pos.half >= 100 || pos.repeats() || pos.phase < 2 && pos.dead()) return 0; alpha = Math.max(alpha, ply - MATE); beta = Math.min(beta, MATE - ply - 1); if (alpha >= beta) return alpha; }
      const inC = pos.check(); if (inC) depth++;
      if (depth <= 0 || ply > 100) return quiet(alpha, beta, ply);
      tick();
      const ix = pos.lo & TTN - 1, hit = ttK[ix] === pos.hi, hash = hit ? ttM[ix] : 0;
      if (hit && !pv && ttD[ix] >> 2 >= depth) { let v = ttS[ix]; if (v > 29000) v -= ply; else if (v < -29000) v += ply; const b = ttD[ix] & 3; if (b === 0 || b === 1 && v >= beta || b === 2 && v <= alpha) return v; }
      const ev = inC ? 0 : pos.evaluate();
      if (!pv && !inC && Math.abs(beta) < 29000) {
        if (depth < 7 && ev - 85 * depth >= beta) return ev;
        if (canPass && depth > 2 && ev >= beta && pos.phase > 2) { pos.pass(); let v; v = -search(depth - 3 - (depth >> 2), -beta, 1 - beta, ply + 1, false); pos.unpass(); if (v >= beta) return v > 29000 ? beta : v; }
      }
      if (!hash && depth > 5) depth--;
      const l = lists[ply], s = scores[ply], n = pos.gen(l, false), a0 = alpha; order(l, s, n, hash, ply);
      let best = -MATE + ply, bm = 0, k = 0, quiets = 0;
      for (let i = 0; i < n; i++) {
        const m = pick(l, s, n, i), calm = !taken(m) && !promo(m), pc = bd[from(m)];
        if (calm && !pv && !inC && k && best > -29000 && depth < 5) { if (quiets > 4 + depth * depth * 2 || ev + 90 + 90 * depth <= alpha) { quiets++; continue; } }
        if (!pos.make(m)) { pos.undo(); continue; }
        k++; if (calm) quiets++; let v;
        if (k === 1) v = -search(depth - 1, -beta, -alpha, ply + 1, true);
        else {
          let r = 0; if (depth > 2 && k > 3 && calm && !inC) { r = 0.6 + Math.log(depth) * Math.log(k) / 2.1 | 0; if (pv && r) r--; if (s[i] > 7e6 && r) r--; }
          v = -search(depth - 1 - r, -alpha - 1, -alpha, ply + 1, true);
          if (r && v > alpha) v = -search(depth - 1, -alpha - 1, -alpha, ply + 1, true);
          if (v > alpha && v < beta) v = -search(depth - 1, -beta, -alpha, ply + 1, true);
        }
        pos.undo();
        if (v > best) { best = v; bm = m; if (v > alpha) { alpha = v; if (v >= beta) { if (calm) { if (killers[ply * 2] !== m) { killers[ply * 2 + 1] = killers[ply * 2]; killers[ply * 2] = m; } const h = pc << 7 | to(m); history[h] += depth * depth; if (history[h] > 5e6) for (let q = 0; q < history.length; q++) history[q] >>= 1; } break; } } }
      }
      if (!k) return inC ? ply - MATE : 0;
      ttK[ix] = pos.hi; ttM[ix] = bm || hash; ttD[ix] = depth << 2 | (best >= beta ? 1 : best > a0 ? 0 : 2); ttS[ix] = best > 29000 ? best + ply : best < -29000 ? best - ply : best;
      return best;
    }
    function line(first, n) { // follow the table for the expected continuation
      const o = []; let m = first, c = 0;
      while (m && c < n) { const l = pos.moves(); if (!l.includes(m)) break; o.push(m); pos.make(m); c++; if (pos.repeats()) break; const ix = pos.lo & TTN - 1; m = ttK[ix] === pos.hi ? ttM[ix] : 0; }
      while (c--) pos.undo(); return o;
    }
    function think({ ms = 1000, depth = 60 }) {
      const legal = pos.moves(), t0 = performance.now(), base = pos.ply; let best = legal[0] || 0, score = 0, done = 0; stopAt = t0 + ms; nodes = 0;
      if (!best) return { move: 0, score: pos.check() ? -MATE : 0, depth: 0, pv: [], nodes };
      try {
        for (let d = 1; d <= depth; d++) {
          let w = d > 4 ? 30 : 40000, a = Math.max(score - w, -40000 + 1), b = Math.min(score + w, 40000);
          for (;;) {
            const v = search(d, a, b, 0, false), ix = pos.lo & TTN - 1;
            if (v > a && v < b) { score = v; if (ttK[ix] === pos.hi && legal.includes(ttM[ix])) best = ttM[ix]; break; }
            if (v >= b && ttK[ix] === pos.hi && legal.includes(ttM[ix])) best = ttM[ix];
            w *= 4; if (v <= a) a = Math.max(v - w, -40000); else b = Math.min(v + w, 40000);
          }
          done = d; if (MATE - Math.abs(score) <= d && d > 2 || performance.now() - t0 > ms * .55 || legal.length === 1 && d > 5) break;
        }
      } catch (e) { if (e !== STOP) throw e; while (pos.ply > base) { lastWasPass() ? pos.unpass() : pos.undo(); } }
      stopAt = Infinity; return { move: best, score, depth: done, pv: line(best, 8), nodes };
    }
    const p0 = pos.pass, u0 = pos.unpass; // remember which plies were null moves, for unwinding after a stop
    const nulls = []; pos.pass = () => { p0(); nulls.push(pos.ply); }; pos.unpass = () => { nulls.pop(); u0(); }; const lastWasPass = () => nulls.length > 0 && nulls[nulls.length - 1] === pos.ply;
    /* weaker play: score every move shallowly, then choose with some looseness */
    function casual(depth, loose) {
      const r = pos.moves().map(m => { pos.make(m); let v; stopAt = performance.now() + 1500; try { v = -search(depth - 1, -40000, 40000, 1, true); } finally { pos.undo(); } return { m, v }; });
      const top = Math.max(...r.map(x => x.v)), w = r.map(x => Math.exp((x.v - top) / loose)); let t = Math.random() * w.reduce((a, b) => a + b, 0), i = 0;
      while (i < r.length - 1 && (t -= w[i]) > 0) i++; return { move: r[i].m, score: r[i].v, depth, pv: [r[i].m], nodes };
    }
    return { think, casual };
  }

  const LEVELS = [
    { name: 'Learner', note: 'Sees one move ahead and errs often', depth: 1, loose: 75 },
    { name: 'Casual', note: 'Takes what is offered, misses tactics', depth: 2, loose: 45 },
    { name: 'Improver', note: 'Spots simple threats', depth: 3, loose: 24 },
    { name: 'Club', note: 'Punishes most mistakes', depth: 4, loose: 9 },
    { name: 'Strong', note: 'Steady and hard to trick', ms: 500, max: 6 },
    { name: 'Expert', note: 'Thinks for about a second', ms: 1100 },
    { name: 'Full strength', note: 'Up to four seconds a move', ms: 4000 },
  ];
  function answer(q) {
    const pos = Position(q.fen); for (const m of q.moves) pos.make(m);
    const s = Searcher(pos), L = q.level != null ? LEVELS[q.level] : null;
    if (L && L.loose) { try { return s.casual(L.depth, L.loose); } catch (e) { if (e !== STOP) throw e; const p = Position(q.fen); for (const m of q.moves) p.make(m); return Searcher(p).think({ ms: 400, depth: L.depth }); } }
    return s.think({ ms: Math.min(q.ms || Infinity, L ? L.ms : Infinity), depth: L && L.max || q.depth || 60 });
  }
  return { START, LET, LEVELS, MATE, EP, CASTLE, from, to, promo, flag, taken, name, square, Position, Searcher, answer };
}
if (typeof module !== 'undefined') module.exports = ChessKit;
