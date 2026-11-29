// Cuts the brand marks out of their backgrounds so they sit on the black site.
//
//   node scripts/prep-logos.mjs
//
// - opor-gold.webp     the gold "OPOR Entertainment" mark, bg removed. The waveform icon is
//                      erased (the site draws a live equaliser there) and the Africa O is cut
//                      out into two speaker layers that move separately:
// - opor-o-ring.png    the O itself (speaker surround, moves a little)
// - opor-o-cone.png    the Africa inside it (speaker cone, moves most)
// - opor-crown.png     the trident crown alone (masks the glint)
// - opor-swoosh.png    the orbiting swoosh alone (masks the travelling shimmer)
// - opor-badge.png     the current Instagram logo, circle-cropped (home mark, favicon)
// - twins-room.png     Twins Room logo with its grey backdrop turned into transparency
import sharp from 'sharp';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'public', 'img', 'brand');
await mkdir(OUT, { recursive: true });

const GOLD_SRC = path.join(ROOT, 'opor_logos', 'F10D0A8D-34EA-4696-A8A2-76D561D6484A.png');
const BADGE_SRC = path.join(ROOT, 'opor_logos', 'IMG_2202.jpeg');
const TWINS_SRC = path.join(ROOT, 'twins_room.jpg');

// Crop of the gold logo we keep (in source pixels). Overlay positions in the site
// are percentages of this box (written to src/data/logo-layout.generated.json).
const GOLD_BOX = { left: 90, top: 14, width: 1300, height: 950 };
const WAVE = { x0: 712, y0: 778, x1: 808, y1: 870 };       // static waveform icon -> erased
const TAGLINE = { x0: 262, y0: 728, x1: 1240, y1: 786 };  // 'CULTURE IN ABUNDANCE' -> erased, set as live type
const CROWN = { left: 596, top: 18, width: 340, height: 336 };
// The Africa "O" becomes a speaker: outer ellipse = the O (surround), inner = the cone.
const O_OUT = { cx: 905, cy: 472, rx: 151, ry: 142 };
const O_IN = { cx: 909, cy: 467, rx: 92, ry: 94 };
const O_BOX = { left: O_OUT.cx - O_OUT.rx - 4, top: O_OUT.cy - O_OUT.ry - 4, width: O_OUT.rx * 2 + 8, height: O_OUT.ry * 2 + 8 };
// The gold swoosh orbiting the letters, fitted as a rotated ellipse.
const SWOOSH = { cx: 717, cy: 449, a: 655, b: 140, rot: -8.8, band: 30 };
// Ring centre / radius of the green-gold circle the record fills.
const RING = { cx: 768, cy: 548, r: 392 };

const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

/** Background-to-alpha: dark textured backdrop becomes transparent. */
async function keyOutDark(src, { lo = 16, hi = 72, erase } = {}) {
  const { data, info } = await sharp(src).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const out = Buffer.alloc(info.width * info.height * 4);
  for (let i = 0, p = 0; i < data.length; i += 3, p++) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const mx = Math.max(r, g, b), sat = mx - Math.min(r, g, b);
    // grey stone texture (bright speckles, no colour) is backdrop, not gold
    let a = mx < 96 && sat < 20 ? 0 : smooth(lo, hi, mx);
    if (erase) {
      const x = p % info.width, y = (p / info.width) | 0;
      for (const e of [].concat(erase)) if (x >= e.x0 && x <= e.x1 && y >= e.y0 && y <= e.y1) a = 0;
    }
    out[p * 4] = r; out[p * 4 + 1] = g; out[p * 4 + 2] = b; out[p * 4 + 3] = Math.round(a * 255);
  }
  return sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } });
}

/** "Unscreen": a glow on a flat grey backdrop becomes a glow over transparency. */
async function keyOutFlat(src, bg) {
  const { data, info } = await sharp(src).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const out = Buffer.alloc(info.width * info.height * 4);
  for (let i = 0, p = 0; i < data.length; i += 3, p++) {
    const d = [0, 1, 2].map((k) => Math.max(0, data[i + k] - bg) / (255 - bg));
    const a = Math.min(1, Math.max(...d) * 1.35);
    for (let k = 0; k < 3; k++) out[p * 4 + k] = a > 0.004 ? Math.min(255, Math.round((d[k] / a) * 255)) : 0;
    out[p * 4 + 3] = Math.round(a * 255);
  }
  return sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } });
}

