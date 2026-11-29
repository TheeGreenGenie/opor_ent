// Re-encode the raw DJ mixes for the web.
//
//   node scripts/encode-mixes.mjs          (needs ffmpeg on PATH)
//
// The sources are YouTube rips padded to 320 kbps; the real audio is ~128 kbps, so
// 96 kbps AAC loses nothing audible and keeps every file well under GitHub's 100 MB limit.
// Two-pass EBU R128 loudness normalisation (-14 LUFS) makes every mix equally loud, so
// the site's bass detection reacts the same way on each. `+faststart` puts the index at
// the front of the file so playback starts immediately while it streams.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const SRC = path.join(ROOT, 'twin_llamas_mp3s');
const OUT = path.join(ROOT, 'public', 'mixes');

// source file -> output name (must match `file` in MIXES, src/data/site.js)
const JOBS = [
  ['DJ TWINLLAMAS IN THE ICEBOX ICEBOX 002 Afrobeats Amapiano Live Mix [youaretube.com].mp3', 'icebox-002.m4a'],
  ['DJ TWINLLAMAS IN THE ICEBOX ICEBOX 007 Afrobeats Amapiano Live Mix [youaretube.com].mp3', 'icebox-007.m4a'],
  ['DJ TWINLLAMAS STUDIO SOUNDS EP 4 [youaretube.com].mp3', 'studio-sounds-ep4.m4a'],
  ['sample_n_sounds12.mp3', 'sample-n-sounds-12.m4a'],
];
const TARGET = { I: -14, TP: -1.5, LRA: 11 };

mkdirSync(OUT, { recursive: true });
for (const [src, out] of JOBS) {
  const input = path.join(SRC, src);
  const output = path.join(OUT, out);
  if (!existsSync(input)) { console.warn(`skip (missing): ${src}`); continue; }

  // pass 1: measure
  const ln = `loudnorm=I=${TARGET.I}:TP=${TARGET.TP}:LRA=${TARGET.LRA}`;
  const m = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', input, '-af', `${ln}:print_format=json`, '-f', 'null', '-'], { encoding: 'utf8' });
  const json = JSON.parse(m.stderr.slice(m.stderr.lastIndexOf('{'), m.stderr.lastIndexOf('}') + 1));

  // pass 2: linear normalisation with the measured values, AAC 96k stereo
  const af = `${ln}:measured_I=${json.input_i}:measured_TP=${json.input_tp}:measured_LRA=${json.input_lra}:measured_thresh=${json.input_thresh}:offset=${json.target_offset}:linear=true`;
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-y', '-i', input, '-vn', '-map_metadata', '-1', '-af', af,
    '-ar', '44100', '-ac', '2', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', output], { encoding: 'utf8' });
  if (r.status !== 0) { console.error(r.stderr.slice(-800)); process.exit(1); }
  console.log(`${out}  ${(statSync(output).size / 1e6).toFixed(1)} MB  (was ${json.input_i} LUFS)`);
}
