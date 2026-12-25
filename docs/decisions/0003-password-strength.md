# 3. Password strength and suggested passphrases

Date: 25 December 2026. Task: T-019.

## Decision

- **Strength check:** `@zxcvbn-ts/core` 4.3.0 with its common and English word lists. MIT licence, and the word lists keep their own licences.
- **Suggested passphrases:** six words from the EFF's large list of 7,776 words, about 77 bits. The list is in this repository, so no library is needed for it.

Both run on the user's computer. The licence notices are in `public/THIRD-PARTY-NOTICES.txt`, which is part of the extension.

## Why

Password rules such as “one digit and one symbol” accept `Password123!`. An estimator that knows common passwords, names and keyboard patterns does not.

## Cost and limits

- The word lists add about 1.7 MB to the extension. They load only when someone types their own password in setup.
- It is an estimate. It knows English, so a password of common words in another language can look stronger than it is. More languages can be added later.
- The keeper itself checks only the length. The full check happens in the setup page, which is the only page that can create a vault.
