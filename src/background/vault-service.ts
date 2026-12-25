import { CommandError } from "../shared/errors";
import type {
  Handlers,
  KeeperCommands,
  PageCommands,
  ReplyOf,
  RequestOf,
  StoredVault,
} from "../shared/messages";
import { DamagedDataError, type Encrypted } from "../vault/encryption";
import { type Change, type SafeStorage, UNDOABLE } from "../vault/safe-storage";

const HEADER = "header";

export type AskKeeper = <Name extends keyof KeeperCommands>(
  command: Name,
  request: RequestOf<KeeperCommands, Name>,
) => Promise<ReplyOf<KeeperCommands, Name>>;

export interface ServiceOptions {
  storage: SafeStorage;
  askKeeper: AskKeeper;
  autoLockMinutes: () => Promise<number>;
}

/**
 * Moves encrypted data between storage and the keeper. It keeps nothing it cannot lose,
 * because Chrome stops the service worker whenever it has been quiet for a while.
 */
export class VaultService implements Handlers<PageCommands> {
  readonly #options: ServiceOptions;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(options: ServiceOptions) {
    this.#options = options;
  }

  state: Handlers<PageCommands>["state"] = async () => {
    try {
      if (!(await this.#stored())) return "none";
    } catch (error) {
      if (error instanceof DamagedDataError) return "damaged";
      throw error;
    }
    const { version } = await this.#options.askKeeper("status", {});
    return version === null ? "locked" : "unlocked";
  };

  setup: Handlers<PageCommands>["setup"] = ({ password }) =>
    this.#inTurn(async () => {
      if (await this.#stored()) throw new CommandError("already-exists");
      const { askKeeper, autoLockMinutes } = this.#options;
      const header = await askKeeper("create", {
        password,
        autoLockMinutes: await autoLockMinutes(),
      });
      const headerChange: Change = {
        name: HEADER,
        make: async () => header,
        check: async (stored) => {
          // The order of fields may differ after storage, so each one is compared.
          if (!sameContent(stored, header)) throw new CommandError("not-saved");
        },
      };
      try {
        await this.#save([headerChange]);
      } catch (error) {
        // Without a saved vault there must be nothing that looks unlocked.
        await this.lock({});
        throw error;
      }
      return null;
    });

  unlock: Handlers<PageCommands>["unlock"] = ({ password }) =>
    this.#inTurn(async () => {
      const stored = await this.#stored();
      if (!stored) throw new CommandError("no-vault");
      const autoLockMinutes = await this.#options.autoLockMinutes();
      return this.#options.askKeeper("unlock", { password, ...stored, autoLockMinutes });
    });

  /** Does not wait for its turn: locking must work while something else is under way. */
  lock: Handlers<PageCommands>["lock"] = () => this.#options.askKeeper("lock", {});

  touch: Handlers<PageCommands>["touch"] = () => this.#options.askKeeper("touch", {});

  view: Handlers<PageCommands>["view"] = () =>
    this.#inTurn(async () => {
      await this.#syncKeeper();
      return this.#options.askKeeper("view", {});
    });

  addAccount: Handlers<PageCommands>["addAccount"] = (request) =>
    this.#inTurn(async () => {
      await this.#syncKeeper();
      const added = await this.#options.askKeeper("addAccount", request);
      await this.#save([]);
      return added;
    });

  async #stored(): Promise<{ header: unknown; vault: StoredVault } | undefined> {
    const { storage } = this.#options;
    const header = await storage.read(HEADER);
    const vault = await storage.read(UNDOABLE);
    if (!header && !vault) return undefined;
    if (!header || !vault) throw new DamagedDataError("Part of the vault is missing");
    return {
      header: header.content,
      vault: { version: vault.version, sealed: vault.content as Encrypted },
    };
  }

  /** Saves the change that the keeper has prepared, together with any others given. */
  async #save(others: Change[]): Promise<void> {
    const { askKeeper, storage } = this.#options;
    const vaultChange: Change = {
      name: UNDOABLE,
      make: (version) => askKeeper("seal", { version }),
      check: async (stored, version) => {
        await askKeeper("verify", { version, sealed: stored as Encrypted });
      },
    };
    await storage.save([...others, vaultChange]);
    // The change is saved at this point. If the vault was locked just now, it is loaded
    // at the next unlock instead.
    await this.#syncKeeper().catch((error) => {
      if (!(error instanceof CommandError && error.code === "locked")) throw error;
    });
  }

  /** The service worker may have stopped between saving a change and telling the keeper. */
  async #syncKeeper(): Promise<void> {
    const { version } = await this.#options.askKeeper("status", {});
    if (version === null) throw new CommandError("locked");
    const stored = await this.#stored();
    if (!stored) throw new CommandError("no-vault");
    if (stored.vault.version !== version) await this.#options.askKeeper("load", stored.vault);
  }

  #inTurn<T>(task: () => Promise<T>): Promise<T> {
    const result = this.#queue.then(task);
    this.#queue = result.catch(() => {});
    return result;
  }
}

function sameContent(a: unknown, b: unknown): boolean {
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return a === b;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) =>
      sameContent((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
    )
  );
}
