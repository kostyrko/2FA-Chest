import { toBase64, utf8 } from "../../src/core/bytes";

/** What Google Authenticator says about an account. The numbers are those of its format. */
export interface Exported {
  secret: string;
  name: string;
  issuer?: string;
  algorithm?: number;
  digits?: number;
  type?: number;
  counter?: number;
}

const varint = (value: number | bigint): number[] => {
  // Negative numbers are written as if they had 64 bits.
  let rest = BigInt.asUintN(64, BigInt(value));
  const bytes = [];
  while (rest > 0x7fn) {
    bytes.push(Number(rest & 0x7fn) | 0x80);
    rest >>= 7n;
  }
  return [...bytes, Number(rest)];
};
const number = (id: number, value: number | undefined) =>
  value === undefined ? [] : [...varint(id * 8), ...varint(value)];
const bytes = (id: number, value: Uint8Array) => [
  ...varint(id * 8 + 2),
  ...varint(value.length),
  ...value,
];

/** Writes the content of an export QR code. */
export function exportLink(
  accounts: Exported[],
  { size = 1, index = 0, batch = -1234567 } = {},
): string {
  const data = accounts.flatMap((account) => {
    const { secret, name, issuer = "", algorithm = 1, digits = 1, type = 2, counter } = account;
    return bytes(
      1,
      new Uint8Array([
        ...bytes(1, utf8(secret)),
        ...bytes(2, utf8(name)),
        ...bytes(3, utf8(issuer)),
        ...[number(4, algorithm), number(5, digits), number(6, type), number(7, counter)].flat(),
      ]),
    );
  });
  const rest = [number(2, 1), number(3, size), number(4, index), number(5, batch)].flat();
  const encoded = encodeURIComponent(toBase64(new Uint8Array([...data, ...rest])));
  return `otpauth-migration://offline?data=${encoded}`;
}
