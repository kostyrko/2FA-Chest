import { argon2id } from "@noble/hashes/argon2.js";

self.onmessage = (message: MessageEvent<string>) => {
  const started = performance.now();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const bytes = argon2id(message.data, salt, { m: 65536, t: 3, p: 1, dkLen: 32 });
  self.postMessage({ bytes, milliseconds: Math.round(performance.now() - started) });
};
