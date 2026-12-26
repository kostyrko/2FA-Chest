# 6. The password is optional

Date: 26 December 2026. Asked for by Mikolaj.

## Decision

- Setup recommends a password and lets the user go on without one. The page then offers two ways: a passkey such as Touch ID, or no lock at all. A password can be added or removed later in Settings.
- **A passkey without a password** needs a recovery key, because a lost passkey would otherwise mean losing every code. Such a vault is as well encrypted as one with a password. The passkey then confirms the actions that would ask for the password.
- **No lock** comes after a warning and a tick. The vault key is stored beside the vault, so the encryption protects nothing. 2FA Chest then never locks, and says in Settings that this is dangerous.
- The first lock on an open vault gets a new vault key. All records are encrypted again, and the undo copies are dropped, in the one step that saves the lock.
- With a lock, setup and Settings say that anyone at the computer can see the codes while 2FA Chest is unlocked.

## Why

- A password that the user doesn't want is written on a note or forgotten. Mikolaj decided that it must not block the use of 2FA Chest, provided that the danger is said.
- An open vault with a hidden key somewhere else in Chrome would look safer than it is. Everything that Chrome stores can be copied together.

## Limits

- "No lock" breaks the promise that a copy of the vault is useless. This is the user's own choice, never the default.
- Adding a lock later can't undo what was copied before. Chrome may also keep overwritten data on the disk for some time. Accounts from the time without a lock are safest when they get new secrets.
