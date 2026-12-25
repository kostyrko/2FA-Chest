import { describe, expect, test } from "vitest";
import { utf8 } from "../../src/core/bytes";
import { hotp, nextCodeAt, type OtpDigits, timeStep, totp } from "../../src/core/otp";

const digits20 = "12345678901234567890";
const secret = utf8(digits20);

test("counter codes match every value published in RFC 4226", async () => {
  const codes = await Promise.all(
    Array.from({ length: 10 }, (_, counter) => hotp({ secret, hash: "SHA-1", digits: 6 }, counter)),
  );
  expect(codes).toEqual(
    "755224 287082 359152 969429 338314 254676 287922 162583 399871 520489".split(" "),
  );
});

describe("time codes match every value published in RFC 6238", () => {
  // The secret has the length of each hash, as RFC 6238's reference code does it.
  const sized = (length: number) => utf8(digits20.repeat(4).slice(0, length));
  const settings = {
    "SHA-1": sized(20),
    "SHA-256": sized(32),
    "SHA-512": sized(64),
  } as const;
  test.each([
    [59, "94287082", "46119246", "90693936"],
    [1111111109, "07081804", "68084774", "25091201"],
    [1111111111, "14050471", "67062674", "99943326"],
    [1234567890, "89005924", "91819424", "93441116"],
    [2000000000, "69279037", "90698825", "38618901"],
    [20000000000, "65353130", "77737706", "47863826"],
  ])("at %i seconds", async (seconds, sha1, sha256, sha512) => {
    const code = (hash: keyof typeof settings) =>
      totp({ secret: settings[hash], hash, digits: 8, periodSeconds: 30 }, seconds * 1000);
    expect([await code("SHA-1"), await code("SHA-256"), await code("SHA-512")]).toEqual([
      sha1,
      sha256,
      sha512,
    ]);
  });
});

test("the code changes exactly when its period ends", () => {
  expect(timeStep(30, 29_999)).toBe(0);
  expect(timeStep(30, 30_000)).toBe(1);
  expect(nextCodeAt(30, 30_000)).toBe(60_000);
  expect(nextCodeAt(45, 44_999)).toBe(45_000);
});

test("settings that cannot give a correct code are refused", async () => {
  const good = { secret, hash: "SHA-1", digits: 6 } as const;
  await expect(hotp({ ...good, secret: utf8("") }, 0)).rejects.toThrow(RangeError);
  await expect(hotp({ ...good, digits: 5 as OtpDigits }, 0)).rejects.toThrow(RangeError);
  await expect(hotp(good, -1)).rejects.toThrow(RangeError);
  await expect(hotp(good, 2 ** 53)).rejects.toThrow(RangeError);
  for (const period of [0, -30, 1.5, Number.NaN]) {
    expect(() => timeStep(period, 0)).toThrow(RangeError);
  }
});
