import {
  type PublicKeyCredentialCreationOptionsJSON,
  startRegistration,
} from "@simplewebauthn/browser";

import { passkeyCancelled } from "./utils";

// The keys a person can ask for, with their COSE algorithm. Automatic leaves Triad's whole list, which
// starts with ML-DSA.
export const KEY_TYPES = [
  { value: "Automatic", hint: "Best your device can make" },
  { value: "ML-DSA-65", hint: "Post-quantum", algorithm: -49 },
  { value: "ML-DSA-44", hint: "Post-quantum, smaller", algorithm: -48 },
  { value: "ML-DSA-87", hint: "Post-quantum, strongest", algorithm: -50 },
  { value: "P-256", hint: "Most widely supported", algorithm: -7 },
];

export const AUTOMATIC = "Automatic";

export async function createPasskey(
  options: PublicKeyCredentialCreationOptionsJSON,
  keyType: string,
) {
  const algorithm = KEY_TYPES.find(({ value }) => value === keyType)?.algorithm;
  if (algorithm === undefined) {
    return startRegistration({ optionsJSON: options }).catch(passkeyCancelled);
  }

  const pubKeyCredParams = options.pubKeyCredParams.filter(({ alg }) => alg === algorithm);

  return startRegistration({ optionsJSON: { ...options, pubKeyCredParams } }).catch(
    (cause: unknown) => {
      if (cause instanceof Error && cause.name === "InvalidStateError") {
        throw cause;
      }
      // Password managers report a closed prompt and a key they cannot make in the same way.
      throw new Error(
        `No ${keyType} passkey was made. Either the prompt was closed, or your device or password manager cannot make this key right now. Try again, or choose another key type.`,
        { cause },
      );
    },
  );
}
