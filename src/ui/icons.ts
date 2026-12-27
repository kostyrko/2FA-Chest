const PATHS = {
  lock: [
    "M7 11h10a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2z",
    "M8 11V8a4 4 0 0 1 8 0v3",
  ],
  edit: ["M4 20l1-4.5L16.5 4 20 7.5 8.5 19z"],
  copy: [
    "M11.5 9h6a2.5 2.5 0 0 1 2.5 2.5v6a2.5 2.5 0 0 1-2.5 2.5h-6A2.5 2.5 0 0 1 9 17.5v-6A2.5 2.5 0 0 1 11.5 9z",
    "M5 15V6.5A2.5 2.5 0 0 1 7.5 4H15",
  ],
  done: ["M5 12.5l4.5 4.5L19 7.5"],
  search: ["M17.5 11a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z", "M16 16l4 4"],
  add: ["M12 5v14M5 12h14"],
  settings: [
    "M4 7h9M17 7h3M4 17h3M11 17h9",
    "M17 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0z",
    "M11 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0z",
  ],
  new: ["M19 12a7 7 0 1 1-2.2-5.1", "M19.5 4v4h-4"],
  up: ["M6 15l6-6 6 6"],
  down: ["M6 9l6 6 6-6"],
  back: ["M14 6l-6 6 6 6"],
  test: ["M10 4v6l-5 8a1.5 1.5 0 0 0 1.3 2h11.4a1.5 1.5 0 0 0 1.3-2l-5-8V4", "M8.5 4h7M7.5 15h9"],
  close: ["M7 7l10 10M17 7L7 17"],
};

const SVG = "http://www.w3.org/2000/svg";

/** A line drawing in the colour of the text around it. The words beside it carry the meaning. */
export function icon(name: keyof typeof PATHS): SVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "icon");
  svg.setAttribute("aria-hidden", "true");
  for (const d of PATHS[name]) {
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}
