import { differingPart, foreignLetters } from "../core/look-alike";
import { readableHost } from "../core/punycode";
import { siteLabel } from "../ui/address";
import { button, h } from "../ui/dom";
import { text } from "../ui/text.en";
import type { OpenPage } from "./open-page";

const words = text.sites.warning;

/** Takes the place of the list while the open page imitates an allowed site. */
export function lookAlikeWarning(page: OpenPage, saved: string, onList: () => void): HTMLElement {
  const open = new URL(page.origin);
  const known = new URL(saved);
  const [openHost, knownHost] = [readableHost(open.host), readableHost(known.host)];
  const address = (label: string, url: URL, host: string, other: string) => {
    const [before, different, after] = differingPart(host, other);
    const mark = different === "" ? [] : [h("mark", {}, different)];
    const line = h("p", { className: "address" }, `${url.protocol}//`, before, ...mark, after);
    return h("div", {}, h("p", { className: "quiet" }, label), line);
  };
  const foreign = foreignLetters(open.host).map(({ letter, alphabet }) =>
    h("p", {}, words.letter(letter, alphabet)),
  );
  const close = async () => {
    await chrome.tabs.remove(page.tabId);
    window.close();
  };
  const title = h("h1", { tabIndex: -1 }, words.title(siteLabel(saved)));
  const warning = h(
    "div",
    { className: "screen warning" },
    h("div", { className: "body" }, title, address(words.open, open, openHost, knownHost)),
  );
  warning.setAttribute("role", "alert");
  warning.querySelector(".body")?.append(
    address(words.saved, known, knownHost, openHost),
    ...foreign,
    // What the browser really asks for, since the letters above can't be told apart.
    ...(openHost === open.host ? [] : [h("p", { className: "quiet" }, words.coded(open.host))]),
    h("p", {}, h("strong", {}, words.dontType)),
    button(words.close, close, "primary"),
    button(words.show, onList, "link"),
  );
  queueMicrotask(() => title.focus());
  return warning;
}
