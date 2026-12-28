# 10. Clearing the clipboard

Date: 28 December 2026. Function: A-7.

## Decision

A setting, off by default, empties the clipboard 30 seconds after a code was copied. Turning it on asks Chrome for the optional permission `clipboardWrite`, and turning it off gives that permission back.

The hidden page does it, with `document.execCommand("copy")`. The popup is often closed by then, and Chrome may stop the service worker. The newer clipboard functions need a page with the focus, which a hidden page never has.

## Limits

- Anything else copied in the meantime is removed too. To compare first, the extension would have to read the clipboard, which needs another permission.
- A program that keeps a clipboard history may still have the code.
- If Chrome is closed within the 30 seconds, the code stays.
- Only codes are cleared. A copied secret, recovery key or passphrase may need more than 30 seconds to store, so a note says that it stays.

## Checked

A browser test copies a code, closes every page of 2FA Chest, locks the vault, and finds the clipboard empty after 30 seconds. In that test the permission is there from the start, because nobody can answer Chrome's question in it. Turning the setting on in a normal installation has to be tried by hand.
