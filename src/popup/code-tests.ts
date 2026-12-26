import { accountLabel } from "../core/account";
import {
  type Answer,
  CASES,
  type CaseName,
  LONGEST_NOTE,
  mattersWhenSent,
} from "../core/code-tests";
import { CommandError } from "../shared/errors";
import type { AccountView, CaseView, RunView, TestRequest } from "../shared/messages";
import { askBackground } from "../shared/messaging";
import { siteLabel } from "../ui/address";
import { groupDigits } from "../ui/code";
import { copying } from "../ui/copy-code";
import { button, field, h } from "../ui/dom";
import { icon } from "../ui/icons";
import { recordUse } from "../ui/record-use";
import { text } from "../ui/text.en";
import { fillCode } from "./fill";
import type { OpenPage } from "./open-page";

const words = text.tests;
/** The last second before the code changes. */
const LAST = 1000;

type Step = TestRequest extends infer Each
  ? Each extends unknown
    ? Omit<Each, "id">
    : never
  : never;

/** Tests how the login on the open page handles codes that are old, early or used before. */
export async function codeTests(
  account: AccountView,
  /** The open page, if this account may be filled there. */
  site: OpenPage | null,
  /** The website that is open, for the usage history. */
  origin: string | null,
  onBack: () => Promise<void>,
): Promise<HTMLElement> {
  const page = h("div", { className: "screen" });
  const problem = h("p", { className: "error" });
  problem.setAttribute("role", "alert");
  let run: RunView;
  /** Runs four times a second while a case is on screen. */
  let onTime = () => {};

  const ask = async (step: Step): Promise<boolean> => {
    problem.textContent = "";
    try {
      run = await askBackground("codeTest", { id: account.id, ...step } as TestRequest);
      return true;
    } catch (error) {
      const code = error instanceof CommandError ? error.code : "failed";
      // Another 30 seconds went by before the accepted code was to be used again.
      problem.textContent = code === "not-found" ? words.noReuse : text.errors.other;
      return false;
    }
  };
  /** Shows the new state, or the same screen with the problem on it. */
  const go = async (step: Step) => {
    if (await ask(step)) draw();
  };

  const frame = (title: string, back: () => unknown, ...content: Node[]) => {
    const toBack = button("", back, "on-lid square");
    toBack.append(icon("back"));
    toBack.title = text.add.back;
    toBack.setAttribute("aria-label", text.add.back);
    page.replaceChildren(
      h(
        "header",
        { className: "lid workbench" },
        h("p", { className: "mode" }, `${text.workbench.title} · ${accountLabel(account)}`),
        h("div", { className: "row" }, toBack, h("h1", { tabIndex: -1 }, title)),
      ),
      h("div", { className: "body" }, problem, ...content),
    );
    page.querySelector<HTMLElement>("h1")?.focus();
  };

  const draw = () => {
    onTime = () => {};
    const { active } = run;
    const current = active && run.cases[active];
    if (active && current) drawCase(active, current);
    else drawList();
  };

  const openReport = () =>
    chrome.tabs.create({ url: chrome.runtime.getURL(`report/report.html#${account.id}`) });

  const drawList = () => {
    const items = CASES.map((name) => {
      const known = run.cases[name];
      const result = known?.outcome ? words.outcome(known.outcome) : "";
      const open = button("", () => go({ kind: "open", name }), "case");
      open.append(
        h("strong", {}, words.cases[name].title),
        h("span", { className: known?.outcome?.verdict ?? "quiet" }, result || words.notRun),
      );
      if (name === "reused") {
        const about = h("span", { className: "quiet" });
        open.append(about);
        onTime = () => {
          const left = secondsUntil(run.reusableUntil ?? 0);
          open.disabled = left <= 0;
          about.textContent = left > 0 ? words.reusable(left) : words.reuseNeeds;
        };
      }
      return h("li", {}, open);
    });
    const hasResults = Object.values(run.cases).some(({ outcome }) => outcome !== null);
    frame(
      words.title,
      async () => {
        if (await ask({ kind: "leave" })) await onBack();
      },
      h("p", {}, words.about),
      h("ul", { className: "cases" }, ...items),
      ...(hasResults
        ? [
            h(
              "div",
              { className: "row" },
              button(words.report, openReport),
              button(words.restart, () => go({ kind: "restart" }), "link"),
            ),
          ]
        : []),
    );
    onTime();
  };

  const drawCase = (name: CaseName, first: CaseView) => {
    let now = first;
    const own = words.cases[name];
    const code = h("span", { className: "code large" });
    const age = h("p", { className: "age" });
    const tray = h(
      "div",
      { className: "test-code" },
      h("div", {}, h("p", { className: "mode" }, words.testCode), code, age),
    );
    const used = async (action: "filled" | "copied") => {
      const usedAt = Date.now();
      now = { ...now, usedAt };
      await ask({ kind: "used", name });
      await recordUse({ id: account.id, action, site: origin, test: name });
    };
    const fill = async () => {
      if (!site || now.code === "") return;
      const result = await fillCode(site, now.code);
      if (result.kind === "filled") {
        await used("filled");
        return window.close();
      }
      problem.textContent =
        result.kind === "other-frame"
          ? text.fill.problems["other-frame"](siteLabel(result.address))
          : text.fill.problems[result.kind];
    };
    /** Set while the last second of a code is waited for. */
    let fillsAt: number | null = null;
    const main = button(
      words.fill,
      () => {
        if (name !== "last-second") return fill();
        fillsAt = now.endsAt - LAST;
        onTime();
      },
      "primary",
    );
    const { heard, copy } = copying(
      () => now.code,
      () => {
        toCopy.textContent = text.code.copied;
        void used("copied");
      },
      () => {
        toCopy.textContent = words.copy;
      },
    );
    const toCopy = button(words.copy, copy);
    const renew = button(words.renew, () => go({ kind: "open", name }), "primary");
    const note = h("input", {
      type: "text",
      autocomplete: "off",
      maxLength: LONGEST_NOTE,
      value: first.note,
    });
    note.addEventListener("change", () => ask({ kind: "note", name, note: note.value }));
    const result = h("p", { className: "result" });
    result.setAttribute("role", "status");
    const showResult = () => {
      const { outcome } = now;
      result.textContent = outcome ? words.explained(outcome) : "";
      result.className = `result ${outcome?.verdict ?? ""}`;
    };

    const say = async (answer: Answer, wasInTime: boolean) => {
      if (!(await ask({ kind: "answer", name, answer, wasInTime }))) return;
      now = run.cases[name] ?? now;
      question.replaceChildren(...answers);
      showResult();
      showNext();
    };
    /** The form may have been sent long before the user comes back here, or just now. */
    const answer = (given: Answer) => {
      const { until, usedAt } = now;
      const isOver = until !== null && Date.now() >= until;
      if (!isOver || !mattersWhenSent(name, given)) return say(given, true);
      if (usedAt === null || usedAt >= until) return say(given, false);
      const time = new Date(until).toLocaleTimeString("en-GB");
      question.replaceChildren(
        h("p", {}, words.sentBefore(time)),
        h(
          "div",
          { className: "row" },
          button(words.yes, () => say(given, true)),
          button(words.no, () => say(given, false)),
        ),
      );
      question.querySelector("button")?.focus();
      return undefined;
    };
    const answers = [
      h("p", {}, h("strong", {}, words.whatDid)),
      h(
        "div",
        { className: "row" },
        button(words.answers.accepted, () => answer("accepted")),
        button(words.answers.rejected, () => answer("rejected")),
        button(words.answers.skipped, () => answer("skipped")),
      ),
    ];
    const question = h("div", { className: "question" }, ...answers);
    // The next one in order that has no result yet.
    const next = h("div", {});
    const showNext = () => {
      const following = CASES.slice(CASES.indexOf(name) + 1).find(
        (each) => !run.cases[each]?.outcome,
      );
      next.replaceChildren(
        now.outcome && following
          ? button(words.next(words.cases[following].title), () =>
              go({ kind: "open", name: following }),
            )
          : button(words.all, () => go({ kind: "open", name: null }), "link"),
      );
    };

    let isAsking = false;
    onTime = () => {
      const time = Date.now();
      const isWaiting = time < now.from;
      const isOver = now.until !== null && time >= now.until;
      if (now.code === "" && !isWaiting && !isAsking) {
        // The code was not given out before its time.
        isAsking = true;
        void ask({ kind: "view" }).then((isDone) => {
          isAsking = false;
          if (isDone) now = run.cases[name] ?? now;
        });
      }
      setText(code, now.code === "" ? "" : groupDigits(now.code));
      setText(
        age,
        isWaiting
          ? words.comesIn(secondsUntil(now.from))
          : ageOf(now, time, name === "last-second"),
      );
      const canUse = now.code !== "" && !isOver;
      if (fillsAt !== null && time >= fillsAt) {
        fillsAt = null;
        void fill();
      }
      main.hidden = site === null || isOver;
      main.disabled = !canUse || fillsAt !== null;
      setText(main, fillsAt === null ? words.fill : text.fill.waiting(secondsUntil(fillsAt)));
      toCopy.hidden = isOver;
      toCopy.disabled = !canUse;
      // Reusing needs a code that was accepted just now, so there is no other one to make.
      renew.hidden = !isOver || name === "reused";
      setText(over, isOver && now.usedAt === null ? words.over : "");
    };
    const over = h("p", { className: "quiet" });

    frame(
      own.title,
      () => go({ kind: "open", name: null }),
      tray,
      h("p", {}, [own.expected, "how" in own ? own.how : ""].join(" ")),
      ...(site ? [] : [h("p", { className: "quiet" }, words.noSite)]),
      over,
      h("div", { className: "row" }, main, renew, toCopy, heard),
      question,
      result,
      field(words.note, note).box,
      next,
    );
    showResult();
    showNext();
    onTime();
  };

  const timer = setInterval(() => (page.isConnected ? onTime() : clearInterval(timer)), 250);
  if (await ask({ kind: "view" })) draw();
  else frame(words.title, onBack);
  return page;
}

const secondsUntil = (time: number) => Math.max(0, Math.ceil((time - Date.now()) / 1000));

/** Says how old the code is, because a tester must not take it for one of now. */
function ageOf({ startsAt, endsAt }: CaseView, now: number, isLast: boolean): string {
  const seconds = (milliseconds: number) => Math.max(0, Math.ceil(milliseconds / 1000));
  if (now >= endsAt) return words.age.expired(Math.floor((now - endsAt) / 1000));
  if (now < startsAt) return words.age.early(seconds(startsAt - now));
  return isLast ? words.age.last(seconds(endsAt - now)) : words.age.current(seconds(endsAt - now));
}

function setText(element: HTMLElement, value: string): void {
  if (element.textContent !== value) element.textContent = value;
}
