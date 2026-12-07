// Sound: a generated handpan melody during the intro, then a forest ambience (river, wind in the leaves,
// birds) once the scene opens. Everything is synthesised with Web Audio: no sound files to download.
// To remove it, delete this file and the <script src="audio.js"> line in index.template.html, then rebuild.
(() => {
  if (/[?&]still=1/.test(location.search)) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;

  let ctx = null, master = null, verb = null, started = false, muted = false;
  let handpanBus = null, ambienceBus = null, handpanTimer = 0, birdTimer = 0, ambienceOn = false;
  try { muted = localStorage.getItem('hr-sound') === 'off'; } catch (e) {}

  // ---------- shared helpers ----------
  function noiseBuffer(seconds, color) {
    const n = Math.floor(ctx.sampleRate * seconds), buf = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      let b0 = 0, b1 = 0, b2 = 0, last = 0;
      for (let i = 0; i < n; i++) {
        const w = Math.random() * 2 - 1;
        if (color === 'brown') { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
        else if (color === 'pink') {
          b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913;
          d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.11;
        } else d[i] = w;
      }
    }
    return buf;
  }
  function makeReverb(seconds, decay) {
    const n = Math.floor(ctx.sampleRate * seconds), buf = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay);
    }
    const conv = ctx.createConvolver(); conv.buffer = buf; return conv;
  }
  const loopNoise = (buf) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.loopStart = Math.random(); s.start(); return s; };
  function lfo(freq, depth, target, offset) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = freq; g.gain.value = depth; o.connect(g); g.connect(target);
    if (offset !== undefined) target.value = offset;
    o.start(); return o;
  }

  function init() {
    ctx = new AC();
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {} // play even with the iPhone silent switch on
    master = ctx.createGain(); master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 3;
    master.connect(comp); comp.connect(ctx.destination);
    verb = makeReverb(3.2, 2.6);
    const verbGain = ctx.createGain(); verbGain.gain.value = 0.55; verb.connect(verbGain); verbGain.connect(master);
    handpanBus = ctx.createGain(); handpanBus.gain.value = 0; handpanBus.connect(master); handpanBus.connect(verb);
    ambienceBus = ctx.createGain(); ambienceBus.gain.value = 0; ambienceBus.connect(master);
  }

  // ---------- handpan (D Kurd) ----------
  const D3 = 146.83;
  const SCALE = [220.0, 233.08, 261.63, 293.66, 329.63, 349.23, 392.0, 440.0, 523.25]; // A3 Bb3 C4 D4 E4 F4 G4 A4 C5
  function ding(freq, when, vel) {
    const out = ctx.createGain(); out.gain.value = 0;
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (pan) { pan.pan.value = (Math.random() - 0.5) * 0.7; out.connect(pan); pan.connect(handpanBus); } else out.connect(handpanBus);
    // fundamental, octave and compound fifth with slightly different decays: the steel-tongue shimmer
    [[1, 1.0, 2.8], [2.0, 0.45, 1.6], [3.01, 0.22, 0.9], [4.02, 0.06, 0.5]].forEach(([ratio, amp, dec]) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = freq * ratio * (1 + (Math.random() - 0.5) * 0.002);
      g.gain.setValueAtTime(0, when);
      g.gain.linearRampToValueAtTime(amp * vel, when + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, when + dec * (freq < 200 ? 1.5 : 1));
      o.connect(g); g.connect(out); o.start(when); o.stop(when + dec * 1.6 + 0.1);
    });
    // soft hand strike
    const hit = ctx.createBufferSource(); hit.buffer = strikeBuf;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = freq * 2; bp.Q.value = 2;
    const hg = ctx.createGain(); hg.gain.value = 0.08 * vel;
    hit.connect(bp); bp.connect(hg); hg.connect(out); hit.start(when);
    out.gain.setValueAtTime(0.32, when);
  }
  let strikeBuf = null, step = 0, nextAt = 0, phrase = [];
  const BEAT = 60 / 76 / 2; // eighth notes at 76 bpm
  function newPhrase() {
    // a wandering phrase that leans on the low notes and resolves home to D
    const len = 6 + Math.floor(Math.random() * 4);
    let idx = 3 + Math.floor(Math.random() * 3);
    phrase = [];
    for (let i = 0; i < len; i++) {
      idx = Math.max(0, Math.min(SCALE.length - 1, idx + [-2, -1, -1, 1, 1, 2, 0][Math.floor(Math.random() * 7)]));
      phrase.push(Math.random() < 0.22 ? -1 : idx); // -1 = rest
    }
    phrase.push(3, -1, -1);
  }
  function scheduleHandpan() {
    while (nextAt < ctx.currentTime + 0.4) {
      if (step % 8 === 0) ding(D3, nextAt, 0.9);                       // the deep centre note on each bar
      if (!phrase.length) newPhrase();
      const n = phrase.shift();
      if (n >= 0 && step % 8 !== 0) ding(SCALE[n], nextAt + (Math.random() - 0.5) * 0.02, 0.45 + Math.random() * 0.3);
      if (step % 16 === 12 && Math.random() < 0.5) ding(SCALE[n >= 0 ? n : 4] * 2, nextAt + BEAT * 0.5, 0.18); // high ghost note
      step++; nextAt += BEAT * (Math.random() < 0.12 ? 2 : 1);
    }
  }
  function startHandpan() {
    strikeBuf = noiseBuffer(0.03, 'white');
    nextAt = ctx.currentTime + 0.15; step = 0;
    handpanBus.gain.setTargetAtTime(1, ctx.currentTime, 0.4);
    handpanTimer = setInterval(scheduleHandpan, 100);
    scheduleHandpan();
  }
  function stopHandpan(fade) {
    if (!handpanTimer) return;
    handpanBus.gain.setTargetAtTime(0, ctx.currentTime, fade / 3);
    setTimeout(() => { clearInterval(handpanTimer); handpanTimer = 0; }, fade * 1000 + 500);
  }

  // ---------- forest ambience ----------
  function startAmbience() {
    if (ambienceOn) return; ambienceOn = true;
    const brown = noiseBuffer(6, 'brown'), pink = noiseBuffer(6, 'pink'), white = noiseBuffer(4, 'white');
    // river body: low rushing water
    const r1 = loopNoise(brown), rf = ctx.createBiquadFilter(); rf.type = 'lowpass'; rf.frequency.value = 700;
    const rg = ctx.createGain(); rg.gain.value = 0.55; r1.connect(rf); rf.connect(rg); rg.connect(ambienceBus);
    lfo(0.07, 120, rf.frequency, 700);
    // babble: bright water over stones, flickering quickly
    const r2 = loopNoise(white), bf = ctx.createBiquadFilter(); bf.type = 'bandpass'; bf.frequency.value = 1800; bf.Q.value = 0.9;
    const bg = ctx.createGain(); bg.gain.value = 0.05; r2.connect(bf); bf.connect(bg); bg.connect(ambienceBus);
    lfo(5.3, 0.025, bg.gain, 0.05); lfo(0.31, 500, bf.frequency, 1800);
    // wind through leaves: slow gusts
    const w = loopNoise(pink), wf = ctx.createBiquadFilter(); wf.type = 'bandpass'; wf.frequency.value = 900; wf.Q.value = 0.5;
    const wg = ctx.createGain(); wg.gain.value = 0.12; w.connect(wf); wf.connect(wg); wg.connect(ambienceBus);
    lfo(0.05, 0.09, wg.gain, 0.12); lfo(0.037, 350, wf.frequency, 900);
    // leaf rustle on top of the gusts
    const l = loopNoise(white), lf = ctx.createBiquadFilter(); lf.type = 'highpass'; lf.frequency.value = 4200;
    const lg = ctx.createGain(); lg.gain.value = 0.012; l.connect(lf); lf.connect(lg); lg.connect(ambienceBus);
    lfo(0.05, 0.01, lg.gain, 0.012);
    ambienceBus.gain.setTargetAtTime(1, ctx.currentTime, 1.5);
    const birds = () => { bird(); birdTimer = setTimeout(birds, 2500 + Math.random() * 7000); };
    birdTimer = setTimeout(birds, 1500);
  }
  function bird() {
    if (!ambienceOn || ctx.state !== 'running') return;
    const t = ctx.currentTime + 0.05, base = 2400 + Math.random() * 1800, notes = 2 + Math.floor(Math.random() * 5);
    const kind = Math.random();
    const out = ctx.createGain(); out.gain.value = 0.05 + Math.random() * 0.05;
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (pan) { pan.pan.value = Math.random() * 1.6 - 0.8; out.connect(pan); pan.connect(ambienceBus); pan.connect(verb); }
    else { out.connect(ambienceBus); }
    for (let i = 0; i < notes; i++) {
      const s = t + i * (0.11 + Math.random() * 0.08), d = 0.06 + Math.random() * 0.08;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine';
      const f0 = base * (0.9 + Math.random() * 0.2);
      if (kind < 0.5) { o.frequency.setValueAtTime(f0, s); o.frequency.exponentialRampToValueAtTime(f0 * 1.5, s + d); } // rising chirp
      else { o.frequency.setValueAtTime(f0 * 1.4, s); o.frequency.exponentialRampToValueAtTime(f0 * 0.85, s + d); } // falling whistle
      g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(1, s + 0.01); g.gain.exponentialRampToValueAtTime(0.001, s + d);
      o.connect(g); g.connect(out); o.start(s); o.stop(s + d + 0.05);
    }
  }

  // ---------- control ----------
  const introOpen = () => !!document.getElementById('intro');
  function setMaster(on) {
    if (!ctx) return;
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setTargetAtTime(on ? 0.8 : 0, ctx.currentTime, 0.3);
  }
  function start() {
    if (started) { if (ctx.state !== 'running') ctx.resume(); return; }
    started = true;
    init(); ctx.resume();
    if (introOpen()) startHandpan(); else startAmbience();
    setMaster(!muted);
    updateUI();
  }
  // when the intro leaves, the handpan fades out under the river coming in
  function onIntroGone() {
    if (!ctx) return;
    stopHandpan(4);
    setTimeout(startAmbience, 800);
  }

  // UI: a "tap for sound" hint on the intro, and a Sound toggle next to the other controls
  let btn = null, hint = null;
  function updateUI() {
    if (btn) { const on = started && !muted; btn.setAttribute('aria-pressed', on); }
    if (hint) hint.textContent = started && !muted ? 'Sound on' : 'Tap for sound';
  }
  function mount() {
    const css = document.createElement('style');
    css.textContent = `
      #intro .sound-hint { margin-top: 30px; font: 400 11px/1 var(--ui); letter-spacing: 0.3em; text-transform: uppercase;
        color: var(--ink-dim); background: none; border: 1px solid var(--line); border-radius: 999px; padding: 10px 16px;
        opacity: 0; animation: intro-fade 1s ease 2.2s forwards; cursor: pointer; }
      #intro .sound-hint::before { content: ''; display: inline-block; width: 6px; height: 6px; border-radius: 50%;
        background: var(--accent); margin-right: 9px; vertical-align: 1px; animation: sound-pulse 1.6s ease-in-out infinite; }
      @keyframes sound-pulse { 50% { opacity: 0.25; } }`;
    document.head.appendChild(css);
    const intro = document.getElementById('intro');
    if (intro) {
      hint = document.createElement('button'); hint.type = 'button'; hint.className = 'sound-hint';
      intro.querySelector('.wrap')?.appendChild(hint);
      intro.addEventListener('pointerdown', () => { if (!started) { muted = false; save(); start(); } });
      new MutationObserver(() => { if (!document.getElementById('intro')) { onIntroGone(); } })
        .observe(document.body, { childList: true });
    }
    const tools = document.querySelector('.hud.tools');
    if (tools) {
      btn = document.createElement('button'); btn.type = 'button'; btn.textContent = 'Sound';
      btn.setAttribute('aria-label', 'Sound on or off');
      tools.insertBefore(btn, document.getElementById('hide-ui'));
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!started) { muted = false; save(); start(); return; }
        muted = !muted; save(); setMaster(!muted); updateUI();
      });
    }
    // after the intro, the first touch on the forest also brings the sound in (unless it was switched off)
    window.addEventListener('pointerdown', () => { if (!started && !muted && !introOpen()) start(); }, { once: false, passive: true });
    document.addEventListener('visibilitychange', () => {
      if (!ctx) return;
      if (document.hidden) ctx.suspend(); else if (!muted) ctx.resume();
    });
    updateUI();
  }
  function save() { try { localStorage.setItem('hr-sound', muted ? 'off' : 'on'); } catch (e) {} }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();
