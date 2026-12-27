import { expect, it } from "vitest";
import { readSetupLink } from "../../src/core/setup-link";
import { SPACE_COLORS } from "../../src/core/spaces";
import { newReport, reportText } from "../../src/core/test-report";
import { text } from "../../src/ui/text.en";
import { TestLogin } from "../../test-login/server.mjs";
import { TestExtension } from "../support/extension";
import { PASSWORD } from "../support/vault";

it("a report says what happened, and nothing about whose account it was", async () => {
  const extension = new TestExtension();
  extension.clock = Date.parse("2026-12-26T12:00:01Z");
  const { service } = extension;
  await service.setup({ password: PASSWORD });
  await service.setWorkbench({ on: true });
  const space = { name: "Zebra project", color: SPACE_COLORS[1] ?? "" };
  await service.changeSpaces({ change: { kind: "add", ...space } });
  const login = new TestLogin(() => extension.clock);
  const { spaces } = await service.view({});
  expect(spaces).toHaveLength(2);
  const added = await service.addAccount({
    account: {
      ...{ ...readSetupLink(login.link), issuer: "Walrus shop", name: "giraffe-07" },
      spaceId: spaces.at(-1)?.id ?? "",
      sites: [{ origin: "https://staging.penguin.example", includeSubdomains: false }],
    },
  });
  const id = "added" in added ? added.added : "";
  await service.editAccount({ id, changes: { environment: "Ostrich", role: "Lizard" } });
  const codes: string[] = [];
  for (const name of ["far-future", "current", "reused"] as const) {
    const opened = await service.codeTest({ id, kind: "open", name });
    // A code that starts with 0 is passed over, and then the suitable one is still to come.
    const { from = 0 } = opened.cases[name] ?? {};
    if (from > extension.clock) extension.wait(from - extension.clock);
    await service.codeTest({ id, kind: "note", name, note: "seen by Hamster" });
    const answer = name === "far-future" ? "rejected" : "accepted";
    const run = await service.codeTest({ id, kind: "answer", name, answer, wasInTime: true });
    codes.push(run.cases[name]?.code ?? "");
  }
  const account = (await service.view({})).accounts[0];
  const { cases } = await service.codeTest({ id, kind: "view" });
  if (!account?.periodSeconds) throw new Error("No account");
  const make = (withNotes: boolean) =>
    newReport(
      { ...account, periodSeconds: account.periodSeconds ?? 0 },
      cases,
      { ...text.tests, about: text.report.observed },
      withNotes,
    );
  const report = make(false);
  const time = new Date(extension.clock).toISOString().slice(0, 19).replace("T", " ");
  expect(report.results.map(({ observed }) => observed)).toEqual([
    ...["not tested", "not tested", "not tested", "rejected"],
    ...["accepted", "accepted", "not tested", "not tested"],
  ]);
  expect(reportText(report)).toContain(
    `Reused: accepted\n  Time: ${time} UTC\n  Expected: Should be rejected`,
  );

  const files = [reportText(report), JSON.stringify(report)];
  const secrets = [login.secret, id, account.code, account.nextCode, ...codes, spaces.at(-1)?.id];
  const names = ["zebra", "walrus", "giraffe", "penguin", "ostrich", "lizard", "hamster", "https:"];
  for (const file of files) {
    for (const each of [...secrets, ...names]) {
      expect(each).toBeTruthy();
      expect(file.toLowerCase()).not.toContain(String(each).toLowerCase());
    }
    // No other code either, whatever it belongs to.
    expect(file).not.toMatch(/(?<!\d)\d{6,8}(?!\d)/);
  }
  expect(reportText(make(true))).toContain("Note: seen by Hamster");
  extension.keeper.lock();
});
