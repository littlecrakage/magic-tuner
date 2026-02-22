// ===== Internationalization (loaded from lang/*.json) =====
const I18N = {};     // { en: {...}, fr: {...} }
const LANG_CACHE = {}; // avoid re-fetching

let currentLang = 'en';

async function loadLanguage(lang) {
  if (LANG_CACHE[lang]) {
    I18N[lang] = LANG_CACHE[lang];
    return;
  }
  try {
    const resp = await fetch(`lang/${lang}.json`);
    const data = await resp.json();
    LANG_CACHE[lang] = data;
    I18N[lang] = data;
  } catch (err) {
    console.error(`Failed to load lang/${lang}.json`, err);
  }
}

function t(key) {
  return (I18N[currentLang] && I18N[currentLang][key])
      || (I18N['en'] && I18N['en'][key])
      || key;
}
function tips() {
  return (I18N[currentLang] && I18N[currentLang].tips)
      || (I18N['en'] && I18N['en'].tips)
      || {};
}

// ===== Instrument Definitions (loaded from instruments/*.json) =====
const INSTRUMENTS = {};       // { trumpet: {...}, guitar: {...}, ... }
const INSTRUMENT_ORDER = [];  // ['trumpet', 'guitar', 'chromatic']

async function loadInstruments() {
  try {
    const resp = await fetch('instruments/instruments.json');
    const registry = await resp.json();
    for (const id of registry.instruments) {
      const r = await fetch(`instruments/${id}.json`);
      const data = await r.json();
      INSTRUMENTS[id] = data;
      INSTRUMENT_ORDER.push(id);
    }
  } catch (err) {
    console.error('Failed to load instruments', err);
  }
}

// All note names for chromatic detection
const NOTE_NAMES_STANDARD = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const NOTE_NAMES_LATIN    = ['Do', 'Do#', 'Ré', 'Ré#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];

// Mapping from standard label to Latin label (for instrument cards)
const STANDARD_TO_LATIN = {
  'C': 'Do', 'C#': 'Do#', 'Db': 'Réb',
  'D': 'Ré', 'D#': 'Ré#', 'Eb': 'Mib',
  'E': 'Mi', 'Fb': 'Fab',
  'F': 'Fa', 'F#': 'Fa#', 'Gb': 'Solb',
  'G': 'Sol', 'G#': 'Sol#', 'Ab': 'Lab',
  'A': 'La', 'A#': 'La#', 'Bb': 'Sib',
  'B': 'Si', 'Cb': 'Dob',
};

let NOTE_NAMES = NOTE_NAMES_STANDARD;
let useLatinNotation = false;
const A4 = 440;

// ===== State =====
let currentInstrument = 'trumpet';
let audioContext = null;
let analyserNode = null;
let mediaStream = null;
let isListening = false;
let animFrameId = null;
let smoothedCents = 0;
let lastPitchTime = 0;
const NO_SIGNAL_TIMEOUT = 1500; // ms before resetting display when no pitch detected

// ===== DOM Elements =====
const startBtn = document.getElementById('start-btn');
const noteName = document.getElementById('note-name');
const octaveEl = document.getElementById('octave');
const freqDisplay = document.getElementById('frequency-display');
const centsValue = document.getElementById('cents-value');
const tuningStatus = document.getElementById('tuning-status');
const needle = document.getElementById('needle');
const notesGrid = document.getElementById('notes-grid');
const targetTitle = document.getElementById('target-title');
const instrumentToggle = document.getElementById('instrument-toggle');
const notationBtns = document.querySelectorAll('.notation-btn');
const beginnerTip = document.getElementById('beginner-tip');
const langBtns = document.querySelectorAll('.lang-btn');
const footerText = document.getElementById('footer-text');

// ===== Pitch Detection (Autocorrelation) =====
function autoCorrelate(buffer, sampleRate) {
  // Check if there's enough signal
  let rms = 0;
  for (let i = 0; i < buffer.length; i++) {
    rms += buffer[i] * buffer[i];
  }
  rms = Math.sqrt(rms / buffer.length);
  if (rms < 0.01) return -1; // not enough signal

  // Trim silence from edges
  let r1 = 0, r2 = buffer.length - 1;
  const threshold = 0.05;
  for (let i = 0; i < buffer.length / 2; i++) {
    if (Math.abs(buffer[i]) < threshold) { r1 = i; } else break;
  }
  for (let i = buffer.length - 1; i >= buffer.length / 2; i--) {
    if (Math.abs(buffer[i]) < threshold) { r2 = i; } else break;
  }

  const trimmedBuffer = buffer.slice(r1, r2);
  const size = trimmedBuffer.length;

  // Autocorrelation
  const corr = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    for (let j = 0; j < size - i; j++) {
      corr[i] += trimmedBuffer[j] * trimmedBuffer[j + i];
    }
  }

  // Find first dip
  let d = 0;
  while (corr[d] > corr[d + 1]) {
    d++;
    if (d >= size - 1) return -1;
  }

  // Find peak after first dip
  let maxVal = -1, maxPos = -1;
  for (let i = d; i < size; i++) {
    if (corr[i] > maxVal) {
      maxVal = corr[i];
      maxPos = i;
    }
  }

  // Parabolic interpolation for sub-sample accuracy
  if (maxPos > 0 && maxPos < size - 1) {
    const a = corr[maxPos - 1];
    const b = corr[maxPos];
    const c = corr[maxPos + 1];
    const shift = (a - c) / (2 * (a - 2 * b + c));
    return sampleRate / (maxPos + shift);
  }

  return sampleRate / maxPos;
}

