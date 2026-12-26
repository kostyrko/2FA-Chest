import { CommandError } from "../shared/errors";
import { askBackground } from "../shared/messaging";
import { button, h } from "./dom";
import { text } from "./text.en";

const words = text.undo;

/** Offers to undo the change that was made just now. Later changes are never undone with it. */
export async function undoLast(onUndone?: () => Promise<void>): Promise<HTMLElement> {
  const status = h("span", { className: "saved" });
  status.setAttribute("role", "status");
  const see = () => {
    location.href = chrome.runtime.getURL("undo/undo.html");
  };
  const row = h("div", { className: "row" }, status, button(words.see, see));
  // The change itself is done, so a failure here must not look as if it had failed.
  const list = await askBackground("undoList", {}).catch(() => undefined);
  const last = list?.changes[0];
  if (!last) return row;
  const { version } = list;
  const undo = button(words.now, async () => {
    undo.disabled = true;
    try {
      await askBackground("undo", { version, before: last.before });
      status.textContent = words.undone;
      undo.remove();
      await onUndone?.();
    } catch (error) {
      const code = error instanceof CommandError ? error.code : "failed";
      if (code === "not-found") {
        status.textContent = words.changed;
        undo.remove();
        return;
      }
      status.textContent = code === "not-saved" ? text.errors["not-saved"] : text.errors.other;
      undo.disabled = false;
    }
  });
  row.prepend(undo);
  return row;
}
