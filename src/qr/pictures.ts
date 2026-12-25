import { findCodes } from "./find-codes";

/**
 * Takes a picture of the visible part of the open page and reads its QR codes. Chrome allows this
 * only for the page on which the user opened the extension. The picture is not kept.
 */
export async function codesOnPage(): Promise<string[]> {
  return codesIn(await chrome.tabs.captureVisibleTab({ format: "png" }));
}

/** Reads the QR codes in a picture that the user pasted. */
export async function codesInFile(file: Blob): Promise<string[]> {
  const address = URL.createObjectURL(file);
  try {
    return await codesIn(address);
  } finally {
    URL.revokeObjectURL(address);
  }
}

async function codesIn(address: string): Promise<string[]> {
  const picture = new Image();
  picture.src = address;
  await picture.decode();
  const { naturalWidth: width, naturalHeight: height } = picture;
  // A code that fills the whole picture lacks the empty border that readers look for.
  const border = Math.ceil(Math.min(width, height) / 10);
  const canvas = new OffscreenCanvas(width + 2 * border, height + 2 * border);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("No canvas");
  context.fillStyle = "white";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(picture, border, border);
  return findCodes(context.getImageData(0, 0, canvas.width, canvas.height));
}
