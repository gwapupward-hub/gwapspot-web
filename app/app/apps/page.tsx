"use client";

import Image from "next/image";
import Link from "next/link";
import {
  HubPage,
  HubPrimaryLink,
  HubSection,
} from "../components/os-hub";
import { useGwapOs } from "../components/os-provider";
import styles from "./explore.module.css";

const products = [
  { href: "/app/marketplace", logo: "/logos/marketplace.webp", title: "Marketplace", detail: "Identity-aware work, services and collaboration briefs.", state: "requests", muted: false },
  { href: "/app/vault", logo: "/logos/private-proof-vault.webp", title: "Private Proof Vault", detail: "Prove work and bind exact terms. Learn what it protects today.", state: "Learn", muted: false },
  { href: "/app/identity", logo: "/logos/gns.webp", title: ".gwap identity", detail: "Your name, ownership and public profile.", state: "Account", muted: false },
  { href: "/app/score", logo: "/logos/gwapscore.svg", title: "GwapScore", detail: "Reputation people can verify.", state: "Account", muted: false },
  { href: "/app/browser", logo: "/logos/gwap.svg", title: "GWAP Browser", detail: "Open projects built with GWAP by .gwap address or keyword.", state: "In development", muted: true },
] as const;

/**
 * Explore destination (Operation CLARITY). Same URL as the former
 * "More / All tools" directory so existing deep links keep working.
 */
export default function ExplorePage() {
  const { state } = useGwapOs();
  const requests = state.marketplaceIntents.length;

  return (
    <HubPage>
      <header className={styles.masthead}>
        <p>Explore</p>
        <h1>Discover GWAP</h1>
      </header>

      <section className={styles.cover} aria-labelledby="explore-primary-title">
        <div className={styles.coverText}>
          <p className={styles.coverKicker}>Cover story · Daily Ideas 2.0</p>
          <h2 id="explore-primary-title">Find something worth building</h2>
          <p>Daily Ideas gives you one worthwhile opportunity for today. Save the ones you like and develop one into a project.</p>
          <HubPrimaryLink href="/app/ideas">Open Daily Ideas</HubPrimaryLink>
        </div>
        <Image className={styles.coverArt} src="/logos/daily-ideas-2-official.webp" alt="" width={176} height={176} />
      </section>

      <section className={styles.shelf} aria-labelledby="explore-products-title">
        <h2 id="explore-products-title">Products</h2>
        <ul className={styles.rail}>
          {products.map((product) => (
            <li key={product.href}>
              <Link className={product.muted ? `${styles.product} ${styles.productMuted}` : styles.product} href={product.href}>
                <span className={styles.productArt}>
                  <Image src={product.logo} alt="" width={56} height={56} />
                </span>
                <strong>{product.title}</strong>
                <small>{product.detail}</small>
                <em>{product.state === "requests" ? `${requests} ${requests === 1 ? "request" : "requests"}` : product.state}</em>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <HubSection
        label="Learn"
        twoColumn
        items={[
          { href: "/app/vault", icon: "◇", title: "How the Proof Vault works", detail: "What PPV protects today and what remains gated.", state: "Learn" },
          { href: "/app/ideas/validate", icon: "?", title: "Validate an idea", detail: "Pressure-test your own idea before you build it.", state: "Start" },
        ]}
      />

      <HubSection
        label="Build with GWAP"
        items={[
          { href: "/app/developer", icon: "{}", title: "Developer tools", detail: "GWAP integration, API keys and developer billing.", state: "Tools", muted: true },
        ]}
      />

      <HubSection
        label="Also in your OS"
        twoColumn
        items={[
          { href: "/app/account", icon: "◎", title: "Identity and GwapScore", detail: ".gwap identity, reputation, profile and Trust Graph.", state: "Account", muted: true },
          { href: "/app/work", icon: "◇", title: "Proofs, agreements and projects", detail: "Your work, proofs, agreements and receipts.", state: "Work", muted: true },
          { href: "/app/wallet", icon: "◈", title: "Wallet and activity", detail: "Holdings, Send, Receive and activity history.", state: "Wallet", muted: true },
        ]}
      />
    </HubPage>
  );
}
