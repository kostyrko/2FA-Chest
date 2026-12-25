import { CommandError } from "../shared/errors";
import { askBackground } from "../shared/messaging";
import { button, field, h } from "../ui/dom";
import { text } from "../ui/text.en";
import { suggestPassphrase } from "./passphrase";

const app = document.querySelector("#app") as HTMLElement;
const words = text.setup;
const STEPS = 2;
document.title = words.title;

function show(title: string, ...content: Node[]): void {
  const heading = h("h1", { tabIndex: -1 }, title);
  app.replaceChildren(heading, ...content);
  // Screen readers then start at the new step instead of a button that is gone.
  heading.focus();
}

const step = (number: number) =>
  h("p", { className: "quiet" }, `${text.appName} · ${words.step(number, STEPS)}`);

function choosePassword(suggestion = suggestPassphrase()): void {
  const own = words.password;
  const phrase = h("p", { className: "passphrase" }, suggestion);
  const copy = button(own.copy, async () => {
    await navigator.clipboard.writeText(phrase.textContent ?? "");
    copy.textContent = own.copied;
  });
  const another = button(own.another, () => {
    phrase.textContent = suggestPassphrase();
    copy.textContent = own.copy;
  });
  const next = button(own.next, () => goodToKnow(phrase.textContent ?? "", true), "primary");
  const intro = navigator.platform.startsWith("Mac")
    ? []
    : [h("p", { className: "quiet" }, words.untested)];
  show(
    own.title,
    step(1),
    h("p", {}, words.headline),
    ...intro,
    h("p", {}, own.intro),
    h("p", { className: "quiet" }, own.suggested),
    phrase,
    h("div", { className: "row" }, copy, another, button(own.useOwn, typePassword, "link")),
    h("div", {}, next),
  );
}

function typePassword(): void {
  const own = words.password;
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
      button(own.useSuggested, () => choosePassword(), "link"),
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
    else goodToKnow(first.value, false);
  });
  show(own.title, step(1), h("p", {}, own.intro), form);
  first.focus();
}

function goodToKnow(password: string, suggested: boolean): void {
  const know = words.know;
  const stored = h("input", { type: "checkbox" });
  const problem = h("p", { className: "error" });
  problem.setAttribute("role", "alert");
  const back = button(know.back, () => (suggested ? choosePassword(password) : typePassword()));
  const create = button(
    know.create,
    async () => {
      create.disabled = back.disabled = stored.disabled = true;
      create.textContent = know.creating;
      try {
        await askBackground("setup", { password });
        finished(words.done.title, words.done.text);
      } catch (error) {
        const code = error instanceof CommandError ? error.code : "failed";
        if (code === "already-exists") return finished(text.appName, words.exists);
        back.disabled = stored.disabled = create.disabled = false;
        create.textContent = know.create;
        problem.textContent = code === "not-saved" ? text.errors["not-saved"] : text.errors.other;
      }
    },
    "primary",
  );
  create.disabled = true;
  stored.addEventListener("change", () => {
    create.disabled = !stored.checked;
  });
  show(
    know.title,
    step(2),
    h("ul", {}, ...know.points.map((point) => h("li", {}, point))),
    h("label", { className: "check" }, stored, know.stored),
    problem,
    h("div", { className: "row" }, create, back),
  );
}

const finished = (title: string, message: string) => show(title, h("p", {}, message));

const { vault } = await askBackground("state", {});
if (vault === "none") choosePassword();
else if (vault === "damaged") finished(text.damaged.title, text.damaged.text);
else finished(text.appName, words.exists);
