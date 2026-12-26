import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  type Answer,
  answered,
  CASES,
  type CaseName,
  judge,
  newRun,
  stepFor,
  windowOf,
} from "../../src/core/code-tests";
import { readSetupLink } from "../../src/core/setup-link";
import { errorCode } from "../../src/shared/errors";
import type { CaseView } from "../../src/shared/messages";
import { type Fault, TestLogin } from "../../test-login/server.mjs";
import { TestExtension } from "../support/extension";
import { PASSWORD } from "../support/vault";

const PERIOD = 30_000;

describe("Against the test login", () => {
  let extension: TestExtension;
  let login: TestLogin;
  let id = "";
  beforeEach(async () => {
    extension = new TestExtension();
    extension.clock = Date.parse("2026-12-26T12:00:01Z");
    login = new TestLogin(() => extension.clock);
    const { service } = extension;
    await service.setup({ password: PASSWORD });
    await service.setWorkbench({ on: true });
    const spaceId = (await service.view({})).spaces[0]?.id ?? "";
    const reply = await service.addAccount({ account: { ...readSetupLink(login.link), spaceId } });
    id = "added" in reply ? reply.added : "";
  });
  afterEach(() => extension.keeper.lock());

  /** Goes through one case as a tester does, and waits for the right moment if needed. */
  const go = async (name: CaseName): Promise<CaseView> => {
    const { service } = extension;
    await service.codeTest({ id, kind: "open", name });
    const first = (await service.codeTest({ id, kind: "view" })).cases[name];
    // The code is not known before its moment.
    if (first?.code === "") {
      extension.wait(first.from - extension.clock);
    }
    const { code = "", until } =
      (await service.codeTest({ id, kind: "view" })).cases[name] ?? ({} as Partial<CaseView>);
    expect(code).toMatch(/^\d{6}$/);
    if (until) expect(until).toBeGreaterThan(extension.clock);
    await service.codeTest({ id, kind: "used", name });
    extension.wait(2_000);
    const answer: Answer = login.check(code).accepted ? "accepted" : "rejected";
    const run = await service.codeTest({ id, kind: "answer", name, answer, wasInTime: true });
    return run.cases[name] as CaseView;
  };
  const all = async () => {
    // Waiting for a code that starts with 0 can take longer than the vault stays open.
    await extension.service.setAutoLock({ minutes: 60, password: PASSWORD });
    const found: Partial<Record<CaseName, string>> = {};
    for (const name of CASES) {
      const { outcome } = await go(name);
      found[name] = `${outcome?.observed}, ${outcome?.verdict}`;
    }
    return found;
  };

  const CORRECT = {
    "just-expired": "accepted, policy",
    expired: "rejected, expected",
    early: "rejected, policy",
    "far-future": "rejected, expected",
    current: "accepted, expected",
    reused: "rejected, expected",
    "leading-zero": "accepted, expected",
    "last-second": "accepted, expected",
  };

  it("a correct server gives the expected result in every case", async () => {
    expect(await all()).toEqual(CORRECT);
  });

  it.each<[Fault, Partial<typeof CORRECT>]>([
    ["reuse", { reused: "accepted, look" }],
    ["old", { expired: "accepted, look" }],
    ["early", { early: "accepted, policy", "far-future": "accepted, look" }],
    ["zero", { "leading-zero": "rejected, look" }],
  ])("the mistake “%s” is found, and nothing else is blamed", async (fault, different) => {
    login.setOptions({ faults: [fault] });
    expect(await all()).toEqual({ ...CORRECT, ...different });
  });

  it("a code stays the same until the tester asks for another one", async () => {
    const { service } = extension;
    const { code } = await go("early");
    extension.wait(40_000);
    const later = (await service.codeTest({ id, kind: "view" })).cases.early;
    expect(later?.code).toBe(code);
    expect(later?.endsAt).toBeGreaterThan(later?.startsAt ?? 0);
    const again = await service.codeTest({ id, kind: "open", name: "early" });
    expect(again.cases.early?.startsAt).toBeGreaterThan(later?.startsAt ?? 0);
    expect(again.cases.early?.outcome).toBeNull();
  });

  it("an accepted code can be tried again only while it is current", async () => {
    const { service } = extension;
    const reuse = () =>
      service.codeTest({ id, kind: "open", name: "reused" }).then(() => "", errorCode);
    expect(await reuse()).toBe("not-found");
    const { code } = await go("current");
    expect(await reuse()).toBe("");
    expect((await service.codeTest({ id, kind: "view" })).cases.reused?.code).toBe(code);
    extension.wait(PERIOD);
    expect(await reuse()).toBe("not-found");
    expect((await service.codeTest({ id, kind: "view" })).reusableUntil).toBeNull();
  });

  it("is there when the popup opens again, and gone after locking", async () => {
    const { service } = extension;
    await service.codeTest({ id, kind: "open", name: "expired" });
    await service.codeTest({ id, kind: "note", name: "expired", note: " slow answer " });
    expect((await service.view({})).testing).toBe(id);
    expect((await service.codeTest({ id, kind: "view" })).cases.expired?.note).toBe("slow answer");
    await service.lock({});
    await service.unlock({ password: PASSWORD });
    expect((await service.view({})).testing).toBeNull();
    expect(await service.codeTest({ id, kind: "view" })).toMatchObject({ active: null, cases: {} });
  });

  it("a screen that only looks does not keep the vault open", async () => {
    const { service } = extension;
    await service.codeTest({ id, kind: "open", name: "early" });
    for (let minute = 0; minute < 4; minute++) {
      extension.wait(60_000);
      await service.codeTest({ id, kind: "view" });
    }
    extension.wait(60_000);
    expect(await service.codeTest({ id, kind: "view" }).catch(errorCode)).toBe("locked");
  });

  it("gives out no such codes outside Workbench", async () => {
    const { service } = extension;
    await service.setWorkbench({ on: false });
    const opening = service.codeTest({ id, kind: "open", name: "expired" });
    expect(await opening.catch(errorCode)).toBe("invalid");
  });
});

