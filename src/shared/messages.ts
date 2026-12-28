import type { AccountChanges, Labels, NewAccount, Space } from "../core/account";
import type { Answer, Attempt, CaseName } from "../core/code-tests";
import type { ExportPart } from "../core/google-export";
import type { History, Outcome, Use, UseRequest } from "../core/history";
import type { OtpDigits, OtpHash, OtpType } from "../core/otp";
import type { Explanation, TypedCode } from "../core/rejected-code";
import type { RestoreChoice } from "../core/restore";
import type { AllowedSite } from "../core/sites";
import type { SpaceChange } from "../core/spaces";
import type { Encrypted, PasskeyPlace, VaultHeader } from "../vault/encryption";

/** What a page may know about an account. The secret is not among it. */
export interface AccountView extends Labels {
  id: string;
  spaceId: string;
  issuer: string;
  name: string;
  pinned: boolean;
  sites: AllowedSite[];
  type: OtpType;
  /** Empty for a counter-based account until the user asks for a code. */
  code: string;
  /** Empty for a counter-based account. */
  nextCode: string;
  /** Milliseconds since 1970, or null for a code that does not end with time. */
  codeEndsAt: number | null;
  hash: OtpHash;
  digits: OtpDigits;
  /** Missing for a counter-based account. */
  periodSeconds?: number;
}

export interface HistoryView {
  isOn: boolean;
  /** Newest first. */
  uses: Use[];
}

export interface VaultView {
  spaces: Space[];
  accounts: AccountView[];
  filter: LabelFilter;
  /** The account whose code tests are on screen. */
  testing: string | null;
  /** How many accounts are not in a checked backup, and when one was last checked. */
  backup: { missing: number; checkedAt: string | null };
}

/** Which accounts the list shows in Workbench. Null shows all. */
export interface LabelFilter {
  environment: string | null;
  role: string | null;
}

export interface SecretView {
  /** Base32, as sites show it. */
  secret: string;
  /** The content of the QR code. */
  link: string;
}

export interface AddRequest {
  account: NewAccount;
  /** Set after the user was told that this secret is already in the vault. */
  evenIfDuplicate?: boolean;
}

export interface EditRequest {
  id: string;
  /** Only what the user changed, so that a change made in another tab is kept. */
  changes: AccountChanges;
}

export interface CodesRequest {
  id: string;
  codes: TypedCode[];
}

export type AddReply =
  { added: string } | { duplicateOf: { id: string; issuer: string; name: string; space: string } };

export interface RescueView {
  /** False if there is no earlier version, or no way to open one. */
  canGoBack: boolean;
  hasPassword: boolean;
  passkey: PasskeyPlace | null;
}

export type VaultState = "none" | "locked" | "unlocked" | "damaged";

export type ErrorCode =
  | "locked"
  | "wrong-password"
  | "wrong-recovery-key"
  | "wrong-passkey"
  | "weak-password"
  | "password-needed"
  | "wait"
  | "damaged"
  | "not-saved"
  | "already-exists"
  | "no-vault"
  | "not-found"
  | "invalid"
  | "not-a-backup"
  | "newer-backup"
  | "backup-not-opened"
  | "failed";

export type Reply<T> = { ok: true; value: T } | { ok: false; error: ErrorCode };

export interface StateView {
  vault: VaultState;
  /** After wrong passwords: when the next attempt is allowed. Milliseconds since 1970. */
  waitUntil: number | null;
  /** Without one and without a passkey, the vault is always open. */
  hasPassword: boolean;
  hasRecoveryKey: boolean;
  /** False for a recovery key from before there were backups. */
  canKeyOpenBackups: boolean;
  /** Null unless unlocking with a passkey is on. */
  passkey: PasskeyPlace | null;
  /** The password is wanted this time, so that the user does not forget it. */
  isPasswordDue: boolean;
  autoLockMinutes: number;
  /** The space shown last, or null for all of them. It may be gone by now. */
  lastSpace: string | null;
  /** The reminder about backups stays away until more accounts than this are missing in one. */
  reminderHiddenFor: number;
  /** Whether the tools for testers are shown. */
  workbench: boolean;
  /** Whether a copied code is removed from the clipboard after a while. */
  clearsClipboard: boolean;
}

