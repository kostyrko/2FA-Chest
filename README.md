# 2FA Chest

A Chrome extension that keeps two-step login codes in an encrypted vault and fills them only on the right site. Workbench, a mode for testers, adds checks for how a login handles expired, early and reused codes.

**Status: early development. Test vaults will not carry over to the store version. Do not rely on it for real accounts.**

## Develop

Needs Node 22 or later.

```sh
npm ci
npm run build        # writes the extension to dist/
npm run check        # style, types, unit tests, browser tests
```

The browser tests need Chromium once: `npx playwright install chromium`.

To try it, open `chrome://extensions`, turn on Developer mode, choose "Load unpacked" and pick `dist`.

| Folder           | Holds                                                |
| ---------------- | ---------------------------------------------------- |
| `src/background` | Service worker: storage, filling                     |
| `src/keeper`     | Hidden page that holds the vault key while unlocked  |
| `src/popup`      | The popup                                            |
| `src/setup`      | First-time setup                                     |
| `src/recovery`   | Getting back in with the recovery key                |
| `src/unlock`     | The small window that asks for a passkey             |
| `src/locks`      | Choosing a password, showing a recovery key          |
| `src/backup`     | Backup files: saving, checking, restoring            |
| `src/undo`       | Earlier versions, and going back to them             |
| `src/import`     | Accounts from pictures and from Google Authenticator |
| `src/account`    | The page to edit or delete an account                |
| `src/core`       | Codes and setup links, without the browser           |
| `src/vault`      | Encryption and safe saving                           |
| `tests`          | Unit tests and browser tests                         |
| `trials`         | Experiments that answer one technical question each  |
| `docs`           | The format of a backup file                          |
| `docs/decisions` | Technical decisions and their reasons                |

## Security

See [SECURITY.md](SECURITY.md). Never put a real code, secret or password in this repository, its issues or its tests.

## Licence

[MIT](LICENSE)
