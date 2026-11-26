/**
 * Music theory primitives: notes, scales, Krumhansl-Schmuckler key profiles,
 * chord templates, guitar voicings, piano key mappings, and Web Audio chord playback.
 */

export const NOTE_NAMES_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const NOTE_NAMES_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

// Prefer common musical spellings per root index
export const PREFERRED_NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

// Krumhansl-Schmuckler key profiles (major & minor)
export const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
export const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

// Chord templates as semitone intervals from root
export const CHORD_TEMPLATES = [
  { suffix: '', label: 'Mayor', intervals: [0, 4, 7], weight: 1.0 },
  { suffix: 'm', label: 'Minor', intervals: [0, 3, 7], weight: 1.0 },
  { suffix: '7', label: 'Dominan 7', intervals: [0, 4, 7, 10], weight: 0.92 },
  { suffix: 'm7', label: 'Minor 7', intervals: [0, 3, 7, 10], weight: 0.92 },
  { suffix: 'maj7', label: 'Mayor 7', intervals: [0, 4, 7, 11], weight: 0.9 },
  { suffix: 'sus4', label: 'Sus4', intervals: [0, 5, 7], weight: 0.88 },
  { suffix: 'dim', label: 'Diminished', intervals: [0, 3, 6], weight: 0.82 }
];

// Diatonic scale degrees for Major and Natural Minor keys
const MAJOR_SCALE_INTERVALS = [0, 2, 4, 5, 7, 9, 11];
const MAJOR_DIATONIC_QUALITIES = ['', 'm', 'm', '', '', 'm', 'dim'];
const MAJOR_ROMAN = ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°'];

const MINOR_SCALE_INTERVALS = [0, 2, 3, 5, 7, 8, 10];
const MINOR_DIATONIC_QUALITIES = ['m', 'dim', '', 'm', 'm', '', ''];
const MINOR_ROMAN = ['i', 'ii°', 'III', 'iv', 'v', 'VI', 'VII'];

/**
 * Convert frequency (Hz) to MIDI note number, note name, octave, and cents offset.
 */
export function frequencyToNote(freq) {
  if (!freq || freq <= 0 || !Number.isFinite(freq)) return null;
  const midiFloat = 69 + 12 * Math.log2(freq / 440);
  const midi = Math.round(midiFloat);
  const cents = Math.round((midiFloat - midi) * 100);
  const pitchClass = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;
  return {
    freq,
    midi,
    pitchClass,
    name: PREFERRED_NOTE_NAMES[pitchClass],
    octave,
    fullName: `${PREFERRED_NOTE_NAMES[pitchClass]}${octave}`,
    cents
  };
}

export function transposePitchClass(pc, semitones) {
  return ((pc + semitones) % 12 + 12) % 12;
}

export function formatChordName(rootPc, suffix = '') {
  return `${PREFERRED_NOTE_NAMES[((rootPc % 12) + 12) % 12]}${suffix}`;
}

/**
 * Parse a chord symbol like "F#m7" or "Bbmaj7" into { rootPc, suffix }.
 */
