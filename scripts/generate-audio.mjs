// Original procedural recordings and compositions, with no third-party samples.
// node scripts/generate-audio.mjs --ffmpeg=<path-to-ffmpeg>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const directory = fileURLToPath(new URL('../public/audio/', import.meta.url));
const ffmpeg = process.argv.find(arg => arg.startsWith('--ffmpeg='))?.slice(9) ?? 'ffmpeg';
const sampleRate = 24000;
const tau = Math.PI * 2;
let seed = 90427;
function random() { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }
function samples(seconds) { return new Float64Array(Math.round(seconds * sampleRate)); }
function frequency(midi) { return 440 * 2 ** ((midi - 69) / 12); }
function addNote(data, midi, at, length, gain, voice = 'piano') {
  const f = frequency(midi), offset = Math.round(at * sampleRate);
  for (let i = 0; i < length * sampleRate; i++) {
    const t = i / sampleRate;
    const attack = 1 - Math.exp(-t * (voice === 'pad' ? 1.8 : 130));
    const release = Math.min(1, (length - t) / (voice === 'pad' ? 1.5 : 0.15));
    const decay = voice === 'pad' ? 0.92 : Math.exp(-t * (voice === 'bell' ? 1.9 : 1.25));
    let wave;
    if (voice === 'bell') wave = Math.sin(tau * f * t) + 0.25 * Math.sin(tau * f * 2.76 * t) * Math.exp(-t * 4);
    else if (voice === 'pad') wave = (Math.sin(tau * f * t) + 0.4 * Math.sin(tau * f * 1.0017 * t) + 0.18 * Math.sin(tau * f * 2 * t)) * (0.9 + 0.1 * Math.sin(tau * t * 0.17));
    else wave = Math.sin(tau * f * t) + 0.32 * Math.sin(tau * f * 2 * t) * Math.exp(-t * 2) + 0.13 * Math.sin(tau * f * 3 * t) * Math.exp(-t * 4);
    data[(offset + i) % data.length] += wave * attack * release * decay * gain;
  }
}
function reverb(data) {
  const dry = data.slice();
  for (const [delay, gain] of [[0.173, 0.18], [0.337, 0.12], [0.541, 0.08]]) {
    const offset = Math.round(delay * sampleRate);
    for (let i = 0; i < data.length; i++) data[(i + offset) % data.length] += dry[i] * gain;
  }
}
function save(name, data, peak = 0.45) {
  let max = 0;
  for (const value of data) max = Math.max(max, Math.abs(value));
  const pcm = Buffer.alloc(data.length * 2);
  // A short boundary crossfade prevents noise discontinuities without silence.
  const fade = 240;
  for (let i = 0; i < fade; i++) {
    const mix = i / fade;
    data[i] = data[data.length - fade + i] * (1 - mix) + data[i] * mix;
  }
  for (let i = 0; i < data.length; i++) pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, data[i] / max * peak)) * 32767), i * 2);
  const result = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 's16le', '-ar', String(sampleRate), '-ac', '1', '-i', 'pipe:0',
    '-codec:a', 'libmp3lame', '-b:a', '64k', '-metadata', 'artist=Cadence', '-metadata', `title=${name}`, path.join(directory, `${name}.mp3`)],
  { input: pcm, windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
  if (result.error || result.status) throw result.error ?? new Error(result.stderr.toString());
  console.log(`${name}: ${(data.length / sampleRate).toFixed(1)}s`);
}
fs.mkdirSync(directory, { recursive: true });

for (const kind of ['rain', 'ocean', 'brown']) {
  const data = samples(48);
  let low = 0, lower = 0;
  for (let i = 0; i < data.length; i++) {
    const white = random() * 2 - 1, t = i / sampleRate;
    low = low * 0.96 + white * 0.04;
    lower = lower * 0.997 + white * 0.003;
    data[i] = kind === 'brown' ? lower
      : kind === 'rain' ? (low * 2 + white * 0.12) * (0.85 + 0.1 * Math.sin(tau * t / 16) + 0.05 * Math.sin(tau * t / 6))
      : (low * 1.7 + lower * 4) * (0.18 + 0.82 * ((1 - Math.cos(tau * t / 8)) / 2) ** 1.8);
  }
  save(`focus-${kind}`, data, kind === 'brown' ? 0.5 : 0.48);
}

