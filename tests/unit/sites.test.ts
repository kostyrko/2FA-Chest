import { describe, expect, it } from "vitest";
import {
  checkSites,
  isAllowed,
  isUnprotected,
  originOf,
  readAddress,
  registeredName,
} from "../../src/core/sites";

const site = (origin: string, includeSubdomains = false) => ({ origin, includeSubdomains });

describe("Whether an address belongs to an allowed site", () => {
  it.each([
    ["https://shop.example", "https://shop.example/login?next=/#top"],
    ["https://shop.example", "https://SHOP.example:443/"],
    ["https://shop.example:8443", "https://shop.example:8443/"],
    ["http://localhost:3000", "http://localhost:3000/login"],
    ["http://192.168.0.7:8080", "http://192.168.0.7:8080/"],
    ["http://[::1]:3000", "http://[::1]:3000/"],
    ["https://xn--bcher-kva.example", "https://bücher.example/"],
  ])("%s takes %s", (allowed, page) => {
    expect(isAllowed(site(allowed), originOf(page) ?? "")).toBe(true);
  });

  it.each([
    ["another scheme", "https://shop.example", "http://shop.example/"],
    ["another port", "http://localhost:3000", "http://localhost:4000/"],
    ["a subdomain", "https://shop.example", "https://login.shop.example/"],
    ["the site above", "https://login.shop.example", "https://shop.example/"],
    ["the same beginning", "https://shop.example", "https://shop.example.evil.test/"],
    ["the same end", "https://shop.example", "https://myshop.example/"],
    ["the site as a user name", "https://shop.example", "https://shop.example@evil.test/"],
    ["the site in the path", "https://shop.example", "https://evil.test/https://shop.example"],
    ["a dot at the end", "https://shop.example", "https://shop.example./"],
  ])("not with %s", (_, allowed, page) => {
    expect(isAllowed(site(allowed), originOf(page) ?? "")).toBe(false);
  });

  it.each([
    ["https://login.shop.example/", true],
    ["https://a.b.shop.example/", true],
    ["https://shop.example/", true],
    ["https://myshop.example/", false],
    ["http://login.shop.example/", false],
    ["https://login.shop.example:8443/", false],
    ["https://shop.example.evil.test/", false],
  ])("with subdomains, %s is %s", (page, expected) => {
    expect(isAllowed(site("https://shop.example", true), originOf(page) ?? "")).toBe(expected);
  });

  it.each(["https://github.io", "https://co.uk", "http://192.168.0.7", "https://com"])(
    "%s has no subdomains of its own",
    (origin) => {
      expect(isAllowed(site(origin, true), origin.replace("//", "//a."))).toBe(false);
      expect(() => checkSites([site(origin, true)])).toThrow("Subdomains");
      expect(checkSites([site(origin)])).toHaveLength(1);
    },
  );

  it("counts no page of Chrome or a file as a website", () => {
    for (const address of ["chrome://settings", "file:///a", "about:blank", "data:,a", "", "x"]) {
      expect(originOf(address)).toBeNull();
    }
    expect(originOf(undefined)).toBeNull();
  });
});

describe("A typed address", () => {
  it.each([
    ["shop.example", "https://shop.example"],
    [" https://shop.example/login ", "https://shop.example"],
    ["shop.example:8443/a", "https://shop.example:8443"],
    ["http://shop.example", "http://shop.example"],
    ["localhost", "http://localhost"],
    ["localhost:3000", "http://localhost:3000"],
    ["app.localhost:3000", "http://app.localhost:3000"],
    ["127.0.0.1:4180", "http://127.0.0.1:4180"],
    ["[::1]:4180", "http://[::1]:4180"],
    ["https://localhost:3000", "https://localhost:3000"],
  ])("%s becomes %s", (typed, origin) => {
    expect(readAddress(typed)).toBe(origin);
  });

  it.each([
    "",
    "shop",
    "my shop.example",
    "mailto:a@shop.example",
    "javascript:alert(1)",
    "ftp://a.b",
  ])("“%s” is refused", (typed) => {
    expect(readAddress(typed)).toBeNull();
  });
});

it("knows which part of an address was registered", () => {
  const whole = (host: string) => registeredName(`https://${host}`)?.whole;
  expect(whole("login.shop.co.uk")).toBe("shop.co.uk");
  expect(whole("a.someone.github.io")).toBe("someone.github.io");
  expect(whole("localhost")).toBeUndefined();
  expect(whole("10.0.0.1")).toBeUndefined();
});

it("refuses sites that make no sense", () => {
  const good = site("https://shop.example", true);
  expect(checkSites([{ ...good, more: 1 }])).toEqual([good]);
  for (const bad of [
    "https://shop.example",
    [null],
    [site("https://shop.example/path")],
    [site("chrome://settings")],
    [site("javascript:alert(1)")],
    [{ origin: "https://shop.example" }],
    [good, good],
    Array.from({ length: 21 }, (_, index) => site(`https://${index}.example`)),
  ]) {
    expect(() => checkSites(bad)).toThrow();
  }
});

it("knows where a code would travel without encryption", () => {
  const unprotected = [
    "http://shop.example",
    "http://192.168.0.7:8080",
    "http://127.shop.example",
    "https://shop.example",
    "http://localhost:3000",
    "http://app.localhost",
    "http://127.0.0.1:3000",
    "http://[::1]:3000",
  ].filter(isUnprotected);
  expect(unprotected).toEqual([
    "http://shop.example",
    "http://192.168.0.7:8080",
    "http://127.shop.example",
  ]);
});
