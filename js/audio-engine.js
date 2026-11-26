/**
 * Real-time & offline Web Audio analysis engine:
 * - YIN-style normalized difference pitch detection (for vocal fundamental f0)
 * - FFT-based 12-bin Chromagram (Pitch Class Profile) for chords & musical key
 * - Rolling key histogram + offline AudioBuffer full-track key/chord scanner
 */

import {
  frequencyToNote,
  detectKeyFromChroma,
  detectKeyFromVocalProfile,
  detectChordFromChroma,
  getDiatonicChords
} from './music-theory.js';

/**
 * Detect fundamental frequency (Hz) from time-domain audio buffer using YIN-inspired
 * cumulative mean normalized difference function.
 */
export function detectPitchYIN(buffer, sampleRate, minFreq = 75, maxFreq = 950) {
  // Check RMS energy first to skip silence/background hiss
  let rms = 0;
  for (let i = 0; i < buffer.length; i++) {
    rms += buffer[i] * buffer[i];
  }
  rms = Math.sqrt(rms / buffer.length);
  if (rms < 0.012) {
    return { freq: null, clarity: 0, rms };
  }

  const halfLen = Math.floor(buffer.length / 2);
  const minTau = Math.max(2, Math.floor(sampleRate / maxFreq));
  const maxTau = Math.min(halfLen - 1, Math.floor(sampleRate / minFreq));
  if (maxTau <= minTau) {
    return { freq: null, clarity: 0, rms };
  }

  const diff = new Float32Array(maxTau + 1);
  for (let tau = minTau; tau <= maxTau; tau++) {
    let sum = 0;
    for (let i = 0; i < halfLen; i++) {
      const d = buffer[i] - buffer[i + tau];
      sum += d * d;
    }
    diff[tau] = sum;
  }

  // Cumulative mean normalized difference
  const cmndf = new Float32Array(maxTau + 1);
  cmndf[0] = 1;
  let runningSum = 0;
  for (let tau = 1; tau <= maxTau; tau++) {
    runningSum += diff[tau];
    cmndf[tau] = runningSum > 0 ? (diff[tau] * tau) / runningSum : 1;
  }

  const threshold = 0.16;
  let tauEstimate = -1;
  for (let tau = minTau; tau <= maxTau; tau++) {
    if (cmndf[tau] < threshold) {
      while (tau + 1 <= maxTau && cmndf[tau + 1] < cmndf[tau]) {
        tau++;
      }
      tauEstimate = tau;
      break;
    }
  }

  // Fallback to global minimum if slightly above threshold
  if (tauEstimate === -1) {
    let minVal = Infinity;
    for (let tau = minTau; tau <= maxTau; tau++) {
      if (cmndf[tau] < minVal) {
        minVal = cmndf[tau];
        tauEstimate = tau;
      }
    }
    if (minVal > 0.35) {
      return { freq: null, clarity: 0, rms };
    }
  }

  // Parabolic interpolation for sub-sample accuracy
  let betterTau = tauEstimate;
  if (tauEstimate > minTau && tauEstimate < maxTau) {
    const s0 = cmndf[tauEstimate - 1];
    const s1 = cmndf[tauEstimate];
    const s2 = cmndf[tauEstimate + 1];
    const denom = 2 * (2 * s1 - s2 - s0);
    if (Math.abs(denom) > 1e-6) {
      betterTau = tauEstimate + (s2 - s0) / denom;
    }
  }

  const freq = sampleRate / betterTau;
  const clarity = Math.max(0, Math.min(1, 1 - cmndf[tauEstimate]));
  return { freq, clarity, rms };
}

/**
 * Compute 12-bin chromagram from FFT magnitude/dB spectrum.
 */
