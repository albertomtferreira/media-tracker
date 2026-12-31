"use client";

import type { AnalyticsFeatureName, AnalyticsTrackEvent } from "./types";

interface ClientMeta {
  device: "mobile" | "desktop";
  theme: "dark" | "light";
  isPwa: boolean;
  authProvider: string;
}

type TokenProvider = () => Promise<string | null>;
type MetaProvider = () => ClientMeta;

let queue: AnalyticsTrackEvent[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let tokenProvider: TokenProvider | null = null;
let metaProvider: MetaProvider | null = null;
let flushing = false;
let lastPageKey = "";
let lastPageTs = 0;

export function configureAnalyticsTransport(
  getToken: TokenProvider | null,
  getMeta: MetaProvider | null
): void {
  tokenProvider = getToken;
  metaProvider = getMeta;
}

export async function flushAnalyticsQueue(): Promise<void> {
  if (typeof window === "undefined") return;
  if (flushing || queue.length === 0 || !tokenProvider) return;

  const batch = queue.splice(0, 30);
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }

  flushing = true;
  try {
    const token = await tokenProvider();
    if (!token) return;
    const meta = metaProvider ? metaProvider() : undefined;
    await fetch("/api/analytics/track", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ events: batch, meta }),
      keepalive: true,
    });
  } catch {
    // Telemetry is strictly best-effort and must never affect UX
  } finally {
    flushing = false;
    if (queue.length > 0) {
      scheduleFlush();
    }
  }
}

function scheduleFlush(): void {
  if (typeof window === "undefined" || flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushAnalyticsQueue();
  }, 12000);
}

function enqueue(ev: AnalyticsTrackEvent): void {
  if (typeof window === "undefined") return;
  queue.push(ev);
  if (queue.length >= 12) {
    void flushAnalyticsQueue();
  } else {
    scheduleFlush();
  }
}

export function trackPageView(route: string): void {
  const now = Date.now();
  // Deduplicate rapid duplicate mounts of the same route
  if (route === lastPageKey && now - lastPageTs < 4000) return;
  lastPageKey = route;
  lastPageTs = now;
  enqueue({ type: "page_view", route });
}

export function trackFeature(feature: AnalyticsFeatureName): void {
  enqueue({ type: "feature", feature });
}

export function trackSearch(query: string): void {
  const clean = query.trim();
  if (clean.length < 2) return;
  enqueue({ type: "search", query: clean.slice(0, 48) });
}
