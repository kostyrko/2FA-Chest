import { afterEach, expect, test, vi } from "vitest";
import { suggestPassphrase } from "../../src/setup/passphrase";
import { judgePassword } from "../../src/setup/strength";
import words from "../../src/setup/words.json";

afterEach(() => vi.restoreAllMocks());

test("suggested passphrases have six words from the full list and pass the strength check", () => {
  expect(new Set(words).size).toBe(7776);
  for (let round = 0; round < 50; round++) {
    // A few words of the list hold a hyphen themselves, such as "t-shirt".
    const passphrase = suggestPassphrase();
    expect(passphrase.split("-").length).toBeGreaterThanOrEqual(6);
    expect(judgePassword(passphrase), passphrase).toBe("good");
  }
});

test("random numbers that would favour some words are thrown away", () => {
  const values = [2 ** 32 - 1, 7776 + 2];
  vi.spyOn(crypto, "getRandomValues").mockImplementation((array) => {
    (array as unknown as Uint32Array)[0] = values.shift() ?? 0;
    return array;
  });
  expect(suggestPassphrase(1)).toBe(words[2]);
});

test("passwords that are short or easy to guess are refused", () => {
  expect(judgePassword("k9$Lq!x2Zp#")).toBe("too-short");
  for (const easy of ["passwordpassword", "aaaaaaaaaaaaaaaa", "qwertyuiop12", "January 2026!!"]) {
    expect(judgePassword(easy), easy).toBe("too-easy");
  }
  expect(judgePassword("wobbly kettle under purple tax")).toBe("good");
});
