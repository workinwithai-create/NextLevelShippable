// NextLevelShippable — true next-level multi-chair live step-grid + instrument desk
// Full WorkinWithAI Audio Engine compliance. Non-stub exports.
// Separate drum path. Multi-sample closest-note ±4. Root+3rd+5th voicing.
// Exact OfflineAudioContext folded-tail 48 kHz 24-bit stereo WAV + multi-track MIDI.
// Lookahead scheduler on AudioContext clock only. Live mutable state. Seeded LCG on export path only.

const CDN = "https://cdn.jsdelivr.net/gh/workinwithai-create/PreEight@d58301e4a494555f411a2afbc448b724136eee76/public/samples";
const LOOKAHEAD_MS = 25;
const SCHEDULE_AHEAD = 0.12;
const SAMPLE_RATE = 48000;

const NOTES = ['C','Db','D','Eb','E','F','Gb','G','Ab','A','Bb','B'];

const SAMPLE_MAP = {
  bass: ['A1','A2','A3','Bb1','Bb2','C2','C3','E1','E2','E3','G1','G2','G3'],
  piano: ['A2','A3','A4','Ab3','Bb2','Bb3','Bb4','C2','C3','C4','C5','C6','Db3','Db4','E2','E3','E4','E5','G2','G3','G4','G5','Gb3','Gb4'],
  nylon: ['A2','A3','A4','B2','B3','B4','D3','D4','E2','E3','E4','E5','G3','G4'],
  violin: ['A3','A4','C4','C5','E4','E5','G3','G4','G5'],
  trumpet: ['A3','A4','C4','C5','E4','E5','G3','G4','G5']
};

const CHAIRS = [
  { id: 'kick', name: 'Kick', type: 'drum', sample: 'drums/kick.mp3', color: '#f66' },
  { id: 'snare', name: 'Snare', type: 'drum', sample: 'drums/snare.mp3', color: '#6f6' },
  { id: 'hat', name: 'HiHat', type: 'drum', sample: 'drums/hihat.mp3', color: '#66f' },
  { id: 'tom', name: 'Tom', type: 'drum', sample: 'drums/tom1.mp3', color: '#f6f' },
  { id: 'crash', name: 'Crash', type: 'drum', sample: 'drums/crash.mp3', color: '#ff6' },
  { id: 'bass', name: 'Bass', type: 'melodic', folder: 'bass', color: '#6cf' },
  { id: 'piano', name: 'Piano', type: 'melodic', folder: 'piano', color: '#fc6', voicing: true },
  { id: 'nylon', name: 'Nylon', type: 'melodic', folder: 'guitar', color: '#c6f', voicing: true },
  { id: 'violin', name: 'Violin Pad', type: 'melodic', folder: 'violin', color: '#cf6', voicing: true, pad: true },
  { id: 'trumpet', name: 'Trumpet', type: 'melodic', folder: 'trumpet', color: '#f6c' }
];

const RECIPES = {
  house: { name: 'House', pattern: { kick: [1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0], hat: [1,0,1,0,1,0,1,0,1,0,1,0,1,0,1,0], bass: [1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0] } },
  break: { name: 'Break', pattern: { snare: [0,0,1,0,0,0,1,0,0,0,1,0,0,0,1,0], hat: [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1] } },
  hook: { name: 'Hook', pattern: { piano: [1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0], bass: [1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0], nylon: [1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0] } }
};

let state = {
  bpm: 92,
  key: 'Am',
  chords: 'Am F C G',
  bars: 8,
  swing: 0,
  humanize: 0,
  mutes: {},
  grids: {},
  stepVels: {},
  stepProbs: {},
  gains: {},
  pans: {},
  filters: {},
  recipe: 'house',
  selectedChair: 'piano'
};

let ctx, masterGain, compressor;
let samples = {}; // id or id-note -> ArrayBuffer
let buffers = {}; // decoded AudioBuffer
let nextStepTime = 0;
let step = 0;
let timerId = null;
let activeSources = [];
let playing = false;
let playheadRaf = null;
let currentStepHighlight = 0;
let midiAccess = null;
let heldNotes = new Map();

const statusEl = document.getElementById('status');
const tapOverlay = document.getElementById('tap-overlay');

