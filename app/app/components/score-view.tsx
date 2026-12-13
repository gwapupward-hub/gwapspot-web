"use client";

import Image from "next/image";
import Link from "next/link";
import { getGwapScoreLabel, type GwapScoreResult } from "../../lib/gwap-score";
import { useGwapOs } from "./os-provider";
import { SocialSnapshotPanel } from "./social-snapshot-panel";
import { SocialVerificationPanel } from "./social-verification-panel";
import styles from "./score-view.module.css";

// Gauge geometry: a 270° arc over the published 300–900 range. Display only;
// the score itself comes unchanged from the canonical GwapScore service.
const RADIUS = 84;
const ARC = 2 * Math.PI * RADIUS * 0.75;

export function ScoreView() {
  const { account, gnsIdentity } = useGwapOs();
  const hasScore = gnsIdentity.scoreStatus === "scored" && gnsIdentity.score !== null;
  const clamped = hasScore ? Math.max(300, Math.min(900, gnsIdentity.score ?? 300)) : 300;
  const progress = (clamped - 300) / 600;
  const score: GwapScoreResult = {
    status: gnsIdentity.scoreStatus,
    score: gnsIdentity.score,
    tier: gnsIdentity.scoreTier,
    message: gnsIdentity.scoreMessage,
  };
  const label = getGwapScoreLabel(score);
  const tier = score.tier || (score.status === "unscored" ? "Not assigned" : "Unavailable");
  const sourceTitle = hasScore
    ? "Canonical wallet score."
    : gnsIdentity.scoreStatus === "unscored"
      ? "Wallet is unscored."
      : "Score service unavailable.";

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Image className={styles.mark} src="/logos/gwapscore.svg" alt="" width={40} height={40} />
        <div>
          <p className={styles.kicker}>GwapScore</p>
          <h1>Your reputation</h1>
        </div>
      </header>

      <section className={styles.dashboard} aria-labelledby="gwapscore-gauge-title">
        <h2 id="gwapscore-gauge-title" className={styles.visuallyHidden}>Current GwapScore</h2>
        <div className={styles.gauge}>
          <svg
            viewBox="0 0 200 200"
            role="img"
            aria-label={hasScore ? `GwapScore ${gnsIdentity.score} out of 900` : "GwapScore unavailable"}
          >
            <circle className={styles.track} cx="100" cy="100" r={RADIUS} strokeDasharray={`${ARC} 999`} />
            <circle
              className={styles.value}
              cx="100"
              cy="100"
              r={RADIUS}
              strokeDasharray={`${hasScore ? ARC * progress : 0} 999`}
            />
          </svg>
          <div className={styles.readout}>
            <strong>{label}</strong>
            <span>{hasScore ? "of 900" : score.status === "unscored" ? "Unscored" : "No signal"}</span>
          </div>
          <div className={styles.range} aria-hidden="true"><span>300</span><span>900</span></div>
        </div>
        <div className={styles.summary}>
          <p className={styles.tier}><span>Tier</span>{tier}</p>
          <p className={hasScore ? styles.live : styles.idle}>{hasScore ? "Live" : "No signal"}</p>
          <p className={styles.message}>{score.message}</p>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="score-layers-title">
        <h2 id="score-layers-title">What your score stands on</h2>
        <p className={styles.lede}>
          GwapScore combines reputation signals with explicit proof of account control. Identity resolution, social Proof-of-Control and scoring stay separate provenance layers, so one service cannot manufacture another signal.
        </p>
        <ol className={styles.layers}>
          <li>
            <span className={styles.layerIndex}>01</span>
            <div><strong>Identity resolution</strong><small>{gnsIdentity.fullName || "No .gwap detected"}</small></div>
            <em className={gnsIdentity.verified ? styles.ok : styles.wait}>{gnsIdentity.verified ? "Verified" : "Unverified"}</em>
          </li>
          <li>
            <span className={styles.layerIndex}>02</span>
            <div><strong>Proof of account control</strong><small>Verify a public social account below.</small></div>
            <a className={styles.layerLink} href="#social-verification">Verify</a>
          </li>
          <li>
            <span className={styles.layerIndex}>03</span>
            <div><strong>Scoring source</strong><small>{sourceTitle}</small></div>
            <em className={hasScore ? styles.ok : styles.wait}>{hasScore ? "Live" : "Waiting"}</em>
          </li>
        </ol>
      </section>

      <section className={styles.section} aria-labelledby="score-improve-title">
        <h2 id="score-improve-title">Strengthen it</h2>
        <div className={styles.paths}>
          <a href="#social-verification">Verify a social account <span aria-hidden="true">→</span></a>
          <Link href="/app/trust">Open Trust Graph <span aria-hidden="true">→</span></Link>
          <Link href="/app/trust/relationships">View relationships <span aria-hidden="true">→</span></Link>
        </div>
      </section>

      <details className={styles.details}>
        <summary>Score source details</summary>
        <dl>
          <div><dt>Wallet</dt><dd>{account.verifiedWallet}</dd></div>
          <div><dt>Identity</dt><dd>{gnsIdentity.fullName || "No .gwap detected"}</dd></div>
          <div><dt>Verification</dt><dd>{gnsIdentity.verified ? "VERIFIED" : "UNVERIFIED"}</dd></div>
          <div><dt>Source</dt><dd>{sourceTitle}</dd></div>
        </dl>
      </details>

      <div className={styles.panels}>
        <SocialVerificationPanel />
        <SocialSnapshotPanel />
      </div>
    </div>
  );
}
