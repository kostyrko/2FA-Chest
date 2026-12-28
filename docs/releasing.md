# Releasing

Nothing goes into the Chrome Web Store without Mikolaj's go-ahead.

## Before the first release

- Turn on two-step sign-in for the Google account that owns the store entry. Google requires it, and a stolen account could send a harmful update to everybody.
- Turn on two-step sign-in on GitHub too.
- Make the repository public together with the release, and then turn on private vulnerability reporting under Settings, Security. The About part of the extension links to it.
- The privacy statement needs an address that everybody can open.

## Every release

1. Raise the version in `package.json` and `public/manifest.json`. A test checks that they are the same. Run `npm install --package-lock-only`.
2. Merge that into `main`, and wait until the check passes there.
3. On that commit, run `npm ci --ignore-scripts` and `npm run package`. It prints the SHA-256 of `2fa-chest-<version>.zip`.
4. Open the same commit's check on GitHub and look at the step `npm run package`. **Upload only if both SHA-256 values are the same.** Then no single computer could have changed the package.
5. Load the unpacked zip in a separate Chrome profile that has a vault from the previous version. Unlock it, copy a code, and check a backup.
6. Upload the zip in the store's dashboard. When you submit it for review, turn off automatic publishing, so that you choose the moment. An approved version waits for 30 days at most.
7. After publishing, tag the commit `v<version>`, and write its SHA-256 into the release on GitHub.

Google writes that most reviews take a few days, and some a few weeks.

## If a release is bad

**Going back.** The dashboard can publish the previous version again under a new number, without a review and within minutes. This is the fastest way. It is safe only if the previous version can read what the bad one has stored. So a release that changes the format of the vault says so in its notes, and must be fixed with a new version instead.

**Going forward.** Fix it, raise the version and follow the steps above. This one is reviewed.

Tell the users in either case if their data was at risk.

## Checking a release yourself

Anybody can do steps 3 and 4 for a tag. The package holds the readable files that `npm run build` writes, without the `key` field of the manifest. The store adds a signature of its own to what it sends to users, in the folder `_metadata`, and may write its own update address into the manifest. All other files must be the same.
