import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { DeviceSettings } from "../../src/background/device-settings";
import { waitAfter } from "../../src/background/vault-service";
import { type Bytes, randomBytes, toBase64, utf8 } from "../../src/core/bytes";
import { type TotpSettings, totp } from "../../src/core/otp";
import { newRecoveryKey, readRecoveryKey } from "../../src/core/recovery-key";
import { SPACE_COLORS, type SpaceChange } from "../../src/core/spaces";
import { errorCode } from "../../src/shared/errors";
import type { SetupRequest } from "../../src/shared/messages";
import { openBackupFile } from "../../src/vault/backup-file";
import { backupKeyFrom } from "../../src/vault/encryption";
import { SafeStorage } from "../../src/vault/safe-storage";
import { exportLink } from "../support/export";
import { TestExtension } from "../support/extension";
import { argon2id, newAccount, PASSWORD, TestArea } from "../support/vault";

const MINUTE = 60_000;

const codeOf = (action: Promise<unknown>) =>
  action.then(
    () => "no error",
    (error) => errorCode(error),
  );

let extension: TestExtension;
beforeEach(() => {
  extension = new TestExtension();
});
afterEach(async () => {
  await extension.keeper.lock();
  vi.useRealTimers();
});

test("set up, add an account, lock and unlock", async () => {
  const { service } = extension;
  expect(await service.state({})).toMatchObject({ vault: "none" });
  expect(await codeOf(service.unlock({ password: PASSWORD }))).toBe("no-vault");
  await service.setup({ password: PASSWORD });
  expect(await service.state({})).toMatchObject({ vault: "unlocked" });
  expect((await service.view({})).spaces).toMatchObject([{ name: "Personal" }]);
  await extension.add();

  await service.lock({});
  expect(await service.state({})).toMatchObject({ vault: "locked" });
  expect(await codeOf(service.view({}))).toBe("locked");
  expect(await codeOf(service.touch({}))).toBe("locked");
  expect(await codeOf(service.addAccount({ account: newAccount("") }))).toBe("locked");
  expect(await codeOf(service.unlock({ password: "not the password" }))).toBe("wrong-password");
  expect(await service.state({})).toMatchObject({ vault: "locked" });

  await service.unlock({ password: PASSWORD });
  const { accounts } = await service.view({});
  expect(accounts).toMatchObject([
    // At 59 seconds, RFC 6238 publishes this code.
    { issuer: "Zebra Bank", name: "tester-one", code: "94287082", codeEndsAt: 60_000 },
  ]);
  extension.clock = 60_000;
  expect((await service.view({})).accounts[0]?.code).toBe(accounts[0]?.nextCode);
});

test("no answer holds a secret, and storage holds nothing readable", async () => {
  await extension.service.setup({ password: PASSWORD });
  const id = await extension.add();
  expect(id).not.toBe("");
  await extension.service.view({});
  const account = newAccount("");

  const answers = JSON.stringify(extension.answers);
  expect(answers).toContain(account.issuer);
  expect(answers).not.toContain(account.secret);
  expect(answers).not.toContain(PASSWORD);

  const stored = JSON.stringify(extension.area.data);
  for (const text of [account.issuer, account.name, account.secret, "Personal", PASSWORD, id]) {
    expect(stored).not.toContain(text);
  }
});

test("a secret is shown only for the right password, and only one", async () => {
  const { service } = extension;
  await service.setup({ password: PASSWORD });
  const id = await extension.add();
  const wrong = { id, password: "not the password" };
  extension.answers = [];
  expect(await codeOf(service.showSecret(wrong))).toBe("wrong-password");
  expect(await codeOf(service.showSecret({ id: "gone", password: PASSWORD }))).toBe("not-found");
  expect(JSON.stringify(extension.answers)).not.toContain("GEZDGNBV");
  expect(await service.showSecret({ id, password: PASSWORD })).toEqual({
    secret: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ",
    link: "otpauth://totp/Zebra%20Bank:tester-one?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Zebra%20Bank&algorithm=SHA1&digits=8&period=30",
  });
  // Wrong passwords count together with those at unlocking.
  for (let attempt = 0; attempt < 3; attempt++) await codeOf(service.showSecret(wrong));
  expect(await codeOf(service.showSecret({ id, password: PASSWORD }))).toBe("wait");
  await service.lock({});
  expect(await codeOf(service.showSecret({ id, password: PASSWORD }))).toBe("locked");
});

test("a second setup never replaces a vault", async () => {
  const { service, area } = extension;
  await service.setup({ password: PASSWORD });
  const before = structuredClone(area.data);
  expect(await codeOf(service.setup({ password: "another password" }))).toBe("already-exists");
  delete area.data["record:header:1"];
  const damaged = structuredClone(area.data);
  expect(await service.state({})).toMatchObject({ vault: "damaged" });
  expect(await codeOf(service.setup({ password: "another password" }))).toBe("damaged");
  expect(area.data).toEqual(damaged);
  expect(before).not.toEqual(damaged);
});

describe("a vault that can't be read or opened", () => {
  const names = async () =>
    (await extension.service.view({})).accounts.map(({ name }) => name).sort();
  /** Three saved versions with an account, the newest two of which are unreadable. */
  const damage = async (locks: SetupRequest) => {
    const { service, area } = extension;
    await service.setup(locks);
    const id = await extension.add();
    await service.editAccount({ id, changes: { name: "second" } });
    await service.editAccount({ id, changes: { name: "third" } });
    await service.lock({});
    const { current, undo } = area.data.pointer as {
      current: Record<string, number>;
      undo: number[];
    };
    delete area.data[`record:vault:${current.vault}`];
    const record = area.data[`record:vault:${undo[0]}`] as { data: string };
    record.data = `AAAA${record.data.slice(4)}`;
    return id;
  };

  test("goes back to the newest version that can be read, with the password", async () => {
    const { service, area } = extension;
    await damage({ password: PASSWORD });
    expect(await service.state({})).toMatchObject({ vault: "damaged" });
    expect(await service.rescueView({})).toMatchObject({ canGoBack: true, hasPassword: true });
    const before = structuredClone(area.data.pointer);
    expect(await codeOf(service.rescue({ password: "not the password" }))).toBe("wrong-password");
    expect(await codeOf(service.rescue({}))).not.toBe("");
    expect(area.data.pointer).toEqual(before);
    expect(await service.rescue({ password: PASSWORD })).toEqual({ isEarlier: true });
    expect(await names()).toEqual(["tester-one"]);
    await extension.add();
    await service.lock({});
    await service.unlock({ password: PASSWORD });
    expect(await names()).toHaveLength(2);
    expect(await service.rescue({ password: PASSWORD })).toEqual({ isEarlier: false });
  });

  test("goes back without a password if there is none", async () => {
    await damage({ noLocks: true });
    expect(await extension.service.rescue({})).toEqual({ isEarlier: true });
    expect(await names()).toEqual(["tester-one"]);
  });

  test("changes nothing if no version can be read, and wrong passwords still wait", async () => {
    const { service, area } = extension;
    await damage({ password: PASSWORD });
    for (const key of Object.keys(area.data)) {
      if (key.startsWith("record:vault:")) delete area.data[key];
    }
    const before = structuredClone(area.data);
    expect(await codeOf(service.rescue({ password: PASSWORD }))).toBe("damaged");
    expect(area.data).toEqual(before);
    delete area.data["record:header:1"];
    expect(await service.rescueView({})).toMatchObject({ canGoBack: false });
  });

  test("wrong passwords make the next attempt wait here too", async () => {
    const { service } = extension;
    await damage({ password: PASSWORD });
    for (let attempt = 0; attempt < 3; attempt++) await codeOf(service.rescue({ password: "no" }));
    expect(await codeOf(service.rescue({ password: PASSWORD }))).toBe("wait");
    expect((await service.state({})).waitUntil).not.toBeNull();
  });

  test("can be deleted to start again, but not while it is open", async () => {
    const { service, area } = extension;
    await service.setup({ password: PASSWORD });
    await extension.add();
    await service.setWorkbench({ on: true });
    const before = structuredClone(area.data);
    expect(await codeOf(service.startAgain({}))).toBe("invalid");
    expect(area.data).toEqual(before);
    await service.lock({});
    // Stopping halfway never looks like an empty vault while records are left.
    area.onWrite = () => {
      delete area.data.pointer;
      throw new Error("closed");
    };
    expect(await codeOf(service.startAgain({}))).not.toBe("");
    expect(await service.state({})).toMatchObject({ vault: "damaged" });
    area.onWrite = (_, apply) => apply();
    await service.startAgain({});
    expect(area.data).toEqual({});
    expect(await service.state({})).toMatchObject({ vault: "none", workbench: false });
    await service.setup({ password: "another password" });
    expect(await names()).toEqual([]);
  });

  test("can be deleted when it is damaged", async () => {
    await damage({ password: PASSWORD });
    await extension.service.startAgain({});
    expect(extension.area.data).toEqual({});
  });
});

test("a setup that could not be saved leaves nothing unlocked", async () => {
  extension.area.onWrite = () => {
    throw new Error("disk full");
  };
  expect(await codeOf(extension.service.setup({ password: PASSWORD }))).toBe("not-saved");
  extension.area.onWrite = (_, apply) => apply();
  expect(await extension.keeper.status()).toEqual({ versions: null });
  expect(await extension.service.state({})).toMatchObject({ vault: "none" });
});

