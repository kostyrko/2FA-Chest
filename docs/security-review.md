# Security review before the pilot

Date: 26 December 2026. Task: T-056. Done by Claude, which also wrote the code, so this is no independent review. One by somebody else is still worth having before the public release.

## What was read

Everything that touches keys, storage, messages between the parts, backup files, imported codes, allowed sites and filling, and the permissions, the content security policy, the libraries and the checks on GitHub. `npm audit` knew of no problem in the libraries.

## Found and fixed

| Problem                                                                                                      | Weight | Change                                                                |
| ------------------------------------------------------------------------------------------------------------ | ------ | --------------------------------------------------------------------- |
| On a Mac, Chrome goes on running without windows. Closing the last one left the vault open until auto-lock.  | Medium | Closing the last window locks the vault.                              |
| A site with `http` could be allowed without a word, although others on the network can read the code there.  | Medium | A warning wherever such a site is allowed. This computer is excepted. |
| A copied secret, recovery key or passphrase stays in the clipboard, and nothing said so.                     | Low    | A note appears after copying.                                         |
| The code tests asked for a due code by themselves, which counted as use and put off auto-lock.               | Low    | Only what the user does counts.                                       |
| A code test under way while the vault was locked and unlocked again could have come back to life.            | Low    | It ends with the lock.                                                |
| A backup file made by an attacker could name an account “constructor” and break the counter of that account. | Low    | Such ids are refused.                                                 |
| Only the sender's address was checked in messages. Pages did not check who says that the vault is locked.    | Low    | The origin that Chrome gives is checked too, everywhere.              |

No way was found for a website or another extension to get at the vault.

## Known limits

These are accepted, and the product must not promise more.

- While the vault is unlocked, someone with developer tools at the computer can reach everything in it, and so can harmful software.
- All pages of 2FA Chest get the current and the next codes of all accounts while it is unlocked.
- Changing the password locks the same vault key again. Somebody with an old copy of the vault and the old password gets that key, and can also read later copies. Only new secrets on the sites help then.
- The count of wrong passwords is stored without encryption, so someone who can change Chrome's files can reset it. Against a copied vault, only the strength of the password counts.
- Chrome removes deleted records from the disk when it tidies its files, not at once. They stay encrypted.
- A user can copy a code by hand on any site.
- Auto-lock settings, the last space as a random number, and whether Workbench is on can be read without the password.

## Not tested

- Locking with the last window, with the screen, and after sleep, on a real Mac.
- Filling on real websites.
- Unlocking with Windows Hello.
