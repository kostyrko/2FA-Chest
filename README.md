# 2FA Chest

A Chrome extension that keeps two-step login codes in an encrypted vault and fills them only on the right site. Workbench, a mode for testers, adds checks for how a login handles expired, early and reused codes.

**Status: early development. It cannot store codes yet. Do not rely on it for real accounts.**

## Develop

Needs Node 22 or later.

```sh
npm ci
npm run build        # writes the extension to dist/
npm run check        # style, types, unit tests, browser tests
```

The browser tests need Chromium once: `npx playwright install chromium`.

To try it, open `chrome://extensions`, turn on Developer mode, choose "Load unpacked" and pick `dist`.

| Folder           | Holds                                               |
| ---------------- | --------------------------------------------------- |
| `src/background` | Service worker: storage, alarms, filling            |
| `src/keeper`     | Hidden page that holds the vault key while unlocked |
| `src/popup`      | The popup                                           |
| `tests`          | Unit tests and browser tests                        |
| `trials`         | Experiments that answer one technical question each |
| `docs/decisions` | Technical decisions and their reasons               |

## Security

See [SECURITY.md](SECURITY.md). Never put a real code, secret or password in this repository, its issues or its tests.

## Licence

[MIT](LICENSE)
