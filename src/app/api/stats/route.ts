import { NextResponse } from "next/server";
import { AuthError, getAdminDb, verifyRequestAuth } from "@/lib/firebase-admin";
import { getEffectiveNickname, isRegularSeasonEpisodeKey } from "@/lib/tracking";
import type {
  Circle,
  CircleCompatibilityItem,
  FollowedPerson,
  MediaEntry,
  WatchStatsPayload,
} from "@/lib/types";

const DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function buildLast12Months(): { month: string; label: string; count: number }[] {
  const result: { month: string; label: string; count: number }[] = [];
  const now = new Date();
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const month = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    const label = d.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" });
    result.push({ month, label, count: 0 });
  }
  return result;
}

export async function GET(request: Request) {
  try {
    const decoded = await verifyRequestAuth(request);
    const { searchParams } = new URL(request.url);
    const circleId = (searchParams.get("circleId") || "").trim();
    const yearParam = (searchParams.get("year") || "all").trim();
    const yearFilter = /^\d{4}$/.test(yearParam) ? yearParam : null;

    if (circleId && !DOC_ID_RE.test(circleId)) {
      return NextResponse.json({ error: "Invalid circleId." }, { status: 400 });
    }

    const db = getAdminDb();
    const [myEntriesSnap, myFollowsSnap] = await Promise.all([
      db.collection("entries").where("ownerId", "==", decoded.uid).get(),
      db.collection("followedPeople").where("ownerId", "==", decoded.uid).get(),
    ]);

    const allMyEntries = myEntriesSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<MediaEntry, "id">),
    }));

    const scopedEntries = yearFilter
      ? allMyEntries.filter((e) => {
          const refDate = e.watchedAt || e.updatedAt || "";
          return refDate.startsWith(yearFilter);
        })
      : allMyEntries;

    let totalWatchedMovies = 0;
    let totalWatchedSeries = 0;
    let totalEpisodesWatched = 0;
    let totalMinutes = 0;
    let ratingSum = 0;
    let ratedCount = 0;

    const genreCounts = new Map<string, number>();
    const ratingBuckets = new Map<number, number>();
    for (let r = 1; r <= 10; r++) ratingBuckets.set(r, 0);

    const monthlyActivity = buildLast12Months();
    const monthlyMap = new Map(monthlyActivity.map((m) => [m.month, m]));

    for (const e of scopedEntries) {
      const isWatchedOrProgress =
        e.status === "watched" || e.status === "caught_up" || e.status === "watching";

      if (e.mediaType === "movie" && e.status === "watched") {
        totalWatchedMovies += 1;
        totalMinutes += e.runtimeMinutes && e.runtimeMinutes > 0 ? e.runtimeMinutes : 110;
      }

      if (e.mediaType === "tv") {
        if (e.status === "watched" || e.status === "caught_up") {
          totalWatchedSeries += 1;
        }
        const regEps = (e.watchedEpisodes || []).filter(isRegularSeasonEpisodeKey).length;
        const effectiveEps =
          regEps > 0
            ? regEps
            : e.status === "watched" && e.airedEpisodesCount
            ? e.airedEpisodesCount
            : 0;
        totalEpisodesWatched += effectiveEps;
        if (effectiveEps > 0) {
          totalMinutes += effectiveEps * (e.runtimeMinutes && e.runtimeMinutes > 0 ? e.runtimeMinutes : 45);
        }
      }

      if (typeof e.rating === "number" && e.rating > 0) {
        ratingSum += e.rating;
        ratedCount += 1;
        const bucket = Math.min(10, Math.max(1, Math.round(e.rating)));
        ratingBuckets.set(bucket, (ratingBuckets.get(bucket) || 0) + 1);
      }

      if (isWatchedOrProgress && Array.isArray(e.genres)) {
        for (const g of e.genres) {
          genreCounts.set(g, (genreCounts.get(g) || 0) + 1);
        }
      }

      if (e.status === "watched" || e.status === "caught_up") {
        const dateStr = e.watchedAt || e.updatedAt || "";
        const ym = dateStr.slice(0, 7);
        const slot = monthlyMap.get(ym);
        if (slot) slot.count += 1;
      }
    }

    const topGenres = Array.from(genreCounts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);

    const ratingHistogram = Array.from(ratingBuckets.entries()).map(([bucket, count]) => ({
      bucket: String(bucket),
      count,
    }));

    const topPeople = myFollowsSnap.docs
      .map((d) => d.data() as Omit<FollowedPerson, "id">)
      .map((f) => ({
        personId: f.personId,
        name: f.name,
        profilePath: f.profilePath || "",
        knownForDepartment: f.knownForDepartment,
        upcomingCount: Array.isArray(f.upcomingTitles) ? f.upcomingTitles.length : 0,
      }))
      .sort((a, b) => b.upcomingCount - a.upcomingCount || a.name.localeCompare(b.name))
      .slice(0, 8);

    // Circle Taste Compatibility (strictly isolated to co-members of `circleId`)
    const compatibility: CircleCompatibilityItem[] = [];
    if (circleId) {
      const circleSnap = await db.collection("circles").doc(circleId).get();
      if (circleSnap.exists) {
        const circle = circleSnap.data() as Omit<Circle, "id">;
        if (circle.memberIds.includes(decoded.uid)) {
          const otherUids = circle.memberIds
            .filter((u) => u !== decoded.uid)
            .slice(0, 25);

          const myByTitle = new Map<string, MediaEntry>();
          const myGenreSet = new Set<string>();
          for (const e of allMyEntries) {
            if (e.status === "watched" || e.status === "caught_up" || e.status === "watching") {
              myByTitle.set(`${e.mediaType}_${e.tmdbId}`, e);
              for (const g of e.genres || []) myGenreSet.add(g);
            }
          }

          const otherSnaps = await Promise.all(
            otherUids.map((uid) =>
              db.collection("entries").where("ownerId", "==", uid).get()
            )
          );

          for (let i = 0; i < otherUids.length; i++) {
            const uid = otherUids[i];
            const memberProfile = circle.memberProfiles?.[uid];
            const theirEntries = otherSnaps[i].docs.map(
              (d) => d.data() as Omit<MediaEntry, "id">
            );

            let overlapCount = 0;
            let ratedOverlapCount = 0;
            let similaritySum = 0;
            const theirGenreSet = new Set<string>();
            const sharedFavorites: CircleCompatibilityItem["sharedFavorites"] = [];

            for (const te of theirEntries) {
              if (
                te.status !== "watched" &&
                te.status !== "caught_up" &&
                te.status !== "watching"
              ) {
                continue;
              }
              for (const g of te.genres || []) theirGenreSet.add(g);

              const mine = myByTitle.get(`${te.mediaType}_${te.tmdbId}`);
              if (!mine) continue;

              overlapCount += 1;
              const myR = typeof mine.rating === "number" && mine.rating > 0 ? mine.rating : null;
              const theirR = typeof te.rating === "number" && te.rating > 0 ? te.rating : null;

              if (myR !== null && theirR !== null) {
                ratedOverlapCount += 1;
                similaritySum += Math.max(0, 1 - Math.abs(myR - theirR) / 9.5);
              }

              if ((myR === null || myR >= 7) && (theirR === null || theirR >= 7)) {
                sharedFavorites.push({
                  tmdbId: te.tmdbId,
                  mediaType: te.mediaType,
                  title: te.title,
                  posterPath: te.posterPath || "",
                  myRating: myR,
                  theirRating: theirR,
                });
              }
            }

            sharedFavorites.sort(
              (a, b) =>
                (b.myRating || 7) +
                (b.theirRating || 7) -
                ((a.myRating || 7) + (a.theirRating || 7))
            );

            let matchPercent: number | null = null;
            if (ratedOverlapCount >= 2) {
              matchPercent = Math.round((similaritySum / ratedOverlapCount) * 100);
            } else if (myGenreSet.size > 0 && theirGenreSet.size > 0) {
              let intersection = 0;
              for (const g of myGenreSet) {
                if (theirGenreSet.has(g)) intersection += 1;
              }
              const union = new Set([...myGenreSet, ...theirGenreSet]).size;
              const genreScore = union > 0 ? intersection / union : 0;
              const ratingScore =
                ratedOverlapCount === 1 ? similaritySum : genreScore;
              matchPercent = Math.round((ratingScore * 0.6 + genreScore * 0.4) * 100);
            }

            compatibility.push({
              uid,
              displayName: getEffectiveNickname(memberProfile, "Circle member"),
              photoURL: memberProfile?.photoURL || "",
              overlapCount,
              ratedOverlapCount,
              matchPercent,
              sharedFavorites: sharedFavorites.slice(0, 3),
            });
          }

          compatibility.sort(
            (a, b) => (b.matchPercent ?? -1) - (a.matchPercent ?? -1) || b.overlapCount - a.overlapCount
          );
        }
      }
    }

    const payload: WatchStatsPayload = {
      totalWatchedMovies,
      totalWatchedSeries,
      totalEpisodesWatched,
      totalHoursWatched: Math.round(totalMinutes / 60),
      averageRating: ratedCount > 0 ? Number((ratingSum / ratedCount).toFixed(1)) : null,
      ratedCount,
      topGenres,
      ratingHistogram,
      monthlyActivity,
      topPeople,
      compatibility,
    };

    return NextResponse.json(payload);
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("GET /api/stats error:", err);
    void import("@/lib/analytics-server").then((m) => m.recordApiError("stats"));
    return NextResponse.json({ error: "Failed to compute watch stats." }, { status: 500 });
  }
}
