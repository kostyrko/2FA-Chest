import { accountLabel, type NewAccount } from "../core/account";
import { decodeBase32 } from "../core/base32";
import { fromBase64, toBase64 } from "../core/bytes";
import { isExport, readExport } from "../core/google-export";
import { nextCodeAt, totp } from "../core/otp";
import { LinkError, readPasted } from "../core/setup-link";
import { isUnprotected } from "../core/sites";
import { codesInFile, codesOnPage } from "../qr/pictures";
import { CommandError } from "../shared/errors";
import type { VaultView } from "../shared/messages";
import { askBackground } from "../shared/messaging";
import { siteLabel } from "../ui/address";
import { groupDigits } from "../ui/code";
import { codeSettings } from "../ui/code-settings";
import { largeCode } from "../ui/copy-code";
import { button, field, h } from "../ui/dom";
import { icon } from "../ui/icons";
import { spaceSelect } from "../ui/space";
import { text } from "../ui/text.en";
import { timeRing } from "../ui/time-ring";
import { lookAlikeFor, type OpenPage } from "./open-page";

const words = text.add;
type Draft = Omit<NewAccount, "spaceId">;

interface Surroundings {
  spaceId: string;
  page: OpenPage | null;
  workbench: boolean;
  onDone: () => void;
}

