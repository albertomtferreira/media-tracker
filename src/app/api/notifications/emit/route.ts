import { NextResponse } from "next/server";
import { AuthError, getAdminDb, verifyRequestAuth } from "@/lib/firebase-admin";
import { dispatchNotification } from "@/lib/notifications-server";
import { entryDocId, getEffectiveNickname } from "@/lib/tracking";
import type {
  MediaEntry,
  MediaType,
  SharedList,
  SharedListItem,
  UserProfile,
} from "@/lib/types";

type EmitPayload =
  | {
      type: "friend_review";
      tmdbId: number;
      mediaType: MediaType;
      title?: string;
      posterPath?: string;
      rating?: number | null;
      hasNote?: boolean;
    }
  | {
      type: "shared_list_added_item";
      listId: string;
      tmdbId: number;
      mediaType: MediaType;
      title?: string;
      posterPath?: string;
    }
  | {
      type: "shared_list_created";
      listId: string;
    };

function isValidTmdbId(val: number): boolean {
  return Number.isInteger(val) && val > 0 && val <= 999999999;
}

export async function POST(request: Request) {
  try {
    const decoded = await verifyRequestAuth(request);
    const db = getAdminDb();

    const actorSnap = await db.collection("users").doc(decoded.uid).get();
    if (!actorSnap.exists) {
      return NextResponse.json({ error: "Not a circle member" }, { status: 403 });
    }
    const actor = actorSnap.data() as UserProfile;
    const body = (await request.json().catch(() => ({}))) as Partial<EmitPayload>;

    if (body.type === "friend_review") {
      const tmdbId = Number(body.tmdbId);
      const mediaType = body.mediaType;
      if (!isValidTmdbId(tmdbId) || (mediaType !== "movie" && mediaType !== "tv")) {
        return NextResponse.json(
          { error: "Invalid review notification payload" },
          { status: 400 }
        );
      }

      // Verify the actor's own entry actually exists in Firestore and source canonical fields
      const actorEntrySnap = await db
        .collection("entries")
        .doc(entryDocId(actor.uid, mediaType, tmdbId))
        .get();
      if (!actorEntrySnap.exists) {
        return NextResponse.json({ error: "Review entry not found" }, { status: 404 });
      }
      const actorEntry = actorEntrySnap.data() as Omit<MediaEntry, "id">;
      const title = (actorEntry.title || "").trim().slice(0, 200);
      const posterPath =
        typeof actorEntry.posterPath === "string" ? actorEntry.posterPath.slice(0, 300) : "";
      const rating =
        typeof actorEntry.rating === "number" &&
        Number.isFinite(actorEntry.rating) &&
        actorEntry.rating >= 0.5 &&
        actorEntry.rating <= 10
          ? actorEntry.rating
          : null;
      const hasNote = Boolean(actorEntry.publicNote && actorEntry.publicNote.trim().length > 0);

      if (!title) {
        return NextResponse.json({ error: "Entry title is missing" }, { status: 400 });
      }

      // Circle-isolated & spoiler-safe: notify ONLY users who share at least one circle
      // with the actor AND have already marked this title Watched (and not muted).
      const actorCirclesSnap = await db
        .collection("circles")
        .where("memberIds", "array-contains", actor.uid)
        .get();
      const sharedCircleUids = new Set<string>();
      for (const cDoc of actorCirclesSnap.docs) {
        const memberIds = (cDoc.data().memberIds as string[]) || [];
        for (const uid of memberIds) {
          if (uid !== actor.uid) sharedCircleUids.add(uid);
        }
      }

      if (sharedCircleUids.size === 0) {
        return NextResponse.json({ notified: 0 });
      }

      const matchingEntries = await db
        .collection("entries")
        .where("tmdbId", "==", tmdbId)
        .where("mediaType", "==", mediaType)
        .where("status", "==", "watched")
        .get();

      const ratingPart = rating !== null ? `rated it ${rating.toFixed(1)}/10` : "";
      const notePart = hasNote ? "posted a review" : "";
      const verb =
        ratingPart && notePart
          ? `${ratingPart} and ${notePart}`
          : ratingPart || notePart || "updated their log";

      let notified = 0;
      await Promise.all(
        matchingEntries.docs.map(async (docSnap) => {
          const entry = docSnap.data() as MediaEntry;
          if (
            entry.ownerId === actor.uid ||
            entry.muted ||
            !sharedCircleUids.has(entry.ownerId)
          ) {
            return;
          }
          const safeEntryPoster =
            typeof entry.posterPath === "string" ? entry.posterPath.slice(0, 300) : "";
          const actorNick = getEffectiveNickname(actor);
          const bodyKey =
            rating !== null && hasNote
              ? ("notif.msg.friendReview.ratedAndReviewed" as const)
              : rating !== null
                ? ("notif.msg.friendReview.rated" as const)
                : hasNote
                  ? ("notif.msg.friendReview.reviewed" as const)
                  : ("notif.msg.friendReview.updated" as const);
          const bodyParams: Record<string, string | number> =
            rating !== null
              ? { actor: actorNick, rating: rating.toFixed(1), title }
              : { actor: actorNick, title };
          const res = await dispatchNotification({
            recipientId: entry.ownerId,
            category: "friend_review",
            title: `${actorNick} on ${title}`,
            body: `${actorNick} ${verb} for ${title}.`,
            titleKey: "notif.msg.friendReview.title",
            titleParams: { actor: actorNick, title },
            bodyKey,
            bodyParams,
            url: `/title/${mediaType}/${tmdbId}`,
            posterPath: posterPath || safeEntryPoster,
            actorName: actorNick,
            tmdbId,
            mediaType,
          });
          if (res.created) notified += 1;
        })
      );

      return NextResponse.json({ notified });
    }

    if (body.type === "shared_list_added_item" && typeof body.listId === "string" && body.listId) {
      const tmdbId = Number(body.tmdbId);
      const mediaType = body.mediaType;
      if (!isValidTmdbId(tmdbId) || (mediaType !== "movie" && mediaType !== "tv")) {
        return NextResponse.json(
          { error: "Invalid shared list item payload" },
          { status: 400 }
        );
      }

      const listRef = db.collection("sharedLists").doc(body.listId);
      const itemRef = listRef.collection("items").doc(`${mediaType}_${tmdbId}`);
      const [listSnap, itemSnap] = await Promise.all([listRef.get(), itemRef.get()]);

      if (!listSnap.exists) {
        return NextResponse.json({ error: "Shared list not found" }, { status: 404 });
      }
      if (!itemSnap.exists) {
        return NextResponse.json({ error: "Shared list item not found" }, { status: 404 });
      }

      const list = listSnap.data() as SharedList;
      if (!list.memberIds.includes(actor.uid)) {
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
      const circleMembers = (circleSnap.data()?.memberIds as string[]) || [];
      if (!circleMembers.includes(actor.uid)) {
        return NextResponse.json({ error: "Not a member of this list's circle" }, { status: 403 });
      }
      const circleMemberSet = new Set(circleMembers);

      const storedItem = itemSnap.data() as Omit<SharedListItem, "id">;
      const title = (storedItem.title || "").trim().slice(0, 200);
      const posterPath =
        typeof storedItem.posterPath === "string" ? storedItem.posterPath.slice(0, 300) : "";

      let notified = 0;
      const actorNick = getEffectiveNickname(actor);
      await Promise.all(
        list.memberIds
          .filter((uid) => uid !== actor.uid && circleMemberSet.has(uid))
          .map(async (uid) => {
            const res = await dispatchNotification({
              recipientId: uid,
              category: "shared_list",
              title: `Added to ${list.name}`,
              body: `${actorNick} added "${title}" to ${list.name}.`,
              titleKey: "notif.msg.listAdded.title",
              titleParams: { list: list.name },
              bodyKey: "notif.msg.listAdded.body",
              bodyParams: { actor: actorNick, title, list: list.name },
              url: `/lists/${listSnap.id}`,
              posterPath,
              actorName: actorNick,
              tmdbId,
              mediaType,
            });
            if (res.created) notified += 1;
          })
      );
      return NextResponse.json({ notified });
    }

    if (body.type === "shared_list_created" && typeof body.listId === "string" && body.listId) {
      const listSnap = await db.collection("sharedLists").doc(body.listId).get();
      if (!listSnap.exists) {
        return NextResponse.json({ error: "Shared list not found" }, { status: 404 });
      }
      const list = listSnap.data() as SharedList;
      if (list.ownerId !== actor.uid) {
        return NextResponse.json(
          { error: "Only the list creator can notify on creation" },
          { status: 403 }
        );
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
      const circleMembers = (circleSnap.data()?.memberIds as string[]) || [];
      if (!circleMembers.includes(actor.uid)) {
        return NextResponse.json({ error: "Not a member of this list's circle" }, { status: 403 });
      }
      const circleMemberSet = new Set(circleMembers);

      let notified = 0;
      const actorNick = getEffectiveNickname(actor);
      await Promise.all(
        list.memberIds
          .filter((uid) => uid !== actor.uid && circleMemberSet.has(uid))
          .map(async (uid) => {
            const res = await dispatchNotification({
              recipientId: uid,
              category: "shared_list",
              title: `New shared list: ${list.name}`,
              body: `${actorNick} invited you to the collaborative list "${list.name}".`,
              titleKey: "notif.msg.listCreated.title",
              titleParams: { list: list.name },
              bodyKey: "notif.msg.listCreated.body",
              bodyParams: { actor: actorNick, list: list.name },
              url: `/lists/${listSnap.id}`,
              actorName: actorNick,
            });
            if (res.created) notified += 1;
          })
      );
      return NextResponse.json({ notified });
    }

    return NextResponse.json({ error: "Unsupported notification event type" }, { status: 400 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("notifications/emit error:", err);
    void import("@/lib/analytics-server").then((m) => m.recordApiError("notifications_emit"));
    return NextResponse.json({ error: "Failed to emit notification" }, { status: 500 });
  }
}