export function computeChromaFromSpectrum(freqDataDb, sampleRate, fftSize) {
  const chroma = new Float32Array(12);
  const binHz = sampleRate / fftSize;
  const minBin = Math.max(1, Math.floor(75 / binHz));
  const maxBin = Math.min(freqDataDb.length - 1, Math.ceil(2200 / binHz));

  for (let bin = minBin; bin <= maxBin; bin++) {
    const db = freqDataDb[bin];
    if (db < -78) continue;
    // Convert dB to linear energy
    const mag = Math.pow(10, db / 20);
    const freq = bin * binHz;
    const midiFloat = 69 + 12 * Math.log2(freq / 440);
    const midi = Math.round(midiFloat);
    const pc = ((midi % 12) + 12) % 12;

    // Weight mid-range frequencies slightly higher than extreme bass/treble
    const weight = freq >= 120 && freq <= 1000 ? 1.25 : 0.85;
    chroma[pc] += mag * mag * weight;
  }

  return chroma;
}

/**
 * Offline full-track analyzer: scans an AudioBuffer using Goertzel-like / DFT
 * energy on 12 pitch classes across octaves C2..B5 to immediately determine
 * the song's overall musical key (Nada Dasar) and primary chord palette.
 */
export function analyzeAudioBufferKey(audioBuffer) {
  const channelData = audioBuffer.getChannelData(0);
  const sampleRate = audioBuffer.sampleRate;
  const totalSamples = channelData.length;

  // Sample up to ~36 evenly spaced windows (each 2048 samples) across the track
  const windowSize = 2048;
  const numWindows = Math.min(36, Math.max(8, Math.floor(totalSamples / (sampleRate * 1.5))));
  const step = Math.max(windowSize, Math.floor((totalSamples - windowSize) / numWindows));

  const globalChroma = new Float32Array(12);
  const chordCounts = new Map();

  // Precompute target frequencies for C2 (36) to B5 (83)
  const targetNotes = [];
  for (let midi = 36; midi <= 83; midi++) {
    const freq = 440 * Math.pow(2, (midi - 69) / 12);
    const pc = midi % 12;
    const k = (freq * windowSize) / sampleRate;
    const omega = (2 * Math.PI * k) / windowSize;
    targetNotes.push({
      pc,
      coeff: 2 * Math.cos(omega)
    });
  }

  // Hann window
  const hann = new Float32Array(windowSize);
  for (let i = 0; i < windowSize; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (windowSize - 1)));
  }

  const windowFrames = [];

  for (let w = 0; w < numWindows; w++) {
    const start = w * step;
    if (start + windowSize > totalSamples) break;

    const frameChroma = new Float32Array(12);
    let energy = 0;
    for (let i = 0; i < windowSize; i++) {
      const s = channelData[start + i];
      energy += s * s;
    }
    if (Math.sqrt(energy / windowSize) < 0.01) continue;

    // Goertzel algorithm for each MIDI note
    for (const note of targetNotes) {
      let sPrev = 0;
      let sPrev2 = 0;
      for (let i = 0; i < windowSize; i++) {
        const sample = channelData[start + i] * hann[i];
        const s = sample + note.coeff * sPrev - sPrev2;
        sPrev2 = sPrev;
        sPrev = s;
      }
      const power = sPrev2 * sPrev2 + sPrev * sPrev - note.coeff * sPrev * sPrev2;
      let frameSum = 0;
      for (let pc = 0; pc < 12; pc++) frameSum += frameChroma[pc];
      if (frameSum > 0) {
        for (let pc = 0; pc < 12; pc++) {
          globalChroma[pc] += frameChroma[pc] / frameSum;
        }
      }
    }

    windowFrames.push({
      time: start / sampleRate,
      chroma: frameChroma
    });
  }

  const keyResult = detectKeyFromChroma(Array.from(globalChroma));
  if (!keyResult) return null;

  // Estimate most frequent chords across the sampled windows
  for (const frame of windowFrames) {
    const chord = detectChordFromChroma(Array.from(frame.chroma), { currentKey: keyResult });
    if (chord) {
      chordCounts.set(chord.symbol, (chordCounts.get(chord.symbol) || 0) + 1);
    }
  }

  const diatonic = getDiatonicChords(keyResult.rootPc, keyResult.mode);
  const topDetectedChords = Array.from(chordCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([symbol]) => symbol);

  return {
    key: keyResult,
    diatonic,
    topDetectedChords
  };
}