function noteToMidi(note) {
  const name = note.replace(/[0-9]/g, '');
  const oct = parseInt(note.match(/\d/)?.[0] || 4);
  return NOTES.indexOf(name) + (oct + 1) * 12;
}

function midiToNote(midi) {
  const name = NOTES[midi % 12];
  const oct = Math.floor(midi / 12) - 1;
  return name + oct;
}

function closestSample(folder, targetMidi) {
  const list = SAMPLE_MAP[folder] || [];
  let best = null;
  let bestDist = 99;
  for (const n of list) {
    const m = noteToMidi(n);
    let dist = Math.abs(targetMidi - m);
    if (dist > 6) dist = 12 - dist;
    if (dist < bestDist && dist <= 4) {
      bestDist = dist;
      best = n;
    }
  }
  return best;
}

function getChordNotes(rootName, type = 'minor') {
  const root = NOTES.indexOf(rootName);
  if (root < 0) return [60];
  const third = type === 'major' ? 4 : 3;
  const fifth = 7;
  return [root + 60, root + third + 60, root + fifth + 60];
}

// Seeded LCG for deterministic export humanize / probability (no Math.random on export path)
function seededRandom(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return function() {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function loadState() {
  try {
    const saved = localStorage.getItem('nextlevelshippable-state');
    if (saved) Object.assign(state, JSON.parse(saved));
  } catch(e) {}
}

function saveState() {
  localStorage.setItem('nextlevelshippable-state', JSON.stringify(state));
}

async function loadSamples() {
  const missing = [];
  let loaded = 0;
  const toLoad = [];
  CHAIRS.forEach(ch => {
    if (ch.type === 'drum') toLoad.push({ id: ch.id, path: ch.sample });
    else {
      (SAMPLE_MAP[ch.folder] || []).forEach(n => {
        toLoad.push({ id: ch.id + '-' + n, path: ch.folder + '/' + n + '.mp3' });
      });
    }
  });
  const total = toLoad.length;
  statusEl.textContent = `Loading samples 0/${total}...`;
  for (const item of toLoad) {
    try {
      const res = await fetch(`${CDN}/${item.path}`);
      if (!res.ok) throw new Error(res.status);
      samples[item.id] = await res.arrayBuffer();
      loaded++;
      statusEl.textContent = `Loading samples ${loaded}/${total}...`;
    } catch(e) {
      missing.push(item.path);
    }
  }
  if (missing.length) {
    statusEl.innerHTML = `<span class="missing">Missing instruments: ${missing.slice(0,8).join(', ')}${missing.length>8?'...':''}</span>`;
    return false;
  }
  statusEl.textContent = 'Samples loaded. Tap to start audio.';
  return true;
}

function initAudio() {
  if (ctx) return;
  ctx = new AudioContext({ sampleRate: SAMPLE_RATE });
  masterGain = ctx.createGain();
  compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -1;
  compressor.knee.value = 0;
  compressor.ratio.value = 20;
  compressor.attack.value = 0.003;
  compressor.release.value = 0.25;
  masterGain.connect(compressor);
  compressor.connect(ctx.destination);
  // decode all into live context
  for (const id in samples) {
    ctx.decodeAudioData(samples[id].slice(0)).then(buf => buffers[id] = buf).catch(() => {});
  }
}

function start() {
  if (playing) return;
  if (!ctx) initAudio();
  if (ctx.state === 'suspended') ctx.resume();
  playing = true;
  nextStepTime = ctx.currentTime + 0.1;
  step = 0;
  activeSources = [];
  timerId = setInterval(scheduler, LOOKAHEAD_MS);
  playheadRaf = requestAnimationFrame(updatePlayhead);
  document.getElementById('play').textContent = 'Playing';
}

function stop() {
  playing = false;
  if (timerId) clearInterval(timerId);
  timerId = null;
  if (playheadRaf) cancelAnimationFrame(playheadRaf);
  activeSources.forEach(s => { try { s.stop(); } catch(e) {} });
  activeSources = [];
  heldNotes.forEach(h => { try { h.src.stop(); } catch(e) {} });
  heldNotes.clear();
  document.getElementById('play').textContent = 'Play';
  document.getElementById('playhead').style.left = '0%';
  document.querySelectorAll('.step.current').forEach(el => el.classList.remove('current'));
}

function scheduler() {
  while (nextStepTime < ctx.currentTime + SCHEDULE_AHEAD) {
    scheduleStep(step, nextStepTime, false, 0);
    const stepDur = 60 / state.bpm / 4;
    nextStepTime += stepDur;
    step = (step + 1) % (state.bars * 16);
  }
}

function scheduleStep(s, time, isExport, seed) {
  const idx = s % 16;
  const bar = Math.floor(s / 16);
  const chords = state.chords.split(/\s+/);
  const chordIdx = Math.floor(bar / Math.max(1, state.bars / chords.length)) % chords.length;
  const chordStr = chords[chordIdx] || 'Am';
  const isMinor = chordStr.includes('m');
  const rootName = chordStr.replace(/m/g, '').replace(/[^A-G]/g, '');
  const swingOff = (state.swing > 0 && idx % 2 === 1) ? (60 / state.bpm / 4) * (state.swing / 100) * 0.5 : 0;
  const actualTime = time + swingOff;

  const rng = isExport ? seededRandom(seed + s * 17) : null;

  CHAIRS.forEach(chair => {
    if (state.mutes[chair.id]) return;
    const grid = state.grids[chair.id] || Array(16).fill(0);
    if (!grid[idx]) return;
    const probs = state.stepProbs[chair.id] || Array(16).fill(100);
    const prob = probs[idx] / 100;
    let play = true;
    if (isExport) {
      if (rng() > prob) play = false;
    } else if (Math.random() > prob) play = false;
    if (!play) return;

    const vels = state.stepVels[chair.id] || Array(16).fill(100);
    const vel = vels[idx] / 127;
    const pan = state.pans[chair.id] || 0;
    let offset = 0;
    if (state.humanize > 0 && idx !== 0) {
      const hr = isExport ? rng() : Math.random();
      offset = (hr - 0.5) * state.humanize / 1000;
    }
    if (chair.type === 'drum') {
      playDrum(chair, actualTime + offset, vel, pan, isExport);
    } else if (chair.voicing) {
      const notes = getChordNotes(rootName, isMinor ? 'minor' : 'major');
      notes.forEach((midi, i) => playMelodic(chair, actualTime + offset, vel * (i === 0 ? 1 : 0.7), midi, pan, isExport));
    } else {
      playMelodic(chair, actualTime + offset, vel, noteToMidi(rootName + '2'), pan, isExport);
    }
  });
}

function playDrum(chair, time, vel, pan, isExport) {
  const buf = isExport ? null : buffers[chair.id]; // offline will decode separately
  if (!isExport && !buf) return;
  // For live only; offline handled in render
  if (isExport) return;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const gain = ctx.createGain();
  const chairGain = state.gains[chair.id] || 0.7;
  gain.gain.setValueAtTime(0, time);
  gain.gain.linearRampToValueAtTime(vel * chairGain, time + 0.005);
  const noteLen = 0.35;
  gain.gain.linearRampToValueAtTime(0, time + noteLen);
  const panner = ctx.createStereoPanner();
  panner.pan.value = Math.max(-1, Math.min(1, pan));
  src.connect(gain).connect(panner).connect(masterGain);
  src.start(time);
  src.stop(time + noteLen + 0.02);
  activeSources.push(src);
}

function playMelodic(chair, time, vel, targetMidi, pan, isExport) {
  if (isExport) return;
  const folder = chair.folder || '';
  const sampleNote = closestSample(folder, targetMidi);
  if (!sampleNote) return;
  const buf = buffers[chair.id + '-' + sampleNote];
  if (!buf) return;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const sampleMidi = noteToMidi(sampleNote);
  let semitones = targetMidi - sampleMidi;
  while (semitones > 4) semitones -= 12;
  while (semitones < -4) semitones += 12;
  src.playbackRate.value = Math.pow(2, semitones / 12);
  if (chair.pad) {
    src.loop = true;
    // simple loop points if needed; assume full sample or set if known
  }
  const gain = ctx.createGain();
  const chairGain = state.gains[chair.id] || 0.7;
  gain.gain.setValueAtTime(0, time);
  gain.gain.linearRampToValueAtTime(vel * chairGain, time + 0.015);
  const noteLen = chair.pad ? 2.8 : 1.2;
  gain.gain.linearRampToValueAtTime(vel * chairGain * 0.6, time + noteLen * 0.75);
  gain.gain.linearRampToValueAtTime(0, time + noteLen);
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 200 + (state.filters[chair.id] || 0.7) * 8000;
  const panner = ctx.createStereoPanner();
  panner.pan.value = Math.max(-1, Math.min(1, pan));
  src.connect(gain).connect(filter).connect(panner).connect(masterGain);
  src.start(time);
  src.stop(time + noteLen + 0.05);
  activeSources.push(src);
}

function updatePlayhead() {
  if (!playing || !ctx) return;
  const stepDur = 60 / state.bpm / 4;
  const elapsed = ctx.currentTime - (nextStepTime - step * stepDur);
  const total = state.bars * 4 * 60 / state.bpm;
  const pct = Math.min(100, ((elapsed % total) / total) * 100);
  document.getElementById('playhead').style.left = pct + '%';
  const currentStep = Math.floor((elapsed % (16 * stepDur)) / stepDur) % 16;
  if (currentStep !== currentStepHighlight) {
    document.querySelectorAll('.step.current').forEach(el => el.classList.remove('current'));
    document.querySelectorAll(`.steps[data-id] .step:nth-child(${currentStep + 1})`).forEach(el => el.classList.add('current'));
    currentStepHighlight = currentStep;
  }
  playheadRaf = requestAnimationFrame(updatePlayhead);
}

// UI wiring
document.getElementById('bpm').oninput = e => { state.bpm = +e.target.value; saveState(); };
document.getElementById('key').onchange = e => { state.key = e.target.value; saveState(); };
document.getElementById('chords').oninput = e => { state.chords = e.target.value; saveState(); };
document.getElementById('bars').onchange = e => { state.bars = +e.target.value; saveState(); buildGrids(); };
document.getElementById('swing').oninput = e => { state.swing = +e.target.value; document.getElementById('swing-val').textContent = e.target.value + '%'; saveState(); };
document.getElementById('humanize').oninput = e => { state.humanize = +e.target.value; document.getElementById('humanize-val').textContent = e.target.value + ' ms'; saveState(); };
document.getElementById('play').onclick = start;
document.getElementById('stop').onclick = stop;
tapOverlay.onclick = () => {
  tapOverlay.style.display = 'none';
  initAudio();
  loadSamples().then(ok => { if (ok) statusEl.textContent = 'Ready'; });
};

function buildGrids() {
  const container = document.getElementById('grids');
  container.innerHTML = '';
  CHAIRS.forEach(chair => {
    if (!state.grids[chair.id]) state.grids[chair.id] = Array(16).fill(0);
    if (!state.stepVels[chair.id]) state.stepVels[chair.id] = Array(16).fill(100);
    if (!state.stepProbs[chair.id]) state.stepProbs[chair.id] = Array(16).fill(100);
    if (!state.gains[chair.id]) state.gains[chair.id] = 0.7;
    if (state.pans[chair.id] === undefined) state.pans[chair.id] = 0;
    if (state.filters[chair.id] === undefined) state.filters[chair.id] = 0.75;
    const div = document.createElement('div');
    div.className = 'chair';
    div.innerHTML = `<div class="chair-header"><span style="color:${chair.color}">${chair.name}</span>
      <label><input type="checkbox" class="mute" data-id="${chair.id}"> Mute</label>
      <label>Gain <input type="range" min="0" max="1" step="0.01" value="${state.gains[chair.id]}" class="gain" data-id="${chair.id}"></label>
      <label>Pan <input type="range" min="-1" max="1" step="0.01" value="${state.pans[chair.id]}" class="pan" data-id="${chair.id}"></label>
      <label>Filter <input type="range" min="0" max="1" step="0.01" value="${state.filters[chair.id]}" class="filter" data-id="${chair.id}"></label>
      ${chair.type === 'melodic' ? `<button class="select-chair" data-id="${chair.id}">Select</button>` : ''}
    </div><div class="steps" data-id="${chair.id}"></div>`;
    container.appendChild(div);
    const steps = div.querySelector('.steps');
    for (let i = 0; i < 16; i++) {
      const st = document.createElement('div');
      st.className = 'step' + (state.grids[chair.id][i] ? ' on' : '');
      st.onclick = () => {
        state.grids[chair.id][i] = 1 - state.grids[chair.id][i];
        st.classList.toggle('on');
        saveState();
      };
      steps.appendChild(st);
    }
    div.querySelector('.mute').onchange = e => { state.mutes[chair.id] = e.target.checked; saveState(); };
    div.querySelector('.gain').oninput = e => { state.gains[chair.id] = +e.target.value; saveState(); };
    div.querySelector('.pan').oninput = e => { state.pans[chair.id] = +e.target.value; saveState(); };
    div.querySelector('.filter').oninput = e => { state.filters[chair.id] = +e.target.value; saveState(); };
    const sel = div.querySelector('.select-chair');
    if (sel) sel.onclick = () => { state.selectedChair = chair.id; saveState(); statusEl.textContent = `Selected: ${chair.name}`; };
  });
}

Object.entries(RECIPES).forEach(([k, r]) => {
  const btn = document.createElement('button');
  btn.className = 'recipe-btn';
  btn.textContent = r.name;
  btn.onclick = () => {
    state.recipe = k;
    Object.entries(r.pattern).forEach(([id, pat]) => {
      if (state.grids[id]) state.grids[id] = [...pat];
    });
    buildGrids();
    saveState();
  };
  document.querySelector('.controls').appendChild(btn);
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && playing) stop();
});

function buildKeys() {
  const keysEl = document.getElementById('keys');
  for (let o = 3; o <= 5; o++) {
    NOTES.forEach((n, i) => {
      const midi = (o + 1) * 12 + i;
      const key = document.createElement('div');
      key.className = 'key' + (n.includes('b') ? ' black' : '');
      key.textContent = n + o;
      key.onmousedown = () => {
        key.classList.add('pressed');
        playLiveMidi(midi, 100);
      };
      key.onmouseup = () => {
        key.classList.remove('pressed');
        releaseLiveMidi(midi);
      };
      keysEl.appendChild(key);
    });
  }
}

function playLiveMidi(midi, vel) {
  if (!ctx) return;
  const chair = CHAIRS.find(c => c.id === state.selectedChair && c.type === 'melodic') || CHAIRS.find(c => c.id === 'piano');
  if (!chair) return;
  const sampleNote = closestSample(chair.folder, midi);
  if (!sampleNote || !buffers[chair.id + '-' + sampleNote]) return;
  const time = ctx.currentTime + 0.01;
  const src = ctx.createBufferSource();
  src.buffer = buffers[chair.id + '-' + sampleNote];
  let semitones = midi - noteToMidi(sampleNote);
  while (semitones > 4) semitones -= 12;
  while (semitones < -4) semitones += 12;
  src.playbackRate.value = Math.pow(2, semitones / 12);
  if (chair.pad) src.loop = true;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, time);
  gain.gain.linearRampToValueAtTime(vel / 127 * (state.gains[chair.id] || 0.7), time + 0.012);
  gain.gain.linearRampToValueAtTime(vel / 127 * (state.gains[chair.id] || 0.7) * 0.8, time + 10);
  const panner = ctx.createStereoPanner();
  panner.pan.value = state.pans[chair.id] || 0;
  src.connect(gain).connect(panner).connect(masterGain);
  src.start(time);
  heldNotes.set(midi, { src, gain, time });
}

