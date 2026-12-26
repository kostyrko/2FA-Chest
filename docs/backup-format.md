# Backup file, version 1

A backup is one JSON object in UTF-8, on one line. The usual name is `2fa-chest-backup-<date>.json`. Base64 is the standard kind with padding.

```json
{
  "format": "2fa-chest-backup",
  "version": 1,
  "createdAt": "2026-12-26T19:00:00.000Z",
  "locks": [
    {
      "type": "argon2id",
      "memoryKiB": 65536,
      "passes": 3,
      "lanes": 1,
      "salt": "…",
      "nonce": "…",
      "lockedKey": "…"
    },
    { "type": "recovery-key", "salt": "…", "nonce": "…", "lockedKey": "…" }
  ],
  "payload": { "cipher": "AES-256-GCM", "nonce": "…", "data": "…" }
}
```

Anyone can read when the file was made, how it is locked, and roughly how much it holds. Everything else is encrypted.

## Opening a file without 2FA Chest

If the extension is ever gone, this script still opens a backup. It needs Node 22 or later and a copy of this repository, and it asks for the passphrase or the recovery key. Nothing is saved or sent.

```sh
npm ci --omit=dev
node scripts/open-backup.mjs my-backup.json            # names and codes of this moment
node scripts/open-backup.mjs my-backup.json --links    # setup links, which other apps can take
```

The code of a counter-based account is the next one. The script does not change the counter in the file.

The rest of this page is enough to write such a script in another language.

## How a file is opened

All encryption is AES-256-GCM with a 12-byte nonce and a 16-byte tag at the end of the data. "JSON" below means the shortest form, as `JSON.stringify` writes it, in UTF-8.

1. **Get the key of a lock.** Any one lock is enough. Pass over types that you don't know.
   - `argon2id`: Argon2id version 1.3 of the passphrase (Unicode NFC, UTF-8) with `salt`, `memoryKiB`, `passes` and `lanes`, giving 32 bytes. Refuse less than 19,456 KiB or 2 passes, and more than 262,144 KiB, 10 passes or 4 lanes, because a hostile file could exhaust the computer.
   - `recovery-key`: first turn the recovery key into its 20 bytes (see `src/core/recovery-key.ts`). HKDF-SHA-256 of these with an empty salt and the info `2fa-chest-backup-key-1` gives 32 bytes. HKDF-SHA-256 of those with `salt` and the info `2fa-chest-backup-lock-1` gives the 32-byte key.
2. **Open the lock.** Decrypt `lockedKey` with that key and the lock's `nonce`. The result is the 32-byte file key. The additional data is the JSON of one of these:
   - `["2fa-chest-backup-lock", 1, "argon2id", memoryKiB, passes, lanes, salt]`
   - `["2fa-chest-backup-lock", 1, "recovery-key", salt]`
3. **Open the payload.** Decrypt `data` with the file key and the payload's `nonce`. The additional data is the JSON of the whole file without `payload.data`, with all fields in the order in which they stand in the file.

If any step fails, the passphrase is wrong or the file was changed. The two can't be told apart. Any changed character makes the file fail. Spaces or line ends added around the JSON do no harm.

## Content

The decrypted payload is JSON too:

| Field      | Content                                                                |
| ---------- | ---------------------------------------------------------------------- |
| `format`   | 1                                                                      |
| `space`    | The id of the only space in the file, or `null` if it has all of them  |
| `spaces`   | `id`, `name` and `color` of each space                                 |
| `accounts` | The accounts, as described by `Account` in `src/core/account.ts`       |
| `counters` | For the id of each counter-based account, the counter of its next code |

`tests/unit/backup-format-1.txt` is a sample. Its passphrase is `invented sample passphrase`, and everything in it is invented.
