import { NextResponse } from "next/server";
import { AuthError, getAdminDb, verifyRequestAuth } from "@/lib/firebase-admin";
import { PREFERRED_LANGUAGES, TASTE_GENRES } from "@/lib/tracking";
import type {
  ActivityPrivacyPrefs,
  MediaFormatFocus,
  MediaPreferences,
  NotificationPrefs,
  UserProfile,
} from "@/lib/types";

const VALID_GENRE_KEYS = new Set(TASTE_GENRES.map((g) => g.key));
const VALID_LANG_CODES = new Set(PREFERRED_LANGUAGES.map((l) => l.code));
const VALID_MIN_RATINGS = new Set([0, 6.5, 7, 7.5]);

function sanitizeNotificationPrefs(raw: unknown): NotificationPrefs | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const requiredKeys: (keyof NotificationPrefs)[] = [
    "pushEnabled",
    "episodes",
    "premieres",
    "streaming",
    "sharedLists",
    "friendReviews",
    "invites",
    "followedPeople",
  ];
  const result = {} as NotificationPrefs;
  for (const k of requiredKeys) {
    if (typeof obj[k] !== "boolean") return null;
    result[k] = obj[k] as boolean;
  }
  result.activityInteractions =
    typeof obj.activityInteractions === "boolean" ? obj.activityInteractions : true;
  return result;
}

function sanitizeMediaPrefs(raw: unknown): MediaPreferences | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;

  const favRaw = Array.isArray(obj.favoriteGenres) ? obj.favoriteGenres : [];
  const dislikedRaw = Array.isArray(obj.dislikedGenres) ? obj.dislikedGenres : [];
  const langsRaw = Array.isArray(obj.languages) ? obj.languages : [];

  const favoriteGenres = Array.from(
    new Set(
      favRaw.filter((g): g is string => typeof g === "string" && VALID_GENRE_KEYS.has(g))
    )
  ).slice(0, 15);
  const favSet = new Set(favoriteGenres);

  // Disliked genres can never overlap with favorite genres
  const dislikedGenres = Array.from(
    new Set(
      dislikedRaw.filter(
        (g): g is string =>
          typeof g === "string" && VALID_GENRE_KEYS.has(g) && !favSet.has(g)
      )
    )
  ).slice(0, 15);

  const formatFocus: MediaFormatFocus =
    obj.formatFocus === "movies" || obj.formatFocus === "tv" || obj.formatFocus === "both"
      ? obj.formatFocus
      : "both";

  const languages = Array.from(
    new Set(
      langsRaw.filter((l): l is string => typeof l === "string" && VALID_LANG_CODES.has(l))
    )
  ).slice(0, 12);

  const rawMin = Number(obj.minRating);
  const minRating = VALID_MIN_RATINGS.has(rawMin) ? rawMin : 0;

  return {
    favoriteGenres,
    dislikedGenres,
    formatFocus,
    languages,
    minRating,
  };
}

function sanitizeActivityPrivacy(raw: unknown): ActivityPrivacyPrefs | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.publishByDefault !== "boolean") return null;
  const rawDisabled = Array.isArray(obj.disabledCircleIds) ? obj.disabledCircleIds : [];
  const disabledCircleIds = Array.from(
    new Set(
      rawDisabled.filter(
        (id): id is string =>
          typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id)
      )
    )
  ).slice(0, 50);

  return {
    publishByDefault: obj.publishByDefault,
    disabledCircleIds,
  };
}

