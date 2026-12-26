import { InvalidInputError } from "../core/invalid-input";
import { BackupNotOpenedError, NewerBackupError, NotABackupError } from "../vault/backup-file";
import {
  DamagedDataError,
  UnsoundLocksError,
  WrongPasskeyError,
  WrongPasswordError,
  WrongRecoveryKeyError,
} from "../vault/encryption";
import { NotSavedError } from "../vault/safe-storage";
import type { ErrorCode } from "./messages";

/** An error that another part of the extension reported, or that has no class of its own. */
export class CommandError extends Error {
  override name = "CommandError";
  readonly code: ErrorCode;
  constructor(code: ErrorCode) {
    super(code);
    this.code = code;
  }
}

/** Only a code crosses between parts, because a message text could carry something private. */
export function errorCode(error: unknown): ErrorCode {
  if (error instanceof CommandError) return error.code;
  if (error instanceof WrongPasswordError) return "wrong-password";
  if (error instanceof WrongRecoveryKeyError) return "wrong-recovery-key";
  if (error instanceof UnsoundLocksError) return "invalid";
  if (error instanceof WrongPasskeyError) return "wrong-passkey";
  if (error instanceof DamagedDataError) return "damaged";
  if (error instanceof InvalidInputError) return "invalid";
  if (error instanceof NotABackupError) return "not-a-backup";
  if (error instanceof NewerBackupError) return "newer-backup";
  if (error instanceof BackupNotOpenedError) return "backup-not-opened";
  if (error instanceof NotSavedError) {
    // Locking during a save is not a storage problem, and the page should say so.
    return error.cause instanceof CommandError ? error.cause.code : "not-saved";
  }
  return "failed";
}
