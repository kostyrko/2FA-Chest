import { encodeQR } from "qr";
import { expect, test } from "vitest";
import { toBase64, utf8 } from "../../src/core/bytes";
import { readCode, readExport } from "../../src/core/google-export";
import { LinkError } from "../../src/core/setup-link";
import { findCodes } from "../../src/qr/find-codes";
import { exportLink } from "../support/export";

const SECRET = "12345678901234567890";
const secret = toBase64(utf8(SECRET));

/** Written by the `protobuf` library of Python from the published description of the format. */
const FOREIGN =
  "otpauth-migration://offline?data=CjEKFDEyMzQ1Njc4OTAxMjM0NTY3ODkwEgpFeGFtcGxlOm1lGgdFeGFtcGxlIAEoATACEAEYASjV5t7PBQ%3D%3D";

test("reads what another program wrote", () => {
  expect(readExport(FOREIGN)).toMatchObject({
    ...{ index: 0, size: 1, refused: [] },
    accounts: [
      {
        ...{ type: "totp", issuer: "Example", name: "me", secret },
        ...{ hash: "SHA-1", digits: 6, periodSeconds: 30 },
      },
    ],
  });
});

test("reads every kind of account, and names those that we don't support", () => {
  const { accounts, refused } = readExport(
    exportLink([
      { secret: SECRET, name: "Zoë 日本", issuer: "Bank" },
      { secret: SECRET, name: "Post:me", algorithm: 2, digits: 2 },
      { secret: SECRET, name: "a:b", issuer: "Other", algorithm: 3 },
      { secret: SECRET, name: "counted", type: 1, counter: 7 },
      { secret: SECRET, name: "usual", algorithm: 0, digits: 0 },
      { secret: SECRET, name: "old hash", algorithm: 4 },
      { secret: SECRET, name: "no type", type: 0 },
      { secret: SECRET, name: "new length", digits: 3 },
      { secret: "", name: "empty" },
    ]),
  );
  expect(accounts).toMatchObject([
    { issuer: "Bank", name: "Zoë 日本", hash: "SHA-1", digits: 6 },
    { issuer: "Post", name: "me", hash: "SHA-256", digits: 8 },
    { issuer: "Other", name: "a:b", hash: "SHA-512" },
    { name: "counted", type: "hotp", counter: 7 },
    { name: "usual", hash: "SHA-1", digits: 6 },
  ]);
  expect(accounts[3]).not.toHaveProperty("periodSeconds");
  expect(refused.map(({ name, problem }) => [name, problem])).toEqual([
    ["old hash", "hash"],
    ["no type", "type"],
    ["new length", "digits"],
    ["empty", "secret"],
  ]);
});

test("knows the parts of one export", () => {
  const link = exportLink([{ secret: SECRET, name: "a" }], { size: 3, index: 2, batch: -5 });
  expect(readExport(link)).toMatchObject({ size: 3, index: 2, batch: String(2n ** 64n - 5n) });
  // Some apps don't escape the "+", or use the other alphabet of base64.
  const data = new URL(link).searchParams.get("data") ?? "";
  expect(readExport(`otpauth-migration://offline?data=${data}`).size).toBe(3);
  const other = data.replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
  expect(readExport(`otpauth-migration://offline?data=${other}`).size).toBe(3);
  expect(readCode(`otpauth://totp/me?secret=GEZDGNBV`)).toHaveProperty("account");
});

test("a damaged export is refused as a whole, wherever it was cut", () => {
  const data = new URL(FOREIGN).searchParams.get("data") ?? "";
  const bytes = Uint8Array.from(atob(data), (character) => character.charCodeAt(0));
  // The first field is the account itself.
  for (let length = 0; length < 51; length++) {
    const link = `otpauth-migration://offline?data=${encodeURIComponent(toBase64(bytes.slice(0, length)))}`;
    expect(() => readExport(link), `${length} bytes`).toThrow(LinkError);
  }
  for (const link of [
    "otpauth-migration://offline",
    "otpauth-migration://offline?data=%%%",
    "otpauth-migration://offline?data=////",
    exportLink([], {}),
    exportLink([{ secret: SECRET, name: "a" }], { size: 2, index: 2 }),
    exportLink([{ secret: SECRET, name: "a" }], { size: 100_000 }),
  ]) {
    expect(() => readExport(link), link).toThrow(LinkError);
  }
});

test("a full QR code with ten accounts can be read from a picture", () => {
  const accounts = Array.from({ length: 10 }, (_, index) => ({
    ...{ secret: `${SECRET}${index}`, issuer: `Company number ${index}` },
    name: `someone.with.a.long.name${index}@example.org`,
  }));
  const link = exportLink(accounts);
  const rows = encodeQR(link, "raw", { border: 4, ecc: "low" });
  const size = 5;
  const width = rows.length * size;
  const data = new Uint8ClampedArray(width * width * 4).fill(255);
  for (let at = 0; at < width * width; at++) {
    const isDark = rows[Math.floor(at / width / size)]?.[Math.floor((at % width) / size)];
    if (isDark) data.set([0, 0, 0], at * 4);
  }
  expect(findCodes({ width, height: width, data })).toEqual([link]);
  expect(readExport(link).accounts).toHaveLength(10);
});
