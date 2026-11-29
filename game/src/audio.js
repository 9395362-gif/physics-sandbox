// audio.js — all sound is synthesized with WebAudio in code: no audio
// files, no network. A thud on hard impacts, a click on spawn, a creak
// when a constraint is strained, a soft pop when a part is erased.

let ctx = null;
let master = null;
let muted = false;

/** Lazily create the audio context (browsers require a user gesture). */
export function ensureAudio() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0.35;
  master.connect(ctx.destination);
  return ctx;
}

export function setMuted(value) { muted = value; }
export function isMuted() { return muted; }

/** A short filtered-noise burst + low sine: a wooden thud. */
export function playThud(intensity = 0.5) {
  if (muted || !ensureAudio()) return;
  const t = ctx.currentTime;
  const vol = Math.min(1, intensity);
  // Noise burst through a low-pass filter.
  const dur = 0.12;
  const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
  }
  const noise = ctx.createBufferSource();
  noise.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 300 + vol * 500;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(vol * 0.8, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
  noise.connect(filter).connect(gain).connect(master);
  noise.start(t);
  // Low sine body.
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(110 + vol * 60, t);
  osc.frequency.exponentialRampToValueAtTime(55, t + dur);
  const og = ctx.createGain();
  og.gain.setValueAtTime(vol * 0.5, t);
  og.gain.exponentialRampToValueAtTime(0.001, t + dur);
  osc.connect(og).connect(master);
  osc.start(t); osc.stop(t + dur);
}

/** A short bright click for spawning a part or pressing a button. */
export function playClick() {
  if (muted || !ensureAudio()) return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(880, t);
  osc.frequency.exponentialRampToValueAtTime(660, t + 0.06);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.25, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
  osc.connect(gain).connect(master);
  osc.start(t); osc.stop(t + 0.08);
}

/** A descending sawtooth scrape: wood under strain. */
export function playCreak() {
  if (muted || !ensureAudio()) return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(140, t);
  osc.frequency.linearRampToValueAtTime(70, t + 0.25);
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = 400;
  filter.Q.value = 6;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.12, t + 0.05);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
  osc.connect(filter).connect(gain).connect(master);
  osc.start(t); osc.stop(t + 0.3);
}

/** A soft pop for erasing a part. */
export function playPop() {
  if (muted || !ensureAudio()) return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(320, t);
  osc.frequency.exponentialRampToValueAtTime(90, t + 0.1);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.3, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
  osc.connect(gain).connect(master);
  osc.start(t); osc.stop(t + 0.12);
}

/** A little two-note chime for a challenge result. */
export function playChime() {
  if (muted || !ensureAudio()) return;
  const t = ctx.currentTime;
  [523, 784].forEach((freq, i) => {
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    const gain = ctx.createGain();
    const start = t + i * 0.12;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.3, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.35);
    osc.connect(gain).connect(master);
    osc.start(start); osc.stop(start + 0.4);
  });
}
