import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decodeBase32 } from "../../src/core/base32";
import { DIST, expect, launch, test } from "./extension";
import { addReader, lock, pretend } from "./passkey";

/** Everything here is invented, and unusual enough not to appear in Chrome's own files. */
const PASSWORD = "Quibbling-walrus-orchard-57";
const NEXT_PASSWORD = "Marzipan-tugboat-lantern-83";
const PASSPHRASE = "Gazebo-narwhal-trombone-29";
const SECRET = "KRUGS4ZANFZSAYLOEBUW45TFNZ2GKZBA";
const COUNTED_SECRET = "MFXG65DIMVZCA2LOOZSW45DFMQQHGZLD";
const NAMES = {
  site: "Zanzibarbank",
  renamedSite: "Yttriumbank",
  person: "wilhelmina.quist",
  counted: "Xylophonepost",
  space: "Vexillology",
  searched: "Wobbegongquery",
};

type Find = { what: string; file: string };

/** The ways in which a text or a key could lie in a file. */
function formsOf(value: string | Uint8Array): Buffer[] {
  const bytes = Buffer.from(value);
  const forms = [bytes, Buffer.from(bytes.toString("hex"))];
  if (typeof value === "string") forms.push(Buffer.from(value, "utf16le"));
  // Base64 looks different depending on what stands before. The uncertain ends are cut off.
  for (const before of [0, 1, 2]) {
    const encoded = Buffer.concat([Buffer.alloc(before), bytes]).toString("base64");
    forms.push(Buffer.from(encoded.slice(before === 0 ? 0 : 4, -4)));
  }
  return forms;
}

/** Chrome compresses some files, and only repeated text looks different in them then. */
async function findInFiles(folder: string, wanted: Record<string, string | Uint8Array>) {
  const files = await readdir(folder, { recursive: true, withFileTypes: true });
  const forms = Object.entries(wanted).map(([what, value]) => ({ what, forms: formsOf(value) }));
  const found: Find[] = [];
  for (const file of files.filter((each) => each.isFile())) {
    const path = join(file.parentPath, file.name);
    // Chrome may remove a temporary file at any moment.
    const content = await readFile(path).catch(() => Buffer.alloc(0));
    for (const each of forms) {
      if (each.forms.some((form) => content.includes(form))) {
        found.push({ what: each.what, file: path.slice(folder.length + 1) });
      }
    }
  }
  return found;
}

const secretBytes = (secret: string) => decodeBase32(secret) ?? new Uint8Array();

let profile = "";
test.beforeEach(async () => {
  profile = await mkdtemp(join(tmpdir(), "2fa-chest-"));
});
test.afterEach(() => rm(profile, { recursive: true, force: true }));

