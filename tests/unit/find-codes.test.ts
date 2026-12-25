import { encodeQR } from "qr";
import type { Image } from "qr/decode.js";
import { expect, test } from "vitest";
import { findCodes } from "../../src/qr/find-codes";

type Colour = [number, number, number];
const WHITE: Colour = [255, 255, 255];
const BLACK: Colour = [0, 0, 0];
const DARK: Colour = [18, 22, 28];

const link = (name: string) =>
  `otpauth://totp/Example:${name}?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Example`;

function page(background: Colour, width = 1600, height = 1000): Image {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let at = 0; at < data.length; at += 4) data.set([...background, 255], at);
  return { width, height, data };
}

/** Draws a QR code whose squares are `size` pixels wide, with `border` squares around it. */
function draw(
  { data, width }: Image,
  content: string,
  look: { x: number; y: number; size: number; border?: number; dark?: Colour; light?: Colour },
) {
  const { x, y, size, border = 4, dark = BLACK, light = WHITE } = look;
  const rows = encodeQR(content, "raw", { border });
  for (const [row, squares] of rows.entries()) {
    for (const [column, isDark] of squares.entries()) {
      for (let pixel = 0; pixel < size * size; pixel++) {
        const left = x + column * size + (pixel % size);
        const top = y + row * size + Math.floor(pixel / size);
        data.set(isDark ? dark : light, (top * width + left) * 4);
      }
    }
  }
}

test.each([
  ["plain", WHITE, { size: 5 }],
  ["small", WHITE, { size: 2 }],
  ["large", WHITE, { size: 14 }],
  ["on a dark page", DARK, { size: 5 }],
  ["light on dark", DARK, { size: 5, dark: WHITE, light: DARK }],
  ["green", WHITE, { size: 5, dark: [15, 91, 65] as Colour }],
  ["with hardly any border, on a white page", WHITE, { size: 5, border: 1 }],
  ["with hardly any border, on a dark page", DARK, { size: 5, border: 1 }],
])("finds a QR code: %s", (_, background, look) => {
  const picture = page(background);
  draw(picture, link("me"), { x: 310, y: 160, ...look });
  const before = picture.data.slice();
  expect(findCodes(picture)).toEqual([link("me")]);
  // Not with `toEqual`, which needs seconds for millions of numbers.
  expect(picture.data.every((value, at) => value === before[at])).toBe(true);
});

test("finds several at once, and each text once", () => {
  const picture = page(WHITE);
  draw(picture, link("a"), { x: 50, y: 60, size: 5 });
  draw(picture, link("b"), { x: 800, y: 80, size: 5 });
  draw(picture, "https://example.org/app", { x: 420, y: 560, size: 5 });
  draw(picture, link("a"), { x: 1100, y: 560, size: 5 });
  expect(findCodes(picture).sort()).toEqual(["https://example.org/app", link("a"), link("b")]);
});

test("finds nothing where there is nothing", () => {
  expect(findCodes(page(WHITE))).toEqual([]);
  const noise = page(WHITE, 800, 600);
  // The same “random” picture in every run.
  let seed = 7;
  for (let at = 0; at < noise.data.length; at += 4) {
    seed = (seed * 48271) % 2147483647;
    const grey = seed % 256;
    noise.data.set([grey, grey, grey], at);
  }
  expect(findCodes(noise)).toEqual([]);
});
