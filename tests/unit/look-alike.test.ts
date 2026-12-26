import { domainToASCII, domainToUnicode } from "node:url";
import { describe, expect, it } from "vitest";
import { differingPart, findLookAlike, foreignLetters } from "../../src/core/look-alike";
import { readableHost } from "../../src/core/punycode";

const compare = (page: string, ...saved: string[]) => {
  const origin = (host: string) => new URL(`https://${host}`).origin;
  return findLookAlike(origin(page), saved.map(origin))?.kind;
};

describe("Addresses that imitate an allowed site", () => {
  it.each([
    ["glthub.com", "github.com"],
    ["githubb.com", "github.com"],
    ["gihtub.com", "github.com"],
    ["login.glthub.com", "github.com"],
    ["glthub.net", "www.github.com"],
    ["gіthub.com", "github.com"],
    ["ɡoogle.com", "google.com"],
    ["аррӏе.com", "apple.com"],
    ["googlé.com", "google.com"],
    ["g00gle.com", "google.com"],
    ["paypa1.com", "paypal.com"],
    ["paypal1.com", "paypal.com"],
    ["rnicrosoft.com", "microsoft.com"],
    ["micros0ft.com", "microsoft.com"],
    ["faceboook.com", "facebook.com"],
    ["ох.com", "ox.com"],
    ["github.com.example.net", "github.com"],
    ["github.com.login.example.net", "github.com"],
    ["mybank-1ogin.vercel.app", "mybank-login.vercel.app"],
  ])("%s against %s", (page, saved) => {
    expect(compare(page, "shop.example", saved)).toBe("imitates");
  });
});

describe("No false warning", () => {
  it.each([
    ["the same site", "github.com", "github.com"],
    ["a subdomain", "gist.github.com", "github.com"],
    ["a sibling", "a.github.com", "b.github.com"],
    ["counted test systems", "staging-2.example.com", "staging-1.example.com"],
    ["counted previews", "staging-2.vercel.app", "staging-1.vercel.app"],
    ["the first of several", "staging2.vercel.app", "staging.vercel.app"],
    ["counted domains", "shop-staging2.com", "shop-staging1.com"],
    ["localhost", "localhost:4000", "localhost:3000"],
    ["numbers", "192.168.0.8", "192.168.0.7"],
    ["GitLab and GitHub", "gitlab.com", "github.com"],
    ["short names", "ebay.com", "bbay.com"],
    ["short names", "x.com", "t.com"],
    ["other names", "notion.so", "github.com"],
    ["Google and Apple", "google.com", "apple.com"],
  ])("%s: %s against %s", (_, page, saved) => {
    expect(compare(page, saved)).toBeUndefined();
  });

  it("once the user has allowed both", () => {
    expect(compare("paypay.com", "paypal.com")).toBe("imitates");
    expect(compare("login.paypay.com", "paypal.com", "paypay.com")).toBeUndefined();
  });

  it.each([
    ["github.co", "github.com"],
    ["amazon.de", "amazon.com"],
    ["github-login.com", "github.com"],
  ])("but a hint for %s against %s", (page, saved) => {
    expect(compare(page, saved)).toBe("related");
  });
});

it("reads coded names as Node does", () => {
  for (const name of [
    "gіthub.com",
    "bücher.example",
    "żółw.pl",
    "日本語.jp",
    "a.ü-b.ドメイン.co",
    "😀.ws",
  ]) {
    const coded = domainToASCII(name);
    expect(coded).toContain("xn--");
    expect(readableHost(coded)).toBe(domainToUnicode(coded));
  }
  for (const broken of ["xn--.com", "xn--a-!.com", "xn--99999999.com", "shop.example"]) {
    expect(() => readableHost(broken)).not.toThrow();
  }
});

it("marks what differs and names letters from other alphabets", () => {
  expect(differingPart("glthub.com", "github.com")).toEqual(["g", "l", "thub.com"]);
  expect(differingPart("github.com", "glthub.com")).toEqual(["g", "i", "thub.com"]);
  expect(differingPart("githubb.com", "github.com")).toEqual(["github", "b", ".com"]);
  expect(foreignLetters(domainToASCII("gіthub.com"))).toEqual([
    { letter: "і", alphabet: "Cyrillic" },
  ]);
  expect(foreignLetters("github.com")).toEqual([]);
});
