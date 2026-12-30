import { NextResponse } from "next/server";
import { AuthError, getAdminDb, verifyRequestAuth } from "@/lib/firebase-admin";
import { entryDocId, todayIsoDate } from "@/lib/tracking";
import { dispatchNotification } from "@/lib/notifications-server";
import type { MediaType, SharedList, UserProfile } from "@/lib/types";

export async function POST(
  request: Request,
  context: { params: Promise<{ listId: string }> }
) {
  try {
    const decoded = await verifyRequestAuth(request);
    const { listId } = await context.params;
    const body = (await request.json().catch(() => ({}))) as {
      tmdbId?: number;
      mediaType?: MediaType;
      title?: string;
      posterPath?: string;
      backdropPath?: string;
      releaseYear?: string;
      tmdbRating?: number;
      memberIds?: string[];
    };

    const tmdbId = Number(body.tmdbId);
    const mediaType = body.mediaType;
    const title = (body.title || "").trim().slice(0, 200);

    if (!Number.isFinite(tmdbId) || (mediaType !== "movie" && mediaType !== "tv") || !title) {
      return NextResponse.json({ error: "Invalid media payload" }, { status: 400 });
    }

    const db = getAdminDb();
    const listSnap = await db.collection("sharedLists").doc(listId).get();
    if (!listSnap.exists) {
      return NextResponse.json({ error: "Shared list not found" }, { status: 404 });
    }

    const list = listSnap.data() as SharedList;
    if (!list.memberIds.includes(decoded.uid)) {
      return NextResponse.json({ error: "Not a member of this shared list" }, { status: 403 });
    }

    const requestedIds = Array.isArray(body.memberIds) && body.memberIds.length > 0
      ? body.memberIds
      : [decoded.uid];

    const validTargets = Array.from(
      new Set(requestedIds.filter((uid) => list.memberIds.includes(uid)))
    );

    if (validTargets.length === 0) {
      return NextResponse.json({ error: "No valid list members selected" }, { status: 400 });
    }

    const now = new Date().toISOString();
    const watchedAt = todayIsoDate();

    const userSnaps = await Promise.all(
      validTargets.map((uid) => db.collection("users").doc(uid).get())
    );
    const usersById = new Map<string, UserProfile>();
    for (const snap of userSnaps) {
      if (snap.exists) {
        usersById.set(snap.id, snap.data() as UserProfile);
      }
    }

    const batch = db.batch();
    for (const targetUid of validTargets) {
      const profile = usersById.get(targetUid);
      if (!profile) continue;

      const docId = entryDocId(targetUid, mediaType, tmdbId);
      const entryRef = db.collection("entries").doc(docId);
      const existing = await entryRef.get();

      if (existing.exists) {
        batch.update(entryRef, {
          status: "watched",
          watchedAt,
          updatedAt: now,
        });
      } else {
        batch.set(entryRef, {
          ownerId: targetUid,
          ownerName: profile.displayName,
          ownerPhotoURL: profile.photoURL || "",
          tmdbId,
          mediaType,
          title,
          posterPath: body.posterPath || "",
          backdropPath: body.backdropPath || "",
          releaseYear: body.releaseYear || "",
          tmdbRating: typeof body.tmdbRating === "number" ? body.tmdbRating : 0,
          status: "watched",
          watchedAt,
          createdAt: now,
          updatedAt: now,
        });
      }

      const actRef = db.collection("activity").doc();
      batch.set(actRef, {
        actorId: targetUid,
        actorName: profile.displayName,
        actorPhotoURL: profile.photoURL || "",
        action: "watched",
        tmdbId,
        mediaType,
        title,
        posterPath: body.posterPath || "",
        listName: list.name,
        createdAt: now,
      });
    }

    await batch.commit();

    const callerProfile =
      usersById.get(decoded.uid) ||
      ((await db.collection("users").doc(decoded.uid).get()).data() as UserProfile | undefined);
    const callerName = callerProfile?.displayName || "A circle member";

    await Promise.all(
      validTargets
        .filter((uid) => uid !== decoded.uid)
        .map((uid) =>
          dispatchNotification({
            recipientId: uid,
            recipientProfile: usersById.get(uid),
            category: "shared_list",
            title: `Watched together: ${title}`,
            body: `${callerName} marked "${title}" as watched for you from "${list.name}".`,
            url: `/title/${mediaType}/${tmdbId}`,
            posterPath: body.posterPath || "",
            actorName: callerName,
            tmdbId,
            mediaType,
          })
        )
    );

    return NextResponse.json({ updatedCount: validTargets.length, targetMemberIds: validTargets });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("shared-lists mark-watched error:", err);
    return NextResponse.json(
      { error: "Failed to mark watched for list members" },
      { status: 500 }
    );
  }
}
