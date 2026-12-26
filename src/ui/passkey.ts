import { fromBase64, randomBytes, toBase64 } from "../core/bytes";
import type { PasskeyPlace } from "../vault/encryption";
import { text } from "./text.en";

/** A problem that the page can explain. Everything else is a system error. */
export class PasskeyError extends Error {
  override name = "PasskeyError";
  /** `not-done`: cancelled, or no answer. `no-secret`: the place chosen can't open a vault. */
  readonly problem: "not-done" | "no-secret";
  constructor(problem: "not-done" | "no-secret") {
    super(problem);
    this.problem = problem;
  }
}

export interface PasskeySystem {
  /** What the system calls it. */
  name: string;
  isBeta: boolean;
}

/** What this computer offers, or null. Only systems for which the feature is meant count. */
export async function passkeySystem(): Promise<PasskeySystem | null> {
  // Chrome has this, but TypeScript's list of browser functions does not.
  const { userAgentData } = navigator as Navigator & { userAgentData?: { platform: string } };
  const system = {
    macOS: { name: text.passkey.touchId, isBeta: false },
    Windows: { name: text.passkey.windowsHello, isBeta: true },
  }[userAgentData?.platform ?? ""];
  if (!system) return null;
  const isReady = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  return isReady ? system : null;
}

/** Shown on the button. A passkey that was set up works even if its system has no name here. */
export const passkeyName = async () => (await passkeySystem())?.name ?? text.passkey.other;

const TIMEOUT = 120_000;

/**
 * Makes a passkey and then uses it, to be sure that it can open the vault later. The place
 * chosen by the user may have no secrets to give, and some say so only when asked.
 */
export async function makePasskey(): Promise<PasskeyPlace & { secret: string }> {
  const question = randomBytes(32);
  const made = await answered(
    navigator.credentials.create({
      publicKey: {
        challenge: randomBytes(32),
        rp: { name: text.appName },
        user: {
          id: randomBytes(16),
          name: text.passkey.accountName,
          displayName: text.passkey.accountName,
        },
        pubKeyCredParams: [
          { type: "public-key", alg: -7 },
          { type: "public-key", alg: -257 },
        ],
        authenticatorSelection: {
          authenticatorAttachment: "platform",
          residentKey: "required",
          userVerification: "required",
        },
        extensions: { prf: { eval: { first: question } } },
        timeout: TIMEOUT,
      },
    }),
  );
  const place = {
    credentialId: toBase64(new Uint8Array(made.rawId)),
    question: toBase64(question),
  };
  const secret = await askPasskey(place);
  // Some places answer already when the passkey is made. Others are asked a second time.
  const other = secretOf(made) ?? (await askPasskey(place));
  if (other !== secret) throw new PasskeyError("no-secret");
  return { ...place, secret };
}

/** Shows the system's prompt and returns the secret, in base64. */
export async function askPasskey({ credentialId, question }: PasskeyPlace): Promise<string> {
  const used = await answered(
    navigator.credentials.get({
      publicKey: {
        challenge: randomBytes(32),
        allowCredentials: [
          { type: "public-key", id: fromBase64(credentialId), transports: ["internal"] },
        ],
        userVerification: "required",
        extensions: { prf: { eval: { first: fromBase64(question) } } },
        timeout: TIMEOUT,
      },
    }),
  );
  const { authenticatorData } = used.response as AuthenticatorAssertionResponse;
  // The system must have checked the person, not only that someone is there.
  const isVerified = ((new Uint8Array(authenticatorData)[32] ?? 0) & 4) !== 0;
  const secret = secretOf(used);
  if (!isVerified || !secret) throw new PasskeyError("no-secret");
  return secret;
}

function secretOf(credential: PublicKeyCredential): string | undefined {
  const first = credential.getClientExtensionResults().prf?.results?.first;
  if (!(first instanceof ArrayBuffer) || first.byteLength !== 32) return undefined;
  return toBase64(new Uint8Array(first));
}

async function answered(prompt: Promise<Credential | null>): Promise<PublicKeyCredential> {
  try {
    const credential = await prompt;
    if (credential instanceof PublicKeyCredential) return credential;
  } catch (error) {
    // The browser gives the same answer for “cancelled”, “too late” and “no such passkey”.
    if (!(error instanceof DOMException && error.name === "NotAllowedError")) throw error;
  }
  throw new PasskeyError("not-done");
}
