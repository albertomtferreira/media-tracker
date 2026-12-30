import { NextResponse } from "next/server";
import { AuthError, getAdminDb, verifyRequestAuth } from "@/lib/firebase-admin";
import { normalizeLocale } from "@/lib/i18n";
import { discoverPersonalizedTmdb, isTmdbConfigured } from "@/lib/tmdb";
import { getEffectiveNickname, TASTE_GENRES } from "@/lib/tracking";
import type {
  Circle,
  MediaEntry,
  MediaType,
  SharedList,
  SharedListItem,
  UserProfile,
  WatchTonightSuggestion,
} from "@/lib/types";

const DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export async function POST(
  request: Request,
  context: { params: Promise<{ circleId: string }> }
) {
  try {
    const decoded = await verifyRequestAuth(request);
    const { circleId } = await context.params;

    if (!DOC_ID_RE.test(circleId)) {
      return NextResponse.json({ error: "Invalid circleId." }, { status: 400 });
    }

    const body = (await request.json().catch(() => ({}))) as {
      memberIds?: string[];
      mediaType?: "all" | MediaType;
      genreKey?: string;
      maxRuntime?: number;
      sharedServicesOnly?: boolean;
      listId?: string;
      lang?: string;
    };
    const language = normalizeLocale(body.lang);

    const db = getAdminDb();
    const circleSnap = await db.collection("circles").doc(circleId).get();
    if (!circleSnap.exists) {
      return NextResponse.json({ error: "Circle not found." }, { status: 404 });
    }
    const circle = circleSnap.data() as Omit<Circle, "id">;
    if (!circle.memberIds.includes(decoded.uid)) {
      return NextResponse.json({ error: "Not a member of this circle." }, { status: 403 });
    }

    const rawRequested = Array.isArray(body.memberIds) ? body.memberIds : circle.memberIds;
    const participantIds = Array.from(
      new Set([
        decoded.uid,
        ...rawRequested.filter(
          (uid): uid is string =>
            typeof uid === "string" && circle.memberIds.includes(uid)
        ),
      ])
    ).slice(0, 20);

    const mediaFilter: "all" | MediaType =
      body.mediaType === "movie" || body.mediaType === "tv" ? body.mediaType : "all";
    const genreOption =
      typeof body.genreKey === "string"
        ? TASTE_GENRES.find((g) => g.key === body.genreKey)
        : undefined;
    const maxRuntime =
      typeof body.maxRuntime === "number" && body.maxRuntime >= 30 && body.maxRuntime <= 400
        ? Math.trunc(body.maxRuntime)
        : 0;
    const sharedServicesOnly = Boolean(body.sharedServicesOnly);
    const listId =
      typeof body.listId === "string" && DOC_ID_RE.test(body.listId.trim())
        ? body.listId.trim()
        : "";

    // Load profiles + entries for selected participants using single-field queries
    const [userSnaps, ...entrySnaps] = await Promise.all([
      db.getAll(...participantIds.map((uid) => db.collection("users").doc(uid))),
      ...participantIds.map((uid) =>
        db.collection("entries").where("ownerId", "==", uid).get()
      ),
    ]);

    const seenBySomeone = new Set<string>();
    const wantMap = new Map<
      string,
      {
        entry: Omit<MediaEntry, "id">;
        wantUids: Set<string>;
      }
    >();

    for (let i = 0; i < participantIds.length; i++) {
      const uid = participantIds[i];
      const snap = entrySnaps[i];
      for (const docSnap of snap.docs) {
        const entry = docSnap.data() as Omit<MediaEntry, "id">;
        const key = `${entry.mediaType}_${entry.tmdbId}`;
        if (
          entry.status === "watched" ||
          entry.status === "watching" ||
          entry.status === "caught_up" ||
          entry.status === "dropped"
        ) {
          seenBySomeone.add(key);
        } else if (entry.status === "want_to_watch") {
          const existing = wantMap.get(key);
          if (existing) {
            existing.wantUids.add(uid);
          } else {
            wantMap.set(key, { entry, wantUids: new Set([uid]) });
          }
        }
      }
    }

    // Compute shared streaming services across participants who have configured services
    let sharedServiceIds: number[] = [];
    let watchRegion = "GB";
    const serviceSets: Set<number>[] = [];
    for (const uSnap of userSnaps) {
      if (!uSnap.exists) continue;
      const u = uSnap.data() as UserProfile;
      if (u.uid === decoded.uid && u.region) watchRegion = u.region;
      const list = Array.isArray(u.streamingServiceIds)
        ? u.streamingServiceIds.filter(
            (n): n is number => typeof n === "number" && Number.isInteger(n) && n > 0
          )
        : [];
      if (list.length > 0) {
        serviceSets.push(new Set(list));
      }
    }
    if (serviceSets.length > 0) {
      sharedServiceIds = Array.from(serviceSets[0]).filter((id) =>
        serviceSets.every((s) => s.has(id))
      );
      if (sharedServiceIds.length === 0) {
        // Fallback to union if intersection is empty so user still gets useful results
        sharedServiceIds = Array.from(
          new Set(serviceSets.flatMap((s) => Array.from(s)))
        ).slice(0, 15);
      }
    }

    const suggestions: WatchTonightSuggestion[] = [];
    const addedKeys = new Set<string>();

    // 1. Optional shared-list filter: surface unwatched items from that list first
    if (listId) {
      const listSnap = await db.collection("sharedLists").doc(listId).get();
      if (listSnap.exists) {
        const list = listSnap.data() as SharedList;
        if (list.circleId === circleId && list.memberIds.includes(decoded.uid)) {
          const itemsSnap = await db
            .collection("sharedLists")
            .doc(listId)
            .collection("items")
            .get();
          for (const iDoc of itemsSnap.docs) {
            const item = iDoc.data() as Omit<SharedListItem, "id">;
            if (mediaFilter !== "all" && item.mediaType !== mediaFilter) continue;
            const key = `${item.mediaType}_${item.tmdbId}`;
            if (seenBySomeone.has(key) || addedKeys.has(key)) continue;
            const wantInfo = wantMap.get(key);
            const wantNames = wantInfo
              ? Array.from(wantInfo.wantUids).map((u) =>
                  getEffectiveNickname(circle.memberProfiles?.[u], "Member")
                )
              : [];
            suggestions.push({
              tmdbId: item.tmdbId,
              mediaType: item.mediaType,
              title: item.title,
              posterPath: item.posterPath || null,
              releaseYear: item.releaseYear || "",
              tmdbRating: item.tmdbRating || 0,
              overview: "",
              wantCount: wantNames.length,
              wantMemberNames: wantNames,
              unwatchedByAll: true,
              source: "shared_list",
            });
            addedKeys.add(key);
          }
        }
      }
    }

    // 2. Watchlist overlaps (unwatched by everyone in the group)
    const overlapEntries = Array.from(wantMap.entries())
      .filter(([key, val]) => {
        if (seenBySomeone.has(key) || addedKeys.has(key)) return false;
        if (mediaFilter !== "all" && val.entry.mediaType !== mediaFilter) return false;
        if (
          maxRuntime > 0 &&
          typeof val.entry.runtimeMinutes === "number" &&
          val.entry.runtimeMinutes > 0 &&
          val.entry.runtimeMinutes > maxRuntime
        ) {
          return false;
        }
        if (genreOption) {
          const entryGenres = (val.entry.genres || []).map((g) => g.toLowerCase());
          const targetWords = genreOption.label.toLowerCase().split(/\s+&\s+|\s+/);
          if (
            entryGenres.length > 0 &&
            !entryGenres.some((eg) => targetWords.some((w) => eg.includes(w)))
          ) {
            return false;
          }
        }
        return true;
      })
      .sort(
        (a, b) =>
          b[1].wantUids.size - a[1].wantUids.size ||
          (b[1].entry.tmdbRating || 0) - (a[1].entry.tmdbRating || 0)
      );

    for (const [key, val] of overlapEntries.slice(0, 12)) {
      const wantNames = Array.from(val.wantUids).map((u) =>
        getEffectiveNickname(circle.memberProfiles?.[u], "Member")
      );
      suggestions.push({
        tmdbId: val.entry.tmdbId,
        mediaType: val.entry.mediaType,
        title: val.entry.title,
        posterPath: val.entry.posterPath || null,
        releaseYear: val.entry.releaseYear || "",
        tmdbRating: val.entry.tmdbRating || 0,
        overview: "",
        wantCount: wantNames.length,
        wantMemberNames: wantNames,
        unwatchedByAll: true,
        source: "overlap",
      });
      addedKeys.add(key);
    }

    // 3. Top up with fresh TMDB Discover picks unwatched by anyone in the group
    if (suggestions.length < 12 && isTmdbConfigured()) {
      const useProviders = sharedServicesOnly && sharedServiceIds.length > 0;
      const typesToFetch: MediaType[] =
        mediaFilter === "movie"
          ? ["movie"]
          : mediaFilter === "tv"
          ? ["tv"]
          : ["movie", "tv"];

      const discovered = await Promise.all(
        typesToFetch.map((mt) =>
          discoverPersonalizedTmdb({
            mediaType: mt,
            includeGenreIds: genreOption
              ? mt === "movie"
                ? genreOption.movieIds
                : genreOption.tvIds
              : undefined,
            minRating: 6.8,
            watchRegion: useProviders ? watchRegion : undefined,
            watchProviderIds: useProviders ? sharedServiceIds : undefined,
            page: 1,
            language,
          }).catch(() => ({ results: [] }))
        )
      );

      const merged = discovered.flatMap((d) => d.results);
      for (const item of merged) {
        const key = `${item.mediaType}_${item.tmdbId}`;
        if (seenBySomeone.has(key) || addedKeys.has(key)) continue;
        suggestions.push({
          tmdbId: item.tmdbId,
          mediaType: item.mediaType,
          title: item.title,
          posterPath: item.posterPath,
          releaseYear: item.releaseYear,
          tmdbRating: item.tmdbRating,
          overview: item.overview,
          wantCount: 0,
          wantMemberNames: [],
          unwatchedByAll: true,
          source: "discover",
        });
        addedKeys.add(key);
        if (suggestions.length >= 16) break;
      }
    }

    return NextResponse.json({
      suggestions: suggestions.slice(0, 16),
      sharedServiceIds,
      sharedServiceCount: sharedServiceIds.length,
      watchRegion,
      participantNames: participantIds.map((uid) =>
        getEffectiveNickname(circle.memberProfiles?.[uid], "Member")
      ),
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST watch-tonight error:", err);
    return NextResponse.json(
      { error: "Failed to compute Watch Tonight suggestions." },
      { status: 500 }
    );
  }
}
