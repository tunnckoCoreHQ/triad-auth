import { createHmac, generateKeyPairSync, type KeyObject, sign } from "node:crypto";

import { sha256 } from "@noble/hashes/sha2.js";
import { concatBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { isoBase64URL, isoCBOR } from "@simplewebauthn/server/helpers";

type CoseKey = Array<[number, number | Uint8Array]>;

const ES256 = -7;

// The COSE algorithm of each key type that Accounts offers.
export const KEY_TYPES = {
  "P-256": ES256,
  "ML-DSA-44": -48,
  "ML-DSA-65": -49,
  "ML-DSA-87": -50,
} as const;

export type KeyType = keyof typeof KEY_TYPES;

const USER_PRESENT = 0x01;
const USER_VERIFIED = 0x04;
const ATTESTED_CREDENTIAL = 0x40;

// WebAuthn hashes each PRF input with this context before the authenticator sees it.
const PRF_CONTEXT = utf8ToBytes("WebAuthn PRF\0");

function counterBytes(value: number): Uint8Array {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value);

  return bytes;
}

function jwkBytes(value: unknown): Uint8Array {
  return isoBase64URL.toBuffer(typeof value === "string" ? value : "");
}

// A PRF input arrives as bytes from a page, or as base64url in JSON options.
function inputBytes(value: unknown): Uint8Array | undefined {
  if (typeof value === "string") {
    return isoBase64URL.toBuffer(value);
  }
  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value);
  }

  return ArrayBuffer.isView(value)
    ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
    : undefined;
}

function prfInput(extensions: unknown): Uint8Array | undefined {
  const prf =
    typeof extensions === "object" && extensions !== null
      ? Reflect.get(extensions, "prf")
      : undefined;
  const evaluation = typeof prf === "object" && prf !== null ? Reflect.get(prf, "eval") : undefined;

  return typeof evaluation === "object" && evaluation !== null
    ? inputBytes(Reflect.get(evaluation, "first"))
    : undefined;
}

function requested(extensions: unknown, name: string): boolean {
  return typeof extensions === "object" && extensions !== null && Reflect.has(extensions, name);
}

// The key pairs an authenticator can make, by COSE algorithm.
const KEY_PAIRS = new Map<number, () => { privateKey: KeyObject; publicKey: CoseKey }>([
  [
    ES256,
    () => {
      const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
      const { x, y } = publicKey.export({ format: "jwk" });

      return {
        privateKey,
        publicKey: [
          [1, 2],
          [3, ES256],
          [-1, 1],
          [-2, jwkBytes(x)],
          [-3, jwkBytes(y)],
        ],
      };
    },
  ],
  ...(
    [
      [KEY_TYPES["ML-DSA-44"], "ml-dsa-44"],
      [KEY_TYPES["ML-DSA-65"], "ml-dsa-65"],
      [KEY_TYPES["ML-DSA-87"], "ml-dsa-87"],
    ] as const
  ).map(
    ([algorithm, name]) =>
      [
        algorithm,
        () => {
          const { privateKey, publicKey } = generateKeyPairSync(name);
          const { pub } = publicKey.export({ format: "jwk" });

          return {
            privateKey,
            publicKey: [
              [1, 7],
              [3, algorithm],
              [-1, jwkBytes(pub)],
            ] satisfies CoseKey,
          };
        },
      ] as const,
  ),
]);

export type AuthenticatorOptions = {
  // Whether the authenticator evaluates the PRF extension, which turns on a passkey wallet.
  prf?: boolean;
};

// A user-verifying platform authenticator, run in the browser at `origin`. It supports
// `algorithms` and holds one discoverable passkey.
export function createAuthenticator(
  origin: string,
  algorithms: readonly number[] = [ES256],
  { prf = false }: AuthenticatorOptions = {},
) {
  let secretKey: KeyObject | undefined;
  let userHandle: string | undefined;
  const rawId = crypto.getRandomValues(new Uint8Array(16));
  const id = isoBase64URL.fromBuffer(rawId);
  // The secret behind the PRF results of this passkey, like the CredRandom of CTAP hmac-secret.
  const prfSecret = crypto.getRandomValues(new Uint8Array(32));
  let counter = 0;

  const clientData = (type: string, challenge: string) =>
    utf8ToBytes(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  const authenticatorData = (rpId: string, flags: number, attested = new Uint8Array()) =>
    concatBytes(sha256(utf8ToBytes(rpId)), Uint8Array.of(flags), counterBytes(counter), attested);
  const evaluate = (input: Uint8Array) =>
    new Uint8Array(
      createHmac("sha256", prfSecret)
        .update(sha256(concatBytes(PRF_CONTEXT, input)))
        .digest(),
    );

  function register(options: {
    challenge: string;
    rp: { id: string };
    user?: { id?: string };
    pubKeyCredParams: Array<{ alg: number }>;
    extensions?: unknown;
  }) {
    const chosen = options.pubKeyCredParams.find(({ alg }) => algorithms.includes(alg))?.alg;
    const pair = chosen === undefined ? undefined : KEY_PAIRS.get(chosen)?.();
    if (!pair) {
      throw new Error("The authenticator supports none of the requested algorithms");
    }
    secretKey = pair.privateKey;
    userHandle = options.user?.id;
    const publicKey = isoCBOR.encode(new Map(pair.publicKey));
    const lengthBytes = Uint8Array.of(rawId.length >> 8, rawId.length & 0xff);
    const attested = concatBytes(new Uint8Array(16), lengthBytes, rawId, publicKey);
    const flags = USER_PRESENT | USER_VERIFIED | ATTESTED_CREDENTIAL;
    const attestationObject = isoCBOR.encode(
      new Map<string, string | Map<never, never> | Uint8Array>([
        ["fmt", "none"],
        ["attStmt", new Map<never, never>()],
        ["authData", authenticatorData(options.rp.id, flags, attested)],
      ]),
    );

    return {
      id,
      rawId: id,
      type: "public-key",
      response: {
        clientDataJSON: isoBase64URL.fromBuffer(clientData("webauthn.create", options.challenge)),
        attestationObject: isoBase64URL.fromBuffer(attestationObject),
        transports: ["internal"],
      },
      clientExtensionResults: {
        ...(requested(options.extensions, "credProps") ? { credProps: { rk: true } } : {}),
        ...(prf && requested(options.extensions, "prf") ? { prf: { enabled: true } } : {}),
      },
      authenticatorAttachment: "platform",
    };
  }

  function assert(options: { challenge: string; rpId: string; extensions?: unknown }) {
    counter += 1;
    const data = authenticatorData(options.rpId, USER_PRESENT | USER_VERIFIED);
    const client = clientData("webauthn.get", options.challenge);
    if (!secretKey) {
      throw new Error("The authenticator has no passkey");
    }
    const hash = secretKey.asymmetricKeyType === "ec" ? "sha256" : null;
    const signature = new Uint8Array(sign(hash, concatBytes(data, sha256(client)), secretKey));
    const input = prf ? prfInput(options.extensions) : undefined;

    return {
      id,
      rawId: id,
      type: "public-key",
      response: {
        clientDataJSON: isoBase64URL.fromBuffer(client),
        authenticatorData: isoBase64URL.fromBuffer(data),
        signature: isoBase64URL.fromBuffer(signature),
        ...(userHandle ? { userHandle } : {}),
      },
      clientExtensionResults: input ? { prf: { results: { first: evaluate(input) } } } : {},
    };
  }

  return { id, register, assert };
}

export type Authenticator = ReturnType<typeof createAuthenticator>;
