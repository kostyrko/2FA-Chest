# 7. Backup files

Date: 26 December 2026. Tasks: T-032, T-033. The format is described in [backup-format.md](../backup-format.md).

## Decision

- Each file has its own random key. The vault key is never in it. A passphrase locks it with Argon2id, and the recovery key can open it too.
- The file is AES-256-GCM throughout, with no public-key encryption, which is what quantum computers mainly threaten. We say "quantum-resistant", never "quantum-proof".
- An export must not ask for the recovery key, because that key belongs away from the computer. So a second key is derived from it when it is made, and kept in the vault's header, encrypted with the vault key. It opens backup files but not the vault, and the recovery key can't be worked out from it.
- A file counts as a backup only after the user has picked it, typed its passphrase, and every account in it matched the vault. The vault then remembers which accounts were in it, with their code settings. The popup counts the others.
- That memory is stored with the counters, which have no undo copies. Undoing a change must not make an account look backed up when it isn't, and must not bring back an old counter.

## Limits

- 2FA Chest can't know whether the file still exists later, or where it is.
- A new recovery key opens only files made after it. Older files still open with the old key and with their own passphrase.
- Recovery keys made before this change can't open backups. The page says so and suggests making a new one.
- Someone who takes over an unlocked vault can take the codes with or without this feature. The export asks for the password first, so that a passer-by can't make one.
