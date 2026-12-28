# 2FA Chest

A Chrome extension that keeps two-step login codes in an encrypted vault and fills them only on the right site. Workbench, a mode for testers, adds checks for how a login handles expired, early and reused codes.

Make a backup, and keep another way into each account, such as the site's own recovery codes. The security has not been reviewed independently yet. [What was checked](docs/security-review.md) is written down.

The only official copy is [2FA Chest in the Chrome Web Store](https://chromewebstore.google.com/detail/mcklflndjlnlmgfdjafbbofdoljddnoj). The link works once Google has approved the first version. A vault does not carry over from a copy that you built yourself, so move it with a backup file.

Its website, <https://kostyrko.github.io/2FA-Chest/>, shows what it solves and how to use it.

## Develop

Needs Node 22 or later.

```sh
npm ci
npm run build        # writes the extension to dist/
npm run check        # style, types, unit tests, browser tests
```

The browser tests need Chromium once: `npx playwright install chromium`.

To try it, open `chrome://extensions`, turn on Developer mode, choose "Load unpacked" and pick `dist`.

### A login to try it with

`npm run test-login` starts a small login page with 2FA on <http://localhost:4180>. Scan its QR code with 2FA Chest, then log in with the code. Hash, length and period can be changed, and typical mistakes of a server can be switched on one by one, such as accepting a code twice. It runs only on your computer and keeps nothing.

| Folder           | Holds                                                |
| ---------------- | ---------------------------------------------------- |
| `src/background` | Service worker: storage                              |
| `src/fill`       | The script that puts a code into a website's field   |
| `src/keeper`     | Hidden page that holds the vault key while unlocked  |
| `src/popup`      | The popup                                            |
| `src/setup`      | First-time setup                                     |
| `src/recovery`   | Getting back in with the recovery key                |
| `src/unlock`     | The small window that asks for a passkey             |
| `src/locks`      | Choosing a password, showing a recovery key          |
| `src/backup`     | Backup files: saving, checking, restoring            |
| `src/undo`       | Earlier versions, and going back to them             |
| `src/history`    | When and where codes were used, if the user wants it |
| `src/report`     | The results of the code tests, as text or JSON       |
| `src/import`     | Accounts from pictures and from Google Authenticator |
| `src/account`    | The page to edit or delete an account                |
| `src/core`       | Codes and setup links, without the browser           |
| `src/vault`      | Encryption and safe saving                           |
| `tests`          | Unit tests and browser tests                         |
| `test-login`     | A login page with mistakes that can be switched on   |
| `site`           | The website, published from `main` by GitHub Pages   |
| `trials`         | Experiments that answer one technical question each  |
| `docs`           | Backup format, security review, releasing            |
| `docs/decisions` | Technical decisions and their reasons                |

## Security

See [SECURITY.md](SECURITY.md). Never put a real code, secret or password in this repository, its issues or its tests.

## Privacy and releases

2FA Chest sends nothing anywhere. See [PRIVACY.md](PRIVACY.md). How a version gets into the store, and how to check that it was made from this code, is in [docs/releasing.md](docs/releasing.md). [CHANGELOG.md](CHANGELOG.md) says what each version brings.

## Licence

[MIT](LICENSE)
