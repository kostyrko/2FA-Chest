import { CommandError, errorCode } from "./errors";
import type { Handlers, KeeperCommands, PageCommands, Reply, ReplyOf, RequestOf } from "./messages";

const OWN_ORIGIN = new URL(chrome.runtime.getURL("")).origin;

/**
 * True only for this extension's own pages and service worker. Chrome fills in the sender.
 * A script inside a website has the extension's ID too, but the website's address.
 */
export function isOwnContext(sender: chrome.runtime.MessageSender): boolean {
  if (sender.id !== chrome.runtime.id || !sender.url) return false;
  // Chrome leaves this out for the service worker.
  if (sender.origin !== undefined && sender.origin !== OWN_ORIGIN) return false;
  return new URL(sender.url).origin === OWN_ORIGIN;
}

/** Answers the messages addressed to this part, and ignores all others. */
export function answer<Commands>(to: "background" | "keeper", handlers: Handlers<Commands>): void {
  chrome.runtime.onMessage.addListener((message: unknown, sender, respond) => {
    if (typeof message !== "object" || message === null || !isOwnContext(sender)) return;
    const { to: addressee, command, request } = message as Record<string, unknown>;
    if (addressee !== to || typeof command !== "string" || !Object.hasOwn(handlers, command)) {
      return;
    }
    const handle = handlers[command as keyof Commands] as (request: unknown) => Promise<unknown>;
    handle(request).then(
      (value) => respond({ ok: true, value } satisfies Reply<unknown>),
      (error) => respond({ ok: false, error: errorCode(error) } satisfies Reply<unknown>),
    );
    return true;
  });
}

async function send<T>(message: object): Promise<T> {
  const reply = (await chrome.runtime.sendMessage(message)) as Reply<T> | undefined;
  if (!reply) throw new CommandError("failed");
  if (!reply.ok) throw new CommandError(reply.error);
  return reply.value;
}

export const askBackground = <Name extends keyof PageCommands>(
  command: Name,
  request: RequestOf<PageCommands, Name>,
): Promise<ReplyOf<PageCommands, Name>> => send({ to: "background", command, request });

export const askKeeper = <Name extends keyof KeeperCommands>(
  command: Name,
  request: RequestOf<KeeperCommands, Name>,
): Promise<ReplyOf<KeeperCommands, Name>> => send({ to: "keeper", command, request });
