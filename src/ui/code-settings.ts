import type { NewAccount } from "../core/account";
import type { OtpDigits, OtpHash, OtpType } from "../core/otp";
import { field, h } from "./dom";
import { text } from "./text.en";

const words = text.add;

export type CodeSettingsValue = Pick<
  NewAccount,
  "type" | "hash" | "digits" | "periodSeconds" | "counter"
>;

const USUAL: CodeSettingsValue = { type: "totp", hash: "SHA-1", digits: 6, periodSeconds: 30 };

/**
 * The fields for how a code is made. The type and the counter can be set only when adding:
 * later, a lower counter would repeat codes that were used.
 */
export function codeSettings(mode: "adding" | "editing", start: CodeSettingsValue = USUAL) {
  const type = choice(Object.entries(words.types), start.type);
  const hash = choice(["SHA-1", "SHA-256", "SHA-512"], start.hash);
  const digits = choice(["6", "7", "8"], String(start.digits));
  const seconds = numberInput(1, start.periodSeconds ?? 30);
  const first = numberInput(0, start.counter ?? 0);
  const period = field(words.period, seconds);
  const counter = field(words.counter, first);
  const showFitting = () => {
    period.box.hidden = type.value !== "totp";
    counter.box.hidden = type.value !== "hotp" || mode === "editing";
  };
  type.addEventListener("change", showFitting);
  showFitting();
  return {
    fields: [
      ...(mode === "adding" ? [h("label", { className: "field" }, words.type, type)] : []),
      h("label", { className: "field" }, words.hash, hash),
      h("label", { className: "field" }, words.digits, digits),
      period.box,
      counter.box,
    ],
    /** Undefined, with a message at the field, while a number makes no sense. */
    read(): CodeSettingsValue | undefined {
      const chosen = {
        type: type.value as OtpType,
        hash: hash.value as OtpHash,
        digits: Number(digits.value) as OtpDigits,
      };
      if (chosen.type === "hotp") {
        const value = wholeNumber(first, 0);
        counter.say(value === undefined ? words.problems.counter : "");
        return value === undefined ? undefined : { ...chosen, counter: value };
      }
      const periodSeconds = wholeNumber(seconds, 1);
      period.say(periodSeconds === undefined ? words.problems.period : "");
      return periodSeconds === undefined ? undefined : { ...chosen, periodSeconds };
    },
  };
}

const numberInput = (min: number, value: number) =>
  h("input", { type: "number", min: String(min), step: "1", value: String(value) });

function wholeNumber(input: HTMLInputElement, from: number): number | undefined {
  // An empty field would otherwise count as 0.
  const value = input.value === "" ? Number.NaN : Number(input.value);
  return Number.isSafeInteger(value) && value >= from ? value : undefined;
}

function choice(values: (string | [value: string, label: string])[], selected: string) {
  const options = values.map((each) => {
    const [value, label] = typeof each === "string" ? [each, each] : each;
    return h("option", { value, selected: value === selected }, label);
  });
  return h("select", {}, ...options);
}
