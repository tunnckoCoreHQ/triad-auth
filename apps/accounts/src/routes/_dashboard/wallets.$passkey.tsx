import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Button as Control } from "@ui-sdk/react/button";
import {
  NumberInput,
  NumberInputControl,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
} from "@ui-sdk/react/number-input";
import { ArrowLeft, KeyRound, LoaderCircle, Minus, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { prfWalletAddress } from "wallets/prf";
import { walletDerivationPath, walletProfile, type WalletProfileId } from "wallets/profiles";

import { disablePasskeyWallet, passkeyName, type Passkey } from "../../account";
import { ConfirmDialog } from "../../components/confirm-dialog";
import { LongId } from "../../components/long-id";
import { PageTitle } from "../../components/page-title";
import { Problem, useAction } from "../../components/panel";
import { Button } from "../../components/ui/button";
import { openPasskeyWallet } from "../../credentials";
import { useDashboard } from "../../dashboard";

export const Route = createFileRoute("/_dashboard/wallets/$passkey")({ component: PasskeyWallet });

const LAST_INDEX = 2 ** 31 - 1;
const CHAINS = [
  { profile: "evm", name: "EVM", detail: "Ethereum, Base and more" },
  { profile: "solana", name: "Solana" },
  { profile: "bitcoin-taproot-mainnet", name: "Bitcoin", detail: "Taproot" },
  { profile: "bitcoin-native-segwit-mainnet", name: "Bitcoin", detail: "Native SegWit" },
] as const satisfies ReadonlyArray<{ profile: WalletProfileId; name: string; detail?: string }>;

function PasskeyWallet() {
  const { account } = useDashboard();
  const { passkey: id } = Route.useParams();
  const passkey = account.passkeys.passkeys.find((candidate) => candidate.id === id);

  return (
    <>
      <Control
        render={<Link to="/wallets" />}
        className="text-muted hover:text-paper -mb-2 flex min-h-11 items-center gap-2 justify-self-start text-sm font-semibold"
      >
        <ArrowLeft className="size-4" aria-hidden="true" /> Wallets
      </Control>
      {passkey?.walletCapable ? (
        <Wallet key={passkey.id} passkey={passkey} />
      ) : (
        <p className="text-muted">This account has no passkey wallet here.</p>
      )}
    </>
  );
}

function Wallet({ passkey }: { passkey: Passkey }) {
  // Every address comes from this root. It lives only while the page is open.
  const [root, setRoot] = useState<Uint8Array<ArrayBuffer>>();
  const { pending, error, run } = useAction(async () => undefined);

  return (
    <>
      <PageTitle isName title={passkeyName(passkey)}>
        The wallets of this passkey that all your apps share. An app gets one of them when you
        approve it.
      </PageTitle>
      {root ? (
        <Addresses root={root} />
      ) : (
        <section className="border-rule bg-surface grid justify-items-start gap-5 border p-6 sm:p-8">
          <div className="grid gap-2">
            <h2 className="text-lg font-bold">Use your passkey to see the addresses</h2>
            <p className="text-muted max-w-[60ch]">
              This browser makes them from the passkey each time. Triad never gets the keys.
            </p>
          </div>
          <Problem error={error} />
          <Button
            disabled={Boolean(pending)}
            onClick={() =>
              run("open", async () => {
                setRoot(await openPasskeyWallet(passkey.id));
              })
            }
          >
            {pending ? (
              <LoaderCircle className="animate-spin" aria-hidden="true" />
            ) : (
              <KeyRound aria-hidden="true" />
            )}
            Show addresses
          </Button>
        </section>
      )}
      <p className="text-muted max-w-[65ch] text-sm">
        An app can also have wallets of its own. They come from the same passkey, and only that app
        gets them, so they are not listed here.
      </p>
      <DisableWallet passkey={passkey} />
    </>
  );
}

function DisableWallet({ passkey }: { passkey: Passkey }) {
  const { refresh } = useDashboard();
  const navigate = useNavigate();
  const name = passkeyName(passkey);

  return (
    <section className="border-rule grid gap-4 border-t pt-8 sm:flex sm:items-center sm:justify-between">
      <div className="grid gap-1">
        <h2 className="font-bold">Disable wallet</h2>
        <p className="text-muted max-w-[60ch] text-sm">
          Apps can no longer ask this passkey for a wallet. It still signs in to your account.
        </p>
      </div>
      <ConfirmDialog
        id={`disable-wallet-${passkey.id}`}
        trigger="Disable wallet"
        label={`Disable wallet on ${name}`}
        title={`Disable the wallet of ${name}?`}
        description="Apps that use one of these wallets cannot ask it to sign until you enable it again. Nothing is lost: the same addresses come back."
        confirm={`Stops apps from using the wallet of the passkey ${name}`}
        action="Disable wallet"
        pending="Disabling wallet"
        onConfirm={async () => {
          await disablePasskeyWallet(passkey.id);
          await navigate({ to: "/wallets" });
          await refresh();
        }}
      />
    </section>
  );
}

function Addresses({ root }: { root: Uint8Array<ArrayBuffer> }) {
  const [index, setIndex] = useState(0);
  const [addresses, setAddresses] = useState<string[]>();

  useEffect(() => {
    let current = true;
    void Promise.all(CHAINS.map(({ profile }) => prfWalletAddress(root, profile, index))).then(
      (derived) => {
        if (current) {
          setAddresses(derived);
        }
      },
    );

    return () => {
      current = false;
    };
  }, [root, index]);

  return (
    <section className="border-rule bg-surface border">
      <div className="border-rule flex flex-wrap items-center justify-between gap-4 border-b p-4 sm:px-6">
        <div className="grid">
          <h2 className="font-bold">Wallet number</h2>
          <p className="text-muted text-sm">Each number is another set of addresses.</p>
        </div>
        <NumberInput
          value={index}
          min={0}
          max={LAST_INDEX}
          onValueChange={(next) => setIndex(next ?? 0)}
        >
          <NumberInputGroup className="border-rule bg-ink flex border">
            <NumberInputDecrement
              aria-label="Previous wallet"
              className="hover:text-signal grid size-11 cursor-pointer place-items-center disabled:opacity-40"
            >
              <Minus className="size-4" aria-hidden="true" />
            </NumberInputDecrement>
            <NumberInputControl
              aria-label="Wallet number"
              className="border-rule w-20 border-x bg-transparent text-center font-mono outline-none"
            />
            <NumberInputIncrement
              aria-label="Next wallet"
              className="hover:text-signal grid size-11 cursor-pointer place-items-center disabled:opacity-40"
            >
              <Plus className="size-4" aria-hidden="true" />
            </NumberInputIncrement>
          </NumberInputGroup>
        </NumberInput>
      </div>
      <ul className="divide-rule divide-y">
        {CHAINS.map((chain, position) => {
          const { name, profile } = chain;
          const address = addresses?.[position];
          const detail = "detail" in chain ? chain.detail : undefined;

          return (
            <li
              key={profile}
              className="grid min-w-0 gap-2 p-4 sm:min-h-24 sm:grid-cols-[10rem_minmax(0,1fr)] sm:items-center sm:gap-6 sm:px-6"
            >
              <div className="grid">
                <span className="font-semibold">{name}</span>
                {detail && <span className="text-muted text-sm">{detail}</span>}
              </div>
              <div className="grid min-w-0">
                {address && <LongId value={address} label={`${name} address`} whole />}
                <span className="text-muted font-mono text-xs">
                  {walletDerivationPath(walletProfile(profile), index)}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
