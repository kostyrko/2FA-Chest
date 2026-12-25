import { newRecoveryKey } from "../core/recovery-key";
import { choosePassword } from "../locks/choose-password";
import { showRecoveryKey } from "../locks/show-recovery-key";
import { CommandError } from "../shared/errors";
import { askBackground } from "../shared/messaging";
import { button, h } from "../ui/dom";
import { showStep } from "../ui/steps";
import { text } from "../ui/text.en";

const words = text.setup;
const STEPS = 3;
document.title = words.title;

const step = (number: number) =>
  h("p", { className: "quiet" }, `${text.appName} · ${words.step(number, STEPS)}`);

const isTested = navigator.platform.startsWith("Mac");

function start(): void {
  choosePassword({
    intro: () => [
      step(1),
      h("p", {}, words.headline),
      ...(isTested ? [] : [h("p", { className: "quiet" }, words.untested)]),
    ],
    onChosen: async (password, goBack) => recoveryKey(password, await newRecoveryKey(), goBack),
  });
}

function recoveryKey(password: string, key: string, onBack: () => void): void {
  const returnHere = () => recoveryKey(password, key, onBack);
  showRecoveryKey({
    intro: () => [step(2)],
    key,
    nextLabel: text.recoveryKey.next,
    onStored: async () => {
      goodToKnow({ password, recoveryKey: key }, returnHere);
      return undefined;
    },
    onBack,
    onSkip: () => goodToKnow({ password }, returnHere),
  });
}

function goodToKnow(chosen: { password: string; recoveryKey?: string }, onBack: () => void): void {
  const know = words.know;
  const stored = h("input", { type: "checkbox" });
  const problem = h("p", { className: "error" });
  problem.setAttribute("role", "alert");
  const back = button(know.back, onBack);
  const create = button(
    know.create,
    async () => {
      create.disabled = back.disabled = stored.disabled = true;
      create.textContent = know.creating;
      try {
        await askBackground("setup", chosen);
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
  const points = [...know.points, chosen.recoveryKey ? know.withKey : know.withoutKey];
  showStep(
    know.title,
    step(3),
    h("ul", {}, ...points.map((point) => h("li", {}, point))),
    h("label", { className: "check" }, stored, know.stored),
    problem,
    h("div", { className: "row" }, create, back),
  );
}

const finished = (title: string, message: string) => showStep(title, h("p", {}, message));

const { vault } = await askBackground("state", {});
if (vault === "none") start();
else if (vault === "damaged") finished(text.damaged.title, text.damaged.text);
else finished(text.appName, words.exists);
