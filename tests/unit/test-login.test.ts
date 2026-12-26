import { expect, test } from "vitest";
import { fromBase64, utf8 } from "../../src/core/bytes";
import { totp } from "../../src/core/otp";
import { explainCodes } from "../../src/core/rejected-code";
import { readSetupLink } from "../../src/core/setup-link";
import { FAULTS, type Fault, TestLogin } from "../../test-login/server.mjs";

let now = 0;
const start = (faults: Fault[] = [], options = {}) => {
  now = Date.UTC(2026, 11, 26, 19, 0, 10);
  const login = new TestLogin(() => now);
  login.setOptions({ faults, ...options });
  /** The code that 2FA Chest shows this many steps from now, after reading the QR code. */
  const code = (steps = 0) => {
    const { secret, periodSeconds = 0, hash, digits } = readSetupLink(login.link);
    const settings = { secret: fromBase64(secret), hash, digits, periodSeconds };
    return totp(settings, now + steps * periodSeconds * 1000);
  };
  return { login, code };
};

/** What the server says to each kind of code, each on a fresh server. */
async function answers(faults: Fault[]) {
  const ask = async (steps: number) => {
    const { login, code } = start(faults);
    return login.check(await code(steps)).accepted;
  };
  const { login, code } = start(faults);
  login.check(await code());
  const reused = login.check(await code()).accepted;
  const found = {
    ...{ current: await ask(0), lastOne: await ask(-1), old: await ask(-4) },
    ...{ next: await ask(1), early: await ask(6), reused },
  };
  // This one moves the time on, so it comes last.
  const zero = start(faults);
  while (!(await zero.code()).startsWith("0")) now += 30_000;
  const leadingZero = zero.login.check(await zero.code()).accepted;
  return { ...found, leadingZero };
}

const CORRECT = {
  ...{ current: true, lastOne: true, old: false, next: false, early: false },
  ...{ reused: false, leadingZero: true },
};

test("a correct server accepts each code once, at its time or one step late", async () => {
  expect(await answers([])).toEqual(CORRECT);
  const { login, code } = start();
  const before = await code(-1);
  expect(login.check(await code()).accepted).toBe(true);
  // Not only this code is used up, but also those from before.
  expect(login.check(before)).toMatchObject({ accepted: false });
  for (const wrong of ["", "12345", "1234567", "abcdef", "<b>"]) {
    expect(login.check(wrong).accepted, wrong).toBe(false);
  }
});

test("each mistake can be switched on alone and shows only in its own case", async () => {
  expect(await answers(["reuse"])).toEqual({ ...CORRECT, reused: true });
  expect(await answers(["old"])).toEqual({ ...CORRECT, old: true });
  expect(await answers(["early"])).toEqual({ ...CORRECT, next: true, early: true });
  expect(await answers(["zero"])).toMatchObject({ leadingZero: false, old: false, reused: false });
  for (const fault of ["hash", "text", "slow"] as const) {
    expect(await answers([fault]), fault).toMatchObject({ current: false, leadingZero: false });
  }
  expect(Object.keys(FAULTS)).toHaveLength(7);
});

test("every hash, length and period works with what the QR code says", async () => {
  for (const hash of ["SHA-1", "SHA-256", "SHA-512"] as const) {
    for (const digits of [6, 7, 8] as const) {
      for (const periodSeconds of [15, 30, 60, 90]) {
        const { login, code } = start([], { hash, digits, periodSeconds });
        expect(login.check(await code()).accepted).toBe(true);
      }
    }
  }
});

test("the rejected-code helper finds the mistakes that make this server refuse every code", async () => {
  const wanted = {
    hash: { changes: { hash: "SHA-256" }, readsAsText: false },
    text: { changes: {}, readsAsText: true },
  };
  for (const fault of ["hash", "text"] as const) {
    const { login } = start([fault]);
    const { secret, ...settings } = readSetupLink(login.link);
    const account = {
      ...{ ...settings, secret, id: "1", spaceId: "a", sites: [], pinned: false, order: 1 },
      createdAt: "2026-12-26T19:00:00.000Z",
    };
    // Another app that gets it right, as a phone would.
    const right = {
      secret: fault === "text" ? utf8(login.secret) : fromBase64(secret),
      hash: fault === "hash" ? ("SHA-256" as const) : ("SHA-1" as const),
      ...{ digits: 6 as const, periodSeconds: 30 },
    };
    const codes = [];
    for (let index = 0; index < 2; index++) {
      const code = await totp(right, now);
      expect(login.workingCode).toBe(code);
      expect(login.check(code).accepted).toBe(true);
      codes.push({ code, at: now });
      now += 30_000;
    }
    expect(await explainCodes(account, codes)).toMatchObject({ isSure: true, ...wanted[fault] });
  }
});