export function parseChordSymbol(symbol) {
  if (!symbol) return { rootPc: 0, suffix: '' };
  const match = symbol.match(/^([A-G][#b]?)(.*)$/);
  if (!match) return { rootPc: 0, suffix: '' };
  const [, rootStr, suffix] = match;
  let rootPc = NOTE_NAMES_SHARP.indexOf(rootStr);
  if (rootPc === -1) rootPc = NOTE_NAMES_FLAT.indexOf(rootStr);
  if (rootPc === -1) rootPc = 0;
  return { rootPc, suffix };
}

/**
 * Pearson correlation between two 12-element vectors.
 */
function pearsonCorrelation(a, b) {
  let sumA = 0;
  let sumB = 0;
  for (let i = 0; i < 12; i++) {
    sumA += a[i];
    sumB += b[i];
  }
  const meanA = sumA / 12;
  const meanB = sumB / 12;
  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let i = 0; i < 12; i++) {
    const da = a[i] - meanA;
    const db = b[i] - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  const den = Math.sqrt(denA * denB);
  return den === 0 ? 0 : num / den;
}

/**
 * Estimate musical key (Nada Dasar) from a 12-bin chroma histogram.
 * Returns top key and relative key with confidence (0..100).
 */
export function detectKeyFromChroma(chroma) {
  const total = chroma.reduce((acc, v) => acc + v, 0);
  if (total <= 0.0001) return null;

  const candidates = [];
  for (let root = 0; root < 12; root++) {
    const rotated = new Array(12);
    for (let i = 0; i < 12; i++) {
      rotated[i] = chroma[(root + i) % 12];
    }
    const majScore = pearsonCorrelation(rotated, MAJOR_PROFILE);
    const minScore = pearsonCorrelation(rotated, MINOR_PROFILE);

    candidates.push({
      rootPc: root,
      mode: 'major',
      label: `${PREFERRED_NOTE_NAMES[root]} Mayor`,
      shortLabel: PREFERRED_NOTE_NAMES[root],
      score: majScore
    });
    candidates.push({
      rootPc: root,
      mode: 'minor',
      label: `${PREFERRED_NOTE_NAMES[root]} Minor`,
      shortLabel: `${PREFERRED_NOTE_NAMES[root]}m`,
      score: minScore
    });
  }

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  const second = candidates[1];

  // Relative key (e.g., C Major <-> A Minor)
  const relRoot = best.mode === 'major'
    ? transposePitchClass(best.rootPc, 9)
    : transposePitchClass(best.rootPc, 3);
  const relMode = best.mode === 'major' ? 'minor' : 'major';
  const relativeLabel = relMode === 'major'
    ? `${PREFERRED_NOTE_NAMES[relRoot]} Mayor`
    : `${PREFERRED_NOTE_NAMES[relRoot]} Minor`;

  const confidence = Math.max(
    35,
    Math.min(99, Math.round(50 + best.score * 45 + (best.score - second.score) * 30))
  );

  return {
    ...best,
    relativeLabel,
    confidence
  };
}

/**
 * High-accuracy key detection for sung vocal melodies.
 * Combines 7-note diatonic scale coverage, Krumhansl-Schmuckler correlation,
 * and melodic cadence cues (starting & ending tonic notes).
 */
export function detectKeyFromVocalProfile(vocalHistogram, firstNotePc = null, lastNotePc = null) {
  const total = vocalHistogram.reduce((acc, v) => acc + v, 0);
  if (total <= 0.0001) return null;

  const norm = vocalHistogram.map((v) => v / total);
  const candidates = [];

  for (let root = 0; root < 12; root++) {
    const rotated = new Array(12);
    for (let i = 0; i < 12; i++) {
      rotated[i] = norm[(root + i) % 12];
    }

    // Major candidate
    const majScale = new Set(MAJOR_SCALE_INTERVALS.map((iv) => transposePitchClass(root, iv)));
    let majInScale = 0;
    for (let pc = 0; pc < 12; pc++) {
      if (majScale.has(pc)) majInScale += norm[pc];
    }
    const majCorr = pearsonCorrelation(rotated, MAJOR_PROFILE);
    const majCadence =
      (lastNotePc === root ? 0.14 : 0) +
      (firstNotePc === root ? 0.07 : 0) +
      (norm[root] * 0.12);
    const majScore = majInScale * 0.58 + majCorr * 0.30 + majCadence;

    candidates.push({
      rootPc: root,
      mode: 'major',
      label: `${PREFERRED_NOTE_NAMES[root]} Mayor`,
      shortLabel: PREFERRED_NOTE_NAMES[root],
      score: majScore,
      inScaleRatio: majInScale
    });

    // Minor candidate
    const minScale = new Set(MINOR_SCALE_INTERVALS.map((iv) => transposePitchClass(root, iv)));
    let minInScale = 0;
    for (let pc = 0; pc < 12; pc++) {
      if (minScale.has(pc)) minInScale += norm[pc];
    }
    const minCorr = pearsonCorrelation(rotated, MINOR_PROFILE);
    const minCadence =
      (lastNotePc === root ? 0.14 : 0) +
      (firstNotePc === root ? 0.07 : 0) +
      (norm[root] * 0.12);
    const minScore = minInScale * 0.58 + minCorr * 0.30 + minCadence;

    candidates.push({
      rootPc: root,
      mode: 'minor',
      label: `${PREFERRED_NOTE_NAMES[root]} Minor`,
      shortLabel: `${PREFERRED_NOTE_NAMES[root]}m`,
      score: minScore,
      inScaleRatio: minInScale
    });
  }

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  const second = candidates[1];

  const relRoot = best.mode === 'major'
    ? transposePitchClass(best.rootPc, 9)
    : transposePitchClass(best.rootPc, 3);
  const relMode = best.mode === 'major' ? 'minor' : 'major';
  const relativeLabel = relMode === 'major'
    ? `${PREFERRED_NOTE_NAMES[relRoot]} Mayor`
    : `${PREFERRED_NOTE_NAMES[relRoot]} Minor`;

  const confidence = Math.max(
    45,
    Math.min(98, Math.round(best.inScaleRatio * 65 + (best.score - second.score) * 140 + 18))
  );

  return {
    ...best,
    relativeLabel,
    confidence
  };
}

/**
 * Get the 7 diatonic chords for a given key (rootPc, mode).
 */
export function getDiatonicChords(rootPc, mode = 'major') {
  const intervals = mode === 'major' ? MAJOR_SCALE_INTERVALS : MINOR_SCALE_INTERVALS;
  const qualities = mode === 'major' ? MAJOR_DIATONIC_QUALITIES : MINOR_DIATONIC_QUALITIES;
  const romans = mode === 'major' ? MAJOR_ROMAN : MINOR_ROMAN;

  return intervals.map((interval, idx) => {
    const pc = transposePitchClass(rootPc, interval);
    const suffix = qualities[idx];
    return {
      degree: romans[idx],
      rootPc: pc,
      suffix,
      symbol: formatChordName(pc, suffix)
    };
  });
}

/**
 * Match a 12-bin chroma vector against chord templates.
 * If a vocal pitchClass is active and chroma is sparse (solo singing),
 * bias toward diatonic chords of the active key that contain that vocal note.
 */
export function detectChordFromChroma(chroma, options = {}) {
  const { activePitchClass = null, currentKey = null, isSoloVocal = false } = options;
  const sum = chroma.reduce((a, b) => a + b, 0);
  if (sum <= 0.0001 && activePitchClass === null) return null;

  const norm = sum > 0 ? chroma.map((v) => v / sum) : new Array(12).fill(0);

  // If solo singing is detected and we have a key, prioritize diatonic harmonization containing the sung note
  if (isSoloVocal && activePitchClass !== null && currentKey) {
    const diatonic = getDiatonicChords(currentKey.rootPc, currentKey.mode);
    // Prefer I, IV, V, vi first when harmonizing a melody note
    const priorityOrder = [0, 3, 4, 5, 1, 2, 6];
    for (const idx of priorityOrder) {
      const chord = diatonic[idx];
      const tpl = CHORD_TEMPLATES.find((t) => t.suffix === chord.suffix) || CHORD_TEMPLATES[0];
      const chordPcs = tpl.intervals.map((iv) => transposePitchClass(chord.rootPc, iv));
      if (chordPcs.includes(activePitchClass)) {
        return {
          rootPc: chord.rootPc,
          suffix: chord.suffix,
          symbol: chord.symbol,
          score: 0.85
        };
      }
    }
  }

  let bestChord = null;
  let bestScore = -Infinity;

  for (let root = 0; root < 12; root++) {
    for (const tpl of CHORD_TEMPLATES) {
      let inChordEnergy = 0;
      const chordSet = new Set(tpl.intervals.map((iv) => transposePitchClass(root, iv)));

      for (let pc = 0; pc < 12; pc++) {
        if (chordSet.has(pc)) {
          const boost = pc === root ? 1.25 : 1.0;
          inChordEnergy += norm[pc] * boost;
        } else {
          inChordEnergy -= norm[pc] * 0.55;
        }
      }

      // Bonus if the chord belongs to the current detected key
      let keyBonus = 0;
      if (currentKey) {
        const diatonic = getDiatonicChords(currentKey.rootPc, currentKey.mode);
        if (diatonic.some((d) => d.rootPc === root && d.suffix === tpl.suffix)) {
          keyBonus = 0.12;
        }
      }

      // Slight bonus if active vocal note is in the chord
      let vocalBonus = 0;
      if (activePitchClass !== null && chordSet.has(activePitchClass)) {
        vocalBonus = activePitchClass === root ? 0.15 : 0.08;
      }

      const finalScore = inChordEnergy * tpl.weight + keyBonus + vocalBonus;
      if (finalScore > bestScore) {
        bestScore = finalScore;
        bestChord = {
          rootPc: root,
          suffix: tpl.suffix,
          symbol: formatChordName(root, tpl.suffix),
          score: finalScore
        };
      }
    }
  }

  return bestChord;
}

/**
 * Recommend the easiest open-chord Capo fret (0..7) for guitarists
 * based on how many open-friendly shapes (C, G, D, A, E, Am, Em, Dm) appear in the key.
 */
export function recommendCapoForKey(rootPc, mode = 'major') {
  const OPEN_FRIENDLY = new Set(['C', 'G', 'D', 'A', 'E', 'Am', 'Em', 'Dm']);
  let bestCapo = 0;
  let bestCount = -1;

  for (let capo = 0; capo <= 7; capo++) {
    const shapeRoot = transposePitchClass(rootPc, -capo);
    const diatonic = getDiatonicChords(shapeRoot, mode);
    // Focus on primary chords I, ii, iii, IV, V, vi
    const friendlyCount = diatonic
      .slice(0, 6)
      .filter((c) => OPEN_FRIENDLY.has(c.symbol)).length;

    // Prefer capo 0 if it already has >= 4 open-friendly chords
    if (friendlyCount > bestCount) {
      bestCount = friendlyCount;
      bestCapo = capo;
    }
  }

  const shapeRoot = transposePitchClass(rootPc, -bestCapo);
  return {
    capo: bestCapo,
    shapeKeyLabel: `${PREFERRED_NOTE_NAMES[shapeRoot]} ${mode === 'major' ? 'Mayor' : 'Minor'}`,
    friendlyCount: bestCount
  };
}

/**
 * Get the piano MIDI notes (between C3=48 and B4=71) for a chord symbol.
 */
export function getPianoNotesForChord(rootPc, suffix = '') {
  const tpl = CHORD_TEMPLATES.find((t) => t.suffix === suffix) || CHORD_TEMPLATES[0];
  const baseMidi = 48 + rootPc; // C3..B3
  return tpl.intervals.map((iv) => {
    let midi = baseMidi + iv;
    if (midi > 71) midi -= 12;
    return midi;
  });
}

/**
 * Guitar chord voicings: [E2, A2, D3, G3, B3, E4] where -1 = muted (X), 0 = open (O), >0 = fret.
 * Covers standard open & movable barre shapes for all 12 roots.
 */
const OPEN_VOICINGS = {
  'C': [-1, 3, 2, 0, 1, 0],
  'Cm': [-1, 3, 5, 5, 4, 3],
  'C7': [-1, 3, 2, 3, 1, 0],
  'Cm7': [-1, 3, 5, 3, 4, 3],
  'Cmaj7': [-1, 3, 2, 0, 0, 0],
  'Csus4': [-1, 3, 3, 0, 1, 1],
  'Cdim': [-1, 3, 4, 2, 4, -1],

  'D': [-1, -1, 0, 2, 3, 2],
  'Dm': [-1, -1, 0, 2, 3, 1],
  'D7': [-1, -1, 0, 2, 1, 2],
  'Dm7': [-1, -1, 0, 2, 1, 1],
  'Dmaj7': [-1, -1, 0, 2, 2, 2],
  'Dsus4': [-1, -1, 0, 2, 3, 3],
  'Ddim': [-1, -1, 0, 1, 0, 1],

  'E': [0, 2, 2, 1, 0, 0],
  'Em': [0, 2, 2, 0, 0, 0],
  'E7': [0, 2, 0, 1, 0, 0],
  'Em7': [0, 2, 0, 0, 0, 0],
  'Emaj7': [0, 2, 1, 1, 0, 0],
  'Esus4': [0, 2, 2, 2, 0, 0],
  'Edim': [0, 1, 2, 0, -1, -1],

  'F': [1, 3, 3, 2, 1, 1],
  'Fm': [1, 3, 3, 1, 1, 1],
  'F7': [1, 3, 1, 2, 1, 1],
  'Fm7': [1, 3, 1, 1, 1, 1],
  'Fmaj7': [-1, -1, 3, 2, 1, 0],
  'Fsus4': [1, 3, 3, 3, 1, 1],
  'Fdim': [-1, -1, 3, 4, 3, 4],

  'G': [3, 2, 0, 0, 0, 3],
  'Gm': [3, 5, 5, 3, 3, 3],
  'G7': [3, 2, 0, 0, 0, 1],
  'Gm7': [3, 5, 3, 3, 3, 3],
  'Gmaj7': [3, 2, 0, 0, 0, 2],
  'Gsus4': [3, 3, 0, 0, 1, 3],
  'Gdim': [3, 4, 5, 3, -1, -1],

  'A': [-1, 0, 2, 2, 2, 0],
  'Am': [-1, 0, 2, 2, 1, 0],
  'A7': [-1, 0, 2, 0, 2, 0],
  'Am7': [-1, 0, 2, 0, 1, 0],
  'Amaj7': [-1, 0, 2, 1, 2, 0],
  'Asus4': [-1, 0, 2, 2, 3, 0],
  'Adim': [-1, 0, 1, 2, 1, -1],

  'B': [-1, 2, 4, 4, 4, 2],
  'Bm': [-1, 2, 4, 4, 3, 2],
  'B7': [-1, 2, 1, 2, 0, 2],
  'Bm7': [-1, 2, 4, 2, 3, 2],
  'Bmaj7': [-1, 2, 4, 3, 4, 2],
  'Bsus4': [-1, 2, 4, 4, 5, 2],
  'Bdim': [-1, 2, 3, 4, 3, -1]
};

// Movable barre templates (relative to E-shape on fret F or A-shape on fret F)
const E_SHAPE_OFFSETS = {
  '': [0, 2, 2, 1, 0, 0],
  'm': [0, 2, 2, 0, 0, 0],
  '7': [0, 2, 0, 1, 0, 0],
  'm7': [0, 2, 0, 0, 0, 0],
  'maj7': [0, 2, 1, 1, 0, 0],
  'sus4': [0, 2, 2, 2, 0, 0],
  'dim': [0, 1, 2, 0, -1, -1]
};

const A_SHAPE_OFFSETS = {
  '': [-1, 0, 2, 2, 2, 0],
  'm': [-1, 0, 2, 2, 1, 0],
  '7': [-1, 0, 2, 0, 2, 0],
  'm7': [-1, 0, 2, 0, 1, 0],
  'maj7': [-1, 0, 2, 1, 2, 0],
  'sus4': [-1, 0, 2, 2, 3, 0],
  'dim': [-1, 0, 1, 2, 1, -1]
};

/**
 * Get guitar fret array [s6..s1] for any rootPc & suffix.
 */
export function getGuitarVoicing(rootPc, suffix = '') {
  const symbol = formatChordName(rootPc, suffix);
  if (OPEN_VOICINGS[symbol]) {
    return OPEN_VOICINGS[symbol];
  }

  // Choose E-shape (root on 6th string, E=4) or A-shape (root on 5th string, A=9)
  const eFret = ((rootPc - 4) % 12 + 12) % 12;
  const aFret = ((rootPc - 9) % 12 + 12) % 12;

  const useE = eFret <= aFret && eFret > 0;
  const baseFret = useE ? eFret : (aFret === 0 ? 12 : aFret);
  const template = (useE ? E_SHAPE_OFFSETS : A_SHAPE_OFFSETS)[suffix] || (useE ? E_SHAPE_OFFSETS[''] : A_SHAPE_OFFSETS['']);

  return template.map((offset) => (offset === -1 ? -1 : offset + baseFret));
}

/**
 * Synthesize and play a warm electric-piano chord preview using Web Audio API.
 */
let previewCtx = null;

export function playChordPreview(rootPc, suffix = '') {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;

  if (!previewCtx) {
    previewCtx = new AudioCtx();
  }
  if (previewCtx.state === 'suspended') {
    previewCtx.resume();
  }

  const midis = getPianoNotesForChord(rootPc, suffix);
  const now = previewCtx.currentTime;
  const master = previewCtx.createGain();
  master.gain.setValueAtTime(0.001, now);
  master.gain.exponentialRampToValueAtTime(0.24, now + 0.03);
  master.gain.exponentialRampToValueAtTime(0.001, now + 1.25);
  master.connect(previewCtx.destination);

  midis.forEach((midi, index) => {
    const freq = 440 * Math.pow(2, (midi - 69) / 12);
    const osc = previewCtx.createOscillator();
    const sub = previewCtx.createOscillator();
    const noteGain = previewCtx.createGain();

    osc.type = 'triangle';
    sub.type = 'sine';
    osc.frequency.setValueAtTime(freq, now + index * 0.025);
    sub.frequency.setValueAtTime(freq * 2, now + index * 0.025);

    noteGain.gain.setValueAtTime(0.45 / midis.length, now + index * 0.025);
    osc.connect(noteGain);

    const subGain = previewCtx.createGain();
    subGain.gain.setValueAtTime(0.12 / midis.length, now + index * 0.025);
    sub.connect(subGain);

    noteGain.connect(master);
    subGain.connect(master);

    osc.start(now + index * 0.025);
    sub.start(now + index * 0.025);
    osc.stop(now + 1.3);
    sub.stop(now + 1.3);
  });
}
