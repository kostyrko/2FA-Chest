# 9. Which part of an address somebody registered

Date: 26 December 2026. Tasks: T-040 and T-041.

## Decision

`tldts` 7.6.10 (MIT). It contains the Public Suffix List, which says that `shop.co.uk` and `someone.github.io` are registered names while `co.uk` and `github.io` are not. No rule can work that out, and a list of our own would soon be wrong.

It has no install scripts and asks nothing from the network. The list in it is as old as the version, so it must be updated now and then. It adds about 340 kB to the package, unpacked.

## What depends on it

- Whether subdomains may be allowed. They may not for `github.io`, because each of them belongs to somebody else.
- Which part of an address is shown in bold.
- Which names are compared to notice an imitation.

A plain allowed site doesn't depend on it: scheme, host and port must be the same.

## What is noticed

An imitation is a letter of another alphabet that looks the same, a digit for a letter, `rn` for `m`, one changed letter in names of 5 to 7 letters, up to two in longer names, or an allowed address in front of another one, as in `github.com.example.net`. `tests/unit/look-alike.test.ts` has the full table, also of what gives no warning.

Another ending or an addition, as in `github.co` or `github-login.com`, gives only a hint, because many real sites are named like that.
