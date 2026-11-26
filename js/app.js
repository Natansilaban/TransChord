/**
 * TransChord main application controller.
 * Connects LiveAudioAnalyzer, offline AudioBuffer key scanner, Guitar/Piano SVG diagrams,
 * transpose/capo adaptation, chord sound preview, and light/dark theme persistence.
 */

import {
  PREFERRED_NOTE_NAMES,
  CHORD_TEMPLATES,
  transposePitchClass,
  formatChordName,
  getDiatonicChords,
  recommendCapoForKey,
  getPianoNotesForChord,
  playChordPreview
} from './music-theory.js';
import { LiveAudioAnalyzer, analyzeAudioBufferKey } from './audio-engine.js';
import { renderGuitarDiagram, renderPianoDiagram } from './diagrams.js';

const state = {
  mode: 'mic', // 'mic' | 'file'
  isMicActive: false,
  hasAnalyzedSession: false,
  selectedChord: { rootPc: 0, suffix: '' }, // Default C Major
  detectedKey: { rootPc: 0, mode: 'major', label: 'C Mayor', relativeLabel: 'A Minor', confidence: 0, isDefault: true },
  transpose: 0,
  capo: 0,
  instrumentView: 'both', // 'both' | 'guitar' | 'piano'
  history: [],
  objectUrl: null
};

// DOM references
const el = {
  themeToggle: document.getElementById('theme-toggle'),
  tabMic: document.getElementById('tab-mic'),
  tabFile: document.getElementById('tab-file'),
  panelMic: document.getElementById('panel-mic'),
  panelFile: document.getElementById('panel-file'),
  resetBtn: document.getElementById('reset-session-btn'),
  micToggleBtn: document.getElementById('mic-toggle-btn'),
  micStatusText: document.getElementById('mic-status-text'),
  waveformCanvas: document.getElementById('waveform-canvas'),
  dropzone: document.getElementById('dropzone'),
  fileInput: document.getElementById('audio-file-input'),
  filePlayerWrap: document.getElementById('file-player-wrap'),
  fileNameLabel: document.getElementById('file-name-label'),
  fileTimeLabel: document.getElementById('file-time-label'),
  audioElement: document.getElementById('audio-element'),
  loadingBanner: document.getElementById('loading-banner'),
  loadingText: document.getElementById('loading-text'),
  errorBanner: document.getElementById('error-banner'),
  errorText: document.getElementById('error-text'),
  errorRetryBtn: document.getElementById('error-retry-btn'),
  playChordBtn: document.getElementById('play-chord-btn'),
  currentChordDisplay: document.getElementById('current-chord-display'),
  chordQualityDisplay: document.getElementById('chord-quality-display'),
  detectedKeyDisplay: document.getElementById('detected-key-display'),
  relativeKeyDisplay: document.getElementById('relative-key-display'),
  vocalNoteDisplay: document.getElementById('vocal-note-display'),
  vocalFreqDisplay: document.getElementById('vocal-freq-display'),
  centsIndicator: document.getElementById('cents-indicator'),
  vocalCentsDisplay: document.getElementById('vocal-cents-display'),
  familySubtitle: document.getElementById('family-subtitle'),
  transposeDown: document.getElementById('transpose-down'),
  transposeUp: document.getElementById('transpose-up'),
  transposeValue: document.getElementById('transpose-value'),
  capoSelect: document.getElementById('capo-select'),
  suggestCapoBtn: document.getElementById('suggest-capo-btn'),
  diatonicList: document.getElementById('diatonic-chord-list'),
  playKeySelect: document.getElementById('play-key-select'),
  transposeGuideText: document.getElementById('transpose-guide-text'),
  instrumentActiveNote: document.getElementById('instrument-active-note'),
  instrumentStage: document.getElementById('instrument-stage'),
  guitarDiagram: document.getElementById('guitar-diagram'),
  pianoDiagram: document.getElementById('piano-diagram'),
  guitarShapeLabel: document.getElementById('guitar-shape-label'),
  pianoNotesLabel: document.getElementById('piano-notes-label'),
  historyList: document.getElementById('chord-history-list'),
  clearHistoryBtn: document.getElementById('clear-history-btn'),
  viewButtons: Array.from(document.querySelectorAll('[data-view]'))
};

