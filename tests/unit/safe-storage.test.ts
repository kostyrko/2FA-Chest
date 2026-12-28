import { describe, expect, test } from "vitest";
import { DamagedDataError } from "../../src/vault/encryption";
import { type Change, NotSavedError, SafeStorage, UNDO_LIMIT } from "../../src/vault/safe-storage";
import { TestArea } from "../support/vault";

const change = (name: string, content: string): Change => ({
  name,
  make: async (version) => ({ content, version }),
  check: async (stored, version) => expect(stored).toEqual({ content, version }),
});

const contentOf = async (storage: SafeStorage, name: string) =>
  ((await storage.read(name))?.content as { content: string } | undefined)?.content;

const recordKeys = (area: TestArea) =>
  Object.keys(area.data).filter((key) => key.startsWith("record:"));

async function filled(saves = 3) {
  const area = new TestArea();
  const storage = new SafeStorage(area);
  await storage.save([change("header", "h1"), change("vault", "v1")]);
  for (let index = 2; index <= saves; index++) await storage.save([change("vault", `v${index}`)]);
  area.writes = 0;
  return { area, storage };
}

test("saves, reads and keeps the last ten undo copies", async () => {
  const { area, storage } = await filled(15);
  expect(await contentOf(storage, "vault")).toBe("v15");
  expect(await contentOf(storage, "header")).toBe("h1");
  expect(await contentOf(storage, "history")).toBeUndefined();

  const undo = await storage.undoVersions();
  expect(undo).toEqual([14, 13, 12, 11, 10, 9, 8, 7, 6, 5]);
  expect((await storage.readUndo(5)).content).toEqual({ content: "v5", version: 5 });
  await expect(storage.readUndo(4)).rejects.toThrow(RangeError);
  expect(recordKeys(area)).toHaveLength(UNDO_LIMIT + 2);
});

test("a replaced header leaves no copy that the old password could open", async () => {
  const { area, storage } = await filled();
  await storage.save([change("header", "h2")]);
  expect(recordKeys(area).filter((key) => key.includes("header"))).toHaveLength(1);
  expect(await storage.undoVersions()).toEqual([2, 1]);
});

describe("closing the browser at any step leaves a complete old or new version", () => {
  const both = () => [change("header", "h-new"), change("vault", "v-new")];

  async function writesNeeded() {
    const { area, storage } = await filled(12);
    await storage.save(both());
    return area.writes;
  }

  test.each(["before", "after"])("stopping just %s each write", async (moment) => {
    const total = await writesNeeded();
    expect(total).toBe(4);
    const outcomes: string[] = [];
    for (let stopAt = 1; stopAt <= total; stopAt++) {
      const { area, storage } = await filled(12);
      let stopped = false;
      area.onWrite = (count, apply) => {
        // Once the browser is gone, nothing more is written, not even a clean-up.
        if (stopped) throw new Error("closed");
        if (count === stopAt) {
          stopped = true;
          if (moment === "after") apply();
          throw new Error("closed");
        }
        apply();
      };
      await storage.save(both()).catch(() => {});

      area.onWrite = (_, apply) => apply();
      const restarted = new SafeStorage(area);
      await restarted.tidy();
      const found = `${await contentOf(restarted, "header")} ${await contentOf(restarted, "vault")}`;
      expect(["h1 v12", "h-new v-new"]).toContain(found);
      outcomes.push(found === "h1 v12" ? "old" : "new");

      // Nothing is left over, every undo copy can be read, and saving works again.
      expect(recordKeys(area)).toHaveLength(UNDO_LIMIT + 2);
      for (const version of await restarted.undoVersions()) await restarted.readUndo(version);
      await restarted.save([change("vault", "later")]);
      expect(await contentOf(restarted, "vault")).toBe("later");
    }
    // The pointer is the third write, and the only one that decides.
    const switched = moment === "after" ? "new" : "old";
    expect(outcomes).toEqual(["old", "old", switched, "new"]);
  });

  test("stopping during the very first save leaves no half vault", async () => {
    for (const stopAt of [1, 2, 3]) {
      const area = new TestArea();
      area.onWrite = (count, apply) => {
        if (count >= stopAt) throw new Error("closed");
        apply();
      };
      await new SafeStorage(area).save(both()).catch(() => {});
      area.onWrite = (_, apply) => apply();
      const restarted = new SafeStorage(area);
      await restarted.tidy();
      expect(area.data).toEqual({});
      await restarted.save(both());
      expect(await contentOf(restarted, "vault")).toBe("v-new");
    }
  });
});

