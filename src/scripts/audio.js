// Opor audio engine: one <audio> element that survives page changes (transition:persist),
// an analyser that drives every moving part on the site, and turntable physics for the
// records. If a mix file isn't there yet, a synthesised placeholder groove plays instead
// so the site still moves to a beat.
//
// Hooks in the markup (any page):
//   [data-spin]          rotated like a record on a turntable (33⅓ rpm, spin-up / spin-down)
//   [data-eq] > i[--b]   optional resting height per bar, shown while paused
//   [data-eq] > i        equaliser bars, scaled to frequency bands
//   [data-bass]          gets --bass (0..1, only on real 35-110 Hz hits) and --level (0..1, overall)
// Events on document: 'opor:audio' (detail = public state), fired on any change.

const RPM_DEG_PER_SEC = (100 / 3 / 60) * 360; // 33⅓ rpm = 200°/s
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

const state = {
  playing: false,
  mode: 'idle', // 'file' | 'synth' | 'idle'
  mixIndex: 0,
  userPicked: false,
  ready: false,
};
let mixes = [];
let base = '/';
let audio;
let ctx, analyser, master, freq, mediaSrc, groove, binHz = 23.4;
const missing = new Set();

// --- public API ---------------------------------------------------------------------
const api = {
  get state() { return { ...state, mix: mixes[state.mixIndex] }; },
  init(el) {
    if (state.ready) return;
    audio = el.querySelector('audio');
    mixes = JSON.parse(el.dataset.mixes || '[]');
    base = el.dataset.base || '/';
    audio.addEventListener('error', () => { if (state.playing && state.mode === 'file') fallbackToSynth(); });
    audio.addEventListener('ended', () => api.next(false));
    state.ready = true;
    emit();
    loop();
  },
  async play() {
    ensureGraph();
    if (ctx.state === 'suspended') await ctx.resume();
    state.playing = true;
    const mix = mixes[state.mixIndex];
    if (!mix || missing.has(mix.id)) return startSynth();
    const want = new URL(base + mix.file, location.href).href;
    if (audio.src !== want) audio.src = want;
    state.mode = 'file';
    emit();
    try { await audio.play(); } catch { fallbackToSynth(); }
  },
  pause() {
    state.playing = false;
    audio?.pause();
    groove?.stop();
    emit();
  },
  toggle() { return state.playing ? api.pause() : api.play(); },
  next(user = true) { api.select((state.mixIndex + 1) % mixes.length, user); },
  prev() { api.select((state.mixIndex - 1 + mixes.length) % mixes.length, true); },
  /** Album pages ask for their own mix; honoured unless the listener picked one themselves. */
  suggest(id) {
    if (state.userPicked) return;
    const i = mixes.findIndex((m) => m.id === id);
    if (i >= 0 && i !== state.mixIndex) api.select(i, false);
  },
  /** Play a specific mix by id (DJ "Play mix" buttons). */
  playMix(id) {
    const i = mixes.findIndex((m) => m.id === id);
    if (i < 0) return;
    state.userPicked = true;
    if (i !== state.mixIndex) api.select(i, true);
    if (!state.playing) api.play();
  },
  /** Live levels for canvas effects (gold dust, shimmer speed). */
  levels() { return { bass, level, playing: state.playing }; },
  select(i, user) {
    if (user) state.userPicked = true;
    const wasPlaying = state.playing;
    fade(0, 0.35, () => {
      audio.pause(); groove?.stop();
      audio.removeAttribute('src');
      state.mixIndex = i;
      state.mode = 'idle';
      emit();
      if (wasPlaying) api.play().then(() => fade(1, 0.6));
    });
  },
};
window.opor = api;

function emit() {
  document.documentElement.dataset.playing = state.playing ? 'true' : 'false';
  document.dispatchEvent(new CustomEvent('opor:audio', { detail: api.state }));
}
// The client router replaces <html> attributes on navigation; put ours back.
document.addEventListener('astro:after-swap', () => { emit(); collect(); });
document.addEventListener('astro:page-load', collect);

