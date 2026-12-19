---
"triad-auth": minor
---

New passkeys use ML-DSA, a post-quantum signature, when the device or password manager supports it. Other devices keep using P-256. The sign-in page and the passkeys page let you choose the key type. The passkeys page and `listPasskeys` show the algorithm of each passkey. The `pubkey` claim of an ML-DSA passkey is a JWK with `kty: "AKP"`.