/** Everything needed to get back in without the old password, so it happens in one step. */
export interface RecoverRequest {
  recoveryKey: string;
  newPassword: string;
  /** Replaces the key that was used. */
  newRecoveryKey: string;
}

/**
 * Shows that the user is there, before some actions on an open vault: the password, or the
 * passkey's secret in base64 if there is no password. Empty if there is neither.
 */
export interface Proof {
  password?: string;
  passkeySecret?: string;
}

/** `secret` is what the passkey answered, in base64. */
export type NewPasskey = PasskeyPlace & { secret: string };

export interface SetupRequest {
  password?: string;
  recoveryKey?: string;
  /** Needs a recovery key if there is no password. */
  passkey?: NewPasskey;
  /** Must be said if there is neither a password nor a passkey. */
  noLocks?: true;
}

/** Changes only what is given. A passkey without a password needs a recovery key. */
export interface ChangeLocksRequest extends Proof {
  /** `null` leaves the vault without a password. */
  newPassword?: string | null;
  /** `null` leaves the vault without a recovery key. */
  newRecoveryKey?: string | null;
  /** `null` turns passkey unlock off. */
  newPasskey?: NewPasskey | null;
  /** Leaves the vault open, without any lock. */
  noLocks?: true;
}

export interface BackupRequest {
  /** Only this space, or null for all of them. */
  space: string | null;
  passphrase: string;
  /** Lets the recovery key open the file as well. */
  withRecoveryKey: boolean;
}

export interface BackupCheck {
  /** All accounts that are in the vault or in the file. */
  total: number;
  /** Those that are the same in both. */
  matching: number;
}

export type OpenFileRequest = { file: string } & ({ passphrase: string } | { recoveryKey: string });

/** One side of an account that differs. The secret itself is not among it. */
export interface AccountSummary extends Labels {
  issuer: string;
  name: string;
  hash: OtpHash;
  digits: OtpDigits;
  periodSeconds?: number;
  sites: AllowedSite[];
}

export interface RestorePreview {
  /** Names the opened file in the next command. */
  token: string;
  createdAt: string;
  /** The name of the only space in the file, or null if the file has all of them. */
  space: string | null;
  added: AccountSummary[];
  /** `id` is the one in the file. */
  changed: {
    id: string;
    mine: AccountSummary;
    saved: AccountSummary;
    hasOtherSecret: boolean;
  }[];
  same: number;
  /** What would go if everything was replaced. */
  lost: AccountSummary[];
}

export interface RestoreResult {
  added: number;
  changed: number;
}

export type VaultAction =
  | "create"
  | "add-account"
  | "edit-account"
  | "delete-account"
  | "move-accounts"
  | "order-accounts"
  | "add-space"
  | "edit-space"
  | "order-space"
  | "delete-space"
  | "restore"
  | "import"
  | "undo";

export interface UndoView {
  /** The present version. Undoing names it, so that a later change is never lost unseen. */
  version: number;
  /** The latest changes that can be undone, newest first. */
  changes: {
    action: VaultAction;
    /** The account or space that was changed. For "undo", the date of the earlier version. */
    subject: string;
    changedAt: string;
    /** The version from before this change. */
    before: number;
  }[];
  /** Accounts that are only in earlier versions. */
  deleted: { id: string; issuer: string; name: string }[];
}

export interface ImportView {
  /** What was collected so far, from all pictures and links. */
  accounts: (AccountSummary & {
    id: string;
    /** An account in the vault with the same secret. */
    duplicateOf: { issuer: string; name: string } | null;
  })[];
  refused: ExportPart["refused"];
  /** The QR codes of an export that are still missing, counted from 1. */
  parts: { size: number; missing: number[] } | null;
}

