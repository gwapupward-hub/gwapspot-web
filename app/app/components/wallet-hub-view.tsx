"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { shortenWalletAddress } from "../lib/wallet-format";
import { useGwapOs } from "./os-provider";
import { WalletPortfolioCard } from "./wallet-portfolio-card";
import styles from "./wallet-hub.module.css";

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
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.kicker}>{devnet ? "Wallet · Devnet" : "Wallet"}</p>
          <h1>Wallet</h1>
        </div>
        <button type="button" className={styles.address} onClick={() => void copyAddress()} aria-live="polite" title={account.verifiedWallet}>
          <span>{account.walletProviderLabel}</span>
          <strong>
            {copyStatus === "copied" ? "Address copied" : copyStatus === "error" ? "Copy failed" : shortenWalletAddress(account.verifiedWallet)}
          </strong>
        </button>
      </header>
      {gnsIdentity.fullName ? <p className={styles.owner}>Held by {gnsIdentity.fullName}</p> : null}

      <section aria-label="Balance and holdings" className={`${styles.balance} gwapos-portfolio-shell`}>
        <WalletPortfolioCard />
      </section>

      <nav className={styles.actions} aria-label="Wallet actions">
        {devnet ? (
          <span className={styles.actionDisabled} aria-disabled="true">
            <span className={styles.actionIcon} aria-hidden="true">↑</span>
            Send
          </span>
        ) : (
          <Link className={`${styles.action} ${styles.actionPrimary}`} href="/app/send" data-primary-action="">
            <span className={styles.actionIcon} aria-hidden="true">↑</span>
            Send
          </Link>
        )}
        <Link
          className={devnet ? `${styles.action} ${styles.actionPrimary}` : styles.action}
          href="/app/receive"
          {...(devnet ? { "data-primary-action": "" } : {})}
        >
          <span className={styles.actionIcon} aria-hidden="true">↓</span>
          Receive
        </Link>
        <Link className={styles.action} href="/app/activity">
          <span className={styles.actionIcon} aria-hidden="true">≡</span>
          Activity
        </Link>
      </nav>

      {devnet ? (
        <p className={styles.notice} role="note">
          <strong>Mainnet transfers are disabled here.</strong> This environment uses test assets and test programs only. Receiving and approved devnet workflows remain available.
        </p>
      ) : (
        <p className={styles.notice}>
          Send shows the recipient, network and amount for review before your wallet asks you to sign.
        </p>
      )}

      <Link className={styles.activity} href="/app/activity">
        <span>
          <strong>Recent activity</strong>
          <small>Transactions, verified evidence and progress across GWAP OS.</small>
        </span>
        <span aria-hidden="true">→</span>
      </Link>

      <p className={styles.security}>
        Signing always happens in your wallet ({account.walletProviderLabel}). Review every transaction before you approve it.
      </p>
    </div>
  );
}
