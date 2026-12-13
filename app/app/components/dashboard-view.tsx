"use client";

import Link from "next/link";
import { useMemo } from "react";
import { GwapMojisPromo } from "../../components/gwapmojis-promo";
import { PpvVerifiedActivity } from "../../components/ppv/ppv-verified-activity";
import {
  createActivationProgress,
  GWAP_ACTIVATION_COOKIE_KEY,
  GWAP_ACTIVATION_SELECTED_EVENT,
  GWAP_ACTIVATION_SIGNAL_COOKIE_KEY,
  GWAP_ACTIVATION_STORAGE_KEY,
  serializeActivationSelection,
  type ActivationSignal,
} from "../../lib/activation-analytics";
import {
  GWAP_ENTRY_INTENT_COOKIE_KEY,
  GWAP_ENTRY_INTENT_STORAGE_KEY,
  type GwapEntryIntent,
} from "../../lib/entry-intent";
import { getNextBestAction } from "../../lib/next-best-action";
import { getProfileCompletion } from "../lib/os-state";
import styles from "./hybrid-home.module.css";
import { HubDisclosure } from "./os-hub";
import { useGwapOs } from "./os-provider";
import { TrustHomeActiveWork } from "./trust-home-active-work";
import { TrustHomeOpportunityReadiness } from "./trust-home-opportunity-readiness";

type TrustFoundationItem = {
  href: string;
  icon: string;
  title: string;
  note: string;
  status: string;
};

function seedSuggestedActivation(intent: GwapEntryIntent) {
  const progress = createActivationProgress(intent);
  const selection = serializeActivationSelection(progress);

  try {
    window.localStorage.setItem(GWAP_ENTRY_INTENT_STORAGE_KEY, intent);
    window.localStorage.setItem(
      GWAP_ACTIVATION_STORAGE_KEY,
      JSON.stringify(progress),
    );
  } catch {
    // Browser storage is optional; the first-party cookies remain the fallback.
  }

  const host = window.location.hostname.toLowerCase();
  const sharedDomain = host === "gwapspot.com" || host.endsWith(".gwapspot.com");
  const domain = sharedDomain ? "; Domain=.gwapspot.com" : "";
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  const scope = `Path=/; SameSite=Lax${domain}${secure}`;
  const persistent = `${scope}; Max-Age=2592000`;
  document.cookie = `${GWAP_ACTIVATION_SIGNAL_COOKIE_KEY}=; ${scope}; Max-Age=0`;
  document.cookie = `${GWAP_ENTRY_INTENT_COOKIE_KEY}=${encodeURIComponent(intent)}; ${persistent}`;
  document.cookie = `${GWAP_ACTIVATION_COOKIE_KEY}=${encodeURIComponent(selection)}; ${persistent}`;
  window.dispatchEvent(
    new CustomEvent(GWAP_ACTIVATION_SELECTED_EVENT, { detail: selection }),
  );
}