const at = (step: number, seconds: number) => step * PERIOD + seconds * 1000;

it("chooses a code that suits the case and leaves time to send it", () => {
  const steps = (seconds: number, run = newRun()) =>
    CASES.filter((name) => name !== "reused").map((name) => [
      name,
      stepFor(name, run, 30, at(1000, seconds)) - 1000,
    ]);
  const usual = { "just-expired": -1, expired: -2, early: 1, "far-future": 10, current: 0 };
  const zero = { "leading-zero": 0, "last-second": 0 };
  expect(Object.fromEntries(steps(5))).toEqual({ ...usual, ...zero });
  expect(Object.fromEntries(steps(25))).toEqual({
    ...{ "just-expired": 0, expired: -2, early: 2, "far-future": 10, current: 1 },
    ...{ "leading-zero": 1, "last-second": 1 },
  });
  // After an accepted code, only later ones say something about the case.
  const run = { ...newRun(), accepted: { step: 1000, code: "123456" } };
  expect(Object.fromEntries(steps(5, run))).toMatchObject({ "just-expired": 1, expired: 1 });
  expect(windowOf("just-expired", 1001, 30).from).toBe(at(1002, 0));
});

it("says when an answer proves nothing", () => {
  const late = { wasInTime: false, isAfterLater: false };
  expect(judge("reused", "rejected", late)).toMatchObject({ because: "late" });
  expect(judge("reused", "accepted", late)).toMatchObject({ verdict: "look" });
  expect(judge("early", "accepted", late)).toMatchObject({ because: "late" });
  expect(judge("current", "rejected", late)).toMatchObject({ because: "late" });
  expect(judge("expired", "rejected", late)).toMatchObject({ verdict: "expected" });
  const later = { wasInTime: true, isAfterLater: true };
  expect(judge("just-expired", "rejected", later)).toMatchObject({ because: "later-code" });
  expect(judge("current", "skipped", later)).toEqual({ observed: "skipped", verdict: "none" });

  const attempt = { step: 7, code: "111111" };
  const run = { ...newRun(), attempts: { current: attempt }, accepted: { step: 9, code: "9" } };
  expect(answered(run, "current", "accepted", true, 0).accepted?.step).toBe(9);
});