// ===== Note Calculation =====
function frequencyToNote(freq) {
  const noteNum = 12 * (Math.log2(freq / A4));
  const roundedNote = Math.round(noteNum);
  const cents = (noteNum - roundedNote) * 100;
  const midiNote = roundedNote + 69; // A4 = MIDI 69
  const name = NOTE_NAMES[(midiNote % 12 + 12) % 12];
  const octave = Math.floor(midiNote / 12) - 1;
  const perfectFreq = A4 * Math.pow(2, roundedNote / 12);
  return { name, octave, cents, perfectFreq, midiNote };
}

// ===== UI Updates =====
function updateGauge(cents) {
  // Smooth the needle movement
  smoothedCents = smoothedCents * 0.6 + cents * 0.4;
  const clampedCents = Math.max(-50, Math.min(50, smoothedCents));
  // Map -50..+50 cents to -70..+70 degrees
  const angle = (clampedCents / 50) * 70;
  needle.setAttribute('transform', `rotate(${angle}, 150, 155)`);
}

function getDisplayName(standardName) {
  if (!useLatinNotation) return standardName;
  return STANDARD_TO_LATIN[standardName] || standardName;
}

function updateDisplay(freq, noteInfo) {
  noteName.textContent = getDisplayName(noteInfo.name);
  octaveEl.textContent = noteInfo.octave;
  freqDisplay.textContent = freq.toFixed(1) + ' Hz';

  const cents = Math.round(noteInfo.cents);
  const sign = cents > 0 ? '+' : '';
  centsValue.textContent = sign + cents;

  const absCents = Math.abs(cents);
  const allTips = tips();
  const instrTips = allTips[currentInstrument] || allTips['chromatic'] || {};

  // Color coding + beginner tips
  let color, statusText, statusClass, tipHTML, tipClass;
  if (absCents <= 5) {
    color = 'var(--accent-green)';
    statusText = t('inTune');
    statusClass = 'in-tune';
    tipHTML = `<span class="tip-title">${t('tipGreat')}</span>${instrTips.inTune}`;
    tipClass = 'tip-green';
  } else if (absCents <= 15) {
    color = 'var(--accent-orange)';
    statusText = cents > 0 ? t('slightlySharp') : t('slightlyFlat');
    statusClass = cents > 0 ? 'sharp' : 'flat';
    const dir = cents > 0 ? 'sharp' : 'flat';
    tipHTML = `<span class="tip-title">${t('tipAlmost')}</span>${instrTips[dir].slight}`;
    tipClass = 'tip-orange';
  } else {
    color = 'var(--accent-red)';
    statusText = cents > 0 ? t('tooSharp') : t('tooFlat');
    statusClass = cents > 0 ? 'sharp' : 'flat';
    const dir = cents > 0 ? 'sharp' : 'flat';
    tipHTML = `<span class="tip-title">${t('tipAdjust')}</span>${instrTips[dir].big}`;
    tipClass = 'tip-red';
  }

  noteName.style.color = color;
  centsValue.style.color = color;
  tuningStatus.textContent = statusText;
  tuningStatus.className = statusClass;

  // Beginner tip
  beginnerTip.innerHTML = tipHTML;
  beginnerTip.className = tipClass;

  // Highlight matching target note
  highlightTargetNote(noteInfo);
}

