#!/usr/bin/env node
/**
 * Puts the finished extension into one zip file for the Chrome Web Store.
 *
 *     npm run package
 *
 * The same source gives the same file, byte for byte, on any computer. So anyone can build it and
 * compare. That is why the files are in a fixed order, have a fixed date and are not compressed:
 * versions of Node may compress differently. Chrome compresses what it sends to users anyway.
 */
import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { crc32 } from "node:zlib";

/** 1 January 1980, the first date that a zip file can hold. */
const DATE = 0x0021;
const UTF8 = 0x0800;
const VERSION = 20;

/** `files` are pairs of a name and its bytes. */
export function zip(files) {
  const parts = [];
  const list = [];
  let at = 0;
  for (const [path, content] of files) {
    const name = Buffer.from(path);
    const common = Buffer.alloc(26);
    common.writeUInt16LE(VERSION, 0);
    common.writeUInt16LE(UTF8, 2);
    common.writeUInt16LE(DATE, 8);
    common.writeUInt32LE(crc32(content), 10);
    common.writeUInt32LE(content.length, 14);
    common.writeUInt32LE(content.length, 18);
    common.writeUInt16LE(name.length, 22);
    parts.push(Buffer.from("PK\x03\x04"), common, name, content);

    const rest = Buffer.alloc(14);
    rest.writeUInt32LE(at, 10);
    list.push(Buffer.from("PK\x01\x02"), Buffer.from([VERSION, 0]), common, rest, name);
    at += 30 + name.length + content.length;
  }
  const index = Buffer.concat(list);
  const end = Buffer.alloc(18);
  end.writeUInt16LE(files.length, 4);
  end.writeUInt16LE(files.length, 6);
  end.writeUInt32LE(index.length, 8);
  end.writeUInt32LE(at, 12);
  return Buffer.concat([...parts, index, Buffer.from("PK\x05\x06"), end]);
}

/** Every file of the folder, in an order that depends on neither the computer nor its language. */
export async function filesIn(folder) {
  const all = await readdir(folder, { recursive: true, withFileTypes: true });
  const paths = all
    .filter((each) => each.isFile() && each.name !== ".DS_Store")
    .map((each) => join(each.parentPath, each.name).slice(folder.length + 1))
    .map((path) => path.replaceAll("\\", "/"))
    .sort();
  return Promise.all(paths.map(async (path) => [path, await readFile(join(folder, path))]));
}

/** The key only gives a copy loaded by hand the ID of the store. The store has its own. */
export function forStore(files) {
  return files.map(([path, content]) => {
    if (path !== "manifest.json") return [path, content];
    const { key, ...manifest } = JSON.parse(content.toString());
    if (key === undefined) return [path, content];
    return [path, Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`)];
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = join(import.meta.dirname, "..");
  const files = forStore(await filesIn(join(root, "dist")));
  const { version } = JSON.parse(files.find(([path]) => path === "manifest.json")[1]);
  const name = `2fa-chest-${version}.zip`;
  const file = zip(files);
  await writeFile(join(root, name), file);
  console.log(`${name}: ${files.length} files, ${file.length} bytes`);
  console.log(`SHA-256 ${createHash("sha256").update(file).digest("hex")}`);
}
