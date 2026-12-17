import { activeSession, type DeviceSession } from "./device-sessions";
import { destination, isRecord, issuer } from "./issuer";
import type { OAuthRequest } from "./oauth-query";

const WALLET_NAMESPACES = new Set(["eip155", "solana", "bip122"]);

export type ConsentRequest = {
  client: { id: string; name: string };
  session?: DeviceSession;
  wallets: string[];
  sharedWallet?: string;
};

async function walletChoice(clientId: string) {
  const accounts = await issuer("/api/auth/list-accounts", "Your wallets could not be loaded.");
  const wallets = Array.isArray(accounts)
    ? accounts.flatMap((account) =>
        isRecord(account) &&
        typeof account.providerId === "string" &&
        typeof account.accountId === "string" &&
        WALLET_NAMESPACES.has(account.providerId)
          ? [account.accountId]
          : [],
      )
    : [];
  const shared = await issuer(
    `/api/auth/siwx/wallet-disclosure?${new URLSearchParams({ client_id: clientId })}`,
    "The shared wallet could not be loaded.",
  ).catch(() => undefined);

  return {
    wallets,
    sharedWallet:
      isRecord(shared) && typeof shared.address === "string" ? shared.address : undefined,
  };
}

export async function loadConsent(request: OAuthRequest): Promise<ConsentRequest> {
  const client = await issuer(
    `/api/auth/oauth2/public-client?${new URLSearchParams({ client_id: request.clientId })}`,
    "This authorization request expired.",
  );
  if (!isRecord(client) || client.client_id !== request.clientId) {
    throw new Error("This authorization request expired.");
  }

  const name =
    typeof client.client_name === "string" && client.client_name.trim()
      ? client.client_name.trim()
      : request.clientId;
  const [choice, session] = await Promise.all([
    request.scopes.includes("wallet") ? walletChoice(request.clientId) : { wallets: [] },
    activeSession().catch(() => undefined),
  ]);

  return { client: { id: request.clientId, name }, session, ...choice };
}

export async function decide(request: OAuthRequest, accept: boolean, wallet?: string) {
  if (accept && wallet) {
    await issuer("/api/auth/siwx/wallet-disclosure", "The wallet to share could not be saved.", {
      client_id: request.clientId,
      address: wallet,
    });
  }

  const result = await issuer(
    "/api/auth/oauth2/consent",
    "This request could not be completed. Return to the application and try again.",
    { accept, scope: request.scopes.join(" "), oauth_query: request.oauthQuery },
  );
  location.assign(destination(result, "Triad did not return the application redirect."));
}
