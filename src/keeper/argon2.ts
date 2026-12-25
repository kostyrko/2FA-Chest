import type { Bytes } from "../core/bytes";
import type { Argon2id } from "../vault/encryption";
import type { Argon2Job } from "./argon2-worker";

/** Each run gets its own worker. Ending it afterwards drops its copy of the password. */
export const argon2idInWorker: Argon2id = (password, salt, cost, length) => {
  const worker = new Worker(new URL("./argon2-worker.ts", import.meta.url), { type: "module" });
  return new Promise<Bytes>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<Bytes>) => resolve(data);
    worker.onerror = () => reject(new Error("The password step failed"));
    worker.postMessage({ password, salt, cost, length } satisfies Argon2Job);
  }).finally(() => worker.terminate());
};
