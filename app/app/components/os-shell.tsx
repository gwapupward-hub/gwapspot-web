"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { getOsNavigation, osAccountEntry, osDock } from "../lib/os-navigation";
import { usePullToRefresh } from "../lib/pull-to-refresh";
import { confirmLeaveDuringSensitiveOperation } from "../lib/sensitive-operation";
import { shortenWalletAddress } from "../lib/wallet-format";
import { BootSequence } from "./boot-sequence";
import { CommandPalette } from "./command-palette";
import { GwapActionSheet } from "./gwap-action-sheet";
import { GwapMetalButton } from "./gwap-metal-button";
import { OsDockIcon } from "./os-dock-icon";
import { PpvCommerceInboxIndicator } from "./ppv-commerce-inbox-indicator";
import { useGwapOs } from "./os-provider";

// Back/forward detection must run before the App Router re-renders. Next.js
// reacts to history traversal synchronously (via the Navigation API where the
// browser has it, otherwise popstate), from listeners registered during
// hydration. Listeners added when this module loads run first, so the shell
// knows a traversal is in progress when the new screen commits.
const scrollPositions = new Map<string, number>();
let shellPath = "";
let historyTraversalAt = 0;

function markHistoryTraversal() {
  historyTraversalAt = performance.now();
  const el = document.getElementById("gwapos-screen");
  if (el && shellPath) scrollPositions.set(shellPath, el.scrollTop);
}

type NavigationLike = EventTarget & { addEventListener(type: "navigate", listener: (event: Event & { navigationType?: string }) => void): void };

if (typeof window !== "undefined") {
  const navigationApi = (window as Window & { navigation?: NavigationLike }).navigation;
  if (navigationApi) {
    navigationApi.addEventListener("navigate", (event) => {
      if (event.navigationType === "traverse") markHistoryTraversal();
    });
  }
  window.addEventListener("popstate", () => {
    if (performance.now() - historyTraversalAt > 1000) markHistoryTraversal();
  });
}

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

  const scrollRef = useRef<HTMLElement>(null);
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  function rememberScroll() {
    const el = scrollRef.current;
    if (el && shellPath) scrollPositions.set(shellPath, el.scrollTop);
  }

  // Back/forward restores the previous screen's scroll position; any other
  // navigation starts the new screen at the top.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    shellPath = pathname;
    if (!el) return;
    const traversal = historyTraversalAt > 0 && performance.now() - historyTraversalAt < 1000;
    historyTraversalAt = 0;
    const saved = traversal ? scrollPositions.get(pathname) : undefined;
    el.scrollTop = saved ?? 0;
    if (!saved) return;
    // Screens can stream or fetch their content after mounting. Keep
    // re-applying the saved position while the content grows, until it
    // fits, the person scrolls, or 1.5s pass.
    const target = saved;
    const content = el.firstElementChild;
    let done = false;
    const stop = () => {
      done = true;
      observer?.disconnect();
      window.clearTimeout(timeout);
      el.removeEventListener("wheel", stop);
      el.removeEventListener("touchstart", stop);
    };
    const apply = () => {
      if (done) return;
      el.scrollTop = target;
      if (Math.abs(el.scrollTop - target) < 2) stop();
    };
    const observer = content && "ResizeObserver" in window ? new ResizeObserver(apply) : null;
    if (content) observer?.observe(content);
    const timeout = window.setTimeout(stop, 1500);
    el.addEventListener("wheel", stop, { passive: true });
    el.addEventListener("touchstart", stop, { passive: true });
    apply();
    return stop;
  }, [pathname]);

  // A virtual keyboard takes most of a phone screen: hide the dock and the
  // action button while it is open so the focused field stays usable.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    function onResize() {
      if (!viewport) return;
      setKeyboardOpen(window.innerHeight - viewport.height > 150);
    }
    viewport.addEventListener("resize", onResize);
    return () => viewport.removeEventListener("resize", onResize);
  }, []);

  // Pull down at the top of a screen to reload, as the browser would; off
  // while a sheet, the palette or the keyboard is open.
  const pull = usePullToRefresh(scrollRef, { enabled: !keyboardOpen && !actionOpen && !commandOpen });

  // Shell chrome asks before leaving a screen with an in-flight wallet
  // signature or confirmation. In-screen controls are unaffected.
  function guardChromeNavigation(event: MouseEvent<HTMLElement>) {
    const target = event.target as Element | null;
    const link = target?.closest?.("a[href]");
    if (link) rememberScroll();
    if (!link || !link.closest(".os-menubar, .os-dock, .os-route-hierarchy, .gwap-action-sheet")) return;
    if (!confirmLeaveDuringSensitiveOperation()) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  return (
    <main
      className={`gwap-os os-v2 gwapos-wallet-mode os-app-frame${keyboardOpen ? " is-keyboard-open" : ""}`}
      onClickCapture={guardChromeNavigation}
    >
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

      <div className="os-frame-body">
        <div
          className={pull.refreshing ? "os-pull-indicator is-refreshing" : "os-pull-indicator"}
          style={{ transform: `translate(-50%, ${pull.distance}px)`, opacity: pull.distance ? Math.min(1, pull.distance / 72) : 0 }}
          aria-hidden="true"
        >
          <span style={{ transform: `rotate(${pull.distance * 3}deg)` }}>↻</span>
        </div>
        {pull.refreshing ? <p className="os-pull-status" role="status">Refreshing</p> : null}
        <section className="os-v2-workspace" id="gwapos-screen" ref={scrollRef} tabIndex={-1} aria-label="Screen content">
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
              <OsDockIcon id={item.id} />
              <small>{item.label}</small>
            </Link>
          );
        })}
      </nav>
    </main>
  );
}
