import { expect, test } from "vitest";
import pkg from "../../package.json";
import manifest from "../../public/manifest.json";

// These lists are a promise to users. Changing one needs a written reason (see CONTRIBUTING.md).
test("asks only for the agreed permissions", () => {
  expect(manifest.permissions).toEqual([
    "storage",
    "activeTab",
    "scripting",
    "alarms",
    "idle",
    "offscreen",
  ]);
  expect(manifest.optional_permissions).toEqual(["clipboardWrite"]);
});

test("has no standing access to websites and accepts no outside messages", () => {
  for (const key of [
    "host_permissions",
    "optional_host_permissions",
    "content_scripts",
    "externally_connectable",
    "web_accessible_resources",
  ]) {
    expect(manifest).not.toHaveProperty(key);
  }
});

test("blocks network connections, inline code and WebAssembly in extension pages", () => {
  const policy = manifest.content_security_policy.extension_pages;
  expect(policy).toContain("default-src 'none'");
  expect(policy).toContain("connect-src 'none'");
  expect(policy).not.toMatch(/unsafe|https?:|\*/);
});

test("has the same version as the package", () => {
  expect(manifest.version).toBe(pkg.version);
});
