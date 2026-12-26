# 5. Unlocking with Touch ID or another passkey

Date: 25 December 2026. Asked for by Mikolaj. Windows is a beta, because nobody has tested it there yet.

## Decision

- A passkey is a third lock on the vault key, beside the password and the recovery key. It is off until the user turns it on in Settings, which needs the password.
- The passkey answers a stored question with 32 secret bytes (the WebAuthn "prf" extension). HKDF-SHA-256 turns them into the key of the lock. The secret is stored nowhere.
- The option is saved only after the new passkey was used once and gave the same secret. Some places accept a passkey but give no secret, and the user would find out only when locked out.
- The password always works, if there is one (see decision 6). It is required if it was not used for 14 days, so that the user does not forget it. The service worker refuses the passkey then, not only the page.
- The popup opens a small window for the system's prompt, because a popup closes when it loses the focus, and the prompt with it. Pages in tabs ask in place. After unlocking, the window closes and the popup opens again. If Chrome does not allow that, the small window shows the codes itself.
- It is offered on macOS and Windows, and only if Chrome says that the computer can check the person.

## Limits

- Passkeys are copied through the user's Apple, Google or Microsoft account. Someone who gets into that account and also has a copy of the vault could open it. The page says so before the passkey is made.
- Turning it off removes the lock, but the passkey stays in the user's passwords, because an extension can't delete it. An older copy of the vault can still be opened with it.
- The passkey belongs to the extension's ID. If the ID changes, it no longer works, and the password is needed.
- The 14 days are a reminder and not a protection. Someone who can change Chrome's files can reset them.
- The tests use Chrome's simulated passkey. Only a Mac shows how Touch ID really behaves.
