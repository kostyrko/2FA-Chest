import { askBackground } from "../shared/messaging";
import { button, h } from "./dom";
import { icon } from "./icons";
import { text } from "./text.en";

/** How long the screen says that a code was copied, in milliseconds. */
const COPIED = 1800;

/** Copies a code, and says so to screen readers. What is seen is up to the caller. */
export function copying(current: () => string, onCopied: () => void, onOver: () => void) {
  const heard = h("span", { className: "only-heard" });
  heard.setAttribute("role", "status");
  let over: ReturnType<typeof setTimeout> | undefined;
  const copy = async () => {
    const code = current();
    // While a code is being worked out, there is nothing to copy.
    if (code === "") return;
    await navigator.clipboard.writeText(code);
    heard.textContent = text.code.copied;
    // If this fails, the code stays in the clipboard, as it does without the setting.
    askBackground("codeCopied", {}).catch(() => {});
    onCopied();
    clearTimeout(over);
    over = setTimeout(() => {
      heard.textContent = "";
      onOver();
    }, COPIED);
  };
  return { heard, copy };
}

/**
 * Copies something that opens far more than one code does. It stays in the clipboard, so the
 * note that appears says how to get it out again.
 */
export function secretCopy(
  { copy, copied }: { copy: string; copied: string },
  current: () => string,
  className?: string,
) {
  const note = h("p", { className: "quiet" });
  note.setAttribute("role", "status");
  const element = button(
    copy,
    async () => {
      await navigator.clipboard.writeText(current());
      element.textContent = copied;
      note.textContent = text.inClipboard;
    },
    className,
  );
  return { button: element, note };
}

/** A code on screen as a button, so that clicking the code itself does something. */
export function codeButton(code: HTMLElement, label: string, onClick: () => unknown) {
  const symbol = h("span", {}, icon("copy"));
  const element = button("", onClick, "copy-code");
  element.append(code, symbol);
  element.title = text.code.copyTitle;
  element.setAttribute("aria-label", label);
  return {
    element,
    showCopied: (isCopied: boolean) => symbol.replaceChildren(icon(isCopied ? "done" : "copy")),
  };
}

/** A large code outside the list, with the time left beside it and “Copied” below. */
export function largeCode(
  code: HTMLElement,
  ring: Element,
  onCopied: () => unknown = () => {},
): HTMLElement {
  const said = h("p", { className: "said" });
  said.setAttribute("aria-hidden", "true");
  const say = (isCopied: boolean) => {
    said.textContent = isCopied ? text.code.copied : "";
    copyButton.showCopied(isCopied);
  };
  const { heard, copy } = copying(
    () => (code.textContent ?? "").replace(/\D/g, ""),
    () => {
      say(true);
      onCopied();
    },
    () => say(false),
  );
  const copyButton = codeButton(code, text.code.copyTitle, copy);
  return h("div", {}, h("div", { className: "row" }, copyButton.element, ring), said, heard);
}
