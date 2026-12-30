import { NextResponse } from "next/server";
import { AuthError, getAdminDb, verifyRequestAuth } from "@/lib/firebase-admin";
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

    if (targetCircleIds.length === 0) {
      return NextResponse.json({ ok: true, postedTo: 0 });
    }

    const now = new Date().toISOString();
    const baseEvent: Record<string, unknown> = {
      actorId: profile.uid,
      actorName: profile.displayName,
      actorPhotoURL: profile.photoURL || "",
      action,
      tmdbId,
      mediaType,
      title,
      posterPath: typeof body.posterPath === "string" ? body.posterPath.slice(0, 300) : "",
      createdAt: now,
    };

    if (typeof body.rating === "number" && body.rating >= 0.5 && body.rating <= 10) {
      baseEvent.rating = body.rating;
    }
    if (typeof body.episodeLabel === "string" && body.episodeLabel.trim()) {
      baseEvent.episodeLabel = body.episodeLabel.trim().slice(0, 40);
    }
    if (typeof body.listName === "string" && body.listName.trim()) {
      baseEvent.listName = body.listName.trim().slice(0, 100);
    }

    const batch = db.batch();
    for (const cId of targetCircleIds.slice(0, 50)) {
      const ref = db.collection("circles").doc(cId).collection("activity").doc();
      batch.set(ref, {
        ...baseEvent,
        circleId: cId,
      });
    }
    await batch.commit();

    return NextResponse.json({ ok: true, postedTo: targetCircleIds.length });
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