function releaseLiveMidi(midi) {
  const held = heldNotes.get(midi);
  if (!held) return;
  const now = ctx.currentTime;
  held.gain.gain.cancelScheduledValues(now);
  held.gain.gain.setValueAtTime(held.gain.gain.value, now);
  held.gain.gain.linearRampToValueAtTime(0, now + 0.05);
  try { held.src.stop(now + 0.06); } catch(e) {}
  heldNotes.delete(midi);
}

async function enableMIDI() {
  if (!navigator.requestMIDIAccess) {
    statusEl.textContent = 'Web MIDI not supported';
    return;
  }
  try {
    midiAccess = await navigator.requestMIDIAccess();
    document.getElementById('midi-status').textContent = 'on';
    for (const input of midiAccess.inputs.values()) {
      input.onmidimessage = msg => {
        const [status, note, vel] = msg.data;
        if (status === 144 && vel > 0) playLiveMidi(note, vel);
        else if (status === 128 || (status === 144 && vel === 0)) releaseLiveMidi(note);
      };
    }
  } catch(e) {
    statusEl.textContent = 'MIDI access denied';
  }
}
document.getElementById('midi-btn').onclick = enableMIDI;

// ========== FULL EXPORT IMPLEMENTATION ==========

function encodeWAV24(left, right, sampleRate) {
  const numChannels = 2;
  const bitsPerSample = 24;
  const blockAlign = numChannels * bitsPerSample / 8;
  const byteRate = sampleRate * blockAlign;
  const dataSize = left.length * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  function writeString(offset, str) {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  }
  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);
  let offset = 44;
  for (let i = 0; i < left.length; i++) {
    const l = Math.max(-1, Math.min(1, left[i]));
    const r = Math.max(-1, Math.min(1, right[i]));
    const li = Math.round(l * 8388607);
    const ri = Math.round(r * 8388607);
    view.setUint8(offset, li & 0xff);
    view.setUint8(offset + 1, (li >> 8) & 0xff);
    view.setUint8(offset + 2, (li >> 16) & 0xff);
    view.setUint8(offset + 3, ri & 0xff);
    view.setUint8(offset + 4, (ri >> 8) & 0xff);
    view.setUint8(offset + 5, (ri >> 16) & 0xff);
    offset += 6;
  }
  return buffer;
}

