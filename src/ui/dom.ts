type Child = Node | string;

/** Makes an element. Text always goes in as text, so a name can never become markup. */
export function h<Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag,
  properties: Partial<HTMLElementTagNameMap[Tag]> = {},
  ...children: Child[]
): HTMLElementTagNameMap[Tag] {
  const element = Object.assign(document.createElement(tag), properties);
  element.append(...children);
  return element;
}

export function button(label: string, onClick: () => unknown, className = "secondary") {
  const element = h("button", { type: "button", className }, label);
  element.addEventListener("click", onClick);
  return element;
}

let fields = 0;

/** A labelled field with room for a message, which screen readers read together with it. */
export function field(label: string, input: HTMLInputElement, beside?: HTMLElement) {
  const id = `field-${++fields}`;
  input.id = id;
  // Chrome can send text to Google to check its spelling, and this may be a secret.
  input.spellcheck = false;
  const message = h("p", { id: `${id}-message`, className: "error" });
  message.setAttribute("role", "alert");
  input.setAttribute("aria-describedby", message.id);
  const line = beside ? h("div", { className: "row" }, input, beside) : input;
  const box = h("div", { className: "field" }, h("label", { htmlFor: id }, label), line, message);
  return {
    box,
    /** Part of the box, unless a screen moves it elsewhere. */
    message,
    say(problem: string) {
      message.textContent = problem;
      input.setAttribute("aria-invalid", String(problem !== ""));
    },
  };
}
