import { askProof, messageFor as proofMessage } from "../locks/ask-proof";
import { choosePassword } from "../locks/choose-password";
import { CommandError } from "../shared/errors";
import type { BackupCheck, BackupRequest, Proof } from "../shared/messages";
import { askBackground } from "../shared/messaging";
import { button, field, h } from "../ui/dom";
import { spaceSelect } from "../ui/space";
import { showStep } from "../ui/steps";
import { text } from "../ui/text.en";
import { runVaultPage } from "../ui/vault-page";
import { LARGEST_FILE } from "../vault/backup-file";

const words = text.backup;
document.title = words.title;

/** What the file will hold. The passphrase is chosen later. */
type Plan = Omit<BackupRequest, "passphrase">;

/** Set once a file was saved, so that the page goes on there after the vault was locked. */
let isSaved = false;

const openSettings = () => {
  location.href = chrome.runtime.getURL("settings/settings.html");
};

async function choosePlan(plan: Plan = { space: null, withRecoveryKey: true }): Promise<void> {
  const { spaces, accounts } = await askBackground("view", {});
  const { hasRecoveryKey, canKeyOpenBackups } = await askBackground("state", {});
  if (accounts.length === 0) {
    showStep(words.title, "", h("p", {}, words.empty), h("div", {}, toSettings()));
    return;
  }
  const count = (id: string | null) =>
    accounts.filter(({ spaceId }) => id === null || spaceId === id).length;
  const chosen = spaces.find(({ id }) => id === plan.space)?.id ?? null;
  const space = spaceSelect(spaces, chosen, true);
  const size = h("p", { className: "quiet" });
  const withKey = h("input", { type: "checkbox", checked: plan.withRecoveryKey });
  const next = button(
    words.next,
    () => {
      const withRecoveryKey = canKeyOpenBackups && withKey.checked;
      confirmPerson({ space: space.value || null, withRecoveryKey });
    },
    "primary",
  );
  const showSize = () => {
    const included = count(space.value || null);
    size.textContent = text.spaces.count(included);
    next.disabled = included === 0;
  };
  space.addEventListener("change", showSize);
  showSize();
  showStep(
    words.title,
    words.step(1),
    h("p", {}, words.intro),
    h("p", {}, h("strong", {}, words.noRestoreYet)),
    ...(spaces.length > 1 ? [h("label", { className: "field" }, words.space, space)] : []),
    size,
    ...(canKeyOpenBackups
      ? [h("label", { className: "check" }, withKey, words.withKey)]
      : hasRecoveryKey
        ? [h("p", { className: "quiet" }, words.oldKey)]
        : []),
    h("details", {}, h("summary", {}, words.quantum.title), h("p", {}, words.quantum.text)),
    h("div", { className: "row" }, next, toSettings(text.ask.back)),
  );
}

const toSettings = (label: string = words.toSettings) => button(label, openSettings);

function confirmPerson(plan: Plan): void {
  void askProof({
    title: words.title,
    onBack: () => void choosePlan(plan),
    onProof: async (proof) => {
      // Checked now, so that nobody chooses a passphrase for nothing.
      await askBackground("checkProof", proof);
      choosePassword({
        corner: words.step(1),
        intro: () => [],
        words: words.passphrase,
        onChosen: (passphrase, onBack) => saveFile({ ...plan, ...proof, passphrase }, onBack),
      });
    },
  });
}

/** The passphrase must be stored first, because it is never shown again. */
function saveFile(request: BackupRequest & Proof, onBack: () => void): void {
  const own = words.save;
  const stored = h("input", { type: "checkbox" });
  const problem = h("p", { className: "error" });
  problem.setAttribute("role", "alert");
  const back = button(text.ask.back, onBack);
  const save = button(
    own.save,
    async () => {
      save.disabled = back.disabled = stored.disabled = true;
      problem.textContent = "";
      try {
        const { file } = await askBackground("makeBackup", request);
        download(file);
        isSaved = true;
        checkFile();
      } catch (error) {
        problem.textContent = proofMessage(error);
        save.disabled = back.disabled = stored.disabled = false;
      }
    },
    "primary",
  );
  save.disabled = true;
  stored.addEventListener("change", () => {
    save.disabled = !stored.checked;
  });
  showStep(
    own.title,
    words.step(2),
    h("p", {}, request.withRecoveryKey ? own.opensWithKey : own.opens),
    h("p", {}, own.apart),
    h("label", { className: "check" }, stored, own.stored),
    problem,
    h("div", { className: "row" }, save, back),
  );
}

