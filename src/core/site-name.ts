/** Endings with two parts, as in example.co.uk, where the part before them is the name. */
const TWO_PART = /^(ac|co|com|edu|go|gob|gov|gv|ne|net|or|org)$/;
/** Many people's sites share these, so the name is the part before them. */
const SHARED =
  /\.(github\.io|gitlab\.io|herokuapp\.com|netlify\.app|pages\.dev|vercel\.app|web\.app|workers\.dev)$/;

/**
 * Suggests a name for an account from the address of the open site. The page decides its own
 * title, so the title only helps with the spelling: “GitHub” instead of “Github”.
 * Returns an empty text when there is nothing sensible to suggest.
 */
export function siteName(address: string | undefined, title = ""): string {
  let url: URL;
  try {
    url = new URL(address ?? "");
  } catch {
    return "";
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return "";
  const { hostname, host } = url;
  // Developers tell their local sites apart by the port.
  if (hostname === "localhost" || /^[\d.]+$|^\[/.test(hostname)) return host;

  const parts = hostname.replace(SHARED, ".shared").split(".").filter(Boolean);
  const isTwoPart =
    parts.length > 2 && parts.at(-1)?.length === 2 && TWO_PART.test(parts.at(-2) ?? "");
  const name = parts.at(isTwoPart ? -3 : -2) ?? "";
  // An address in another alphabet is written in code here, and may imitate a known site.
  if (parts.length < 2 || name.startsWith("xn--")) return "";
  return spelledIn(title, name) ?? name.charAt(0).toUpperCase() + name.slice(1);
}

/** Looks for the name in the title, also in several words, as in “Example Shop” for exampleshop. */
function spelledIn(title: string, name: string): string | undefined {
  const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const words = title.split(/[\s|:,•·–—]+/).filter((word) => plain(word) !== "");
  for (let from = 0; from < words.length; from++) {
    for (let to = from + 1; to <= words.length; to++) {
      const phrase = words.slice(from, to).join(" ");
      if (plain(phrase).length > plain(name).length) break;
      if (plain(phrase) !== plain(name)) continue;
      const tidy = phrase.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
      // All in small letters is no better than what we have.
      return tidy === tidy.toLowerCase() ? undefined : tidy;
    }
  }
  return undefined;
}
