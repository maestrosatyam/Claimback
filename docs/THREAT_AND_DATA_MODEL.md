# Threat and data model

## Data classes
| Data | Where it lives | Leaves the device? |
| --- | --- | --- |
| Pasted document text or screenshot | memory only (React state, blob URL); not persisted | Never as an original. Only as a user-reviewed copy (masked text or a re-encoded, redacted PNG) after the user approves the exact payload. |
| Form facts (dates, airports, amounts) | memory, or IndexedDB on the device if the user saves a claim | The rules run locally and never send them. The optional rewrite of the letter sends the draft, which contains route, date and amount facts, but not the user's name, references or the original document. |
| Draft letter | memory only | Only the template text with placeholders, for the optional rewrite, after approval. |
| Name and contact for the signature | `localStorage` key `claimback-profile`, only if the user ticks "remember" | Never sent to any model; placeholders are filled locally after any rewrite. The user can forget it in the app. |
| Grant records | IndexedDB `claimback-grants` (grant id, payload digest, status, timestamps) | No. They contain no document content. |
| Cached assets | service-worker cache of the static shell and example images | No model output, tokens or uploads are cached. |
| Own-model settings (optional) | `sessionStorage`, or `localStorage` if the user chooses to remember | Sent only to the endpoint the user entered. |

## Controls (covered by unit or integration tests unless noted)
1. The on-device module cannot name a cloud mode (`tests/structure.test.ts`).
2. One dispatch gate: the payload digest and the image SHA-256 are recomputed at send time, then a one-use grant is claimed atomically (IndexedDB transaction), then the request is sent. A stale revision, an edited payload, the wrong purpose, expiry, replay or exceeding the per-session limit of 12 calls all block the request before any network call.
3. Redaction changes bytes: canvas masks are flattened into a newly encoded PNG with metadata dropped; the grant binds that image's SHA-256.
4. Model output is data. It is parsed strictly against an allowlist of field names and only pre-fills a form the user confirms. Amounts and deadlines come from code and cited rules. A rewritten letter must preserve every number, date and placeholder, and must add no links, or it is discarded.
5. Document text is never rendered as HTML or a link; the only anchors come from the fixed table in `src/claims/sources.ts`.
6. Source honesty: the requested mode and the SDK-reported `inferenceSource` are recorded separately, and a request for on-device inference answered from the cloud is discarded. Some browsers ship a stub Prompt API that echoes its prompt while the SDK reports `on_device`; the app treats such output as invalid.
7. The optional own-model path is compiled in by default and can be removed with `VITE_ENABLE_BYO=false`. When present, the content security policy's `connect-src` allows `https:` and localhost so that the user's own endpoint can be reached. It does not use Firebase AI Logic or App Check.

## Scope and limits
- Names and addresses are not detected automatically for masking; the interface says so.
- IndexedDB and `localStorage` are not encrypted. The app makes no claim of anonymity or certification.
- No full network audit of every channel has been performed.
