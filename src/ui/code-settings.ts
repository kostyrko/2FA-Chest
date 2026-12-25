import type { OtpDigits, OtpHash } from "../core/otp";
import { field, h } from "./dom";
import { text } from "./text.en";

const words = text.add;

export interface CodeSettingsValue {
  hash: OtpHash;
  digits: OtpDigits;
  periodSeconds: number;
}

const USUAL: CodeSettingsValue = { hash: "SHA-1", digits: 6, periodSeconds: 30 };

/** The fields for hash, length and period, the same when adding and when editing. */
export function codeSettings(start: CodeSettingsValue = USUAL) {
  const hash = choice(["SHA-1", "SHA-256", "SHA-512"], start.hash);
  const digits = choice(["6", "7", "8"], String(start.digits));
  const seconds = h("input", {
    type: "number",
    min: "1",
    step: "1",
    value: String(start.periodSeconds),
  });
  const period = field(words.period, seconds);
  return {
    fields: [
      h("label", { className: "field" }, words.hash, hash),
      h("label", { className: "field" }, words.digits, digits),
      period.box,
    ],
    /** Undefined, with a message at the field, while the period makes no sense. */
    read(): CodeSettingsValue | undefined {
      const periodSeconds = Number(seconds.value);
      const isPeriod = Number.isSafeInteger(periodSeconds) && periodSeconds >= 1;
      period.say(isPeriod ? "" : words.problems.period);
      if (!isPeriod) return undefined;
      return {
        hash: hash.value as OtpHash,
        digits: Number(digits.value) as OtpDigits,
        periodSeconds,
      };
    },
  };
}

function choice(values: string[], selected: string): HTMLSelectElement {
  const options = values.map((value) =>
    h("option", { value, selected: value === selected }, value),
  );
  return h("select", {}, ...options);
}
