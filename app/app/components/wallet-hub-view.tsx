"use client";

import { useRef, useState } from "react";
import { shortenWalletAddress } from "../lib/wallet-format";
import {
  HubHeader,
  HubNote,
  HubPage,
  HubPrimary,
  HubPrimaryLink,
  HubSecondaryLink,
  HubSection,
  hubStyles,
} from "./os-hub";
import { useGwapOs } from "./os-provider";
import { WalletPortfolioCard } from "./wallet-portfolio-card";

/**
 * Wallet destination (Operation CLARITY). Composes existing wallet
 * capabilities only: portfolio, Send, Receive and Activity. Signing,
 * transfer validation and network guards stay inside those pages.
 */
export function WalletHubView() {
  const { account, gnsIdentity, runtimeMode } = useGwapOs();
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "error">("idle");
  const resetRef = useRef<number | null>(null);
  const devnet = runtimeMode === "devnet";

  async function copyAddress() {
    if (resetRef.current) window.clearTimeout(resetRef.current);
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(account.verifiedWallet);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("error");
    }
    resetRef.current = window.setTimeout(() => setCopyStatus("idle"), 1800);
  }

  return (
    <HubPage>
      <HubHeader
        kicker={devnet ? "Wallet · Devnet" : "Wallet"}
        title="Wallet"
        lead={
          <>
            {account.walletProviderLabel} · <span title={account.verifiedWallet}>{shortenWalletAddress(account.verifiedWallet)}</span>
            {gnsIdentity.fullName ? <> · {gnsIdentity.fullName}</> : null}{" "}
            <button type="button" className={hubStyles.inlineCopy} onClick={() => void copyAddress()} aria-live="polite">
              {copyStatus === "copied" ? "Address copied" : copyStatus === "error" ? "Copy failed" : "Copy address"}
            </button>
          </>
        }
      />

      <section aria-label="Holdings" className="gwapos-portfolio-shell">
        <WalletPortfolioCard />
      </section>

      <div className={hubStyles.section}>
        <HubPrimary
          labelledBy="wallet-primary-title"
          title={devnet ? "Mainnet transfers are disabled here" : "Move value"}
          detail={
            devnet
              ? "This environment uses test assets and test programs only. Receiving and approved devnet workflows remain available."
              : "Send shows the recipient, network and amount for review before your wallet asks you to sign."
          }
        >
          {devnet ? (
            <HubPrimaryLink href="/app/receive">Receive</HubPrimaryLink>
          ) : (
            <>
              <HubPrimaryLink href="/app/send">Send</HubPrimaryLink>
              <HubSecondaryLink href="/app/receive">Receive</HubSecondaryLink>
            </>
          )}
        </HubPrimary>
      </div>

      <HubSection
        label="Activity"
        items={[
          {
            href: "/app/activity",
            icon: "↗",
            title: "Wallet activity",
            detail: "Transactions, verified evidence and progress across GWAP OS.",
            state: "Review",
          },
        ]}
      />

      <HubNote>
        Signing always happens in your wallet ({account.walletProviderLabel}). Review every transaction before you approve it.
      </HubNote>
    </HubPage>
  );
}