/** The name has the date only, because file names are visible to anyone. */
function download(file: string): void {
  const now = new Date();
  const two = (value: number) => String(value).padStart(2, "0");
  const date = [now.getFullYear(), two(now.getMonth() + 1), two(now.getDate())].join("-");
  const url = URL.createObjectURL(new Blob([file], { type: "application/json" }));
  h("a", { href: url, download: `2fa-chest-backup-${date}.json` }).click();
  // Chrome needs the address for a moment, also while it asks where to save the file.
  setTimeout(() => URL.revokeObjectURL(url), 10 * 60_000);
}

function checkFile(): void {
  const own = words.check;
  const file = h("input", { type: "file", accept: ".json,application/json" });
  const chosen = field(own.file, file);
  const input = h("input", { type: "password", autocomplete: "off" });
  const passphrase = field(own.passphrase, input);
  const reveal = h("input", { type: "checkbox" });
  reveal.addEventListener("change", () => {
    input.type = reveal.checked ? "text" : "password";
  });
  const check = h("button", { type: "submit", className: "primary" }, own.check);
  const form = h(
    "form",
    {},
    chosen.box,
    passphrase.box,
    h("label", { className: "check" }, reveal, own.show),
    h("div", { className: "row" }, check, toSettings(isSaved ? own.later : text.ask.back)),
  );
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const picked = file.files?.[0];
    chosen.say(picked ? "" : own.noFile);
    passphrase.say(picked && input.value === "" ? own.noPassphrase : "");
    if (!picked || input.value === "" || check.disabled) return;
    check.disabled = true;
    check.textContent = own.checking;
    try {
      if (picked.size > LARGEST_FILE) throw new CommandError("not-a-backup");
      const request = { file: await picked.text(), passphrase: input.value };
      const result = await askBackground("checkBackup", request);
      // The vault may have been locked meanwhile, and its page shows that.
      if (form.isConnected) showResult(result);
    } catch (error) {
      const code = error instanceof CommandError ? error.code : "failed";
      if (code === "not-a-backup" || code === "newer-backup") chosen.say(own.problems[code]);
      else if (code === "backup-not-opened") passphrase.say(own.problems[code]);
      else passphrase.say(proofMessage(error));
    } finally {
      check.disabled = false;
      check.textContent = own.check;
    }
  });
  showStep(
    own.title,
    isSaved ? words.step(3) : "",
    ...(isSaved ? [h("p", { className: "unchecked" }, own.unchecked)] : []),
    h("p", {}, isSaved ? own.intro : own.introOld),
    form,
  );
}

function showResult({ matching, total }: BackupCheck): void {
  const own = words.result;
  const isGood = matching === total;
  isSaved = false;
  showStep(
    isGood ? own.good : own.different,
    "",
    h("p", { className: isGood ? "saved" : "unchecked" }, own.count(matching, total)),
    h("p", {}, isGood ? own.goodText : own.differentText),
    h(
      "div",
      { className: "row" },
      ...(isGood ? [] : [button(own.again, () => choosePlan(), "primary")]),
      toSettings(),
    ),
  );
}

const startsWithCheck = new URLSearchParams(location.search).has("check");

runVaultPage({
  onOpen: async () => {
    if (isSaved || startsWithCheck) checkFile();
    else await choosePlan();
  },
  onNoVault: async () => {
    location.href = chrome.runtime.getURL("setup/setup.html");
  },
});
