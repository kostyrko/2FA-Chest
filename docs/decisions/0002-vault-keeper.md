# 2. The vault key lives in a hidden page

Date: 25 December 2026. Tasks: T-012, T-017 and T-018.

## Decision

While the vault is unlocked, its key is kept in memory by one hidden page (Chrome calls it an offscreen document). The service worker cannot do this, because Chrome stops it after a short time without work. If the hidden page is gone, the vault is locked.

## The trial

Two runs of 62 minutes each in Chromium 159 on Linux, without a debugger attached, because that would keep the service worker alive:

| Run                         | Result                                                                                      |
| --------------------------- | ------------------------------------------------------------------------------------------- |
| A check every 2 minutes     | 31 checks passed. The service worker was started 32 times, and the page was never replaced. |
| One check, after 61 minutes | Passed. The same page still held the key, although nothing had used it.                     |

Each check decrypted a sample with the key and confirmed that the key cannot be exported. Run it again with `npm run trial:keeper -- 62 2`.

## Locking

- The keeper checks two clocks before every answer: the computer's, which moves on during sleep, and one that ignores changes of the time setting.
- Its own timer also locks when nobody asks. In a browser test with one minute set, it did so on time.
- So the `alarms` permission, which the plan had listed, is not needed and was removed.

## Not tested yet

- Chrome on a Mac: sleep, screen lock, and an hour of real use.
- A computer that is short of memory. Chrome may close the hidden page then, which locks the vault.