/**
 * Controller class managing live AudioContext analysis for both Microphone and Audio Element.
 */
export class LiveAudioAnalyzer {
  constructor(onUpdate, onError) {
    this.onUpdate = onUpdate;
    this.onError = onError;
    this.audioCtx = null;
    this.analyser = null;
    this.source = null;
    this.mediaStream = null;
    this.mediaElementSourceMap = new WeakMap();
    this.rafId = null;
    this.isRunning = false;

    this.timeBuffer = null;
    this.freqBuffer = null;

    // Rolling chroma buffers & clean vocal histogram
    this.shortChroma = new Float32Array(12);
    this.keyChroma = new Float32Array(12);
    this.sessionChroma = new Float32Array(12);
    this.vocalHistogram = new Float32Array(12);
    this.sessionFrames = 0;
    this.vocalFrames = 0;
    this.firstVocalPc = null;
    this.lastVocalPc = null;
    this.prevVocalMidi = null;
    this.lastChordSymbol = null;
    this.chordStableCount = 0;
    this.candidateChord = null;
    this.lastUpdateTs = 0;
  }

  ensureContext() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      throw new Error('Browser ini tidak mendukung Web Audio API.');
    }
    if (!this.audioCtx) {
      this.audioCtx = new AudioCtx();
    }
    if (this.audioCtx.state === 'suspended') {
      return this.audioCtx.resume();
    }
    return Promise.resolve();
  }

  setupAnalyser() {
    this.analyser = this.audioCtx.createAnalyser();
    this.analyser.fftSize = 4096;
    this.analyser.smoothingTimeConstant = 0.72;
    this.timeBuffer = new Float32Array(this.analyser.fftSize);
    this.freqBuffer = new Float32Array(this.analyser.frequencyBinCount);
  }

  resetSession() {
    this.shortChroma.fill(0);
    this.keyChroma.fill(0);
    this.sessionChroma.fill(0);
    this.vocalHistogram.fill(0);
    this.sessionFrames = 0;
    this.vocalFrames = 0;
    this.firstVocalPc = null;
    this.lastVocalPc = null;
    this.prevVocalMidi = null;
    this.lastChordSymbol = null;
    this.candidateChord = null;
    this.chordStableCount = 0;
  }

  /**
   * Compute full-session key and diatonic chord list from all accumulated microphone frames.
   * Prioritizes clean pitched vocal notes when singing is detected; falls back to normalized chroma for instruments.
   */
  getSessionAnalysis() {
    if (this.sessionFrames < 6 && this.vocalFrames < 6) return null;

    let keyResult = null;
    if (this.vocalFrames >= 8) {
      keyResult = detectKeyFromVocalProfile(
        Array.from(this.vocalHistogram),
        this.firstVocalPc,
        this.lastVocalPc
      );
    }

    if (!keyResult) {
      keyResult = detectKeyFromChroma(Array.from(this.sessionChroma));
    }

    if (!keyResult) return null;
    return {
      key: keyResult,
      diatonic: getDiatonicChords(keyResult.rootPc, keyResult.mode),
      frameCount: this.sessionFrames,
      vocalFrames: this.vocalFrames
    };
  }

  async startMicrophone() {
    this.stop();
    this.resetSession();
    await this.ensureContext();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Akses mikrofon tidak tersedia di browser atau koneksi non-HTTPS.');
    }

    this.mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: true
      }
    });

    this.setupAnalyser();
    this.source = this.audioCtx.createMediaStreamSource(this.mediaStream);
    this.source.connect(this.analyser);
    this.isRunning = true;
    this.loop(true);
  }

  async attachAudioElement(audioEl) {
    this.stopLoopOnly();
    await this.ensureContext();
    if (!this.analyser) {
      this.setupAnalyser();
    }

    let elementSource = this.mediaElementSourceMap.get(audioEl);
    if (!elementSource) {
      elementSource = this.audioCtx.createMediaElementSource(audioEl);
      this.mediaElementSourceMap.set(audioEl, elementSource);
    }

    try {
      elementSource.disconnect();
    } catch {
      // Ignore if not previously connected
    }

    elementSource.connect(this.analyser);
    this.analyser.connect(this.audioCtx.destination);
    this.source = elementSource;
    this.isRunning = true;
    this.loop(false);
  }

  stopLoopOnly() {
    this.isRunning = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  stop() {
    this.stopLoopOnly();
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((t) => t.stop());
      this.mediaStream = null;
    }
    if (this.source && !(this.source instanceof MediaElementAudioSourceNode)) {
      try {
        this.source.disconnect();
      } catch {
        // Ignore
      }
    }
    if (this.analyser) {
      try {
        this.analyser.disconnect();
      } catch {
        // Ignore
      }
    }
  }

  loop(isMicMode) {
    if (!this.isRunning || !this.analyser) return;

    this.analyser.getFloatTimeDomainData(this.timeBuffer);
    this.analyser.getFloatFrequencyData(this.freqBuffer);

    const pitch = detectPitchYIN(this.timeBuffer, this.audioCtx.sampleRate);
    const note = pitch.freq ? frequencyToNote(pitch.freq) : null;

    // Accumulate chromagram when signal is above noise floor
    let hasSignal = pitch.rms >= 0.012;
    if (hasSignal) {
      const frameChroma = computeChromaFromSpectrum(
        this.freqBuffer,
        this.audioCtx.sampleRate,
        this.analyser.fftSize
      );

      let frameSum = 0;
      for (let i = 0; i < 12; i++) frameSum += frameChroma[i];

      // Decay short-window chroma for responsive chord tracking (~0.6s)
      for (let i = 0; i < 12; i++) {
        const normVal = frameSum > 0 ? frameChroma[i] / frameSum : 0;
        this.shortChroma[i] = this.shortChroma[i] * 0.82 + normVal * 0.18;
        this.keyChroma[i] = this.keyChroma[i] * 0.992 + normVal * 0.008;
        this.sessionChroma[i] += normVal;
      }
      this.sessionFrames++;

      // High-confidence vocal pitch tracking (reject breath/consonant spikes)
      if (note && pitch.clarity >= 0.78 && pitch.rms >= 0.015) {
        const isStable = this.prevVocalMidi !== null && Math.abs(note.midi - this.prevVocalMidi) <= 2;
        if (isStable) {
          this.vocalHistogram[note.pitchClass] += pitch.clarity * (1 + Math.min(1, pitch.rms * 8));
          this.vocalFrames++;
          if (this.firstVocalPc === null) this.firstVocalPc = note.pitchClass;
          this.lastVocalPc = note.pitchClass;
        }
        this.prevVocalMidi = note.midi;
        this.keyChroma[note.pitchClass] += 0.35;
      } else {
        this.prevVocalMidi = null;
      }
    }

    const now = performance.now();
    if (now - this.lastUpdateTs >= 65) {
      this.lastUpdateTs = now;
      // In mic mode, do not emit fluctuating key estimates mid-singing; wait for getSessionAnalysis()
      const detectedKey = isMicMode ? null : detectKeyFromChroma(Array.from(this.keyChroma));
      const rawChord = hasSignal
        ? detectChordFromChroma(Array.from(this.shortChroma), {
            activePitchClass: note ? note.pitchClass : null,
            currentKey: detectedKey,
            isSoloVocal: isMicMode && Boolean(note && pitch.clarity > 0.78)
          })
        : null;

      // Stabilize chord changes to avoid flickering
      let stableChord = this.lastChordSymbol;
      if (rawChord) {
        if (this.candidateChord && this.candidateChord.symbol === rawChord.symbol) {
          this.chordStableCount++;
        } else {
          this.candidateChord = rawChord;
          this.chordStableCount = 1;
        }
        if (this.chordStableCount >= 3) {
          stableChord = rawChord;
          this.lastChordSymbol = rawChord;
        }
      }

      this.onUpdate({
        rms: pitch.rms,
        note,
        clarity: pitch.clarity,
        key: detectedKey,
        chord: stableChord,
        timeBuffer: this.timeBuffer
      });
    }

    this.rafId = requestAnimationFrame(() => this.loop(isMicMode));
  }
}
