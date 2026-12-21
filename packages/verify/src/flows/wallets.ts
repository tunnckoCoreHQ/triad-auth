import { createAuthenticator, KEY_TYPES } from "authenticator";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

import {
  type Account,
  api,
  apiJson,
  deleteAccount,
  openAccounts,
  signInWithPasskey,
  signInWithWallet,
  signUpWithPasskey,
  siwxMessage,
} from "../accounts.ts";
import { check, type Flow } from "../harness.ts";
import { field, ledger, text } from "../http.ts";

function algorithms(value: unknown): Array<{ alg: number }> {
  return Array.isArray(value) ? value.map((param) => ({ alg: Number(field(param, "alg")) })) : [];
}

type Listed = { id: string; address?: string; removable: boolean };

async function list(account: Account, kind: "wallets" | "passkeys") {
  const body = await apiJson(account, "GET", `/${kind}`);
  const items = field(body, kind);
  check(Array.isArray(items), `${kind}: ${JSON.stringify(body)}`);

  return {
    items: items.map((item): Listed => ({
      id: text(item, "id"),
      address: typeof field(item, "address") === "string" ? text(item, "address") : undefined,
      removable: field(item, "removable") === true,
    })),
    attachable: field(body, "attachable") === true,
  };
}

// An EVM wallet is the Identity Source: it signs in, keeps its own wallet and attaches nothing.
export async function walletSignIn(flow: Flow): Promise<void> {
  const owner = privateKeyToAccount(generatePrivateKey());
  const browser = flow.browser();

  const account = await flow.step("an EVM wallet signs in with Sign in With X", async () => {
    const id = await signInWithWallet(browser, owner);
    ledger.made += 1;

    return flow.keep({ id, browser });
  });
  await flow.step("the Accounts app gets a token after Consent", async () => {
    await openAccounts(account);
  });
  await flow.step("the account keeps its wallet and attaches no passkey or wallet", async () => {
    const wallets = await list(account, "wallets");
    const passkeys = await list(account, "passkeys");
    check(
      wallets.items.length === 1 &&
        wallets.items[0]?.address === owner.address.toLowerCase() &&
        !wallets.items[0].removable &&
        !wallets.attachable &&
        passkeys.items.length === 0 &&
        !passkeys.attachable,
      `wallets ${JSON.stringify(wallets)}, passkeys ${JSON.stringify(passkeys)}`,
    );
  });
  await flow.step("the wallet signs in again from another browser", async () => {
    const id = await signInWithWallet(flow.browser(), owner);
    check(id === account.id, `signed in to ${id}, wanted ${account.id}`);
  });
  await flow.step("the account deletes", () => deleteAccount(account));
}

// A passkey account attaches an EVM wallet and a second passkey. Each signs in to the same
// account until it is removed.
export async function walletAttach(flow: Flow): Promise<void> {
  const { stage } = flow;
  const owner = privateKeyToAccount(generatePrivateKey());
  const first = createAuthenticator(stage.accounts, [KEY_TYPES["P-256"]], { prf: true });
  const second = createAuthenticator(stage.accounts, [KEY_TYPES["ML-DSA-65"]], { prf: true });
  const browser = flow.browser();

  const account = await flow.step("a passkey account signs up", async () =>
    flow.keep(await signUpWithPasskey(browser, first, "gate-attach")),
  );
  await flow.step("the Accounts app gets a token after Consent", async () => {
    await openAccounts(account);
  });
  const wallet = await flow.step(
    "an EVM wallet attaches with a Sign in With X message",
    async () => {
      const { nonce } = await apiJson(account, "POST", "/wallets/nonce");
      const message = siwxMessage(stage, owner.address, String(nonce));
      const attached = await api(account)("POST", "/wallets", {
        message,
        signature: await owner.signMessage({ message }),
      });
      check(attached.status === 201, `attach: HTTP ${attached.status} ${await attached.text()}`);
      const { items } = await list(account, "wallets");
      const found = items.find(({ address }) => address === owner.address.toLowerCase());
      check(found?.removable, `wallets: ${JSON.stringify(items)}`);

      return found;
    },
  );
  await flow.step("the Attached Wallet signs in to the same account", async () => {
    const id = await signInWithWallet(flow.browser(), owner);
    check(id === account.id, `signed in to ${id}, wanted ${account.id}`);
  });
  const passkey = await flow.step("an Attached Passkey is added", async () => {
    const started = await apiJson(account, "POST", "/passkeys/options", { name: "Work key" });
    const options = field(started, "options");
    const response = second.register({
      challenge: text(options, "challenge"),
      rp: { id: text(field(options, "rp"), "id") },
      user: { id: text(field(options, "user"), "id") },
      pubKeyCredParams: algorithms(field(options, "pubKeyCredParams")),
      extensions: field(options, "extensions"),
    });
    const attached = await api(account)("POST", "/passkeys", {
      name: "Work key",
      response,
      state: text(started, "state"),
    });
    check(attached.status === 201, `attach: HTTP ${attached.status} ${await attached.text()}`);
    const { items } = await list(account, "passkeys");
    check(items.length === 2, `passkeys: ${JSON.stringify(items)}`);

    return items.find(({ removable }) => removable);
  });
  await flow.step("the Attached Passkey signs in to the same account", async () => {
    const id = await signInWithPasskey(flow.browser(), second);
    check(id === account.id, `signed in to ${id}, wanted ${account.id}`);
  });
  await flow.step(
    "the Attached Passkey and the Attached Wallet are removed and sign in no more",
    async () => {
      for (const path of [`/passkeys/${passkey?.id}`, `/wallets/${wallet?.id}`]) {
        const removed = await api(account)("DELETE", path);
        check(removed.status === 204, `DELETE ${path}: HTTP ${removed.status}`);
      }
      const refused = await signInWithPasskey(flow.browser(), second).catch(
        (error: unknown) => error,
      );
      check(refused instanceof Error, "the removed passkey still signs in");
      const elsewhere = flow.browser();
      const id = await signInWithWallet(elsewhere, owner).catch(() => undefined);
      check(id !== account.id, "the removed wallet still signs in to the account");
      if (id) {
        // The wallet now signs in to an account of its own, which goes too.
        ledger.made += 1;
        const own = flow.keep({ id, browser: elsewhere });
        await openAccounts(own);
        await deleteAccount(own);
      }
    },
  );
  await flow.step("the account deletes", () => deleteAccount(account));
}
