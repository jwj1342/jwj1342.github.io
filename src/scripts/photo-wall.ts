/**
 * The photo wall. One set of photos, two arrangements of it:
 *
 *   timeline   a straight strip that leans into the direction it is moving
 *   surf       a ribbon of prints standing on edge, rising across the page like a wave
 *
 * Both are endless: after the last photo comes the first again. The page itself does not
 * scroll; the wheel, dragging, swiping and the arrow keys move `target`, and every frame
 * the wall eases towards it. Each photo gets a place in both arrangements and is drawn at
 * the mix of the two, which is what makes switching between them a morph.
 *
 * A set too small to go around the screen is repeated with copies (class `copy`), which
 * are hidden from the keyboard and from screen readers.
 *
 * Without JavaScript the photos are a plain strip that scrolls sideways (photos.astro).
 */
type View = 'timeline' | 'surf';

const WHEEL_PER_PHOTO = 150; // px of wheel travel that moves the wall on by one photo
const MORPH_MS = 1100;
const TICK = 11; // px between marks on the ruler
const GAP = 1.07; // timeline: distance between photos, in photo widths
const OVERLAP = 0.29; // surf: the same
const REACH = 1.35; // surf: how far past the edge of the stage a print can still be seen

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const mod = (v: number, n: number) => ((v % n) + n) % n;
/** The shortest way round a loop of length n: the same distance, brought into ±n/2. */
const around = (v: number, n: number) => mod(v + n / 2, n) - n / 2;

export interface PhotoWall {
  /** Bring a photo to the front, e.g. the one last seen in the full-screen view. */
  goTo(index: number): void;
}

