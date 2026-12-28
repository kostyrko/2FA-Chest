# Privacy

Last changed: 28 December 2026.

**2FA Chest sends nothing to us or to anyone else.** It has no server, no account, no advertising and no usage statistics. Its pages are not allowed to open any network connection.

## What it keeps, and where

Everything is kept in Chrome's storage on your own computer. Chrome does not sync it.

| What                                                                                                      | When                                 | Protected by                         |
| --------------------------------------------------------------------------------------------------------- | ------------------------------------ | ------------------------------------ |
| Your accounts: names (often email addresses), secrets, code settings, the sites you allow, labels, spaces | When you add them                    | Encryption                           |
| Up to ten earlier versions of them, so that you can undo a mistake                                        | With every change                    | Encryption                           |
| A history of when, and on which site, you copied or filled a code. It holds no codes.                     | Only if you turn it on. For 90 days. | Encryption                           |
| Settings, such as the auto-lock time, the look, and how often a password was wrong                        | When you use 2FA Chest               | Not encrypted. They name no account. |

The encryption protects your data only if you set a password or use Touch ID. Without either, anyone who can use your computer or copies its files can open it. 2FA Chest tells you so before you decide.

A backup file is made only when you ask for one. It is encrypted, and it goes where you save it.

## What it looks at on websites

It has no standing access to websites. Only when you open it, or press its keyboard shortcut, Chrome lets it look at the page in front of you. It then uses:

- the address and title of the page, to find the matching account, to warn about imitations and to suggest a name,
- a picture of the visible part of the page, only when you press the button to scan its QR code. The picture is read on your computer and is not kept,
- the input fields of the page and their labels, only when you press the button to fill in a code, to find the right field. What you typed there is not kept. The site then gets that one code.

None of this is kept, except what you save yourself, such as the account in a QR code, its name and its allowed sites, and the history described above if you turned it on.

## The kinds of data, in the store's words

The Chrome Web Store asks which kinds of data an extension handles, also if they never leave your computer. For 2FA Chest these are:

| Kind                                | What it is here                                                                                | Kept                        |
| ----------------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------- |
| Personally identifiable information | Account names, which are often email addresses                                                 | Yes, with your accounts     |
| Authentication information          | The secrets of your accounts, and the codes made from them. Your password itself is not kept.  | Secrets yes, codes no       |
| Web history                         | The address and title of the open page, the sites you allow, and the history if you turn it on | Only allowed sites, history |
| Website content                     | The picture of the page for a QR code, and the input fields for filling a code                 | No                          |

None of it is sent to us or to anyone else, sold, or used for anything but showing, filling and testing your codes.

## Other programs

- **Clipboard:** a code or secret that you copy can be read by other programs. You can let 2FA Chest clear copied codes after 30 seconds.
- **Touch ID and passkeys:** the passkey is kept by the password manager that you choose, for example iCloud Keychain, which may sync it. Your accounts and your fingerprint are not part of it.
- **Chrome:** Google counts installations of extensions. That is Google's doing, under Google's own privacy policy.

## Deleting everything

Removing 2FA Chest from Chrome deletes everything that it keeps. Backup and report files that you saved stay until you delete them.

## Google's rules

The use of information received from Google APIs will adhere to the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), including the Limited Use requirements.

## Questions and changes

Write to <mkostyrko+2fachest@gmail.com>, without real codes or secrets. For a security problem, see [SECURITY.md](SECURITY.md). Changes to this page are visible in its history.
