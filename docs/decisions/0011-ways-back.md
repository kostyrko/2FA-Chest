# 11. When the vault can't be read or opened

Date: 28 December 2026. Functions: V-2, V-10.

## Decision

**A vault that can't be read.** 2FA Chest changes nothing by itself. The page that reports the damage leads to a page with two choices:

1. Go back to an earlier version. With the usual password or fingerprint, 2FA Chest tries the current version, then the undo copies from the newest to the oldest, and keeps the first one that opens. Only the pointer changes, in one write. The damaged version and any newer copies are dropped then, not before.
2. Start again. This deletes the vault, its undo copies, the usage history and the settings on this computer. The person has to type DELETE. Setup follows, and its last step offers to restore a backup.

**A forgotten password without a recovery key.** Nobody can open that vault, so the only choice is to start again.

Starting again is refused while the vault is open. It needs no password, because the person who needs it has none. Someone who can use the browser profile could remove the extension just as well.

## Limits

- If the record with the locks, or the pointer, is damaged, no version can be opened. Only a backup helps then.
- The counters and the usage history have no undo copies. If one of those records is damaged, going back does not help either.
- Going back asks for the password or fingerprint, not for the recovery key.

## Checked

Module tests damage the current version in two ways (missing, and changed), try wrong passwords, a vault without a password, a vault with no readable version, and a deletion that stops halfway. Browser tests go through both ways on the real pages.
