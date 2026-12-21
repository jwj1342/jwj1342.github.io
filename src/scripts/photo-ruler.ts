/**
 * The ruler under the timeline. It spans the stage from the first photo to the last, with a
 * tall mark where a year begins and a needle at the photo in front. The marks rise under
 * the pointer; a click goes to the photo there, and dragging takes the needle along.
 */
import { draggable } from './drag';
import { clamp } from './math';

const TICK = 11; // px between marks, about
const LABEL = 44; // px a year needs for itself

interface RulerEvents {
  /** A photo was picked. */
  pick(index: number): void;
  /** The needle is being dragged; `place` is an index with fractions. */
  scrub(place: number): void;
  /** The ruler wants to be drawn again. */
  wake(): void;
}

export function photoRuler(el: HTMLElement, last: number, { pick, scrub, wake }: RulerEvents) {
  const canvas = el.querySelector('canvas')!;
  const years = [...el.querySelectorAll('button')].map((button) => ({ button, at: Number(button.dataset.index) }));
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let width = 0;
  let gutter = 0;
  // the bump under the pointer: how far it is up, and where
  let up = 0;
  let upTo = 0;
  let x = 0;
  let xTo = 0;

  const toX = (place: number) => (last > 0 ? gutter + ((width - gutter * 2) * place) / last : width / 2);
  const toPlace = (x: number) => clamp(((x - gutter) / (width - gutter * 2)) * last, 0, last);

  function resize(stageWidth: number, stageGutter: number) {
    width = stageWidth;
    gutter = stageGutter;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(canvas.clientHeight * dpr);
  }

  /** Ease the bump; true while it is still moving. */
  function ease(dt: number) {
    const f = calm.matches ? 1 : 1 - Math.exp(-dt / 90);
    up += (upTo - up) * f;
    x += (xTo - x) * f;
    if (Math.abs(upTo - up) >= 0.005 || Math.abs(xTo - x) >= 0.3) return true;
    up = upTo;
    x = xTo;
    return false;
  }

  /** Draw it with the needle at `pos`; true if it has to be drawn again for the bump. */
  function draw(pos: number, dt: number) {
    const moving = ease(dt);
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    const css = getComputedStyle(el);
    const dpr = canvas.width / width;
    const height = canvas.height / dpr;
    const needle = toX(pos);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = css.getPropertyValue('--muted');
    const mark = (at: number, tall: boolean) => {
      const markX = toX(at);
      const near = Math.exp(-(((markX - needle) / 46) ** 2));
      const under = up * Math.exp(-(((markX - x) / 38) ** 2));
      ctx.globalAlpha = 0.38 + 0.5 * Math.max(near, under, tall ? 0.7 : 0);
      const length = 9 + (tall ? 12 : 0) + Math.max(near * 13, under * 15 * (tall ? 0.5 : 1));
      ctx.fillRect(Math.round(markX * dpr) / dpr, height - length, 1, length);
    };
    // whole marks between one photo and the next, or whole photos between marks if crowded
    const perPhoto = (width - gutter * 2) / Math.max(1, last);
    const every = perPhoto >= TICK ? 1 / Math.round(perPhoto / TICK) : Math.ceil(TICK / perPhoto);
    for (let k = 0; k * every <= last + 1e-6; k++) {
      if (!years.some(({ at }) => Math.abs(at - k * every) < every / 2)) mark(k * every, false);
    }
    for (const { at } of years) mark(at, true);
    ctx.globalAlpha = 1;
    ctx.fillStyle = css.getPropertyValue('--accent-2');
    ctx.fillRect(Math.round(needle * dpr) / dpr - 0.5, 0, 2, height);

    let free = -Infinity; // where the next label may start without touching the one before
    for (const { button, at } of years) {
      const left = toX(at);
      button.style.transform = `translateX(${left.toFixed(1)}px)`;
      button.classList.toggle('away', left < free);
      if (left >= free) free = left + LABEL;
    }
    return moving;
  }

  let place = 0;
  draggable(el, {
    move: (_by, _axis, e) => scrub((place = toPlace(e.clientX))),
    end: () => scrub(Math.round(place)),
  });
  el.addEventListener('click', (e) => {
    const year = years.find(({ button }) => button === e.target);
    pick(year ? year.at : Math.round(toPlace(e.clientX)));
  });
  el.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    if (upTo === 0 && up < 0.05) x = e.clientX; // come up here, do not slide in
    xTo = e.clientX;
    upTo = el.classList.contains('dragging') ? 0 : 1;
    wake();
  });
  el.addEventListener('pointerleave', () => {
    upTo = 0;
    wake();
  });

  return { resize, draw };
}
