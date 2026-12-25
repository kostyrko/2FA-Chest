import { argon2id } from "@noble/hashes/argon2.js";
import type { Bytes } from "../core/bytes";
import type { PasswordCost } from "../vault/encryption";

export interface Argon2Job {
  password: Bytes;
  salt: Bytes;
  cost: PasswordCost;
  length: number;
}

addEventListener("message", ({ data }: MessageEvent<Argon2Job>) => {
  const { password, salt, cost, length } = data;
  const { memoryKiB: m, passes: t, lanes: p } = cost;
  postMessage(new Uint8Array(argon2id(password, salt, { m, t, p, dkLen: length })));
});
