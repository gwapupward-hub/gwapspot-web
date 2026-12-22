"use client";

import Link from "next/link";
import { useState } from "react";
import { GwapScoreDisplay } from "../../components/gwap-score-display";
import { PpvVerifiedActivity } from "../../components/ppv/ppv-verified-activity";
import "../../components/ppv/ppv.css";
import type { GwapScoreResult } from "../../lib/gwap-score";
import { useGwapOs } from "./os-provider";
import { GnsProfileEditor } from "./gns-profile-editor";
import { IdentityView } from "./identity-view";
import { HubDisclosure } from "./os-hub";
import styles from "./identity-wallet-view.module.css";

function shortAddress(address: string) {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function IdentityWalletView({ suggestedName = "" }: { suggestedName?: string }) {
  const { account, gnsIdentity } = useGwapOs();
  const [copied, setCopied] = useState(false);
  const [shared, setShared] = useState<"idle" | "copied">("idle");

  if (gnsIdentity.status !== "found") return <IdentityView suggestedName={suggestedName} />;

  const score: GwapScoreResult = {
    status: gnsIdentity.scoreStatus,
    score: gnsIdentity.score,
    tier: gnsIdentity.scoreTier,
    message: gnsIdentity.scoreMessage,
  };

  const displayName = gnsIdentity.fullName || `${gnsIdentity.name}.gwap`;
  const scoreLabel = gnsIdentity.score == null ? "Pending" : String(gnsIdentity.score);
  const registryBacked = gnsIdentity.resolutionSource === "registry";

  async function copyWallet() {
    try {
      await navigator.clipboard.writeText(account.verifiedWallet);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      setCopied(false);
    }
  }

  async function shareProfile() {
    const url = gnsIdentity.profileUrl;
    if (!url) return;
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title: displayName, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setShared("copied");
      window.setTimeout(() => setShared("idle"), 1600);
    } catch {
      setShared("idle");
    }
  }

  return (
    <div className={styles.page}>
      <section className={styles.passportWrap} aria-labelledby="gwap-passport-name">
        <article className={styles.passport}>
          <header className={styles.passportTop}>
            <span className={styles.passportIssuer}>GWAP</span>
            <span className={registryBacked ? styles.passportSeal : `${styles.passportSeal} ${styles.passportSealPending}`}>
              {registryBacked ? "Verified owner" : "Revalidating"}
            </span>
          </header>
          <div className={styles.passportBody}>
            <div className={styles.passportPhoto} aria-hidden="true">
              {gnsIdentity.avatar ? <img src={gnsIdentity.avatar} alt="" /> : (gnsIdentity.name || "G").slice(0, 1).toUpperCase()}
            </div>
            <div className={styles.passportName}>
              <p>Identity</p>
              <h1 id="gwap-passport-name">{displayName}</h1>
            </div>
          </div>
          <dl className={styles.passportFields}>
            <div><dt>Owner wallet</dt><dd>{shortAddress(account.verifiedWallet)}</dd></div>
            <div><dt>Resolution</dt><dd>{registryBacked ? "GNS registry" : "Cached"}</dd></div>
            <div><dt>GwapScore</dt><dd>{scoreLabel}</dd></div>
            <div><dt>Tier</dt><dd>{gnsIdentity.isGenesis ? "Genesis" : gnsIdentity.tier || "Standard"}</dd></div>
          </dl>
          <p className={styles.passportMrz} aria-hidden="true">
            {`GWAP<<${(gnsIdentity.name || "").toUpperCase()}<<${account.verifiedWallet.slice(0, 10).toUpperCase()}`}
          </p>
        </article>

        <p className={styles.bio}>
          {gnsIdentity.bio ||
            (registryBacked
              ? "Your .gwap name is resolved from the wallet that authenticated this GwapOS session."
              : "This cached .gwap is display-only until GNS confirms it still belongs to the authenticated wallet.")}
        </p>

        <div className={styles.actions}>
          {registryBacked && gnsIdentity.profileUrl ? (
            <>
              <button className={styles.primary} type="button" onClick={shareProfile}>
                {shared === "copied" ? "Profile link copied" : "Share profile"}
              </button>
              <a className={styles.secondary} href={gnsIdentity.profileUrl} target="_blank" rel="noreferrer">Open public profile ↗</a>
            </>
          ) : registryBacked ? (
            <Link className={styles.primary} href="/app/profile">Complete profile →</Link>
          ) : (
            <span className={styles.primary} aria-disabled="true">Revalidating .gwap…</span>
          )}
          <button className={styles.secondary} type="button" onClick={copyWallet}>{copied ? "Wallet copied" : "Copy wallet"}</button>
          <a className={styles.secondary} href="https://gwapspot.fun/" target="_blank" rel="noreferrer">Manage .gwap ↗</a>
        </div>
      </section>

      <section className={styles.card} style={{ marginTop: 14 }} aria-label="GwapScore">
        <header className={styles.cardHeader}>
          <div><p className={styles.eyebrow}>REPUTATION</p><h2>GwapScore</h2></div>
          <Link className={styles.cardLink} href="/app/score">Open GwapScore →</Link>
        </header>
        <GwapScoreDisplay result={score} variant="card" />
      </section>

      <div style={{ marginTop: 14 }}>
        {registryBacked && gnsIdentity.name ? (
          <PpvVerifiedActivity
            wallet={account.verifiedWallet}
            domain={gnsIdentity.name}
            receiptHref={(id) => `/app/vault/receipts/${id}`}
          />
        ) : (
          <section className={styles.card}>
            <p className={styles.eyebrow}>PPV · VERIFIED ACTIVITY</p>
            <p>
              Verified Activity stays hidden until GNS confirms this .gwap
              still belongs to the authenticated wallet.
            </p>
          </section>
        )}
      </div>

      {registryBacked && gnsIdentity.name ? <div className={styles.profileEditor}><GnsProfileEditor name={gnsIdentity.name} /></div> : null}

      <HubDisclosure summary="Ownership and verification details" hint="Wallet anchor, resolution, continuity">
        <section className={styles.card}>
            <header className={styles.cardHeader}>
              <div><p className={styles.eyebrow}>CONNECTED WALLET</p><h2>Identity anchor</h2></div>
              <small>{account.walletProvider === "external" ? "External wallet" : "Embedded wallet"}</small>
            </header>
            <div className={styles.wallet}>
              <div><span>Verified Solana wallet</span><strong>{account.verifiedWallet}</strong></div>
              <button type="button" onClick={copyWallet}>{copied ? "COPIED" : "COPY"}</button>
            </div>
            <div className={styles.pipeline} style={{ marginTop: 12 }}>
              <div className={styles.pipelineRow}><span className={styles.pipelineIcon}>◎</span><div><strong>.gwap resolution</strong><small>{registryBacked ? `${displayName} is resolved for this wallet.` : `${displayName} is cached while ownership is revalidated.`}</small></div><span className={styles.pipelineState}>{registryBacked ? "Live" : "Sync"}</span></div>
              <div className={styles.pipelineRow}><span className={styles.pipelineIcon}>◇</span><div><strong>GwapScore context</strong><small>Reputation travels with your GwapOS identity.</small></div><span className={styles.pipelineState}>{gnsIdentity.scoreStatus === "scored" ? "Live" : "Sync"}</span></div>
              <div className={styles.pipelineRow}><span className={styles.pipelineIcon}>✓</span><div><strong>Wallet continuity</strong><small>{registryBacked ? "The authenticated wallet was matched to this .gwap by GNS." : "Cached identity never counts as wallet ownership proof."}</small></div><span className={styles.pipelineState}>{registryBacked ? "Verified" : "Sync"}</span></div>
            </div>
          </section>
      </HubDisclosure>
    </div>
  );
}