/** Commands from the extension's pages to the service worker, each with its answer. */
export interface PageCommands {
  state: { request: object; reply: StateView };
  setup: { request: SetupRequest; reply: null };
  /** Fails unless this is the vault's recovery key. Nothing is unlocked. */
  checkRecoveryKey: { request: { recoveryKey: string }; reply: null };
  recover: { request: RecoverRequest; reply: null };
  unlock: { request: { password: string }; reply: null };
  /** Answers `password-needed` if the password was not used for two weeks. */
  unlockWithPasskey: { request: { secret: string }; reply: null };
  /** Asked for again before some actions, although the vault is open. */
  checkProof: { request: Proof; reply: null };
  changeLocks: { request: ChangeLocksRequest; reply: null };
  /** Answers `password-needed` if the time gets longer and no proof was given. */
  setAutoLock: { request: { minutes: number } & Proof; reply: null };
  lock: { request: object; reply: null };
  /** The user did something, so the time until auto-lock starts again. */
  touch: { request: object; reply: null };
  view: { request: object; reply: VaultView };
  addAccount: { request: AddRequest; reply: AddReply };
  /** The only command that hands out a secret. It always needs the proof. */
  showSecret: { request: { id: string } & Proof; reply: SecretView };
  /** Moves a counter-based account on by one. The vault then shows the new code. */
  newCode: { request: { id: string }; reply: null };
  /** The code that a time-based account would show after these changes. Nothing is changed. */
  previewCode: { request: EditRequest; reply: { code: string; codeEndsAt: number } };
  editAccount: { request: EditRequest; reply: null };
  /** Finds out why a site rejects this account's codes, from one or two codes that work. */
  explainCodes: { request: CodesRequest; reply: Explanation };
  /**
   * Changes the account so that it gives these two codes. It gets a new id if its secret
   * changes. Answers `not-found` if they don't explain anything.
   */
  fixAccount: { request: CodesRequest; reply: { id: string } };
  deleteAccount: { request: { id: string }; reply: null };
  changeSpaces: { request: { change: SpaceChange }; reply: null };
  setLastSpace: { request: { id: string | null }; reply: null };
  /** Returns the encrypted file. */
  makeBackup: { request: BackupRequest & Proof; reply: { file: string } };
  /** Opens a saved file and compares it with the vault. Remembers it if everything matches. */
  checkBackup: { request: { file: string; passphrase: string }; reply: BackupCheck };
  /** Opens a file and says what restoring would do. Changes nothing. */
  openBackup: { request: OpenFileRequest; reply: RestorePreview };
  /** Answers `not-found` if the vault was locked since the file was opened. */
  restore: { request: RestoreChoice & { token: string }; reply: RestoreResult };
  /** Collects the accounts of one QR code or link. They are kept only until the next lock. */
  collect: { request: { code: string }; reply: ImportView };
  importView: { request: object; reply: ImportView };
  /** Saves the collected accounts with these ids in one step, which can be undone. */
  importAccounts: { request: { space: string; ids: string[] }; reply: { added: number } };
  undoList: { request: object; reply: UndoView };
  /** Answers `not-found` if the vault was changed since the list was made. */
  undo: { request: { version: number; before: number }; reply: null };
  /** Removes a deleted account from the earlier versions as well. */
  removeForGood: { request: { id: string }; reply: null };
  setWorkbench: { request: { on: boolean }; reply: null };
  setClearsClipboard: { request: { on: boolean }; reply: null };
  /** Said after every copy of a code. Does nothing unless the user wants the clipboard cleared. */
  codeCopied: { request: object; reply: null };
  /** What can be done about a vault that can't be read or opened. */
  rescueView: { request: object; reply: RescueView };
  /**
   * Opens the vault, or else its newest earlier version that can be read, which then counts.
   * Answers `damaged` if there is none, and changes nothing then.
   */
  rescue: { request: { password?: string; passkeySecret?: string }; reply: { isEarlier: boolean } };
  /** Deletes the vault and all settings. Answers `invalid` while the vault is open. */
  startAgain: { request: object; reply: null };
  /** Remembered until the next lock, because labels must not be stored unencrypted. */
  setFilter: { request: LabelFilter; reply: null };
  /** Does nothing while the usage history is off. */
  recordUse: { request: UseRequest; reply: null };
  /** Also removes what is too old. */
  history: { request: object; reply: HistoryView };
  changeHistory: { request: HistoryChange; reply: null };
  /** Answers `invalid` unless Workbench is on. */
  codeTest: { request: TestRequest; reply: RunView };
  hideBackupReminder: { request: { missing: number }; reply: null };
}