describe("rewriting the undo copies", () => {
  /** Drops the copy "v2" and marks the others. */
  const rewrite = (storage: SafeStorage) =>
    storage.rewriteUndo(
      async ({ content }) => {
        const old = (content as { content: string }).content;
        return old === "v2" ? undefined : { marked: old };
      },
      async (stored) => expect(stored).toHaveProperty("marked"),
    );
  const copiesOf = async (storage: SafeStorage) =>
    Promise.all((await storage.undoVersions()).map(async (each) => storage.readUndo(each)));

  test.each(["before", "after"])("stopping %s any write leaves all or none", async (moment) => {
    const counting = await filled(4);
    await rewrite(counting.storage);
    const total = counting.area.writes;
    const outcomes = new Set<string>();
    for (let stopAt = 1; stopAt <= total; stopAt++) {
      const { area, storage } = await filled(4);
      let stopped = false;
      area.onWrite = (count, apply) => {
        if (stopped) throw new Error("closed");
        stopped = count === stopAt;
        if (!stopped || moment === "after") apply();
        if (stopped) throw new Error("closed");
      };
      await rewrite(storage).catch(() => {});
      area.onWrite = (_, apply) => apply();
      const restarted = new SafeStorage(area);
      await restarted.tidy();
      const copies = (await copiesOf(restarted)).map(({ content }) =>
        Object.values(content as object).join(" "),
      );
      outcomes.add(copies.join());
      expect(await contentOf(restarted, "vault")).toBe("v4");
      expect(recordKeys(area)).toHaveLength(copies.length + 2);
      await restarted.save([change("vault", "later")]);
    }
    expect([...outcomes]).toEqual(["v3 3,v2 2,v1 1", "v3,v1"]);
  });

  test("a failure changes nothing", async () => {
    const { area, storage } = await filled(3);
    const before = structuredClone(area.data);
    const failing = storage.rewriteUndo(
      async () => "x",
      async () => {
        throw new Error("not what was written");
      },
    );
    await expect(failing).rejects.toThrow(NotSavedError);
    expect(area.data).toEqual(before);
  });
});

describe("a failed save is reported and changes nothing", () => {
  test.each([1, 2, 3])("when write %i fails", async (failing) => {
    const { area, storage } = await filled();
    const before = structuredClone(area.data);
    area.onWrite = (count, apply) => {
      if (count === failing) throw new Error("disk full");
      apply();
    };
    await expect(storage.save([change("header", "x"), change("vault", "x")])).rejects.toThrow(
      NotSavedError,
    );
    expect(area.data).toEqual(before);
  });

  test("when storage returns something else than was written", async () => {
    const { area, storage } = await filled();
    const before = structuredClone(area.data);
    const bad = { ...change("vault", "x"), make: async () => ({ content: "corrupted" }) };
    await expect(storage.save([bad])).rejects.toThrow(NotSavedError);
    expect(area.data).toEqual(before);
  });
});

test("an error after the switch still counts as saved", async () => {
  const { area, storage } = await filled();
  area.onWrite = (count, apply) => {
    apply();
    if (count === 2) throw new Error("reported too late");
  };
  await storage.save([change("vault", "new")]);
  expect(await contentOf(storage, "vault")).toBe("new");
});

test("going back to a copy that can be read keeps older ones, and needs only one switch", async () => {
  const { area, storage } = await filled(4);
  delete area.data["record:vault:4"];
  const before = structuredClone(area.data);
  await expect(storage.goBackTo(9)).rejects.toThrow(RangeError);
  area.onWrite = () => {
    throw new Error("disk full");
  };
  await expect(storage.goBackTo(2)).rejects.toThrow(NotSavedError);
  expect(area.data).toEqual(before);
  area.onWrite = (_, apply) => apply();
  await storage.goBackTo(2);
  expect(await storage.undoVersions()).toEqual([1]);
  expect(await storage.read("vault")).toMatchObject({ version: 2 });
  await storage.save([change("vault", "new")]);
  expect(await contentOf(storage, "vault")).toBe("new");
  expect(await storage.undoVersions()).toEqual([2, 1]);
});

test("changes made at the same time are saved one after the other", async () => {
  const { storage } = await filled(1);
  await Promise.all(["a", "b", "c"].map((content) => storage.save([change("vault", content)])));
  expect(await contentOf(storage, "vault")).toBe("c");
  expect(await storage.undoVersions()).toEqual([3, 2, 1]);
});

describe("damaged storage is reported and never tidied, overwritten or treated as empty", () => {
  test.each<[string, (data: Record<string, unknown>) => void]>([
    ["the pointer is missing", (data) => delete data.pointer],
    ["the pointer is unreadable", (data) => Object.assign(data, { pointer: "?" })],
    ["a current record is missing", (data) => delete data["record:vault:3"]],
  ])("%s", async (_, damage) => {
    const { area } = await filled();
    damage(area.data);
    const before = structuredClone(area.data);
    const storage = new SafeStorage(area);
    await expect(storage.tidy()).rejects.toThrow(DamagedDataError);
    await expect(storage.read("vault")).rejects.toThrow(DamagedDataError);
    expect(area.data).toEqual(before);
    await expect(storage.save([change("vault", "x")])).rejects.toThrow(DamagedDataError);
    expect(area.data).toEqual(before);
  });
});
