import type { Server } from "node:http";

export type Fault = "reuse" | "old" | "early" | "zero" | "hash" | "text" | "slow";
export const FAULTS: Record<Fault, string>;

export interface Options {
  hash: "SHA-1" | "SHA-256" | "SHA-512";
  digits: 6 | 7 | 8;
  periodSeconds: number;
  boxes: boolean;
  faults: Fault[];
}

export class TestLogin {
  constructor(now?: () => number);
  readonly secret: string;
  readonly link: string;
  readonly workingCode: string;
  options: Options;
  renewSecret(): void;
  setOptions(options: Partial<Options>): void;
  check(code: string): { accepted: boolean; reason: string };
}

export function serveTestLogin(login?: TestLogin): Server;
