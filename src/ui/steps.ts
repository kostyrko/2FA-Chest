import { h } from "./dom";
import { text } from "./text.en";

const app = document.querySelector("#app") as HTMLElement;

/** The frame of every page in a tab: the title on the green lid, and the content below it. */
export function pageFrame(title: string, corner: string, ...content: Node[]): HTMLElement[] {
  const heading = h("h1", { tabIndex: -1 }, title);
  const top = h("div", { className: "row" }, h("strong", {}, text.appName));
  top.append(h("span", { className: "spacer" }), corner);
  return [
    h("header", { className: "lid" }, h("div", { className: "column" }, top, heading)),
    h("main", { className: "column" }, ...content),
  ];
}

/** Replaces the page with the next step of a flow. */
export function showStep(title: string, corner: string, ...content: Node[]): void {
  app.replaceChildren(...pageFrame(title, corner, ...content));
  // Screen readers then start at the new step instead of a button that is gone.
  app.querySelector("h1")?.focus();
}
