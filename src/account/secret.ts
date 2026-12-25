import { encodeQR } from "qr";
import { accountLabel } from "../core/account";
import { askPassword } from "../locks/ask-password";
import type { AccountView, SecretView } from "../shared/messages";
import { askBackground } from "../shared/messaging";
import { button, h } from "../ui/dom";
import { showStep } from "../ui/steps";
import { text } from "../ui/text.en";

const words = text.secret;
const SECONDS = 30;
/** White modules around the code. Without them, cameras don't find it on a dark page. */
const BORDER = 4;

/** Asks for the password, then shows the secret for a short time. */
export function showSecret(account: AccountView, onBack: () => void): void {
  askPassword({
    title: words.show,
    explanation: words.explanation,
    confirm: words.confirm,
    onBack,
    onPassword: async (password) => {
      const secret = await askBackground("showSecret", { id: account.id, password });
      reveal(account, secret, onBack);
    },
  });
}

function reveal(account: AccountView, { secret, link }: SecretView, onBack: () => void): void {
  const copy = button(words.copy, async () => {
    await navigator.clipboard.writeText(secret);
    copy.textContent = words.copied;
  });
  const left = h("p", { className: "quiet" });
  showStep(
    words.title(accountLabel(account)),
    "",
    h("p", {}, words.scan),
    ...(account.type === "hotp" ? [h("p", {}, h("strong", {}, words.counted))] : []),
    qrCode(link),
    h(
      "div",
      { className: "tray" },
      h("p", { className: "quiet" }, words.secret),
      // Groups of four are easier to type. Apps ignore the spaces.
      h("p", { className: "secret" }, (secret.match(/.{1,4}/g) ?? []).join(" ")),
    ),
    left,
    h("div", { className: "row" }, button(words.hide, onBack, "primary"), copy),
  );
  const until = Date.now() + SECONDS * 1000;
  const count = () => {
    // The page was replaced, for example because the vault was locked.
    if (!left.isConnected) return clearInterval(timer);
    const seconds = Math.ceil((until - Date.now()) / 1000);
    left.textContent = words.hides(Math.max(0, seconds));
    if (seconds > 0) return;
    clearInterval(timer);
    onBack();
  };
  const timer = setInterval(count, 250);
  count();
}

/** Drawn as shapes, so the secret is not left behind in an image file or address. */
function qrCode(content: string): Element {
  const rows = encodeQR(content, "raw", { border: BORDER });
  const size = rows.length;
  const dark = rows.flatMap((row, y) =>
    row.flatMap((isDark, x) => (isDark ? [`M${x} ${y}h1v1h-1z`] : [])),
  );
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${size} ${size}`);
  svg.setAttribute("class", "qr");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", words.picture);
  svg.setAttribute("shape-rendering", "crispEdges");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", dark.join(""));
  svg.append(path);
  return svg;
}
