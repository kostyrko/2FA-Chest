import { expect, test } from "vitest";
import type { Account } from "../../src/core/account";
import { encodeBase32 } from "../../src/core/base32";
import { fromBase64, randomBytes, toBase64, utf8 } from "../../src/core/bytes";
import { totp } from "../../src/core/otp";
import { asExplained, explainCodes } from "../../src/core/rejected-code";
import { newAccount } from "../support/vault";

const NOW = Date.UTC(2026, 11, 26, 19, 0, 7);
const account: Account = {
  ...newAccount("a"),
  ...{ id: "1", sites: [], pinned: false, order: 1, createdAt: "2026-12-26T19:00:00.000Z" },
  ...{ hash: "SHA-1", digits: 6, periodSeconds: 30 },
};

/** Two codes in a row, as the site makes them. `clock` is how far its clock is ahead. */
async function codesOf(site: Partial<Account>, { clock = 0, secret = account.secret } = {}) {
  const { hash, digits, periodSeconds = 30 } = { ...account, ...site };
  const settings = { secret: fromBase64(secret), hash, digits, periodSeconds };
  const times = [NOW, NOW + periodSeconds * 1000 + 3000];
  return Promise.all(
    times.map(async (at) => ({ at, code: await totp(settings, at + clock * 1000) })),
  );
}

test("every wrong setting is found, alone and together, and the fix gives the same codes", async () => {
  for (const hash of ["SHA-1", "SHA-256", "SHA-512"] as const) {
    for (const digits of [6, 7, 8] as const) {
      for (const periodSeconds of [15, 30, 60, 90]) {
        const site = { hash, digits, periodSeconds };
        const codes = await codesOf(site);
        const explanation = await explainCodes(account, codes);
        if (hash === "SHA-1" && digits === 6 && periodSeconds === 30) {
          expect(explanation).toEqual({ kind: "right" });
          continue;
        }
        expect(explanation).toMatchObject({ kind: "differs", isSure: true, clockSeconds: 0 });
        expect(asExplained(account, explanation)).toEqual({ ...account, ...site });
      }
    }
  }
});

test("one code says only what it could be, and changes nothing", async () => {
  const [first] = await codesOf({ hash: "SHA-256" });
  if (!first) throw new Error("No code");
  const explanation = await explainCodes(account, [first]);
  expect(explanation).toMatchObject({ isSure: false, changes: { hash: "SHA-256" } });
  expect(asExplained(account, explanation)).toBeUndefined();
});

test("a wrong clock is measured, and is not a reason to change the account", async () => {
  for (const clock of [90, -90, 300, -595]) {
    const explanation = await explainCodes(account, await codesOf({}, { clock }));
    if (explanation.kind !== "differs") throw new Error(explanation.kind);
    expect(Math.abs(explanation.clockSeconds - clock)).toBeLessThanOrEqual(15);
    expect(explanation).toMatchObject({ changes: {}, readsAsText: false });
    expect(asExplained(account, explanation)).toBeUndefined();
  }
  // A code from just before or after is normal.
  expect(await explainCodes(account, await codesOf({}, { clock: 20 }))).toEqual({ kind: "right" });
  expect(await explainCodes(account, await codesOf({}, { clock: 3000 }))).toEqual({
    kind: "nothing",
  });
});

test("a site that uses the letters of the secret is found", async () => {
  const secret = toBase64(utf8(encodeBase32(fromBase64(account.secret))));
  const codes = await codesOf({ hash: "SHA-512" }, { secret });
  const explanation = await explainCodes(account, codes);
  expect(explanation).toMatchObject({ readsAsText: true, changes: { hash: "SHA-512" } });
  expect(asExplained(account, explanation)).toEqual({ ...account, hash: "SHA-512", secret });
});

test("other secrets, mistyped codes and codes in the wrong order are not explained away", async () => {
  let explained = 0;
  for (let index = 0; index < 40; index++) {
    const codes = await codesOf({}, { secret: toBase64(randomBytes(20)) });
    const { kind } = await explainCodes(account, codes);
    if (kind === "differs" || kind === "right") explained++;
  }
  expect(explained).toBe(0);
  const [first, second] = await codesOf({ hash: "SHA-256" });
  if (!first || !second) throw new Error("No codes");
  const mistyped = { ...second, code: second.code.replace(/.$/, (last) => `${9 - Number(last)}`) };
  expect((await explainCodes(account, [first, mistyped])).kind).toBe("disagree");
  const swapped = [
    { ...first, code: second.code },
    { ...second, code: first.code },
  ];
  expect((await explainCodes(account, swapped)).kind).toBe("disagree");
});