const analyzer = new LiveAudioAnalyzer(handleLiveUpdate, handleAudioError);

// --- Theme Management ---
function initTheme() {
  const saved = localStorage.getItem('transchord_theme');
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const theme = saved || (prefersDark ? 'dark' : 'light');
  applyTheme(theme);
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('transchord_theme', theme);
  const isDark = theme === 'dark';
  el.themeToggle.setAttribute('aria-pressed', String(isDark));
  el.themeToggle.textContent = isDark ? 'Mode Terang' : 'Mode Gelap';
}

el.themeToggle.addEventListener('click', () => {
  const current = document.documentElement.getAttribute('data-theme');
  applyTheme(current === 'dark' ? 'light' : 'dark');
});

// --- UI State Helpers (Loading / Error) ---
function showLoading(message) {
  el.errorBanner.classList.add('hidden');
  el.loadingText.textContent = message;
  el.loadingBanner.classList.remove('hidden');
}

function hideLoading() {
  el.loadingBanner.classList.add('hidden');
}

function showError(message) {
  hideLoading();
  el.errorText.textContent = message;
  el.errorBanner.classList.remove('hidden');
}

function clearError() {
  el.errorBanner.classList.add('hidden');
}

el.errorRetryBtn.addEventListener('click', () => {
  clearError();
  if (state.mode === 'mic') {
    toggleMicrophone();
  } else {
    el.fileInput.click();
  }
});

// --- Tab Switching ---
function switchMode(mode) {
  state.mode = mode;
  clearError();
  const isMic = mode === 'mic';

  el.tabMic.classList.toggle('active', isMic);
  el.tabMic.setAttribute('aria-selected', String(isMic));
  el.panelMic.classList.toggle('hidden', !isMic);

  el.tabFile.classList.toggle('active', !isMic);
  el.tabFile.setAttribute('aria-selected', String(!isMic));
  el.panelFile.classList.toggle('hidden', isMic);

  if (!isMic && state.isMicActive) {
    stopMicrophone();
  }
  if (isMic && !el.audioElement.paused) {
    el.audioElement.pause();
  }
}

el.tabMic.addEventListener('click', () => switchMode('mic'));
el.tabFile.addEventListener('click', () => switchMode('file'));

// --- Microphone Control ---
async function toggleMicrophone() {
  if (state.isMicActive) {
    stopMicrophone();
    return;
  }

  clearError();
  showLoading('Meminta izin akses mikrofon...');
  try {
    await analyzer.startMicrophone();
    hideLoading();
    state.isMicActive = true;
    state.hasAnalyzedSession = false;
    state.detectedKey = {
      rootPc: 0,
      mode: 'major',
      label: 'C Mayor',
      relativeLabel: 'A Minor',
      confidence: 0,
      isDefault: true
    };
    el.micToggleBtn.textContent = 'Hentikan Mikrofon';
    el.micToggleBtn.classList.add('recording');
    el.micStatusText.textContent = 'Mendengarkan... bernyanyilah beberapa baris lalu tekan Hentikan Mikrofon.';
    renderKeyReadout();
    renderDiatonicList();
  } catch (err) {
    state.isMicActive = false;
    el.micToggleBtn.textContent = 'Mulai Mikrofon';
    el.micToggleBtn.classList.remove('recording');
    showError(
      err && err.name === 'NotAllowedError'
        ? 'Izin mikrofon ditolak. Aktifkan izin mikrofon di pengaturan browser lalu tekan Coba Lagi.'
        : `Gagal mengaktifkan mikrofon: ${err.message || 'Periksa perangkat audio kamu.'}`
    );
  }
}

function stopMicrophone() {
  analyzer.stop();
  state.isMicActive = false;
  el.micToggleBtn.textContent = 'Mulai Mikrofon';
  el.micToggleBtn.classList.remove('recording');
  clearWaveform();

  const sessionAnalysis = analyzer.getSessionAnalysis();
  if (sessionAnalysis && sessionAnalysis.key) {
    state.detectedKey = { ...sessionAnalysis.key, isDefault: false };
    state.hasAnalyzedSession = true;
    const tonic = sessionAnalysis.diatonic[0];
    if (tonic) {
      state.selectedChord = { rootPc: tonic.rootPc, suffix: tonic.suffix };
    }
    el.micStatusText.textContent = `Analisis selesai: nada dasar ${state.detectedKey.label}.`;
    renderKeyReadout();
    renderDiatonicList();
    renderActiveChordAndDiagrams();
  } else {
    state.hasAnalyzedSession = false;
    el.micStatusText.textContent = 'Suara belum cukup untuk dianalisis. Coba nyanyikan beberapa baris lagu lalu hentikan mikrofon.';
    renderDiatonicList();
  }
}

