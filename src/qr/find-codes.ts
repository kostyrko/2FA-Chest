import decodeQR, { type Image, type Point } from "qr/decode.js";

/** Nobody sets up more accounts than this on one screen, and a limit keeps the search short. */
const MOST = 9;
/** Milliseconds for one search. The library's own limit is for a live camera. */
const TIME = 500;

/**
 * Finds the QR codes in a picture and returns what they hold, each text once.
 * The library finds one code at a time, so each one found is painted over before the next search.
 */
export function findCodes({ width, height, data }: Image): string[] {
  const image = { width, height, data: new Uint8ClampedArray(data) };
  const found = new Set<string>();
  for (let search = 0; search < MOST; search++) {
    let corners: Point[] | undefined;
    try {
      const content = decodeQR(image, {
        format: "RGBA",
        effort: 3,
        timeLimit: TIME,
        pointsOnDetect: ({ outline }) => {
          corners = outline;
        },
      });
      found.add(content);
    } catch (error) {
      // Wrong use of the library or too large a picture, not a missing code.
      if (error instanceof TypeError || error instanceof RangeError) throw error;
      // The library reports “nothing there” and “there, but unreadable” in the same way.
      break;
    }
    if (!corners) break;
    paintOver(image, corners);
  }
  return [...found];
}

function paintOver({ width, height, data }: Image, corners: Point[]): void {
  const [xs, ys] = [corners.map(({ x }) => x), corners.map(({ y }) => y)];
  const left = Math.max(0, Math.floor(Math.min(...xs)));
  const right = Math.min(width, Math.ceil(Math.max(...xs)));
  const bottom = Math.min(height, Math.ceil(Math.max(...ys)));
  for (let y = Math.max(0, Math.floor(Math.min(...ys))); y < bottom; y++) {
    data.fill(255, (y * width + left) * 4, (y * width + right) * 4);
  }
}
