import { NextResponse } from "next/server";
import { AuthError, getAdminDb, verifyRequestAuth } from "@/lib/firebase-admin";
import { getEffectiveNickname } from "@/lib/tracking";
import type {
  Circle,
  CircleHubMemberBadge,
  CircleHubPayload,
  CircleHubTopRatedItem,
  CircleHubWatchingItem,
  MediaEntry,
} from "@/lib/types";

const DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function computeMatchPercent(
  myEntries: MediaEntry[],
  theirEntries: MediaEntry[]
): { matchPercent: number | null; overlapCount: number } {
  const myByKey = new Map<string, MediaEntry>();
  const myGenres = new Set<string>();
  for (const e of myEntries) {
    if (e.status === "watched" || e.status === "caught_up" || e.status === "watching") {
      myByKey.set(`${e.mediaType}_${e.tmdbId}`, e);
      for (const g of e.genres || []) myGenres.add(g);
    }
  }

  let overlapCount = 0;
  let ratedOverlap = 0;
  let similaritySum = 0;
  const theirGenres = new Set<string>();

  for (const e of theirEntries) {
    if (e.status !== "watched" && e.status !== "caught_up" && e.status !== "watching") {
      continue;
    }
    for (const g of e.genres || []) theirGenres.add(g);
    const mine = myByKey.get(`${e.mediaType}_${e.tmdbId}`);
    if (!mine) continue;
    overlapCount += 1;
    if (
      typeof mine.rating === "number" &&
      mine.rating > 0 &&
      typeof e.rating === "number" &&
      e.rating > 0
    ) {
      ratedOverlap += 1;
      const diff = Math.abs(mine.rating - e.rating);
      similaritySum += Math.max(0, 1 - diff / 9);
    }
  }

  if (ratedOverlap >= 2) {
    return { matchPercent: Math.round((similaritySum / ratedOverlap) * 100), overlapCount };
  }
  if (myGenres.size > 0 && theirGenres.size > 0) {
    let intersection = 0;
    for (const g of myGenres) {
      if (theirGenres.has(g)) intersection += 1;
    }
    const union = new Set([...myGenres, ...theirGenres]).size;
    const genreScore = union > 0 ? intersection / union : 0;
    const ratingScore = ratedOverlap === 1 ? similaritySum : genreScore;
    return {
      matchPercent: Math.round((ratingScore * 0.6 + genreScore * 0.4) * 100),
      overlapCount,
    };
  }
  return { matchPercent: null, overlapCount };
}

