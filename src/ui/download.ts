import { h } from "./dom";

const TYPES = { csv: "text/csv", json: "application/json", txt: "text/plain" };

/** Saves a file. The name has the date only, because file names are visible to anyone. */
export function download(content: string, name: string, ending: keyof typeof TYPES): void {
  const now = new Date();
  const two = (value: number) => String(value).padStart(2, "0");
  const date = [now.getFullYear(), two(now.getMonth() + 1), two(now.getDate())].join("-");
  const url = URL.createObjectURL(new Blob([content], { type: TYPES[ending] }));
  h("a", { href: url, download: `2fa-chest-${name}-${date}.${ending}` }).click();
  // Chrome needs the address for a moment, also while it asks where to save the file.
  setTimeout(() => URL.revokeObjectURL(url), 10 * 60_000);
}
