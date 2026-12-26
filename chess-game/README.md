# Tournament chess (three.js)

A full chess game using the pieces and board from `../chess-set`. Open `index.html` in a browser
(needs internet for three.js); keep the files in this folder together.

- `engine.js` rules (checked with perft) and the computer opponent, run in a Web Worker
- `openings.js` opening names and the computer's opening book
- `pieces.js` piece geometry, carved in parallel workers
- `stage.js` the 3D table: board, clock, camera, picking, animation
- `game.js` turns, clocks, scoresheet, review, sound, saving, PGN and FEN

An independent recreation, not affiliated with FIDE or World Chess.
