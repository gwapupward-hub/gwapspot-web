"use client";

import {
  HubDisclosure,
  HubHeader,
  HubNote,
  HubPage,
  HubSection,
  hubStyles,
} from "./os-hub";
import { useGwapOs } from "./os-provider";
import { TrustHomeActiveWork } from "./trust-home-active-work";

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

      <section aria-labelledby="work-continue-title">
        <h2 id="work-continue-title" className={hubStyles.sectionLabel}>Continue where you left off</h2>
        <TrustHomeActiveWork />
      </section>

      <HubSection
        label="Prove and agree"
        twoColumn
        items={[
          { href: "/app/ppv/proofs", icon: "◇", title: "Proofs", detail: "Create, verify or revoke a wallet-authorized proof.", state: "Devnet" },
          { href: "/app/ppv/agreements", icon: "✎", title: "Agreements", detail: "Draft, review and sign the exact agreement version.", state: "Devnet" },
          { href: "/app/vault/receipts", icon: "▤", title: "Receipts", detail: "Retrieve receipts for finalized PPV activity.", state: "Open" },
          { href: "/app/ppv/activity", icon: "✓", title: "Verified activity", detail: "Pending and finalized history you can inspect.", state: "Review" },
        ]}
      />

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
