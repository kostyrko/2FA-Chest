import { accountLabel } from "../core/account";
import type { Explanation, TypedCode } from "../core/rejected-code";
import { CommandError } from "../shared/errors";
import type { AccountView } from "../shared/messages";
import { askBackground } from "../shared/messaging";
import { button, field, h } from "../ui/dom";
import { showStep } from "../ui/steps";
import { text } from "../ui/text.en";
import { undoLast } from "../ui/undo-last";

const words = text.rejected;

/** Finds out from a working code what is wrong with this account, and offers to change it. */
export function explainRejection(
  account: AccountView,
  onBack: () => void,
  reload: () => Promise<void>,
): void {
  const { id } = account;
  const title = words.title(accountLabel(account));
  const back = () => button(words.back, onBack);
  const restart = () => button(words.restart, () => ask(), "primary");
  const end = (message: string, ...buttons: Node[]) =>
    showStep(title, "", h("p", {}, message), h("div", { className: "row" }, ...buttons, back()));

  /** Asks for the first code, or for the second one if there is a first one already. */
  function ask(first?: TypedCode, found: string[] = []): void {
    const input = h("input", { type: "text", autocomplete: "off", inputMode: "numeric" });
    const typed = field(first ? words.second : words.first, input);
    const check = h("button", { type: "submit", className: "primary" }, words.check);
    const status = h("p", { className: "quiet" });
    status.setAttribute("role", "status");
    const form = h(
      "form",
      { noValidate: true },
      typed.box,
      status,
      h("div", { className: "row" }, check, back()),
    );
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const code = { code: input.value.replace(/[\s-]/g, ""), at: Date.now() };
      if (!/^[0-9]{6,8}$/.test(code.code)) return typed.say(words.invalid);
      if (code.code === first?.code) return typed.say(words.same);
      typed.say("");
      check.disabled = true;
      status.textContent = words.checking;
      const codes = first ? [first, code] : [code];
      try {
        show(await askBackground("explainCodes", { id, codes }), codes);
      } catch (error) {
        const problem = error instanceof CommandError ? error.code : "failed";
        // The form and its fields are checked already, so only the time can be wrong.
        if (problem === "invalid") end(words.late, restart());
        else typed.say(problem === "not-found" ? text.account.gone : text.errors.other);
      }
      check.disabled = false;
      status.textContent = "";
    });
    showStep(
      title,
      "",
      ...(first
        ? [h("p", {}, words.unsure), listOf(found), h("p", {}, words.again)]
        : [h("p", {}, words.about)]),
      form,
    );
    input.focus();
  }

  function show(explanation: Explanation, codes: TypedCode[]): void {
    if (explanation.kind !== "differs") {
      end(words[explanation.kind], restart());
      return;
    }
    const found = findings(account, explanation);
    if (!explanation.isSure) {
      ask(codes[0], found);
      return;
    }
    const problem = h("p", { className: "error" });
    problem.setAttribute("role", "alert");
    const canFix = Object.keys(explanation.changes).length > 0 || explanation.readsAsText;
    const fix = button(
      words.fix,
      async () => {
        fix.disabled = true;
        try {
          const fixed = await askBackground("fixAccount", { id, codes });
          await showFixed(fixed.id);
        } catch (error) {
          const code = error instanceof CommandError ? error.code : "failed";
          if (code === "invalid") return end(words.late, restart());
          problem.textContent = code === "not-saved" ? text.errors["not-saved"] : text.errors.other;
          fix.disabled = false;
        }
      },
      "primary",
    );
    showStep(
      title,
      "",
      listOf(found),
      problem,
      h("div", { className: "row" }, ...(canFix ? [fix] : []), back()),
    );
  }

  async function showFixed(fixedId: string): Promise<void> {
    // The account may have a new id, and what the page showed before is out of date.
    history.replaceState(null, "", `#${fixedId}`);
    const undo = await undoLast(async () => {
      history.replaceState(null, "", `#${id}`);
    });
    const status = h("p", { className: "saved" }, words.fixed);
    status.setAttribute("role", "status");
    showStep(title, "", status, undo, h("div", {}, button(words.back, reload)));
  }

  ask();
}

const listOf = (found: string[]) => h("ul", {}, ...found.map((each) => h("li", {}, each)));

function findings(
  own: AccountView,
  { changes, readsAsText, clockSeconds }: Extract<Explanation, { kind: "differs" }>,
): string[] {
  const { hash, digits, periodSeconds } = changes;
  const time = words.time(Math.abs(clockSeconds));
  return [
    ...(hash ? [words.hash(hash, own.hash)] : []),
    ...(digits ? [words.digits(digits, own.digits)] : []),
    ...(periodSeconds ? [words.period(periodSeconds, own.periodSeconds ?? 0)] : []),
    ...(readsAsText ? [words.text] : []),
    ...(clockSeconds > 0 ? [words.behind(time)] : clockSeconds < 0 ? [words.ahead(time)] : []),
  ];
}
