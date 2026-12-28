import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { filesIn, forStore, zip } from "../../scripts/package.mjs";

let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "2fa-chest-package-"));
});
afterEach(() => rm(folder, { recursive: true, force: true }));

async function write(place: string, names: string[], date: Date): Promise<string> {
  const root = join(folder, place);
  await mkdir(join(root, "pages"), { recursive: true });
  for (const name of names) {
    await writeFile(join(root, name), `content of ${name}, with ż`);
    await utimes(join(root, name), date, date);
  }
  return root;
}

test("the same files give the same package, whenever and in whatever order they were written", async () => {
  const names = ["manifest.json", "pages/a.html", "Z.js", "a.js"];
  const one = await write("one", names, new Date(2020, 1, 1));
  const two = await write("two", names.toReversed(), new Date(2026, 5, 5));
  await writeFile(join(two, ".DS_Store"), "from a Mac");
  const first = zip(await filesIn(one));
  expect(zip(await filesIn(two)).equals(first)).toBe(true);
  await writeFile(join(two, "a.js"), "changed");
  expect(zip(await filesIn(two)).equals(first)).toBe(false);

  // Another program must be able to read it.
  const file = join(folder, "package.zip");
  await writeFile(file, first);
  expect(execFileSync("unzip", ["-tq", file]).toString()).toContain("No errors detected");
  const listed = execFileSync("unzip", ["-Z1", file]).toString().trim().split("\n");
  expect(listed).toEqual(["Z.js", "a.js", "manifest.json", "pages/a.html"]);
  const content = execFileSync("unzip", ["-p", file, "pages/a.html"]).toString();
  expect(content).toBe("content of pages/a.html, with ż");
});

test("the key for copies loaded by hand is left out for the store, and nothing else", () => {
  const manifest = (content: object) => Buffer.from(`${JSON.stringify(content, null, 2)}\n`);
  const [plain, script] = [manifest({ name: "x", version: "1" }), Buffer.from('{"key":1}')];
  const files = forStore([
    ["manifest.json", manifest({ name: "x", key: "abc", version: "1" })],
    ["a.js", script],
  ]);
  expect(files).toEqual([
    ["manifest.json", plain],
    ["a.js", script],
  ]);
  expect(forStore([["manifest.json", plain]])).toEqual([["manifest.json", plain]]);
});
