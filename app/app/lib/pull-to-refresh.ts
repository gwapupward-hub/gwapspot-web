"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { PULL_THRESHOLD, canStartPull, pullDistance } from "./pull-to-refresh-gesture";
import { isSensitiveOperationActive } from "./sensitive-operation";

// Pull-to-refresh for the GWAP OS content region. The document no longer
// scrolls (the frame keeps the dock in view), so the browser's own gesture
// cannot fire; this restores it with the same result: a full page reload.

function reloadPage() {
  window.location.reload();
}

export type PullState = { distance: number; refreshing: boolean };

export function usePullToRefresh(
  scrollRef: RefObject<HTMLElement | null>,
  { enabled, onRefresh = reloadPage }: { enabled: boolean; onRefresh?: () => void },
): PullState {
  const [state, setState] = useState<PullState>({ distance: 0, refreshing: false });
  const gesture = useRef<{ x: number; y: number; distance: number; active: boolean } | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !enabled) return;
    const scroller = el;

    function onStart(event: TouchEvent) {
      if (event.touches.length !== 1 || !canStartPull(scroller.scrollTop, event.target, isSensitiveOperationActive())) {
        gesture.current = null;
        return;
      }
      const touch = event.touches[0];
      gesture.current = { x: touch.clientX, y: touch.clientY, distance: 0, active: false };
    }

    function onMove(event: TouchEvent) {
      const current = gesture.current;
      if (!current) return;
      const touch = event.touches[0];
      const dx = touch.clientX - current.x;
      const dy = touch.clientY - current.y;
      // Horizontal swipes (carousels) and upward scrolls are not pulls.
      if (!current.active && (Math.abs(dx) > Math.abs(dy) || dy <= 0 || scroller.scrollTop > 0)) {
        gesture.current = null;
        return;
      }
      current.active = true;
      current.distance = pullDistance(dy);
      if (event.cancelable) event.preventDefault();
      setState({ distance: current.distance, refreshing: false });
    }

    function onEnd() {
      const current = gesture.current;
      gesture.current = null;
      if (!current?.active) return;
      if (current.distance >= PULL_THRESHOLD && !isSensitiveOperationActive()) {
        setState({ distance: PULL_THRESHOLD, refreshing: true });
        onRefresh();
      } else {
        setState({ distance: 0, refreshing: false });
      }
    }

    scroller.addEventListener("touchstart", onStart, { passive: true });
    scroller.addEventListener("touchmove", onMove, { passive: false });
    scroller.addEventListener("touchend", onEnd);
    scroller.addEventListener("touchcancel", onEnd);
    return () => {
      scroller.removeEventListener("touchstart", onStart);
      scroller.removeEventListener("touchmove", onMove);
      scroller.removeEventListener("touchend", onEnd);
      scroller.removeEventListener("touchcancel", onEnd);
    };
  }, [enabled, onRefresh, scrollRef]);

  return state;
}
