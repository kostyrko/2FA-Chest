import { DamagedDataError } from "./encryption";

/** The part of `chrome.storage.local` that saving needs. */
export interface StorageArea {
  get(keys: string[] | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string[]): Promise<void>;
}

/** Says which stored version of each record counts. Replacing it is the one moment of change. */
interface Pointer {
  format: 1;
  nextVersion: number;
  current: Record<string, number>;
  /** Earlier versions of the undoable record, newest first. */
  undo: number[];
}

export interface Change {
  name: string;
  /** Makes the content to store. Encryption binds the version, so it is known only here. */
  make(version: number): Promise<unknown>;
  /** Throws if what was read back from storage is not what was meant to be saved. */
  check(stored: unknown, version: number): Promise<void>;
}

export interface StoredRecord {
  version: number;
  content: unknown;
}

/** Nothing was changed: the previous version is still complete and in use. */
export class NotSavedError extends Error {
  override name = "NotSavedError";
}

const POINTER = "pointer";
const RECORD = "record:";
export const UNDOABLE = "vault";
/** Has no undo copies: an old counter would repeat codes that were used. */
export const COUNTERS = "counters";
/** Has no undo copies either, so that clearing it really removes it. */
export const HISTORY = "history";
export const UNDO_LIMIT = 10;

const recordKey = (name: string, version: number) => `${RECORD}${name}:${version}`;

function pointedKeys(pointer: Pointer): string[] {
  return [
    ...Object.entries(pointer.current).map(([name, version]) => recordKey(name, version)),
    ...pointer.undo.map((version) => recordKey(UNDOABLE, version)),
  ];
}

const isVersion = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) > 0;

function isPointer(value: unknown): value is Pointer {
  const pointer = value as Pointer | null | undefined;
  if (pointer?.format !== 1 || !isVersion(pointer.nextVersion)) return false;
  if (typeof pointer.current !== "object" || pointer.current === null) return false;
  if (!Array.isArray(pointer.undo)) return false;
  return [...Object.values(pointer.current), ...pointer.undo].every(
    (version) => isVersion(version) && version < pointer.nextVersion,
  );
}

/**
 * Saves so that an interruption at any point leaves the old or the new version complete.
 * Chrome does not promise that writing several keys happens as one step, so new versions are
 * written beside the old ones, and then a single key, the pointer, is switched.
 */
