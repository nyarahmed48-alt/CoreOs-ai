// One pointer model for mouse, pen and touch.
// A drag that starts on the selected loose part moves the part. Otherwise 1 finger orbits, 2 fingers pan and pinch, tap selects, long-press opens options.
const TAP_MOVE = 9, HOLD_MS = 460, DOUBLE_MS = 320;

export function attachInput(el, rig, on) {
  const pts = new Map();
  let start = null, hold = 0, gesture = null, lastTap = null, multi = false;

  const cancelHold = () => { clearTimeout(hold); hold = 0; };
  const pair = () => {
    const [a, b] = [...pts.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(12, Math.hypot(a.x - b.x, a.y - b.y)) };
  };

  el.addEventListener('pointerdown', (e) => {
    el.setPointerCapture?.(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    on.touch?.(e.pointerType);
    if (pts.size === 1) {
      multi = false;
      start = { x: e.clientX, y: e.clientY, button: e.button, shift: e.shiftKey, type: e.pointerType, moved: false, held: false };
      if (e.button === 0) {
        start.grab = !e.shiftKey && on.canGrab?.(e.clientX, e.clientY, e.pointerType);
        hold = setTimeout(() => {
          if (start && !start.moved && pts.size === 1) { start.held = true; on.options(start.x, start.y, start.type); }
        }, HOLD_MS);
      }
    } else {
      cancelHold();
      if (start?.grabbed) { start.grabbed = false; on.drop(); }
      multi = true;
      gesture = pts.size === 2 ? pair() : null;
    }
  });

  el.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId);
    if (!p) { if (e.pointerType === 'mouse') on.hover(e.clientX, e.clientY); return; }
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (pts.size === 2 && gesture) {
      const g = pair();
      rig.pan(g.x - gesture.x, g.y - gesture.y);
      if (g.d !== gesture.d) rig.zoom(gesture.d / g.d);
      gesture = g;
      return;
    }
    // Dragging a loose part still picks it up after the options menu opened, which slow devices can do early.
    if (pts.size !== 1 || !start || (start.held && !start.grab)) return;
    if (!start.moved) {
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < TAP_MOVE) return;
      start.moved = true; start.held = false;
      cancelHold();
      if (start.grab && on.grab(start.x, start.y)) start.grabbed = true; else on.dragStart();
    }
    if (start.grabbed) { on.move(e.clientX, e.clientY); return; }
    if (start.button === 0 && !start.shift) rig.orbit(dx, dy);
    else rig.pan(dx, dy);
  });

  const up = (e, cancelled) => {
    if (!pts.delete(e.pointerId)) return;
    cancelHold();
    if (start?.grabbed) { start.grabbed = false; on.drop(); }
    if (pts.size === 1) {
      // Carry on orbiting with the finger that stayed down, without a jump.
      gesture = null;
      const [p] = [...pts.values()];
      start = { x: p.x, y: p.y, button: 0, shift: false, type: e.pointerType, moved: true, held: false };
      return;
    }
    if (pts.size > 1) { gesture = pts.size === 2 ? pair() : null; return; }
    if (!cancelled && start && !start.moved && !start.held && !multi) {
      if (start.button === 2) on.options(e.clientX, e.clientY, start.type);
      else if (start.button === 0) {
        const t = performance.now();
        const twice = lastTap && t - lastTap.t < DOUBLE_MS && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 26;
        lastTap = twice ? null : { t, x: e.clientX, y: e.clientY };
        (twice ? on.doubleTap : on.tap)(e.clientX, e.clientY, start.type);
      }
    }
    start = null; gesture = null;
  };
  el.addEventListener('pointerup', (e) => up(e, false));
  el.addEventListener('pointercancel', (e) => up(e, true));
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? 300 : 1;
    rig.zoom(Math.exp(Math.max(-240, Math.min(240, e.deltaY * unit)) * (e.ctrlKey ? 0.008 : 0.0013)));
  }, { passive: false });
  // Stop Safari's own page zoom while pinching the scene.
  for (const n of ['gesturestart', 'gesturechange']) el.addEventListener(n, (e) => e.preventDefault());
}
