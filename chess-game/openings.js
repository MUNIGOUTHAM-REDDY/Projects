/* Opening names, and the lines the computer may play from memory. */
const OPENINGS = `
King's Pawn|e4
Queen's Pawn|d4
English|c4
Réti|Nf3
Open Game|e4 e5
Italian Game|e4 e5 Nf3 Nc6 Bc4
Giuoco Piano|e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6 O-O O-O Re1 a6
Two Knights|e4 e5 Nf3 Nc6 Bc4 Nf6 d3 Be7 O-O O-O Re1 d6
Two Knights, Main Line|e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Na5 Bb5+ c6 dxc6 bxc6
Evans Gambit|e4 e5 Nf3 Nc6 Bc4 Bc5 b4 Bxb4 c3 Ba5 d4
Ruy Lopez|e4 e5 Nf3 Nc6 Bb5
Ruy Lopez, Morphy Defence|e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O
Ruy Lopez, Closed|e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3
Ruy Lopez, Marshall Attack|e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 O-O c3 d5 exd5 Nxd5 Nxe5 Nxe5 Rxe5 c6
Ruy Lopez, Berlin Defence|e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4 d4 Nd6 Bxc6 dxc6 dxe5 Nf5 Qxd8+ Kxd8
Ruy Lopez, Exchange|e4 e5 Nf3 Nc6 Bb5 a6 Bxc6 dxc6 O-O f6 d4
Scotch Game|e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6 Nxc6 bxc6 e5 Qe7 Qe2 Nd5
Four Knights|e4 e5 Nf3 Nc6 Nc3 Nf6 Bb5 Bb4 O-O O-O d3 d6
Petrov Defence|e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4 d4 d5 Bd3 Nc6 O-O Be7
Philidor Defence|e4 e5 Nf3 d6 d4 exd4 Nxd4 Nf6 Nc3 Be7
Vienna Game|e4 e5 Nc3 Nf6 f4 d5 fxe5 Nxe4
King's Gambit|e4 e5 f4 exf4 Nf3 g5 h4 g4 Ne5
Sicilian Defence|e4 c5
Sicilian, Najdorf|e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e5 Nb3 Be6 f3 Be7
Sicilian, Najdorf, 6.Bg5|e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Bg5 e6 f4 Be7 Qf3 Qc7 O-O-O Nbd7
Sicilian, Dragon|e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3 Bg7 f3 O-O Qd2 Nc6 Bc4 Bd7 O-O-O
Sicilian, Sveshnikov|e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5 Ndb5 d6 Bg5 a6 Na3 b5
Sicilian, Taimanov|e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6 Nc3 Qc7 Be3 a6 Qd2 Nf6
Sicilian, Rossolimo|e4 c5 Nf3 Nc6 Bb5 g6 Bxc6 dxc6 d3 Bg7 h3
Sicilian, Alapin|e4 c5 c3 Nf6 e5 Nd5 d4 cxd4 Nf3 Nc6 cxd4 d6
French Defence|e4 e6 d4 d5
French, Winawer|e4 e6 d4 d5 Nc3 Bb4 e5 c5 a3 Bxc3+ bxc3 Ne7
French, Classical|e4 e6 d4 d5 Nc3 Nf6 e5 Nfd7 f4 c5 Nf3 Nc6 Be3
French, Tarrasch|e4 e6 d4 d5 Nd2 Nf6 e5 Nfd7 Bd3 c5 c3 Nc6 Ne2
French, Advance|e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3 Qb6 a3
Caro-Kann Defence|e4 c6 d4 d5
Caro-Kann, Classical|e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6 Nf3 Nd7
Caro-Kann, Advance|e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 Nd7 O-O
Scandinavian Defence|e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6 Nf3 c6
Pirc Defence|e4 d6 d4 Nf6 Nc3 g6 Nf3 Bg7 Be2 O-O O-O
Alekhine's Defence|e4 Nf6 e5 Nd5 d4 d6 Nf3 dxe5 Nxe5
Queen's Gambit|d4 d5 c4
Queen's Gambit Declined|d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3 Nbd7
Queen's Gambit Declined, Exchange|d4 d5 c4 e6 Nc3 Nf6 cxd5 exd5 Bg5 c6 e3 Be7 Bd3 Nbd7
Queen's Gambit Accepted|d4 d5 c4 dxc4 Nf3 Nf6 e3 e6 Bxc4 c5 O-O a6
Slav Defence|d4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4 Bf5 e3 e6 Bxc4 Bb4
Semi-Slav Defence|d4 d5 c4 c6 Nf3 Nf6 Nc3 e6 e3 Nbd7 Bd3 dxc4 Bxc4 b5
Catalan|d4 Nf6 c4 e6 g3 d5 Bg2 Be7 Nf3 O-O O-O dxc4 Qc2 a6
Nimzo-Indian Defence|d4 Nf6 c4 e6 Nc3 Bb4 e3 O-O Bd3 d5 Nf3 c5 O-O
Nimzo-Indian, Classical|d4 Nf6 c4 e6 Nc3 Bb4 Qc2 O-O a3 Bxc3+ Qxc3 b6
Queen's Indian Defence|d4 Nf6 c4 e6 Nf3 b6 g3 Ba6 b3 Bb4+ Bd2 Be7
King's Indian Defence|d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5 O-O Nc6 d5 Ne7
Grünfeld Defence|d4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4 Nxc3 bxc3 Bg7 Nf3 c5
Benoni Defence|d4 Nf6 c4 c5 d5 e6 Nc3 exd5 cxd5 d6 e4 g6 Nf3 Bg7
Benko Gambit|d4 Nf6 c4 c5 d5 b5 cxb5 a6
Dutch Defence|d4 f5 g3 Nf6 Bg2 g6 Nf3 Bg7 O-O O-O c4 d6
London System|d4 d5 Bf4 Nf6 e3 c5 c3 Nc6 Nd2 e6 Ngf3 Bd6
Colle System|d4 d5 Nf3 Nf6 e3 e6 Bd3 c5 c3
Trompowsky Attack|d4 Nf6 Bg5 Ne4 Bf4 c5
English, Four Knights|c4 e5 Nc3 Nf6 Nf3 Nc6 g3 d5 cxd5 Nxd5 Bg2 Nb6
English, Symmetrical|c4 c5 Nc3 Nc6 g3 g6 Bg2 Bg7 Nf3 Nf6 O-O O-O
Réti Opening|Nf3 d5 c4 e6 g3 Nf6 Bg2 Be7 O-O O-O
King's Indian Attack|Nf3 d5 g3 Nf6 Bg2 c6 O-O Bg4 d3 Nbd7
Bird's Opening|f4 d5 Nf3 Nf6 e3 g6
Larsen's Opening|b3 e5 Bb2 Nc6 e3 d5
Grob's Attack|g4`.trim().split('\n').map(l => { const [n, m] = l.split('|'); return [n, m.split(' ')]; });

