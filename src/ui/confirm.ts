import { button, h } from "./dom";

interface Question {
  title: string;
  content: Node[];
  keep: string;
  confirm: string;
  /** Returns what went wrong, or nothing. */
  onConfirm: () => Promise<string | undefined>;
}

/**
 * Asks before something is deleted. The dialog stands inside the page's content, so that
 * locking removes it too. The button that keeps everything comes first and has the focus.
 */
export function confirmDanger(question: Question): void {
  const problem = h("p", { className: "error" });
  problem.setAttribute("role", "alert");
  const title = h("h2", { id: "confirm-title" }, question.title);
  const keep = button(question.keep, () => dialog.close());
  const confirm = button(
    question.confirm,
    async () => {
      confirm.disabled = true;
      problem.textContent = (await question.onConfirm()) ?? "";
      confirm.disabled = false;
    },
    "danger",
  );
  const dialog: HTMLDialogElement = h(
    "dialog",
    {},
    title,
    ...question.content,
    problem,
    h("div", { className: "row" }, keep, confirm),
  );
  dialog.setAttribute("aria-labelledby", title.id);
  dialog.addEventListener("close", () => dialog.remove());
  document.querySelector("main")?.append(dialog);
  dialog.showModal();
  keep.focus();
}
