import { findCodes } from "./find-codes";

/**
 * Takes a picture of the visible part of the open page and reads its QR codes. Chrome allows this
 * only for the page on which the user opened the extension. The picture is not kept.
 */
export async function codesOnPage(): Promise<string[]> {
  return codesIn(await chrome.tabs.captureVisibleTab({ format: "png" }));
}

/** Reads the QR codes in a picture that the user pasted or chose. */
export async function codesInFile(file: Blob): Promise<string[]> {
  const address = URL.createObjectURL(file);
  try {
    return await codesIn(address);
  } finally {
    URL.revokeObjectURL(address);
  }
}

/**
 * The longest side of a picture in pixels, for one try after the other. The reader takes no more
 * than 4096. Phones and large screens make bigger ones, and a slightly blurred photo is often
 * easier to read when it is small.
 */
const SIZES = [3600, 1800, 1000];

async function codesIn(address: string): Promise<string[]> {
  const picture = new Image();
  picture.src = address;
  await picture.decode();
  const longest = Math.max(picture.naturalWidth, picture.naturalHeight);
  const sizes = new Set(SIZES.map((size) => Math.min(size, longest)));
  for (const size of sizes) {
    const found = findCodes(draw(picture, size / longest));
    if (found.length > 0) return found;
  }
  return [];
}

function draw(picture: HTMLImageElement, scale: number): ImageData {
  const width = Math.max(1, Math.round(picture.naturalWidth * scale));
  const height = Math.max(1, Math.round(picture.naturalHeight * scale));
  // A code that fills the whole picture lacks the empty border that readers look for.
  const border = Math.ceil(Math.min(width, height) / 20);
  const canvas = new OffscreenCanvas(width + 2 * border, height + 2 * border);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("No canvas");
  context.imageSmoothingQuality = "high";
  context.fillStyle = "white";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(picture, border, border, width, height);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}
