"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMemo, useState, type MouseEvent, type ReactNode } from "react";
import { getOsNavigation, osAccountEntry, osDock } from "../lib/os-navigation";
import { confirmLeaveDuringSensitiveOperation } from "../lib/sensitive-operation";
import { shortenWalletAddress } from "../lib/wallet-format";
import { BootSequence } from "./boot-sequence";
import { CommandPalette } from "./command-palette";
import { GwapActionSheet } from "./gwap-action-sheet";
import { GwapMetalButton } from "./gwap-metal-button";
import { PpvCommerceInboxIndicator } from "./ppv-commerce-inbox-indicator";
import { useGwapOs } from "./os-provider";

export function OsShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const navigation = getOsNavigation(pathname);
  const {
    account,
    gnsIdentity,
    keepAccountState,
    migrateLocalState,
    migrationAvailable,
    retrySync,
    runtimeMode,
    state,
    syncStatus,
  } = useGwapOs();
  const [commandOpen, setCommandOpen] = useState(false);
  const [actionOpen, setActionOpen] = useState(false);
  const handle = useMemo(
    () => gnsIdentity.fullName || shortenWalletAddress(account.verifiedWallet),
    [account.verifiedWallet, gnsIdentity.fullName],
  );

  // Shell chrome asks before leaving a screen with an in-flight wallet
  // signature or confirmation. In-screen controls are unaffected.
  function guardChromeNavigation(event: MouseEvent<HTMLElement>) {
    const target = event.target as Element | null;
    const link = target?.closest?.("a[href]");
    if (!link || !link.closest(".os-menubar, .os-dock, .os-route-hierarchy, .gwap-action-sheet")) return;
    if (!confirmLeaveDuringSensitiveOperation()) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  return (
    <main className="gwap-os os-v2 gwapos-wallet-mode" onClickCapture={guardChromeNavigation}>
      <div className="os-v2-grid" aria-hidden="true" />
      <div className="os-v2-glow" aria-hidden="true" />
      <BootSequence
        enabled={state.settings.bootAnimation}
        gnsIdentity={gnsIdentity}
        reduceMotion={state.settings.reduceMotion}
      />
      <CommandPalette open={commandOpen} onOpenChange={setCommandOpen} />
      <GwapActionSheet
        open={actionOpen}
        onClose={() => setActionOpen(false)}
        hasGnsIdentity={gnsIdentity.status === "found"}
      />

      <header className="os-menubar">
        <Link href="/app" className="os-menubar-brand" aria-label="GWAP OS home">
          <Image
            src="/gwapos/icons/v1/gwapos-icon-64.png"
            alt=""
            width={32}
            height={32}
            priority
          />
          <span>
            <strong>GWAP OS</strong>
            <small>{navigation.title}</small>
          </span>
          {runtimeMode === "devnet" ? (
            <em className="os-devnet-badge">DEVNET</em>
          ) : null}
        </Link>

        <div className="os-menubar-actions">
          <PpvCommerceInboxIndicator />
          <button
            type="button"
            className="os-command-trigger"
            onClick={() => setCommandOpen(true)}
            aria-label="Search GWAP OS"
          >
            <span aria-hidden="true">⌕</span> <span className="os-command-label">Search</span>
          </button>
          <Link
            href={osAccountEntry.href}
            className={`os-account-entry${navigation.section === "account" ? " is-active" : ""}`}
            aria-current={navigation.section === "account" ? "page" : undefined}
            aria-label={`Account: ${handle}`}
          >
            <span className={`os-runtime-dot state-${gnsIdentity.status}`} aria-hidden="true" />
            <span className="os-menubar-avatar" aria-hidden="true">
              {gnsIdentity.avatar ? (
                <img src={gnsIdentity.avatar} alt="" />
              ) : (
                handle.charAt(0).toUpperCase()
              )}
            </span>
            <span className="os-account-handle">{handle}</span>
          </Link>
        </div>
      </header>

      {migrationAvailable ? (
        <section className="os-sync-banner" role="status">
          <span>
            <strong>Local workspace found</strong>
            <small>Choose which account state should become authoritative.</small>
          </span>
          <div>
            <button type="button" onClick={migrateLocalState}>Move to account</button>
            <button type="button" onClick={keepAccountState}>Keep account version</button>
          </div>
        </section>
      ) : null}

      {syncStatus === "error" ? (
        <section className="os-sync-banner is-error" role="alert">
          <span>
            <strong>Account sync paused</strong>
            <small>Changes remain staged on this device.</small>
          </span>
          <button type="button" onClick={retrySync}>Retry sync</button>
        </section>
      ) : null}

      {runtimeMode === "devnet" ? (
        <section className="os-devnet-banner" role="status">
          <strong>GWAP OS DEVNET</strong>
          <span>Test assets and test programs only. Mainnet value transfers are disabled in this environment.</span>
        </section>
      ) : null}

      {navigation.backHref ? (
        <nav className="os-route-hierarchy" aria-label="Current location">
          <Link className="os-route-back" href={navigation.backHref}>
            <span aria-hidden="true">‹</span> {navigation.backLabel}
          </Link>
          <span className="os-route-separator" aria-hidden="true">/</span>
          <span className="os-route-title" aria-current="location">{navigation.title}</span>
        </nav>
      ) : null}

      <section className="os-v2-workspace" id="gwapos-screen">
        <div
          key={pathname}
          className={state.settings.reduceMotion ? "os-route-content is-motion-reduced" : "os-route-content"}
        >
          {children}
        </div>
      </section>

      <div className="gwapos-action-fab">
        <GwapMetalButton
          compact
          aria-label="Open GwapOS actions"
          aria-expanded={actionOpen}
          onClick={() => setActionOpen(true)}
        >
          +
        </GwapMetalButton>
      </div>

      <nav className="os-dock" aria-label="GWAP OS main navigation">
        {osDock.map((item) => {
          const active = navigation.section === item.id;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={active ? "is-active" : undefined}
              aria-current={active ? "page" : undefined}
            >
              <span aria-hidden="true">{item.icon}</span>
              <small>{item.label}</small>
            </Link>
          );
        })}
      </nav>
    </main>
  );
}