el.micToggleBtn.addEventListener('click', toggleMicrophone);

// --- Audio File Handling ---
function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

async function handleFileSelect(file) {
  if (!file) return;
  clearError();
  showLoading(`Membaca dan menganalisis nada dasar "${file.name}"...`);

  try {
    if (state.objectUrl) {
      URL.revokeObjectURL(state.objectUrl);
    }
    state.objectUrl = URL.createObjectURL(file);
    el.audioElement.src = state.objectUrl;
    el.fileNameLabel.textContent = file.name;
    el.filePlayerWrap.classList.remove('hidden');

    // Offline full-track analysis for instant key detection
    const arrayBuffer = await file.arrayBuffer();
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const decodeCtx = new AudioCtx();
    const audioBuffer = await decodeCtx.decodeAudioData(arrayBuffer);
    const analysis = analyzeAudioBufferKey(audioBuffer);
    await decodeCtx.close();

    if (analysis && analysis.key) {
      state.detectedKey = { ...analysis.key, isDefault: false };
      state.hasAnalyzedSession = true;
      const firstChord = analysis.diatonic[0];
      if (firstChord) {
        state.selectedChord = { rootPc: firstChord.rootPc, suffix: firstChord.suffix };
      }
      renderKeyReadout();
      renderDiatonicList();
      renderActiveChordAndDiagrams();
    }

    hideLoading();
  } catch (err) {
    showError(`File audio tidak dapat diproses: ${err.message || 'Pastikan format MP3, WAV, atau M4A valid.'}`);
  }
}

el.fileInput.addEventListener('change', (e) => {
  const file = e.target.files && e.target.files[0];
  if (file) handleFileSelect(file);
});

el.dropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  el.dropzone.classList.add('dragover');
});

el.dropzone.addEventListener('dragleave', () => {
  el.dropzone.classList.remove('dragover');
});

el.dropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  el.dropzone.classList.remove('dragover');
  const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (file) handleFileSelect(file);
});

el.audioElement.addEventListener('play', async () => {
  try {
    await analyzer.attachAudioElement(el.audioElement);
  } catch (err) {
    showError(`Tidak dapat memutar analisis audio: ${err.message}`);
  }
});

el.audioElement.addEventListener('pause', () => {
  analyzer.stopLoopOnly();
});

el.audioElement.addEventListener('ended', () => {
  analyzer.stopLoopOnly();
});

el.audioElement.addEventListener('timeupdate', () => {
  el.fileTimeLabel.textContent = `${formatTime(el.audioElement.currentTime)} / ${formatTime(el.audioElement.duration)}`;
});

// --- Live Audio Update Callback ---
function handleLiveUpdate({ rms, note, key, chord, timeBuffer }) {
  if (state.mode === 'mic' && timeBuffer) {
    drawWaveform(timeBuffer, rms);
  }

  // Update vocal pitch readout
  if (note) {
    const transposedPc = transposePitchClass(note.pitchClass, state.transpose);
    el.vocalNoteDisplay.textContent = `${PREFERRED_NOTE_NAMES[transposedPc]}${note.octave}`;
    el.vocalFreqDisplay.textContent = `${note.freq.toFixed(1)} Hz`;
    const clampedCents = Math.max(-50, Math.min(50, note.cents));
    const pct = 50 + clampedCents;
    el.centsIndicator.style.left = `${pct}%`;
    el.vocalCentsDisplay.textContent = `${note.cents >= 0 ? '+' : ''}${note.cents} cents`;
  } else {
    el.vocalNoteDisplay.textContent = '--';
    el.vocalFreqDisplay.textContent = '-- Hz';
    el.centsIndicator.style.left = '50%';
    el.vocalCentsDisplay.textContent = rms < 0.012 ? 'Hening / menunggu suara' : 'Mencari nada...';
  }

  if (key) {
    state.detectedKey = { ...key, isDefault: false };
    renderKeyReadout();
    // In mic mode, wait until the full singing session stops before revealing the diatonic chord list
    if (state.mode !== 'mic') {
      state.hasAnalyzedSession = true;
      renderDiatonicList();
    }
  }

  if (chord) {
    const changed =
      state.selectedChord.rootPc !== chord.rootPc || state.selectedChord.suffix !== chord.suffix;
    if (changed) {
      state.selectedChord = { rootPc: chord.rootPc, suffix: chord.suffix };
      renderActiveChordAndDiagrams();
      recordHistoryChord(chord.rootPc, chord.suffix);
    }
  }
}

