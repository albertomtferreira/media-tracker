import * as webpush from "web-push";
import { getAdminDb } from "./firebase-admin";
import { VAPID_PUBLIC_KEY } from "./vapid-public";
import { normalizeLocale, translate, type I18nKey } from "./i18n";
import {
  DEFAULT_NOTIFICATION_PREFS,
  type MediaType,
  type NotificationCategory,
  type NotificationPrefs,
  type UserProfile,
} from "./types";

let vapidConfigured = false;

const ALLOWED_PUSH_HOST_PATTERNS = [
  /^fcm\.googleapis\.com$/i,
  /^updates\.push\.services\.mozilla\.com$/i,
  /^[a-z0-9-]+\.push\.apple\.com$/i,
  /^[a-z0-9-]+\.notify\.windows\.com$/i,
];

function isAllowedPushEndpoint(endpoint: string): boolean {
  try {
    const parsed = new URL(endpoint);
    if (parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    return ALLOWED_PUSH_HOST_PATTERNS.some((re) => re.test(parsed.hostname));
  } catch {
    return false;
  }
}

function ensureVapid(): boolean {
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!privateKey || !VAPID_PUBLIC_KEY) {
    return false;
  }
  if (!vapidConfigured) {
    webpush.setVapidDetails(
      "mailto:albertomtferreira@gmail.com",
      VAPID_PUBLIC_KEY,
      privateKey
    );
    vapidConfigured = true;
  }
  return true;
}

export function isCategoryEnabled(
  prefs: Partial<NotificationPrefs> | undefined,
  category: NotificationCategory
): boolean {
  const merged: NotificationPrefs = {
    ...DEFAULT_NOTIFICATION_PREFS,
    ...(prefs || {}),
  };
  switch (category) {
    case "episode":
      return merged.episodes;
    case "premiere":
      return merged.premieres;
    case "streaming":
      return merged.streaming;
    case "shared_list":
      return merged.sharedLists;
    case "friend_review":
      return merged.friendReviews;
    case "invite":
      return merged.invites;
    case "person_release":
      return merged.followedPeople ?? true;
    case "activity_interaction":
      return merged.activityInteractions ?? true;
    default:
      return true;
  }
}

export interface DispatchNotificationInput {
  recipientId: string;
  recipientProfile?: UserProfile;
  category: NotificationCategory;
  title: string;
  body: string;
  titleKey?: I18nKey;
  titleParams?: Record<string, string | number>;
  bodyKey?: I18nKey;
  bodyParams?: Record<string, string | number>;
  url: string;
  posterPath?: string;
  actorName?: string;
  tmdbId?: number;
  mediaType?: MediaType;
  skipCategoryCheck?: boolean;
}

export async function dispatchNotification(
  input: DispatchNotificationInput
): Promise<{ created: boolean; pushSent: number; pushFailed: number }> {
  const db = getAdminDb();

  let profile = input.recipientProfile;
  if (!profile) {
    const snap = await db.collection("users").doc(input.recipientId).get();
    if (!snap.exists) {
      return { created: false, pushSent: 0, pushFailed: 0 };
    }
    profile = snap.data() as UserProfile;
  }

  if (!input.skipCategoryCheck && !isCategoryEnabled(profile.notificationPrefs, input.category)) {
    return { created: false, pushSent: 0, pushFailed: 0 };
  }

  const recipientLocale = normalizeLocale(profile.language);
  const resolvedTitle = input.titleKey
    ? translate(recipientLocale, input.titleKey, input.titleParams)
    : input.title;
  const resolvedBody = input.bodyKey
    ? translate(recipientLocale, input.bodyKey, input.bodyParams)
    : input.body;

  const now = new Date().toISOString();
  const docData: Record<string, unknown> = {
    recipientId: input.recipientId,
    category: input.category,
    title: resolvedTitle.slice(0, 140),
    body: resolvedBody.slice(0, 400),
    url: input.url.slice(0, 300),
    posterPath: (input.posterPath || "").slice(0, 300),
    actorName: (input.actorName || "").slice(0, 80),
    read: false,
    createdAt: now,
  };
  if (input.titleKey) docData.titleKey = input.titleKey;
  if (input.titleParams) docData.titleParams = input.titleParams;
  if (input.bodyKey) docData.bodyKey = input.bodyKey;
  if (input.bodyParams) docData.bodyParams = input.bodyParams;
  if (typeof input.tmdbId === "number") docData.tmdbId = input.tmdbId;
  if (input.mediaType) docData.mediaType = input.mediaType;

  const ref = await db.collection("notifications").add(docData);

  const pushAllowed =
    input.skipCategoryCheck ||
    (profile.notificationPrefs?.pushEnabled ?? DEFAULT_NOTIFICATION_PREFS.pushEnabled);

  let pushSent = 0;
  let pushFailed = 0;

  if (pushAllowed && ensureVapid()) {
    const subsSnap = await db
      .collection("pushSubscriptions")
      .where("ownerId", "==", input.recipientId)
      .get();

    const payload = JSON.stringify({
      id: ref.id,
      title: resolvedTitle.slice(0, 140),
      body: resolvedBody.slice(0, 240),
      url: input.url,
      icon: "/icon.svg",
      badge: "/icon.svg",
      tag: `${input.category}-${input.tmdbId || ref.id}`,
    });

    await Promise.all(
      subsSnap.docs.map(async (subDoc) => {
        const sub = subDoc.data() as {
          endpoint?: string;
          keys?: { p256dh?: string; auth?: string };
        };
        if (
          !sub.endpoint ||
          !sub.keys?.p256dh ||
          !sub.keys?.auth ||
          !isAllowedPushEndpoint(sub.endpoint)
        ) {
          return;
        }
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth },
            },
            payload,
            { TTL: 60 * 60 * 12 }
          );
          pushSent += 1;
        } catch (err: unknown) {
          pushFailed += 1;
          const statusCode =
            typeof err === "object" && err !== null && "statusCode" in err
              ? Number((err as { statusCode?: number }).statusCode)
              : 0;
          if (statusCode === 404 || statusCode === 410) {
            await subDoc.ref.delete().catch(() => {});
          }
        }
      })
    );
  }

  return { created: true, pushSent, pushFailed };
}