test("short passwords and unusable accounts are refused", async () => {
  const { service } = extension;
  expect(await codeOf(service.setup({ password: "eleven char" }))).toBe("weak-password");
  await service.setup({ password: PASSWORD });
  const spaceId = (await service.view({})).spaces[0]?.id ?? "";
  const good = newAccount(spaceId);
  for (const change of [
    { spaceId: "unknown" },
    { type: "hotp" },
    { hash: "MD5" },
    { digits: 5 },
    { periodSeconds: 0 },
    { secret: "" },
    { secret: "not base64!" },
    { issuer: "", name: " " },
  ]) {
    const account = { ...good, ...change } as typeof good;
    expect(await codeOf(service.addAccount({ account })), JSON.stringify(change)).toBe("invalid");
  }
  expect((await service.view({})).accounts).toEqual([]);
});

test("a change that could not be saved is not shown", async () => {
  const { service, area } = extension;
  await service.setup({ password: PASSWORD });
  area.onWrite = () => {
    throw new Error("disk full");
  };
  expect(await codeOf(extension.add())).toBe("not-saved");
  expect((await service.view({})).accounts).toEqual([]);
  area.onWrite = (_, apply) => apply();
  await extension.add();
  expect((await service.view({})).accounts).toHaveLength(1);
});

test("the same secret is added twice only if the user insists, and the newest comes first", async () => {
  const { service } = extension;
  await service.setup({ password: PASSWORD });
  const first = await extension.add();
  const spaceId = (await service.view({})).spaces[0]?.id ?? "";
  const account = { ...newAccount(spaceId), issuer: "Second" };
  expect(await service.addAccount({ account })).toEqual({
    duplicateOf: { id: first, issuer: "Zebra Bank", name: "tester-one", space: "Personal" },
  });
  expect((await service.view({})).accounts).toHaveLength(1);
  await service.addAccount({ account, evenIfDuplicate: true });
  const issuers = (await service.view({})).accounts.map(({ issuer }) => issuer);
  expect(issuers).toEqual(["Second", "Zebra Bank"]);
});

test("changes from two pages at once are all kept", async () => {
  await extension.service.setup({ password: PASSWORD });
  await Promise.all([extension.add(), extension.add(), extension.add()]);
  expect((await extension.service.view({})).accounts).toHaveLength(3);
});

test("a service worker stopped right after saving loses nothing", async () => {
  await extension.service.setup({ password: PASSWORD });
  extension.beforeAnswer = async (command) => {
    if (command === "load") throw new Error("stopped");
  };
  await extension.add().catch(() => {});
  extension.beforeAnswer = async () => {};
  extension.service = extension.newService();
  expect((await extension.service.view({})).accounts).toHaveLength(1);
});

describe("locking", () => {
  test("during an unlock, the unlock does not finish", async () => {
    const { service } = extension;
    await service.setup({ password: PASSWORD });
    await service.lock({});
    const unlocking = codeOf(extension.keeper.unlock(await unlockRequest()));
    await extension.keeper.lock();
    expect(await unlocking).toBe("locked");
    expect(await service.state({})).toMatchObject({ vault: "locked" });
  });

  async function unlockRequest() {
    const storage = new SafeStorage(extension.area);
    const header = await storage.read("header");
    const vault = await storage.read("vault");
    return {
      password: PASSWORD,
      header: header?.content,
      vault: { version: vault?.version ?? 0, sealed: vault?.content as never },
      counters: null,
      history: null,
      autoLockMinutes: 5,
    };
  }

  test.each(["seal", "verify"])("just before %s, the change is not saved", async (moment) => {
    const { service } = extension;
    await service.setup({ password: PASSWORD });
    extension.beforeAnswer = async (command) => {
      if (command === moment) await extension.keeper.lock();
    };
    expect(await codeOf(extension.add())).toBe("locked");
    extension.beforeAnswer = async () => {};
    await service.unlock({ password: PASSWORD });
    expect((await service.view({})).accounts).toEqual([]);
  });

  test("after the time without use, and showing codes is not use", async () => {
    const { service } = extension;
    await service.setup({ password: PASSWORD });
    extension.wait(4 * MINUTE);
    await service.view({});
    extension.wait(MINUTE - 1);
    await service.view({});
    extension.wait(1);
    expect(await codeOf(service.view({}))).toBe("locked");
    expect(extension.notices).toBe(1);
  });

  test("an action starts the time again", async () => {
    const { service } = extension;
    await service.setup({ password: PASSWORD });
    extension.wait(4 * MINUTE);
    await service.touch({});
    extension.wait(4 * MINUTE);
    expect(await service.state({})).toMatchObject({ vault: "unlocked" });
  });

  test("the key goes when the time is up, even if nobody asks", async () => {
    await extension.service.setup({ password: PASSWORD });
    vi.useFakeTimers();
    await extension.service.touch({});
    extension.wait(5 * MINUTE);
    vi.advanceTimersByTime(5 * MINUTE);
    expect(extension.notices).toBe(1);
  });

  test("a timer that fires early tries again", async () => {
    await extension.service.setup({ password: PASSWORD });
    vi.useFakeTimers();
    await extension.service.touch({});
    extension.wait(5 * MINUTE - 10);
    vi.advanceTimersByTime(5 * MINUTE);
    expect(extension.notices).toBe(0);
    extension.wait(10);
    vi.advanceTimersByTime(10);
    expect(extension.notices).toBe(1);
  });

  test("after sleep, the clock is checked before anything is shown", async () => {
    await extension.service.setup({ password: PASSWORD });
    extension.clock += 5 * MINUTE;
    expect(await codeOf(extension.service.view({}))).toBe("locked");
  });

  test("setting the clock back does not add time", async () => {
    await extension.service.setup({ password: PASSWORD });
    extension.clock -= 60 * MINUTE;
    extension.elapsed += 5 * MINUTE;
    expect(await codeOf(extension.service.view({}))).toBe("locked");
  });

  test("a changed setting cannot keep the vault open for more than an hour", async () => {
    await extension.keeper.create({ password: PASSWORD, autoLockMinutes: 100_000 });
    extension.wait(60 * MINUTE);
    expect(await extension.keeper.status()).toEqual({ versions: null });
  });

  test("a keeper page that Chrome closed counts as locked", async () => {
    await extension.service.setup({ password: PASSWORD });
    await extension.add();
    extension.keeper = extension.newKeeper();
    expect(await extension.service.state({})).toMatchObject({ vault: "locked" });
    await extension.service.unlock({ password: PASSWORD });
    expect((await extension.service.view({})).accounts).toHaveLength(1);
  });
});

describe("wrong passwords", () => {
  const wrong = () => codeOf(extension.service.unlock({ password: "not the password" }));

  test("make each further attempt wait longer, up to five minutes", () => {
    const seconds = [0, 1, 2, 3, 4, 5, 8, 9, 10, 5000].map((count) => waitAfter(count) / 1000);
    expect(seconds).toEqual([0, 0, 0, 5, 10, 20, 160, 300, 300, 300]);
  });

  test("the wait survives a restart, blocks the right password, and ends", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: 1_000_000 });
    const { service } = extension;
    await service.setup({ password: PASSWORD });
    await service.lock({});
    for (let attempt = 0; attempt < 3; attempt++) expect(await wrong()).toBe("wrong-password");

    extension.service = extension.newService();
    expect(await extension.service.state({})).toMatchObject({
      vault: "locked",
      waitUntil: 1_005_000,
    });
    expect(await codeOf(extension.service.unlock({ password: PASSWORD }))).toBe("wait");

    // Setting the clock back must not lock the user out for longer than the wait.
    vi.setSystemTime(1000);
    expect(await extension.service.state({})).toMatchObject({ vault: "locked", waitUntil: 6000 });

    vi.setSystemTime(1_005_000);
    await extension.service.unlock({ password: PASSWORD });
    await extension.service.lock({});
    expect(await extension.service.state({})).toMatchObject({ vault: "locked", waitUntil: null });
  });

  test("closing the browser during an attempt still counts it", async () => {
    await extension.service.setup({ password: PASSWORD });
    await extension.service.lock({});
    const { wrong: before } = await extension.device.attempts();
    extension.beforeAnswer = (command) =>
      command === "unlock" ? new Promise(() => {}) : Promise.resolve();
    void extension.service.unlock({ password: PASSWORD });
    await vi.waitFor(async () =>
      expect((await extension.device.attempts()).wrong).toBe(before + 1),
    );
  });
});

test("unexpected device settings fall back to the default", async () => {
  const area = new TestArea();
  const device = new DeviceSettings(area);
  for (const each of [undefined, null, "x", { autoLockMinutes: 0 }, { autoLockMinutes: 9999 }]) {
    area.data = { device: each };
    expect(await device.autoLockMinutes()).toBe(5);
    expect(await device.attempts()).toEqual({ wrong: 0, at: 0 });
  }
  area.data = {
    device: { autoLockMinutes: 30, attempts: { wrong: -4, at: "x" }, lastSpace: 7 },
  };
  expect(await device.lastSpace()).toBeNull();
  expect(await device.autoLockMinutes()).toBe(30);
  expect(await device.attempts()).toEqual({ wrong: 0, at: 0 });
});

