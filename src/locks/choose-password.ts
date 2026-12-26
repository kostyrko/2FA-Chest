import { button, field, h } from "../ui/dom";
import { showStep } from "../ui/steps";
import { text } from "../ui/text.en";
import { suggestPassphrase } from "./passphrase";

export interface PasswordStep {
  /** Shown in the corner of the lid, such as the number of the step. */
  corner: string;
  /** Shown above the choice. */
  intro: () => Node[];
  /** Other words, for something else than the vault's password. */
  words?: Partial<typeof text.password>;
  /** `goBack` returns to this choice as it was left. */
  onChosen: (password: string, goBack: () => void) => void;
  /** Left out where going on without a password makes no sense. */
  onWithout?: (goBack: () => void) => void;
}

/** Offers a random passphrase, or lets the user type a password that is hard to guess. */
export function choosePassword(step: PasswordStep, suggestion = suggestPassphrase()): void {
  const own = { ...text.password, ...step.words };
  const phrase = h("p", { className: "passphrase" }, suggestion);
  const copy = button(
    own.copy,
    async () => {
      await navigator.clipboard.writeText(phrase.textContent ?? "");
      copy.textContent = own.copied;
    },
    "link",
  );
  const another = button(
    own.another,
    () => {
      phrase.textContent = suggestPassphrase();
      copy.textContent = own.copy;
    },
    "link",
  );
  const next = button(
    own.next,
    () => {
      const chosen = phrase.textContent ?? "";
      step.onChosen(chosen, () => choosePassword(step, chosen));
    },
    "primary",
  );
  showStep(
    own.title,
    step.corner,
    ...step.intro(),
    h("p", {}, own.intro),
    h(
      "div",
      { className: "tray" },
      h("p", { className: "quiet" }, own.suggested),
      phrase,
      h("div", { className: "row" }, copy, another),
    ),
    button(own.useOwn, () => typePassword(step), "link"),
    h("div", {}, next),
    ...(step.onWithout
      ? [button(own.without, () => step.onWithout?.(() => choosePassword(step)), "link")]
      : []),
  );
}

function typePassword(step: PasswordStep): void {
  const own = { ...text.password, ...step.words };
  const first = h("input", { type: "password", autocomplete: "new-password" });
  const second = h("input", { type: "password", autocomplete: "new-password" });
  const password = field(own.own, first);
  const repeated = field(own.repeat, second);
  const reveal = h("input", { type: "checkbox" });
  reveal.addEventListener("change", () => {
    first.type = second.type = reveal.checked ? "text" : "password";
  });
  const next = h("button", { type: "submit", className: "primary" }, own.next);
  const form = h(
    "form",
    {},
    password.box,
    repeated.box,
    h("label", { className: "check" }, reveal, own.show),
    h(
      "div",
      { className: "row" },
      next,
      button(own.useSuggested, () => choosePassword(step), "link"),
    ),
  );
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    // Loaded only now, because its word lists are large.
    const { judgePassword } = await import("./strength");
    const verdict = judgePassword(first.value);
    const same = first.value === second.value;
    password.say(
      verdict === "too-short" ? own.tooShort : verdict === "too-easy" ? own.tooEasy : "",
    );
    repeated.say(verdict === "good" && !same ? own.different : "");
    if (verdict !== "good") first.focus();
    else if (!same) second.focus();
    else step.onChosen(first.value, () => typePassword(step));
  });
  showStep(own.title, step.corner, ...step.intro(), h("p", {}, own.intro), form);
  first.focus();
}
