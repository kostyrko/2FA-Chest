import { ZxcvbnFactory } from "@zxcvbn-ts/core";
import * as common from "@zxcvbn-ts/language-common";
import * as english from "@zxcvbn-ts/language-en";
import { MIN_GUESSES, MIN_PASSWORD_LENGTH } from "../shared/password-rules";

const estimator = new ZxcvbnFactory({
  translations: english.translations,
  graphs: common.adjacencyGraphs,
  dictionary: { ...common.dictionary, ...english.dictionary },
});

export type Verdict = "too-short" | "too-easy" | "good";

/** Runs on this computer. It is an estimate, and knows common passwords and English words. */
export function judgePassword(password: string): Verdict {
  if (password.length < MIN_PASSWORD_LENGTH) return "too-short";
  return estimator.check(password).guesses < MIN_GUESSES ? "too-easy" : "good";
}