// Gold mark ------------------------------------------------------------------
const goldImg = await keyOutDark(GOLD_SRC, { erase: [WAVE, TAGLINE] });
const { data: G, info: GI } = await goldImg.raw().toBuffer({ resolveWithObject: true });
const W = GI.width, H = GI.height;
const ell = (e, x, y) => ((x - e.cx) / e.rx) ** 2 + ((y - e.cy) / e.ry) ** 2; // <1 inside
const edge = (v, px) => Math.min(1, Math.max(0, (1 - v) * px)); // soft ~1-2px edge
/** Copy of the gold RGBA with alpha multiplied by f(x, y). */
const layer = (f) => {
  const out = Buffer.from(G);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4 + 3;
    out[i] = Math.round(out[i] * f(x, y));
  }
  return sharp(out, { raw: { width: W, height: H, channels: 4 } });
};
const inOut = (x, y) => edge(ell(O_OUT, x, y), 140);
const inIn = (x, y) => edge(ell(O_IN, x, y), 90);
const save = (img, rect, file, width) => img.extract(rect).resize({ width }).png({ compressionLevel: 9 }).toFile(path.join(OUT, file));

const base = layer((x, y) => 1 - inOut(x, y));
await base.clone().extract(GOLD_BOX).resize({ width: 1100 }).webp({ quality: 88, alphaQuality: 90 }).toFile(path.join(OUT, 'opor-gold.webp'));
await save(layer((x, y) => inOut(x, y) * (1 - inIn(x, y))), O_BOX, 'opor-o-ring.png', 300);
await save(layer((x, y) => inIn(x, y)), O_BOX, 'opor-o-cone.png', 300);
await save(layer(() => 1), CROWN, 'opor-crown.png', 300);
// Swoosh-only alpha (for the travelling shimmer): gold pixels near the fitted ellipse.
{
  const r = (SWOOSH.rot * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  const near = (x, y) => {
    const dx = x - SWOOSH.cx, dy = y - SWOOSH.cy;
    const u = dx * c + dy * s, v = -dx * s + dy * c;
    const d = Math.abs(Math.hypot(u / SWOOSH.a, v / SWOOSH.b) - 1) * Math.min(SWOOSH.a, SWOOSH.b * 1.6);
    return Math.max(0, Math.min(1, (SWOOSH.band - d) / 10));
  };
  await layer(near).extract(GOLD_BOX).resize({ width: 1100 }).png({ compressionLevel: 9 }).toFile(path.join(OUT, 'opor-swoosh.png'));
}
// Full mark (no cut-outs, original tagline + waveform) for static uses: menu, footer, share image.
const gold = await (await keyOutDark(GOLD_SRC)).png().toBuffer();
await sharp(gold).extract(GOLD_BOX).resize({ width: 700 }).webp({ quality: 88, alphaQuality: 90 }).toFile(path.join(OUT, 'opor-mark.webp'));

const pct = (v, total) => +((v / total) * 100).toFixed(3);
const box = (r) => ({
  left: pct(r.left - GOLD_BOX.left, GOLD_BOX.width),
  top: pct(r.top - GOLD_BOX.top, GOLD_BOX.height),
  width: pct(r.width, GOLD_BOX.width),
  height: pct(r.height, GOLD_BOX.height),
});
const layout = {
  aspect: GOLD_BOX.width / GOLD_BOX.height,
  crown: box(CROWN),
  tagline: box({ left: TAGLINE.x0, top: TAGLINE.y0, width: TAGLINE.x1 - TAGLINE.x0, height: TAGLINE.y1 - TAGLINE.y0 }),
  wave: box({ left: WAVE.x0, top: WAVE.y0 + 14, width: WAVE.x1 - WAVE.x0, height: WAVE.y1 - WAVE.y0 - 28 }),
  disc: box({ left: RING.cx - RING.r, top: RING.cy - RING.r, width: RING.r * 2, height: RING.r * 2 }),
  speaker: box(O_BOX),
  ringOrigin: { x: pct(O_OUT.cx - O_BOX.left, O_BOX.width), y: pct(O_OUT.cy - O_BOX.top, O_BOX.height) },
  coneOrigin: { x: pct(O_IN.cx - O_BOX.left, O_BOX.width), y: pct(O_IN.cy - O_BOX.top, O_BOX.height) },
  // swoosh ellipse in source px relative to GOLD_BOX; the client converts to % of the box
  swoosh: { ...SWOOSH, cx: SWOOSH.cx - GOLD_BOX.left, cy: SWOOSH.cy - GOLD_BOX.top, w: GOLD_BOX.width, h: GOLD_BOX.height },
};
await writeFile(path.join(ROOT, 'src', 'data', 'logo-layout.generated.json'), JSON.stringify(layout, null, 1));

// Instagram badge (black circle on a blurred grey screenshot) ---------------------------
{
  const { data, info } = await sharp(BADGE_SRC).greyscale().raw().toBuffer({ resolveWithObject: true });
  let x0 = info.width, y0 = info.height, x1 = 0, y1 = 0;
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
    if (data[y * info.width + x] < 12) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  }
  const size = Math.min(x1 - x0, y1 - y0);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const left = Math.round(cx - size / 2), top = Math.round(cy - size / 2);
  const mask = Buffer.from(`<svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2 - 2}" fill="#fff"/></svg>`);
  const badge = await sharp(BADGE_SRC).extract({ left, top, width: size, height: size })
    .composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
  await sharp(badge).resize(512).png().toFile(path.join(OUT, 'opor-badge.png'));
  await sharp(badge).resize(180).png().toFile(path.join(ROOT, 'public', 'apple-touch-icon.png'));
  await sharp(badge).resize(64).png().toFile(path.join(ROOT, 'public', 'favicon.png'));
  console.log(`badge circle ${size}px at ${left},${top}`);
}

