import { expect, test } from "vitest";
import { randomBytes } from "../../src/core/bytes";
import {
  newRecoveryKey,
  RECOVERY_KEY_BYTES,
  readRecoveryKey,
  writeRecoveryKey,
} from "../../src/core/recovery-key";

test("a key is written in groups and read back exactly", async () => {
  for (let count = 0; count < 200; count++) {
    const key = randomBytes(RECOVERY_KEY_BYTES);
    const text = await writeRecoveryKey(key);
    expect(text).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){8}[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(await readRecoveryKey(text)).toEqual(key);
  }
  expect(await newRecoveryKey()).not.toBe(await newRecoveryKey());
});

test("the written form never changes, because it is on paper", async () => {
  const key = Uint8Array.from({ length: RECOVERY_KEY_BYTES }, (_, index) => index * 13);
  expect(await writeRecoveryKey(key)).toMatchInlineSnapshot(
    `"006H-M9SM-8575-PT3N-GA7S-SADP-RF8D-VTQQ-RHEF"`,
  );
});

test("small letters, spaces, other dashes and look-alike letters are accepted", async () => {
  const key = new Uint8Array(RECOVERY_KEY_BYTES).fill(0b00001000);
  const text = await writeRecoveryKey(key);
  expect(text).toContain("1");
  expect(text).toContain("0");
  for (const typed of [
    text.toLowerCase(),
    ` ${text.replaceAll("-", "  ")}\n`,
    text.replaceAll("-", "\u2013"),
    text.replaceAll("0", "o").replaceAll("1", "l"),
    text.replaceAll("1", "I"),
  ]) {
    expect(await readRecoveryKey(typed)).toEqual(key);
  }
});

test("a typing mistake is noticed", async () => {
  const text = await newRecoveryKey();
  const swapped = (character: string) => (character === "7" ? "8" : "7");
  for (let index = 0; index < text.length; index++) {
    if (text[index] === "-") continue;
    const wrong = text.slice(0, index) + swapped(text[index] as string) + text.slice(index + 1);
    expect(await readRecoveryKey(wrong)).toBeUndefined();
  }
  for (const wrong of ["", text.slice(1), `${text}7`, text.replace(/^./, "U")]) {
    expect(await readRecoveryKey(wrong)).toBeUndefined();
  }
});