describe("editing and deleting", () => {
  const list = async () => (await extension.service.view({})).accounts;
  let id: string;
  beforeEach(async () => {
    await extension.service.setup({ password: PASSWORD });
    id = await extension.add();
  });

  test("changes only what was given, and survives locking", async () => {
    await extension.add();
    const { service } = extension;
    await service.editAccount({ id, changes: { name: "renamed", pinned: true } });
    await service.editAccount({ id, changes: { issuer: "Other Bank" } });
    await service.lock({});
    await service.unlock({ password: PASSWORD });
    expect(await list()).toMatchObject([
      { id, issuer: "Other Bank", name: "renamed", pinned: true, code: "94287082" },
      { issuer: "Zebra Bank", name: "tester-one", pinned: false },
    ]);
  });

  test("a preview shows the code of new settings and changes nothing", async () => {
    const changes = { digits: 6 } as const;
    const preview = await extension.service.previewCode({ id, changes });
    expect(preview).toEqual({ code: "287082", codeEndsAt: 60_000 });
    expect((await list())[0]?.code).toBe("94287082");
    await extension.service.editAccount({ id, changes });
    expect((await list())[0]?.code).toBe("287082");
  });

  test("saving without a change uses up no undo copy", async () => {
    const before = structuredClone(extension.area.data);
    await extension.service.editAccount({ id, changes: { name: "tester-one" } });
    expect(extension.area.data).toEqual(before);
  });

  test("the secret, the id and unknown fields cannot be changed", async () => {
    const sneaky = { id: "x", secret: "AAAA", extra: 1, name: "n" };
    await extension.service.editAccount({ id, changes: sneaky });
    expect(await list()).toMatchObject([{ id, name: "n", code: "94287082" }]);
    expect(JSON.stringify(await list())).not.toContain("extra");
  });

  test("unusable changes are refused", async () => {
    const bad = [
      { issuer: "", name: "" },
      { periodSeconds: 0 },
      { digits: 9 },
      { hash: "MD5" },
      { pinned: "yes" },
      null,
    ];
    for (const changes of bad) {
      const request = { id, changes: changes as object };
      expect(await codeOf(extension.service.editAccount(request))).toBe("invalid");
      expect(await codeOf(extension.service.previewCode(request))).toBe("invalid");
    }
    expect(await list()).toMatchObject([{ name: "tester-one", code: "94287082" }]);
  });

  test("deleting removes one account, and a deleted one is reported", async () => {
    const other = await extension.add();
    const { service } = extension;
    await service.deleteAccount({ id });
    expect((await list()).map((account) => account.id)).toEqual([other]);
    expect(await codeOf(service.deleteAccount({ id }))).toBe("not-found");
    expect(await codeOf(service.editAccount({ id, changes: { name: "n" } }))).toBe("not-found");
    expect(await codeOf(service.previewCode({ id, changes: {} }))).toBe("not-found");
    // The version from before is still there, encrypted, for the undo list.
    expect(await new SafeStorage(extension.area).undoVersions()).toHaveLength(3);
  });

  test("a deletion that could not be saved deletes nothing", async () => {
    extension.area.onWrite = () => {
      throw new Error("full");
    };
    expect(await codeOf(extension.service.deleteAccount({ id }))).toBe("not-saved");
    extension.area.onWrite = (_, apply) => apply();
    expect(await list()).toHaveLength(1);
  });

  test("nothing works while locked", async () => {
    const { service } = extension;
    await service.lock({});
    expect(await codeOf(service.editAccount({ id, changes: {} }))).toBe("locked");
    expect(await codeOf(service.deleteAccount({ id }))).toBe("locked");
    expect(await codeOf(service.previewCode({ id, changes: {} }))).toBe("locked");
  });
});

describe("the recovery key", () => {
  const NEW = "another invented password";
  let key: string;
  let next: string;
  beforeEach(async () => {
    [key, next] = [await newRecoveryKey(), await newRecoveryKey()];
    await extension.service.setup({ password: PASSWORD, recoveryKey: key });
    await extension.add();
    await extension.service.lock({});
  });
  const recover = (recoveryKey: string, newRecoveryKey: string) =>
    extension.service.recover({ recoveryKey, newPassword: NEW, newRecoveryKey });

  test("gets back in, replaces the password and itself, and keeps the accounts", async () => {
    const { service } = extension;
    expect(await service.state({})).toMatchObject({ vault: "locked", hasRecoveryKey: true });
    await recover(key, next);
    expect(await service.state({})).toMatchObject({ vault: "unlocked", hasRecoveryKey: true });
    expect((await service.view({})).accounts).toHaveLength(1);
    // The keeper and storage still agree, so further changes can be saved.
    await extension.add();
    await service.lock({});

    expect(await codeOf(service.unlock({ password: PASSWORD }))).toBe("wrong-password");
    expect(await codeOf(recover(key, await newRecoveryKey()))).toBe("wrong-recovery-key");
    await service.unlock({ password: NEW });
    expect((await service.view({})).accounts).toHaveLength(2);
    await service.lock({});
    await service.checkRecoveryKey({ recoveryKey: next });
  });

  test("checking it unlocks and changes nothing", async () => {
    const before = structuredClone(extension.area.data);
    await extension.service.checkRecoveryKey({ recoveryKey: key });
    expect(await codeOf(extension.service.checkRecoveryKey({ recoveryKey: next }))).toBe(
      "wrong-recovery-key",
    );
    expect(await codeOf(extension.service.checkRecoveryKey({ recoveryKey: "x" }))).toBe("invalid");
    expect(await extension.service.state({})).toMatchObject({ vault: "locked" });
    expect(extension.area.data).toEqual(before);
  });

  test("works during the wait after wrong passwords, and ends it", async () => {
    await extension.device.setAttempts({ wrong: 9, at: Date.now() });
    expect(await codeOf(extension.service.unlock({ password: PASSWORD }))).toBe("wait");
    await recover(key, next);
    await extension.service.lock({});
    await extension.service.unlock({ password: NEW });
  });

  test("a recovery that could not be saved leaves the old password and key working", async () => {
    // Stopping at every write must leave one complete set of locks.
    for (const failing of [1, 2]) {
      let writes = 0;
      extension.area.onWrite = (_, apply) => {
        if (++writes === failing) throw new Error("full");
        apply();
      };
      expect(await codeOf(recover(key, next))).toBe("not-saved");
      extension.area.onWrite = (_, apply) => apply();
      expect(await extension.service.state({})).toMatchObject({ vault: "locked" });
      await extension.service.checkRecoveryKey({ recoveryKey: key });
      await extension.service.unlock({ password: PASSWORD });
      await extension.service.lock({});
    }
  });

  test("a browser closed during recovery opens with the old or the new locks", async () => {
    const start = structuredClone(extension.area.data);
    const outcomes = [];
    for (let stopAt = 1; stopAt <= 4; stopAt++) {
      extension.area.data = structuredClone(start);
      let writes = 0;
      extension.area.onWrite = (_, apply) => {
        if (++writes < stopAt) apply();
        else throw new Error("closed");
      };
      await recover(key, next).catch(() => {});
      extension.area.onWrite = (_, apply) => apply();
      await extension.keeper.lock();
      extension.service = extension.newService();
      const opens = async (password: string) => {
        await extension.device.setAttempts({ wrong: 0, at: 0 });
        return (await codeOf(extension.service.unlock({ password }))) === "no error";
      };
      const [old, fresh] = [await opens(PASSWORD), await opens(NEW)];
      expect(old).not.toBe(fresh);
      outcomes.push(fresh);
    }
    expect(outcomes).toContain(true);
    expect(outcomes).toContain(false);
  });

  test("no key is stored or answered, and a vault without one says so", async () => {
    await recover(key, next);
    const seen = JSON.stringify([extension.area.data, extension.answers]);
    for (const secret of [key, next, NEW]) expect(seen).not.toContain(secret);

    extension = new TestExtension();
    await extension.service.setup({ password: PASSWORD });
    expect(await extension.service.state({})).toMatchObject({ hasRecoveryKey: false });
    expect(await codeOf(recover(key, next))).toBe("wrong-recovery-key");
  });

  test("a weak new password or a mistyped key changes nothing", async () => {
    const request = { recoveryKey: key, newPassword: "short", newRecoveryKey: next };
    expect(await codeOf(extension.service.recover(request))).toBe("weak-password");
    expect(await codeOf(recover(key, "mistyped"))).toBe("invalid");
    await extension.service.unlock({ password: PASSWORD });
  });
});

