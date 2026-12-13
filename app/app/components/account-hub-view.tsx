"use client";

import { getProfileCompletion } from "../lib/os-state";
import { shortenWalletAddress } from "../lib/wallet-format";
import {
  HubHeader,
  HubPage,
  HubPrimary,
  HubPrimaryLink,
  HubSection,
  hubStyles,
} from "./os-hub";
import { useGwapOs } from "./os-provider";
import { SignOutButton } from "./sign-out-button";

/**
 * Account entry point (Operation CLARITY): .gwap identity, GwapScore,
 * public profile, trust, settings and sign-out in one place. Scores and
 * identity values are read from existing verified state only.
 */
export function AccountHubView() {
  const { account, gnsIdentity, state } = useGwapOs();
  const hasIdentity = gnsIdentity.status === "found";
  const identityName = gnsIdentity.fullName || (gnsIdentity.name ? `${gnsIdentity.name}.gwap` : null);
  const profileCompletion = getProfileCompletion(state.profile);

  const scoreState =
    gnsIdentity.scoreStatus === "scored" && typeof gnsIdentity.score === "number"
      ? String(gnsIdentity.score)
      : gnsIdentity.scoreStatus === "unscored"
        ? "Unscored"
        : "Unavailable";

  const primary = !hasIdentity
    ? gnsIdentity.status === "none"
      ? {
          title: "Claim your .gwap identity",
          detail: "A recognizable name that your wallet, reputation and verified work resolve to.",
          href: "/app/identity",
          label: "Claim .gwap",
        }
      : {
          title: "Identity status is temporarily unavailable",
          detail: "Your wallet session is active. Check your identity again in a moment.",
          href: "/app/identity",
          label: "Check identity",
        }
    : profileCompletion < 67
      ? {
          title: "Complete your public profile",
          detail: `${profileCompletion}% complete. Give people useful context before they work or transact with you.`,
          href: "/app/profile",
          label: "Complete profile",
        }
      : {
          title: "Share your profile",
          detail: "Your public identity is ready to share.",
          href: "/app/profile",
          label: "Open profile",
        };

  return (
    <HubPage>
      <HubHeader
        kicker="Account"
        title={identityName || shortenWalletAddress(account.verifiedWallet)}
        lead={
          <>
            {account.walletProviderLabel} · <span title={account.verifiedWallet}>{shortenWalletAddress(account.verifiedWallet)}</span>
          </>
        }
      />

      <HubPrimary labelledBy="account-primary-title" title={primary.title} detail={primary.detail}>
        <HubPrimaryLink href={primary.href}>{primary.label}</HubPrimaryLink>
      </HubPrimary>

      <HubSection
        label="Identity and reputation"
        twoColumn
        items={[
          {
            href: "/app/identity",
            icon: "◎",
            title: ".gwap identity",
            detail: hasIdentity ? "View, manage and verify your identity." : "Look up or claim a .gwap name.",
            state: hasIdentity ? "Active" : gnsIdentity.status === "none" ? "Claim" : "Check",
          },
          {
            href: "/app/score",
            icon: "↗",
            title: "GwapScore",
            detail: gnsIdentity.scoreTier || gnsIdentity.scoreMessage || "Understand your reputation and how to strengthen it.",
            state: scoreState,
          },
          {
            href: "/app/profile",
            icon: "◇",
            title: "Public profile",
            detail: "What people see when they look you up.",
            state: `${profileCompletion}%`,
          },
          {
            href: "/app/trust",
            icon: "⌘",
            title: "Trust Graph",
            detail: "Relationships, verification coverage and provenance.",
            state: "Explore",
          },
        ]}
      />

      <HubSection
        label="Settings"
        items={[
          {
            href: "/app/settings",
            icon: "⚙",
            title: "Preferences, security and privacy",
            detail: "Interface and motion, notifications, linked accounts, wallet session, data reset and account deletion.",
            state: "Open",
          },
        ]}
      >
        <div className={hubStyles.section}>
          <SignOutButton />
        </div>
      </HubSection>
    </HubPage>
  );
}
