# 1. Libraries for Argon2id and QR codes

Date: 25 December 2026. Task: T-004.

## Decision

| Need                   | Library         | Version | Licence           |
| ---------------------- | --------------- | ------- | ----------------- |
| Argon2id               | `@noble/hashes` | 2.5.1   | MIT               |
| Read and draw QR codes | `qr`            | 0.7.2   | MIT or Apache-2.0 |

Both are plain JavaScript with no further dependencies or install scripts. So the extension needs no WebAssembly, and its content policy does not have to allow it. Everything in the store package stays readable.

## Argon2id

64 MiB, 3 passes, 1 lane, on the development container (Linux, Node 22):

| Library                          | Time   |
| -------------------------------- | ------ |
| `hash-wasm` 4.13.0 (WebAssembly) | 200 ms |
| `@noble/hashes` 2.5.1            | 524 ms |

Both gave the same result. In a Chromium worker, noble took 1.2 seconds. That is once per unlock and acceptable here. It must still be measured on a slow laptop (T-015). If it is too slow there, `hash-wasm` is the fallback, at the cost of allowing WebAssembly. Lowering the settings is not.

noble's 2022 audit by Cure53 covered version 1.0.0, before many later changes. It is not an audit of the version used here.

## QR codes

Nine generated 1600 by 1000 screenshots: plain, small, on a dark page, without a white border on a dark page, inverted, rotated, scaled with JPEG noise, dense, and two codes at once.

| Library            | Result                                                          |
| ------------------ | --------------------------------------------------------------- |
| `qr` 0.7.2         | Read 8. With two codes, it returns one.                         |
| `zxing-wasm` 3.1.9 | Read 8, including both of two. Needs a 959 kB WebAssembly file. |
| `jsqr` 1.4.0       | Read 7. Missed the image with two codes.                        |

None read a code without a white border on a dark page. The extension says so when it finds nothing, and offers the secret and a copied picture instead. A copied picture gets a white border before reading, because it often shows only the code itself.

For several codes on one page, `qr` reports where it found a code. The extension paints over that area and searches again. The tests do this with four codes on one page.

## Trade-off

Both libraries come from the same maintainer, so one stolen account could affect both. Versions are therefore pinned, the lock file holds their checksums, and an update is reviewed like any other change.
