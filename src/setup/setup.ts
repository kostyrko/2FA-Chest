import { newRecoveryKey } from "../core/recovery-key";
import { choosePassword } from "../locks/choose-password";
import { showMakePasskey, showNoPassword } from "../locks/no-password";
import { showRecoveryKey } from "../locks/show-recovery-key";
import { CommandError } from "../shared/errors";
import type { NewPasskey, SetupRequest } from "../shared/messages";
import { askBackground } from "../shared/messaging";
import { button, h } from "../ui/dom";
import { passkeyName, passkeySystem } from "../ui/passkey";
import { showStep } from "../ui/steps";
import { text } from "../ui/text.en";

const words = text.setup;
const STEPS = 3;
document.title = words.title;

const step = (number: number) => words.step(number, STEPS);

const isTested = navigator.platform.startsWith("Mac");

function start(): void {
  choosePassword({
    corner: step(1),
    intro: () => [
      h("p", { className: "quiet" }, words.headline),
      ...(isTested ? [] : [h("p", { className: "quiet" }, words.untested)]),
    ],
    onChosen: async (password, goBack) => recoveryKey({ password }, await newRecoveryKey(), goBack),
    onWithout: noPassword,
  });
}

async function noPassword(onBack: () => void): Promise<void> {
  const returnHere = () => void noPassword(onBack);
  showNoPassword({
    corner: step(1),
    system: await passkeySystem(),
    onPasskey: () => showMakePasskey({ corner: step(1), onMade: withPasskey, onBack: returnHere }),
    onNoLocks: async () => {
      if (await create({ noLocks: true })) {
        ready(words.done.open);
      }
    },
    onBack,
  });

  async function withPasskey(passkey: NewPasskey): Promise<void> {
    const name = await passkeyName();
    recoveryKey({ passkey }, await newRecoveryKey(), returnHere, name);
  }
}

/** Returns false if there is a vault already, which the page then says. */
async function create(request: SetupRequest): Promise<boolean> {
  try {
    await askBackground("setup", request);
    return true;
  } catch (error) {
    if (!(error instanceof CommandError && error.code === "already-exists")) throw error;
    finished(text.appName, words.exists);
    return false;
  }
}

/** A passkey alone has a name here, and then the key can't be skipped. */
function recoveryKey(
  chosen: SetupRequest,
  key: string,
  onBack: () => void,
  passkeyName?: string,
): void {
  const returnHere = () => recoveryKey(chosen, key, onBack, passkeyName);
  showRecoveryKey({
    corner: step(2),
    intro: () => [],
    key,
    nextLabel: text.recoveryKey.next,
    onStored: async () => {
      goodToKnow({ ...chosen, recoveryKey: key }, returnHere);
      return undefined;
    },
    onBack,
    ...(passkeyName ? { passkeyName } : { onSkip: () => goodToKnow(chosen, returnHere) }),
  });
}

function goodToKnow(chosen: SetupRequest, onBack: () => void): void {
  const know = words.know;
  const stored = h("input", { type: "checkbox" });
  const problem = h("p", { className: "error" });
  problem.setAttribute("role", "alert");
  const back = button(know.back, onBack);
  const isPasskeyOnly = chosen.password === undefined;
  const save = button(
    know.create,
    async () => {
      save.disabled = back.disabled = stored.disabled = true;
      save.textContent = know.creating;
      try {
        if (await create(chosen)) ready();
      } catch (error) {
        const code = error instanceof CommandError ? error.code : "failed";
        back.disabled = stored.disabled = save.disabled = false;
        save.textContent = know.create;
        problem.textContent = code === "not-saved" ? text.errors["not-saved"] : text.errors.other;
      }
    },
    "primary",
  );
  save.disabled = !isPasskeyOnly;
  stored.addEventListener("change", () => {
    save.disabled = !stored.checked;
  });
  const points = isPasskeyOnly
    ? [...know.pointsPasskey, know.passkeyOnly]
    : [...know.points, chosen.recoveryKey ? know.withKey : know.withoutKey];
  showStep(
    know.title,
    step(3),
    h("ul", {}, ...points.map((point) => h("li", {}, point))),
    ...(isPasskeyOnly ? [] : [h("label", { className: "check" }, stored, know.stored)]),
    problem,
    h("div", { className: "row" }, save, back),
  );
}

const finished = (title: string, ...messages: string[]) =>
  showStep(title, "", ...messages.map((message) => h("p", {}, message)));

const ready = (...more: string[]) =>
  showStep(
    words.done.title,
    "",
    ...[words.done.text, words.done.early, ...more].map((message) => h("p", {}, message)),
    h("p", { className: "end" }, words.done.restore),
    h(
      "div",
      { className: "row" },
      button(text.restore.title, () => {
        location.href = chrome.runtime.getURL("backup/restore.html");
      }),
    ),
    h("p", { className: "end" }, words.done.history),
    h(
      "div",
      { className: "row" },
      button(text.history.title, () => {
        location.href = chrome.runtime.getURL("history/history.html");
      }),
    ),
  );

const { vault } = await askBackground("state", {});
if (vault === "none") start();
else if (vault === "damaged")
  location.href = chrome.runtime.getURL("recovery/recovery.html#damaged");
else finished(text.appName, words.exists);
