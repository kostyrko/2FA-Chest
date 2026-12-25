import { text } from "./text.en";

const SVG = "http://www.w3.org/2000/svg";
/** From this many seconds on, the ring changes colour, and lists show the next code too. */
export const SOON = 5;

/** A ring that empties as a code runs out, with the seconds left inside. */
export function timeRing() {
  const make = (tag: string, attributes: Record<string, string>) => {
    const element = document.createElementNS(SVG, tag);
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
    return element;
  };
  // With a length of 100, the part that is gone is a percentage.
  const circle = { cx: "18", cy: "18", r: "16", pathLength: "100" };
  const left = make("circle", { ...circle, class: "left" });
  const number = make("text", { x: "18", y: "18" });
  const element = make("svg", { viewBox: "0 0 36 36", class: "ring", role: "img" });
  element.append(make("circle", circle), left, number);

  /** Without an end, as for a counter-based code, there is no ring. */
  const show = (endsAt: number | null, periodSeconds = 30) => {
    const isShown = endsAt !== null && Number.isFinite(endsAt);
    element.toggleAttribute("hidden", !isShown);
    if (!isShown) return { soon: false };
    const milliseconds = Math.max(0, endsAt - Date.now());
    const seconds = Math.ceil(milliseconds / 1000);
    const gone = 100 - Math.min(100, milliseconds / (periodSeconds * 10));
    left.setAttribute("stroke-dashoffset", gone.toFixed(1));
    const soon = seconds <= SOON;
    // Changed once a second only, although this runs more often.
    if (number.textContent !== String(seconds)) {
      number.textContent = String(seconds);
      element.setAttribute("aria-label", text.code.left(seconds));
      element.classList.toggle("long", seconds > 99);
      element.classList.toggle("soon", soon);
    }
    return { soon };
  };
  show(null);
  return { element, show };
}