describe("settings", () => {
  const NEW = "another invented password";
  const WRONG = "not the password";
  let key: string;
  let next: string;
  beforeEach(async () => {
    [key, next] = [await newRecoveryKey(), await newRecoveryKey()];
    await extension.service.setup({ password: PASSWORD, recoveryKey: key });
    await extension.add();
  });
  const opensWith = async (password: string) => {
    await extension.service.lock({});
    await extension.device.setAttempts({ wrong: 0, at: 0 });
    return codeOf(extension.service.unlock({ password }));
  };
  const keyOpens = (recoveryKey: string) =>
    codeOf(extension.service.checkRecoveryKey({ recoveryKey }));

  test("a new password replaces the old one, and the recovery key and accounts stay", async () => {
    const { service } = extension;
    await service.changeLocks({ password: PASSWORD, newPassword: NEW });
    // The vault stays open, and further changes can be saved.
    await extension.add();
    expect(await opensWith(PASSWORD)).toBe("wrong-password");
    expect(await opensWith(NEW)).toBe("no error");
    expect((await service.view({})).accounts).toHaveLength(2);
    expect(await keyOpens(key)).toBe("no error");
    const seen = JSON.stringify([extension.area.data, extension.answers]);
    for (const secret of [key, PASSWORD, NEW]) expect(seen).not.toContain(secret);
  });

  test("a new recovery key replaces the old one, and it can be turned off", async () => {
    const { service } = extension;
    await service.changeLocks({ password: PASSWORD, newRecoveryKey: next });
    expect([await keyOpens(key), await keyOpens(next)]).toEqual(["wrong-recovery-key", "no error"]);
    await service.changeLocks({ password: PASSWORD, newRecoveryKey: null });
    expect(await keyOpens(next)).toBe("wrong-recovery-key");
    expect(await service.state({})).toMatchObject({ vault: "unlocked", hasRecoveryKey: false });
    expect(await opensWith(PASSWORD)).toBe("no error");
  });

  test("each change needs the password and an open vault", async () => {
    const { service } = extension;
    const before = structuredClone(extension.area.data);
    const changes = () => [
      () => service.checkProof({ password: WRONG }),
      () => service.changeLocks({ password: WRONG, newPassword: NEW }),
      () => service.setAutoLock({ minutes: 60, password: WRONG }),
    ];
    for (const change of changes()) expect(await codeOf(change())).toBe("wrong-password");
    // These were three wrong passwords, so the right one has to wait as well.
    expect(await codeOf(service.checkProof({ password: PASSWORD }))).toBe("wait");
    expect((await service.state({})).waitUntil).not.toBeNull();
    await extension.device.setAttempts({ wrong: 0, at: 0 });

    const weak = { password: PASSWORD, newPassword: "short" };
    expect(await codeOf(service.changeLocks(weak))).toBe("weak-password");
    const mistyped = { password: PASSWORD, newRecoveryKey: "mistyped" };
    expect(await codeOf(service.changeLocks(mistyped))).toBe("invalid");
    await service.lock({});
    for (const change of changes()) expect(await codeOf(change())).toBe("locked");
    expect(await codeOf(service.setAutoLock({ minutes: 1 }))).toBe("locked");
    expect(extension.area.data).toEqual(before);
    expect(await extension.device.autoLockMinutes()).toBe(5);
  });

  test("a browser closed or a full disk during a change leaves one working set", async () => {
    const start = structuredClone(extension.area.data);
    const outcomes = [];
    for (let stopAt = 1; stopAt <= 4; stopAt++) {
      extension.area.data = structuredClone(start);
      let writes = 0;
      extension.area.onWrite = (_, apply) => {
        if (++writes < stopAt) apply();
        else throw new Error("closed");
      };
      const request = { password: PASSWORD, newPassword: NEW, newRecoveryKey: next };
      const result = await codeOf(extension.service.changeLocks(request));
      extension.area.onWrite = (_, apply) => apply();
      // Not saving is no reason to lock, because the old locks still count.
      expect(await extension.service.state({})).toMatchObject({ vault: "unlocked" });
      extension.service = extension.newService();
      const isNew = (await opensWith(NEW)) === "no error";
      expect(result).toBe(isNew ? "no error" : "not-saved");
      expect(await opensWith(PASSWORD)).toBe(isNew ? "wrong-password" : "no error");
      expect(await keyOpens(isNew ? next : key)).toBe("no error");
      expect(await keyOpens(isNew ? key : next)).toBe("wrong-recovery-key");
      expect(await opensWith(isNew ? NEW : PASSWORD)).toBe("no error");
      outcomes.push(isNew);
    }
    expect(outcomes).toContain(true);
    expect(outcomes).toContain(false);
  });

  test("locking during a change stops it", async () => {
    const before = structuredClone(extension.area.data);
    const changing = codeOf(
      extension.service.changeLocks({ password: PASSWORD, newPassword: NEW }),
    );
    extension.beforeAnswer = async (command) => {
      // A moment later, so that the change is under way.
      if (command === "changeLocks") setTimeout(() => extension.keeper.lock(), 0);
    };
    expect(await changing).toBe("locked");
    expect(extension.area.data).toEqual(before);
  });

  test("a shorter auto-lock time needs no password, a longer one does", async () => {
    const { service } = extension;
    await service.setAutoLock({ minutes: 1 });
    expect(await service.state({})).toMatchObject({ autoLockMinutes: 1 });
    expect(await codeOf(service.setAutoLock({ minutes: 15 }))).toBe("password-needed");
    for (const minutes of [0, 7, 600]) {
      expect(await codeOf(service.setAutoLock({ minutes, password: PASSWORD }))).toBe("invalid");
    }
    // It counts at once, not from the next unlock.
    extension.wait(MINUTE);
    expect(await service.state({})).toMatchObject({ vault: "locked" });

    await service.unlock({ password: PASSWORD });
    await service.setAutoLock({ minutes: 15, password: PASSWORD });
    extension.wait(14 * MINUTE);
    expect(await service.state({})).toMatchObject({ vault: "unlocked", autoLockMinutes: 15 });
    extension.wait(MINUTE);
    expect(await service.state({})).toMatchObject({ vault: "locked" });
  });
});

describe("counter-based codes", () => {
  /** The codes for counters 0 to 4, as published in RFC 4226. */
  const CODES = ["755224", "287082", "359152", "969429", "338314"];
  let id: string;
  beforeEach(async () => {
    await extension.service.setup({ password: PASSWORD });
    id = await addCounted(0);
  });
  const addCounted = async (counter: number) => {
    const { spaces } = await extension.service.view({});
    const { periodSeconds: _, ...rest } = newAccount(spaces[0]?.id ?? "");
    const account = { ...rest, type: "hotp", digits: 6, counter } as const;
    const reply = await extension.service.addAccount({ account, evenIfDuplicate: true });
    return "added" in reply ? reply.added : "";
  };
  const shown = async () =>
    (await extension.service.view({})).accounts.find((account) => account.id === id)?.code;
  const next = async () => {
    await extension.service.newCode({ id });
    return shown();
  };
  const relock = async () => {
    await extension.service.lock({});
    await extension.service.unlock({ password: PASSWORD });
  };

  test("a code shows only when asked for, goes with a lock, and never comes twice", async () => {
    expect(await shown()).toBe("");
    expect(await next()).toBe(CODES[0]);
    extension.wait(MINUTE);
    expect(await shown()).toBe(CODES[0]);
    expect(await next()).toBe(CODES[1]);
    await relock();
    expect(await shown()).toBe("");
    expect(await next()).toBe(CODES[2]);
    // Accounts count separately, and other changes leave the counters alone.
    const first = id;
    id = await addCounted(1);
    expect(await next()).toBe(CODES[1]);
    id = first;
    await extension.service.editAccount({ id, changes: { name: "renamed" } });
    expect(await shown()).toBe(CODES[2]);
    expect(await next()).toBe(CODES[3]);
    // A link to another app goes on from here, and showing it uses up no code.
    const { link } = await extension.service.showSecret({ id, password: PASSWORD });
    expect(link).toContain("otpauth://hotp/");
    expect(link).toContain("&counter=4");
    expect(await next()).toBe(CODES[4]);
  });

  test("stopping at any write may skip a code, but shows none before it is saved", async () => {
    await next();
    const start = structuredClone(extension.area.data);
    for (let stopAt = 1; stopAt <= 4; stopAt++) {
      extension.area.data = structuredClone(start);
      await relock();
      let writes = 0;
      extension.area.onWrite = (_, apply) => {
        if (++writes < stopAt) apply();
        else throw new Error("closed");
      };
      const result = await codeOf(extension.service.newCode({ id }));
      extension.area.onWrite = (_, apply) => apply();
      const isSaved = result === "no error";
      expect(await shown()).toBe(isSaved ? CODES[1] : "");
      extension.service = extension.newService();
      await relock();
      expect(await next()).toBe(isSaved ? CODES[2] : CODES[1]);
    }
  });

  test("an account and its first counter are saved together or not at all", async () => {
    const before = structuredClone(extension.area.data);
    for (const failing of [1, 2, 3]) {
      let writes = 0;
      extension.area.onWrite = (_, apply) => {
        if (++writes === failing) throw new Error("full");
        apply();
      };
      expect(await codeOf(addCounted(5))).toBe("not-saved");
      extension.area.onWrite = (_, apply) => apply();
      expect(extension.area.data).toEqual(before);
    }
  });

  test("other locks open the counters too, and storage holds nothing readable", async () => {
    await next();
    const newPassword = "another invented password";
    await extension.service.changeLocks({ password: PASSWORD, newPassword });
    await extension.service.lock({});
    await extension.service.unlock({ password: newPassword });
    expect(await next()).toBe(CODES[1]);
    expect(JSON.stringify(extension.area.data)).not.toContain(id);
  });

  test("a wrong type, counter or preview is refused, and a lost counter is reported", async () => {
    const timed = await extension.add();
    expect(await codeOf(extension.service.newCode({ id: timed }))).toBe("invalid");
    expect(await codeOf(extension.service.newCode({ id: "gone" }))).toBe("not-found");
    expect(await codeOf(extension.service.previewCode({ id, changes: {} }))).toBe("invalid");
    for (const counter of [-1, 1.5, Number.NaN]) {
      expect(await codeOf(addCounted(counter))).toBe("invalid");
    }
    const pointer = extension.area.data.pointer as { current: Record<string, number> };
    delete pointer.current.counters;
    expect(await codeOf(extension.service.newCode({ id }))).toBe("damaged");
  });
});

