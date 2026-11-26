/**
 * SVG diagram generators for Guitar chord voicings and Piano 2-octave keyboards.
 */

import {
  PREFERRED_NOTE_NAMES,
  getGuitarVoicing,
  getPianoNotesForChord,
  formatChordName
} from './music-theory.js';

const STRING_LABELS = ['E', 'A', 'D', 'G', 'B', 'E'];

/**
 * Render an SVG Guitar Chord Diagram into the given container element.
 */
export function renderGuitarDiagram(container, rootPc, suffix = '') {
  const frets = getGuitarVoicing(rootPc, suffix);
  const symbol = formatChordName(rootPc, suffix);

  const positiveFrets = frets.filter((f) => f > 0);
  const minFret = positiveFrets.length ? Math.min(...positiveFrets) : 1;
  const maxFret = positiveFrets.length ? Math.max(...positiveFrets) : 1;

  // Show nut (fret 1..5) if chord fits within first 4 frets
  const startFret = maxFret <= 4 ? 1 : minFret;
  const numFrets = 4;

  const width = 220;
  const height = 228;
  const padLeft = 36;
  const padRight = 24;
  const padTop = 36;
  const padBottom = 26;

  const gridW = width - padLeft - padRight;
  const gridH = height - padTop - padBottom;
  const stringGap = gridW / 5;
  const fretGap = gridH / numFrets;

  let svg = `<svg viewBox="0 0 ${width} ${height}" class="guitar-svg" role="img" aria-label="Diagram chord gitar ${symbol}">`;

  // Nut or starting fret indicator
  if (startFret === 1) {
    svg += `<rect x="${padLeft - 1}" y="${padTop - 4}" width="${gridW + 2}" height="5" rx="1" class="svg-nut" />`;
  } else {
    svg += `<text x="${padLeft - 10}" y="${padTop + fretGap * 0.65}" text-anchor="end" class="svg-fret-num">${startFret}fr</text>`;
  }

  // Horizontal fret lines
  for (let f = 0; f <= numFrets; f++) {
    const y = padTop + f * fretGap;
    svg += `<line x1="${padLeft}" y1="${y}" x2="${padLeft + gridW}" y2="${y}" class="svg-fret-line" />`;
  }

  // Vertical string lines
  for (let s = 0; s < 6; s++) {
    const x = padLeft + s * stringGap;
    const strokeW = s < 3 ? 1.8 : 1.2;
    svg += `<line x1="${x}" y1="${padTop}" x2="${x}" y2="${padTop + gridH}" stroke-width="${strokeW}" class="svg-string-line" />`;
    svg += `<text x="${x}" y="${height - 6}" text-anchor="middle" class="svg-string-label">${STRING_LABELS[s]}</text>`;
  }

  // Detect simple barre at startFret (if 3+ strings share startFret and none are open)
  const hasOpen = frets.some((f) => f === 0);
  const barreStrings = [];
  if (!hasOpen && startFret > 0) {
    frets.forEach((f, idx) => {
      if (f === startFret) barreStrings.push(idx);
    });
  }

  if (barreStrings.length >= 3) {
    const firstS = barreStrings[0];
    const lastS = barreStrings[barreStrings.length - 1];
    const bx1 = padLeft + firstS * stringGap;
    const bx2 = padLeft + lastS * stringGap;
    const by = padTop + fretGap * 0.5;
    svg += `<line x1="${bx1}" y1="${by}" x2="${bx2}" y2="${by}" stroke-width="14" stroke-linecap="round" class="svg-barre" />`;
  }

  // Draw open (O), muted (X), and fretted finger dots
  frets.forEach((fret, sIdx) => {
    const x = padLeft + sIdx * stringGap;
    if (fret === -1) {
      svg += `<text x="${x}" y="${padTop - 13}" text-anchor="middle" class="svg-mute">X</text>`;
    } else if (fret === 0) {
      svg += `<circle cx="${x}" cy="${padTop - 17}" r="5" fill="none" stroke-width="1.8" class="svg-open" />`;
    } else {
      const relFret = fret - startFret + 1;
      if (relFret >= 1 && relFret <= numFrets) {
        const cy = padTop + (relFret - 0.5) * fretGap;
        svg += `<circle cx="${x}" cy="${cy}" r="8" class="svg-dot" />`;
      }
    }
  });

  svg += '</svg>';
  container.innerHTML = svg;
}

