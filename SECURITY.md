# Security

Please do not report security problems in a public issue.

Use **Report a vulnerability** on this repository's Security tab. If that is not available, open an issue that says only that you have a security report, without details, and we will arrange a private channel.

Do not include real codes, secrets or vault files. Invented ones are enough to show a problem.

## What the extension is designed to protect

While the vault is locked, stolen data should be unreadable without your password, passkey or recovery key. Without a password or passkey, nothing protects your codes. While the vault is unlocked, no browser extension can fully protect the codes. Malware on the computer is outside what an extension can stop.

The [security review](docs/security-review.md) lists what was checked and which limits are known.
