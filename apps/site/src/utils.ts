import { base64UrlDecode, base64UrlEncode, isRecord } from "wallets/utils";

export {
  base64UrlDecode,
  base64UrlEncode,
  concatenateBytes,
  isRecord,
  uint32BigEndian,
} from "wallets/utils";

// The public key sizes of FIPS 204. The JWK form is RFC 9964.
export const ML_DSA_KEY_BYTES = {
  "ML-DSA-44": 1312,
  "ML-DSA-65": 1952,
  "ML-DSA-87": 2592,
} as const;

export type MlDsaAlgorithm = keyof typeof ML_DSA_KEY_BYTES;

export type PublicJwk =
  | { alg: MlDsaAlgorithm; kty: "AKP"; pub: string }
  | { crv: "P-256" | "P-384" | "P-521"; kty: "EC"; x: string; y: string }
  | { crv: "Ed25519"; kty: "OKP"; x: string }
  | { e: string; kty: "RSA"; n: string };

export function getArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);

  return copy.buffer;
}

function publicKeyParameter(value: unknown, expectedBytes?: number): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length % 4 === 1) {
    return false;
  }

  try {
    const decoded = base64UrlDecode(value);

    return (
      decoded.length > 0 &&
      (expectedBytes === undefined || decoded.length === expectedBytes) &&
      base64UrlEncode(decoded) === value
    );
  } catch {
    return false;
  }
}

function publicJwkEcCurve(
  curve: unknown,
): { coordinateBytes: number; name: "P-256" | "P-384" | "P-521" } | undefined {
  if (curve === "P-256") {
    return { coordinateBytes: 32, name: curve };
  }
  if (curve === "P-384") {
    return { coordinateBytes: 48, name: curve };
  }
  if (curve === "P-521") {
    return { coordinateBytes: 66, name: curve };
  }

  return undefined;
}

function isMlDsaAlgorithm(value: unknown): value is MlDsaAlgorithm {
  return typeof value === "string" && Object.hasOwn(ML_DSA_KEY_BYTES, value);
}

export function decodePublicJwk(value: unknown): PublicJwk {
  if (!isRecord(value)) {
    throw new Error("Public key claim must contain a public JWK");
  }

  if (value.kty === "EC") {
    const curve = publicJwkEcCurve(value.crv);
    if (
      !curve ||
      !publicKeyParameter(value.x, curve.coordinateBytes) ||
      !publicKeyParameter(value.y, curve.coordinateBytes)
    ) {
      throw new Error("Public key claim contains an invalid EC public JWK");
    }

    return { crv: curve.name, kty: "EC", x: value.x, y: value.y };
  }

  if (value.kty === "OKP") {
    if (value.crv !== "Ed25519" || !publicKeyParameter(value.x, 32)) {
      throw new Error("Public key claim contains an invalid OKP public JWK");
    }

    return { crv: value.crv, kty: "OKP", x: value.x };
  }

  if (value.kty === "AKP") {
    if (
      !isMlDsaAlgorithm(value.alg) ||
      !publicKeyParameter(value.pub, ML_DSA_KEY_BYTES[value.alg])
    ) {
      throw new Error("Public key claim contains an invalid ML-DSA public JWK");
    }

    return { alg: value.alg, kty: "AKP", pub: value.pub };
  }

  if (value.kty === "RSA") {
    if (!publicKeyParameter(value.n) || !publicKeyParameter(value.e)) {
      throw new Error("Public key claim contains an invalid RSA public JWK");
    }

    return { e: value.e, kty: "RSA", n: value.n };
  }

  throw new Error("Public key claim contains an unsupported public JWK");
}

export function boundedString(
  value: unknown,
  name: string,
  minimum: number,
  maximum: number,
): string {
  if (typeof value !== "string" || value.length < minimum || value.length > maximum) {
    throw new Error(`${name} must contain ${minimum} to ${maximum} characters`);
  }

  return value;
}

export function hexEncode(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);

  return Array.from(view, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