const chords = [[48, 55, 59, 62, 64], [45, 52, 55, 59, 62], [41, 48, 52, 55, 59], [43, 50, 53, 57, 62]];
for (const kind of ['lofi', 'piano', 'ambient']) {
  const beat = kind === 'lofi' ? 0.75 : 1;
  const data = samples(beat * 64);
  for (let bar = 0; bar < 16; bar++) {
    const chord = chords[Math.floor(bar / 2) % 4], start = bar * 4 * beat;
    if (kind === 'ambient') {
      for (const midi of chord) addNote(data, midi + 12, start, 7.5, 0.035, 'pad');
      if (bar % 2 === 0) addNote(data, chord[3] + 24, start + 1.5, 6, 0.018, 'bell');
    } else if (kind === 'piano') {
      addNote(data, chord[0], start, 3.8, 0.11);
      for (let j = 0; j < 6; j++) addNote(data, chord[1 + j % 4] + (j % 3 === 0 ? 12 : 0), start + 0.5 * j + 0.4, 3, 0.07);
    } else {
      for (const midi of chord) addNote(data, midi + 12, start + 0.04, 3, 0.035);
      addNote(data, chord[0] - 12, start, 1.3, 0.11);
      addNote(data, chord[0] - 12, start + 2.5 * beat, 1, 0.07);
      for (let step = 0; step < 8; step++) {
        const at = start + step * beat / 2 + (step % 2 ? 0.055 : 0);
        const offset = Math.round(at * sampleRate);
        for (let i = 0; i < sampleRate * 0.12; i++) {
          const t = i / sampleRate;
          data[(offset + i) % data.length] += (random() * 2 - 1) * Math.exp(-t * 75) * 0.018;
        }
      }
      for (const position of [0, 2]) {
        const offset = Math.round((start + position * beat) * sampleRate);
        for (let i = 0; i < sampleRate * 0.35; i++) {
          const t = i / sampleRate;
          data[(offset + i) % data.length] += Math.sin(tau * (48 * t + 7 * (1 - Math.exp(-t * 24)))) * Math.exp(-t * 17) * 0.16;
        }
      }
      for (const position of [1, 3]) {
        const offset = Math.round((start + position * beat + 0.02) * sampleRate);
        for (let i = 0; i < sampleRate * 0.18; i++) {
          const t = i / sampleRate;
          data[(offset + i) % data.length] += (random() * 2 - 1) * Math.exp(-t * 35) * 0.045;
        }
      }
      if (bar % 2 === 0) for (let j = 0; j < 3; j++) addNote(data, chord[4 - j] + 24, start + (j + 0.5) * beat, 1.6, 0.03, 'bell');
    }
  }
  reverb(data);
  save(`focus-${kind}`, data, 0.48);
}

for (const kind of ['classic', 'digital', 'chime']) {
  const data = samples(4);
  if (kind === 'classic') {
    for (const at of [0, 0.16, 0.32, 0.48, 1.3, 1.46, 1.62, 1.78, 2.6, 2.76, 2.92, 3.08]) addNote(data, at % 0.32 < 0.16 ? 84 : 88, at, 0.55, 0.28, 'bell');
  } else if (kind === 'digital') {
    for (const at of [0, 0.25, 0.5, 1.4, 1.65, 1.9, 2.8, 3.05, 3.3]) addNote(data, 88, at, 0.16, 0.28, 'piano');
  } else {
    for (let i = 0; i < 3; i++) for (const [j, midi] of [76, 79, 83].entries()) addNote(data, midi, i * 1.3 + j * 0.14, 1.1, 0.22, 'bell');
  }
  save(`alarm-${kind}`, data, 0.65);
}
