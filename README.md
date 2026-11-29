# Opor Entertainment: Culture in Abundance

Website for Opor Entertainment: African music, events, cookouts, nightlife and DJ management.
Built with [Astro](https://astro.build), a Node project that builds to static files. It
deploys to GitHub Pages now and can move to a real Node server later.

## Run it

```bash
npm install
npm run dev        # http://localhost:4321
npm run build      # static site in dist/
npm run preview    # serve dist/
```

## What's on it

| Page | Route | What it does |
|---|---|---|
| Door | every first visit | Badge with spinning record "O"; "Tap to enter" starts the music (browsers only allow sound after a tap) |
| Home | `/` | Living gold OPOR mark, then services, now promoting, albums, booking |
| Albums | `/albums/` | The three event albums |
| Album | `/albums/<slug>/` | Per-album colour theme + mix, fanned hero, gallery that bops to the beat, lightbox, dancers |
| DJs | `/djs/` | "Now Promoting" swipe deck (Twin Llamas, Twins Room), partner DJs, past-event previews |
| Book | `/book/` | Booking form (email if configured, otherwise copies the request and opens Instagram DMs) |

### Moving parts

- **Enter page:** the Instagram badge stays still while only its record "O" spins, and the crown glints.
- **Speaker O:** the Africa "O" works as a bass speaker. The Africa (cone) pumps hardest, the ring less.
- **Crown glint:** a light sweep with a star flash. The **swoosh shimmer** orbits the swoosh.
- **Live equaliser:** replaces the waveform under the tagline, which is set as live gold type. **Gold dust** rises off the mark, more when it's loud.
- **Bass detection:** only real low end (35–110 Hz hits) makes things boom.
- **Page changes:** a record rolls across the screen, pulling a curtain. The music never stops between pages.
- **Album themes:** colours shift over 2.5 s when you enter an album. Photos sway and kick on the bass.
- **Dancers:** traced from `african_dancers.webp` with jointed, beat-synced limbs. They dance beside album galleries and swap as you scroll.
- **Twins Room electric mode:** chrome glint, neon flicker, sparks and lightning, and the theme turns electric blue.

All of it respects the "reduce motion" accessibility setting.

## Editing content

Everything editable is in **`src/data/site.js`**: tagline, bios, genres, partner DJs, services, album
titles/lines/cover picks, the mix list and the booking email.

### Adding mixes

Raw mixes go in `twin_llamas_mp3s/` (git-ignored). `npm run prep:mixes` (needs ffmpeg) re-encodes
them into `public/mixes/` as 96 kbps AAC (`.m4a`), loudness-normalised to -14 LUFS. Add new ones to
the `JOBS` list in `scripts/encode-mixes.mjs` and to `MIXES` in `src/data/site.js`.

- **Why no cutting:** browsers stream long files and start playing immediately, and Pages supports
  this. The only limit is GitHub's 100 MB per file; at 96 kbps that's about 2 h 15 min per mix.
- **Why 96 kbps:** YouTube-sourced audio is ~128 kbps at best, so anything higher only adds size.
- **Budget:** Pages sites should stay under 1 GB (currently ~128 MB of mixes + ~25 MB of images),
  with about 100 GB/month of bandwidth (around 4,000 full 40-minute listens).
- **Real server later:** copy `public/mixes/` across; nothing else changes.

### Photos and logos

The raw Instagram exports (`opor_2022/`, `opor_2.0/`, `opor_cookout/`) and logos (`opor_logos/`,
`twins_room.jpg`) stay on the laptop and are git-ignored. To regenerate the web versions in `public/img/`:

```bash
npm run prep             # photos (auto-crops story letterboxes) + logos
npm run prep:dancers     # needs: pip install pillow numpy scipy vtracer
```

## Deploying to GitHub Pages

1. Create a GitHub repo and push this folder to `main`.
2. In the repo, go to **Settings → Pages → Source: GitHub Actions**.
3. Every push to `main` builds and deploys (`.github/workflows/deploy.yml`). The workflow sets the
   `/<repo>/` base path automatically.

## Moving to a real server later

`npm run build` produces plain static files, so any web server (nginx, Apache, SiteGround) can
serve `dist/`. To run as a Node server instead (for example for a real booking form backend), add the
`@astrojs/node` adapter and set `output: 'server'` in `astro.config.mjs`.