// Badge split for the enter page: only the record "O" spins ------------------------------
{
  const B = path.join(OUT, 'opor-badge.png');
  const { data, info } = await sharp(B).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const DISC = { cx: 160, cy: 262, r: 105 }; // the vinyl "O" in the 512px badge
  const n = info.width * info.height;
  const base = Buffer.from(data), disc = Buffer.alloc(n * 4), crown = Buffer.alloc(n * 4);
  for (let p = 0; p < n; p++) {
    const x = p % info.width, y = (p / info.width) | 0, i = p * 4;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const yellow = r > 150 && g > 105 && b < 140 && r - b > 60;
    const inDisc = Math.hypot(x - DISC.cx, y - DISC.cy) < DISC.r;
    if (yellow) { crown[i] = r; crown[i + 1] = g; crown[i + 2] = b; crown[i + 3] = data[i + 3]; }
    if (inDisc && !yellow) {
      const lum = Math.max(r, g, b);
      disc[i] = r; disc[i + 1] = g; disc[i + 2] = b; disc[i + 3] = Math.round(Math.min(1, Math.max(0, (lum - 40) / 120)) * 255);
      base[i] = base[i + 1] = base[i + 2] = 0;
    }
  }
  const raw = { width: info.width, height: info.height, channels: 4 };
  await sharp(base, { raw }).png().toFile(path.join(OUT, 'badge-base.png'));
  await sharp(disc, { raw }).png().toFile(path.join(OUT, 'badge-disc.png'));
  await sharp(crown, { raw }).png().toFile(path.join(OUT, 'badge-crown.png'));
  layout.badgeDisc = { x: +(DISC.cx / info.width * 100).toFixed(2), y: +(DISC.cy / info.height * 100).toFixed(2) };
  await writeFile(path.join(ROOT, 'src', 'data', 'logo-layout.generated.json'), JSON.stringify(layout, null, 1));
}

// Twins Room ------------------------------------------------------------------
{
  const { dominant } = await sharp(TWINS_SRC).resize(16).stats();
  const bg = Math.round((dominant.r + dominant.g + dominant.b) / 3) + 14;
  const twins = await (await keyOutFlat(TWINS_SRC, bg)).png().toBuffer();
  await sharp(twins).trim({ threshold: 2 }).resize({ width: 900 }).webp({ quality: 88, alphaQuality: 90 }).toFile(path.join(OUT, 'twins-room.webp'));
  console.log(`twins backdrop grey ~${bg}`);
}

// Social share image -------------------------------------------------------------
await sharp({ create: { width: 1200, height: 630, channels: 4, background: '#050505' } })
  .composite([{ input: await sharp(gold).extract(GOLD_BOX).resize({ height: 560 }).png().toBuffer(), gravity: 'center' }])
  .jpeg({ quality: 85 }).toFile(path.join(ROOT, 'public', 'og.jpg'));
console.log('logos done', layout);
