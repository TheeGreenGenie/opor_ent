// Turns the raw Instagram story exports into web-ready album images.
//
//   node scripts/prep-photos.mjs
//
// Story exports are 9:16 frames with blurred / gradient bars above and below the
// actual photo. Bars are smooth across each row, photos are not, so we keep the
// tallest block of rows that has real horizontal detail. Outputs WebP thumbs and
// full-size images to public/img/albums/<slug>/ plus src/data/photos.generated.json.
import sharp from 'sharp';
import { readdir, mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const ALBUMS = [
  { slug: 'eko-fest-2022', dir: 'opor_2022' },
  { slug: 'eko-fest-2-0', dir: 'opor_2.0' },
  { slug: 'eko-cookout', dir: 'opor_cookout' },
];
const THUMB_W = 480;
const FULL_W = 1080;

const ROW_STD_MIN = 7;   // rows flatter than this are "bar"
const GAP_MERGE = 25;    // bridge short flat stretches inside the photo (sky, walls)

function naturalKey(name) {
  const m = name.match(/_(\d+)(?:_\d+)?\.jpe?g$/i);
  return m ? Number(m[1]) : name;
}

async function contentBounds(file) {
  const { data, info } = await sharp(file).greyscale().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const content = new Array(h);
  for (let y = 0; y < h; y++) {
    let s = 0, s2 = 0;
    for (let x = 0; x < w; x++) { const v = data[y * w + x]; s += v; s2 += v * v; }
    const mean = s / w;
    content[y] = Math.sqrt(Math.max(0, s2 / w - mean * mean)) > ROW_STD_MIN;
  }
  const runs = [];
  let start = null;
  for (let y = 0; y <= h; y++) {
    const c = y < h && content[y];
    if (c && start === null) start = y;
    if (!c && start !== null) { runs.push([start, y]); start = null; }
  }
  const merged = [];
  for (const r of runs) {
    const last = merged.at(-1);
    if (last && r[0] - last[1] < GAP_MERGE) last[1] = r[1];
    else merged.push([...r]);
  }
  if (!merged.length) return { top: 0, height: h, width: w };
  let [top, bottom] = merged.reduce((a, b) => (b[1] - b[0] > a[1] - a[0] ? b : a));
  if (bottom - top > h * 0.95) { top = 0; bottom = h; } // full-bleed: keep the whole frame
  return { top, height: bottom - top, width: w, cropped: bottom - top < h };
}

const manifest = {};
for (const { slug, dir } of ALBUMS) {
  const src = path.join(ROOT, dir);
  const out = path.join(ROOT, 'public', 'img', 'albums', slug);
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  const files = (await readdir(src))
    .filter((f) => /\.(jpe?g|png)$/i.test(f))
    .sort((a, b) => {
      const ka = naturalKey(a), kb = naturalKey(b);
      return typeof ka === 'number' && typeof kb === 'number' ? ka - kb : String(ka).localeCompare(String(kb));
    });
  const photos = [];
  let i = 0;
  for (const f of files) {
    const file = path.join(src, f);
    const { top, height, width, cropped } = await contentBounds(file);
    if (height < 200) { console.warn(`skip ${f}: no photo found`); continue; }
    const n = String(++i).padStart(3, '0');
    const base = sharp(file).extract({ left: 0, top, width, height });
    const fullW = Math.min(FULL_W, width);
    const fullH = Math.round((height * fullW) / width);
    await base.clone().resize({ width: fullW }).webp({ quality: 80 }).toFile(path.join(out, `${n}.webp`));
    const thumbH = Math.round((height * THUMB_W) / width);
    const { dominant } = await base.clone().resize({ width: THUMB_W }).webp({ quality: 72 })
      .toFile(path.join(out, `${n}-t.webp`))
      .then(() => base.clone().resize(32).stats());
    const tint = `rgb(${dominant.r},${dominant.g},${dominant.b})`;
    photos.push({ n, w: fullW, h: fullH, tw: THUMB_W, th: thumbH, tint, source: f, cropped });
  }
  manifest[slug] = photos;
  console.log(`${slug}: ${photos.length} photos (${photos.filter((p) => p.cropped).length} de-letterboxed)`);
}
await mkdir(path.join(ROOT, 'src', 'data'), { recursive: true });
await writeFile(path.join(ROOT, 'src', 'data', 'photos.generated.json'), JSON.stringify(manifest, null, 1));