/** Paste a link or type the details, look at the result, and only then save it. */
export function addAccount(
  { spaces, accounts: existing }: VaultView,
  { spaceId, page: open, workbench, onDone }: Surroundings,
): HTMLElement {
  const page = h("div", { className: "screen" });
  const suggestion = open?.name ?? "";
  // A page that imitates another one must not be allowed in passing.
  const isDoubtful = open && lookAlikeFor(open.origin, existing)?.kind === "imitates";
  const site = open && !isDoubtful ? open.origin : null;
  /** The secret came from the open page itself, so the page belongs to the account. */
  let isFromPage = false;
  let pastePicture: ((file: Blob) => void) | undefined;
  const onPaste = (event: ClipboardEvent) => {
    if (!page.isConnected) return document.removeEventListener("paste", onPaste);
    const files = [...(event.clipboardData?.files ?? [])];
    const picture = files.find(({ type }) => type.startsWith("image/"));
    if (!picture || !pastePicture) return;
    event.preventDefault();
    pastePicture(picture);
  };
  // On the document, because a click beside the field takes the focus out of the page's elements.
  document.addEventListener("paste", onPaste);
  const show = (title: string, onBack: () => void, content: Node[], onLid: Node[] = []) => {
    const back = button("", onBack, "on-lid square");
    back.append(icon("back"));
    back.title = words.back;
    back.setAttribute("aria-label", words.back);
    pastePicture = undefined;
    page.replaceChildren(
      h(
        "header",
        { className: "lid" },
        h("div", { className: "row" }, back, h("h1", {}, title)),
        ...onLid,
      ),
      h("div", { className: "body" }, ...content),
    );
    const first = page.querySelector<HTMLElement>("input, .primary");
    // With a suggested name, the next thing to fill in comes after it.
    const inputs = first instanceof HTMLInputElement ? [...page.querySelectorAll("input")] : [];
    (inputs.find(({ value }) => value === "") ?? first)?.focus();
  };

  const start = () => {
    isFromPage = false;
    const input = h("input", { type: "text", autocomplete: "off" });
    const link = field(words.pasteField, input);
    const notScanned = h("p", { className: "error" });
    notScanned.setAttribute("role", "alert");
    const form = h(
      "form",
      {},
      h("p", { className: "quiet" }, words.or),
      link.box,
      h(
        "div",
        { className: "row" },
        h("button", { type: "submit", className: "secondary" }, words.next),
        button(words.manual, () => byHand(), "link"),
      ),
    );
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      notScanned.textContent = "";
      if (isExport(input.value)) return void toImport([input.value], link.say);
      try {
        const pasted = readPasted(input.value);
        if ("secret" in pasted) byHand(undefined, pasted.secret);
        else preview(pasted.account, start, suggestion);
      } catch (error) {
        link.say(problemIn(error));
      }
    });
    /** Shows what was found, or why nothing was. */
    const look = async (
      codes: () => Promise<string[]>,
      none: string,
      failed: string,
      say: (problem: string) => void,
    ) => {
      notScanned.textContent = "";
      link.say("");
      scan.disabled = true;
      scan.textContent = words.scanning;
      let found: string[] | undefined;
      try {
        found = await codes();
      } catch {
        // Told below. Chrome's own words are for developers.
      }
      scan.disabled = false;
      scan.textContent = words.scan;
      // The user may have gone on, or the vault may be locked by now.
      if (!scan.isConnected) return;
      if (!found) return say(failed);
      if (found.length === 0) return say(none);
      const exports = found.filter(isExport);
      if (exports.length > 0) return toImport(exports, say);
      const read = readCodes(found);
      if (read.accounts.length > 1) choose(read.accounts);
      else if (read.accounts[0]) preview(read.accounts[0], start, suggestion);
      else say(read.problem);
    };
    const problems = words.problems;
    const scan = button(
      words.scan,
      () => {
        const read = async () => {
          const codes = await codesOnPage();
          isFromPage = true;
          return codes;
        };
        return look(read, problems["no-code"], problems["no-page"], (problem) => {
          isFromPage = false;
          notScanned.textContent = problem;
          scan.focus();
        });
      },
      "primary",
    );
    const none = problems["no-code-pasted"];
    const pictures = button(words.pictures, openImport, "link");
    show(words.title, onDone, [h("p", {}, words.where), scan, notScanned, form, pictures]);
    pastePicture = (file) => look(() => codesInFile(file), none, none, link.say);
  };

  const choose = (accounts: Draft[]) => {
    const choices = accounts.map((account) =>
      button(accountLabel(account) || words.noName, () =>
        preview(account, () => choose(accounts), suggestion),
      ),
    );
    show(words.choose, start, [h("p", {}, words.several), ...choices]);
    choices[0]?.focus();
  };

  const byHand = (draft?: Draft, typedSecret = "") => {
    // Someone who comes back to this form has already seen the suggestion.
    const issuer = issuerField(draft?.issuer ?? "", draft ? "" : suggestion);
    const inputs = {
      issuer: issuer.input,
      name: h("input", { type: "text", autocomplete: "off", value: draft?.name ?? "" }),
      secret: h("input", { type: "text", autocomplete: "off", value: typedSecret }),
    };
    const settings = codeSettings("adding", draft);
    const name = field(words.name, inputs.name);
    const secret = field(words.secret, inputs.secret);
    const summary = h("summary", {}, words.advanced);
    // Testers need these often.
    const advanced = h("details", { open: workbench }, summary, ...settings.fields);
    const form = h(
      "form",
      { noValidate: true },
      issuer.box,
      name.box,
      secret.box,
      advanced,
      h("button", { type: "submit", className: "primary" }, words.next),
    );
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const bytes = decodeBase32(inputs.secret.value);
      const chosen = settings.read();
      const hasName = `${inputs.issuer.value}${inputs.name.value}`.trim() !== "";
      issuer.say(hasName ? "" : words.problems.name);
      secret.say(bytes ? "" : words.problems.secret);
      if (!chosen) advanced.open = true;
      if (!bytes || !hasName || !chosen) return;
      const entered: Draft = {
        issuer: inputs.issuer.value.trim(),
        name: inputs.name.value.trim(),
        secret: toBase64(bytes),
        ...chosen,
      };
      preview(entered, () => byHand(entered, inputs.secret.value));
    });
    show(words.manual, start, [form]);
  };

  const preview = (draft: Draft, onBack: () => void, suggested = "") => {
    // A link may carry no name at all, so both can still be changed here.
    const nameInput = h("input", { type: "text", autocomplete: "off", value: draft.name });
    const issuer = issuerField(draft.issuer, suggested);
    const { periodSeconds } = draft;
    const space = spaceSelect(spaces, spaceId);
    const allow = h("input", { type: "checkbox", checked: isFromPage });
    const problem = h("p", { className: "error" });
    problem.setAttribute("role", "alert");
    const save = h("button", { type: "submit", className: "primary" }, words.save);
    const openIt = h("div", { className: "row" });
    openIt.hidden = true;
    let evenIfDuplicate = false;

    const form = h(
      "form",
      { className: "whole" },
      issuer.box,
      field(words.name, nameInput).box,
      ...(spaces.length > 1 ? [h("label", { className: "field" }, words.space, space)] : []),
      ...(site === null
        ? []
        : [
            h(
              "label",
              { className: "check" },
              allow,
              h("span", {}, text.sites.allowNew(siteLabel(site))),
            ),
            ...(isUnprotected(site)
              ? [h("p", { className: "quiet" }, text.sites.unprotected)]
              : []),
          ]),
      h("p", {}, periodSeconds === undefined ? words.checkCounted : words.check),
      problem,
      openIt,
      save,
    );
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const named = { ...draft, issuer: issuer.input.value.trim(), name: nameInput.value.trim() };
      issuer.say(accountLabel(named) === "" ? words.problems.name : "");
      if (accountLabel(named) === "") return;
      save.disabled = true;
      try {
        const isAllowed = site !== null && allow.checked;
        const sites = isAllowed ? [{ origin: site, includeSubdomains: false }] : [];
        const account = { ...named, spaceId: space.value, sites };
        const reply = await askBackground("addAccount", { account, evenIfDuplicate });
        if ("added" in reply) return onDone();
        const { duplicateOf } = reply;
        problem.textContent = words.duplicate(accountLabel(duplicateOf), duplicateOf.space);
        save.textContent = words.saveAnyway;
        openIt.hidden = false;
        openIt.replaceChildren(
          button(words.openExisting, () => openInTab(`account/account.html#${duplicateOf.id}`)),
        );
        evenIfDuplicate = true;
      } catch (error) {
        const notSaved = error instanceof CommandError && error.code === "not-saved";
        problem.textContent = notSaved ? text.errors["not-saved"] : text.errors.other;
      }
      save.disabled = false;
    });
    const shown = periodSeconds === undefined ? counted(draft) : codeNow(draft, periodSeconds);
    show(words.previewTitle, onBack, [form], [shown]);
  };

  start();
  // The page gets its focus only after it has been put on screen.
  queueMicrotask(() => page.querySelector<HTMLElement>("input, .primary")?.focus());
  return page;
}