describe("spaces", () => {
  const view = () => extension.service.view({});
  const change = (value: SpaceChange) => extension.service.changeSpaces({ change: value });
  const names = async () => (await view()).spaces.map(({ name }) => name);
  const [green = "", blue = ""] = SPACE_COLORS;
  let personal: string;
  let work: string;
  beforeEach(async () => {
    await extension.service.setup({ password: PASSWORD });
    await change({ kind: "add", name: " Work ", color: blue });
    [personal = "", work = ""] = (await view()).spaces.map(({ id }) => id);
  });

  test("are created, renamed, coloured and ordered, and survive locking", async () => {
    await change({ kind: "add", name: "Project", color: green });
    await change({ kind: "edit", id: work, name: "Office", color: green });
    await change({ kind: "order", id: work, to: 0 });
    await change({ kind: "order", id: personal, to: 2 });
    await extension.service.lock({});
    await extension.service.unlock({ password: PASSWORD });
    expect(await names()).toEqual(["Office", "Project", "Personal"]);
    expect((await view()).spaces[0]).toEqual({ id: work, name: "Office", color: green });
  });

  test("accounts move alone, together, and with a deleted space", async () => {
    const { service } = extension;
    const ids = [await extension.add(), await extension.add(), await extension.add()];
    const where = async () => {
      const { accounts } = await view();
      return ids.map((id) => accounts.find((account) => account.id === id)?.spaceId);
    };
    const before = (await view()).accounts;
    await service.editAccount({ id: ids[0] ?? "", changes: { spaceId: work } });
    expect(await where()).toEqual([work, personal, personal]);
    await change({ kind: "move-accounts", accounts: ids.slice(1), to: work });
    expect(await where()).toEqual([work, work, work]);
    await change({ kind: "move-accounts", accounts: ids.slice(0, 1), to: personal });
    await change({ kind: "delete", id: work, moveTo: personal });
    expect(await where()).toEqual([personal, personal, personal]);
    // Nothing but the space has changed on the way.
    expect((await view()).accounts).toEqual(before);
    expect(await names()).toEqual(["Personal"]);
  });

  test("accounts are put in another order, with pinned ones first", async () => {
    const { service, area } = extension;
    const ids: string[] = [];
    for (let index = 0; index < 5; index++) ids.push(await extension.add());
    const [a = "", b = "", other = "", c = "", pinned = ""] = ids;
    await change({ kind: "move-accounts", accounts: [other], to: work });
    await service.editAccount({ id: pinned, changes: { pinned: true } });
    const listed = async () => (await view()).accounts.map(({ id }) => id);
    expect(await listed()).toEqual([pinned, c, other, b, a]);
    const { missing } = (await view()).backup;

    await change({ kind: "order-accounts", id: personal, accounts: [a, pinned, c, b] });
    // The account of the other space keeps its place in the list of all spaces.
    expect(await listed()).toEqual([pinned, a, other, c, b]);
    expect((await view()).backup.missing).toBe(missing);
    const { writes } = area;
    await change({ kind: "order-accounts", id: personal, accounts: [pinned, a, c, b] });
    expect(area.writes).toBe(writes);
    // Made in another tab with an older list, or not a list of this space at all.
    for (const accounts of [[pinned, a, c], [pinned, a, c, c], [pinned, a, c, other], []]) {
      expect(await codeOf(change({ kind: "order-accounts", id: personal, accounts }))).toBe(
        "invalid",
      );
    }
    const newest = await extension.add();
    expect(await listed()).toEqual([pinned, newest, a, other, c, b]);
    await service.editAccount({ id: pinned, changes: { pinned: false } });
    expect((await listed())[0]).not.toBe(b);
  });

  test("deleting a space with its accounts leaves the others alone", async () => {
    const [mine, theirs] = [await extension.add(), await extension.add()];
    await change({ kind: "move-accounts", accounts: [theirs], to: work });
    await change({ kind: "delete", id: work, moveTo: null });
    expect((await view()).accounts.map(({ id }) => id)).toEqual([mine]);
  });

  test("unusable changes are refused, and change nothing", async () => {
    const id = await extension.add();
    const writes = extension.area.writes;
    for (const bad of [
      { kind: "add", name: "  ", color: green },
      { kind: "add", name: "x".repeat(41), color: green },
      { kind: "add", name: "personal", color: green },
      { kind: "add", name: "New", color: "url(x)" },
      { kind: "edit", id: work, name: "PERSONAL", color: green },
      { kind: "edit", id: "unknown", name: "New", color: green },
      { kind: "order", id: work, to: 2 },
      { kind: "order", id: work, to: -1 },
      { kind: "delete", id: work, moveTo: work },
      { kind: "delete", id: work, moveTo: "unknown" },
      { kind: "move-accounts", accounts: [id], to: "unknown" },
      { kind: "unknown" },
    ]) {
      expect(await codeOf(change(bad as SpaceChange)), JSON.stringify(bad)).toBe("invalid");
    }
    expect(
      await codeOf(extension.service.editAccount({ id, changes: { spaceId: "unknown" } })),
    ).toBe("invalid");
    // Saving the same again is no change either.
    await change({ kind: "edit", id: work, name: "Work", color: blue });
    expect(extension.area.writes).toBe(writes);
    await change({ kind: "delete", id: work, moveTo: null });
    expect(await codeOf(change({ kind: "delete", id: personal, moveTo: null }))).toBe("invalid");
    expect(await names()).toEqual(["Personal"]);
  });

  test("the last one shown is remembered, and nothing works while locked", async () => {
    const { service } = extension;
    expect((await service.state({})).lastSpace).toBeNull();
    await service.setLastSpace({ id: work });
    await service.setAutoLock({ minutes: 1 });
    await service.lock({});
    expect((await service.state({})).lastSpace).toBe(work);
    expect(await codeOf(service.setLastSpace({ id: null }))).toBe("locked");
    expect(await codeOf(change({ kind: "delete", id: work, moveTo: null }))).toBe("locked");
  });
});

describe("a passkey", () => {
  const newPasskey = {
    credentialId: toBase64(randomBytes(20)),
    question: toBase64(randomBytes(32)),
    secret: toBase64(randomBytes(32)),
  };
  const { secret, ...place } = newPasskey;

  test("is turned on with the password, unlocks, and is turned off again", async () => {
    const { service } = extension;
    await service.setup({ password: PASSWORD });
    await extension.add();
    expect(await codeOf(service.changeLocks({ password: "wrong", newPasskey }))).toBe(
      "wrong-password",
    );
    expect(await service.state({})).toMatchObject({ passkey: null });
    await service.changeLocks({ password: PASSWORD, newPasskey });
    expect(await service.state({})).toMatchObject({ passkey: place, isPasswordDue: false });
    expect(JSON.stringify([extension.answers, extension.area])).not.toContain(secret);

    await service.lock({});
    const other = toBase64(randomBytes(32));
    expect(await codeOf(service.unlockWithPasskey({ secret: other }))).toBe("wrong-passkey");
    expect(await codeOf(service.unlockWithPasskey({ secret: "AAAA" }))).toBe("invalid");
    expect(await service.state({})).toMatchObject({ vault: "locked" });
    await service.unlockWithPasskey({ secret });
    expect((await service.view({})).accounts).toHaveLength(1);

    await service.changeLocks({ password: PASSWORD, newPasskey: null });
    await service.lock({});
    expect(await service.state({})).toMatchObject({ passkey: null });
    expect(await codeOf(service.unlockWithPasskey({ secret }))).toBe("wrong-passkey");
  });

  test("gives way to the password after two weeks", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { service } = extension;
    const day = 24 * 60 * MINUTE;
    await service.setup({ password: PASSWORD });
    await service.changeLocks({ password: PASSWORD, newPasskey });
    await service.lock({});
    const start = Date.now();
    vi.setSystemTime(start + 13 * day);
    await service.unlockWithPasskey({ secret });
    await service.lock({});
    // Using the passkey does not start the two weeks again.
    vi.setSystemTime(start + 14 * day + MINUTE);
    expect(await service.state({})).toMatchObject({ isPasswordDue: true });
    expect(await codeOf(service.unlockWithPasskey({ secret }))).toBe("password-needed");
    // A clock set back does not help.
    vi.setSystemTime(start - day);
    expect(await codeOf(service.unlockWithPasskey({ secret }))).toBe("password-needed");
    vi.setSystemTime(start + 15 * day);
    await service.unlock({ password: PASSWORD });
    await service.lock({});
    await service.unlockWithPasskey({ secret });
    expect(await service.state({})).toMatchObject({ vault: "unlocked" });
  });

  test("works while wrong passwords have to wait, without shortening the wait", async () => {
    const { service } = extension;
    await service.setup({ password: PASSWORD });
    await service.changeLocks({ password: PASSWORD, newPasskey });
    await service.lock({});
    while ((await codeOf(service.unlock({ password: "wrong" }))) !== "wait");
    await service.unlockWithPasskey({ secret });
    await service.lock({});
    expect(await codeOf(service.unlock({ password: PASSWORD }))).toBe("wait");
  });
});

