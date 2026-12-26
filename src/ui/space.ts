import type { Space } from "../core/account";
import { h } from "./dom";
import { text } from "./text.en";

/** A space's colour. Its name always stands beside it. */
export function spaceDot(color: string): HTMLElement {
  const dot = h("span", { className: "dot" });
  dot.style.background = color;
  return dot;
}

/** A choice of space, or of all of them if `null` is among the choices. */
export function spaceSelect(spaces: Space[], chosen: string | null, withAll = false) {
  const options = spaces.map(({ id, name }) =>
    h("option", { value: id, selected: id === chosen }, name),
  );
  if (withAll) {
    options.unshift(h("option", { value: "", selected: chosen === null }, text.list.allSpaces));
  }
  return h("select", {}, ...options);
}
