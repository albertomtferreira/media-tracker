import { NextResponse } from "next/server";
import { AuthError, getAdminDb, verifyRequestAuth } from "@/lib/firebase-admin";
import { getEffectiveNickname } from "@/lib/tracking";
import type { ActivityAction, Circle, MediaType, UserProfile } from "@/lib/types";

const VALID_ACTIONS = new Set<ActivityAction>([
  "started",
  "watched",
  "caught_up",
  "rated",
  "reviewed",
  "added_to_watchlist",
  "added_to_shared_list",
]);

const DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function canPublishToCircle(profile: UserProfile, circleId: string): boolean {
  const privacy = profile.activityPrivacy;
  if (!privacy) return true;
  if (!privacy.publishByDefault) return false;
  if (Array.isArray(privacy.disabledCircleIds) && privacy.disabledCircleIds.includes(circleId)) {
    return false;
  }
  return true;
}

export async function POST(request: Request) {
  try {
    const decoded = await verifyRequestAuth(request);
    const body = (await request.json().catch(() => ({}))) as {
      action?: ActivityAction;
      tmdbId?: number;
      mediaType?: MediaType;
      title?: string;
      posterPath?: string | null;
      rating?: number | null;
      episodeLabel?: string;
      listName?: string;
      circleId?: string;
    };

    const action = body.action;
    const tmdbId = Number(body.tmdbId);
    const mediaType = body.mediaType;
    const title = (body.title || "").trim().slice(0, 200);

    if (
      !action ||
      !VALID_ACTIONS.has(action) ||
      !Number.isInteger(tmdbId) ||
      tmdbId <= 0 ||
      tmdbId > 999999999 ||
      (mediaType !== "movie" && mediaType !== "tv") ||
      !title
    ) {
      return NextResponse.json({ error: "Invalid activity payload." }, { status: 400 });
    }

    const hasListName = typeof body.listName === "string" && body.listName.trim().length > 0;
    const requestedCircleId = typeof body.circleId === "string" ? body.circleId.trim() : "";

    if ((action === "added_to_shared_list" || hasListName) && !requestedCircleId) {
      return NextResponse.json(
        { error: "circleId is required for shared-list activity." },
        { status: 400 }
      );
    }

    if (requestedCircleId && !DOC_ID_RE.test(requestedCircleId)) {
      return NextResponse.json({ error: "Invalid circleId." }, { status: 400 });
    }

    const db = getAdminDb();
    const userSnap = await db.collection("users").doc(decoded.uid).get();
    if (!userSnap.exists) {
      return NextResponse.json({ error: "Not a registered member." }, { status: 403 });
    }
    const profile = userSnap.data() as UserProfile;

    let targetCircleIds: string[] = [];

    if (requestedCircleId) {
      const circleSnap = await db.collection("circles").doc(requestedCircleId).get();
      if (!circleSnap.exists) {
        return NextResponse.json({ error: "Circle not found." }, { status: 404 });
      }
      const circle = circleSnap.data() as Omit<Circle, "id">;
      if (!circle.memberIds.includes(decoded.uid)) {
        return NextResponse.json(
          { error: "Not a member of the specified circle." },
          { status: 403 }
        );
      }
      targetCircleIds = [requestedCircleId];
    } else {
      const circlesSnap = await db
        .collection("circles")
        .where("memberIds", "array-contains", decoded.uid)
        .get();
      targetCircleIds = circlesSnap.docs.map((d) => d.id);
    }

    // Respect user's global + per-circle activity opt-in / opt-out preferences
    const allowedCircleIds = targetCircleIds.filter((cId) =>
      canPublishToCircle(profile, cId)
    );

    if (allowedCircleIds.length === 0) {
      return NextResponse.json({ ok: true, postedTo: 0, suppressed: true });
    }

    const now = new Date().toISOString();
    const baseEvent: Record<string, unknown> = {
      actorId: profile.uid,
      actorName: getEffectiveNickname(profile),
      actorPhotoURL: profile.photoURL || "",
      action,
      tmdbId,
      mediaType,
      title,
      posterPath: typeof body.posterPath === "string" ? body.posterPath.slice(0, 300) : "",
      reactions: {},
      reactionNames: {},
      commentsCount: 0,
      createdAt: now,
    };

    if (
      typeof body.rating === "number" &&
      Number.isFinite(body.rating) &&
      body.rating >= 0.5 &&
      body.rating <= 10 &&
      body.rating * 2 === Math.trunc(body.rating * 2)
    ) {
      baseEvent.rating = body.rating;
    }
    if (typeof body.episodeLabel === "string" && body.episodeLabel.trim()) {
      baseEvent.episodeLabel = body.episodeLabel.trim().slice(0, 40);
    }
    if (typeof body.listName === "string" && body.listName.trim()) {
      baseEvent.listName = body.listName.trim().slice(0, 100);
    }

    const targets = allowedCircleIds.slice(0, 50);
    const batch = db.batch();
    for (const cId of targets) {
      const ref = db.collection("circles").doc(cId).collection("activity").doc();
      batch.set(ref, {
        ...baseEvent,
        circleId: cId,
      });
    }
    await batch.commit();

    return NextResponse.json({ ok: true, postedTo: targets.length });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST /api/circle/activity error:", err);
    return NextResponse.json(
      { error: "Failed to log circle activity." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const decoded = await verifyRequestAuth(request);
    const { searchParams } = new URL(request.url);
    const circleId = (searchParams.get("circleId") || "").trim();
    const activityId = (searchParams.get("activityId") || "").trim();
    const clearMine = searchParams.get("clearMine") === "true";

    if (!circleId || !DOC_ID_RE.test(circleId)) {
      return NextResponse.json({ error: "Valid circleId is required." }, { status: 400 });
    }

    const db = getAdminDb();
    const circleSnap = await db.collection("circles").doc(circleId).get();
    if (!circleSnap.exists) {
      return NextResponse.json({ error: "Circle not found." }, { status: 404 });
    }
    const circle = circleSnap.data() as Omit<Circle, "id">;
    if (!circle.memberIds.includes(decoded.uid)) {
      return NextResponse.json(
        { error: "Not a member of this circle." },
        { status: 403 }
      );
    }

    if (clearMine) {
      const mineSnap = await db
        .collection("circles")
        .doc(circleId)
        .collection("activity")
        .where("actorId", "==", decoded.uid)
        .limit(100)
        .get();

      for (let i = 0; i < mineSnap.docs.length; i += 10) {
        await Promise.all(
          mineSnap.docs.slice(i, i + 10).map((actDoc) => db.recursiveDelete(actDoc.ref))
        );
      }

      return NextResponse.json({
        deletedCount: mineSnap.size,
        hasMore: mineSnap.size === 100,
      });
    }

    if (!activityId || !DOC_ID_RE.test(activityId)) {
      return NextResponse.json({ error: "Valid activityId is required." }, { status: 400 });
    }

    const actRef = db
      .collection("circles")
      .doc(circleId)
      .collection("activity")
      .doc(activityId);
    const actSnap = await actRef.get();
    if (!actSnap.exists) {
      return NextResponse.json({ error: "Activity item not found." }, { status: 404 });
    }

    const actData = actSnap.data() as { actorId?: string };
    const isAdmin =
      circle.ownerId === decoded.uid ||
      (Array.isArray(circle.adminIds) && circle.adminIds.includes(decoded.uid));
    if (actData.actorId !== decoded.uid && !isAdmin) {
      return NextResponse.json(
        { error: "Only the author or a circle admin can delete this activity item." },
        { status: 403 }
      );
    }

    await db.recursiveDelete(actRef);
    return NextResponse.json({ deleted: true, activityId });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("DELETE /api/circle/activity error:", err);
    return NextResponse.json(
      { error: "Failed to delete circle activity." },
      { status: 500 }
    );
  }
}
