import { NextResponse } from "next/server";
import { AuthError, getAdminDb, verifyRequestAuth } from "@/lib/firebase-admin";
import { dispatchNotification } from "@/lib/notifications-server";
import type { MediaEntry, MediaType, SharedList, UserProfile } from "@/lib/types";

type EmitPayload =
  | {
      type: "friend_review";
      tmdbId: number;
      mediaType: MediaType;
      title: string;
      posterPath?: string;
      rating?: number | null;
      hasNote?: boolean;
    }
  | {
      type: "shared_list_added_item";
      listId: string;
      tmdbId: number;
      mediaType: MediaType;
      title: string;
      posterPath?: string;
    }
  | {
      type: "shared_list_created";
      listId: string;
    };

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
      const title = (body.title || "").trim().slice(0, 200);
      if (!Number.isFinite(tmdbId) || (mediaType !== "movie" && mediaType !== "tv") || !title) {
        return NextResponse.json({ error: "Invalid review notification payload" }, { status: 400 });
      }

      // Spoiler-safe: notify only circle members who have ALREADY marked this title Watched (and not muted)
      const matchingEntries = await db
        .collection("entries")
        .where("tmdbId", "==", tmdbId)
        .where("mediaType", "==", mediaType)
        .where("status", "==", "watched")
        .get();

      const ratingPart =
        typeof body.rating === "number" && body.rating > 0
          ? `rated it ${body.rating.toFixed(1)}/10`
          : "";
      const notePart = body.hasNote ? "posted a review" : "";
      const verb =
        ratingPart && notePart
          ? `${ratingPart} and ${notePart}`
          : ratingPart || notePart || "updated their log";

      let notified = 0;
      await Promise.all(
        matchingEntries.docs.map(async (docSnap) => {
          const entry = docSnap.data() as MediaEntry;
          if (entry.ownerId === actor.uid || entry.muted) return;
          const res = await dispatchNotification({
            recipientId: entry.ownerId,
            category: "friend_review",
            title: `${actor.displayName} on ${title}`,
            body: `${actor.displayName} ${verb} for ${title}.`,
            url: `/title/${mediaType}/${tmdbId}`,
            posterPath: body.posterPath || entry.posterPath || "",
            actorName: actor.displayName,
            tmdbId,
            mediaType,
          });
          if (res.created) notified += 1;
        })
      );

      return NextResponse.json({ notified });
    }

    if (body.type === "shared_list_added_item" && body.listId) {
      const listSnap = await db.collection("sharedLists").doc(body.listId).get();
      if (!listSnap.exists) {
        return NextResponse.json({ error: "Shared list not found" }, { status: 404 });
      }
      const list = listSnap.data() as SharedList;
      if (!list.memberIds.includes(actor.uid)) {
        return NextResponse.json({ error: "Not a member of this shared list" }, { status: 403 });
      }
      const title = (body.title || "").trim().slice(0, 200);
      const tmdbId = Number(body.tmdbId);
      const mediaType = body.mediaType;
      if (!title || !Number.isFinite(tmdbId) || (mediaType !== "movie" && mediaType !== "tv")) {
        return NextResponse.json({ error: "Invalid shared list item payload" }, { status: 400 });
      }

      let notified = 0;
      await Promise.all(
        list.memberIds
          .filter((uid) => uid !== actor.uid)
          .map(async (uid) => {
            const res = await dispatchNotification({
              recipientId: uid,
              category: "shared_list",
              title: `Added to ${list.name}`,
              body: `${actor.displayName} added "${title}" to ${list.name}.`,
              url: `/lists/${listSnap.id}`,
              posterPath: body.posterPath || "",
              actorName: actor.displayName,
              tmdbId,
              mediaType,
            });
            if (res.created) notified += 1;
          })
      );
      return NextResponse.json({ notified });
    }

    if (body.type === "shared_list_created" && body.listId) {
      const listSnap = await db.collection("sharedLists").doc(body.listId).get();
      if (!listSnap.exists) {
        return NextResponse.json({ error: "Shared list not found" }, { status: 404 });
      }
      const list = listSnap.data() as SharedList;
      if (list.ownerId !== actor.uid) {
        return NextResponse.json({ error: "Only the list creator can notify on creation" }, { status: 403 });
      }

      let notified = 0;
      await Promise.all(
        list.memberIds
          .filter((uid) => uid !== actor.uid)
          .map(async (uid) => {
            const res = await dispatchNotification({
              recipientId: uid,
              category: "shared_list",
              title: `New shared list: ${list.name}`,
              body: `${actor.displayName} invited you to the collaborative list "${list.name}".`,
              url: `/lists/${listSnap.id}`,
              actorName: actor.displayName,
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
    return NextResponse.json({ error: "Failed to emit notification" }, { status: 500 });
  }
}
