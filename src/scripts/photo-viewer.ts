/**
 * The window a photo opens in: the photo in the middle of the left side with the ones
 * before and after it peeping in, and its title and text on the right. Clicking the photo
 * gives it the whole window; clicking again brings the text back.
 *
 * Like the wall it goes round without end, so `current` is unbounded and a slide's key is
 * its place in that endless row, not the photo's index.
 */
export interface ViewerPhoto {
  thumb: string;
  full: string;
  width: number;
  height: number;
  color?: string;
  title?: string;
  text?: string;
  year?: string;
  month?: string;
  gear: string[];
}

const NEIGHBOUR = 0.5; // size of the photos at the sides, next to the one in the middle
const GAP = 26; // px between them
const SIDES = 3; // slides kept on either side

const mod = (v: number, n: number) => ((v % n) + n) % n;

export function photoViewer(dialog: HTMLDialogElement, onClose: (index: number) => void) {
  const $ = <T extends HTMLElement>(selector: string) => dialog.querySelector<T>(selector)!;
  const photos: ViewerPhoto[] = JSON.parse($('script[type="application/json"]').textContent!);
  const pane = $('.pane');
  const words = $('.words');
  const slides = new Map<number, HTMLButtonElement>();
  let current = 0;

  const photo = (key: number) => photos[mod(key, photos.length)];

  function slide(key: number) {
    const p = photo(key);
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'shot';
    const no = document.createElement('span');
    no.className = 'no';
    no.textContent = String(mod(key, photos.length) + 1).padStart(2, '0');
    const img = document.createElement('img');
    img.src = p.thumb;
    img.alt = '';
    img.draggable = false;
    if (p.color) img.style.background = p.color;
    el.append(no, img);
    el.addEventListener('click', () => {
      if (swiped) return;
      if (key === current) dialog.classList.toggle('wide');
      else go(key - current);
      layout();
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
    const peep = Math.min(96, Math.max(30, w * 0.11));
    const gap = Math.min(GAP, w * 0.04);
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
      el.tabIndex = Math.abs(k) <= 1 ? 0 : -1; // the others are out of sight
      el.setAttribute('aria-label', k === 0 ? 'Enlarge or reduce the photo' : k < 0 ? 'Previous photo' : 'Next photo');
    }
    layout();
    sharpen(current);
    describe();
  }

  function describe() {
    const p = photo(current);
    const set = (selector: string, text?: string) => {
      const el = $(selector);
      el.textContent = text ?? '';
      el.hidden = !text;
    };
    set('.year', p.year);
    set('.month', p.month && `(${p.month})`);
    set('h2', p.title || 'Untitled');
    $('h2').classList.toggle('untitled', !p.title);
    set('.gear', p.gear.join('\n'));
    $('.text').replaceChildren(
      ...(p.text ?? '')
        .split(/\n\s*\n/)
        .filter(Boolean)
        .map((t) => Object.assign(document.createElement('p'), { textContent: t.trim() })),
    );
    words.scrollTop = 0;
    // let the words arrive with the photo
    words.getAnimations().forEach((a) => a.cancel());
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      words.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 450, easing: 'ease-out' });
    }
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
  let from: number | undefined;
  let swiped = false;
  pane.addEventListener('pointerdown', (e) => {
    swiped = false;
    from = e.isPrimary && e.button === 0 ? e.clientX : undefined;
  });
  addEventListener('pointerup', (e) => {
    if (from === undefined || !e.isPrimary) return;
    const dx = e.clientX - from;
    from = undefined;
    if (!dialog.open || Math.abs(dx) < 40) return;
    swiped = true; // the click that follows is not meant for the photo under it
    go(dx < 0 ? 1 : -1);
  });
  addEventListener('pointercancel', () => (from = undefined));

  new ResizeObserver(layout).observe(pane);

  return {
    open(index: number) {
      // what was left from last time stayed until now, so that it could fade out
      slides.forEach((el) => el.remove());
      slides.clear();
      dialog.classList.remove('wide');
      current = index;
      dialog.showModal();
      pane.classList.add('still'); // first placed, then animated from there on
      show();
      pane.getBoundingClientRect();
      pane.classList.remove('still');
    },
  };
}
