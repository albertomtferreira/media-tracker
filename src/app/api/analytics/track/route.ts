import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { AuthError, getAdminDb, verifyRequestAuth } from "@/lib/firebase-admin";
import {
  getUtcDateKey,
  isPlatformOwnerUid,
  normalizeRouteBucket,
  sanitizeFieldKey,
} from "@/lib/analytics-server";
import type { AnalyticsFeatureName, AnalyticsTrackEvent } from "@/lib/types";

const ALLOWED_FEATURES = new Set<AnalyticsFeatureName>([
  "hover_quick_mark",
  "circle_post",
  "circle_recommend",
  "spoiler_post",
  "reaction",
  "comment",
  "poll_create",
  "poll_vote",
  "shared_list_create",
  "shared_list_add",
  "watched_together",
  "person_follow",
  "taste_filter",
  "watch_tonight_spin",
  "push_enable",
  "entry_save",
]);

const LAST_SEEN_THROTTLE_MS = 30 * 60 * 1000; // 30 minutes

function sanitizeSearchQuery(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[.~*/[\]]+/g, "")
    .slice(0, 48);
}

export async function POST(request: Request) {
  try {
    const decoded = await verifyRequestAuth(request);
    const body = (await request.json().catch(() => ({}))) as {
      events?: AnalyticsTrackEvent[];
      meta?: {
        device?: string;
        theme?: string;
        isPwa?: boolean;
        authProvider?: string;
      };
    };

    const rawEvents = Array.isArray(body.events) ? body.events.slice(0, 30) : [];
    const ownerCheck = await isPlatformOwnerUid(decoded.uid, decoded.email);
    const isOwner = ownerCheck.isOwner;
    const profile = ownerCheck.profile;

    if (!profile) {
      return NextResponse.json({ ok: true, tracked: 0 });
    }

    const db = getAdminDb();
    const dayKey = getUtcDateKey();
    const nowIso = new Date().toISOString();

    let pageViewCount = 0;
    let searchCount = 0;
    let featureCount = 0;
    const routeCounts = new Map<string, number>();
    const featureCounts = new Map<string, number>();
    const searchCounts = new Map<string, number>();

    for (const ev of rawEvents) {
      if (!ev || typeof ev !== "object") continue;
      if (ev.type === "page_view" && typeof ev.route === "string") {
        const bucket = normalizeRouteBucket(ev.route);
        pageViewCount += 1;
        routeCounts.set(bucket, (routeCounts.get(bucket) || 0) + 1);
      } else if (
        ev.type === "feature" &&
        typeof ev.feature === "string" &&
        ALLOWED_FEATURES.has(ev.feature as AnalyticsFeatureName)
      ) {
        const feat = sanitizeFieldKey(ev.feature, 36);
        featureCount += 1;
        featureCounts.set(feat, (featureCounts.get(feat) || 0) + 1);
      } else if (ev.type === "search" && typeof ev.query === "string") {
        const cleanQuery = sanitizeSearchQuery(ev.query);
        if (cleanQuery.length >= 2) {
          searchCount += 1;
          searchCounts.set(cleanQuery, (searchCounts.get(cleanQuery) || 0) + 1);
        }
      }
    }

    const dailyUpdates: Record<string, unknown> = {
      date: dayKey,
      activeUids: FieldValue.arrayUnion(decoded.uid),
      updatedAt: nowIso,
    };

    if (!isOwner) {
      dailyUpdates.nonOwnerActiveUids = FieldValue.arrayUnion(decoded.uid);
    }

    if (pageViewCount > 0) {
      dailyUpdates.pageViews = FieldValue.increment(pageViewCount);
      if (!isOwner) dailyUpdates.nonOwnerPageViews = FieldValue.increment(pageViewCount);
      for (const [bucket, cnt] of routeCounts.entries()) {
        dailyUpdates[`routeViews.${bucket}`] = FieldValue.increment(cnt);
        if (!isOwner) {
          dailyUpdates[`nonOwnerRouteViews.${bucket}`] = FieldValue.increment(cnt);
        }
      }
    }

    if (featureCount > 0) {
      dailyUpdates.featureEvents = FieldValue.increment(featureCount);
      if (!isOwner) dailyUpdates.nonOwnerFeatureEvents = FieldValue.increment(featureCount);
      for (const [feat, cnt] of featureCounts.entries()) {
        dailyUpdates[`features.${feat}`] = FieldValue.increment(cnt);
        if (!isOwner) {
          dailyUpdates[`nonOwnerFeatures.${feat}`] = FieldValue.increment(cnt);
        }
      }
    }

    if (searchCount > 0) {
      dailyUpdates.searches = FieldValue.increment(searchCount);
      if (!isOwner) dailyUpdates.nonOwnerSearches = FieldValue.increment(searchCount);
      // Cap new unique search terms per batch to avoid unbounded doc growth
      const limitedTerms = Array.from(searchCounts.entries()).slice(0, 10);
      for (const [term, cnt] of limitedTerms) {
        // Encode spaces cleanly so Firestore dot-notation never breaks
        const safeTermKey = Buffer.from(term, "utf8").toString("base64url").slice(0, 64);
        dailyUpdates[`searchTerms.${safeTermKey}`] = FieldValue.increment(cnt);
        if (!isOwner) {
          dailyUpdates[`nonOwnerSearchTerms.${safeTermKey}`] = FieldValue.increment(cnt);
        }
      }
    }

    const writes: Promise<unknown>[] = [
      db.collection("analyticsDaily").doc(dayKey).set(dailyUpdates, { merge: true }),
    ];

    // Throttled user presence / client environment snapshot (at most once every 30 min, or if metadata changed)
    const lastSeenMs = profile.lastSeenAt ? Date.parse(profile.lastSeenAt) : 0;
    const device =
      body.meta?.device === "mobile" || body.meta?.device === "desktop"
        ? body.meta.device
        : undefined;
    const theme =
      body.meta?.theme === "dark" || body.meta?.theme === "light" ? body.meta.theme : undefined;
    const isPwa = typeof body.meta?.isPwa === "boolean" ? body.meta.isPwa : undefined;
    const authProvider =
      typeof body.meta?.authProvider === "string" && body.meta.authProvider.trim()
        ? body.meta.authProvider.trim().slice(0, 40)
        : undefined;

    const metaChanged =
      (device && device !== profile.lastDevice) ||
      (theme && theme !== profile.lastTheme) ||
      (isPwa !== undefined && isPwa !== profile.isPwa) ||
      (authProvider && authProvider !== profile.authProvider);

    if (!lastSeenMs || Date.now() - lastSeenMs >= LAST_SEEN_THROTTLE_MS || metaChanged) {
      const userPatch: Record<string, unknown> = { lastSeenAt: nowIso };
      if (device) userPatch.lastDevice = device;
      if (theme) userPatch.lastTheme = theme;
      if (isPwa !== undefined) userPatch.isPwa = isPwa;
      if (authProvider) userPatch.authProvider = authProvider;
      writes.push(db.collection("users").doc(decoded.uid).set(userPatch, { merge: true }));
    }

    await Promise.all(writes);
    return NextResponse.json({ ok: true, tracked: pageViewCount + featureCount + searchCount });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ ok: false }, { status: 200 });
  }
}
