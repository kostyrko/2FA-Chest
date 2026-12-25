import type { NewAccount } from "../core/account";
import { decodeBase32 } from "../core/base32";
import { fromBase64, toBase64 } from "../core/bytes";
import type { OtpDigits, OtpHash } from "../core/otp";
import { totp } from "../core/otp";
import { LinkError, readSetupLink } from "../core/setup-link";
import { CommandError } from "../shared/errors";
import { askBackground } from "../shared/messaging";
import { accountLabel, groupDigits } from "../ui/code";
import { button, field, h } from "../ui/dom";
import { text } from "../ui/text.en";

const words = text.add;
type Draft = Omit<NewAccount, "spaceId">;

/** Paste a link or type the details, look at the result, and only then save it. */
export function addAccount(onDone: () => void): HTMLElement {
  const page = h("div", { className: "panel add" });
  const show = (title: string, onBack: () => void, ...content: Node[]) => {
    page.replaceChildren(
      h(
        "div",
        { className: "row" },
        h("h1", {}, title),
        h("span", { className: "spacer" }),
        button(words.back, onBack),
      ),
      ...content,
    );
    page.querySelector<HTMLElement>("input, .primary")?.focus();
  };

  const start = () => {
    const input = h("input", { type: "text", autocomplete: "off" });
    const link = field(words.linkField, input);
    const form = h(
      "form",
      {},
      h("h2", {}, words.link),
      link.box,
      h("button", { type: "submit", className: "primary" }, words.next),
    );
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      try {
        preview(readSetupLink(input.value), start);
      } catch (error) {
        if (!(error instanceof LinkError)) throw error;
        const message = words.problems[error.problem];
        link.say(typeof message === "string" ? message : message(error.value));
      }
    });
    show(
      words.title,
      onDone,
      form,
      button(words.manual, () => byHand()),
    );
  };

  const byHand = (draft?: Draft, typedSecret = "") => {
    const inputs = {
      issuer: h("input", { type: "text", autocomplete: "off", value: draft?.issuer ?? "" }),
      name: h("input", { type: "text", autocomplete: "off", value: draft?.name ?? "" }),
      secret: h("input", { type: "text", autocomplete: "off", value: typedSecret }),
      period: h("input", {
        type: "number",
        min: "1",
        step: "1",
        value: String(draft?.periodSeconds ?? 30),
      }),
    };
    const hash = choice(["SHA-1", "SHA-256", "SHA-512"], draft?.hash ?? "SHA-1");
    const digits = choice(["6", "7", "8"], String(draft?.digits ?? 6));
    const issuer = field(words.issuer, inputs.issuer);
    const name = field(words.name, inputs.name);
    const secret = field(words.secret, inputs.secret);
    const period = field(words.period, inputs.period);
    const advanced = h(
      "details",
      {},
      h("summary", {}, words.advanced),
      h("label", { className: "field" }, words.hash, hash),
      h("label", { className: "field" }, words.digits, digits),
      period.box,
    );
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
      const seconds = Number(inputs.period.value);
      const hasName = `${inputs.issuer.value}${inputs.name.value}`.trim() !== "";
      const hasPeriod = Number.isSafeInteger(seconds) && seconds >= 1;
      issuer.say(hasName ? "" : words.problems.name);
      secret.say(bytes ? "" : words.problems.secret);
      period.say(hasPeriod ? "" : words.problems.period);
      if (!hasPeriod) advanced.open = true;
      if (!bytes || !hasName || !hasPeriod) return;
      const entered: Draft = {
        type: "totp",
        issuer: inputs.issuer.value.trim(),
        name: inputs.name.value.trim(),
        secret: toBase64(bytes),
        hash: hash.value as OtpHash,
        digits: Number(digits.value) as OtpDigits,
        periodSeconds: seconds,
      };
      preview(entered, () => byHand(entered, inputs.secret.value));
    });
    show(words.manual, start, form);
  };

  const preview = (draft: Draft, onBack: () => void) => {
    // A link may carry no name at all, so both can still be changed here.
    const issuerInput = h("input", { type: "text", autocomplete: "off", value: draft.issuer });
    const nameInput = h("input", { type: "text", autocomplete: "off", value: draft.name });
    const issuer = field(words.issuer, issuerInput);
    const code = h("p", { className: "code large" });
    const problem = h("p", { className: "error" });
    problem.setAttribute("role", "alert");
    const save = h("button", { type: "submit", className: "primary" }, words.save);
    let evenIfDuplicate = false;

    const form = h(
      "form",
      {},
      issuer.box,
      field(words.name, nameInput).box,
      h("p", { className: "quiet" }, words.codeNow),
      code,
      h("p", { className: "quiet" }, words.settings(draft.hash, draft.digits, draft.periodSeconds)),
      h("p", {}, words.check),
      problem,
      save,
    );
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const named = { ...draft, issuer: issuerInput.value.trim(), name: nameInput.value.trim() };
      issuer.say(accountLabel(named) === "" ? words.problems.name : "");
      if (accountLabel(named) === "") return;
      save.disabled = true;
      try {
        const { spaces } = await askBackground("view", {});
        const account = { ...named, spaceId: spaces[0]?.id ?? "" };
        const reply = await askBackground("addAccount", { account, evenIfDuplicate });
        if ("added" in reply) return onDone();
        const { duplicateOf } = reply;
        problem.textContent = words.duplicate(accountLabel(duplicateOf), duplicateOf.space);
        save.textContent = words.saveAnyway;
        evenIfDuplicate = true;
      } catch (error) {
        const notSaved = error instanceof CommandError && error.code === "not-saved";
        problem.textContent = notSaved ? text.errors["not-saved"] : text.errors.other;
      }
      save.disabled = false;
    });
    show(words.previewTitle, onBack, form);

    const settings = { ...draft, secret: fromBase64(draft.secret) };
    const showCode = async () => {
      code.textContent = groupDigits(await totp(settings, Date.now()));
    };
    void showCode();
    const timer = setInterval(() => (code.isConnected ? showCode() : clearInterval(timer)), 500);
  };

  start();
  // The page gets its focus only after it has been put on screen.
  queueMicrotask(() => page.querySelector("input")?.focus());
  return page;
}

function choice(values: string[], selected: string): HTMLSelectElement {
  const options = values.map((value) =>
    h("option", { value, selected: value === selected }, value),
  );
  return h("select", {}, ...options);
}
