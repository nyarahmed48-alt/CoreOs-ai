// Box-drawing and block characters drawn as 8x16 pixel shapes, so borders
// and the boot logo are solid and gap-free whatever text font loaded.
// Coordinates follow the IBM VGA 8x16 character cell.

type Rect = [x: number, y: number, w: number, h: number];

// Single-line centre: column 3, row 8 (one pixel thick).
const SX = 3, SY = 8;
// Double lines: columns 2 and 5, rows 6 and 9.
const D1 = 2, D2 = 5, H1 = 6, H2 = 9;

const up: Rect = [SX, 0, 1, SY + 1];
const down: Rect = [SX, SY, 1, 16 - SY];
const left: Rect = [0, SY, SX + 1, 1];
const right: Rect = [SX, SY, 8 - SX, 1];

const SHAPES: Record<string, Rect[]> = {
  '█': [[0, 0, 8, 16]],
  '▀': [[0, 0, 8, 8]],
  '▄': [[0, 8, 8, 8]],
  '▌': [[0, 0, 4, 16]],
  '▐': [[4, 0, 4, 16]],

  '─': [[0, SY, 8, 1]],
  '│': [[SX, 0, 1, 16]],
  '┌': [right, down],
  '┐': [left, down],
  '└': [right, up],
  '┘': [left, up],
  '├': [[SX, 0, 1, 16], right],
  '┤': [[SX, 0, 1, 16], left],
  '┬': [[0, SY, 8, 1], down],
  '┴': [[0, SY, 8, 1], up],
  '┼': [[0, SY, 8, 1], [SX, 0, 1, 16]],

  '═': [[0, H1, 8, 1], [0, H2, 8, 1]],
  '║': [[D1, 0, 1, 16], [D2, 0, 1, 16]],
  '╔': [[D1, H1, 8 - D1, 1], [D1, H1, 1, 16 - H1], [D2, H2, 8 - D2, 1], [D2, H2, 1, 16 - H2]],
  '╗': [[0, H1, D2 + 1, 1], [D2, H1, 1, 16 - H1], [0, H2, D1 + 1, 1], [D1, H2, 1, 16 - H2]],
  '╚': [[D1, 0, 1, H2 + 1], [D1, H2, 8 - D1, 1], [D2, 0, 1, H1 + 1], [D2, H1, 8 - D2, 1]],
  '╝': [[D2, 0, 1, H2 + 1], [0, H2, D2 + 1, 1], [D1, 0, 1, H1 + 1], [0, H1, D1 + 1, 1]],
};

export function isGraphic(ch: string): boolean {
  return ch in SHAPES;
}

const cache = new Map<string, string>();

/** CSS background-image value for one cell of `ch` in `color`. */
export function glyphImage(ch: string, color: string): string {
  const key = ch + color;
  let url = cache.get(key);
  if (!url) {
    const rects = SHAPES[ch]
      .map(([x, y, w, h]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}"/>`)
      .join('');
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 16" preserveAspectRatio="none" ` +
      `shape-rendering="crispEdges" fill="${color}">${rects}</svg>`;
    url = `url('data:image/svg+xml,${encodeURIComponent(svg)}')`;
    cache.set(key, url);
  }
  return url;
}
