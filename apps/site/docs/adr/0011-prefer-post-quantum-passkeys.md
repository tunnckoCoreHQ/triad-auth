# Prefer post-quantum passkeys

Triad offers ML-DSA before every other algorithm when a Passkey is created, in the order ML-DSA-65, ML-DSA-44 and ML-DSA-87. ES256 comes next, then EdDSA and RS256. The authenticator uses the first one that it supports, so a Passkey is post-quantum when the device can make one and ES256 when it cannot. RS256 stays for TPMs that have nothing else. The Account Holder can also choose one key type, and then gets that type or an error.

ML-DSA-65 leads because Apple and Google chose it, with ML-DSA-87, for their platform keys, and it has a higher security level than ML-DSA-44. All three are offered, because an authenticator may have only one of them. A Passkey keeps the algorithm it was created with. To change it, the Account Holder attaches a new Passkey. The Source Identifier of a Passkey account comes from its public key, so a new Passkey does not change the account.

Workers verifies ML-DSA only with the `webcrypto_modern_algorithms` compatibility flag. Without it, ML-DSA Passkeys cannot register or sign in, so the flag must stay. Better Auth has no setting for the algorithms and still asks for SimpleWebAuthn 13, which cannot verify ML-DSA. A patch adds the setting, and an override selects version 14. Remove both when Better Auth has them.

Wallets made from a Passkey do not change. They come from its PRF output, and their signatures follow the chain.