export type HistoryChange =
  | { kind: "switch"; isOn: History["isOn"] }
  | { kind: "outcome"; id: string; outcome: Outcome | null }
  | { kind: "clear" };

/** A step in the tests of one time-based account. The answer is always the whole run. */
export type TestRequest = { id: string } & (
  | { kind: "view" }
  /** Makes a new code for this case, which then stays the same. Null goes to the list. */
  | { kind: "open"; name: CaseName | null }
  /** Leaves the tests. The run is kept until the vault is locked. */
  | { kind: "leave" }
  | { kind: "used"; name: CaseName }
  | { kind: "answer"; name: CaseName; answer: Answer; wasInTime: boolean }
  | { kind: "note"; name: CaseName; note: string }
  | { kind: "restart" }
);

export interface CaseView {
  /** Empty until `from`. */
  code: string;
  /** While the code stands for the case. Milliseconds since 1970, or null without an end. */
  from: number;
  until: number | null;
  /** While the code is, was or will be the current one. */
  startsAt: number;
  endsAt: number;
  usedAt: number | null;
  outcome: NonNullable<Attempt["outcome"]> | null;
  note: string;
}

export interface RunView {
  active: CaseName | null;
  cases: Partial<Record<CaseName, CaseView>>;
  /** Until when an accepted code can be tried again, or null if there is none. */
  reusableUntil: number | null;
}

export interface StoredRecord {
  version: number;
  sealed: Encrypted;
}

/** Everything the keeper decrypts. */
export interface StoredRecords {
  vault: StoredRecord;
  /** Null until there has been a counter-based account. */
  counters: StoredRecord | null;
  /** Null until the user has turned the usage history on. */
  history: StoredRecord | null;
}

/** The encrypted records, by their names in storage. */
export type SealedName = keyof StoredRecords;