function highlightTargetNote(noteInfo) {
  const cards = document.querySelectorAll('.note-card');
  const fullName = noteInfo.name + noteInfo.octave;
  cards.forEach(card => {
    card.classList.toggle('active', card.dataset.note === fullName);
  });
}

function resetDisplay() {
  noteName.textContent = '—';
  octaveEl.textContent = '';
  freqDisplay.textContent = '— Hz';
  centsValue.textContent = '0';
  centsValue.style.color = 'var(--text-primary)';
  noteName.style.color = 'var(--text-primary)';
  tuningStatus.textContent = t('waitingForSound');
  tuningStatus.className = '';
  needle.setAttribute('transform', 'rotate(0, 150, 155)');
  smoothedCents = 0;
  beginnerTip.innerHTML = '';
  beginnerTip.className = '';
  document.querySelectorAll('.note-card').forEach(c => c.classList.remove('active'));
}

// ===== Instrument UI =====
function renderTargetNotes() {
  const instr = INSTRUMENTS[currentInstrument];
  notesGrid.innerHTML = '';

  if (instr.notes.length === 0) {
    targetTitle.textContent = t('chromaticAll');
    notesGrid.innerHTML = `<p style="color:var(--text-secondary);font-size:0.85rem;grid-column:1/-1;text-align:center;">${t('chromaticDesc')}</p>`;
    return;
  }

  // Use translated instrument label
  targetTitle.textContent = t(instr.labelKey || currentInstrument + 'Label');

  instr.notes.forEach(n => {
    const card = document.createElement('div');
    card.className = 'note-card';
    card.dataset.note = n.name;

    const displayLabel = useLatinNotation ? (STANDARD_TO_LATIN[n.label] || n.label) : n.label;
    const displayDetail = n.detailKey ? t(n.detailKey) : (n.detail || '');
    card.innerHTML = `
      <span class="note-label">${displayLabel}</span>
      <span class="note-freq">${n.freq.toFixed(0)} Hz</span>
      ${displayDetail ? `<span class="note-string">${displayDetail}</span>` : ''}
    `;

    // Tap to play reference tone
    card.addEventListener('click', () => playReferenceTone(n.freq));
    notesGrid.appendChild(card);
  });
}

// ===== Reference Tone =====
function playReferenceTone(freq) {
  const ctx = audioContext || new (window.AudioContext || window.webkitAudioContext)();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = 'sine';
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.3, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 1.2);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + 1.2);
}

// ===== Audio Pipeline =====
async function startListening() {
  // Secure context (HTTPS) is required for microphone access
  if (window.isSecureContext === false) {
    tuningStatus.textContent = '⚠ HTTPS required for microphone access';
    tuningStatus.className = 'sharp';
    return;
  }

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    tuningStatus.textContent = '⚠ Microphone API not available in this browser';
    tuningStatus.className = 'sharp';
    return;
  }

  try {
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
    // Mobile browsers may create AudioContext in suspended state
    if (audioContext.state === 'suspended') {
      await audioContext.resume();
    }
    mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      }
    });

    const source = audioContext.createMediaStreamSource(mediaStream);
    analyserNode = audioContext.createAnalyser();
    analyserNode.fftSize = 4096;
    source.connect(analyserNode);

    isListening = true;
    startBtn.textContent = t('stop');
    startBtn.classList.add('listening');
    tuningStatus.textContent = t('listening');

    detectPitch();
  } catch (err) {
    console.error('Microphone error:', err);
    tuningStatus.textContent = t('micDenied');
    tuningStatus.className = 'sharp';
  }
}

function stopListening() {
  isListening = false;
  if (animFrameId) cancelAnimationFrame(animFrameId);
  if (mediaStream) {
    mediaStream.getTracks().forEach(t => t.stop());
    mediaStream = null;
  }
  if (audioContext) {
    audioContext.close();
    audioContext = null;
  }
  startBtn.textContent = t('startTuning');
  startBtn.classList.remove('listening');
  resetDisplay();
}

