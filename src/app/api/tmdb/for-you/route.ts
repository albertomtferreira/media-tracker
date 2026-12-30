import { NextResponse } from "next/server";
import { AuthError, getAdminDb, verifyRequestAuth } from "@/lib/firebase-admin";
import { normalizeLocale } from "@/lib/i18n";
import { discoverPersonalizedTmdb, isTmdbConfigured } from "@/lib/tmdb";
import { TASTE_GENRES } from "@/lib/tracking";
import {
  DEFAULT_MEDIA_PREFS,
  type MediaPreferences,
  type TmdbMediaSummary,
  type UserProfile,
  type WatchStatus,
} from "@/lib/types";

const HIDDEN_LIBRARY_STATUSES = new Set<WatchStatus>([
  "watched",
  "watching",
  "caught_up",
  "dropped",
]);

function mapGenreKeysToTmdbIds(keys: string[], mediaType: "movie" | "tv"): number[] {
  const map = new Map(TASTE_GENRES.map((g) => [g.key, g]));
  const ids = new Set<number>();
  for (const key of keys) {
    const found = map.get(key);
    if (!found) continue;
    for (const id of mediaType === "movie" ? found.movieIds : found.tvIds) {
      ids.add(id);
    }
  }
  return Array.from(ids);
}

export async function GET(request: Request) {
  try {
    if (!isTmdbConfigured()) {
      return NextResponse.json({ error: "TMDB API not configured" }, { status: 503 });
    }

    const decoded = await verifyRequestAuth(request);
    const { searchParams } = new URL(request.url);
    const page = Math.max(1, Math.min(10, Math.trunc(Number(searchParams.get("page"))) || 1));
    const onMyServices = searchParams.get("onMyServices") === "true";
    const typeOverride = searchParams.get("type"); // optional "movie" | "tv" | "all"
    const langParam = searchParams.get("lang");

    const db = getAdminDb();
    const [userSnap, entriesSnap] = await Promise.all([
      db.collection("users").doc(decoded.uid).get(),
      db
        .collection("entries")
        .where("ownerId", "==", decoded.uid)
        .select("mediaType", "tmdbId", "status")
        .get(),
    ]);

    if (!userSnap.exists) {
      return NextResponse.json({ error: "User profile not found" }, { status: 404 });
    }

    const profile = userSnap.data() as UserProfile;
    const language = normalizeLocale(langParam || profile.language);
    const prefs: MediaPreferences = {
      ...DEFAULT_MEDIA_PREFS,
      ...(profile.mediaPrefs || {}),
    };

    const excludedLibraryKeys = new Set<string>();
    for (const docSnap of entriesSnap.docs) {
      const d = docSnap.data() as {
        mediaType?: string;
        tmdbId?: number;
        status?: WatchStatus;
      };
      if (d.mediaType && d.tmdbId && d.status && HIDDEN_LIBRARY_STATUSES.has(d.status)) {
        excludedLibraryKeys.add(`${d.mediaType}_${d.tmdbId}`);
      }
    }

    const userServices = Array.isArray(profile.streamingServiceIds)
      ? profile.streamingServiceIds.filter(
          (n): n is number => typeof n === "number" && Number.isInteger(n) && n > 0
        )
      : [];
    const applyServices = onMyServices && userServices.length > 0;
    const watchRegion = profile.region || "GB";

    const effectiveFormat =
      typeOverride === "movie"
        ? "movies"
        : typeOverride === "tv"
        ? "tv"
        : prefs.formatFocus;

    const movieInclude = mapGenreKeysToTmdbIds(prefs.favoriteGenres, "movie");
    const movieExclude = mapGenreKeysToTmdbIds(prefs.dislikedGenres, "movie");
    const tvInclude = mapGenreKeysToTmdbIds(prefs.favoriteGenres, "tv");
    const tvExclude = mapGenreKeysToTmdbIds(prefs.dislikedGenres, "tv");

    const fetchMovies = () =>
      discoverPersonalizedTmdb({
        mediaType: "movie",
        includeGenreIds: movieInclude,
        excludeGenreIds: movieExclude,
        languages: prefs.languages,
        minRating: prefs.minRating,
        watchRegion: applyServices ? watchRegion : undefined,
        watchProviderIds: applyServices ? userServices : undefined,
        page,
        language,
      });

    const fetchTv = () =>
      discoverPersonalizedTmdb({
        mediaType: "tv",
        includeGenreIds: tvInclude,
        excludeGenreIds: tvExclude,
        languages: prefs.languages,
        minRating: prefs.minRating,
        watchRegion: applyServices ? watchRegion : undefined,
        watchProviderIds: applyServices ? userServices : undefined,
        page,
        language,
      });

    let combined: TmdbMediaSummary[] = [];
    let totalPages = 1;

    if (effectiveFormat === "movies") {
      const m = await fetchMovies();
      combined = m.results;
      totalPages = m.totalPages;
    } else if (effectiveFormat === "tv") {
      const t = await fetchTv();
      combined = t.results;
      totalPages = t.totalPages;
    } else {
      const [m, t] = await Promise.all([fetchMovies(), fetchTv()]);
      totalPages = Math.max(m.totalPages, t.totalPages);
      const maxLen = Math.max(m.results.length, t.results.length);
      for (let i = 0; i < maxLen; i++) {
        if (m.results[i]) combined.push(m.results[i]);
        if (t.results[i]) combined.push(t.results[i]);
      }
    }

    // Filter out titles already in the user's library and strictly enforce excluded genres
    const movieExcludeSet = new Set(movieExclude);
    const tvExcludeSet = new Set(tvExclude);

    const filtered = combined.filter((item) => {
      if (excludedLibraryKeys.has(`${item.mediaType}_${item.tmdbId}`)) {
        return false;
      }
      const exSet = item.mediaType === "movie" ? movieExcludeSet : tvExcludeSet;
      if (exSet.size > 0 && item.genreIds.some((id) => exSet.has(id))) {
        return false;
      }
      return true;
    });

    const hasPreferences =
      prefs.favoriteGenres.length > 0 ||
      prefs.dislikedGenres.length > 0 ||
      prefs.languages.length > 0 ||
      prefs.minRating > 0 ||
      prefs.formatFocus !== "both";

    return NextResponse.json({
      results: filtered,
      page,
      totalPages,
      hasPreferences,
      appliedServicesFilter: applyServices,
      region: watchRegion,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("GET /api/tmdb/for-you error:", err);
    return NextResponse.json(
      { error: "Failed to load personalized recommendations." },
      { status: 500 }
    );
  }
}