export function photoWall(section: HTMLElement): PhotoWall {
  const stage = section.querySelector<HTMLElement>('.stage')!;
  const space = section.querySelector<HTMLElement>('.space')!;
  const originals = [...section.querySelectorAll<HTMLAnchorElement>('.frame')];
  const ruler = section.querySelector<HTMLCanvasElement>('.ruler canvas')!;
  const years = [...section.querySelectorAll<HTMLButtonElement>('.ruler button')];
  const yearNow = section.querySelector<HTMLElement>('.year-now')!;
  const switches = [...section.querySelectorAll<HTMLButtonElement>('button[data-view]')];
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const count = originals.length;

  let frames = [...originals]; // the photos and any copies of them, in order
  let view: View = location.hash === '#surf' ? 'surf' : 'timeline';
  let mix = view === 'surf' ? 1 : 0; // 0 = timeline, 1 = surf
  let target = 0; // where the wall is heading: a photo's index, unbounded in both directions
  let pos = 0; // where it is now
  let lean = 0; // how far the photos tilt into the movement, -1 to 1
  let active = -1;
  let hovered = -1;
  let frame = 0;
  let before = 0;

  // measured on resize
  let width = 0;
  let height = 0;
  let card = 0;
  let spacing = 0; // between prints on the wave

  function goTo(index: number) {
    target += around(index - target, count);
    wake();
  }

  function measure() {
    width = stage.clientWidth;
    height = stage.clientHeight;
    card = originals[0].offsetWidth || card;
    space.style.perspective = `${Math.max(560, width * 0.7)}px`;

    // A small set is spread out on the wave before it is repeated.
    const across = width * REACH + card;
    spacing = card * OVERLAP * clamp(across / (card * OVERLAP) / count, 1, 2.2);
    const needed = Math.max(across / spacing, (width + card * 2) / (card * GAP));
    fill(Math.ceil(needed / count));

    const dpr = Math.min(devicePixelRatio || 1, 2);
    ruler.width = Math.round(width * dpr);
    ruler.height = Math.round(ruler.clientHeight * dpr);
    wake();
  }

  /** Make sure the set is on the wall `times` times over. */
  function fill(times: number) {
    while (frames.length < times * count) {
      const i = frames.length % count;
      const copy = originals[i].cloneNode(true) as HTMLAnchorElement;
      copy.classList.remove('front');
      copy.classList.add('copy', 'away');
      copy.dataset.index = String(i);
      copy.tabIndex = -1;
      copy.setAttribute('aria-hidden', 'true');
      space.append(copy);
      frames.push(copy);
      listen(copy, i);
    }
  }

  function draw(now: number) {
    frame = 0;
    const dt = before ? Math.min(64, now - before) : 16;
    before = now;

    const gap = target - pos;
    pos = calm.matches || Math.abs(gap) < 0.0005 ? target : pos + gap * (1 - Math.exp(-dt / 130));
    // The target jumps with every notch of the wheel. Following it directly would jolt the
    // photos, so the tilt builds up and dies down on its own, slower, time.
    const push = calm.matches ? 0 : clamp((target - pos) / 4, -1, 1);
    lean += (push - lean) * (1 - Math.exp(-dt / 260));
    if (calm.matches || (push === 0 && Math.abs(lean) < 0.002)) lean = 0;

    const goal = view === 'surf' ? 1 : 0;
    const stepMix = dt / MORPH_MS;
    mix = calm.matches ? goal : goal > mix ? Math.min(goal, mix + stepMix) : Math.max(goal, mix - stepMix);

    const half = width / 2 / spacing;
    const rise = height * 0.24;

    for (let i = 0; i < frames.length; i++) {
      const d = around(i - pos, frames.length); // places away from the front, either way round
      const t = d / half; // on the wave: -1 at the left edge of the stage, 1 at the right
      const x1 = d * card * GAP;
      const el = frames[i];

      const shown = (mix < 1 && Math.abs(x1) < width / 2 + card) || (mix > 0 && Math.abs(t) < REACH);
      el.classList.toggle('away', !shown);
      if (!shown) continue;

      // photos further from the front set off a little later
      const m = ease(clamp(mix * 1.35 - Math.min(0.35, Math.abs(d) * 0.03), 0, 1));

      const x = lerp(x1, d * spacing, m);
      // the wave keeps its shape and the photos ride along it, however fast they go
      const swell = Math.sin(d * 0.62) * height * 0.012;
      const y = lerp(0, -height * 0.04 - t * rise - t * Math.abs(t) * rise * 0.2 + swell, m);
      const turn = lerp(lean * 12, -57 + lean * 4, m);
      const lift = Math.sin(m * Math.PI) * card * 0.35; // swings out over the page while it morphs
      el.style.transform = `translate(-50%, -50%) translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, ${lift.toFixed(2)}px) rotateY(${turn.toFixed(2)}deg)`;
    }

    const front = mod(Math.round(pos), frames.length);
    if (front !== active) {
      frames[active]?.classList.remove('front');
      frames[front].classList.add('front');
      active = front;
      describe();
    }
    if (mix < 1) drawRuler();

    if (target !== pos || mix !== goal || lean !== 0) wake();
    else before = 0;
  }

  /** Marks along the bottom, sliding past a fixed needle: a tall one where a year begins. */
  function drawRuler() {
    const ctx = ruler.getContext('2d');
    if (!ctx) return;
    const css = getComputedStyle(stage);
    const dpr = ruler.width / width;
    const h = ruler.height / dpr;
    // long enough for one turn of the loop to span the stage, so no year shows twice
    const marks = Math.max(4, Math.ceil((width + 120) / count / TICK));
    const perPhoto = marks * TICK;
    const total = marks * count;
    const needle = width / 2;
    const origin = needle - pos * perPhoto; // where photo 0 sits

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, h);
    const starts = new Set(years.map((y) => Number(y.dataset.index) * marks));
    ctx.fillStyle = css.getPropertyValue('--muted');
    for (let k = Math.ceil(-origin / TICK); k <= (width - origin) / TICK; k++) {
      const x = origin + k * TICK;
      const near = Math.exp(-(((x - needle) / 46) ** 2));
      const tall = starts.has(mod(k, total));
      ctx.globalAlpha = 0.38 + 0.5 * Math.max(near, tall ? 0.7 : 0);
      const len = 9 + (tall ? 12 : 0) + near * 13;
      ctx.fillRect(Math.round(x * dpr) / dpr, h - len, 1, len);
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = css.getPropertyValue('--accent-2');
    ctx.fillRect(Math.round(needle * dpr) / dpr - 0.5, 0, 2, h);

    for (const y of years) {
      const x = needle + around(Number(y.dataset.index) - pos, count) * perPhoto;
      y.style.transform = `translateX(${x.toFixed(1)}px)`;
      y.classList.toggle('away', x < -60 || x > width);
    }
  }

  function describe() {
    const el = frames[hovered >= 0 ? hovered : active];
    if (el) yearNow.textContent = el.dataset.year ?? '';
  }

  function wake() {
    frame ||= requestAnimationFrame(draw);
  }

  function show(next: View) {
    view = next;
    section.dataset.view = next;
    for (const b of switches) b.setAttribute('aria-pressed', String(b.dataset.view === next));
    wake();
  }

  /* ---- input ---- */
  for (const b of switches) {
    b.addEventListener('click', () => {
      show(b.dataset.view as View);
      history.replaceState(history.state, '', view === 'surf' ? '#surf' : location.pathname + location.search);
    });
  }
  addEventListener('hashchange', () => show(location.hash === '#surf' ? 'surf' : 'timeline'));
  for (const y of years) y.addEventListener('click', () => goTo(Number(y.dataset.index)));

  function listen(el: HTMLAnchorElement, i: number) {
    el.addEventListener('pointerenter', (e) => {
      if (e.pointerType !== 'mouse') return;
      hovered = i;
      describe();
    });
    el.addEventListener('pointerleave', () => {
      hovered = -1;
      describe();
    });
    // tabbing through the photos brings each one to the front
    el.addEventListener('focus', () => {
      if (el.matches(':focus-visible')) goTo(i);
    });
    el.addEventListener('dragstart', (e) => e.preventDefault());
  }
  originals.forEach(listen);

  stage.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey) return; // zooming
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? height : 1;
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      target += (delta * unit) / WHEEL_PER_PHOTO;
      wake();
    },
    { passive: false },
  );

  const steps: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, PageDown: 5, PageUp: -5 };
  addEventListener('keydown', (e) => {
    if (!(e.key in steps) && e.key !== 'Home') return;
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return;
    const on = document.activeElement;
    if (document.querySelector('.pswp') || (on && on !== document.body && !section.contains(on))) return;
    e.preventDefault();
    if (e.key === 'Home') goTo(0);
    else {
      target = Math.round(target) + steps[e.key];
      wake();
    }
  });

  // Drag or swipe, sideways or up and down; the photo under the pointer goes along with it.
  let drag: { id: number; x: number; y: number; axis?: 'x' | 'y'; v: number; at: number } | undefined;
  let swallowClick = false;
  space.addEventListener('pointerdown', (e) => {
    swallowClick = false;
    if (e.button !== 0 || !e.isPrimary) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, v: 0, at: e.timeStamp };
  });
  space.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.axis) {
      if (Math.hypot(dx, dy) < 6) return;
      drag.axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
      space.setPointerCapture(e.pointerId);
      stage.classList.add('dragging');
    } else {
      // on the wave, forward is down and to the left; on the strip, up means forward
      const px = drag.axis === 'x' ? -dx : view === 'surf' ? dy : -dy;
      const moved = px / (view === 'surf' ? spacing : card * GAP);
      drag.v = lerp(drag.v, moved / Math.max(1, e.timeStamp - drag.at), 0.4);
      target += moved;
      wake();
    }
    drag.x = e.clientX;
    drag.y = e.clientY;
    drag.at = e.timeStamp;
  });
  const release = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (drag.axis) {
      swallowClick = e.type === 'pointerup';
      stage.classList.remove('dragging');
      // a flick carries on: move the target ahead and let the easing in draw() glide there
      if (swallowClick && e.timeStamp - drag.at < 60 && !calm.matches) target += clamp(drag.v * 180, -6, 6);
      wake();
    }
    drag = undefined;
  };
  space.addEventListener('pointerup', release);
  space.addEventListener('pointercancel', release);
  section.addEventListener(
    'click',
    (e) => {
      if (!swallowClick) return;
      swallowClick = false;
      e.preventDefault();
      e.stopPropagation();
    },
    true,
  );

  /* ---- start ---- */
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;visibility:hidden;width:100px;height:100px;overflow:scroll';
  document.body.append(probe);
  document.documentElement.style.setProperty('--bar', `${probe.offsetWidth - probe.clientWidth}px`);
  probe.remove();
  section.classList.add('live');
  show(view);
  new ResizeObserver(measure).observe(stage);
  measure();
  // the ruler is drawn with the theme's colours, so draw it again when they change
  new MutationObserver(wake).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', wake);

  return { goTo };
}