function detectPitch() {
  if (!isListening) return;

  // Recover from suspended AudioContext (e.g. after screen lock / tab switch)
  if (audioContext && audioContext.state === 'suspended') {
    audioContext.resume();
  }

  const buffer = new Float32Array(analyserNode.fftSize);
  analyserNode.getFloatTimeDomainData(buffer);

  const now = performance.now();
  const freq = autoCorrelate(buffer, audioContext.sampleRate);

  if (freq > 0 && freq > 50 && freq < 2000) {
    lastPitchTime = now;
    const noteInfo = frequencyToNote(freq);
    updateDisplay(freq, noteInfo);
    updateGauge(noteInfo.cents);
  } else if (lastPitchTime && (now - lastPitchTime > NO_SIGNAL_TIMEOUT)) {
    // No valid pitch for a while — reset so the needle doesn't stay stuck
    resetDisplay();
    tuningStatus.textContent = t('listening');
    lastPitchTime = 0;
  }

  animFrameId = requestAnimationFrame(detectPitch);
}

// ===== Event Listeners =====
startBtn.addEventListener('click', () => {
  if (isListening) {
    stopListening();
  } else {
    startListening();
  }
});

// ===== Language Toggle =====
function renderInstrumentButtons() {
  instrumentToggle.innerHTML = '';
  INSTRUMENT_ORDER.forEach((id, i) => {
    const instr = INSTRUMENTS[id];
    const btn = document.createElement('button');
    btn.className = 'instrument-btn' + (i === 0 ? ' active' : '');
    btn.dataset.instrument = id;
    btn.textContent = t(instr.buttonKey || id);
    instrumentToggle.appendChild(btn);
  });
  // Re-bind click listeners
  const instrumentBtns = instrumentToggle.querySelectorAll('.instrument-btn');
  instrumentBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      instrumentBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentInstrument = btn.dataset.instrument;
      renderTargetNotes();
    });
  });
  // Keep the current instrument active if it still exists
  const activeBtn = instrumentToggle.querySelector(`[data-instrument="${currentInstrument}"]`);
  if (activeBtn) {
    instrumentToggle.querySelectorAll('.instrument-btn').forEach(b => b.classList.remove('active'));
    activeBtn.classList.add('active');
  }
}

function applyLanguage() {
  // Update static UI elements
  document.querySelector('header h1').textContent = t('title');
  document.getElementById('cents-label').textContent = t('cents');
  footerText.textContent = t('footer');

  // Re-render instrument buttons with translated labels
  renderInstrumentButtons();

  // Update start button
  if (isListening) {
    startBtn.textContent = t('stop');
  } else {
    startBtn.textContent = t('startTuning');
  }

  // Re-render target notes
  renderTargetNotes();
  resetDisplay();
}

langBtns.forEach(btn => {
  btn.addEventListener('click', async () => {
    langBtns.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentLang = btn.dataset.lang;
    await loadLanguage(currentLang);
    // Auto-switch to Latin notation when French is selected
    if (currentLang === 'fr') {
      useLatinNotation = true;
      notationBtns.forEach(b => b.classList.remove('active'));
      document.querySelector('[data-notation="latin"]').classList.add('active');
      NOTE_NAMES = NOTE_NAMES_LATIN;
    }
    applyLanguage();
  });
});

// ===== Notation Toggle =====
notationBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    notationBtns.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    useLatinNotation = btn.dataset.notation === 'latin';
    NOTE_NAMES = useLatinNotation ? NOTE_NAMES_LATIN : NOTE_NAMES_STANDARD;
    renderTargetNotes();
  });
});

// ===== Init =====
async function boot() {
  // Load instruments and default language, then render
  await loadInstruments();
  if (INSTRUMENT_ORDER.length > 0) {
    currentInstrument = INSTRUMENT_ORDER[0];
  }
  await loadLanguage('en');
  applyLanguage();
}

boot();

// Register Service Worker for PWA
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// Resume AudioContext when tab/app becomes visible again (mobile browsers suspend it)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && isListening && audioContext) {
    audioContext.resume();
  }
});
