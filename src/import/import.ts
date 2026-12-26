import { accountLabel } from "../core/account";
import { readCode } from "../core/google-export";
import { LinkError } from "../core/setup-link";
import { codesInFile } from "../qr/pictures";
import { CommandError } from "../shared/errors";
import type { ImportView } from "../shared/messages";
import { askBackground } from "../shared/messaging";
import { button, field, h } from "../ui/dom";
import { spaceSelect } from "../ui/space";
import { pageFrame, showStep } from "../ui/steps";
import { text } from "../ui/text.en";
import { undoLast } from "../ui/undo-last";
import { runVaultPage, show } from "../ui/vault-page";

const words = text.import;
document.title = words.title;

/** What the user unticked or ticked, kept while more pictures are added. */
const ticked = new Map<string, boolean>();
let chosenSpace: string | null = null;
/** Set while the page can take a pasted picture. */
let takePictures: ((files: File[]) => void) | undefined;

const toSettings = () =>
  button(text.backup.toSettings, () => {
    location.href = chrome.runtime.getURL("settings/settings.html");
  });

function problemIn(error: unknown): string {
  if (!(error instanceof LinkError)) return text.errors.other;
  const message = text.add.problems[error.problem];
  return typeof message === "string" ? message : message(error.value);
}

/** Collects the content of QR codes, and returns what went wrong. */
async function collect(codes: string[]): Promise<string[]> {
  const problems: string[] = [];
  for (const code of codes) {
    try {
      // Read here first, because only this says what exactly is wrong.
      readCode(code);
      await askBackground("collect", { code });
    } catch (error) {
      problems.push(problemIn(error));
    }
  }
  return problems;
}

async function readPictures(files: File[]): Promise<string[]> {
  const problems: string[] = [];
  for (const file of files) {
    const name = file.name || words.pasted;
    const found = await codesInFile(file).catch(() => undefined);
    const codes = found?.filter((code) => /^otpauth/i.test(code)) ?? [];
    if (!found) problems.push(words.unreadable(name));
    else if (found.length === 0) problems.push(words.noCode(name));
    else if (codes.length === 0) problems.push(words.notForCodes(name));
    problems.push(...(await collect(codes)));
  }
  return problems;
}

async function showPage(problems: string[] = []): Promise<void> {
  const view = await askBackground("importView", {});
  const { spaces } = await askBackground("view", {});
  const notice = h("div", { className: "error" }, ...problems.map((each) => h("p", {}, each)));
  notice.setAttribute("role", "alert");

  const file = h("input", { type: "file", accept: "image/*", multiple: true });
  const choose = button(words.choose, () => file.click(), hasAny(view) ? "secondary" : "primary");
  const take = async (files: File[]) => {
    if (files.length === 0 || choose.disabled) return;
    choose.disabled = true;
    choose.textContent = words.reading;
    const found = await readPictures(files);
    // The vault may have been locked meanwhile, and its page shows that.
    if (choose.isConnected) await showPage(found);
  };
  takePictures = (files) => void take(files);
  file.addEventListener("change", () => void take([...(file.files ?? [])]));

  const input = h("input", { type: "text", autocomplete: "off" });
  const pasted = field(words.paste, input);
  const form = h(
    "form",
    {},
    pasted.box,
    h("div", {}, h("button", { type: "submit", className: "secondary" }, words.read)),
  );
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (input.value.trim() === "") return;
    const [problem] = await collect([input.value]);
    if (problem) pasted.say(problem);
    else await showPage();
  });

  show(
    ...pageFrame(
      words.title,
      "",
      h("p", {}, words.about),
      h(
        "details",
        { open: !hasAny(view) },
        h("summary", {}, words.google.title),
        h("p", {}, words.google.text),
      ),
      h("div", {}, choose, file),
      notice,
      form,
      ...(hasAny(view) ? foundAccounts(view, spaces) : []),
    ),
  );
}

const hasAny = ({ accounts, refused }: ImportView) => accounts.length + refused.length > 0;

