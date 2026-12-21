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
 * A set too small to go around the screen on the wave is repeated with copies (class
 * `copy`), which are hidden from the keyboard and from screen readers.
 *
 * Without JavaScript the photos are a plain strip that scrolls sideways (PhotoWall.astro).
 */
import { draggable } from './drag';
import { clamp, mod } from './math';
import { photoRuler } from './photo-ruler';

type View = 'timeline' | 'surf';

// px of wheel travel that moves the wall on by one photo
const WHEEL: Record<View, number> = { timeline: 100, surf: 130 };
const DRAG = { mouse: 2, touch: 2.4 }; // the photos move this much further than the hand
const MORPH_MS = 1100;
const GAP = 1.07; // timeline: distance between photos, in photo widths
const OVERLAP = 0.29; // surf: the same
const REACH = 1.35; // surf: how far past the edge of the stage a print can still be seen
const RISE = 0.24; // surf: how far up the wave goes from the middle to either edge, in stage heights

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
/** The shortest way round a loop of length n: the same distance, brought into ±n/2. */
const around = (v: number, n: number) => mod(v + n / 2, n) - n / 2;
const viewInAddress = (): View => (location.hash === '#timeline' ? 'timeline' : 'surf');
/** A window over the page has the keyboard, and hides the wall. */
const covered = () => document.querySelector('dialog[open]') !== null;

/** Pages that scroll have a bar this wide, or none at all. */
function scrollbarWidth() {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;visibility:hidden;width:100px;height:100px;overflow:scroll';
  document.body.append(probe);
  const width = probe.offsetWidth - probe.clientWidth;
  probe.remove();
  return width;
}

export function photoWall(section: HTMLElement) {
  const stage = section.querySelector<HTMLElement>('.stage')!;
  const space = section.querySelector<HTMLElement>('.space')!;
  const row = section.querySelector<HTMLElement>('.row')!;
  const originals = [...section.querySelectorAll<HTMLAnchorElement>('.frame')];
  const yearNow = section.querySelector<HTMLElement>('.year-now')!;
  const toggle = section.querySelector<HTMLButtonElement>('.toggle')!;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const count = originals.length;
  const last = count - 1;

  let frames = [...originals]; // the photos and any copies of them, in order
  let view = viewInAddress();
  let mix = view === 'surf' ? 1 : 0; // 0 = timeline, 1 = surf
  let target = 0; // where the wall is heading: a photo's index; on the wave it has no bounds
  let aim = 0; // follows `target`, and `pos` follows it: that way a flick gathers speed
  let pos = 0; // where it is now
  let easing = 150; // ms; longer for a jump across the wall than for following the hand
  let lean = 0; // how far the photos tilt into the movement, -1 to 1
  let phase = 0; // of the wave
  let active = -1;
  let hovered = -1;
  let frame = 0;
  let before = 0;

  // measured on resize
  let width = 0;
  let height = 0;
  let card = 0;
  let spacing = 0; // between prints on the wave
  let gutter = 0; // beside the heading, the strip and the ruler

  const ruler = photoRuler(section.querySelector<HTMLElement>('.ruler')!, last, {
    pick: goTo,
    scrub: (place) => move(place - target),
    wake,
  });

  /** Bring a photo to the front. */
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
    ruler.resize(width, gutter);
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
      row.append(copy);
      frames.push(copy);
      listen(copy, i);
    }
  }

  function draw(now: number) {
    frame = 0;
    const dt = before ? Math.min(64, now - before) : 16;
    before = now;

    const goal = view === 'surf' ? 1 : 0;
    const flowing = !calm.matches && view === 'surf' && !covered();
    if (flowing) phase += dt * 0.0011;
    follow(dt);
    morph(dt, goal);
    arrange();

    const front = mod(Math.round(pos), frames.length);
    if (front !== active) {
      frames[active]?.classList.remove('front');
      frames[front].classList.add('front');
      active = front;
      describe();
    }
    const bumping = mix < 1 && ruler.draw(pos, dt);

    if (target !== pos || mix !== goal || lean !== 0 || flowing || bumping) wake();
    else before = 0;
  }

  /** Ease towards the target, and lean into the movement. */
  function follow(dt: number) {
    aim += (target - aim) * (1 - Math.exp(-dt / 50));
    pos += (aim - pos) * (1 - Math.exp(-dt / easing));
    if (calm.matches || (Math.abs(target - pos) < 0.0005 && Math.abs(target - aim) < 0.0005)) pos = aim = target;
    // The target jumps with every notch of the wheel. Following it directly would jolt the
    // photos, so the tilt builds up and dies down on its own, slower, time.
    const push = calm.matches ? 0 : clamp((target - pos) / 4, -1, 1);
    lean += (push - lean) * (1 - Math.exp(-dt / 260));
    if (calm.matches || (push === 0 && Math.abs(lean) < 0.002)) lean = 0;
  }

  /** Move on from one view to the other. */
  function morph(dt: number, goal: number) {
    const step = calm.matches ? 1 : dt / MORPH_MS;
    mix = goal > mix ? Math.min(goal, mix + step) : Math.max(goal, mix - step);
  }

  /** Put every photo in its place. */
  function arrange() {
    // Measured from `aim`, which unlike `target` never jumps. Going back, the wave first
    // flattens and then bends the other way.
    const swell = calm.matches ? 0 : height * 0.013 * (1 + 9 * Math.tanh((aim - pos) / 9));
    const half = width / 2 / spacing;
    const rise = height * RISE;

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
  }

  /** The year in the corner: of the photo under the pointer, or else of the one in front. */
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
  addEventListener('hashchange', () => show(viewInAddress()));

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
    if (covered() || (on && on !== document.body && !section.contains(on))) return;
    e.preventDefault();
    if (e.key === 'Home') goTo(0);
    else move(Math.round(target) + steps[e.key] - target);
  });

  // A mouse drags sideways only. A finger on the wave drags along it, so that the photos
  // follow it up and to the right; on the timeline an upward swipe moves on, as there is no
  // wheel and people expect to scroll.
  draggable(space, {
    move(by, axis, e) {
      let photos: number;
      if (e.pointerType === 'touch' && view === 'surf') {
        // the wave rises this much for each px across, around the photo in front (see arrange)
        const rise = (2 * height * RISE) / width;
        photos = (by.x - rise * by.y) / (spacing * (1 + rise * rise));
      } else {
        photos = (axis === 'x' ? by.x : by.y) / (view === 'surf' ? spacing : card * GAP);
      }
      move(-photos * (e.pointerType === 'touch' ? DRAG.touch : DRAG.mouse));
    },
  });

  /* ---- start ---- */
  // a photo fades in over its blurred preview once it has come (load does not bubble, so
  // listen on the way down); those that came before this ran are shown at once
  row.addEventListener('load', (e) => (e.target as HTMLElement).classList.add('loaded'), true);
  row.addEventListener('error', (e) => (e.target as HTMLElement).classList.add('loaded'), true);
  row.querySelectorAll('img').forEach((img) => img.complete && img.classList.add('loaded'));
  document.documentElement.style.setProperty('--scrollbar', `${scrollbarWidth()}px`);
  section.classList.add('live');
  show(view);
  new ResizeObserver(measure).observe(stage);
  measure();
  // the ruler is drawn with the theme's colours, so draw it again when they change
  new MutationObserver(wake).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', wake);

  return { goTo };
}
