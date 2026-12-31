import { FieldValue } from "firebase-admin/firestore";
import { AuthError, getAdminDb, verifyRequestAuth } from "./firebase-admin";
import type { UserProfile } from "./types";

export function getUtcDateKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Normalizes a URL path into a bounded analytics route bucket key
 * (avoiding Firestore dotted-field issues and high-cardinality IDs).
 */
export function normalizeRouteBucket(rawPath: string): string {
  const path = (rawPath || "/").split("?")[0].split("#")[0].trim() || "/";
  if (path === "/") return "home";
  if (path.startsWith("/title/")) return "title";
  if (path.startsWith("/person/")) return "person";
  if (path.startsWith("/lists/")) return "list_detail";
  if (path === "/lists") return "lists";
  if (path === "/circle/manage") return "circle_manage";
  if (path === "/circle") return "circle";
  if (path === "/discover") return "discover";
  if (path === "/library") return "library";
  if (path === "/tonight") return "tonight";
  if (path === "/calendar") return "calendar";
  if (path === "/stats") return "stats";
  if (path === "/notifications") return "notifications";
  if (path === "/preferences") return "preferences";
  if (path.startsWith("/join/")) return "join";
  if (path.startsWith("/admin/")) return "admin_analytics";
  return "other";
}

export function sanitizeFieldKey(raw: string, maxLen = 40): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, maxLen) || "unknown";
}

export async function isPlatformOwnerUid(
  uid: string,
  email?: string | null
): Promise<{ isOwner: boolean; profile: UserProfile | null; adminUid: string | null }> {
  const db = getAdminDb();
  const [userSnap, cfgSnap] = await Promise.all([
    db.collection("users").doc(uid).get(),
    db.collection("circleConfig").doc("singleton").get(),
  ]);

  const profile = userSnap.exists ? (userSnap.data() as UserProfile) : null;
  const adminUid = cfgSnap.exists
    ? ((cfgSnap.data()?.adminUid as string | undefined) ?? null)
    : null;

  const hasAdminRole = profile?.role === "admin" || (adminUid !== null && adminUid === uid);
  if (!hasAdminRole) {
    return { isOwner: false, profile, adminUid };
  }

  // Optional extra lock-down via OWNER_EMAILS env var (comma-separated emails)
  const envEmails = (process.env.OWNER_EMAILS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (envEmails.length > 0) {
    const normalizedEmail = (email || "").trim().toLowerCase();
    if (!normalizedEmail || !envEmails.includes(normalizedEmail)) {
      return { isOwner: false, profile, adminUid };
    }
  }

  return { isOwner: true, profile, adminUid };
}

export async function verifyOwnerAuth(request: Request): Promise<{
  uid: string;
  email: string | null;
  profile: UserProfile | null;
  adminUid: string | null;
}> {
  const decoded = await verifyRequestAuth(request);
  const check = await isPlatformOwnerUid(decoded.uid, decoded.email);
  if (!check.isOwner) {
    throw new AuthError("Owner access required.", 403);
  }
  return {
    uid: decoded.uid,
    email: decoded.email || null,
    profile: check.profile,
    adminUid: check.adminUid,
  };
}

/**
 * Fire-and-forget 5xx API error counter into analyticsDaily/{YYYY-MM-DD}.
 */
export async function recordApiError(routeName: string): Promise<void> {
  try {
    const db = getAdminDb();
    const dayKey = getUtcDateKey();
    const safeRoute = sanitizeFieldKey(routeName, 48);
    await db
      .collection("analyticsDaily")
      .doc(dayKey)
      .set(
        {
          date: dayKey,
          apiErrors: FieldValue.increment(1),
          [`apiErrorsByRoute.${safeRoute}`]: FieldValue.increment(1),
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
  } catch {
    // Never let telemetry logging break an API response
  }
}

export interface CronRunRecordInput {
  startedAt: string;
  durationMs: number;
  ok: boolean;
  usersChecked: number;
  entriesRefreshed: number;
  peopleChecked: number;
  notificationsSent: number;
  expiredCleaned: number;
  errorMessage?: string;
}

/**
 * Persists a release-checker cron run summary and prunes history beyond the latest 30 runs.
 */
export async function recordCronRun(input: CronRunRecordInput): Promise<void> {
  try {
    const db = getAdminDb();
    await db.collection("analyticsCronRuns").add({
      startedAt: input.startedAt,
      durationMs: Math.max(0, Math.round(input.durationMs)),
      ok: input.ok,
      usersChecked: input.usersChecked,
      entriesRefreshed: input.entriesRefreshed,
      peopleChecked: input.peopleChecked,
      notificationsSent: input.notificationsSent,
      expiredCleaned: input.expiredCleaned,
      ...(input.errorMessage ? { errorMessage: input.errorMessage.slice(0, 300) } : {}),
    });

    // Keep only the latest 30 cron runs
    const snap = await db
      .collection("analyticsCronRuns")
      .orderBy("startedAt", "desc")
      .offset(30)
      .limit(25)
      .get();
    if (!snap.empty) {
      const batch = db.batch();
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  } catch {
    // Never break cron execution on telemetry log failure
  }
}
