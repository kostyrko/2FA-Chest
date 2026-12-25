# Contributing

A change is finished when:

- `npm run check` passes and new behaviour has a test.
- The documents still match what the code does.
- No permission or library was added without a written reason in `docs/decisions`.

Rules that protect users:

- **Invented secrets only.** This repository's whole history may become public.
- **No network.** The extension's pages must not be able to connect to anything.
- **Secrets stay in the keeper.** Other parts receive finished codes. The exceptions are adding an account, exporting a backup and showing a secret after the password.
- **Fill only after the user acts**, and never submit a form.
- **Libraries** are pinned to exact versions and kept to a minimum.
- Code from Authenticator-Extension may be reused with its MIT notice. Do not copy from `Narenkumar1234/authenticator-app`, which shows no licence.
