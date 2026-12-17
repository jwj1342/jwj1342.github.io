/**
 * The photo wall. One set of photos, two arrangements of it:
 *
 *   surf       a ribbon of prints standing on edge, rising across the page like a wave;
 *              endless, after the last photo comes the first again
 *   timeline   a straight strip from the newest photo to the oldest, that leans into the
 *              direction it is moving, over a ruler of the years
 *
 * The page itself does not scroll; the wheel, dragging, swiping and the arrow keys move
 * `target`, and every frame the wall eases towards it. Each photo gets a place in both
 * arrangements and is drawn at the mix of the two, which makes switching a morph.
 *
 * A single slow sine wave runs through the ribbon. At rest it is barely there; its height
 * follows how far the wall still has to go, so a quick swipe bends the ribbon into an S
 * that flattens out by itself as the photos arrive. Nothing else reacts to speed.
 *
 * A set too small to go around the screen on the wave is repeated with copies (class `copy`), which
 * are hidden from the keyboard and from screen readers.
 *
 * Without JavaScript the photos are a plain strip that scrolls sideways (photos.astro).
 */
type View = 'timeline' | 'surf';

// px of wheel travel that moves the wall on by one photo
const WHEEL: Record<View, number> = { timeline: 100, surf: 130 };
const DRAG = { mouse: 2, touch: 2.4 }; // the photos move this much further than the hand
const MORPH_MS = 1100;
const TICK = 11; // px between marks on the ruler, about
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
  const bar = section.querySelector<HTMLElement>('.ruler')!;
  const yearNow = section.querySelector<HTMLElement>('.year-now')!;
  const toggle = section.querySelector<HTMLButtonElement>('.toggle')!;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const count = originals.length;
  const last = count - 1;

  let frames = [...originals]; // the photos and any copies of them, in order
  let view: View = location.hash === '#timeline' ? 'timeline' : 'surf';
  let mix = view === 'surf' ? 1 : 0; // 0 = timeline, 1 = surf
  let target = 0; // where the wall is heading: a photo's index; on the wave it has no bounds
  let aim = 0; // follows `target`, and `pos` follows it: that way a flick gathers speed
  let pos = 0; // where it is now
  let easing = 150; // ms; longer for a jump across the wall than for following the hand
  let lean = 0; // how far the photos tilt into the movement, -1 to 1
  let phase = 0; // of the wave
  let hover = 0; // the bump in the ruler under the pointer: how far it is up, and where
  let hoverTo = 0;
  let hoverX = 0;
  let hoverXTo = 0;
  let active = -1;
  let hovered = -1;
  let frame = 0;
  let before = 0;

  // measured on resize
  let width = 0;
  let height = 0;
  let card = 0;
  let spacing = 0; // between prints on the wave
  let gutter = 0;

  function goTo(index: number) {
    target = view === 'surf' ? target + around(index - target, count) : clamp(index, 0, last);
    easing = 260;
    wake();
  }
  function move(by: number) {
    target = view === 'surf' ? target + by : clamp(target + by, 0, last);
    easing = 150;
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
    fill(Math.ceil(across / spacing / count));
    gutter = parseFloat(getComputedStyle(section.querySelector('.head')!).paddingLeft);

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

    aim += (target - aim) * (1 - Math.exp(-dt / 50));
    pos += (aim - pos) * (1 - Math.exp(-dt / easing));
    if (calm.matches || (Math.abs(target - pos) < 0.0005 && Math.abs(target - aim) < 0.0005)) pos = aim = target;
    // The target jumps with every notch of the wheel. Following it directly would jolt the
    // photos, so the tilt builds up and dies down on its own, slower, time.
    const push = calm.matches ? 0 : clamp((target - pos) / 4, -1, 1);
    lean += (push - lean) * (1 - Math.exp(-dt / 260));
    if (calm.matches || (push === 0 && Math.abs(lean) < 0.002)) lean = 0;

    const flowing = !calm.matches && view === 'surf' && !document.querySelector('dialog[open]');
    if (flowing) phase += dt * 0.0011;
    // Measured from `aim`, which unlike `target` never jumps. Going back, the wave first
    // flattens and then bends the other way.
    const swell = calm.matches ? 0 : height * 0.013 * (1 + 9 * Math.tanh((aim - pos) / 9));
    const bumping = bump(dt);

    const goal = view === 'surf' ? 1 : 0;
    const stepMix = dt / MORPH_MS;
    mix = calm.matches ? goal : goal > mix ? Math.min(goal, mix + stepMix) : Math.max(goal, mix - stepMix);

    const half = width / 2 / spacing;
    const rise = height * 0.24;

    // The strip starts at the left edge and ends at the right one, so the photo in front
    // moves across as it goes along. A strip that fits the stage just stays in the middle.
    const step = card * GAP;
    const reach = clamp(width / 2 - gutter - card / 2, 0, (last * step) / 2);
    const focus = last > 0 ? lerp(-reach, reach, pos / last) : 0;

    for (let i = 0; i < frames.length; i++) {
      const d = around(i - pos, frames.length); // places away from the front, either way round
      const t = d / half; // on the wave: -1 at the left edge of the stage, 1 at the right
      const x1 = focus + d * step;
      const el = frames[i];
      // The strip has each photo once. Others on the wave, beyond the first or the last
      // photo, fade as it straightens out.
      const guest = i > last || Math.abs(d - (i - pos)) > 0.5;

      const shown = (mix < 1 && !guest && Math.abs(x1) < width / 2 + card) || (mix > 0 && Math.abs(t) < REACH);
      el.classList.toggle('away', !shown);
      if (!shown) continue;

      // photos further from the front set off a little later
      const m = ease(clamp(mix * 1.35 - Math.min(0.35, Math.abs(d) * 0.03), 0, 1));

      el.style.opacity = guest && m < 1 ? m.toFixed(3) : '';
      const x = lerp(x1, d * spacing, m);
      const wave = Math.sin(phase - t * Math.PI) * swell;
      const y = lerp(0, -height * 0.04 - t * rise - t * Math.abs(t) * rise * 0.2 + wave, m);
      const turn = lerp(lean * 12, -57, m);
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

    if (target !== pos || mix !== goal || lean !== 0 || flowing || bumping) wake();
    else before = 0;
  }

  /** Ease the bump in the ruler; true while it is still moving. */
  function bump(dt: number) {
    const f = calm.matches ? 1 : 1 - Math.exp(-dt / 90);
    hover += (hoverTo - hover) * f;
    hoverX += (hoverXTo - hoverX) * f;
    if (Math.abs(hoverTo - hover) < 0.005 && Math.abs(hoverXTo - hoverX) < 0.3) {
      hover = hoverTo;
      hoverX = hoverXTo;
      return false;
    }
    return true;
  }

  /** x of a photo on the ruler, which spans the stage from the first photo to the last. */
  const onRuler = (index: number) => (last > 0 ? gutter + ((width - gutter * 2) * index) / last : width / 2);
  /** The other way round: the place in the row at x, with fractions. */
  const fromRuler = (x: number) => clamp(((x - gutter) / (width - gutter * 2)) * last, 0, last);

  /** Marks along the bottom, a tall one where a year begins, and a needle that runs along them. */
  function drawRuler() {
    const ctx = ruler.getContext('2d');
    if (!ctx) return;
    const css = getComputedStyle(stage);
    const dpr = ruler.width / width;
    const h = ruler.height / dpr;
    const needle = onRuler(pos);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, h);
    ctx.fillStyle = css.getPropertyValue('--muted');
    const mark = (x: number, tall: boolean) => {
      const near = Math.exp(-(((x - needle) / 46) ** 2));
      const under = hover * Math.exp(-(((x - hoverX) / 38) ** 2));
      ctx.globalAlpha = 0.38 + 0.5 * Math.max(near, under, tall ? 0.7 : 0);
      const len = 9 + (tall ? 12 : 0) + Math.max(near * 13, under * 15 * (tall ? 0.5 : 1));
      ctx.fillRect(Math.round(x * dpr) / dpr, h - len, 1, len);
    };
    // whole marks between one photo and the next, or whole photos between marks if crowded
    const perPhoto = (width - gutter * 2) / Math.max(1, last);
    const every = perPhoto >= TICK ? 1 / Math.round(perPhoto / TICK) : Math.ceil(TICK / perPhoto);
    const starts = years.map((y) => Number(y.dataset.index));
    for (let k = 0; k * every <= last + 1e-6; k++) {
      if (!starts.some((at) => Math.abs(at - k * every) < every / 2)) mark(onRuler(k * every), false);
    }
    for (const at of starts) mark(onRuler(at), true);
    ctx.globalAlpha = 1;
    ctx.fillStyle = css.getPropertyValue('--accent-2');
    ctx.fillRect(Math.round(needle * dpr) / dpr - 0.5, 0, 2, h);

    let free = -Infinity; // where the next label may start without touching the one before
    for (const y of years) {
      const x = onRuler(Number(y.dataset.index));
      y.style.transform = `translateX(${x.toFixed(1)}px)`;
      y.classList.toggle('away', x < free);
      if (x >= free) free = x + 44;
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
    if (next === 'timeline') {
      // come back from however many times round the wave has been
      const laps = Math.floor(pos / count) * count;
      pos -= laps;
      aim -= laps;
      target = clamp(Math.round(target - laps), 0, last);
    }
    view = next;
    section.dataset.view = next;
    toggle.setAttribute('aria-checked', String(next === 'timeline'));
    wake();
  }

  /* ---- input ---- */
  toggle.addEventListener('click', () => {
    show(view === 'surf' ? 'timeline' : 'surf');
    history.replaceState(history.state, '', view === 'timeline' ? '#timeline' : location.pathname + location.search);
  });
  addEventListener('hashchange', () => show(location.hash === '#timeline' ? 'timeline' : 'surf'));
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
      move((delta * unit) / WHEEL[view]);
    },
    { passive: false },
  );

  const steps: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, PageDown: 5, PageUp: -5 };
  addEventListener('keydown', (e) => {
    if (!(e.key in steps) && e.key !== 'Home') return;
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return;
    const on = document.activeElement;
    if (document.querySelector('dialog[open]') || (on && on !== document.body && !section.contains(on))) return;
    e.preventDefault();
    if (e.key === 'Home') goTo(0);
    else move(Math.round(target) + steps[e.key] - target);
  });

  // Dragging counts sideways only. On a touch screen an upward swipe also moves on, as
  // there is no wheel and people expect to scroll.
  let drag: { id: number; x: number; y: number; axis?: 'x' | 'y' } | undefined;
  let swallowClick = false;

  function draggable(el: HTMLElement, drags: (e: PointerEvent, px: number) => void, drops?: () => void) {
    el.addEventListener('pointerdown', (e) => {
      swallowClick = false;
      if (e.button !== 0 || !e.isPrimary) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    });
    el.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const touch = e.pointerType === 'touch';
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (!drag.axis) {
        if (Math.hypot(dx, dy) < 6) return;
        drag.axis = touch && Math.abs(dy) > Math.abs(dx) ? 'y' : 'x';
        el.setPointerCapture(e.pointerId);
        stage.classList.add('dragging');
      } else drags(e, drag.axis === 'x' ? dx : dy);
      drag.x = e.clientX;
      drag.y = e.clientY;
    });
    const release = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (drag.axis) {
        swallowClick = e.type === 'pointerup';
        stage.classList.remove('dragging');
        drops?.();
      }
      drag = undefined;
    };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
  }
  draggable(space, (e, px) => {
    move((-px * (e.pointerType === 'touch' ? DRAG.touch : DRAG.mouse)) / (view === 'surf' ? spacing : card * GAP));
  });
  // on the ruler the needle goes where the pointer is
  draggable(
    bar,
    (e) => move(fromRuler(e.clientX) - target),
    () => move(Math.round(target) - target),
  );

  // The ruler rises under the pointer, and a click goes to the photo at that point.
  bar.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    if (hoverTo === 0 && hover < 0.05) hoverX = e.clientX; // come up here, do not slide in
    hoverXTo = e.clientX;
    hoverTo = drag?.axis ? 0 : 1;
    wake();
  });
  bar.addEventListener('pointerleave', () => {
    hoverTo = 0;
    wake();
  });
  bar.addEventListener('click', (e) => {
    if (!(e.target as Element).closest('button')) goTo(Math.round(fromRuler(e.clientX)));
  });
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
