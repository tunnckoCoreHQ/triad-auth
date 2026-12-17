import { p256 } from "@noble/curves/nist.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { concatBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { isoBase64URL, isoCBOR } from "@simplewebauthn/server/helpers";

const USER_PRESENT = 0x01;
const USER_VERIFIED = 0x04;
const ATTESTED_CREDENTIAL = 0x40;

function counterBytes(value: number): Uint8Array {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value);

  return bytes;
}

// A user-verifying ES256 platform authenticator, run in the browser at `origin`.
export function createAuthenticator(origin: string) {
  const secretKey = p256.utils.randomSecretKey();
  const point = p256.getPublicKey(secretKey, false);
  const rawId = crypto.getRandomValues(new Uint8Array(16));
  const id = isoBase64URL.fromBuffer(rawId);
  let counter = 0;

  const clientData = (type: string, challenge: string) =>
    utf8ToBytes(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  const authenticatorData = (rpId: string, flags: number, attested = new Uint8Array()) =>
    concatBytes(sha256(utf8ToBytes(rpId)), Uint8Array.of(flags), counterBytes(counter), attested);

  function register(options: { challenge: string; rp: { id: string } }) {
    const publicKey = isoCBOR.encode(
      new Map<number, number | Uint8Array>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, point.slice(1, 33)],
        [-3, point.slice(33)],
      ]),
    );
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
    const signature = p256.sign(concatBytes(data, sha256(client)), secretKey, { format: "der" });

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
