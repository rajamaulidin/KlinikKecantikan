"use client";

import { clinicConfig } from "@/config/clinic";

export interface GlobalLoadingState {
  active: boolean;
  label: string;
}

type Listener = (state: GlobalLoadingState) => void;

const listeners = new Set<Listener>();
let activeCount = 0;
let currentLabel = "Memproses...";
let routePendingStopper: (() => void) | null = null;
let faviconTimer: number | null = null;
let safetyTimer: number | null = null;
let frameIndex = 0;
let savedOriginalTitle: string | null = null;
let savedOriginalIconHref: string | null = null;

function buildSpinnerFaviconFrames(): string[] {
  const angles = [0, 45, 90, 135, 180, 225, 270, 315];
  return angles.map((deg) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="14" fill="#FAF7F5"/><circle cx="16" cy="16" r="10.5" fill="none" stroke="#DFCDD2" stroke-width="3.2"/><g transform="rotate(${deg} 16 16)"><path d="M16 5.5 A10.5 10.5 0 0 1 26.5 16" fill="none" stroke="#6E1D34" stroke-width="3.4" stroke-linecap="round"/><path d="M26.5 16 A10.5 10.5 0 0 1 23.4 23.4" fill="none" stroke="#C99746" stroke-width="3.4" stroke-linecap="round"/></g></svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
  });
}

const SPINNER_FRAMES = buildSpinnerFaviconFrames();

function getIconLink(): HTMLLinkElement | null {
  if (typeof document === "undefined") return null;
  let link = document.querySelector<HTMLLinkElement>(
    'link[rel="icon"], link[rel="shortcut icon"]',
  );
  if (!link) {
    link = document.createElement("link");
    link.rel = "icon";
    link.href = clinicConfig.logoPath;
    document.head.appendChild(link);
  }
  return link;
}

function notify() {
  const snapshot: GlobalLoadingState = {
    active: activeCount > 0,
    label: currentLabel,
  };
  for (const listener of listeners) {
    listener(snapshot);
  }
}

function startTabAnimation() {
  if (typeof window === "undefined" || typeof document === "undefined") return;

  if (savedOriginalTitle === null) {
    savedOriginalTitle = document.title;
  }

  const link = getIconLink();
  if (link && savedOriginalIconHref === null) {
    savedOriginalIconHref = link.getAttribute("href") || clinicConfig.logoPath;
  }

  const applyFrame = () => {
    const iconLink = getIconLink();
    if (iconLink) {
      iconLink.type = "image/svg+xml";
      iconLink.href = SPINNER_FRAMES[frameIndex % SPINNER_FRAMES.length];
    }
    const baseName = clinicConfig.name;
    document.title = `${currentLabel} | ${baseName}`;
    frameIndex = (frameIndex + 1) % SPINNER_FRAMES.length;
  };

  if (faviconTimer === null) {
    applyFrame();
    const prefersReduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!prefersReduced) {
      faviconTimer = window.setInterval(applyFrame, 120);
    }
  } else {
    document.title = `${currentLabel} | ${clinicConfig.name}`;
  }

  if (safetyTimer !== null) {
    window.clearTimeout(safetyTimer);
  }
  safetyTimer = window.setTimeout(() => {
    resetAllGlobalLoading();
  }, 15000);
}

function stopTabAnimation() {
  if (typeof window === "undefined" || typeof document === "undefined") return;

  if (faviconTimer !== null) {
    window.clearInterval(faviconTimer);
    faviconTimer = null;
  }
  if (safetyTimer !== null) {
    window.clearTimeout(safetyTimer);
    safetyTimer = null;
  }

  const iconLink = getIconLink();
  if (iconLink && savedOriginalIconHref) {
    iconLink.removeAttribute("type");
    iconLink.href = savedOriginalIconHref;
  }
  savedOriginalIconHref = null;

  if (savedOriginalTitle !== null) {
    if (document.title.endsWith(`| ${clinicConfig.name}`) && document.title.startsWith(currentLabel)) {
      document.title = savedOriginalTitle;
    }
    savedOriginalTitle = null;
  }
}

export function startGlobalLoading(label = "Memproses..."): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  activeCount += 1;
  currentLabel = label;
  startTabAnimation();
  notify();

  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    activeCount = Math.max(0, activeCount - 1);
    if (activeCount === 0) {
      stopTabAnimation();
    }
    notify();
  };
}

export function startRouteLoading(label = "Memuat halaman...") {
  if (routePendingStopper) {
    routePendingStopper();
    routePendingStopper = null;
  }
  routePendingStopper = startGlobalLoading(label);
}

export function stopRouteLoading() {
  if (routePendingStopper) {
    const stopper = routePendingStopper;
    routePendingStopper = null;
    stopper();
  }
}

export function resetAllGlobalLoading() {
  routePendingStopper = null;
  activeCount = 0;
  stopTabAnimation();
  notify();
}

export function getGlobalLoadingSnapshot(): GlobalLoadingState {
  return {
    active: activeCount > 0,
    label: currentLabel,
  };
}

export function subscribeGlobalLoading(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