/** Commands from the service worker to the vault keeper. */
export interface KeeperCommands {
  /** The versions of the records in memory, or null while locked. No counters yet is 0. */
  status: { request: object; reply: { versions: Record<SealedName, number> | null } };
  create: {
    request: SetupRequest & { autoLockMinutes: number };
    reply: VaultHeader;
  };
  checkRecoveryKey: { request: { recoveryKey: string; header: unknown }; reply: null };
  /** Unlocks, and returns the header with the new locks for saving. */
  recover: {
    request: RecoverRequest & StoredRecords & { header: unknown; autoLockMinutes: number };
    reply: VaultHeader;
  };
  unlock: {
    request: StoredRecords & { password: string; header: unknown; autoLockMinutes: number };
    reply: null;
  };
  unlockWithPasskey: {
    request: StoredRecords & { secret: string; header: unknown; autoLockMinutes: number };
    reply: null;
  };
  /** Opens a vault without locks. Does nothing if it is open already. */
  open: { request: StoredRecords & { header: unknown }; reply: null };
  checkProof: { request: Proof & { header: unknown }; reply: null };
  showSecret: { request: { id: string; header: unknown } & Proof; reply: SecretView };
  /**
   * Returns the header with the new locks for saving. The vault stays open. With `isNewKey`,
   * all records must be sealed again and saved in the same step.
   */
  changeLocks: {
    request: ChangeLocksRequest & StoredRecords & { header: unknown };
    reply: { header: VaultHeader; isNewKey: boolean };
  };
  /** Null for never, which is only for a vault without locks. */
  setAutoLock: { request: { minutes: number | null }; reply: null };
  lock: { request: object; reply: null };
  touch: { request: object; reply: null };
  view: { request: object; reply: VaultView };
  /** Works out a change without applying it. `seal`, `verify` and `load` then finish it. */
  addAccount: { request: AddRequest; reply: AddReply };
  /** `changed` is false if there is nothing to save. */
  editAccount: { request: EditRequest; reply: { changed: boolean } };
  explainCodes: { request: CodesRequest; reply: Explanation };
  fixAccount: { request: CodesRequest; reply: { id: string } };
  deleteAccount: { request: { id: string }; reply: null };
  changeSpaces: { request: { change: SpaceChange }; reply: { changed: boolean } };
  setFilter: { request: LabelFilter; reply: null };
  previewCode: { request: EditRequest; reply: { code: string; codeEndsAt: number } };
  newCode: { request: { id: string }; reply: null };
  /** `changed` is false if there is nothing to save. */
  recordUse: { request: UseRequest; reply: { changed: boolean } };
  history: { request: object; reply: HistoryView & { changed: boolean } };
  changeHistory: { request: HistoryChange; reply: null };
  codeTest: { request: TestRequest; reply: RunView };
  /** Clears the clipboard a while after the last call. Needs no open vault. */
  clearClipboard: { request: object; reply: null };
  makeBackup: { request: BackupRequest & Proof & { header: unknown }; reply: { file: string } };
  /** If everything matches, the counters record is to be saved, which also holds this. */
  checkBackup: { request: { file: string; passphrase: string }; reply: BackupCheck };
  openBackup: { request: OpenFileRequest; reply: RestorePreview };
  restore: {
    request: RestoreChoice & { token: string };
    /** `records` are the ones to save. */
    reply: { result: RestoreResult; records: SealedName[] };
  };
  collect: { request: { code: string }; reply: ImportView };
  importView: { request: object; reply: ImportView };
  importAccounts: { request: { space: string; ids: string[] }; reply: { added: number } };
  /** `copies` are the undo copies, newest first. */
  undoList: { request: { copies: StoredRecord[] }; reply: UndoView };
  undo: { request: { copy: StoredRecord }; reply: null };
  /** Returns the copy without the account, to be stored as this version. */
  withoutAccount: {
    request: { id: string; copy: StoredRecord; version: number };
    reply: Encrypted;
  };
  /** Fails if this copy can't be read or still has the account. */
  checkWithout: { request: { id: string; copy: StoredRecord }; reply: null };
  seal: { request: { name: SealedName; version: number }; reply: Encrypted };
  verify: { request: StoredRecord & { name: SealedName }; reply: null };
  load: { request: StoredRecords; reply: null };
}

type Message<To extends string, Commands> = {
  [Name in keyof Commands]: { to: To; command: Name; request: RequestOf<Commands, Name> };
}[keyof Commands];
export type RequestOf<Commands, Name extends keyof Commands> = Commands[Name] extends {
  request: infer Request;
}
  ? Request
  : never;
export type ReplyOf<Commands, Name extends keyof Commands> = Commands[Name] extends {
  reply: infer Value;
}
  ? Value
  : never;

export type PageMessage = Message<"background", PageCommands>;
export type KeeperMessage = Message<"keeper", KeeperCommands>;

/** Told to every open page, so that it can clear what it shows. */
export interface LockedNotice {
  to: "pages";
  event: "locked";
}

export type Handlers<Commands> = {
  [Name in keyof Commands]: (
    request: RequestOf<Commands, Name>,
  ) => Promise<ReplyOf<Commands, Name>>;
};