/**
 * Render a 2-octave SVG Piano Keyboard (C3=48 to B4=71) with active chord keys highlighted.
 */
export function renderPianoDiagram(container, rootPc, suffix = '') {
  const activeMidis = new Set(getPianoNotesForChord(rootPc, suffix));
  const symbol = formatChordName(rootPc, suffix);

  // Build 14 white keys across 2 octaves (C3..B4)
  const WHITE_PCS = [0, 2, 4, 5, 7, 9, 11];
  const BLACK_PC_OFFSETS = {
    1: 0, // C# after C (index 0)
    3: 1, // D# after D (index 1)
    6: 3, // F# after F (index 3)
    8: 4, // G# after G (index 4)
    10: 5 // A# after A (index 5)
  };

  const whiteKeyW = 28;
  const whiteKeyH = 128;
  const blackKeyW = 18;
  const blackKeyH = 78;
  const totalW = whiteKeyW * 14 + 4;
  const totalH = whiteKeyH + 4;

  let whiteKeysSvg = '';
  let blackKeysSvg = '';
  let whiteIndex = 0;

  for (let octave = 3; octave <= 4; octave++) {
    const octaveBaseMidi = (octave + 1) * 12;
    const octaveStartWhiteIdx = whiteIndex;

    for (const pc of WHITE_PCS) {
      const midi = octaveBaseMidi + pc;
      const x = 2 + whiteIndex * whiteKeyW;
      const isActive = activeMidis.has(midi);
      const isRoot = isActive && pc === rootPc;
      const cls = isRoot
        ? 'piano-white active root'
        : isActive
          ? 'piano-white active'
          : 'piano-white';

      whiteKeysSvg += `<rect x="${x}" y="2" width="${whiteKeyW}" height="${whiteKeyH}" rx="3" class="${cls}" />`;
      if (isActive) {
        whiteKeysSvg += `<text x="${x + whiteKeyW / 2}" y="${whiteKeyH - 10}" text-anchor="middle" class="piano-label-white">${PREFERRED_NOTE_NAMES[pc]}</text>`;
      }
      whiteIndex++;
    }

    // Black keys for this octave
    for (const [pcStr, afterWhite] of Object.entries(BLACK_PC_OFFSETS)) {
      const pc = Number(pcStr);
      const midi = octaveBaseMidi + pc;
      const x = 2 + (octaveStartWhiteIdx + afterWhite + 1) * whiteKeyW - blackKeyW / 2;
      const isActive = activeMidis.has(midi);
      const isRoot = isActive && pc === rootPc;
      const cls = isRoot
        ? 'piano-black active root'
        : isActive
          ? 'piano-black active'
          : 'piano-black';

      blackKeysSvg += `<rect x="${x}" y="2" width="${blackKeyW}" height="${blackKeyH}" rx="2" class="${cls}" />`;
      if (isActive) {
        blackKeysSvg += `<text x="${x + blackKeyW / 2}" y="${blackKeyH - 10}" text-anchor="middle" class="piano-label-black">${PREFERRED_NOTE_NAMES[pc]}</text>`;
      }
    }
  }

  const svg = `<svg viewBox="0 0 ${totalW} ${totalH}" class="piano-svg" role="img" aria-label="Diagram tuts piano chord ${symbol}">${whiteKeysSvg}${blackKeysSvg}</svg>`;
  container.innerHTML = svg;
}