function handleAudioError(err) {
  showError(err.message || 'Terjadi kesalahan analisis audio.');
}

// --- Waveform Drawing ---
function drawWaveform(buffer, rms) {
  const canvas = el.waveformCanvas;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const style = getComputedStyle(document.documentElement);
  const strokeColor = rms >= 0.012
    ? style.getPropertyValue('--accent').trim()
    : style.getPropertyValue('--border').trim();

  ctx.lineWidth = 2;
  ctx.strokeStyle = strokeColor;
  ctx.beginPath();

  const sliceWidth = w / 128;
  const step = Math.floor(buffer.length / 128);
  let x = 0;

  for (let i = 0; i < 128; i++) {
    const v = buffer[i * step] || 0;
    const y = h / 2 + v * (h * 0.45);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
    x += sliceWidth;
  }
  ctx.stroke();
}

function clearWaveform() {
  const canvas = el.waveformCanvas;
  const ctx = canvas.getContext('2d');
  if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
}

// --- Rendering Readouts, Diatonic Chords, and Diagrams ---
function renderKeyReadout() {
  if (state.isMicActive && state.mode === 'mic') {
    el.detectedKeyDisplay.textContent = 'Menganalisis nyanyian...';
    el.relativeKeyDisplay.textContent = 'Terus bernyanyi, lalu tekan Hentikan Mikrofon untuk melihat nada dasar.';
    return;
  }

  const k = state.detectedKey;
  if (k.isDefault) {
    el.detectedKeyDisplay.textContent = 'Belum terdeteksi';
    el.relativeKeyDisplay.textContent = 'Mulai bernyanyi atau putar lagu untuk mendeteksi nada dasar.';
    return;
  }

  const transposedRoot = transposePitchClass(k.rootPc, state.transpose);
  const modeName = k.mode === 'major' ? 'Mayor' : 'Minor';
  const keyLabel = `${PREFERRED_NOTE_NAMES[transposedRoot]} ${modeName}`;

  const relRoot = k.mode === 'major'
    ? transposePitchClass(transposedRoot, 9)
    : transposePitchClass(transposedRoot, 3);
  const relLabel = k.mode === 'major'
    ? `${PREFERRED_NOTE_NAMES[relRoot]} Minor`
    : `${PREFERRED_NOTE_NAMES[relRoot]} Mayor`;

  const matchStrength = k.confidence >= 78
    ? 'Kecocokan kuat'
    : k.confidence >= 60
      ? 'Kecocokan baik'
      : 'Kecocokan awal';

  el.detectedKeyDisplay.textContent = keyLabel;
  el.relativeKeyDisplay.textContent = `Relatif: ${relLabel} | ${matchStrength}`;
}

function renderActiveChordAndDiagrams() {
  const actualRoot = transposePitchClass(state.selectedChord.rootPc, state.transpose);
  const suffix = state.selectedChord.suffix;
  const actualSymbol = formatChordName(actualRoot, suffix);

  const tpl = CHORD_TEMPLATES.find((t) => t.suffix === suffix);
  el.currentChordDisplay.textContent = actualSymbol;
  el.chordQualityDisplay.textContent = tpl ? tpl.label : 'Chord';

  // Guitar shape respects Capo offset
  const guitarShapeRoot = transposePitchClass(actualRoot, -state.capo);
  const guitarSymbol = formatChordName(guitarShapeRoot, suffix);
  el.guitarShapeLabel.textContent = state.capo > 0
    ? `Bentuk ${guitarSymbol} (Capo ${state.capo})`
    : `Bentuk ${guitarSymbol}`;
  renderGuitarDiagram(el.guitarDiagram, guitarShapeRoot, suffix);

  // Piano shows actual sounding chord
  const pianoMidis = getPianoNotesForChord(actualRoot, suffix);
  const noteNames = pianoMidis.map((m) => PREFERRED_NOTE_NAMES[m % 12]).join(' - ');
  el.pianoNotesLabel.textContent = noteNames;
  renderPianoDiagram(el.pianoDiagram, actualRoot, suffix);

  el.instrumentActiveNote.textContent = `Menampilkan chord ${actualSymbol}`;
  highlightSelectedDiatonicPill();
}

