"use client";

import { useEffect } from "react";

/**
 * Presentation-only navigation guard for in-flight wallet operations.
 *
 * While a signature or on-chain confirmation is pending, leaving the screen
 * can make the user lose track of an operation that may still finalize.
 * This never cancels, blocks or alters signing; it only asks before the user
 * navigates away through GWAP OS chrome or closes the tab.
 */
let activeCount = 0;

export const SENSITIVE_LEAVE_MESSAGE =
  "A wallet signature or confirmation is still in progress. Leave this screen anyway?";

export function isSensitiveOperationActive() {
  return activeCount > 0;
}

/** Returns true when navigation may proceed. */
export function confirmLeaveDuringSensitiveOperation(
  confirm: (message: string) => boolean = (message) => window.confirm(message),
) {
  return !isSensitiveOperationActive() || confirm(SENSITIVE_LEAVE_MESSAGE);
}

export function useSensitiveOperation(active: boolean) {
  useEffect(() => {
    if (!active) return;
    activeCount += 1;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      activeCount = Math.max(0, activeCount - 1);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [active]);
}

/** Test hook: reset module state between unit tests. */
export function __resetSensitiveOperationsForTest() {
  activeCount = 0;
}