export function DashboardView({
  today,
  initialIntent,
  initialSignal,
}: {
  today: string;
  initialIntent: GwapEntryIntent | null;
  initialSignal: ActivationSignal | null;
}) {
  const { account, gnsIdentity, state } = useGwapOs();
  const entryIntent = initialIntent;
  const profileCompletion = getProfileCompletion(state.profile);

  const identity =
    gnsIdentity.fullName ||
    gnsIdentity.name ||
    account.displayName ||
    "GWAP member";


  const nextAction = useMemo(
    () =>
      getNextBestAction({
        entryIntent,
        signal: initialSignal,
        identityStatus: gnsIdentity.status,
        profileCompletion,
        scoreStatus: gnsIdentity.scoreStatus,
      }),
    [
      entryIntent,
      gnsIdentity.scoreStatus,
      gnsIdentity.status,
      initialSignal,
      profileCompletion,
    ],
  );
  const advanceIntent = nextAction.nextIntent;

  const trustFoundation = useMemo<TrustFoundationItem[]>(
    () => [
      {
        href: "/app/identity",
        icon: "◎",
        title: "Identity",
        note:
          gnsIdentity.status === "found"
            ? `${gnsIdentity.fullName || gnsIdentity.name} is your active .gwap identity.`
            : gnsIdentity.status === "none"
              ? "Create a recognizable identity that your GWAP activity can resolve to."
              : "Identity status is temporarily unavailable.",
        status:
          gnsIdentity.status === "found"
            ? "Verified"
            : gnsIdentity.status === "none"
              ? "Set up"
              : "Check",
      },
      {
        href: "/app/score",
        icon: "↗",
        title: "Reputation",
        note:
          gnsIdentity.scoreStatus === "scored"
            ? `${gnsIdentity.scoreTier || "GwapScore"}${typeof gnsIdentity.score === "number" ? ` · ${gnsIdentity.score}` : ""}`
            : gnsIdentity.scoreMessage || "Your reputation signal is still developing.",
        status: gnsIdentity.scoreStatus === "scored" ? "Active" : "Build",
      },
      {
        href: "/app/profile",
        icon: "◇",
        title: "Profile context",
        note: `${profileCompletion}% complete · Give people useful context about who you are and what you do.`,
        status: profileCompletion >= 67 ? "Strong" : "Improve",
      },
      {
        href: "/app/ppv/activity",
        icon: "✓",
        title: "Verified activity",
        note: "Proofs and completed protocol activity can become factual records people can inspect.",
        status: "View",
      },
    ],
    [gnsIdentity, profileCompletion],
  );

  return (
    <div className="gwapos-home">
      <Link href="/app/identity" className={styles.pass}>
        <small>GWAP identity</small>
        <strong>{identity}</strong>
        <span>View profile →</span>
      </Link>
      <section aria-labelledby="today-heading" className={styles.today}>
        <time dateTime={today}>{new Intl.DateTimeFormat("en-US", {
          weekday: "long", month: "long", day: "numeric", timeZone: "UTC",
        }).format(new Date(today))}</time>
        <h1 id="today-heading">Today</h1>
        <article className={styles.feature}>
          <div>
            <h2>{nextAction.title}</h2>
            <p>{nextAction.detail}</p>
            <Link href={nextAction.href} onClick={advanceIntent ? () => seedSuggestedActivation(advanceIntent) : undefined}>
              {nextAction.label}
            </Link>
          </div>
        </article>
      </section>
      {gnsIdentity.status !== "found" ? (
        <section aria-labelledby="foundations-heading" className={styles.foundations}>
          <h2 id="foundations-heading">How GWAP works</h2>
          <ol>
            <li><strong>Build</strong><span>Turn an idea into a real project.</span></li>
            <li><strong>Establish</strong><span>Claim a .gwap identity people can recognize.</span></li>
            <li><strong>Prove</strong><span>Record completed work as verifiable proof.</span></li>
            <li><strong>Protect</strong><span>Keep agreements and receipts with your wallet authority.</span></li>
          </ol>
        </section>
      ) : null}

      <section aria-labelledby="continue-heading" className={styles.recent}>
        <h2 id="continue-heading">Continue where you left off</h2>
        <TrustHomeActiveWork key={account.verifiedWallet} />
      </section>

      <section aria-labelledby="recent-heading" className={styles.recent}>
        <h2 id="recent-heading">Recent activity</h2>
        <PpvVerifiedActivity compact wallet={account.verifiedWallet}
          domain={gnsIdentity.status === "found" ? gnsIdentity.name || undefined : undefined}
          receiptHref={(id) => `/app/vault/receipts/${id}`} />
        <Link href="/app/ppv/activity">View all verified activity →</Link>
      </section>

      <HubDisclosure summary="More for you" hint="Trust, opportunities, quick paths, wallet">
        <section className="gwapos-section" aria-labelledby="trust-foundation-title">
          <div className="gwapos-section-head">
            <div>
              <p className="gwapos-kicker">Your Trust Foundation</p>
              <h2 id="trust-foundation-title">What people can learn about you</h2>
            </div>
            <Link href="/app/trust">Full Trust Graph →</Link>
          </div>

          <div className="gwapos-pulse">
            {trustFoundation.map((item) => (
              <Link className="gwapos-pulse-row" href={item.href} key={item.title}>
                <span aria-hidden="true">{item.icon}</span>
                <div>
                  <p>{item.title}</p>
                  <small>{item.note}</small>
                </div>
                <strong>{item.status}</strong>
              </Link>
            ))}
          </div>
        </section>

        <TrustHomeOpportunityReadiness />

        <section className="gwapos-section" aria-labelledby="quick-paths-title">
          <div className="gwapos-section-head">
            <div>
              <p className="gwapos-kicker">Quick Paths</p>
              <h2 id="quick-paths-title">What do you need right now?</h2>
            </div>
          </div>

          <div className="gwapos-pulse">
            <Link className="gwapos-pulse-row" href="/app/ideas/lab">
              <span aria-hidden="true">→</span>
              <div>
                <p>Build something</p>
                <small>Turn an idea into a real project.</small>
              </div>
              <strong>Build</strong>
            </Link>
            <Link className="gwapos-pulse-row" href="/app/score">
              <span aria-hidden="true">↗</span>
              <div>
                <p>Strengthen reputation</p>
                <small>Review the signals behind your credibility.</small>
              </div>
              <strong>Review</strong>
            </Link>
            <Link className="gwapos-pulse-row" href="/app/ppv">
              <span aria-hidden="true">◇</span>
              <div>
                <p>Protect or prove work</p>
                <small>Create proofs, agreements, and inspect verified activity.</small>
              </div>
              <strong>Open</strong>
            </Link>
            <Link className="gwapos-pulse-row" href="/app/wallet">
              <span aria-hidden="true">◈</span>
              <div>
                <p>Wallet</p>
                <small>Holdings, Send, Receive and wallet activity.</small>
              </div>
              <strong>Open</strong>
            </Link>
            <Link className="gwapos-pulse-row" href="/#overview">
              <span aria-hidden="true">◎</span>
              <div>
                <p>Choose a different goal</p>
                <small>Change what GWAP should help you accomplish next.</small>
              </div>
              <strong>Change</strong>
            </Link>
          </div>
        </section>
      </HubDisclosure>

      <GwapMojisPromo surface="gwapos_home" variant="compact" />
    </div>
  );
}
