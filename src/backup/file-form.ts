import { readRecoveryKey } from "../core/recovery-key";
import { CommandError } from "../shared/errors";
import type { OpenFileRequest } from "../shared/messages";
import { button, field, h } from "../ui/dom";
import { text } from "../ui/text.en";
import { LARGEST_FILE } from "../vault/backup-file";

const words = text.backup.file;

export interface FileForm {
  submit: string;
  /** Offers the recovery key instead of the passphrase. */
  allowsKey: boolean;
  /** Fails with an error code if the file was not opened. */
  onSubmit: (request: OpenFileRequest) => Promise<void>;
  other: HTMLElement;
}

/** Asks for a backup file and what opens it. */
export function fileForm({ submit, allowsKey, onSubmit, other }: FileForm): HTMLElement {
  let usesKey = false;
  const file = h("input", { type: "file", accept: ".json,application/json" });
  const chosen = field(words.file, file);
  const input = h("input", { type: "password", autocomplete: "off" });
  const passphrase = field(words.passphrase, input);
  const reveal = h("input", { type: "checkbox" });
  reveal.addEventListener("change", () => {
    input.type = reveal.checked ? "text" : "password";
  });
  const show = h("label", { className: "check" }, reveal, words.show);
  const keyInput = h("input", { type: "text", autocomplete: "off" });
  const key = field(text.recover.field, keyInput);
  key.box.classList.add("key-field");
  const change = button(
    words.useKey,
    () => {
      usesKey = !usesKey;
      showOpener();
      (usesKey ? keyInput : input).focus();
    },
    "link",
  );
  const showOpener = () => {
    key.box.hidden = !usesKey;
    passphrase.box.hidden = show.hidden = usesKey;
    change.textContent = usesKey ? words.usePassphrase : words.useKey;
  };
  showOpener();
  const next = h("button", { type: "submit", className: "primary" }, submit);
  const form = h(
    "form",
    {},
    chosen.box,
    passphrase.box,
    show,
    key.box,
    ...(allowsKey ? [change] : []),
    h("div", { className: "row" }, next, other),
  );

  /** Returns what the user entered, or undefined after saying what is missing. */
  const read = async (): Promise<OpenFileRequest | undefined> => {
    const picked = file.files?.[0];
    const opener = usesKey ? key : passphrase;
    const typed = usesKey ? keyInput.value : input.value;
    const isMistyped = usesKey && !(await readRecoveryKey(typed));
    const problem = isMistyped ? text.recover.mistyped : typed === "" ? words.noPassphrase : "";
    chosen.say(picked ? "" : words.noFile);
    opener.say(picked ? problem : "");
    if (!picked || problem !== "") return undefined;
    if (picked.size > LARGEST_FILE) throw new CommandError("not-a-backup");
    const content = await picked.text();
    return { file: content, ...(usesKey ? { recoveryKey: typed } : { passphrase: typed }) };
  };

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (next.disabled) return;
    next.disabled = change.disabled = true;
    try {
      const request = await read();
      if (!request) return;
      next.textContent = words.opening;
      await onSubmit(request);
    } catch (error) {
      const code = error instanceof CommandError ? error.code : "failed";
      const opener = usesKey ? key : passphrase;
      if (code === "not-a-backup" || code === "newer-backup") chosen.say(words.problems[code]);
      else if (code === "backup-not-opened") {
        opener.say(usesKey ? words.problems["wrong-key"] : words.problems[code]);
      } else if (code === "not-saved") opener.say(text.errors["not-saved"]);
      else opener.say(text.errors.other);
    } finally {
      next.disabled = change.disabled = false;
      next.textContent = submit;
    }
  });
  return form;
}