/** In a tab, because the popup would close while the user looks for the pictures. */
const openImport = () => openInTab("import/import.html");

async function openInTab(path: string): Promise<void> {
  await chrome.tabs.create({ url: chrome.runtime.getURL(path) });
  window.close();
}

/** An export can hold many accounts, so the user goes through them in a tab. */
async function toImport(codes: string[], say: (problem: string) => void): Promise<void> {
  try {
    codes.forEach(readExport);
    for (const code of codes) await askBackground("collect", { code });
  } catch (error) {
    return say(error instanceof LinkError ? problemIn(error) : text.errors.other);
  }
  await openImport();
}

/** A site's field with the name of the open site in it, if there is nothing better. */
function issuerField(value: string, suggestion: string) {
  const input = h("input", { type: "text", autocomplete: "off", value: value || suggestion });
  const issuer = field(words.issuer, input);
  if (value === "" && suggestion !== "") {
    const hint = h("p", { className: "quiet" }, words.suggested);
    input.addEventListener("input", () => hint.remove(), { once: true });
    issuer.box.append(hint);
  }
  return { ...issuer, input };
}

function problemIn(error: unknown): string {
  if (!(error instanceof LinkError)) throw error;
  const message = words.problems[error.problem];
  return typeof message === "string" ? message : message(error.value);
}

/** Reads the setup links among the texts found. Without any, tells the first problem. */
function readCodes(found: string[]): { accounts: Draft[]; problem: string } {
  const accounts: Draft[] = [];
  let problem = "";
  for (const content of found) {
    if (!/^otpauth/i.test(content)) continue;
    try {
      const read = readPasted(content);
      if ("account" in read) accounts.push(read.account);
    } catch (error) {
      problem ||= problemIn(error);
    }
  }
  return { accounts, problem: problem || words.problems["not-for-codes"] };
}

/** The code of a time-based account, which follows the time while it is on screen. */
function codeNow(draft: Draft, periodSeconds: number): HTMLElement {
  const code = h("span", { className: "code large" });
  const ring = timeRing();
  code.classList.toggle("long", draft.digits === 8);
  const settings = { ...draft, periodSeconds, secret: fromBase64(draft.secret) };
  const showCode = async () => {
    const now = Date.now();
    ring.show(nextCodeAt(periodSeconds, now), periodSeconds);
    code.textContent = groupDigits(await totp(settings, now));
  };
  void showCode();
  const timer = setInterval(() => (code.isConnected ? showCode() : clearInterval(timer)), 250);
  return h(
    "div",
    { className: "preview" },
    h("p", { className: "quiet" }, words.codeNow),
    largeCode(code, ring.element),
    h("p", { className: "quiet" }, words.settings(draft.hash, draft.digits, periodSeconds)),
  );
}

/** Shows no code, because each one works only once and nothing is saved yet. */
const counted = ({ hash, digits, counter = 0 }: Draft) =>
  h(
    "div",
    { className: "preview" },
    h("p", {}, words.counted),
    h("p", { className: "quiet" }, words.settingsCounted(hash, digits, counter)),
  );
