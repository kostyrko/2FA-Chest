export type FieldAnswer =
  /** `isSure` is false for a field that only the user's click speaks for. */
  | { kind: "found"; isSure: boolean }
  | { kind: "filled" }
  /** The page changed the code while it was being put in. */
  | { kind: "not-kept" }
  /** `other` is the address of a frame that may hold the field, if there is one. */
  | { kind: "none"; other: string | null }
  /** The page is no longer the one that the user saw. */
  | { kind: "moved" };

/**
 * Looks for the field for a code, and fills it if a code is given. It never sends the form.
 *
 * Chrome copies this function into the page, so it must not use anything from outside itself.
 */
export function codeField(origin: string, digits: number, code: string | null): FieldAnswer {
  // The origin of a sandboxed frame is “null”, whatever its address says.
  if (self.origin !== origin) return { kind: "moved" };

  const all: HTMLInputElement[] = [];
  const frames: HTMLIFrameElement[] = [];
  const collect = (root: Document | ShadowRoot) => {
    for (const element of root.querySelectorAll("*")) {
      // Chrome refuses to look for a shadow root in a drawing.
      if (!(element instanceof HTMLElement)) continue;
      if (element instanceof HTMLInputElement) all.push(element);
      else if (element instanceof HTMLIFrameElement) frames.push(element);
      const inside = chrome.dom?.openOrClosedShadowRoot(element);
      if (inside) collect(inside);
    }
  };
  collect(document);

  const isVisible = (element: HTMLElement) => {
    const { width, height } = element.getBoundingClientRect();
    // Opacity is left out: some pages draw their own boxes over one see-through field.
    return width > 4 && height > 4 && element.checkVisibility({ visibilityProperty: true });
  };
  const inputs = all.filter(
    (input) =>
      ["text", "tel", "number", "password"].includes(input.type) &&
      !input.disabled &&
      !input.readOnly &&
      isVisible(input),
  );

  const wordsOf = (input: HTMLInputElement) =>
    [
      input.name,
      input.id,
      input.placeholder,
      input.getAttribute("aria-label"),
      ...(input.getAttribute("aria-labelledby") ?? "")
        .split(/\s+/)
        .map((id) => (id ? document.getElementById(id)?.textContent : "")),
      ...[...(input.labels ?? [])].map((label) => label.textContent),
    ]
      .join(" ")
      // codeInput and code_input are the two words “code input”.
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/[_-]+/g, " ")
      .toLowerCase();
  const isSaid = (input: HTMLInputElement) =>
    input.autocomplete.split(/\s+/).includes("one-time-code");
  const SURE =
    /\b([ht]?otp|2 ?fa|mfa|tfa|two ?factor|2 ?step|two ?step|one ?time|authenticator|verification code|security code|authentication code|(log|sign) ?in code|kod weryfikacyjny|kod jednorazowy)/;
  const LIKELY = /\b(code|passcode|token|pin|kod|digit)\b/;
  /** Often near the field for the code, and sometimes with a name much like it. */
  const NEVER = /\b(backup|recovery|captcha|phone number)\b/;
  const OTHER =
    /\b(user|username|e ?mail|login|search|query|post(al)? ?code|zip|phone|mobile|promo|coupon|discount|voucher|gift|card|cvv|cvc|country|area code|invite|referral|name|address|amount)\b/;
  /** 3 is certain, 0 says nothing, and less is something else. */
  const score = (input: HTMLInputElement): number => {
    if (isSaid(input)) return 3;
    const words = wordsOf(input);
    const isSure = SURE.test(words);
    if (NEVER.test(words)) return -1;
    if (isSure) return 2;
    if (OTHER.test(words)) return -1;
    if (input.type === "password") return -1;
    const { maxLength } = input;
    // A code would not fit, or much more would.
    if (maxLength > 0 && maxLength < digits) return -1;
    if (LIKELY.test(words)) return 1;
    return maxLength === digits && input.inputMode === "numeric" ? 1 : 0;
  };

  /** One field for each digit, side by side, and exactly as many as the code has. */
  const boxes = (): HTMLInputElement[] | null => {
    const isBox = (input: HTMLInputElement) =>
      input.maxLength === 1 || (input.getBoundingClientRect().width < 90 && score(input) !== -1);
    const runs: HTMLInputElement[][] = [];
    let last: HTMLInputElement | undefined;
    for (const input of inputs) {
      const run = runs.at(-1);
      const isNext =
        run && last && last.form === input.form && last === inputs[inputs.indexOf(input) - 1];
      const isInLine =
        last && Math.abs(last.getBoundingClientRect().top - input.getBoundingClientRect().top) < 12;
      if (!isBox(input)) {
        last = undefined;
        continue;
      }
      if (isNext && isInLine) run.push(input);
      else runs.push([input]);
      last = input;
    }
    const fitting = runs.filter(
      (run) => run.length === digits && run.filter(({ maxLength }) => maxLength === 1).length > 1,
    );
    return fitting.length === 1 ? (fitting[0] ?? null) : null;
  };

  let target = boxes();
  let isSure = target !== null;
  if (!target) {
    const best = Math.max(0, ...inputs.map(score));
    const found = best > 0 ? inputs.filter((input) => score(input) === best) : [];
    let active = document.activeElement;
    for (let root = active; root; ) {
      active = root;
      const inside = root instanceof HTMLElement ? chrome.dom?.openOrClosedShadowRoot(root) : null;
      root = inside?.activeElement ?? null;
    }
    const clicked = inputs.find((input) => input === active);
    if (clicked && found.includes(clicked)) target = [clicked];
    else if (found.length === 1) target = found;
    else if (clicked && score(clicked) === 0) target = [clicked];
    isSure = target !== null && score(target[0] as HTMLInputElement) > 0;
  }

  if (!target) {
    const other = frames.filter(isVisible).find((frame) => {
      const address = URL.parse(frame.src);
      const { width, height } = frame.getBoundingClientRect();
      const isWebsite = address?.protocol === "https:" || address?.protocol === "http:";
      return isWebsite && address.origin !== origin && width > 150 && height > 30;
    });
    return { kind: "none", other: other ? new URL(other.src).origin : null };
  }
  if (code === null) return { kind: "found", isSure };

  // Set as typing would, so that the page's own scripts notice it.
  const put = (input: HTMLInputElement, value: string) => {
    input.focus();
    input.value = value;
    const inputType = "insertText";
    input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType, data: value }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  };
  if (target.length === 1) put(target[0] as HTMLInputElement, code);
  else {
    [...code].forEach((digit, index) => {
      put(target[index] as HTMLInputElement, digit);
    });
  }
  // Some pages put a space in the middle, which is no harm.
  const kept = target.map(({ value }) => value.replace(/[\s-]/g, "")).join("");
  // A page may send the form by itself after the last digit, and clear the field.
  return kept === code || kept === "" ? { kind: "filled" } : { kind: "not-kept" };
}
