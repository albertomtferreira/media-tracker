import { NextResponse } from "next/server";
import { AuthError, getAdminDb, verifyRequestAuth } from "@/lib/firebase-admin";
import { getEffectiveNickname } from "@/lib/tracking";
import type { Circle, MediaEntry, MemberSpotlightPayload } from "@/lib/types";

const DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function sanitizePublicEntry(id: string, data: Omit<MediaEntry, "id">, ownerName: string): MediaEntry {
  return {
    id,
    ownerId: data.ownerId,
    ownerName,
    ownerPhotoURL: data.ownerPhotoURL || "",
    tmdbId: data.tmdbId,
    mediaType: data.mediaType,
    title: data.title,
    posterPath: data.posterPath || "",
    backdropPath: data.backdropPath || "",
    releaseYear: data.releaseYear || "",
    genres: data.genres || [],
    tmdbRating: data.tmdbRating || 0,
    status: data.status,
    rating: data.rating ?? null,
    publicNote: data.publicNote || "",
    isSpoiler: Boolean(data.isSpoiler),
    watchedAt: data.watchedAt || "",
    watchedEpisodes: data.watchedEpisodes || [],
    airedEpisodesCount: data.airedEpisodesCount || 0,
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
  };
}

export async function GET(
  request: Request,
  context: { params: Promise<{ circleId: string; memberUid: string }> }
) {
  try {
    const decoded = await verifyRequestAuth(request);
    const { circleId, memberUid } = await context.params;
    if (
      !circleId ||
      !DOC_ID_RE.test(circleId) ||
      !memberUid ||
      !DOC_ID_RE.test(memberUid)
    ) {
      return NextResponse.json({ error: "Invalid parameters." }, { status: 400 });
    }

    const db = getAdminDb();
    const circleSnap = await db.collection("circles").doc(circleId).get();
    if (!circleSnap.exists) {
      return NextResponse.json({ error: "Circle not found." }, { status: 404 });
    }
    const circle = circleSnap.data() as Omit<Circle, "id">;

    // Strict circle isolation: BOTH caller and target must belong to this circle
    if (!circle.memberIds.includes(decoded.uid) || !circle.memberIds.includes(memberUid)) {
      return NextResponse.json(
        { error: "Access denied outside this circle." },
        { status: 403 }
      );
    }

    const memberProfile = circle.memberProfiles?.[memberUid];
    const memberName = getEffectiveNickname(memberProfile, "Member");

    const [theirSnap, mySnap] = await Promise.all([
      db.collection("entries").where("ownerId", "==", memberUid).get(),
      memberUid === decoded.uid
        ? Promise.resolve(null)
        : db.collection("entries").where("ownerId", "==", decoded.uid).get(),
    ]);

    const theirEntries: MediaEntry[] = theirSnap.docs.map((d) =>
      sanitizePublicEntry(d.id, d.data() as Omit<MediaEntry, "id">, memberName)
    );
    const myEntries: MediaEntry[] = mySnap
      ? mySnap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<MediaEntry, "id">),
        }))
      : theirEntries;

    const currentlyWatching = theirEntries
      .filter((e) => e.status === "watching")
      .sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""))
      .slice(0, 12);

    const recentRatedReviews = theirEntries
      .filter(
        (e) =>
          (typeof e.rating === "number" && e.rating > 0) ||
          Boolean(e.publicNote && e.publicNote.trim().length > 0)
      )
      .sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""))
      .slice(0, 12);

    // Watchlist overlaps with caller (only titles BOTH want to watch)
    const myWantKeys = new Set<string>();
    const mySeenByKey = new Map<string, MediaEntry>();
    const myGenres = new Set<string>();
    for (const e of myEntries) {
      if (e.status === "want_to_watch") {
        myWantKeys.add(`${e.mediaType}_${e.tmdbId}`);
      }
      if (e.status === "watched" || e.status === "caught_up" || e.status === "watching") {
        mySeenByKey.set(`${e.mediaType}_${e.tmdbId}`, e);
        for (const g of e.genres || []) myGenres.add(g);
      }
    }

    const watchlistOverlaps =
      memberUid === decoded.uid
        ? []
        : theirEntries
            .filter(
              (e) =>
                e.status === "want_to_watch" &&
                myWantKeys.has(`${e.mediaType}_${e.tmdbId}`)
            )
            .sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""))
            .slice(0, 12)
            .map((e) => ({
              tmdbId: e.tmdbId,
              mediaType: e.mediaType,
              title: e.title,
              posterPath: e.posterPath || "",
              releaseYear: e.releaseYear || "",
            }));

    // Taste Match calculation
    let matchPercent: number | null = null;
    let overlapCount = 0;
    if (memberUid !== decoded.uid) {
      let ratedOverlap = 0;
      let similaritySum = 0;
      const theirGenres = new Set<string>();
      for (const e of theirEntries) {
        if (e.status !== "watched" && e.status !== "caught_up" && e.status !== "watching") {
          continue;
        }
        for (const g of e.genres || []) theirGenres.add(g);
        const mine = mySeenByKey.get(`${e.mediaType}_${e.tmdbId}`);
        if (!mine) continue;
        overlapCount += 1;
        if (
          typeof mine.rating === "number" &&
          mine.rating > 0 &&
          typeof e.rating === "number" &&
          e.rating > 0
        ) {
          ratedOverlap += 1;
          similaritySum += Math.max(0, 1 - Math.abs(mine.rating - e.rating) / 9);
        }
      }
      if (ratedOverlap >= 2) {
        matchPercent = Math.round((similaritySum / ratedOverlap) * 100);
      } else if (myGenres.size > 0 && theirGenres.size > 0) {
        let intersection = 0;
        for (const g of myGenres) {
          if (theirGenres.has(g)) intersection += 1;
        }
        const union = new Set([...myGenres, ...theirGenres]).size;
        const genreScore = union > 0 ? intersection / union : 0;
        const ratingScore = ratedOverlap === 1 ? similaritySum : genreScore;
        matchPercent = Math.round((ratingScore * 0.6 + genreScore * 0.4) * 100);
      }
    }

    const payload: MemberSpotlightPayload = {
      uid: memberUid,
      name: memberName,
      photoURL: memberProfile?.photoURL || "",
      role: memberProfile?.role || (memberUid === circle.ownerId ? "admin" : "member"),
      region: memberProfile?.region || "GB",
      joinedAt: memberProfile?.joinedAt || "",
      matchPercent,
      overlapCount,
      currentlyWatching,
      recentRatedReviews,
      watchlistOverlaps,
    };

    return NextResponse.json(payload);
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("GET /api/circles/[circleId]/members/[memberUid] error:", err);
    return NextResponse.json({ error: "Failed to load member profile." }, { status: 500 });
  }
}
