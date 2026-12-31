import { NextResponse } from "next/server";
import { AuthError, getAdminDb, verifyRequestAuth } from "@/lib/firebase-admin";
import { entryDocId, todayIsoDate } from "@/lib/tracking";
import { dispatchNotification } from "@/lib/notifications-server";
import type { MediaType, SharedList, SharedListItem, UserProfile } from "@/lib/types";

export async function POST(
  request: Request,
  context: { params: Promise<{ listId: string }> }
) {
  try {
    const decoded = await verifyRequestAuth(request);
    const { listId } = await context.params;
    if (!listId || !/^[a-zA-Z0-9_-]{1,128}$/.test(listId)) {
      return NextResponse.json({ error: "Invalid listId" }, { status: 400 });
    }
    const body = (await request.json().catch(() => ({}))) as {
      tmdbId?: number;
      mediaType?: MediaType;
      memberIds?: string[];
    };

    const tmdbId = Number(body.tmdbId);
    const mediaType = body.mediaType;

    if (
      !Number.isInteger(tmdbId) ||
      tmdbId <= 0 ||
      tmdbId > 999999999 ||
      (mediaType !== "movie" && mediaType !== "tv")
    ) {
      return NextResponse.json({ error: "Invalid media payload" }, { status: 400 });
    }

    const db = getAdminDb();
    const listRef = db.collection("sharedLists").doc(listId);
    const itemRef = listRef.collection("items").doc(`${mediaType}_${tmdbId}`);
    const [listSnap, itemSnap] = await Promise.all([listRef.get(), itemRef.get()]);

    if (!listSnap.exists) {
      return NextResponse.json({ error: "Shared list not found" }, { status: 404 });
    }
    if (!itemSnap.exists) {
      return NextResponse.json(
        { error: "Title is not in this shared list" },
        { status: 404 }
      );
    }

    const list = listSnap.data() as SharedList;
    if (!list.memberIds.includes(decoded.uid)) {
      return NextResponse.json({ error: "Not a member of this shared list" }, { status: 403 });
    }

    if (!list.circleId || !/^[a-zA-Z0-9_-]{1,128}$/.test(list.circleId)) {
      return NextResponse.json(
        { error: "Shared list is missing a valid circle scope" },
        { status: 403 }
      );
    }

    const circleSnap = await db.collection("circles").doc(list.circleId).get();
    if (!circleSnap.exists) {
      return NextResponse.json({ error: "Parent circle not found" }, { status: 404 });
    }
    const circleMemberIds = (circleSnap.data()?.memberIds as string[]) || [];
    if (!circleMemberIds.includes(decoded.uid)) {
      return NextResponse.json(
        { error: "You are no longer a member of this list's circle" },
        { status: 403 }
      );
    }
    const allowedCircleMembers = new Set(circleMemberIds);

    // Source canonical title metadata from the stored shared-list item document
    const storedItem = itemSnap.data() as Omit<SharedListItem, "id">;
    const title = (storedItem.title || "").trim().slice(0, 200);
    const posterPath =
      typeof storedItem.posterPath === "string" ? storedItem.posterPath.slice(0, 300) : "";
    const releaseYear =
      typeof storedItem.releaseYear === "string" ? storedItem.releaseYear.slice(0, 10) : "";
    const rawRating = Number(storedItem.tmdbRating);
    const tmdbRating =
      Number.isFinite(rawRating) && rawRating >= 0 && rawRating <= 10 ? rawRating : 0;

    if (!title) {
      return NextResponse.json({ error: "Stored list item is missing title" }, { status: 400 });
    }

    const requestedIds = Array.isArray(body.memberIds) && body.memberIds.length > 0
      ? body.memberIds
      : [decoded.uid];

    const validTargets = Array.from(
      new Set(
        requestedIds.filter(
          (uid) =>
            typeof uid === "string" &&
            list.memberIds.includes(uid) &&
            allowedCircleMembers.has(uid)
        )
      )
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

    const appliedTargets = validTargets.filter((uid) => usersById.has(uid));

    const batch = db.batch();
    for (const targetUid of appliedTargets) {
      const profile = usersById.get(targetUid)!;

      const docId = entryDocId(targetUid, mediaType, tmdbId);
      const entryRef = db.collection("entries").doc(docId);
      const existing = await entryRef.get();
      const safePhoto =
        typeof profile.photoURL === "string" && /^https:\/\/.*$/.test(profile.photoURL)
          ? profile.photoURL.slice(0, 500)
          : "";

      if (existing.exists) {
        batch.update(entryRef, {
          status: "watched",
          watchedAt,
          updatedAt: now,
        });
      } else {
        batch.set(entryRef, {
          ownerId: targetUid,
          ownerName: profile.displayName.slice(0, 80),
          ownerPhotoURL: safePhoto,
          tmdbId,
          mediaType,
          title,
          posterPath,
          backdropPath: "",
          releaseYear,
          tmdbRating,
          status: "watched",
          watchedAt,
          createdAt: now,
          updatedAt: now,
        });
      }

      const privacy = profile.activityPrivacy;
      const canPublish =
        !privacy ||
        (privacy.publishByDefault &&
          !(
            Array.isArray(privacy.disabledCircleIds) &&
            privacy.disabledCircleIds.includes(list.circleId)
          ));

      if (canPublish) {
        const actRef = db
          .collection("circles")
          .doc(list.circleId)
          .collection("activity")
          .doc();
        batch.set(actRef, {
          circleId: list.circleId,
          actorId: targetUid,
          actorName: profile.displayName.slice(0, 80),
          actorPhotoURL: safePhoto,
          action: "watched",
          tmdbId,
          mediaType,
          title,
          posterPath,
          listName: list.name.slice(0, 100),
          reactions: {},
          reactionNames: {},
          commentsCount: 0,
          createdAt: now,
        });
      }
    }

    await batch.commit();

    const callerProfile =
      usersById.get(decoded.uid) ||
      ((await db.collection("users").doc(decoded.uid).get()).data() as UserProfile | undefined);
    const callerName = callerProfile?.displayName || "A circle member";

    await Promise.all(
      appliedTargets
        .filter((uid) => uid !== decoded.uid)
        .map((uid) =>
          dispatchNotification({
            recipientId: uid,
            recipientProfile: usersById.get(uid),
            category: "shared_list",
            title: `Watched together: ${title}`,
            body: `${callerName} marked "${title}" as watched for you from "${list.name}".`,
            titleKey: "notif.msg.watchedTogether.title",
            titleParams: { title },
            bodyKey: "notif.msg.watchedTogether.body",
            bodyParams: { actor: callerName, title, list: list.name },
            url: `/title/${mediaType}/${tmdbId}`,
            posterPath,
            actorName: callerName,
            tmdbId,
            mediaType,
          })
        )
    );

    return NextResponse.json({ updatedCount: appliedTargets.length, targetMemberIds: appliedTargets });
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
