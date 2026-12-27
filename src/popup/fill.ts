import { codeField, type FieldAnswer } from "../fill/code-field";
import type { OpenPage } from "./open-page";

export type FillResult =
  | { kind: "filled" | "no-field" | "not-kept" | "moved" | "closed" }
  /** The field may be in a part of the page that belongs to another address. */
  | { kind: "other-frame"; address: string };

/**
 * Puts a code into the open page. It looks first, and then fills exactly the document in which
 * the field was found, so a code never reaches a page that has taken its place.
 */
export async function fillCode({ tabId, origin }: OpenPage, code: string): Promise<FillResult> {
  const run = async (target: chrome.scripting.InjectionTarget, given: string | null) =>
    (await chrome.scripting.executeScript({
      target,
      func: codeField,
      args: [origin, code.length, given],
    })) as { frameId: number; documentId: string; result?: FieldAnswer | null }[];
  let answers: Awaited<ReturnType<typeof run>>;
  try {
    // Chrome leaves out the frames that belong to other addresses.
    answers = await run({ tabId, allFrames: true }, null);
  } catch {
    // Either Chrome keeps this page closed, or the tab shows another site by now.
    const tab = await chrome.tabs.get(tabId).catch(() => undefined);
    return { kind: URL.parse(tab?.url ?? "")?.origin === origin ? "closed" : "moved" };
  }
  const top = answers.find(({ frameId }) => frameId === 0)?.result;
  if (top?.kind === "moved") return { kind: "moved" };
  const found = answers.filter(({ result }) => result?.kind === "found");
  const isSure = ({ result }: (typeof found)[number]) => result?.kind === "found" && result.isSure;
  const chosen = found.find(isSure) ?? found[0];
  if (!chosen) {
    return top?.kind === "none" && top.other !== null
      ? { kind: "other-frame", address: top.other }
      : { kind: "no-field" };
  }
  try {
    const [filled] = await run({ tabId, documentIds: [chosen.documentId] }, code);
    const kind = filled?.result?.kind;
    if (kind === "filled" || kind === "not-kept") return { kind };
    return { kind: kind === "none" ? "no-field" : "moved" };
  } catch {
    return { kind: "moved" };
  }
}
