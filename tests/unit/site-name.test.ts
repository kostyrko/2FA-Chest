import { expect, test } from "vitest";
import { siteName } from "../../src/core/site-name";

test.each([
  ["https://github.com/settings/two_factor", "Two-factor authentication · GitHub", "GitHub"],
  ["https://github.com/", "", "Github"],
  ["https://accounts.google.com/x", "Google Account", "Google"],
  ["https://exampleshop.com/", "Settings | Example Shop", "Example Shop"],
  ["https://exampleshop.com/", "welcome to example shop", "Exampleshop"],
  ["https://www.bank.co.uk/login", "Log in", "Bank"],
  ["https://shop.example.com.pl/", "", "Example"],
  ["https://me.github.io/app/", "", "Me"],
  ["http://localhost:3000/2fa", "My app", "localhost:3000"],
  ["http://192.168.1.10:8080/", "Router", "192.168.1.10:8080"],
  // The title is up to the page, so it cannot bring in another site's name.
  ["https://evil.example/", "GitHub", "Evil"],
  ["https://notgithub.com/", "GitHub", "Notgithub"],
  // An address in another alphabet may only look like a known one.
  ["https://gіthub.com/", "GitHub", ""],
  ["chrome://extensions/", "Extensions", ""],
  ["chrome-extension://abc/setup.html", "Set up", ""],
  ["file:///home/me/page.html", "Page", ""],
  [undefined, undefined, ""],
])("the name for %s with the title “%s” is “%s”", (address, title, name) => {
  expect(siteName(address, title)).toBe(name);
});