export async function PATCH(request: Request) {
  try {
    const decoded = await verifyRequestAuth(request);
    const body = (await request.json().catch(() => ({}))) as {
      nickname?: string;
      displayName?: string;
      region?: string;
      language?: string;
      streamingServiceIds?: number[];
      notificationPrefs?: NotificationPrefs;
      mediaPrefs?: MediaPreferences;
      activityPrivacy?: ActivityPrivacyPrefs;
      onboardingCompleted?: boolean;
      onboardingDismissed?: boolean;
    };

    const db = getAdminDb();
    const userRef = db.collection("users").doc(decoded.uid);
    const userSnap = await userRef.get();
    if (!userSnap.exists) {
      return NextResponse.json({ error: "User profile not found." }, { status: 404 });
    }

    const existing = userSnap.data() as UserProfile;
    const now = new Date().toISOString();
    const userUpdates: Record<string, unknown> = { updatedAt: now };

    let nextDisplayName: string | undefined;
    let nextNickname: string | undefined;
    let nextRegion: string | undefined;

    if (typeof body.nickname === "string") {
      const trimmed = body.nickname.trim().replace(/\s+/g, " ");
      if (trimmed.length < 2 || trimmed.length > 30) {
        return NextResponse.json(
          { error: "Nickname must be between 2 and 30 characters." },
          { status: 400 }
        );
      }
      userUpdates.nickname = trimmed;
      userUpdates.displayName = trimmed;
      nextNickname = trimmed;
      nextDisplayName = trimmed;
    } else if (typeof body.displayName === "string") {
      const trimmed = body.displayName.trim().slice(0, 80);
      if (trimmed.length > 0) {
        userUpdates.displayName = trimmed;
        nextDisplayName = trimmed;
      }
    }

    if (typeof body.region === "string") {
      const normalized = body.region.trim().toUpperCase();
      if (/^[A-Z]{2}$/.test(normalized)) {
        userUpdates.region = normalized;
        nextRegion = normalized;
      }
    }

    if (typeof body.language === "string") {
      const trimmedLang = body.language.trim();
      if (["en-GB", "pt-PT", "fr-FR", "es-ES"].includes(trimmedLang)) {
        userUpdates.language = trimmedLang;
      }
    }

    if (Array.isArray(body.streamingServiceIds)) {
      userUpdates.streamingServiceIds = Array.from(
        new Set(
          body.streamingServiceIds.filter(
            (n): n is number => typeof n === "number" && Number.isInteger(n) && n > 0
          )
        )
      ).slice(0, 40);
    }

    if (body.notificationPrefs !== undefined) {
      const sanitized = sanitizeNotificationPrefs(body.notificationPrefs);
      if (!sanitized) {
        return NextResponse.json(
          { error: "Invalid notification preferences." },
          { status: 400 }
        );
      }
      userUpdates.notificationPrefs = sanitized;
    }

    if (body.mediaPrefs !== undefined) {
      const sanitized = sanitizeMediaPrefs(body.mediaPrefs);
      if (!sanitized) {
        return NextResponse.json(
          { error: "Invalid media taste preferences." },
          { status: 400 }
        );
      }
      userUpdates.mediaPrefs = sanitized;
    }

    if (body.activityPrivacy !== undefined) {
      const sanitized = sanitizeActivityPrivacy(body.activityPrivacy);
      if (!sanitized) {
        return NextResponse.json(
          { error: "Invalid activity privacy settings." },
          { status: 400 }
        );
      }
      userUpdates.activityPrivacy = sanitized;
    }

    if (typeof body.onboardingCompleted === "boolean") {
      userUpdates.onboardingCompleted = body.onboardingCompleted;
    }

    if (typeof body.onboardingDismissed === "boolean") {
      userUpdates.onboardingDismissed = body.onboardingDismissed;
    }

    const ops: Array<(b: FirebaseFirestore.WriteBatch) => void> = [
      (b) => b.update(userRef, userUpdates),
    ];

    // Keep embedded memberProfiles in sync across all circles the user belongs to
    if (nextDisplayName !== undefined || nextNickname !== undefined || nextRegion !== undefined) {
      const circlesSnap = await db
        .collection("circles")
        .where("memberIds", "array-contains", decoded.uid)
        .get();

      for (const circleDoc of circlesSnap.docs) {
        const circleUpdates: Record<string, unknown> = { updatedAt: now };
        if (nextDisplayName !== undefined) {
          circleUpdates[`memberProfiles.${decoded.uid}.displayName`] = nextDisplayName;
        }
        if (nextNickname !== undefined) {
          circleUpdates[`memberProfiles.${decoded.uid}.nickname`] = nextNickname;
        }
        if (nextRegion !== undefined) {
          circleUpdates[`memberProfiles.${decoded.uid}.region`] = nextRegion;
        }
        ops.push((b) => b.update(circleDoc.ref, circleUpdates));
      }
    }

    for (let i = 0; i < ops.length; i += 400) {
      const batch = db.batch();
      for (const apply of ops.slice(i, i + 400)) {
        apply(batch);
      }
      await batch.commit();
    }

    const updatedProfile: UserProfile = {
      ...existing,
      ...(userUpdates as Partial<UserProfile>),
    };

    return NextResponse.json({ ok: true, profile: updatedProfile });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("PATCH /api/circle/profile error:", err);
    return NextResponse.json(
      { error: "Failed to update profile." },
      { status: 500 }
    );
  }
}