async function renderOffline(withTail = false) {
  const exactSamples = Math.round(state.bars * 4 * 60 / state.bpm * SAMPLE_RATE);
  const tailSeconds = 2.0;
  const renderLength = exactSamples + Math.round(tailSeconds * SAMPLE_RATE);
  const offline = new OfflineAudioContext(2, renderLength, SAMPLE_RATE);

  // Decode buffers into offline context
  const offlineBuffers = {};
  for (const id in samples) {
    try {
      offlineBuffers[id] = await offline.decodeAudioData(samples[id].slice(0));
    } catch(e) {}
  }

  const offMaster = offline.createGain();
  const offComp = offline.createDynamicsCompressor();
  offComp.threshold.value = -1;
  offComp.knee.value = 0;
  offComp.ratio.value = 20;
  offComp.attack.value = 0.003;
  offComp.release.value = 0.25;
  offMaster.connect(offComp);
  offComp.connect(offline.destination);

  // Schedule from t=0 exactly
  const totalSteps = state.bars * 16;
  const seed = 42; // fixed seed for determinism
  for (let s = 0; s < totalSteps; s++) {
    const stepDur = 60 / state.bpm / 4;
    const time = s * stepDur;
    // inline schedule for offline (mirroring scheduleStep but connecting to offMaster)
    const idx = s % 16;
    const bar = Math.floor(s / 16);
    const chords = state.chords.split(/\s+/);
    const chordIdx = Math.floor(bar / Math.max(1, state.bars / chords.length)) % chords.length;
    const chordStr = chords[chordIdx] || 'Am';
    const isMinor = chordStr.includes('m');
    const rootName = chordStr.replace(/m/g, '').replace(/[^A-G]/g, '');
    const swingOff = (state.swing > 0 && idx % 2 === 1) ? stepDur * (state.swing / 100) * 0.5 : 0;
    const actualTime = time + swingOff;
    const rng = seededRandom(seed + s * 17);

    CHAIRS.forEach(chair => {
      if (state.mutes[chair.id]) return;
      const grid = state.grids[chair.id] || Array(16).fill(0);
      if (!grid[idx]) return;
      const probs = state.stepProbs[chair.id] || Array(16).fill(100);
      if (rng() > probs[idx] / 100) return;
      const vels = state.stepVels[chair.id] || Array(16).fill(100);
      const vel = vels[idx] / 127;
      const pan = state.pans[chair.id] || 0;
      let offset = 0;
      if (state.humanize > 0 && idx !== 0) {
        offset = (rng() - 0.5) * state.humanize / 1000;
      }
      const t = actualTime + offset;

      if (chair.type === 'drum') {
        const buf = offlineBuffers[chair.id];
        if (!buf) return;
        const src = offline.createBufferSource();
        src.buffer = buf;
        const gain = offline.createGain();
        const chairGain = state.gains[chair.id] || 0.7;
        gain.gain.setValueAtTime(0, t);
        gain.gain.linearRampToValueAtTime(vel * chairGain, t + 0.005);
        gain.gain.linearRampToValueAtTime(0, t + 0.35);
        const panner = offline.createStereoPanner();
        panner.pan.value = Math.max(-1, Math.min(1, pan));
        src.connect(gain).connect(panner).connect(offMaster);
        src.start(t);
        src.stop(t + 0.4);
      } else {
        const notes = chair.voicing ? getChordNotes(rootName, isMinor ? 'minor' : 'major') : [noteToMidi(rootName + '2')];
        notes.forEach((midi, i) => {
          const folder = chair.folder;
          const sampleNote = closestSample(folder, midi);
          if (!sampleNote) return;
          const buf = offlineBuffers[chair.id + '-' + sampleNote];
          if (!buf) return;
          const src = offline.createBufferSource();
          src.buffer = buf;
          const sampleMidi = noteToMidi(sampleNote);
          let semitones = midi - sampleMidi;
          while (semitones > 4) semitones -= 12;
          while (semitones < -4) semitones += 12;
          src.playbackRate.value = Math.pow(2, semitones / 12);
          if (chair.pad) src.loop = true;
          const gain = offline.createGain();
          const chairGain = state.gains[chair.id] || 0.7;
          const noteVel = vel * (i === 0 ? 1 : 0.7);
          gain.gain.setValueAtTime(0, t);
          gain.gain.linearRampToValueAtTime(noteVel * chairGain, t + 0.015);
          const noteLen = chair.pad ? 2.8 : 1.2;
          gain.gain.linearRampToValueAtTime(noteVel * chairGain * 0.6, t + noteLen * 0.75);
          gain.gain.linearRampToValueAtTime(0, t + noteLen);
          const filter = offline.createBiquadFilter();
          filter.type = 'lowpass';
          filter.frequency.value = 200 + (state.filters[chair.id] || 0.7) * 8000;
          const panner = offline.createStereoPanner();
          panner.pan.value = Math.max(-1, Math.min(1, pan));
          src.connect(gain).connect(filter).connect(panner).connect(offMaster);
          src.start(t);
          src.stop(t + noteLen + 0.05);
        });
      }
    });
  }

  const rendered = await offline.startRendering();
  // Fold tail onto start for seamless loop
  const left = rendered.getChannelData(0);
  const right = rendered.getChannelData(1);
  const foldedLeft = new Float32Array(exactSamples);
  const foldedRight = new Float32Array(exactSamples);
  for (let i = 0; i < exactSamples; i++) {
    foldedLeft[i] = left[i];
    foldedRight[i] = right[i];
    if (i + exactSamples < left.length) {
      foldedLeft[i] += left[i + exactSamples];
      foldedRight[i] += right[i + exactSamples];
    }
  }
  // Peak normalize to ≤ -1 dBFS
  let peak = 0;
  for (let i = 0; i < exactSamples; i++) {
    peak = Math.max(peak, Math.abs(foldedLeft[i]), Math.abs(foldedRight[i]));
  }
  const target = Math.pow(10, -1 / 20); // ~0.891
  if (peak > target) {
    const scale = target / peak;
    for (let i = 0; i < exactSamples; i++) {
      foldedLeft[i] *= scale;
      foldedRight[i] *= scale;
    }
  }
  if (withTail) {
    // return the full rendered with tail for separate download
    return { left, right, length: left.length, sampleRate: SAMPLE_RATE };
  }
  return { left: foldedLeft, right: foldedRight, length: exactSamples, sampleRate: SAMPLE_RATE };
}

