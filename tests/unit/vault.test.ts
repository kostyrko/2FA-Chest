import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { type AskKeeper, VaultService } from "../../src/background/vault-service";
import { VaultKeeper } from "../../src/keeper/vault-keeper";
import { CommandError, errorCode } from "../../src/shared/errors";
import { SafeStorage } from "../../src/vault/safe-storage";
import { argon2id, newAccount, PASSWORD, QUICK_COST, TestArea } from "../support/vault";

const MINUTE = 60_000;

/** The service worker and the keeper page, joined without a browser. */
class TestExtension {
  area = new TestArea();
  minutes = 5;
  clock = 59_000;
  elapsed = 0;
  notices = 0;
  /** Every answer that left the keeper. */
  answers: unknown[] = [];
  beforeAnswer: (command: string) => Promise<void> = async () => {};
  keeper = this.newKeeper();
  service = this.newService();

  newKeeper() {
    return new VaultKeeper({
      argon2id,
      cost: QUICK_COST,
      clock: () => this.clock,
      elapsed: () => this.elapsed,
      onLock: () => this.notices++,
    });
  }

  newService() {
    const askKeeper: AskKeeper = async (command, request) => {
      await this.beforeAnswer(command);
      const handle = this.keeper[command] as (value: unknown) => Promise<unknown>;
      try {
        const reply = JSON.parse(JSON.stringify(await handle(structuredClone(request))));
        this.answers.push(reply);
        return reply;
      } catch (error) {
        throw new CommandError(errorCode(error));
      }
    };
    return new VaultService({
      storage: new SafeStorage(this.area),
      askKeeper,
      autoLockMinutes: async () => this.minutes,
    });
  }

  wait(milliseconds: number) {
    this.clock += milliseconds;
    this.elapsed += milliseconds;
  }

  async add() {
    const { spaces } = await this.service.view({});
    return this.service.addAccount({ account: newAccount(spaces[0]?.id ?? "") });
  }
}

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
  expect(await service.state({})).toBe("none");
  expect(await codeOf(service.unlock({ password: PASSWORD }))).toBe("no-vault");
  await service.setup({ password: PASSWORD });
  expect(await service.state({})).toBe("unlocked");
  expect((await service.view({})).spaces).toMatchObject([{ name: "Personal" }]);
  await extension.add();

  await service.lock({});
  expect(await service.state({})).toBe("locked");
  expect(await codeOf(service.view({}))).toBe("locked");
  expect(await codeOf(service.touch({}))).toBe("locked");
  expect(await codeOf(service.addAccount({ account: newAccount("") }))).toBe("locked");
  expect(await codeOf(service.unlock({ password: "not the password" }))).toBe("wrong-password");
  expect(await service.state({})).toBe("locked");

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
  const { id } = await extension.add();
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

test("a second setup never replaces a vault", async () => {
  const { service, area } = extension;
  await service.setup({ password: PASSWORD });
  const before = structuredClone(area.data);
  expect(await codeOf(service.setup({ password: "another password" }))).toBe("already-exists");
  delete area.data["record:header:1"];
  const damaged = structuredClone(area.data);
  expect(await service.state({})).toBe("damaged");
  expect(await codeOf(service.setup({ password: "another password" }))).toBe("damaged");
  expect(area.data).toEqual(damaged);
  expect(before).not.toEqual(damaged);
});

test("a setup that could not be saved leaves nothing unlocked", async () => {
  extension.area.onWrite = () => {
    throw new Error("disk full");
  };
  expect(await codeOf(extension.service.setup({ password: PASSWORD }))).toBe("not-saved");
  extension.area.onWrite = (_, apply) => apply();
  expect(await extension.keeper.status()).toEqual({ version: null });
  expect(await extension.service.state({})).toBe("none");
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
    expect(await service.state({})).toBe("locked");
  });

  async function unlockRequest() {
    const storage = new SafeStorage(extension.area);
    const header = await storage.read("header");
    const vault = await storage.read("vault");
    return {
      password: PASSWORD,
      header: header?.content,
      vault: { version: vault?.version ?? 0, sealed: vault?.content as never },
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
    expect(await service.state({})).toBe("unlocked");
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
    extension.minutes = 100_000;
    await extension.service.setup({ password: PASSWORD });
    extension.wait(60 * MINUTE);
    expect(await extension.service.state({})).toBe("locked");
  });

  test("a keeper page that Chrome closed counts as locked", async () => {
    await extension.service.setup({ password: PASSWORD });
    await extension.add();
    extension.keeper = extension.newKeeper();
    expect(await extension.service.state({})).toBe("locked");
    await extension.service.unlock({ password: PASSWORD });
    expect((await extension.service.view({})).accounts).toHaveLength(1);
  });
});