// --- audio graph ---------------------------------------------------------------------
function ensureGraph() {
  if (ctx) return;
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createGain();
  analyser = ctx.createAnalyser();
  // 2048-point FFT -> ~23 Hz bins, so 35-110 Hz (kick drum / bass line) is really bass.
  analyser.fftSize = 2048;
  analyser.smoothingTimeConstant = 0.55;
  analyser.minDecibels = -85;
  analyser.maxDecibels = -18;
  freq = new Uint8Array(analyser.frequencyBinCount);
  binHz = ctx.sampleRate / analyser.fftSize;
  master.connect(analyser).connect(ctx.destination);
  mediaSrc = ctx.createMediaElementSource(audio);
  mediaSrc.connect(master);
}
function fade(to, secs, done) {
  if (!ctx || !state.playing) { if (master) master.gain.value = to || 1; done?.(); return; }
  const t = ctx.currentTime;
  master.gain.cancelScheduledValues(t);
  master.gain.setValueAtTime(master.gain.value, t);
  master.gain.linearRampToValueAtTime(to, t + secs);
  if (done) setTimeout(done, secs * 1000);
}
function fallbackToSynth() {
  const mix = mixes[state.mixIndex];
  if (mix) missing.add(mix.id);
  audio.pause();
  if (state.playing) startSynth();
}
function startSynth() {
  ensureGraph();
  groove ??= new Groove(ctx, master);
  groove.start();
  state.mode = 'synth';
  master.gain.value = 1;
  emit();
}

// --- frame loop: levels, records, bars ----------------------------------------------
let spinEls = [], eqEls = [], bassEls = [];
function collect() {
  spinEls = [...document.querySelectorAll('[data-spin]')];
  eqEls = [...document.querySelectorAll('[data-eq]')].map((el) => {
    const bars = [...el.children];
    return [bars, bars.map((b) => parseFloat(b.style.getPropertyValue('--b')) || 0.12)];
  });
  bassEls = [...document.querySelectorAll('[data-bass]')];
}
collect();

var angle = 0, vel = 0, bass = 0, level = 0, last = performance.now();
let lowAvg = 0;            // running average of the bass band (~0.7 s)
let lowPeak = 0;           // recent bass peak, decays over a few seconds
const bands = new Float32Array(12);
const BASS_LO = 35, BASS_HI = 110;   // Hz
const BASS_MIN = 0.42;     // absolute floor: below this there is no real bass, never boom
const PEAK_SHARE = 0.8;    // a hit must reach 80% of the mix's recent bass peak (adapts per mix)
const BASS_RISE = 1.15;    // ...and beat the running average by 15% (an onset, not a drone)
const BASS_DECAY = 0.08;   // seconds for the boom to fall away
const avgBins = (f0, f1) => {
  const i0 = Math.max(1, Math.round(f0 / binHz)), i1 = Math.max(i0 + 1, Math.round(f1 / binHz));
  let s = 0;
  for (let i = i0; i < i1; i++) s += freq[i];
  return s / ((i1 - i0) * 255);
};
function loop(now = performance.now()) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;

  // Turntable: quick spin-up when the music starts, a slower coast to a stop on pause.
  const target = state.playing ? RPM_DEG_PER_SEC : 0;
  vel += (target - vel) * Math.min(1, dt * (target > vel ? 3.4 : 1.5));
  if (Math.abs(vel) < 0.5 && !state.playing) vel = 0;
  angle = (angle + vel * dt) % 360;

  // Levels. "bass" only jumps on a real low-end hit: the 35-110 Hz band has to be loud
  // in absolute terms AND clearly above its own recent average. Then it decays fast.
  let hit = 0;
  if (analyser && state.playing) {
    analyser.getByteFrequencyData(freq);
    const low = avgBins(BASS_LO, BASS_HI);
    lowAvg += (low - lowAvg) * Math.min(1, dt * 1.5);
    lowPeak = Math.max(low, lowPeak - dt * 0.06);
    const floor = Math.max(BASS_MIN, lowPeak * PEAK_SHARE);
    if (low > floor && low > lowAvg * BASS_RISE) hit = Math.min(1, 0.55 + (low - floor) * 4);
    level += (avgBins(40, 5000) - level) * 0.2;
    for (let b = 0; b < bands.length; b++) {
      const f0 = 40 * Math.pow(2, b * 0.68), f1 = 40 * Math.pow(2, (b + 1) * 0.68); // 40 Hz .. ~12 kHz, log-spaced
      bands[b] += (avgBins(f0, f1) - bands[b]) * 0.5;
    }
  } else {
    level *= 0.9; lowAvg *= 0.9; lowPeak *= 0.9;
    for (let b = 0; b < bands.length; b++) bands[b] *= 0.9;
  }
  bass = hit > bass ? hit : bass * Math.exp(-dt / BASS_DECAY);
  if (bass < 0.01) bass = 0;

  const still = reduceMotion.matches;
  const rot = `rotate(${still ? 0 : angle.toFixed(2)}deg)`;
  for (const el of spinEls) el.style.transform = rot;
  for (const [bars, rest] of eqEls) {
    const n = bars.length;
    for (let i = 0; i < n; i++) {
      // mirror bands so the middle bar is the bass, like the logo's waveform icon
      const b = bands[Math.min(bands.length - 1, Math.round(Math.abs(i - (n - 1) / 2) * 1.6))];
      const live = 0.12 + b * 0.88;
      // paused: ease back to the bar's resting shape (its --b, or a low line)
      const s = state.playing ? live : rest[i] + (live - rest[i]) * Math.min(1, level * 4);
      bars[i].style.transform = `scaleY(${s.toFixed(3)})`;
    }
  }
  const bs = bass.toFixed(3), lv = level.toFixed(3);
  for (const el of bassEls) { el.style.setProperty('--bass', bs); el.style.setProperty('--level', lv); }
  requestAnimationFrame(loop);
}

