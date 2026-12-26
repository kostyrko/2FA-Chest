import { accountLabel } from "../core/account";
import { newReport, reportText } from "../core/test-report";
import { askBackground } from "../shared/messaging";
import { button, h } from "../ui/dom";
import { download } from "../ui/download";
import { pageFrame } from "../ui/steps";
import { text } from "../ui/text.en";
import { runVaultPage, show } from "../ui/vault-page";

const words = text.report;
document.title = words.title;

async function showReport(): Promise<void> {
  const { accounts } = await askBackground("view", {});
  const { workbench } = await askBackground("state", {});
  const account = accounts.find(({ id }) => id === location.hash.slice(1));
  const run =
    workbench && account?.periodSeconds
      ? await askBackground("codeTest", { id: account.id, kind: "view" })
      : null;
  if (!run || !account?.periodSeconds || !Object.values(run.cases).some(({ outcome }) => outcome)) {
    return show(...pageFrame(words.title, "", h("p", {}, words.none)));
  }
  const { cases } = run;
  const settings = { ...account, periodSeconds: account.periodSeconds };
  const make = (withNotes: boolean) =>
    newReport(settings, cases, { ...text.tests, about: words.observed }, withNotes);

  const notes = h("input", { type: "checkbox" });
  const warning = h("p", { className: "warning", hidden: true }, words.notesWarning);
  const table = h("table", {});
  const draw = () => {
    warning.hidden = !notes.checked;
    const head = ["test", "time", "expected", "observed"] as const;
    table.replaceChildren(
      h("caption", {}, words.observed),
      h(
        "thead",
        {},
        h("tr", {}, ...head.map((name) => h("th", { scope: "col" }, words.columns[name]))),
      ),
      h(
        "tbody",
        {},
        ...make(notes.checked).results.map(({ test, time, expected, observed, verdict, note }) =>
          h(
            "tr",
            {},
            h("th", { scope: "row" }, test),
            h("td", {}, time === "" ? "" : new Date(time).toLocaleTimeString("en-GB")),
            h("td", {}, expected),
            h(
              "td",
              {},
              h("strong", {}, words.answers[observed]),
              ...(verdict === "" ? [] : [h("p", {}, verdict)]),
              ...(note === undefined ? [] : [h("p", { className: "note" }, words.noted(note))]),
            ),
          ),
        ),
      ),
    );
  };
  notes.addEventListener("change", draw);
  draw();
  const save = (ending: "txt" | "json") => {
    const report = make(notes.checked);
    const content = ending === "txt" ? reportText(report) : `${JSON.stringify(report, null, 2)}\n`;
    download(content, "test-report", ending);
  };
  show(
    ...pageFrame(
      words.title,
      "",
      h("p", {}, words.of(accountLabel(account))),
      table,
      h("label", { className: "check" }, notes, words.withNotes),
      warning,
      h("p", { className: "quiet" }, words.leftOut),
      h(
        "div",
        { className: "end row" },
        button(words.asText, () => save("txt"), "primary"),
        button(words.asJson, () => save("json")),
      ),
    ),
  );
}

runVaultPage({
  onOpen: showReport,
  onNoVault: async () => {
    location.href = chrome.runtime.getURL("setup/setup.html");
  },
});