test("a copy of Chrome's files reveals no name, secret, password or key", async () => {
  const { context, extensionId } = await launch(profile, DIST);
  await pretend(context, "macOS");
  let page = await context.newPage();
  // All of it in tabs, about which Chrome remembers more than about the popup.
  const open = (path: string) => page.goto(`chrome-extension://${extensionId}/${path}`);
  const click = (name: string) => page.getByRole("button", { name, exact: true }).click();

  await open("setup/setup.html");
  await click("Use my own password");
  await page.getByLabel("Your password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("The same password again").fill(PASSWORD);
  await click("Continue");
  const recoveryKey = (await page.locator(".recovery-key").textContent()) ?? "";
  expect(recoveryKey).toHaveLength(44);
  await page.getByLabel("I have printed it or written it down.").check();
  await click("Continue");
  await page.getByLabel("I have stored my password").check();
  await click("Create the vault");
  await expect(page.getByRole("heading", { name: "Your vault is ready" })).toBeVisible();

  await open("popup/popup.html");
  const links = [
    `otpauth://totp/${NAMES.site}:${NAMES.person}?secret=${SECRET}`,
    `otpauth://hotp/${NAMES.counted}:${NAMES.person}?secret=${COUNTED_SECRET}&counter=5`,
  ];
  for (const [index, link] of links.entries()) {
    await click("Add account");
    await page.getByLabel("Secret or setup link").fill(link);
    await click("Continue");
    await click("Save");
    await expect(page.locator(".accounts li")).toHaveCount(index + 1);
  }
  await page.getByLabel("Search accounts").fill(NAMES.searched);
  await expect(page.getByText("Nothing found")).toBeVisible();
  await page.getByLabel("Search accounts").fill("");
  const editing = context.waitForEvent("page");
  await page.getByRole("button", { name: `Edit ${NAMES.site}, ${NAMES.person}` }).click();
  const account = await editing;
  await account.getByLabel("Site or company").fill(NAMES.renamedSite);
  await account.getByRole("button", { name: "Save" }).click();
  await expect(account.getByText("Saved")).toBeVisible();
  await account.getByRole("button", { name: "Show secret or QR code" }).click();
  await account.getByLabel("Your password now").fill(PASSWORD);
  await account.getByRole("button", { name: "Show", exact: true }).click();
  await expect(account.locator(".secret")).toBeVisible();

  // The popup closed itself when the account was opened.
  page = await context.newPage();
  await addReader(context, page);
  await open("spaces/spaces.html");
  await click("New space");
  await page.getByLabel("Name").fill(NAMES.space);
  await page.keyboard.press("Enter");
  await expect(page.getByText(`${NAMES.space} was created.`)).toBeVisible();

  await open("settings/settings.html");
  await click("Turn on Touch ID");
  await page.getByLabel("Your password now").fill(PASSWORD);
  await click("Continue");
  await click("Make the passkey");
  await expect(page.getByText("You can now unlock with Touch ID.")).toBeVisible();
  await click("Change password");
  await page.getByLabel("Your password now").fill(PASSWORD);
  await click("Continue");
  await click("Use my own password");
  await page.getByLabel("Your password", { exact: true }).fill(NEXT_PASSWORD);
  await page.getByLabel("The same password again").fill(NEXT_PASSWORD);
  await click("Continue");
  await page.getByLabel("I have stored my password").check();
  await click("Change password");
  await expect(page.getByText("Your password was changed.")).toBeVisible();

  await click("Back up");
  await click("Continue");
  await page.getByLabel("Your password now").fill(NEXT_PASSWORD);
  await click("Continue");
  await click("Use my own passphrase");
  await page.getByLabel("Your passphrase", { exact: true }).fill(PASSPHRASE);
  await page.getByLabel("The same passphrase again").fill(PASSPHRASE);
  await click("Continue");
  await page.getByLabel("I have stored the passphrase").check();
  const downloading = page.waitForEvent("download");
  await click("Save the file");
  await page.getByLabel("Backup file").setInputFiles(await (await downloading).path());
  await page.getByLabel("Passphrase of the file").fill(PASSPHRASE);
  await click("Check");
  await expect(page.getByText("2 of 2 accounts match.")).toBeVisible();

  // Shows that the search does find what lies in Chrome's storage.
  const marker = "Findable-marker-61";
  await page.evaluate((value) => chrome.storage.local.set({ marker: value }), marker);

  const wanted = {
    ...{ ...NAMES, PASSWORD, NEXT_PASSWORD, PASSPHRASE, SECRET, COUNTED_SECRET, recoveryKey },
    recoveryKeyWithoutDashes: recoveryKey.replaceAll("-", ""),
    secretBytes: secretBytes(SECRET),
    countedSecretBytes: secretBytes(COUNTED_SECRET),
  };
  const markers = async () => (await findInFiles(profile, { marker })).length;
  await expect.poll(markers).toBeGreaterThan(0);
  expect(await findInFiles(profile, wanted), "while unlocked").toEqual([]);
  await lock(page);
  expect(await findInFiles(profile, wanted), "while locked").toEqual([]);
  await context.close();
  expect(await findInFiles(profile, wanted), "after closing Chrome").toEqual([]);
  expect(await markers()).toBeGreaterThan(0);
});

test("without a lock, the key does lie beside the vault, as the warning says", async () => {
  const { context, extensionId } = await launch(profile, DIST);
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/setup/setup.html`);
  await page.evaluate(() =>
    chrome.runtime.sendMessage({ to: "background", command: "setup", request: { noLocks: true } }),
  );
  const key = await page.evaluate(async () => {
    const stored = Object.values(await chrome.storage.local.get(null)) as {
      open?: { key: string };
    }[];
    return stored.find((record) => record.open)?.open?.key ?? "";
  });
  expect(key).toHaveLength(44);
  await context.close();
  expect((await findInFiles(profile, { key })).length).toBeGreaterThan(0);
});