function renderDiatonicList() {
  if (!state.hasAnalyzedSession) {
    el.diatonicList.innerHTML = '';
    if (state.isMicActive) {
      el.familySubtitle.textContent =
        'Sedang merekam dan menganalisis keseluruhan nyanyian... Tekan Hentikan Mikrofon setelah selesai untuk memunculkan daftar chord dasar.';
    } else {
      el.familySubtitle.textContent =
        'Daftar chord dasar akan muncul setelah kamu selesai bernyanyi dan menekan Hentikan Mikrofon, atau setelah mengunggah file lagu.';
    }
    renderTransposeGuide();
    return;
  }

  const k = state.detectedKey;
  const activeKeyRoot = transposePitchClass(k.rootPc, state.transpose);
  const diatonic = getDiatonicChords(activeKeyRoot, k.mode);

  const modeName = k.mode === 'major' ? 'Mayor' : 'Minor';
  el.familySubtitle.textContent = `Keluarga chord untuk nada dasar ${PREFERRED_NOTE_NAMES[activeKeyRoot]} ${modeName}. Klik salah satu untuk melihat jari gitar & piano.`;

  el.diatonicList.innerHTML = '';
  diatonic.forEach((item) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chord-pill';
    // Store base (untransposed) rootPc relative to transpose=0 for consistent selection
    const baseRoot = transposePitchClass(item.rootPc, -state.transpose);
    btn.dataset.rootPc = String(baseRoot);
    btn.dataset.suffix = item.suffix;
    btn.innerHTML = `<span class="chord-degree">${item.degree}</span><span class="chord-name">${item.symbol}</span>`;
    btn.addEventListener('click', () => {
      state.selectedChord = { rootPc: baseRoot, suffix: item.suffix };
      renderActiveChordAndDiagrams();
      playChordPreview(item.rootPc, item.suffix);
    });
    el.diatonicList.appendChild(btn);
  });

  highlightSelectedDiatonicPill();
  renderTransposeGuide();
}

function renderTransposeGuide() {
  const playRoot = Number(el.playKeySelect.value);
  const playName = PREFERRED_NOTE_NAMES[playRoot];

  if (!state.hasAnalyzedSession || state.detectedKey.isDefault) {
    el.transposeGuideText.textContent =
      `Setelah nada dasar terdeteksi, panduan naik atau turun transpose untuk main di chord ${playName} akan muncul di sini.`;
    return;
  }

  const targetRoot = transposePitchClass(state.detectedKey.rootPc, state.transpose);
  const targetName = PREFERRED_NOTE_NAMES[targetRoot];
  const up = ((targetRoot - playRoot) % 12 + 12) % 12;
  const down = up === 0 ? 0 : 12 - up;

  if (up === 0) {
    el.transposeGuideText.innerHTML =
      `Sudah pas di <span class="guide-highlight">${playName}</span>. Transpose: <span class="guide-highlight">0</span> (tidak perlu geser).`;
    return;
  }

  const primaryText = down <= up
    ? `Turun ${down} (-${down}) atau Naik ${up} (+${up})`
    : `Naik ${up} (+${up}) atau Turun ${down} (-${down})`;
  const capoHint = up <= 9 ? ` | Capo gitar: Fret ${up}` : '';

  el.transposeGuideText.innerHTML =
    `Untuk menyamai nada dasar <span class="guide-highlight">${targetName}</span>: ` +
    `<span class="guide-highlight">${primaryText}</span>${capoHint}`;
}

function highlightSelectedDiatonicPill() {
  const pills = el.diatonicList.querySelectorAll('.chord-pill');
  pills.forEach((pill) => {
    const match =
      Number(pill.dataset.rootPc) === state.selectedChord.rootPc &&
      pill.dataset.suffix === state.selectedChord.suffix;
    pill.classList.toggle('active', match);
    pill.setAttribute('aria-pressed', String(match));
  });
}