describe("without a password", () => {
  const recoveryKey = newRecoveryKey();
  const passkey = {
    credentialId: toBase64(randomBytes(20)),
    question: toBase64(randomBytes(32)),
    secret: toBase64(randomBytes(32)),
  };
  const { secret, ...place } = passkey;
  const HOUR = 60 * MINUTE;

  test("a vault without locks never locks, and opens by itself", async () => {
    const { service } = extension;
    expect(await codeOf(service.setup({}))).toBe("invalid");
    expect(await service.state({})).toMatchObject({ vault: "none" });
    await service.setup({ noLocks: true });
    const id = await extension.add();
    await service.lock({});
    extension.wait(24 * HOUR);
    expect(extension.notices).toBe(0);
    expect(await service.state({})).toMatchObject({
      ...{ vault: "unlocked", hasPassword: false, passkey: null, isPasswordDue: false },
    });
    expect(await service.showSecret({ id })).toHaveProperty("secret");
    // As after a restart of Chrome.
    extension.keeper = extension.newKeeper();
    extension.service = extension.newService();
    expect((await extension.service.view({})).accounts).toHaveLength(1);
    expect(await codeOf(extension.service.setAutoLock({ minutes: 1 }))).toBe("invalid");
  });

  test("a password added later locks everything with a new key", async () => {
    const { service, area } = extension;
    await service.setup({ noLocks: true });
    await extension.add();
    await extension.add();
    const storage = new SafeStorage(area);
    expect(await storage.undoVersions()).toHaveLength(2);
    const before = (await storage.read("header"))?.content as { open: { key: string } };
    await service.changeLocks({ newPassword: PASSWORD });
    // Nothing that is still stored opens with the key that lay open.
    expect(await storage.undoVersions()).toHaveLength(0);
    expect(JSON.stringify(await area.get(null))).not.toContain(before.open.key);
    expect((await service.view({})).accounts).toHaveLength(2);
    await extension.add();
    extension.wait(6 * MINUTE);
    expect(await service.state({})).toMatchObject({ vault: "locked", hasPassword: true });
    await service.unlock({ password: PASSWORD });
    expect((await service.view({})).accounts).toHaveLength(3);
  });

  test("a change of locks that can't be saved leaves the open vault as it was", async () => {
    const { service, area } = extension;
    await service.setup({ noLocks: true });
    await extension.add();
    const set = area.set.bind(area);
    area.set = async (items) => {
      if ("pointer" in items) throw new Error("No space");
      return set(items);
    };
    expect(await codeOf(service.changeLocks({ newPassword: PASSWORD }))).toBe("not-saved");
    area.set = set;
    await extension.add();
    extension.keeper = extension.newKeeper();
    extension.service = extension.newService();
    expect(await extension.service.state({})).toMatchObject({ hasPassword: false });
    expect((await extension.service.view({})).accounts).toHaveLength(2);
  });

  test("the password is removed only with the password", async () => {
    const { service } = extension;
    await service.setup({ password: PASSWORD, recoveryKey: await recoveryKey });
    await extension.add();
    expect(await codeOf(service.changeLocks({ noLocks: true }))).toBe("password-needed");
    expect(await codeOf(service.changeLocks({ password: PASSWORD, newPassword: null }))).toBe(
      "invalid",
    );
    await service.changeLocks({ password: PASSWORD, noLocks: true });
    expect(await service.state({})).toMatchObject({ hasPassword: false, hasRecoveryKey: false });
    extension.wait(24 * HOUR);
    expect((await service.view({})).accounts).toHaveLength(1);
  });

  test("a passkey alone unlocks and confirms, and needs a recovery key", async () => {
    const { service } = extension;
    expect(await codeOf(service.setup({ passkey }))).toBe("invalid");
    const key = await recoveryKey;
    await service.setup({ passkey, recoveryKey: key });
    const id = await extension.add();
    expect(await service.state({})).toMatchObject({ hasPassword: false, passkey: place });
    expect(await codeOf(service.showSecret({ id }))).not.toBe("no error");
    expect(await service.showSecret({ id, passkeySecret: secret })).toHaveProperty("secret");
    expect(await codeOf(service.setAutoLock({ minutes: 60 }))).toBe("password-needed");
    await service.setAutoLock({ minutes: 60, passkeySecret: secret });

    await service.lock({});
    expect(await service.state({})).toMatchObject({ vault: "locked", isPasswordDue: false });
    expect(await codeOf(service.unlock({ password: PASSWORD }))).toBe("wrong-password");
    await service.unlockWithPasskey({ secret });
    await service.lock({});
    await service.recover({
      ...{ recoveryKey: key, newPassword: PASSWORD, newRecoveryKey: await newRecoveryKey() },
    });
    expect(await service.state({})).toMatchObject({ vault: "unlocked", hasPassword: true });
    // With a password, a fingerprint is no longer enough.
    expect(await codeOf(service.showSecret({ id, passkeySecret: secret }))).toBe("password-needed");
  });
});

describe("backup", () => {
  const passphrase = "invented backup passphrase";
  const all = { space: null, passphrase, withRecoveryKey: false };

  test("is made only with proof, and counts only after it was checked", async () => {
    const { service } = extension;
    await service.setup({ password: PASSWORD });
    const password = PASSWORD;
    expect(await codeOf(service.makeBackup({ ...all, password }))).toBe("invalid");
    await extension.add();
    await extension.add();
    expect(await codeOf(service.makeBackup(all))).toBe("password-needed");
    expect(await codeOf(service.makeBackup({ ...all, password: "wrong" }))).toBe("wrong-password");
    const short = { ...all, passphrase: "short", password };
    expect(await codeOf(service.makeBackup(short))).toBe("weak-password");

    const { file } = await service.makeBackup({ ...all, password });
    expect((await service.view({})).backup).toEqual({ missing: 2, checkedAt: null });
    const answers = JSON.stringify(extension.answers);
    expect(answers).not.toContain(newAccount("").secret);
    expect(answers).not.toContain(passphrase);

    const wrong = { file, passphrase: "another passphrase" };
    expect(await codeOf(service.checkBackup(wrong))).toBe("backup-not-opened");
    // The passphrase of a file has nothing to do with the vault's password.
    expect((await service.state({})).waitUntil).toBe(null);
    expect(await codeOf(service.checkBackup({ file: "{}", passphrase }))).toBe("not-a-backup");
    expect((await service.view({})).backup.missing).toBe(2);

    expect(await service.checkBackup({ file, passphrase })).toEqual({ matching: 2, total: 2 });
    const checkedAt = new Date(extension.clock).toISOString();
    expect((await service.view({})).backup).toEqual({ missing: 0, checkedAt });
    await service.lock({});
    expect(await codeOf(service.checkBackup({ file, passphrase }))).toBe("locked");
    expect(await codeOf(service.makeBackup({ ...all, password }))).toBe("locked");
    await service.unlock({ password });
    expect((await service.view({})).backup).toEqual({ missing: 0, checkedAt });
  });

  test("a new account or other code settings need a new backup", async () => {
    const { service } = extension;
    await service.setup({ password: PASSWORD });
    const id = await extension.add();
    const { file } = await service.makeBackup({ ...all, password: PASSWORD });
    await service.checkBackup({ file, passphrase });
    await service.editAccount({ id, changes: { pinned: true } });
    expect((await service.view({})).backup.missing).toBe(0);
    await service.editAccount({ id, changes: { digits: 6 } });
    expect((await service.view({})).backup.missing).toBe(1);
    expect(await service.checkBackup({ file, passphrase })).toEqual({ matching: 0, total: 1 });
    expect((await service.view({})).backup.missing).toBe(1);
    await service.editAccount({ id, changes: { digits: 8 } });
    await extension.add();
    expect((await service.view({})).backup.missing).toBe(1);
    expect(await service.checkBackup({ file, passphrase })).toEqual({ matching: 1, total: 2 });
  });

  test("works for one space, and keeps what counts for the others", async () => {
    const { service } = extension;
    await service.setup({ password: PASSWORD });
    await service.changeSpaces({
      change: { kind: "add", name: "Work", color: SPACE_COLORS[1] ?? "" },
    });
    const work = (await service.view({})).spaces[1]?.id ?? "";
    await extension.add();
    const account = { ...newAccount(work), secret: "MTIz" };
    await service.addAccount({ account });
    for (const [space, missing] of [
      [work, 1],
      [(await service.view({})).spaces[0]?.id ?? "", 0],
    ] as const) {
      const { file } = await service.makeBackup({ ...all, space, password: PASSWORD });
      expect(await service.checkBackup({ file, passphrase })).toEqual({ matching: 1, total: 1 });
      expect((await service.view({})).backup.missing).toBe(missing);
    }
  });

  test("the recovery key opens the file, and only the present one", async () => {
    const { service } = extension;
    const recoveryKey = await newRecoveryKey();
    await service.setup({ password: PASSWORD });
    await extension.add();
    const withKey = { ...all, withRecoveryKey: true, password: PASSWORD };
    expect((await service.state({})).canKeyOpenBackups).toBe(false);
    expect(await codeOf(service.makeBackup(withKey))).toBe("wrong-recovery-key");
    await service.changeLocks({ password: PASSWORD, newRecoveryKey: recoveryKey });
    expect((await service.state({})).canKeyOpenBackups).toBe(true);
    // A new password leaves the recovery key and its part for backups as they were.
    const newPassword = "another invented password";
    await service.changeLocks({ password: PASSWORD, newPassword });
    const { file } = await service.makeBackup({ ...withKey, password: newPassword });
    const open = async (key: string) => {
      const backupKey = await backupKeyFrom((await readRecoveryKey(key)) as Bytes);
      return openBackupFile(file, { backupKey }, argon2id);
    };
    expect((await open(recoveryKey)).content.accounts).toHaveLength(1);
    await expect(open(await newRecoveryKey())).rejects.toThrow();
  });

  test("works without a password, and stays known when a lock is added", async () => {
    const { service } = extension;
    await service.setup({ noLocks: true });
    await extension.add();
    const { file } = await service.makeBackup(all);
    await service.checkBackup({ file, passphrase });
    await service.changeLocks({ newPassword: PASSWORD });
    expect((await service.view({})).backup.missing).toBe(0);
  });

  test("a hidden reminder is remembered until a backup was checked", async () => {
    const { service } = extension;
    await service.setup({ password: PASSWORD });
    await extension.add();
    await service.hideBackupReminder({ missing: 1 });
    expect((await service.state({})).reminderHiddenFor).toBe(1);
    const { file } = await service.makeBackup({ ...all, password: PASSWORD });
    await service.checkBackup({ file, passphrase });
    expect((await service.state({})).reminderHiddenFor).toBe(0);
  });
});