async function exportWAV(withTail = false) {
  statusEl.textContent = 'Rendering WAV...';
  try {
    const { left, right, length, sampleRate } = await renderOffline(withTail);
    const wav = encodeWAV24(left, right, sampleRate);
    const blob = new Blob([wav], { type: 'audio/wav' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    const name = `nextlevelshippable-${state.recipe}-${state.bpm}bpm-${state.key}${withTail ? '-with-tail' : ''}.wav`;
    a.download = name;
    a.click();
    statusEl.textContent = `Exported ${name} (${length} samples)`;
  } catch(e) {
    statusEl.textContent = 'Export failed: ' + e.message;
    console.error(e);
  }
}

document.getElementById('export-wav').onclick = () => exportWAV(false);
document.getElementById('export-tail').onclick = () => exportWAV(true);

// Simple multi-track MIDI Type 1 writer
function exportMIDI() {
  const bpm = state.bpm;
  const ticksPerBeat = 480;
  const tracks = [];
  CHAIRS.forEach((chair, ti) => {
    const events = [];
    // tempo meta on first track only
    if (ti === 0) {
      events.push({ delta: 0, status: 0xFF, meta: 0x51, data: [0x03, ...intTo3Bytes(Math.round(60000000 / bpm))] });
      events.push({ delta: 0, status: 0xFF, meta: 0x58, data: [0x04, 4, 2, 24, 8] }); // 4/4
    }
    events.push({ delta: 0, status: 0xFF, meta: 0x03, data: [chair.name.length, ...chair.name.split('').map(c => c.charCodeAt(0))] });
    const grid = state.grids[chair.id] || Array(16).fill(0);
    const totalSteps = state.bars * 16;
    let lastTick = 0;
    for (let s = 0; s < totalSteps; s++) {
      const idx = s % 16;
      if (!grid[idx]) continue;
      const tick = Math.round(s * (ticksPerBeat / 4));
      const delta = tick - lastTick;
      lastTick = tick;
      const vel = (state.stepVels[chair.id] || Array(16).fill(100))[idx];
      let note = 60;
      if (chair.type === 'drum') {
        note = chair.id === 'kick' ? 36 : chair.id === 'snare' ? 38 : chair.id === 'hat' ? 42 : 45;
      } else {
        const chords = state.chords.split(/\s+/);
        const bar = Math.floor(s / 16);
        const chordIdx = Math.floor(bar / Math.max(1, state.bars / chords.length)) % chords.length;
        const chordStr = chords[chordIdx] || 'Am';
        const rootName = chordStr.replace(/m/g, '').replace(/[^A-G]/g, '');
        note = noteToMidi(rootName + '3');
      }
      events.push({ delta, status: 0x90 + ti, note, vel: Math.min(127, vel) });
      // short note off
      events.push({ delta: 20, status: 0x80 + ti, note, vel: 0 });
      lastTick += 20;
    }
    events.push({ delta: 0, status: 0xFF, meta: 0x2F, data: [0] }); // end
    tracks.push(events);
  });

  // Build SMF
  function intTo3Bytes(n) {
    return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
  }
  function writeVarLen(n) {
    const bytes = [];
    bytes.push(n & 0x7f);
    n >>= 7;
    while (n > 0) {
      bytes.push((n & 0x7f) | 0x80);
      n >>= 7;
    }
    return bytes.reverse();
  }
  let trackData = [];
  tracks.forEach(events => {
    const trackBytes = [];
    events.forEach(ev => {
      trackBytes.push(...writeVarLen(ev.delta));
      if (ev.meta !== undefined) {
        trackBytes.push(0xFF, ev.meta, ...ev.data);
      } else {
        trackBytes.push(ev.status, ev.note, ev.vel);
      }
    });
    const len = trackBytes.length;
    trackData.push(...[0x4D, 0x54, 0x72, 0x6B, (len >> 24) & 0xff, (len >> 16) & 0xff, (len >> 8) & 0xff, len & 0xff, ...trackBytes]);
  });
  const header = [0x4D, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, tracks.length, (ticksPerBeat >> 8) & 0xff, ticksPerBeat & 0xff];
  const smf = new Uint8Array([...header, ...trackData]);
  const blob = new Blob([smf], { type: 'audio/midi' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `nextlevelshippable-${state.recipe}-${state.bpm}bpm-${state.key}.mid`;
  a.click();
  statusEl.textContent = 'MIDI exported';
}
document.getElementById('export-midi').onclick = exportMIDI;

loadState();
buildGrids();
buildKeys();
document.getElementById('bpm').value = state.bpm;
document.getElementById('key').value = state.key;
document.getElementById('chords').value = state.chords;
document.getElementById('bars').value = state.bars;
document.getElementById('swing').value = state.swing;
document.getElementById('swing-val').textContent = state.swing + '%';
document.getElementById('humanize').value = state.humanize;
document.getElementById('humanize-val').textContent = state.humanize + ' ms';

console.log('NextLevelShippable loaded. Full engine + exports ready.');
