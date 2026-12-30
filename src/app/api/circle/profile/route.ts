import { NextResponse } from "next/server";
import { AuthError, getAdminDb, verifyRequestAuth } from "@/lib/firebase-admin";
import type { NotificationPrefs, UserProfile } from "@/lib/types";

function sanitizeNotificationPrefs(raw: unknown): NotificationPrefs | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const keys: (keyof NotificationPrefs)[] = [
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
  for (const k of keys) {
    if (typeof obj[k] !== "boolean") return null;
    result[k] = obj[k] as boolean;
  }
  return result;
}

export async function PATCH(request: Request) {
  try {
    const decoded = await verifyRequestAuth(request);
    const body = (await request.json().catch(() => ({}))) as {
      displayName?: string;
      region?: string;
      streamingServiceIds?: number[];
      notificationPrefs?: NotificationPrefs;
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
    let nextRegion: string | undefined;

    if (typeof body.displayName === "string") {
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

    const ops: Array<(b: FirebaseFirestore.WriteBatch) => void> = [
      (b) => b.update(userRef, userUpdates),
    ];

    // Keep embedded memberProfiles in sync across all circles the user belongs to
    if (nextDisplayName !== undefined || nextRegion !== undefined) {
      const circlesSnap = await db
        .collection("circles")
        .where("memberIds", "array-contains", decoded.uid)
        .get();

      for (const circleDoc of circlesSnap.docs) {
        const circleUpdates: Record<string, unknown> = { updatedAt: now };
        if (nextDisplayName !== undefined) {
          circleUpdates[`memberProfiles.${decoded.uid}.displayName`] = nextDisplayName;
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
