import { expect, test } from "vitest";
import { decodeBase32, encodeBase32 } from "../../src/core/base32";
import { toBase64, utf8 } from "../../src/core/bytes";
import { LinkError, makeSetupLink, readPasted, readSetupLink } from "../../src/core/setup-link";

test("base32 matches every value published in RFC 4648", () => {
  for (const [text, encoded] of [
    ["f", "MY======"],
    ["fo", "MZXQ===="],
    ["foo", "MZXW6==="],
    ["foob", "MZXW6YQ="],
    ["fooba", "MZXW6YTB"],
    ["foobar", "MZXW6YTBOI======"],
  ] as const) {
    expect(decodeBase32(encoded)).toEqual(utf8(text));
    expect(encodeBase32(utf8(text))).toBe(encoded.replaceAll("=", ""));
    expect(decodeBase32(encoded.replaceAll("=", "").toLowerCase())).toEqual(utf8(text));
  }
  expect(decodeBase32(" mzxw 6ytb-oi ")).toEqual(utf8("foobar"));
});

test("a secret with a wrong character or a missing part is refused", () => {
  for (const wrong of [
    "",
    "  ",
    "====",
    "MZXW0",
    "MZXW1",
    "MZXW8",
    "MZXWé",
    "M=ZXW6",
    "M",
    "MZX",
  ]) {
    expect(decodeBase32(wrong), wrong).toBeUndefined();
  }
});

const SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
const secret = toBase64(utf8("12345678901234567890"));

test("setup links are read, and missing settings get the usual values", () => {
  expect(readSetupLink(` otpauth://totp/Example:mikolaj%40example.org?secret=${SECRET} `)).toEqual({
    type: "totp",
    issuer: "Example",
    name: "mikolaj@example.org",
    secret,
    hash: "SHA-1",
    digits: 6,
    periodSeconds: 30,
  });
  expect(
    readSetupLink(
      `otpauth://totp/Old%20name%3A%20a?issuer=New+name&secret=${SECRET}&algorithm=sha256&digits=8&period=60`,
    ),
  ).toMatchObject({
    issuer: "New name",
    name: "a",
    hash: "SHA-256",
    digits: 8,
    periodSeconds: 60,
  });
  expect(readSetupLink(`otpauth://totp/just-a-name?secret=${SECRET}`)).toMatchObject({
    issuer: "",
    name: "just-a-name",
  });
  expect(readSetupLink(`otpauth://totp/100%?secret=${SECRET}`)).toMatchObject({ name: "100%" });
});

test("what was pasted is recognised, or the message says what it is", () => {
  for (const pasted of [SECRET, ` ${SECRET.toLowerCase()}\n`, `Secret: ${SECRET}`]) {
    const read = readPasted(pasted);
    expect("secret" in read && decodeBase32(read.secret), pasted).toEqual(decodeBase32(SECRET));
  }
  expect(readPasted(` OTPAUTH://totp/a?secret=${SECRET}`)).toMatchObject({
    account: { name: "a", secret },
  });
  for (const [pasted, problem] of [
    ["https://example.org/setup/", "web-address"],
    ["www.example.org", "web-address"],
    ["example.org/setup", "web-address"],
    ["localhost.example:3000", "web-address"],
    ["otpauth-migration://offline?data=abc", "export"],
    ["otpauth://totp/a", "secret"],
    ["", "unknown"],
    ["123456", "unknown"],
    ["Secret:", "unknown"],
    ["my secret!", "unknown"],
  ] as const) {
    let caught: unknown;
    try {
      readPasted(pasted);
    } catch (error) {
      caught = error;
    }
    expect(caught, pasted).toMatchObject({ problem });
  }
});

test("a link that we make reads back as the same account", () => {
  const usual = { secret, hash: "SHA-1", digits: 6 } as const;
  for (const account of [
    { ...usual, type: "totp", issuer: "Zażółć & Co", name: "a b@example.org", periodSeconds: 30 },
    { ...usual, type: "totp", issuer: "", name: "50% + 1", periodSeconds: 60, hash: "SHA-512" },
    { ...usual, type: "totp", issuer: "A: B", name: "c:d", periodSeconds: 1, digits: 7 },
    { ...usual, type: "hotp", issuer: "Bank", name: "", counter: 12, digits: 8 },
  ] as const) {
    const read = readSetupLink(makeSetupLink(account));
    // A colon in the issuer cannot be told apart in the label, so only its setting counts.
    expect({ ...read, name: read.name.split(":").at(-1) }).toEqual({
      ...account,
      name: account.name.split(":").at(-1),
    });
  }
  expect(makeSetupLink(readSetupLink(`otpauth://totp/A:b?secret=${SECRET}`))).toBe(
    `otpauth://totp/A:b?secret=${SECRET}&issuer=A&algorithm=SHA1&digits=6&period=30`,
  );
});

test("a link for counter-based codes keeps its counter and has no period", () => {
  const link = `otpauth://hotp/Bank:a?secret=${SECRET}&counter=7&period=30`;
  const settings = { issuer: "Bank", name: "a", secret, hash: "SHA-1", digits: 6 };
  expect(readSetupLink(link)).toEqual({ type: "hotp", ...settings, counter: 7 });
});

test("a setting that is given but unknown is never replaced by a guess", () => {
  const good = `otpauth://totp/a?secret=${SECRET}`;
  for (const [link, problem, value] of [
    ["", "unknown", ""],
    ["https://example.org", "unknown", ""],
    [`otpauth://yaotp/a?secret=${SECRET}`, "type", "yaotp"],
    [`otpauth://hotp/a?secret=${SECRET}&counter=-1`, "counter", "-1"],
    [`otpauth://hotp/a?secret=${SECRET}&counter=`, "counter", ""],
    ["otpauth://totp/a", "secret", ""],
    ["otpauth://totp/a?secret=189", "secret", ""],
    [`${good}&algorithm=MD5`, "hash", "MD5"],
    [`${good}&algorithm=`, "hash", ""],
    [`${good}&digits=5`, "digits", "5"],
    [`${good}&digits=six`, "digits", "six"],
    [`${good}&period=0`, "period", "0"],
    [`${good}&period=1.5`, "period", "1.5"],
    [`${good}&period=-30`, "period", "-30"],
    [`${good}&secret=${SECRET.slice(8)}`, "other", "secret"],
    [`${good}&encoder=steam`, "other", "encoder"],
  ] as const) {
    let caught: unknown;
    try {
      readSetupLink(link);
    } catch (error) {
      caught = error;
    }
    expect(caught, link).toBeInstanceOf(LinkError);
    expect(caught, link).toMatchObject({ problem, value });
  }
});
