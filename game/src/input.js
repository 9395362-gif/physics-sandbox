// input.js — mouse and keyboard state for the canvas. It only records
// what happened; main.js decides what it means (grab, spawn, erase...).
// Arrow keys / A,D drive motor wheels; Space pauses; G cycles gravity;
// R resets the scene; C clears; Delete removes the grabbed body.

/** Create input state bound to a canvas element. */
export function createInput(canvas) {
  const input = {
    mouse: { x: 0, y: 0, down: false, downX: 0, downY: 0 },
    keys: new Set(),
    // Callbacks main.js fills in: onDown(x,y), onMove(x,y), onUp(x,y),
    // onKey(key, event).
    onDown: null, onMove: null, onUp: null, onKey: null,
    // True while the user is holding a drive key (A/left = -1, D/right = 1).
    get drive() {
      const left = this.keys.has('a') || this.keys.has('arrowleft');
      const right = this.keys.has('d') || this.keys.has('arrowright');
      return (right ? 1 : 0) - (left ? 1 : 0);
    },
  };

  function canvasPos(event) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (event.clientX - rect.left) * scaleX,
      y: (event.clientY - rect.top) * scaleY,
    };
  }

  canvas.addEventListener('mousedown', (event) => {
    const p = canvasPos(event);
    input.mouse.x = p.x; input.mouse.y = p.y;
    input.mouse.down = true;
    input.mouse.downX = p.x; input.mouse.downY = p.y;
    if (input.onDown) input.onDown(p.x, p.y);
  });
  canvas.addEventListener('mousemove', (event) => {
    const p = canvasPos(event);
    input.mouse.x = p.x; input.mouse.y = p.y;
    if (input.onMove) input.onMove(p.x, p.y);
  });
  window.addEventListener('mouseup', (event) => {
    const p = canvasPos(event);
    input.mouse.x = p.x; input.mouse.y = p.y;
    input.mouse.down = false;
    if (input.onUp) input.onUp(p.x, p.y);
  });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());

  window.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase();
    if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
      event.preventDefault(); // keep Space/arrows from scrolling the page
    }
    if (event.repeat) return;
    input.keys.add(key);
    if (input.onKey) input.onKey(key, event);
  });
  window.addEventListener('keyup', (event) => {
    input.keys.delete(event.key.toLowerCase());
  });
  window.addEventListener('blur', () => input.keys.clear());

  return input;
}