/* Index by position, so transpositions are recognised. */
function openingBook(kit) {
  const names = new Map(), replies = new Map(), sole = new Map();
  for (const [title, line] of [...OPENINGS].sort((a, b) => b[1].length - a[1].length)) {
    const p = kit.Position();
    line.forEach((s, i) => {
      const m = p.parse(s); if (!m) throw new Error(`Opening book: ${title}, ${s}`);
      if (!replies.has(p.key)) replies.set(p.key, new Map()); const r = replies.get(p.key); r.set(m, (r.get(m) || 0) + 1);
      p.make(m); if (i === line.length - 1) names.set(p.key, title); else sole.set(p.key, [...sole.get(p.key) || [], title]);
    });
  }
  for (const [k, l] of sole) { // named as soon as one family fits, by its plainest title
    const word = t => t.split(/[ ,]/)[0]; if (!names.has(k) && l.every(t => word(t) === word(l[0]))) { const t = l.sort((a, b) => a.includes(',') - b.includes(',') || a.length - b.length)[0]; if (!t.includes(',') || l.every(x => x === t)) names.set(k, t); }
  }
  return { name: k => names.get(k), reply(k) { const r = replies.get(k); if (!r) return 0; let t = Math.random() * [...r.values()].reduce((a, b) => a + b); for (const [m, w] of r) if ((t -= w) <= 0) return m; return 0; } };
}
if (typeof module !== 'undefined') module.exports = { OPENINGS, openingBook };
