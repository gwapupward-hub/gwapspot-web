"use client";

import Image from "next/image";
import Link from "next/link";
import {
  HubDisclosure,
  HubHeader,
  HubNote,
  HubPage,
  HubSection,
} from "./os-hub";
import { useGwapOs } from "./os-provider";
import { TrustHomeActiveWork } from "./trust-home-active-work";
import styles from "./work-hub.module.css";

const vaultDocs = [
  { href: "/app/ppv/proofs", title: "Proofs", detail: "Create, verify or revoke a wallet-authorized proof.", state: "Devnet" },
  { href: "/app/ppv/agreements", title: "Agreements", detail: "Draft, review and sign the exact agreement version.", state: "Devnet" },
  { href: "/app/vault/receipts", title: "Receipts", detail: "Retrieve receipts for finalized PPV activity.", state: "Open" },
  { href: "/app/ppv/activity", title: "Verified activity", detail: "Pending and finalized history you can inspect.", state: "Review" },
] as const;

/**
 * Work destination (Operation CLARITY): projects, proofs, agreements,
 * receipts and saved work. Links only to existing, implemented surfaces;
 * PPV readiness and custody gates stay enforced by the PPV pages.
 */
export function WorkHubView() {
  const { state } = useGwapOs();
  const briefs = state.marketplaceIntents.length;

  return (
    <HubPage>
      <HubHeader
        kicker="Work"
        title="Your work"
        lead="Continue projects, prove what you delivered and keep agreements and receipts in one place."
      />

      <section className={styles.project} aria-labelledby="work-continue-title">
        <div className={styles.cover} aria-hidden="true" />
        <div className={styles.projectBody}>
          <p className={styles.coverLabel}>Projects · Idea Lab</p>
          <h2 id="work-continue-title" className={styles.projectTitle}>Continue where you left off</h2>
          <TrustHomeActiveWork />
          <Link className={styles.allProjects} href="/app/ideas/lab">All projects <span aria-hidden="true">→</span></Link>
        </div>
      </section>

      <section className={styles.safe} aria-labelledby="work-safe-title">
        <header className={styles.safeHeader}>
          <Image src="/logos/private-proof-vault.webp" alt="" width={36} height={36} className={styles.safeMark} />
          <div>
            <h2 id="work-safe-title">Private Proof Vault</h2>
            <p><span aria-hidden="true">🔒</span> Wallet-authorized · hashes only, never your files</p>
          </div>
        </header>
        <ul className={styles.docs}>
          {vaultDocs.map((doc) => (
            <li key={doc.href}>
              <Link className={styles.doc} href={doc.href}>
                <span className={styles.sheet} aria-hidden="true"><i /><i /><i /></span>
                <strong>{doc.title}</strong>
                <small>{doc.detail}</small>
                <em className={doc.state === "Devnet" ? styles.stateTest : styles.stateOpen}>{doc.state}</em>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <HubSection
        label="Saved"
        twoColumn
        items={[
          { href: "/app/ideas", icon: "✦", title: "Saved ideas", detail: "Ideas you kept from Daily Ideas.", state: "Open" },
          { href: "/app/marketplace", icon: "◎", title: "Collaboration briefs", detail: "Private project briefs prepared for future matching.", state: `${briefs} ${briefs === 1 ? "brief" : "briefs"}` },
        ]}
      />

      <HubDisclosure summary="Advanced" hint="Vault status, escrow, technical details">
        <HubSection
          label="Private Proof Vault"
          items={[
            { href: "/app/ppv", icon: "◇", title: "Vault overview", detail: "Deployment readiness, layers and fail-closed status.", state: "Status" },
            { href: "/app/ppv/agreements/advanced", icon: "{}", title: "Advanced agreements", detail: "Structured documents and fingerprints.", state: "Advanced", muted: true },
            { href: "/app/ppv/escrow", icon: "↔", title: "Escrow", detail: "Test assets only. Custody stays disabled until later security gates.", state: "Gated", muted: true },
            { href: "/app/vault", icon: "?", title: "How the vault works", detail: "What PPV does today and what remains on the roadmap.", state: "Learn", muted: true },
          ]}
        />
      </HubDisclosure>

      <HubNote>
        Proofs commit a hash, not your private files. Revocation adds history instead of erasing it.
      </HubNote>
    </HubPage>
  );
}
