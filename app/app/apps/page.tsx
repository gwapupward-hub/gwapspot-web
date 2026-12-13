"use client";

import {
  HubHeader,
  HubPage,
  HubPrimary,
  HubPrimaryLink,
  HubSection,
} from "../components/os-hub";
import { useGwapOs } from "../components/os-provider";

/**
 * Explore destination (Operation CLARITY). Same URL as the former
 * "More / All tools" directory so existing deep links keep working.
 */
export default function ExplorePage() {
  const { state } = useGwapOs();
  const requests = state.marketplaceIntents.length;

  return (
    <HubPage>
      <HubHeader
        kicker="Explore"
        title="Explore GWAP"
        lead="Discover ideas, opportunities and the GWAP products available to you."
      />

      <HubPrimary
        labelledBy="explore-primary-title"
        title="Find something worth building"
        detail="Daily Ideas gives you one worthwhile opportunity for today. Save the ones you like and develop one into a project."
      >
        <HubPrimaryLink href="/app/ideas">Open Daily Ideas</HubPrimaryLink>
      </HubPrimary>

      <HubSection
        label="Discover"
        twoColumn
        items={[
          { href: "/app/ideas", icon: "✦", title: "Daily Ideas 2.0", detail: "Discover, save, validate and develop ideas.", state: "Open" },
          { href: "/app/marketplace", icon: "▤", title: "Marketplace", detail: "Identity-aware work, services and collaboration briefs.", state: `${requests} ${requests === 1 ? "request" : "requests"}` },
          { href: "/app/browser", icon: "⌕", title: "GWAP Browser", detail: "Open projects built with GWAP by .gwap address or keyword.", state: "In development", muted: true },
        ]}
      />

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
