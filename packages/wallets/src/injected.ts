import { base58 } from "@scure/base";

import { WALLET_NAMES, type WalletFamily } from "./profiles";
import { isRecord } from "./utils";

const WALLET_CHAIN_NAMES = {
  evm: "Ethereum",
  sol: "Solana",
  btc: "Bitcoin",
} as const satisfies Record<WalletFamily, string>;
const SOLANA_MAINNET = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";
const BITCOIN_MAINNET = "000000000019d6689c085ae165831e93";
const BITCOIN_TESTNET = "000000000933ea01ad0ee984209779ba";

interface EvmWallet {
  request(input: { method: string; params?: unknown[] }): Promise<unknown>;
}

interface SolanaWallet {
  connect(): Promise<{ publicKey: { toBase58(): string } }>;
  signMessage(message: Uint8Array, encoding: string): Promise<unknown>;
}

interface BitcoinWallet {
  requestAccounts(): Promise<unknown>;
  getNetwork(): Promise<unknown>;
  signMessage(message: string, type: "ecdsa" | "bip322-simple"): Promise<unknown>;
}

const INJECTED_WALLETS = {
  evm: { path: ["ethereum"], methods: ["request"] },
  sol: { path: ["phantom", "solana"], methods: ["connect", "signMessage"] },
  btc: { path: ["unisat"], methods: ["requestAccounts", "getNetwork", "signMessage"] },
} as const satisfies Record<WalletFamily, { path: string[]; methods: string[] }>;

function findInjected(family: WalletFamily): Record<string, unknown> | undefined {
  const { path, methods } = INJECTED_WALLETS[family];
  for (const candidate of [path, path.slice(-1)]) {
    let value: unknown = window;
    for (const key of candidate) {
      value = isRecord(value) ? value[key] : undefined;
    }
    if (isRecord(value) && methods.every((method) => typeof value[method] === "function")) {
      return value;
    }
  }

  return undefined;
}

export function hasInjectedWallet(family: WalletFamily): boolean {
  return findInjected(family) !== undefined;
}

// The type parameter names the wallet that the caller validates.
// oxlint-disable-next-line typescript/no-unnecessary-type-parameters
function injected<Wallet>(family: WalletFamily): Wallet {
  const wallet = findInjected(family);
  if (!wallet) {
    throw new Error(`No ${WALLET_NAMES[family]} wallet is available in this browser.`);
  }

  // SAFETY: Every method the wallet type names is a function. Results stay unknown until each caller validates them.
  return wallet as Wallet;
}

function stringResult(value: unknown, message: string): string {
  if (typeof value !== "string" || value === "") {
    throw new Error(message);
  }

  return value;
}

function walletChainId(value: unknown): string {
  if (typeof value !== "string" || !/^0x[0-9a-f]+$/i.test(value)) {
    throw new Error("The wallet did not return a valid chain ID.");
  }
  const chainId = Number.parseInt(value.slice(2), 16);
  if (!Number.isSafeInteger(chainId) || chainId <= 0) {
    throw new Error("The wallet did not return a valid chain ID.");
  }

  return String(chainId);
}

interface WalletSigner {
  address: string;
  chainId: string;
  sign: (message: string) => Promise<string>;
}

async function evmSigner(): Promise<WalletSigner> {
  const provider = injected<EvmWallet>("evm");
  const [accounts, rawChainId] = await Promise.all([
    provider.request({ method: "eth_requestAccounts" }),
    provider.request({ method: "eth_chainId" }),
  ]);
  const address = Array.isArray(accounts) ? accounts[0] : undefined;
  if (typeof address !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(address)) {
    throw new Error("The wallet did not return a valid EVM address.");
  }

  return {
    address,
    chainId: walletChainId(rawChainId),
    sign: async (message) =>
      stringResult(
        await provider.request({ method: "personal_sign", params: [message, address] }),
        "The wallet did not return a valid signature.",
      ),
  };
}

async function solanaSigner(): Promise<WalletSigner> {
  const provider = injected<SolanaWallet>("sol");
  const connection = await provider.connect();
  const address = connection.publicKey.toBase58();
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) {
    throw new Error("The wallet did not return a valid Solana address.");
  }

  return {
    address,
    chainId: SOLANA_MAINNET,
    sign: async (message) => {
      const signed = await provider.signMessage(new TextEncoder().encode(message), "utf-8");
      const signature = isRecord(signed) ? signed.signature : undefined;
      if (!(signature instanceof Uint8Array) || signature.length !== 64) {
        throw new Error("The wallet did not return a valid signature.");
      }

      return base58.encode(signature);
    },
  };
}

async function bitcoinSigner(): Promise<WalletSigner> {
  const provider = injected<BitcoinWallet>("btc");
  const accounts = await provider.requestAccounts();
  const address = Array.isArray(accounts) ? accounts[0] : undefined;
  if (typeof address !== "string" || !/^[a-zA-Z0-9]{14,90}$/.test(address)) {
    throw new Error("The wallet did not return a valid Bitcoin address.");
  }
  const network = await provider.getNetwork();

  return {
    address,
    chainId: network === "livenet" ? BITCOIN_MAINNET : BITCOIN_TESTNET,
    sign: async (message) =>
      stringResult(
        await provider.signMessage(message, /^[1mn]/.test(address) ? "ecdsa" : "bip322-simple"),
        "The wallet did not return a valid signature.",
      ),
  };
}

function siwxMessage(family: WalletFamily, signer: WalletSigner, nonce: string): string {
  const issuedAt = new Date();
  const expiresAt = new Date(issuedAt.getTime() + 5 * 60 * 1_000);

  return [
    `${location.host} wants you to sign in with your ${WALLET_CHAIN_NAMES[family]} account:`,
    signer.address,
    "",
    "Sign in to Triad.",
    "",
    `URI: ${location.origin}`,
    "Version: 1",
    `Chain ID: ${signer.chainId}`,
    `Nonce: ${nonce}`,
    `Issued At: ${issuedAt.toISOString()}`,
    `Expiration Time: ${expiresAt.toISOString()}`,
  ].join("\n");
}

export async function signWalletMessage(
  family: WalletFamily,
  nonce: () => Promise<string>,
  onSign?: () => void,
): Promise<{ message: string; signature: string }> {
  const signer = await (family === "evm"
    ? evmSigner()
    : family === "sol"
      ? solanaSigner()
      : bitcoinSigner());
  const message = siwxMessage(family, signer, await nonce());
  onSign?.();

  return { message, signature: await signer.sign(message) };
}
