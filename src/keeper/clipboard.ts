/**
 * Empties the clipboard. A hidden page never has the focus, so Chrome's newer clipboard
 * functions refuse to work here. This one needs the permission that the user gives in Settings,
 * and does nothing without it.
 */
export function emptyClipboard(): void {
  const empty = (event: ClipboardEvent) => {
    event.preventDefault();
    event.clipboardData?.setData("text/plain", "");
  };
  document.addEventListener("copy", empty, { once: true });
  document.execCommand("copy");
  document.removeEventListener("copy", empty);
}
