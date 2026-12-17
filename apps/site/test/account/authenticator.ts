import { generateKeyPairSync, type KeyObject, sign } from "node:crypto";

import { sha256 } from "@noble/hashes/sha2.js";
import { concatBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { isoBase64URL, isoCBOR } from "@simplewebauthn/server/helpers";

type CoseKey = Array<[number, number | Uint8Array]>;

const ES256 = -7;

const USER_PRESENT = 0x01;
const USER_VERIFIED = 0x04;
const ATTESTED_CREDENTIAL = 0x40;

function counterBytes(value: number): Uint8Array {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value);

  return bytes;
}

function jwkBytes(value: unknown): Uint8Array {
  return isoBase64URL.toBuffer(typeof value === "string" ? value : "");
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
      [-48, "ml-dsa-44"],
      [-49, "ml-dsa-65"],
      [-50, "ml-dsa-87"],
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

// A user-verifying platform authenticator, run in the browser at `origin`. It supports `algorithms`.
export function createAuthenticator(origin: string, algorithms = [ES256]) {
  let secretKey: KeyObject | undefined;
  const rawId = crypto.getRandomValues(new Uint8Array(16));
  const id = isoBase64URL.fromBuffer(rawId);
  let counter = 0;

  const clientData = (type: string, challenge: string) =>
    utf8ToBytes(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  const authenticatorData = (rpId: string, flags: number, attested = new Uint8Array()) =>
    concatBytes(sha256(utf8ToBytes(rpId)), Uint8Array.of(flags), counterBytes(counter), attested);

  function register(options: {
    challenge: string;
    rp: { id: string };
    pubKeyCredParams: Array<{ alg: number }>;
  }) {
    const chosen = options.pubKeyCredParams.find(({ alg }) => algorithms.includes(alg))?.alg;
    const pair = chosen === undefined ? undefined : KEY_PAIRS.get(chosen)?.();
    if (!pair) {
      throw new Error("The authenticator supports none of the requested algorithms");
    }
    secretKey = pair.privateKey;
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
      clientExtensionResults: {},
      authenticatorAttachment: "platform",
    };
  }

  function assert(options: { challenge: string; rpId: string }) {
    counter += 1;
    const data = authenticatorData(options.rpId, USER_PRESENT | USER_VERIFIED);
    const client = clientData("webauthn.get", options.challenge);
    if (!secretKey) {
      throw new Error("The authenticator has no passkey");
    }
    const hash = secretKey.asymmetricKeyType === "ec" ? "sha256" : null;
    const signature = new Uint8Array(sign(hash, concatBytes(data, sha256(client)), secretKey));

    return {
      id,
      rawId: id,
      type: "public-key",
      response: {
        clientDataJSON: isoBase64URL.fromBuffer(client),
        authenticatorData: isoBase64URL.fromBuffer(data),
        signature: isoBase64URL.fromBuffer(signature),
      },
      clientExtensionResults: {},
    };
  }

  return { register, assert };
}