// --- placeholder groove ---------------------------------------------------------------
// A small Afrobeats / Amapiano-flavoured loop (kick, clap, shaker, rim, log drum, plucks),
// generated live so the demo has a pulse before the real Twin Llamas mixes are added.
class Groove {
  constructor(ctx, out) {
    this.ctx = ctx;
    this.out = ctx.createGain();
    this.out.gain.value = 0.5;
    this.out.connect(out);
    this.bpm = 112;
    this.step = 0;
    this.timer = null;
    const len = ctx.sampleRate;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }
  start() {
    if (this.timer) return;
    this.next = this.ctx.currentTime + 0.06;
    this.timer = setInterval(() => this.tick(), 25);
  }
  stop() { clearInterval(this.timer); this.timer = null; }
  tick() {
    const sixteenth = 60 / this.bpm / 4;
    while (this.next < this.ctx.currentTime + 0.12) {
      this.hit(this.step, this.next);
      this.next += sixteenth * (this.step % 2 ? 0.9 : 1.1); // swing
      this.step = (this.step + 1) % 32;
    }
  }
  hit(s, t) {
    const k = s % 16;
    if (k === 0 || k === 7 || k === 10) this.kick(t);
    if (k === 4 || k === 12) this.clap(t);
    this.shaker(t, k % 4 === 2 ? 0.32 : 0.13);
    if (k === 3 || k === 6 || k === 11 || k === 14) this.rim(t);
    const LOG = { 0: 55, 3: 55, 6: 65.4, 10: 73.4, 13: 65.4, 16: 49, 19: 49, 22: 82.4, 26: 73.4, 29: 65.4 };
    if (LOG[s]) this.logDrum(t, LOG[s]);
    if (k === 2 || k === 9) this.pluck(t, s < 16 ? [220, 261.6, 329.6] : [196, 246.9, 293.7]);
  }
  env(t, peak, dur, node) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    node.connect(g).connect(this.out);
    return g;
  }
  noiseSrc(t, dur, type, f, q = 1) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const flt = this.ctx.createBiquadFilter();
    flt.type = type; flt.frequency.value = f; flt.Q.value = q;
    src.connect(flt);
    src.start(t, Math.random() * 0.5, dur + 0.02);
    return flt;
  }
  kick(t) {
    const o = this.ctx.createOscillator();
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    this.env(t, 0.95, 0.32, o);
    o.start(t); o.stop(t + 0.35);
  }
  clap(t) {
    for (let i = 0; i < 3; i++) this.env(t + i * 0.011, 0.35, 0.12 + i * 0.03, this.noiseSrc(t + i * 0.011, 0.16, 'bandpass', 1400, 0.9));
  }
  shaker(t, v) { this.env(t, v, 0.05, this.noiseSrc(t, 0.06, 'highpass', 7500)); }
  rim(t) {
    const o = this.ctx.createOscillator();
    o.type = 'triangle'; o.frequency.value = 820;
    this.env(t, 0.16, 0.05, o);
    o.start(t); o.stop(t + 0.07);
  }
  logDrum(t, f) {
    const o = this.ctx.createOscillator();
    o.frequency.setValueAtTime(f * 1.9, t);
    o.frequency.exponentialRampToValueAtTime(f, t + 0.045);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 420;
    o.connect(lp);
    this.env(t, 0.6, 0.42, lp);
    o.start(t); o.stop(t + 0.45);
  }
  pluck(t, notes) {
    for (const f of notes) {
      const o = this.ctx.createOscillator();
      o.type = 'triangle'; o.frequency.value = f;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.setValueAtTime(2400, t); lp.frequency.exponentialRampToValueAtTime(300, t + 0.25);
      o.connect(lp);
      this.env(t, 0.05, 0.3, lp);
      o.start(t); o.stop(t + 0.32);
    }
  }
}

export default api;