export class SafeStorage {
  readonly #area: StorageArea;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(area: StorageArea) {
    this.#area = area;
  }

  /** Reads the current version of a record, or `undefined` if there has never been one. */
  read(name: string): Promise<StoredRecord | undefined> {
    return this.#inTurn(async () => {
      const version = (await this.#pointer())?.current[name];
      return version === undefined ? undefined : this.#record(name, version);
    });
  }

  /** The earlier versions of the vault that can still be read, newest first. */
  undoVersions(): Promise<number[]> {
    return this.#inTurn(async () => (await this.#pointer())?.undo ?? []);
  }

  readUndo(version: number): Promise<StoredRecord> {
    return this.#inTurn(async () => {
      if (!(await this.#pointer())?.undo.includes(version)) {
        throw new RangeError("There is no such undo copy");
      }
      return this.#record(UNDOABLE, version);
    });
  }

  /** Saves all the changes together, or none of them. */
  save(changes: Change[], { dropsUndo = false } = {}): Promise<void> {
    return this.#inTurn(async () => {
      const before = await this.#pointer();
      if (before) this.#requireCurrent(before, await this.#area.get(pointedKeys(before)));
      const version = before?.nextVersion ?? 1;
      const names = changes.map((change) => change.name);
      if (names.length === 0 || new Set(names).size !== names.length) {
        throw new RangeError("Each save needs one change for each record");
      }

      const written = names.map((name) => recordKey(name, version));
      const next = this.#nextPointer(before, names, version);
      if (dropsUndo) next.undo = [];
      try {
        for (const change of changes) {
          const key = recordKey(change.name, version);
          await this.#area.set({ [key]: await change.make(version) });
          const stored = await this.#area.get([key]);
          if (!(key in stored)) throw new Error("Nothing was stored");
          await change.check(stored[key], version);
        }
      } catch (cause) {
        await this.#area.remove(written).catch(() => {});
        throw new NotSavedError("The change could not be saved", { cause });
      }

      await this.#switch(before, next, written);
    });
  }

  /**
   * Replaces every undo copy in one step. `make` gets the content of a copy and the version
   * of its replacement. A copy for which it returns nothing, or that is missing, is dropped.
   */
  rewriteUndo(
    make: (copy: StoredRecord, version: number) => Promise<unknown>,
    check: (stored: unknown, version: number) => Promise<void>,
  ): Promise<void> {
    return this.#inTurn(async () => {
      const before = await this.#pointer();
      if (!before) return;
      this.#requireCurrent(before, await this.#area.get(pointedKeys(before)));
      const next: Pointer = { ...before, undo: [] };
      const written: string[] = [];
      try {
        for (const old of before.undo) {
          const version = next.nextVersion;
          const copy = await this.#record(UNDOABLE, old).catch(() => undefined);
          const content = copy && (await make(copy, version));
          if (content === undefined) continue;
          const key = recordKey(UNDOABLE, version);
          written.push(key);
          await this.#area.set({ [key]: content });
          await check((await this.#area.get([key]))[key], version);
          next.undo.push(version);
          next.nextVersion = version + 1;
        }
      } catch (cause) {
        await this.#area.remove(written).catch(() => {});
        throw new NotSavedError("The undo copies could not be changed", { cause });
      }
      // Also moves on if every copy was dropped, so that `#switch` can tell what was saved.
      next.nextVersion++;
      await this.#switch(before, next, written);
    });
  }

  /**
   * Makes an undo copy the current version again, for when the current one can't be read.
   * The copy itself is not touched, so this needs no key. Newer versions are dropped.
   */
  goBackTo(version: number): Promise<void> {
    return this.#inTurn(async () => {
      const before = await this.#pointer();
      if (!before?.undo.includes(version)) throw new RangeError("There is no such undo copy");
      await this.#record(UNDOABLE, version);
      const next: Pointer = {
        ...before,
        nextVersion: before.nextVersion + 1,
        current: { ...before.current, [UNDOABLE]: version },
        undo: before.undo.filter((older) => older < version),
      };
      await this.#switch(before, next, []);
    });
  }

  /** Removes everything. If this stops halfway, what is left is reported as damaged. */
  clear(): Promise<void> {
    return this.#inTurn(async () => {
      const keys = Object.keys(await this.#area.get(null));
      await this.#area.remove(keys.filter((key) => key === POINTER || key.startsWith(RECORD)));
    });
  }

  /** The one moment of change. What no longer counts is removed after it. */
  async #switch(before: Pointer | undefined, next: Pointer, written: string[]): Promise<void> {
    try {
      await this.#area.set({ [POINTER]: next });
    } catch (cause) {
      // An error does not prove that nothing was written. If this read fails too, both
      // versions stay in place and the next start finds out which one counts.
      const now = await this.#pointer();
      if (now?.nextVersion !== next.nextVersion) {
        await this.#area.remove(written).catch(() => {});
        throw new NotSavedError("The change could not be saved", { cause });
      }
    }
    if (before) {
      const kept = new Set(pointedKeys(next));
      const unused = pointedKeys(before).filter((key) => !kept.has(key));
      // The change is saved already. What cannot be removed now is removed by `tidy`.
      if (unused.length > 0) await this.#area.remove(unused).catch(() => {});
    }
  }

  /**
   * Removes what an interrupted save left behind. Call it at every start.
   * Refuses if the pointer or a current record is damaged, because then anything still
   * stored may be needed for a rescue.
   */
  tidy(): Promise<void> {
    return this.#inTurn(async () => {
      const pointer = await this.#pointer();
      const stored = await this.#area.get(null);
      const kept = new Set(pointer ? pointedKeys(pointer) : []);
      if (pointer) this.#requireCurrent(pointer, stored);
      const unused = Object.keys(stored).filter((key) => key.startsWith(RECORD) && !kept.has(key));
      if (unused.length > 0) await this.#area.remove(unused);
    });
  }

  #requireCurrent(pointer: Pointer, stored: Record<string, unknown>): void {
    for (const [name, version] of Object.entries(pointer.current)) {
      if (!(recordKey(name, version) in stored)) {
        throw new DamagedDataError(`The record "${name}" is missing`);
      }
    }
  }

  #nextPointer(before: Pointer | undefined, names: string[], version: number): Pointer {
    const current = { ...before?.current };
    let undo = before?.undo ?? [];
    const replaced = current[UNDOABLE];
    if (names.includes(UNDOABLE) && replaced !== undefined) {
      undo = [replaced, ...undo].slice(0, UNDO_LIMIT);
    }
    for (const name of names) current[name] = version;
    return { format: 1, nextVersion: version + 1, current, undo };
  }

  async #pointer(): Promise<Pointer | undefined> {
    const stored = await this.#area.get([POINTER]);
    if (!(POINTER in stored)) {
      // Version 1 can be left over from a very first save that was interrupted, so the first
      // save must hold no accounts. Anything later proves that a pointer existed and was lost.
      const keys = Object.keys(await this.#area.get(null));
      if (keys.some((key) => key.startsWith(RECORD) && !key.endsWith(":1"))) {
        throw new DamagedDataError("The list of current records is missing");
      }
      return undefined;
    }
    const pointer = stored[POINTER];
    if (!isPointer(pointer)) throw new DamagedDataError("The list of current records is damaged");
    return pointer;
  }

  async #record(name: string, version: number): Promise<StoredRecord> {
    const key = recordKey(name, version);
    const stored = await this.#area.get([key]);
    if (!(key in stored)) throw new DamagedDataError(`The record "${name}" is missing`);
    return { version, content: stored[key] };
  }

  /** Runs one task at a time, so two open pages cannot overwrite each other's change. */
  #inTurn<T>(task: () => Promise<T>): Promise<T> {
    const result = this.#queue.then(task);
    this.#queue = result.catch(() => {});
    return result;
  }
}