export async function GET(
  request: Request,
  context: { params: Promise<{ circleId: string }> }
) {
  try {
    const decoded = await verifyRequestAuth(request);
    const { circleId } = await context.params;
    if (!circleId || !DOC_ID_RE.test(circleId)) {
      return NextResponse.json({ error: "Invalid circleId." }, { status: 400 });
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

    const memberIds = circle.memberIds.slice(0, 100);
    const entriesByUid = new Map<string, MediaEntry[]>();
    for (const uid of memberIds) {
      entriesByUid.set(uid, []);
    }

    // Fetch entries in Firestore `in` chunks of 30 — strictly scoped to circle members
    for (let i = 0; i < memberIds.length; i += 30) {
      const chunk = memberIds.slice(i, i + 30);
      const snap = await db.collection("entries").where("ownerId", "in", chunk).get();
      for (const docSnap of snap.docs) {
        const data = docSnap.data() as Omit<MediaEntry, "id">;
        const list = entriesByUid.get(data.ownerId);
        if (list) {
          list.push({ id: docSnap.id, ...data });
        }
      }
    }

    const watchingMap = new Map<string, CircleHubWatchingItem>();
    const topRatedAcc = new Map<
      string,
      {
        tmdbId: number;
        mediaType: MediaEntry["mediaType"];
        title: string;
        posterPath?: string;
        releaseYear?: string;
        sum: number;
        raters: { uid: string; name: string; rating: number }[];
        latestUpdatedAt: string;
      }
    >();

    for (const uid of memberIds) {
      const memberProfile = circle.memberProfiles?.[uid];
      const memberName = getEffectiveNickname(memberProfile, "Member");
      const memberPhoto = memberProfile?.photoURL || "";
      const list = entriesByUid.get(uid) || [];

      for (const entry of list) {
        const key = `${entry.mediaType}_${entry.tmdbId}`;
        if (entry.status === "watching") {
          const existing = watchingMap.get(key);
          if (existing) {
            if (!existing.watchers.some((w) => w.uid === uid)) {
              existing.watchers.push({ uid, name: memberName, photoURL: memberPhoto });
            }
            if ((entry.updatedAt || "") > existing.latestUpdatedAt) {
              existing.latestUpdatedAt = entry.updatedAt || "";
            }
          } else {
            watchingMap.set(key, {
              tmdbId: entry.tmdbId,
              mediaType: entry.mediaType,
              title: entry.title,
              posterPath: entry.posterPath || "",
              releaseYear: entry.releaseYear || "",
              tmdbRating: entry.tmdbRating || 0,
              watchers: [{ uid, name: memberName, photoURL: memberPhoto }],
              latestUpdatedAt: entry.updatedAt || "",
            });
          }
        }

        if (typeof entry.rating === "number" && entry.rating >= 7.5) {
          const existing = topRatedAcc.get(key);
          if (existing) {
            existing.sum += entry.rating;
            existing.raters.push({ uid, name: memberName, rating: entry.rating });
            if ((entry.updatedAt || "") > existing.latestUpdatedAt) {
              existing.latestUpdatedAt = entry.updatedAt || "";
            }
          } else {
            topRatedAcc.set(key, {
              tmdbId: entry.tmdbId,
              mediaType: entry.mediaType,
              title: entry.title,
              posterPath: entry.posterPath || "",
              releaseYear: entry.releaseYear || "",
              sum: entry.rating,
              raters: [{ uid, name: memberName, rating: entry.rating }],
              latestUpdatedAt: entry.updatedAt || "",
            });
          }
        }
      }
    }

    const watchingNow = Array.from(watchingMap.values())
      .sort(
        (a, b) =>
          b.watchers.length - a.watchers.length ||
          b.latestUpdatedAt.localeCompare(a.latestUpdatedAt)
      )
      .slice(0, 12);

    const topRated: CircleHubTopRatedItem[] = Array.from(topRatedAcc.values())
      .map((item) => ({
        tmdbId: item.tmdbId,
        mediaType: item.mediaType,
        title: item.title,
        posterPath: item.posterPath,
        releaseYear: item.releaseYear,
        avgRating: Math.round((item.sum / item.raters.length) * 10) / 10,
        raterCount: item.raters.length,
        raters: item.raters.sort((a, b) => b.rating - a.rating),
        latestUpdatedAt: item.latestUpdatedAt,
      }))
      .sort(
        (a, b) =>
          b.avgRating - a.avgRating ||
          b.raterCount - a.raterCount ||
          b.latestUpdatedAt.localeCompare(a.latestUpdatedAt)
      )
      .slice(0, 12);

    const myEntries = entriesByUid.get(decoded.uid) || [];
    const members: CircleHubMemberBadge[] = memberIds
      .map((uid) => {
        const mp = circle.memberProfiles?.[uid];
        const theirEntries = entriesByUid.get(uid) || [];
        const watchingCount = theirEntries.filter((e) => e.status === "watching").length;
        const matchPercent =
          uid === decoded.uid ? null : computeMatchPercent(myEntries, theirEntries).matchPercent;
        return {
          uid,
          name: getEffectiveNickname(mp, "Member"),
          photoURL: mp?.photoURL || "",
          role: mp?.role || (uid === circle.ownerId ? "admin" : "member"),
          watchingCount,
          matchPercent,
        };
      })
      .sort((a, b) => {
        if (a.uid === decoded.uid) return -1;
        if (b.uid === decoded.uid) return 1;
        return (b.matchPercent ?? -1) - (a.matchPercent ?? -1) || a.name.localeCompare(b.name);
      });

    const payload: CircleHubPayload = {
      circleId,
      watchingNow,
      topRated,
      members,
    };

    return NextResponse.json(payload);
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("GET /api/circles/[circleId]/hub error:", err);
    return NextResponse.json({ error: "Failed to load circle hub." }, { status: 500 });
  }
}
