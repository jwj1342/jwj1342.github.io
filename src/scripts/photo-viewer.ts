/**
 * The window a photo opens in: the photo in the middle, the ones before and after it
 * peeping in at the sides, and under it a line on where, with what and when it was taken.
 *
 * Like the wall it goes round without end, so `current` is unbounded and a slide's key is
 * its place in that endless row, not the photo's index.
 */
import type { Photo } from '../data/photos';
import { draggable } from './drag';
import { clamp, mod } from './math';

const NEIGHBOUR = 0.5; // size of the photos at the sides, next to the one in the middle
const GAP = 26; // px between them
const SIDES = 3; // slides kept on either side
const PHONE = 640; // px; narrower than this, the window fills the screen (as in PhotoViewer.astro)
const SWIPE = 40; // px of dragging that turn to the next photo

export function photoViewer(dialog: HTMLDialogElement, onClose: (index: number) => void) {
  const $ = <T extends HTMLElement>(selector: string) => dialog.querySelector<T>(selector)!;
  const photos: Photo[] = JSON.parse($('script[type="application/json"]').textContent!);
  const pane = $('.pane');
  const said = $('.said');
  const slides = new Map<number, HTMLButtonElement>();
  let current = 0;

  const photo = (key: number) => photos[mod(key, photos.length)];

  function slide(key: number) {
    const p = photo(key);
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'shot';
    const img = document.createElement('img');
    img.src = p.thumb;
    img.alt = '';
    img.draggable = false;
    img.style.background = `center / cover url(${p.preview})`;
    el.append(img, Object.assign(document.createElement('span'), { className: 'about', textContent: p.details }));
    el.addEventListener('click', () => {
      if (key !== current) go(key - current);
    });
    return el;
  }

  /** Swap the small version for the large one once that has arrived. */
  function sharpen(key: number) {
    const img = slides.get(key)?.querySelector('img');
    const { full } = photo(key);
    if (!img || img.src.endsWith(full)) return;
    const large = new Image();
    large.src = full;
    large.decode().then(
      () => (img.src = full),
      () => {}, // keep the small one
    );
  }

  function layout() {
    const w = pane.clientWidth;
    const h = pane.clientHeight;
    if (!w || !h || !slides.size) return;
    // how much of the photos at the sides shows; on a phone just a sliver, so that the one in the middle can be big
    const peep = w < PHONE ? 14 : clamp(w * 0.11, 30, 96);
    const gap = Math.min(GAP, w * (w < PHONE ? 0.03 : 0.04));
    const size = (key: number) => {
      const p = photo(key);
      const width = Math.min(w - 2 * (peep + gap), (h - 2 * Math.min(64, h * 0.1)) * (p.width / p.height), p.width);
      return { width, height: width * (p.height / p.width) };
    };
    const place = (key: number, x: number, scale: number) => {
      const el = slides.get(key)!;
      const s = size(key);
      el.style.width = `${s.width}px`;
      el.style.height = `${s.height}px`;
      el.style.transform = `translate(-50%, -50%) translateX(${x.toFixed(1)}px) scale(${scale})`;
    };
    place(current, 0, 1);
    for (const side of [-1, 1]) {
      let edge = size(current).width / 2;
      for (let k = 1; k <= SIDES; k++) {
        const half = (size(current + side * k).width * NEIGHBOUR) / 2;
        place(current + side * k, side * (edge + gap + half), NEIGHBOUR);
        edge += gap + half * 2;
      }
    }
  }

  function show() {
    for (let key = current - SIDES; key <= current + SIDES; key++) {
      if (slides.has(key)) continue;
      const el = slide(key);
      slides.set(key, el);
      // in order, so that Tab goes from left to right
      const before = slides.get(key - 1);
      if (before) before.after(el);
      else pane.prepend(el);
    }
    for (const [key, el] of slides) {
      const k = key - current;
      if (Math.abs(k) > SIDES) {
        // it may have been clicked earlier; keep the focus, and so the arrow keys, in here
        if (el === document.activeElement) dialog.focus();
        el.remove();
        slides.delete(key);
        continue;
      }
      el.classList.toggle('here', k === 0);
      // the one in the middle is not a button to press; the others are out of sight
      el.tabIndex = Math.abs(k) === 1 ? 0 : -1;
      el.setAttribute('aria-label', k === 0 ? `Photo ${mod(key, photos.length) + 1} of ${photos.length}` : k < 0 ? 'Previous photo' : 'Next photo');
    }
    layout();
    sharpen(current);
    said.textContent = photo(current).details;
  }

  function go(by: number) {
    current += by;
    show();
  }

  $('.close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    go(e.key === 'ArrowRight' ? 1 : -1);
  });
  // a click beside the window closes it
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => onClose(mod(current, photos.length)));

  // swipe, or drag with the mouse
  let swiped = 0;
  draggable(pane, {
    move(by, axis) {
      if (axis === 'x') swiped += by.x;
    },
    end() {
      if (Math.abs(swiped) >= SWIPE) go(swiped < 0 ? 1 : -1);
      swiped = 0;
    },
  });

  new ResizeObserver(layout).observe(pane);

  return {
    open(index: number) {
      // what was left from last time stayed until now, so that it could fade out
      slides.forEach((el) => el.remove());
      slides.clear();
      current = index;
      dialog.showModal();
      pane.classList.add('still'); // first placed, then animated from there on
      show();
      pane.getBoundingClientRect();
      pane.classList.remove('still');
    },
  };
}
