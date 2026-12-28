import { AUTO_LOCK_CHOICES } from "../shared/auto-lock";
import type { StorageArea } from "../vault/safe-storage";

const DEFAULT_AUTO_LOCK = 5;
const KEY = "device";
const PASSWORD_DUE = 14 * 24 * 60 * 60_000;

export interface Attempts {
  wrong: number;
  /** When the last one was made. Milliseconds since 1970. */
  at: number;
}

interface Stored {
  autoLockMinutes?: unknown;
  attempts?: Partial<Attempts>;
  lastSpace?: unknown;
  passwordUsedAt?: unknown;
  reminderHiddenFor?: unknown;
  workbench?: unknown;
  clearsClipboard?: unknown;
}

/**
 * Settings that are needed while the vault is locked, so they are stored unencrypted.
 * They name no account, site or space: a space is stored only as its random id. Anything unexpected in them falls back to the default.
 */
export class DeviceSettings {
  readonly #area: StorageArea;

  constructor(area: StorageArea) {
    this.#area = area;
  }

  async autoLockMinutes(): Promise<number> {
    const minutes = (await this.#read()).autoLockMinutes;
    return AUTO_LOCK_CHOICES.includes(minutes as number) ? (minutes as number) : DEFAULT_AUTO_LOCK;
  }

  async setAutoLockMinutes(autoLockMinutes: number): Promise<void> {
    await this.#area.set({ [KEY]: { ...(await this.#read()), autoLockMinutes } });
  }

  async attempts(): Promise<Attempts> {
    const { wrong, at } = (await this.#read()).attempts ?? {};
    const whole = (value: unknown) =>
      Number.isSafeInteger(value) ? Math.max(0, Number(value)) : 0;
    return { wrong: whole(wrong), at: whole(at) };
  }

  async setAttempts(attempts: Attempts): Promise<void> {
    await this.#area.set({ [KEY]: { ...(await this.#read()), attempts } });
  }

  /** Whether the password was not given for two weeks, or the clock makes no sense. */
  async isPasswordDue(): Promise<boolean> {
    const { passwordUsedAt } = await this.#read();
    const age = typeof passwordUsedAt === "number" ? Date.now() - passwordUsedAt : Number.NaN;
    return !(age >= 0 && age < PASSWORD_DUE);
  }

  async setPasswordUsed(): Promise<void> {
    await this.#area.set({ [KEY]: { ...(await this.#read()), passwordUsedAt: Date.now() } });
  }

  /** Null means all spaces. */
  async lastSpace(): Promise<string | null> {
    const { lastSpace } = await this.#read();
    return typeof lastSpace === "string" ? lastSpace : null;
  }

  async setLastSpace(lastSpace: string | null): Promise<void> {
    await this.#area.set({ [KEY]: { ...(await this.#read()), lastSpace } });
  }

  async reminderHiddenFor(): Promise<number> {
    const { reminderHiddenFor } = await this.#read();
    return Number.isSafeInteger(reminderHiddenFor) ? Number(reminderHiddenFor) : 0;
  }

  async setReminderHiddenFor(reminderHiddenFor: number): Promise<void> {
    await this.#area.set({ [KEY]: { ...(await this.#read()), reminderHiddenFor } });
  }

  async workbench(): Promise<boolean> {
    return (await this.#read()).workbench === true;
  }

  async setWorkbench(workbench: boolean): Promise<void> {
    await this.#area.set({ [KEY]: { ...(await this.#read()), workbench } });
  }

  /** Whether a copied code is to be removed from the clipboard after a while. */
  async clearsClipboard(): Promise<boolean> {
    return (await this.#read()).clearsClipboard === true;
  }

  async setClearsClipboard(clearsClipboard: boolean): Promise<void> {
    await this.#area.set({ [KEY]: { ...(await this.#read()), clearsClipboard } });
  }

  /** For a new start. The waits after wrong passwords belonged to the old vault. */
  async clear(): Promise<void> {
    await this.#area.remove([KEY]);
  }

  async #read(): Promise<Stored> {
    const stored = (await this.#area.get([KEY]))[KEY];
    return typeof stored === "object" && stored !== null ? stored : {};
  }
}
