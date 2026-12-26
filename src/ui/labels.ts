import { accountLabel, LABELS, type Labels } from "../core/account";
import { comparableName } from "../core/spaces";
import { h } from "./dom";
import { text } from "./text.en";

/** The labels in use, each once and in the order of the alphabet. */
export function labelsIn(accounts: Labels[], label: (typeof LABELS)[number]): string[] {
  const found = new Map<string, string>();
  for (const { [label]: value } of accounts) {
    if (value && !found.has(comparableName(value))) found.set(comparableName(value), value);
  }
  return [...found.values()].toSorted((a, b) => a.localeCompare(b));
}

export const isSameLabel = (a: string | undefined, b: string | null) =>
  comparableName(a ?? "") === comparableName(b ?? "");

export const labelTags = (labels: Labels): HTMLElement[] =>
  LABELS.flatMap((label) => {
    const value = labels[label];
    return value ? [h("span", { className: "tag", title: text.workbench[label] }, value)] : [];
  });

/** For buttons, where accounts may differ only in their labels. */
export const labelledName = (account: Labels & { issuer: string; name: string }) =>
  [accountLabel(account), ...LABELS.map((label) => account[label])].filter(Boolean).join(", ");
