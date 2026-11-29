// Page behaviours, re-run after every client-side navigation.
//   .reveal              fades/unblurs in when scrolled into view (stagger with --d)
//   [data-dancers]       dancers slide in beside [data-gallery], swap as you scroll, lean with speed
//   [data-deck]          horizontal snap deck with arrows, dots and keyboard
//   [data-gallery]       photo grid that opens a lightbox
//   [data-suggest-mix]   asks the player to switch to this page's mix
import opor from './audio.js';

const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let cleanups = [];
const onCleanup = (fn) => cleanups.push(fn);

function reveals() {
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
  document.querySelectorAll('.reveal:not(.is-in)').forEach((el) => io.observe(el));
  onCleanup(() => io.disconnect());
}

function decks() {
  document.querySelectorAll('[data-deck]').forEach((deck) => {
    const track = deck.querySelector('[data-deck-track]');
    const slides = [...track.children];
    const dots = [...deck.querySelectorAll('[data-deck-dot]')];
    let current = 0;
    const go = (i) => {
      i = Math.max(0, Math.min(slides.length - 1, i));
      track.scrollTo({ left: slides[i].offsetLeft - track.offsetLeft, behavior: reduce() ? 'auto' : 'smooth' });
    };
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.intersectionRatio > 0.6) {
        current = slides.indexOf(e.target);
        dots.forEach((d, j) => d.setAttribute('aria-current', j === current ? 'true' : 'false'));
        slides.forEach((s, j) => s.classList.toggle('is-active', j === current));
        const theme = e.target.dataset.theme;
        if (theme) document.documentElement.dataset.theme = theme;
      }
    }, { root: track, threshold: [0.6] });
    slides.forEach((s) => io.observe(s));
    deck.querySelector('[data-deck-prev]')?.addEventListener('click', () => go(current - 1));
    deck.querySelector('[data-deck-next]')?.addEventListener('click', () => go(current + 1));
    dots.forEach((d, j) => d.addEventListener('click', () => go(j)));
    const onKey = (e) => {
      const r = deck.getBoundingClientRect();
      if (r.top > innerHeight * 0.5 || r.bottom < innerHeight * 0.5 || e.target.closest('input,textarea,dialog')) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); go(current + 1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(current - 1); }
    };
    addEventListener('keydown', onKey);
    onCleanup(() => { io.disconnect(); removeEventListener('keydown', onKey); });
  });
}

function galleries() {
  const dialog = document.querySelector('[data-lightbox]');
  if (!dialog) return;
  const img = dialog.querySelector('img');
  const count = dialog.querySelector('[data-lightbox-count]');
  let items = [], i = 0;
  const show = (n) => {
    i = (n + items.length) % items.length;
    const a = items[i];
    img.classList.remove('is-in');
    img.src = a.href;
    img.width = Number(a.dataset.w); img.height = Number(a.dataset.h);
    img.alt = a.querySelector('img')?.alt || '';
    count.textContent = `${i + 1} / ${items.length}`;
    // preload neighbours
    [1, -1].forEach((d) => { const b = items[(i + d + items.length) % items.length]; if (b) new Image().src = b.href; });
  };
  img.addEventListener('load', () => img.classList.add('is-in'));
  document.querySelectorAll('[data-gallery]').forEach((g) => {
    g.addEventListener('click', (e) => {
      const a = e.target.closest('a[data-w]');
      if (!a) return;
      e.preventDefault();
      items = [...g.querySelectorAll('a[data-w]')];
      show(items.indexOf(a));
      dialog.showModal();
    });
  });
  dialog.querySelector('[data-lightbox-prev]').onclick = () => show(i - 1);
  dialog.querySelector('[data-lightbox-next]').onclick = () => show(i + 1);
  dialog.querySelector('[data-lightbox-close]').onclick = () => dialog.close();
  dialog.onclick = (e) => { if (e.target === dialog) dialog.close(); };
  dialog.onkeydown = (e) => {
    if (e.key === 'ArrowRight') show(i + 1);
    if (e.key === 'ArrowLeft') show(i - 1);
  };
  let x0 = null;
  dialog.ontouchstart = (e) => { x0 = e.touches[0].clientX; };
  dialog.ontouchend = (e) => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0;
    if (Math.abs(dx) > 50) show(dx < 0 ? i + 1 : i - 1);
    x0 = null;
  };
}

function dancers() {
  const box = document.querySelector('[data-dancers]');
  const gallery = document.querySelector('[data-gallery]');
  if (!box || !gallery) return;
  const sides = [...box.querySelectorAll('.dancers__side')].map((s) => [...s.children]);
  const io = new IntersectionObserver(([e]) => box.classList.toggle('is-on', e.isIntersecting), { rootMargin: '-25% 0px -25% 0px' });
  io.observe(gallery);
  let lastY = scrollY, lastT = performance.now(), lean = 0, idx = -1, raf;
  const tick = () => {
    const now = performance.now();
    const v = (scrollY - lastY) / Math.max(1, now - lastT); // px/ms
    lastY = scrollY; lastT = now;
    lean += (Math.max(-1, Math.min(1, v * 0.8)) * 9 - lean) * 0.12;
    box.style.setProperty('--lean', lean.toFixed(2));
    const step = Math.floor(scrollY / 700);
    if (step !== idx) {
      idx = step;
      sides.forEach((imgs, s) => imgs.forEach((img, j) => img.classList.toggle('is-current', j === (idx + s * 2) % imgs.length)));
    }
    raf = requestAnimationFrame(tick);
  };
  if (!reduce()) tick();
  onCleanup(() => { io.disconnect(); cancelAnimationFrame(raf); });
}

function suggestMix() {
  const id = document.querySelector('[data-suggest-mix]')?.dataset.suggestMix;
  if (id) opor.suggest(id);
}

function init() {
  cleanups.forEach((f) => f());
  cleanups = [];
  reveals(); decks(); galleries(); dancers(); suggestMix();
}
document.addEventListener('astro:page-load', init);
