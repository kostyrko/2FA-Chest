import { h } from "./dom";

const app = document.querySelector("#app") as HTMLElement;

/** Replaces the page with the next step of a flow. */
export function showStep(title: string, ...content: Node[]): void {
  const heading = h("h1", { tabIndex: -1 }, title);
  app.replaceChildren(heading, ...content);
  // Screen readers then start at the new step instead of a button that is gone.
  heading.focus();
}