describe("restore", () => {
  const passphrase = "invented backup passphrase";

  async function backedUp() {
    const { service } = extension;
    const recoveryKey = await newRecoveryKey();
    await service.setup({ password: PASSWORD, recoveryKey });
    const id = await extension.add();
    const request = { space: null, passphrase, withRecoveryKey: true, password: PASSWORD };
    const { file } = await service.makeBackup(request);
    return { service, recoveryKey, id, file };
  }

  test("on a new computer, with the passphrase or the recovery key", async () => {
    const { file, recoveryKey } = await backedUp();
    for (const opener of [{ passphrase }, { recoveryKey }]) {
      extension = new TestExtension();
      const { service } = extension;
      await service.setup({ password: "another invented password" });
      const preview = await service.openBackup({ file, ...opener });
      expect(preview).toMatchObject({ added: [{ name: "tester-one" }], same: 0, lost: [] });
      expect((await service.view({})).accounts).toEqual([]);
      const { token } = preview;
      const reply = await service.restore({ token, mode: "merge", takeFromFile: [] });
      expect(reply).toEqual({ added: 1, changed: 0 });
      const view = await service.view({});
      expect(view.accounts).toMatchObject([{ issuer: "Zebra Bank", code: "94287082" }]);
      expect(view.backup.missing).toBe(0);
      expect(JSON.stringify(extension.answers)).not.toContain(newAccount("").secret);
      await service.lock({});
      await service.unlock({ password: "another invented password" });
      expect((await service.view({})).accounts).toHaveLength(1);
    }
  });

  test("shows both versions of a changed account, and takes the chosen one", async () => {
    const { service, id, file } = await backedUp();
    await service.editAccount({ id, changes: { name: "renamed" } });
    const { token, ...preview } = await service.openBackup({ file, passphrase });
    expect(preview).toMatchObject({
      ...{ added: [], same: 0, space: null },
      changed: [
        { id, mine: { name: "renamed" }, saved: { name: "tester-one" }, hasOtherSecret: false },
      ],
    });
    const reply = await service.restore({ token, mode: "merge", takeFromFile: [id] });
    expect(reply).toEqual({ added: 0, changed: 1 });
    expect((await service.view({})).accounts).toMatchObject([{ id, name: "tester-one" }]);
  });

  test("names what replacing would delete, and keeps it as an undo copy", async () => {
    const { service, file } = await backedUp();
    const { spaces } = await service.view({});
    const extra = { ...newAccount(spaces[0]?.id ?? ""), secret: "MTIz", name: "extra" };
    await service.addAccount({ account: extra });
    const undo = async () => (await new SafeStorage(extension.area).undoVersions()).length;
    const copies = await undo();
    const { token, lost } = await service.openBackup({ file, passphrase });
    expect(lost).toMatchObject([{ name: "extra" }]);
    await service.restore({ token, mode: "replace" });
    expect((await service.view({})).accounts).toMatchObject([{ name: "tester-one" }]);
    expect(await undo()).toBe(copies + 1);
  });

  test("a wrong key or a damaged file changes nothing", async () => {
    const { service, file } = await backedUp();
    const before = structuredClone(extension.area.data);
    const recoveryKey = await newRecoveryKey();
    for (const request of [
      { file, recoveryKey },
      { file, passphrase: "wrong passphrase" },
      { file: file.replace(/.(?="}}$)/, "?"), passphrase },
    ]) {
      expect(await codeOf(service.openBackup(request))).toBe("backup-not-opened");
    }
    expect(extension.area.data).toEqual(before);
  });

  test("an opened file is forgotten by a lock and by any other change", async () => {
    const { service, id, file } = await backedUp();
    const choice = { mode: "replace" } as const;
    const first = await service.openBackup({ file, passphrase });
    await service.editAccount({ id, changes: { name: "renamed" } });
    expect(await codeOf(service.restore({ ...choice, token: first.token }))).toBe("not-found");
    const second = await service.openBackup({ file, passphrase });
    await service.lock({});
    expect(await codeOf(service.restore({ ...choice, token: second.token }))).toBe("locked");
    await service.unlock({ password: PASSWORD });
    expect(await codeOf(service.restore({ ...choice, token: second.token }))).toBe("not-found");
  });
});

describe("undo", () => {
  const names = async () =>
    (await extension.service.view({})).accounts.map(({ name }) => name).toSorted();

  test("goes back to before any change, and undoing can be undone", async () => {
    const { service } = extension;
    await service.setup({ password: PASSWORD });
    expect((await service.undoList({})).changes).toEqual([]);
    const id = await extension.add();
    await service.editAccount({ id, changes: { name: "renamed" } });
    await service.deleteAccount({ id });
    const { version, changes, deleted } = await service.undoList({});
    expect(changes.map(({ action }) => action)).toEqual([
      "delete-account",
      "edit-account",
      "add-account",
    ]);
    expect(changes[0]).toMatchObject({ subject: "Zebra Bank, renamed" });
    expect(deleted).toMatchObject([{ id, name: "renamed" }]);
    expect(JSON.stringify(extension.answers)).not.toContain(newAccount("").secret);

    await service.undo({ version, before: changes[1]?.before ?? 0 });
    expect(await names()).toEqual(["tester-one"]);
    // The list on screen is out of date now, so it must not decide anything.
    const late = service.undo({ version, before: changes[0]?.before ?? 0 });
    expect(await codeOf(late)).toBe("not-found");

    const again = await service.undoList({});
    expect(again.changes[0]?.action).toBe("undo");
    await service.undo({ version: again.version, before: again.changes[0]?.before ?? 0 });
    expect(await names()).toEqual([]);
    await service.lock({});
    expect(await codeOf(service.undoList({}))).toBe("locked");
    const { before } = again.changes[0] ?? { before: 0 };
    expect(await codeOf(service.undo({ version: again.version, before }))).toBe("locked");
  });

  test("never lowers a counter", async () => {
    const { service } = extension;
    await service.setup({ password: PASSWORD });
    const { spaces } = await service.view({});
    const { periodSeconds: _, ...account } = newAccount(spaces[0]?.id ?? "");
    const reply = await service.addAccount({
      account: { ...account, type: "hotp", counter: 0, digits: 6 },
    });
    const id = "added" in reply ? reply.added : "";
    const codes: (string | undefined)[] = [];
    const use = async () => {
      await service.newCode({ id });
      codes.push((await service.view({})).accounts[0]?.code);
    };
    await use();
    await service.deleteAccount({ id });
    const { version, changes } = await service.undoList({});
    await service.undo({ version, before: changes[0]?.before ?? 0 });
    await use();
    // As published in RFC 4226, for the counters 0 and 1.
    expect(codes).toEqual(["755224", "287082"]);
  });

  test("a deleted account can be removed from every earlier version", async () => {
    const { service } = extension;
    await service.setup({ password: PASSWORD });
    const id = await extension.add();
    const other = await extension.add();
    expect(await codeOf(service.removeForGood({ id }))).toBe("invalid");
    await service.deleteAccount({ id });
    await service.removeForGood({ id });
    const { version, changes, deleted } = await service.undoList({});
    expect(deleted).toEqual([]);
    expect(changes).toHaveLength(3);
    await service.undo({ version, before: changes[0]?.before ?? 0 });
    expect((await service.view({})).accounts.map((each) => each.id)).toEqual([other]);
    await service.lock({});
    await service.unlock({ password: PASSWORD });
    expect((await service.view({})).accounts).toHaveLength(1);
  });

  test("a damaged copy is left out, and the others still work", async () => {
    const { service, area } = extension;
    await service.setup({ password: PASSWORD });
    const id = await extension.add();
    await service.editAccount({ id, changes: { name: "renamed" } });
    await service.deleteAccount({ id });
    const [newest] = (await service.undoList({})).changes;
    const record = area.data[`record:vault:${newest?.before}`] as { data: string };
    record.data = `AAAA${record.data.slice(4)}`;
    const { version, changes, deleted } = await service.undoList({});
    expect(changes).toHaveLength(2);
    expect(deleted).toHaveLength(1);
    await service.removeForGood({ id });
    expect((await service.undoList({})).deleted).toEqual([]);
    expect(version).toBeGreaterThan(0);
  });
});

describe("import", () => {
  const part = (name: string, index: number, batch = 1) =>
    exportLink([{ secret: `secret of ${name}`, name }], { size: 3, index, batch });

  test("takes the parts of an export in any order, and saves them in one step", async () => {
    const { service } = extension;
    await service.setup({ password: PASSWORD });
    expect(await service.importView({})).toEqual({ accounts: [], refused: [], parts: null });
    await service.collect({ code: part("third", 2) });
    await service.collect({ code: part("first", 0) });
    const partly = await service.collect({ code: part("first", 0) });
    expect(partly.parts).toEqual({ size: 3, missing: [2] });
    const { accounts, parts } = await service.collect({ code: part("second", 1) });
    expect(parts).toEqual({ size: 3, missing: [] });
    expect(accounts.map(({ name }) => name)).toEqual(["first", "second", "third"]);
    expect((await service.view({})).accounts).toEqual([]);
    expect(JSON.stringify(extension.answers)).not.toContain(toBase64(utf8("secret of first")));

    const { spaces } = await service.view({});
    const space = spaces[0]?.id ?? "";
    const ids = accounts.filter(({ name }) => name !== "second").map(({ id }) => id);
    expect(await codeOf(service.importAccounts({ space: "none", ids }))).toBe("invalid");
    expect(await codeOf(service.importAccounts({ space, ids: [] }))).toBe("invalid");
    expect(await service.importAccounts({ space, ids })).toEqual({ added: 2 });
    const { accounts: added, backup } = await service.view({});
    expect(added.map(({ name }) => name)).toEqual(["first", "third"]);
    expect(backup.missing).toBe(2);
    expect((await service.importView({})).accounts).toEqual([]);

    const { version, changes } = await service.undoList({});
    expect(changes[0]).toMatchObject({ action: "import", subject: "2" });
    await service.undo({ version, before: changes[0]?.before ?? 0 });
    expect((await service.view({})).accounts).toEqual([]);
  });

  test("another export takes the place of the first, and links are kept beside it", async () => {
    const { service } = extension;
    await service.setup({ password: PASSWORD });
    await service.collect({ code: part("old", 0) });
    await service.collect({ code: "otpauth://totp/Single:me?secret=GEZDGNBV" });
    const { accounts, parts } = await service.collect({ code: part("new", 1, 2) });
    expect(accounts.map(({ name }) => name)).toEqual(["new", "me"]);
    expect(parts?.missing).toEqual([1, 3]);
    expect(await codeOf(service.collect({ code: "https://example.org" }))).not.toBe("no error");
    await service.lock({});
    await service.unlock({ password: PASSWORD });
    expect((await service.importView({})).accounts).toEqual([]);
  });

  test("names duplicates, keeps counters, and gives nameless accounts a name", async () => {
    const { service } = extension;
    await service.setup({ password: PASSWORD });
    await extension.add();
    const code = exportLink([
      { secret: "12345678901234567890", name: "same" },
      { secret: "12345678901234567891", name: "", type: 1, counter: 4 },
    ]);
    const { accounts } = await service.collect({ code });
    expect(accounts).toMatchObject([
      { name: "same", duplicateOf: { issuer: "Zebra Bank", name: "tester-one" } },
      { name: "Imported 2", duplicateOf: null },
    ]);
    const space = (await service.view({})).spaces[0]?.id ?? "";
    await service.importAccounts({ space, ids: [accounts[1]?.id ?? ""] });
    const id = (await service.view({})).accounts[0]?.id ?? "";
    const { link } = await service.showSecret({ id, password: PASSWORD });
    expect(link).toContain("counter=4");
  });
});

describe("labels", () => {
  test("are set, trimmed, removed and undone, and an unchanged account saves nothing", async () => {
    const { service } = extension;
    await service.setup({ password: PASSWORD });
    await extension.add();
    const account = async () => (await service.view({})).accounts[0];
    const id = (await account())?.id ?? "";
    await service.editAccount({ id, changes: { environment: " staging ", role: "buyer" } });
    expect(await account()).toMatchObject({ environment: "staging", role: "buyer" });
    const { version } = await service.undoList({});
    await service.editAccount({ id, changes: { environment: "staging", role: "buyer" } });
    await service.editAccount({ id, changes: {} });
    expect((await service.undoList({})).version).toBe(version);

    await service.editAccount({ id, changes: { environment: "" } });
    expect(await account()).not.toHaveProperty("environment");
    expect(await account()).toMatchObject({ role: "buyer" });
    const { changes, version: now } = await service.undoList({});
    await service.undo({ version: now, before: changes[0]?.before ?? 0 });
    expect(await account()).toMatchObject({ environment: "staging", role: "buyer" });
    const tooLong = { environment: "x".repeat(31) };
    expect(await codeOf(service.editAccount({ id, changes: tooLong }))).toBe("invalid");
  });

  test("the switch is kept on this computer, and the filter only until the lock", async () => {
    const { service } = extension;
    await service.setup({ password: PASSWORD });
    expect((await service.state({})).workbench).toBe(false);
    await service.setWorkbench({ on: true });
    await service.setFilter({ environment: "secret-project", role: null });
    expect((await service.view({})).filter).toEqual({ environment: "secret-project", role: null });
    expect(JSON.stringify(await extension.area.get(null))).not.toContain("secret-project");
    await service.lock({});
    expect((await service.state({})).workbench).toBe(true);
    await service.unlock({ password: PASSWORD });
    expect((await service.view({})).filter).toEqual({ environment: null, role: null });
  });
});

describe("a rejected code", () => {
  const code = async (changes: Partial<TotpSettings>, at: number) => ({
    at,
    code: await totp({ secret: utf8("12345678901234567890"), ...changes } as TotpSettings, at),
  });

  beforeEach(() => {
    extension.clock = Date.UTC(2026, 11, 26, 19);
  });

  test("is explained and fixed in one step that can be undone", async () => {
    const { service } = extension;
    await service.setup({ password: PASSWORD });
    const id = await extension.add();
    const site = { hash: "SHA-256", digits: 6, periodSeconds: 60 } as const;
    const first = await code(site, extension.clock);
    extension.wait(60_000);
    const codes = [first, await code(site, extension.clock)];
    const one = await service.explainCodes({ id, codes: [first] });
    expect(one).toMatchObject({ isSure: false, changes: site });
    expect(await codeOf(service.fixAccount({ id, codes: [first] }))).toBe("not-found");
    expect(await service.fixAccount({ id, codes })).toEqual({ id });
    expect((await service.view({})).accounts).toMatchObject([{ id, ...site }]);
    const { version, changes } = await service.undoList({});
    await service.undo({ version, before: changes[0]?.before ?? 0 });
    expect((await service.view({})).accounts).toMatchObject([{ digits: 8 }]);
  });

  test("a changed secret gives the account a new id, so that a new backup is asked for", async () => {
    const { service } = extension;
    await service.setup({ password: PASSWORD });
    const id = await extension.add();
    const { secret: letters } = await service.showSecret({ id, password: PASSWORD });
    const site = { secret: utf8(letters), hash: "SHA-1", digits: 8, periodSeconds: 30 } as const;
    const first = await code(site, extension.clock);
    extension.wait(30_000);
    const codes = [first, await code(site, extension.clock)];
    const fixed = await service.fixAccount({ id, codes });
    expect(fixed.id).not.toBe(id);
    const { accounts } = await service.view({});
    expect(accounts).toMatchObject([{ id: fixed.id, code: codes[1]?.code }]);
  });

  test("refuses old codes, other text, and an account without time", async () => {
    const { service } = extension;
    await service.setup({ password: PASSWORD });
    const id = await extension.add();
    const at = extension.clock;
    for (const codes of [
      [],
      [{ code: "12345", at }],
      [{ code: "123456", at: at + 16 * 60_000 }],
      [1, 2, 3].map(() => ({ code: "123456", at })),
    ]) {
      expect(await codeOf(service.explainCodes({ id, codes }))).toBe("invalid");
    }
    const { spaces } = await service.view({});
    const { periodSeconds: _, ...timeless } = newAccount(spaces[0]?.id ?? "");
    const counted = { ...timeless, type: "hotp" as const, counter: 0 };
    const reply = await service.addAccount({ account: counted, evenIfDuplicate: true });
    const request = { id: "added" in reply ? reply.added : "", codes: [{ code: "123456", at }] };
    expect(await codeOf(service.explainCodes(request))).toBe("invalid");
  });
});

describe("The usage history", () => {
  const site = "https://shop.example";

  test("is off at first, and survives locking and a new password", async () => {
    const { service } = extension;
    await service.setup({ password: PASSWORD });
    const id = await extension.add();
    await service.recordUse({ id, action: "filled", site });
    expect(await service.history({})).toEqual({ isOn: false, uses: [] });
    expect(JSON.stringify(Object.keys(extension.area.data))).not.toContain("history");

    await service.changeHistory({ kind: "switch", isOn: true });
    await service.recordUse({ id, action: "filled", site });
    extension.wait(MINUTE);
    await service.recordUse({ id, action: "copied", site: null });
    const { uses } = await service.history({});
    expect(uses).toMatchObject([
      { action: "copied", site: null },
      { action: "filled", site, space: "Personal", issuer: "Zebra Bank" },
    ]);
    await service.changeHistory({
      ...{ kind: "outcome", id: uses[1]?.id ?? "", outcome: "signed-in" },
    });
    // No use of a code pushes an undo copy out (P-1).
    expect((await service.undoList({})).changes).toHaveLength(1);
    expect(JSON.stringify(extension.area.data)).not.toContain("shop.example");

    // Without any lock the vault gets a new key, and everything has to follow.
    await service.changeLocks({ password: PASSWORD, noLocks: true, newPassword: null });
    await service.changeLocks({ newPassword: "another invented password" });
    await service.lock({});
    expect(await codeOf(service.history({}))).toBe("locked");
    await service.unlock({ password: "another invented password" });
    expect((await service.history({})).uses).toMatchObject([{}, { outcome: "signed-in" }]);
  });

  test("old entries leave the storage when the history is opened, and all when cleared", async () => {
    const { service } = extension;
    await service.setup({ password: PASSWORD });
    const id = await extension.add();
    await service.changeHistory({ kind: "switch", isOn: true });
    await service.recordUse({ id, action: "filled", site });
    const stored = () => {
      const keys = Object.keys(extension.area.data).filter((key) => key.includes("history"));
      expect(keys).toHaveLength(1);
      return keys[0];
    };
    const before = stored();
    extension.clock += 91 * 24 * 60 * MINUTE;
    await service.unlock({ password: PASSWORD });
    expect((await service.history({})).uses).toEqual([]);
    expect(stored()).not.toBe(before);
    await service.recordUse({ id, action: "copied", site });
    await service.changeHistory({ kind: "clear" });
    expect(await service.history({})).toEqual({ isOn: true, uses: [] });
    stored();
  });

  test("damage to it does not keep anyone from the codes", async () => {
    const { service, area } = extension;
    await service.setup({ password: PASSWORD });
    await extension.add();
    await service.changeHistory({ kind: "switch", isOn: true });
    await service.lock({});
    const key = Object.keys(area.data).find((each) => each.includes("history")) ?? "";
    area.data[key] = { nothing: "useful" };
    await service.unlock({ password: PASSWORD });
    expect((await service.view({})).accounts).toHaveLength(1);
    expect(await service.history({})).toEqual({ isOn: false, uses: [] });
    await service.changeHistory({ kind: "switch", isOn: true });
    expect(await service.history({})).toEqual({ isOn: true, uses: [] });
  });
});
