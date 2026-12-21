/**
 * Dragging with a mouse, a pen or a finger. `move` gets the px moved since the last call,
 * and the axis the drag is on: always sideways for a mouse, and for a finger the way it set
 * off. Most only want the movement along that axis; the wave wants both.
 * While it lasts `el` has the class `dragging`, and the click at the end of it is dropped,
 * so what lies under the pointer does not take it for a click of its own.
 */
interface Drag {
  move(by: { x: number; y: number }, axis: 'x' | 'y', e: PointerEvent): void;
  end?(): void;
}

const SLOP = 6; // px a press may wander and still be a click

export function draggable(el: HTMLElement, { move, end }: Drag) {
  let drag: { id: number; x: number; y: number; axis?: 'x' | 'y' } | undefined;
  let dropClick = false;

  el.addEventListener('pointerdown', (e) => {
    if (e.button === 0 && e.isPrimary) drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  });
  el.addEventListener('pointermove', (e) => {
    if (e.pointerId !== drag?.id) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.axis) {
      if (Math.hypot(dx, dy) < SLOP) return;
      drag.axis = e.pointerType === 'touch' && Math.abs(dy) > Math.abs(dx) ? 'y' : 'x';
      el.setPointerCapture(e.pointerId);
      el.classList.add('dragging');
    }
    drag.x = e.clientX;
    drag.y = e.clientY;
    move({ x: dx, y: dy }, drag.axis, e);
  });
  const release = (e: PointerEvent) => {
    if (e.pointerId !== drag?.id) return;
    const moved = drag.axis !== undefined;
    drag = undefined;
    if (!moved) return;
    // the click, if there is one, comes right after this; a finger's drag has none
    dropClick = true;
    setTimeout(() => (dropClick = false));
    el.classList.remove('dragging');
    end?.();
  };
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
  el.addEventListener(
    'click',
    (e) => {
      if (!dropClick) return;
      e.preventDefault();
      e.stopPropagation();
    },
    true,
  );
}
