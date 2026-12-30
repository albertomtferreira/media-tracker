import { NextResponse } from "next/server";
import { AuthError, getAdminDb, verifyRequestAuth } from "@/lib/firebase-admin";
import { entryDocId, getEffectiveNickname } from "@/lib/tracking";
import type { Circle, MediaEntry, MediaType } from "@/lib/types";

export async function GET(
  request: Request,
  context: { params: Promise<{ circleId: string; type: string; id: string }> }
) {
  try {
    const decoded = await verifyRequestAuth(request);
    const { circleId, type, id } = await context.params;

    const mediaType = type as MediaType;
    const tmdbId = Number(id);
    if (
      !circleId ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(circleId) ||
      (mediaType !== "movie" && mediaType !== "tv") ||
      !Number.isInteger(tmdbId) ||
      tmdbId <= 0 ||
      tmdbId > 999999999
    ) {
      return NextResponse.json({ error: "Invalid parameters." }, { status: 400 });
    }

    const db = getAdminDb();
    const circleSnap = await db.collection("circles").doc(circleId).get();
    if (!circleSnap.exists) {
      return NextResponse.json({ error: "Circle not found." }, { status: 404 });
    }

    const circle = circleSnap.data() as Omit<Circle, "id">;
    if (!circle.memberIds.includes(decoded.uid)) {
      return NextResponse.json(
        { error: "You are not a member of this circle." },
        { status: 403 }
      );
    }

    const otherMemberIds = circle.memberIds.filter((uid) => uid !== decoded.uid);
    if (otherMemberIds.length === 0) {
      return NextResponse.json({
        circleId,
        circleName: circle.name,
        entries: [],
      });
    }

    // Direct point lookups on deterministic entry IDs (zero composite index dependency)
    const refs = otherMemberIds.map((uid) =>
      db.collection("entries").doc(entryDocId(uid, mediaType, tmdbId))
    );
    const snaps = await db.getAll(...refs);

    const entries: MediaEntry[] = [];
    for (const docSnap of snaps) {
      if (!docSnap.exists) continue;
      const data = docSnap.data() as Omit<MediaEntry, "id">;
      const memberProfile = circle.memberProfiles?.[data.ownerId];
      entries.push({
        id: docSnap.id,
        ownerId: data.ownerId,
        ownerName: getEffectiveNickname(memberProfile, data.ownerName),
        ownerPhotoURL: memberProfile?.photoURL || "",
        tmdbId: data.tmdbId,
        mediaType: data.mediaType,
        title: data.title,
        status: data.status,
        rating: data.rating ?? null,
        publicNote: data.publicNote || "",
        isSpoiler: Boolean(data.isSpoiler),
        watchedAt: data.watchedAt || "",
        watchedEpisodes: data.watchedEpisodes || [],
        airedEpisodesCount: data.airedEpisodesCount || 0,
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
      });
    }

    entries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    return NextResponse.json({
      circleId,
      circleName: circle.name,
      entries,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("GET /api/circles/[circleId]/title error:", err);
    return NextResponse.json(
      { error: "Failed to load circle entries for title." },
      { status: 500 }
    );
  }
}