function foundAccounts(
  { accounts, refused, parts }: ImportView,
  spaces: Parameters<typeof spaceSelect>[0],
): Node[] {
  const space = spaceSelect(spaces, chosenSpace ?? spaces[0]?.id ?? null);
  space.addEventListener("change", () => {
    chosenSpace = space.value;
  });
  const problem = h("p", { className: "error" });
  problem.setAttribute("role", "alert");
  const isTicked = (id: string) =>
    ticked.get(id) ?? accounts.find((account) => account.id === id)?.duplicateOf === null;
  const chosen = () => accounts.map(({ id }) => id).filter(isTicked);
  const save = button(
    "",
    async () => {
      save.disabled = true;
      try {
        const { added } = await askBackground("importAccounts", {
          space: space.value,
          ids: chosen(),
        });
        await showDone(added);
      } catch (error) {
        const notSaved = error instanceof CommandError && error.code === "not-saved";
        problem.textContent = notSaved ? text.errors["not-saved"] : text.errors.other;
        save.disabled = false;
      }
    },
    "primary",
  );
  const showCount = () => {
    save.textContent = words.save(chosen().length);
    save.disabled = chosen().length === 0;
  };
  showCount();
  const rows = accounts.map((account) => {
    const { id, duplicateOf, hash, digits, periodSeconds } = account;
    const box = h("input", { type: "checkbox", checked: isTicked(id) });
    box.addEventListener("change", () => {
      ticked.set(id, box.checked);
      showCount();
    });
    const pace = periodSeconds === undefined ? words.counted : `${periodSeconds} s`;
    const about = h(
      "span",
      {},
      h("strong", {}, accountLabel(account)),
      h("br"),
      h("span", { className: "quiet" }, `${hash}, ${digits} digits, ${pace}`),
      ...(duplicateOf
        ? [
            h("br"),
            h("span", { className: "attention" }, words.duplicate(accountLabel(duplicateOf))),
          ]
        : []),
    );
    return h("li", {}, h("label", { className: "check" }, box, about));
  });
  const read = parts ? parts.size - parts.missing.length : 0;
  return [
    h("h2", { className: "end" }, words.found(accounts.length)),
    ...(parts && parts.size > 1 ? [h("p", {}, words.parts(read, parts.size))] : []),
    ...(parts && parts.missing.length > 0
      ? [h("p", { className: "attention" }, words.missing(parts.missing))]
      : []),
    h("ul", { className: "found" }, ...rows),
    ...(refused.length > 0
      ? [
          h("p", { className: "attention" }, words.refused),
          h(
            "ul",
            {},
            ...refused.map(({ problem: kind, value, ...account }) => {
              const label = accountLabel(account) || text.add.noName;
              const reason = words.reasons[kind]?.(value) ?? problemIn(new LinkError(kind, value));
              return h("li", {}, `${label}: ${reason}`);
            }),
          ),
        ]
      : []),
    ...(spaces.length > 1 ? [h("label", { className: "field" }, words.space, space)] : []),
    problem,
    h("div", { className: "row" }, save),
  ];
}

async function showDone(added: number): Promise<void> {
  takePictures = undefined;
  ticked.clear();
  const status = h("p", { className: "saved" }, words.done.added(added));
  status.setAttribute("role", "status");
  const undo = await undoLast();
  showStep(
    words.done.title,
    "",
    status,
    undo,
    h("p", {}, words.done.check),
    h("p", {}, h("strong", {}, words.danger), words.dangerText),
    h(
      "div",
      { className: "row" },
      button(words.done.more, () => showPage()),
      toSettings(),
    ),
  );
}

document.addEventListener("paste", (event) => {
  const files = [...(event.clipboardData?.files ?? [])];
  const pictures = files.filter(({ type }) => type.startsWith("image/"));
  if (pictures.length === 0) return;
  event.preventDefault();
  // Chrome gives every pasted picture the same name, which would only confuse.
  takePictures?.(pictures.map((each) => new File([each], "", { type: each.type })));
});

runVaultPage({
  onOpen: () => showPage(),
  onNoVault: async () => {
    location.href = chrome.runtime.getURL("setup/setup.html");
  },
});
