# 4. Recovery key

Date: 25 December 2026. Asked for by Mikolaj.

## Decision

- Setup offers a recovery key: 160 random bits, written as eight groups of four letters and digits, plus a ninth group that shows typing mistakes. The user can go on without one.
- The key is a second lock on the vault key. It opens the vault only to set a new password.
- Using it replaces the password and the recovery key in one save. An interruption leaves either the old pair or the new pair working.
- The key is shown once and stored nowhere. The vault holds only the vault key locked by it.

## Why

- Without it, a forgotten password means losing every code. Recovery by email would need a server that holds something able to open the vault, and answers to security questions are easy to guess.
- 160 bits cannot be guessed, also not with the help of a quantum computer. So the lock uses HKDF-SHA-256, which is quick, instead of Argon2id. For the same reason the waits after wrong passwords do not apply to it.
- The alphabet has no I, L, O or U, and typed look-alikes are accepted, because the key is copied by hand.

## Limits

- It is a second way in. Someone who has both the key and a copy of the vault can open that copy.
- Replacing the key does not change the vault key. Someone who already had a copy of the vault and the old key could also open later copies. Changing the password has the same limit.
- It needs the vault's data. After a lost computer or a removed extension, only a backup file helps.
- The header of vaults made before this change has no recovery lock. They still open.