// --- History ---
function recordHistoryChord(rootPc, suffix) {
  const last = state.history[state.history.length - 1];
  if (last && last.rootPc === rootPc && last.suffix === suffix) return;
  state.history.push({ rootPc, suffix });
  if (state.history.length > 24) {
    state.history.shift();
  }
  renderHistory();
}

function renderHistory() {
  if (state.history.length === 0) {
    el.historyList.innerHTML =
      '<p class="empty-history">Belum ada progresi yang terekam. Mulai mikrofon atau putar lagu untuk mencatat chord.</p>';
    return;
  }

  el.historyList.innerHTML = '';
  state.history.forEach((item) => {
    const actualRoot = transposePitchClass(item.rootPc, state.transpose);
    const symbol = formatChordName(actualRoot, item.suffix);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'history-chip';
    btn.textContent = symbol;
    btn.addEventListener('click', () => {
      state.selectedChord = { rootPc: item.rootPc, suffix: item.suffix };
      renderActiveChordAndDiagrams();
      playChordPreview(actualRoot, item.suffix);
    });
    el.historyList.appendChild(btn);
  });
}

el.clearHistoryBtn.addEventListener('click', () => {
  state.history = [];
  renderHistory();
});

// --- Transpose, Capo, Instrument View, Play Sound & Reset ---
el.transposeDown.addEventListener('click', () => {
  state.transpose = Math.max(-6, state.transpose - 1);
  el.transposeValue.textContent = state.transpose > 0 ? `+${state.transpose}` : String(state.transpose);
  renderKeyReadout();
  renderDiatonicList();
  renderActiveChordAndDiagrams();
  renderHistory();
});

el.transposeUp.addEventListener('click', () => {
  state.transpose = Math.min(6, state.transpose + 1);
  el.transposeValue.textContent = state.transpose > 0 ? `+${state.transpose}` : String(state.transpose);
  renderKeyReadout();
  renderDiatonicList();
  renderActiveChordAndDiagrams();
  renderHistory();
});

el.capoSelect.addEventListener('change', (e) => {
  state.capo = Number(e.target.value);
  renderActiveChordAndDiagrams();
});

el.playKeySelect.addEventListener('change', renderTransposeGuide);

el.suggestCapoBtn.addEventListener('click', () => {
  const activeKeyRoot = transposePitchClass(state.detectedKey.rootPc, state.transpose);
  const rec = recommendCapoForKey(activeKeyRoot, state.detectedKey.mode);
  state.capo = rec.capo;
  el.capoSelect.value = String(rec.capo);
  renderActiveChordAndDiagrams();
});

el.playChordBtn.addEventListener('click', () => {
  const actualRoot = transposePitchClass(state.selectedChord.rootPc, state.transpose);
  playChordPreview(actualRoot, state.selectedChord.suffix);
});

el.viewButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    const view = btn.dataset.view;
    state.instrumentView = view;
    el.instrumentStage.className = `instrument-stage view-${view}`;
    el.viewButtons.forEach((b) => {
      const isAct = b.dataset.view === view;
      b.classList.toggle('active', isAct);
      b.setAttribute('aria-pressed', String(isAct));
    });
  });
});

el.resetBtn.addEventListener('click', () => {
  analyzer.resetSession();
  state.hasAnalyzedSession = false;
  state.detectedKey = {
    rootPc: 0,
    mode: 'major',
    label: 'C Mayor',
    relativeLabel: 'A Minor',
    confidence: 0,
    isDefault: true
  };
  state.selectedChord = { rootPc: 0, suffix: '' };
  state.transpose = 0;
  state.capo = 0;
  state.history = [];
  el.transposeValue.textContent = '0';
  el.capoSelect.value = '0';
  el.vocalNoteDisplay.textContent = '--';
  el.vocalFreqDisplay.textContent = '-- Hz';
  el.vocalCentsDisplay.textContent = 'Menunggu sinyal suara';
  el.centsIndicator.style.left = '50%';
  renderKeyReadout();
  renderDiatonicList();
  renderActiveChordAndDiagrams();
  renderHistory();
});

// Initialize app
initTheme();
renderKeyReadout();
renderDiatonicList();
renderActiveChordAndDiagrams();
renderHistory();
