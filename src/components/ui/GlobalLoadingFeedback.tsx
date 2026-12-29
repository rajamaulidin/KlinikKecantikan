"use client";

import { Suspense, useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import {
  getGlobalLoadingSnapshot,
  startRouteLoading,
  stopRouteLoading,
  subscribeGlobalLoading,
  type GlobalLoadingState,
} from "@/lib/tab-loading";

function clearPendingNavAttributes() {
  if (typeof document === "undefined") return;
  document
    .querySelectorAll<HTMLElement>('[data-nav-pending="true"]')
    .forEach((el) => {
      el.removeAttribute("data-nav-pending");
      el.removeAttribute("aria-busy");
    });
}

function GlobalLoadingFeedbackInner() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [state, setState] = useState<GlobalLoadingState>(() =>
    getGlobalLoadingSnapshot(),
  );

  useEffect(() => {
    return subscribeGlobalLoading(setState);
  }, []);

  useEffect(() => {
    stopRouteLoading();
    clearPendingNavAttributes();
  }, [pathname, searchParams]);

  useEffect(() => {
    function handleDocumentClick(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const target = event.target as HTMLElement | null;
      const anchor = target?.closest<HTMLAnchorElement>("a[href]");
      if (!anchor) return;

      const rawHref = anchor.getAttribute("href");
      if (
        !rawHref ||
        rawHref.startsWith("#") ||
        rawHref.startsWith("mailto:") ||
        rawHref.startsWith("tel:") ||
        anchor.target === "_blank" ||
        anchor.hasAttribute("download")
      ) {
        return;
      }

      let destination: URL;
      try {
        destination = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }

      if (destination.origin !== window.location.origin) return;

      const isSameDocument =
        destination.pathname === window.location.pathname &&
        destination.search === window.location.search;
      if (isSameDocument) return;

      anchor.setAttribute("data-nav-pending", "true");
      anchor.setAttribute("aria-busy", "true");
      startRouteLoading("Memuat halaman...");
    }

    document.addEventListener("click", handleDocumentClick, true);
    return () => {
      document.removeEventListener("click", handleDocumentClick, true);
      clearPendingNavAttributes();
    };
  }, []);

  if (!state.active) return null;

  return (
    <div
      role="progressbar"
      aria-label={state.label}
      aria-busy="true"
      className="no-print top-loading-bar-track"
    >
      <div className="top-loading-bar-fill" />
    </div>
  );
}

export function GlobalLoadingFeedback() {
  return (
    <Suspense fallback={null}>
      <GlobalLoadingFeedbackInner />
    </Suspense>
  );
}
