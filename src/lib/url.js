// Every internal link / asset goes through u() so the site works both at "/" (real
// server) and under "/<repo>/" on GitHub Pages.
const BASE = import.meta.env.BASE_URL.replace(/\/?$/, '/');

/** @param {string} p path relative to the site root, e.g. "albums/" or "img/x.webp" */
export const u = (p = '') => BASE + String(p).replace(/^\//, '');

export const photo = (album, n, thumb = false) => u(`img/albums/${album}/${n}${thumb ? '-t' : ''}.webp`);
