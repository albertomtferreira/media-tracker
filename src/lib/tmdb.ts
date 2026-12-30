import type {
  AppLocale,
  MediaType,
  TmdbCastMember,
  TmdbCrewMember,
  TmdbEpisode,
  TmdbGenre,
  TmdbMediaSummary,
  TmdbPersonCredit,
  TmdbPersonDetail,
  TmdbPersonSummary,
  TmdbRegionProviders,
  TmdbSeasonSummary,
  TmdbTitleDetail,
} from "./types";
import { DEFAULT_LOCALE } from "./i18n";

const TMDB_BASE = "https://api.themoviedb.org/3";

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

const cache = new Map<string, CacheEntry<unknown>>();

export class TmdbConfigError extends Error {
  code = "TMDB_NOT_CONFIGURED";
  constructor() {
    super(
      "TMDB API credentials are not configured yet. Add TMDB_API_READ_ACCESS_TOKEN (or TMDB_API_KEY) to enable live movie and series search."
    );
  }
}

function getTmdbAuth(): { headers: Record<string, string>; apiKeyParam?: string } {
  const readToken = process.env.TMDB_API_READ_ACCESS_TOKEN?.trim();
  if (readToken) {
    return {
      headers: {
        Authorization: `Bearer ${readToken}`,
        Accept: "application/json",
      },
    };
  }
  const apiKey = process.env.TMDB_API_KEY?.trim();
  if (apiKey) {
    return {
      headers: { Accept: "application/json" },
      apiKeyParam: apiKey,
    };
  }
  throw new TmdbConfigError();
}

export function isTmdbConfigured(): boolean {
  return Boolean(
    process.env.TMDB_API_READ_ACCESS_TOKEN?.trim() ||
      process.env.TMDB_API_KEY?.trim()
  );
}

async function tmdbFetch<T>(
  path: string,
  params: Record<string, string | number | undefined> = {},
  ttlMs = 5 * 60 * 1000
): Promise<T> {
  const { headers, apiKeyParam } = getTmdbAuth();
  const url = new URL(`${TMDB_BASE}${path}`);
  if (apiKeyParam) {
    url.searchParams.set("api_key", apiKeyParam);
  }
  url.searchParams.set("language", DEFAULT_LOCALE);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") {
      url.searchParams.set(k, String(v));
    }
  }

  const cacheKey = url.pathname + "?" + url.searchParams.toString().replace(/api_key=[^&]+/, "");
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value as T;
  }

  const res = await fetch(url.toString(), {
    headers,
    next: { revalidate: Math.floor(ttlMs / 1000) },
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`TMDB API error (${res.status}): ${body.slice(0, 200)}`);
  }

  const data = (await res.json()) as T;
  cache.set(cacheKey, { expiresAt: Date.now() + ttlMs, value: data });
  if (cache.size > 500) {
    const firstKey = cache.keys().next().value;
    if (firstKey) cache.delete(firstKey);
  }
  return data;
}

interface RawTmdbResult {
  id: number;
  media_type?: string;
  title?: string;
  name?: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  profile_path?: string | null;
  known_for_department?: string;
  known_for?: { title?: string; name?: string }[];
  release_date?: string;
  first_air_date?: string;
  vote_average?: number;
  genre_ids?: number[];
}

function normalizeSummary(
  item: RawTmdbResult,
  forcedType?: MediaType
): TmdbMediaSummary | null {
  const type = forcedType || (item.media_type === "movie" || item.media_type === "tv" ? item.media_type : null);
  if (!type) return null;
  const rawDate = type === "movie" ? item.release_date : item.first_air_date;
  return {
    tmdbId: item.id,
    mediaType: type,
    title: (type === "movie" ? item.title : item.name) || "Untitled",
    overview: item.overview || "",
    posterPath: item.poster_path || null,
    backdropPath: item.backdrop_path || null,
    releaseYear: rawDate ? rawDate.slice(0, 4) : "",
    tmdbRating: Number((item.vote_average || 0).toFixed(1)),
    genreIds: item.genre_ids || [],
  };
}

export async function searchTmdb(
  query: string,
  page = 1,
  type: "all" | MediaType = "all",
  language: AppLocale = DEFAULT_LOCALE
): Promise<{
  results: TmdbMediaSummary[];
  people: TmdbPersonSummary[];
  page: number;
  totalPages: number;
  totalResults: number;
}> {
  const endpoint =
    type === "movie"
      ? "/search/movie"
      : type === "tv"
      ? "/search/tv"
      : "/search/multi";

  const data = await tmdbFetch<{
    results: RawTmdbResult[];
    page: number;
    total_pages: number;
    total_results: number;
  }>(endpoint, { query, page, include_adult: "false", language });

  const rawList = data.results || [];
  const results = rawList
    .map((r) => normalizeSummary(r, type === "all" ? undefined : type))
    .filter((r): r is TmdbMediaSummary => r !== null);

  const people: TmdbPersonSummary[] =
    type === "all"
      ? rawList
          .filter((r) => r.media_type === "person" && r.name)
          .slice(0, 5)
          .map((p) => ({
            id: p.id,
            name: p.name || "Unknown",
            knownForDepartment: p.known_for_department || "Film & TV",
            profilePath: p.profile_path || null,
            knownForTitles: (p.known_for || [])
              .map((k) => k.title || k.name || "")
              .filter(Boolean)
              .slice(0, 2),
          }))
      : [];

  return {
    results,
    people,
    page: data.page || 1,
    totalPages: Math.min(data.total_pages || 1, 50),
    totalResults: data.total_results || results.length,
  };
}

export async function discoverTmdb(opts: {
  mode: "trending" | "popular" | "discover";
  type: "all" | MediaType;
  genre?: string;
  year?: string;
  page?: number;
  language?: AppLocale;
}): Promise<{ results: TmdbMediaSummary[]; page: number; totalPages: number }> {
  const page = opts.page || 1;
  const language = opts.language || DEFAULT_LOCALE;

  if (opts.mode === "trending" && !opts.genre && !opts.year) {
    const path = `/trending/${opts.type}/week`;
    const data = await tmdbFetch<{
      results: RawTmdbResult[];
      page: number;
      total_pages: number;
    }>(path, { page, language });

    return {
      results: (data.results || [])
        .map((r) => normalizeSummary(r, opts.type === "all" ? undefined : opts.type))
        .filter((r): r is TmdbMediaSummary => r !== null),
      page: data.page || 1,
      totalPages: Math.min(data.total_pages || 1, 50),
    };
  }

  const effectiveType: MediaType = opts.type === "tv" ? "tv" : "movie";
  const path =
    opts.mode === "popular" && !opts.genre && !opts.year
      ? `/${effectiveType}/popular`
      : `/discover/${effectiveType}`;

  const params: Record<string, string | number | undefined> = {
    page,
    language,
    include_adult: "false",
    sort_by: "popularity.desc",
    with_genres: opts.genre,
  };
  if (opts.year) {
    if (effectiveType === "movie") {
      params.primary_release_year = opts.year;
    } else {
      params.first_air_date_year = opts.year;
    }
  }

  const data = await tmdbFetch<{
    results: RawTmdbResult[];
    page: number;
    total_pages: number;
  }>(path, params);

  return {
    results: (data.results || [])
      .map((r) => normalizeSummary(r, effectiveType))
      .filter((r): r is TmdbMediaSummary => r !== null),
    page: data.page || 1,
    totalPages: Math.min(data.total_pages || 1, 50),
  };
}

export async function discoverPersonalizedTmdb(opts: {
  mediaType: MediaType;
  includeGenreIds?: number[];
  excludeGenreIds?: number[];
  languages?: string[];
  minRating?: number;
  watchRegion?: string;
  watchProviderIds?: number[];
  page?: number;
  language?: AppLocale;
}): Promise<{ results: TmdbMediaSummary[]; page: number; totalPages: number }> {
  const page = opts.page || 1;
  const params: Record<string, string | number | undefined> = {
    page,
    language: opts.language || DEFAULT_LOCALE,
    include_adult: "false",
    sort_by: "popularity.desc",
    "vote_count.gte": opts.minRating && opts.minRating > 0 ? 80 : 25,
  };

  if (opts.includeGenreIds && opts.includeGenreIds.length > 0) {
    params.with_genres = opts.includeGenreIds.join("|");
  }
  if (opts.excludeGenreIds && opts.excludeGenreIds.length > 0) {
    params.without_genres = opts.excludeGenreIds.join(",");
  }
  if (opts.languages && opts.languages.length > 0) {
    params.with_original_language = opts.languages.join("|");
  }
  if (opts.minRating && opts.minRating > 0) {
    params["vote_average.gte"] = opts.minRating;
  }
  if (
    opts.watchRegion &&
    opts.watchProviderIds &&
    opts.watchProviderIds.length > 0
  ) {
    params.watch_region = opts.watchRegion;
    params.with_watch_providers = opts.watchProviderIds.join("|");
    params.with_watch_monetization_types = "flatrate|free";
  }

  const data = await tmdbFetch<{
    results: RawTmdbResult[];
    page: number;
    total_pages: number;
  }>(`/discover/${opts.mediaType}`, params);

  return {
    results: (data.results || [])
      .map((r) => normalizeSummary(r, opts.mediaType))
      .filter((r): r is TmdbMediaSummary => r !== null),
    page: data.page || 1,
    totalPages: Math.min(data.total_pages || 1, 50),
  };
}

export async function getTmdbGenres(
  language: AppLocale = DEFAULT_LOCALE
): Promise<{ movie: TmdbGenre[]; tv: TmdbGenre[] }> {
  const [movieRes, tvRes] = await Promise.all([
    tmdbFetch<{ genres: TmdbGenre[] }>("/genre/movie/list", { language }, 60 * 60 * 1000),
    tmdbFetch<{ genres: TmdbGenre[] }>("/genre/tv/list", { language }, 60 * 60 * 1000),
  ]);
  return {
    movie: movieRes.genres || [],
    tv: tvRes.genres || [],
  };
}

export async function getTmdbWatchProviders(
  region: string,
  language: AppLocale = DEFAULT_LOCALE
): Promise<{ providerId: number; providerName: string; logoPath: string }[]> {
  const cleanRegion = /^[A-Z]{2}$/.test(region.toUpperCase())
    ? region.toUpperCase()
    : "GB";
  interface RawWatchProvider {
    provider_id: number;
    provider_name: string;
    logo_path: string;
    display_priority?: number;
    display_priorities?: Record<string, number>;
  }
  const [movieRes, tvRes] = await Promise.all([
    tmdbFetch<{ results?: RawWatchProvider[] }>(
      "/watch/providers/movie",
      { watch_region: cleanRegion, language },
      6 * 60 * 60 * 1000
    ),
    tmdbFetch<{ results?: RawWatchProvider[] }>(
      "/watch/providers/tv",
      { watch_region: cleanRegion, language },
      6 * 60 * 60 * 1000
    ),
  ]);

  const byId = new Map<
    number,
    { providerId: number; providerName: string; logoPath: string; priority: number }
  >();

  for (const item of [...(movieRes.results || []), ...(tvRes.results || [])]) {
    if (!item.logo_path) continue;
    const priority =
      item.display_priorities?.[cleanRegion] ?? item.display_priority ?? 999;
    const existing = byId.get(item.provider_id);
    if (!existing || priority < existing.priority) {
      byId.set(item.provider_id, {
        providerId: item.provider_id,
        providerName: item.provider_name,
        logoPath: item.logo_path,
        priority,
      });
    }
  }

  return Array.from(byId.values())
    .sort((a, b) => a.priority - b.priority || a.providerName.localeCompare(b.providerName))
    .slice(0, 36)
    .map(({ providerId, providerName, logoPath }) => ({
      providerId,
      providerName,
      logoPath,
    }));
}

interface RawProviderItem {
  provider_id: number;
  provider_name: string;
  logo_path: string;
}

interface RawRegionProviderBlock {
  link?: string;
  flatrate?: RawProviderItem[];
  rent?: RawProviderItem[];
  buy?: RawProviderItem[];
  free?: RawProviderItem[];
}

export async function getTmdbTitleDetail(
  type: MediaType,
  id: number,
  language: AppLocale = DEFAULT_LOCALE
): Promise<TmdbTitleDetail> {
  const langPrefix = language.slice(0, 2);
  const raw = await tmdbFetch<{
    id: number;
    title?: string;
    name?: string;
    tagline?: string;
    overview?: string;
    poster_path?: string | null;
    backdrop_path?: string | null;
    release_date?: string;
    first_air_date?: string;
    runtime?: number;
    episode_run_time?: number[];
    vote_average?: number;
    vote_count?: number;
    genres?: { id: number; name: string }[];
    status?: string;
    number_of_seasons?: number;
    number_of_episodes?: number;
    seasons?: {
      id: number;
      season_number: number;
      name: string;
      episode_count: number;
      air_date: string | null;
      poster_path: string | null;
      overview: string;
    }[];
    created_by?: {
      id: number;
      name: string;
      profile_path: string | null;
    }[];
    credits?: {
      cast?: {
        id: number;
        name: string;
        character: string;
        profile_path: string | null;
      }[];
      crew?: {
        id: number;
        name: string;
        job: string;
        department: string;
        profile_path: string | null;
      }[];
    };
    "watch/providers"?: {
      results?: Record<string, RawRegionProviderBlock>;
    };
    videos?: {
      results?: { key: string; site: string; type: string; official?: boolean; iso_639_1?: string }[];
    };
    recommendations?: {
      results?: RawTmdbResult[];
    };
  }>(`/${type}/${id}`, {
    language,
    append_to_response: "credits,watch/providers,videos,recommendations",
    include_video_language: langPrefix === "en" ? "en" : `${langPrefix},en`,
  }, 15 * 60 * 1000);

  let overview = raw.overview || "";
  let tagline = raw.tagline || "";

  // Fall back to en-GB for empty overview/tagline when a localized translation is missing on TMDB
  if (language !== DEFAULT_LOCALE && (!overview || !tagline)) {
    try {
      const enFallback = await tmdbFetch<{ overview?: string; tagline?: string }>(
        `/${type}/${id}`,
        { language: DEFAULT_LOCALE },
        30 * 60 * 1000
      );
      if (!overview && enFallback.overview) overview = enFallback.overview;
      if (!tagline && enFallback.tagline) tagline = enFallback.tagline;
    } catch {
      // keep localized response if fallback fetch fails
    }
  }

  const releaseDate = (type === "movie" ? raw.release_date : raw.first_air_date) || "";
  const runtimeMinutes =
    type === "movie"
      ? raw.runtime || null
      : raw.episode_run_time && raw.episode_run_time.length > 0
      ? raw.episode_run_time[0]
      : null;

  const seasons: TmdbSeasonSummary[] = (raw.seasons || []).map((s) => ({
    id: s.id,
    seasonNumber: s.season_number,
    name: s.name,
    episodeCount: s.episode_count || 0,
    airDate: s.air_date || null,
    posterPath: s.poster_path || null,
    overview: s.overview || "",
  }));

  const cast: TmdbCastMember[] = (raw.credits?.cast || []).slice(0, 14).map((c) => ({
    id: c.id,
    name: c.name,
    character: c.character || "",
    profilePath: c.profile_path || null,
  }));

  const KEY_CREW_JOBS = new Set([
    "Director",
    "Series Director",
    "Creator",
    "Showrunner",
    "Producer",
    "Executive Producer",
  ]);
  const JOB_RANK: Record<string, number> = {
    Director: 1,
    "Series Director": 1,
    Creator: 1,
    Showrunner: 2,
    Producer: 3,
    "Executive Producer": 4,
  };

  const crewMap = new Map<number, TmdbCrewMember & { bestRank: number }>();

  const addCrewEntry = (
    personId: number,
    name: string,
    job: string,
    department: string,
    profilePath: string | null
  ) => {
    const rank = JOB_RANK[job] ?? 99;
    const existing = crewMap.get(personId);
    if (existing) {
      if (!existing.jobs.includes(job)) {
        existing.jobs.push(job);
      }
      if (rank < existing.bestRank) {
        existing.bestRank = rank;
        existing.department = department;
      }
      if (!existing.profilePath && profilePath) {
        existing.profilePath = profilePath;
      }
    } else {
      crewMap.set(personId, {
        id: personId,
        name,
        jobs: [job],
        department,
        profilePath,
        bestRank: rank,
      });
    }
  };

  for (const creator of raw.created_by || []) {
    addCrewEntry(creator.id, creator.name, "Creator", "Directing", creator.profile_path || null);
  }

  for (const member of raw.credits?.crew || []) {
    if (!KEY_CREW_JOBS.has(member.job)) continue;
    addCrewEntry(
      member.id,
      member.name,
      member.job,
      member.department || "Production",
      member.profile_path || null
    );
  }

  const crew: TmdbCrewMember[] = Array.from(crewMap.values())
    .sort((a, b) => a.bestRank - b.bestRank || a.name.localeCompare(b.name))
    .slice(0, 10)
    .map(({ id: crewId, name, jobs, department, profilePath }) => ({
      id: crewId,
      name,
      jobs,
      department,
      profilePath,
    }));

  const providersByRegion: Record<string, TmdbRegionProviders> = {};
  const rawProviders = raw["watch/providers"]?.results || {};
  const mapList = (list?: RawProviderItem[]) =>
    (list || []).map((p) => ({
      providerId: p.provider_id,
      providerName: p.provider_name,
      logoPath: p.logo_path,
    }));

  for (const [regionCode, block] of Object.entries(rawProviders)) {
    providersByRegion[regionCode] = {
      link: block.link,
      flatrate: mapList(block.flatrate),
      rent: mapList(block.rent),
      buy: mapList(block.buy),
      free: mapList(block.free),
    };
  }

  const videos = raw.videos?.results || [];
  const trailer =
    videos.find((v) => v.site === "YouTube" && v.type === "Trailer" && v.official && v.iso_639_1 === langPrefix) ||
    videos.find((v) => v.site === "YouTube" && v.type === "Trailer" && v.official) ||
    videos.find((v) => v.site === "YouTube" && v.type === "Trailer") ||
    videos.find((v) => v.site === "YouTube");

  const recommendations = (raw.recommendations?.results || [])
    .slice(0, 10)
    .map((r) => normalizeSummary(r, type))
    .filter((r): r is TmdbMediaSummary => r !== null);

  return {
    tmdbId: raw.id,
    mediaType: type,
    title: (type === "movie" ? raw.title : raw.name) || "Untitled",
    tagline,
    overview,
    posterPath: raw.poster_path || null,
    backdropPath: raw.backdrop_path || null,
    releaseDate,
    releaseYear: releaseDate ? releaseDate.slice(0, 4) : "",
    runtimeMinutes,
    tmdbRating: Number((raw.vote_average || 0).toFixed(1)),
    voteCount: raw.vote_count || 0,
    genres: raw.genres || [],
    seriesStatus: raw.status || "",
    numberOfSeasons: raw.number_of_seasons || 0,
    numberOfEpisodes: raw.number_of_episodes || 0,
    seasons,
    cast,
    crew,
    providersByRegion,
    trailerKey: trailer?.key || null,
    recommendations,
  };
}

export async function getTmdbPersonDetail(
  personId: number,
  language: AppLocale = DEFAULT_LOCALE
): Promise<TmdbPersonDetail> {
  interface RawCreditItem {
    id: number;
    media_type?: string;
    title?: string;
    name?: string;
    overview?: string;
    poster_path?: string | null;
    backdrop_path?: string | null;
    release_date?: string;
    first_air_date?: string;
    vote_average?: number;
    vote_count?: number;
    popularity?: number;
    genre_ids?: number[];
    character?: string;
    job?: string;
    department?: string;
  }

  const raw = await tmdbFetch<{
    id: number;
    name: string;
    biography?: string;
    birthday?: string | null;
    deathday?: string | null;
    place_of_birth?: string | null;
    known_for_department?: string;
    profile_path?: string | null;
    imdb_id?: string | null;
    also_known_as?: string[];
    combined_credits?: {
      cast?: RawCreditItem[];
      crew?: RawCreditItem[];
    };
  }>(`/person/${personId}`, { language, append_to_response: "combined_credits" }, 15 * 60 * 1000);

  let biography = raw.biography || "";
  if (language !== DEFAULT_LOCALE && !biography) {
    try {
      const enFallback = await tmdbFetch<{ biography?: string }>(
        `/person/${personId}`,
        { language: DEFAULT_LOCALE },
        30 * 60 * 1000
      );
      if (enFallback.biography) biography = enFallback.biography;
    } catch {
      // keep localized response
    }
  }

  const castMap = new Map<string, TmdbPersonCredit>();
  for (const item of raw.combined_credits?.cast || []) {
    if (item.media_type !== "movie" && item.media_type !== "tv") continue;
    const key = `${item.media_type}_${item.id}`;
    const rawDate = (item.media_type === "movie" ? item.release_date : item.first_air_date) || "";
    const existing = castMap.get(key);
    if (!existing) {
      castMap.set(key, {
        tmdbId: item.id,
        mediaType: item.media_type,
        title: (item.media_type === "movie" ? item.title : item.name) || "Untitled",
        overview: item.overview || "",
        posterPath: item.poster_path || null,
        backdropPath: item.backdrop_path || null,
        releaseDate: rawDate,
        releaseYear: rawDate ? rawDate.slice(0, 4) : "",
        tmdbRating: Number((item.vote_average || 0).toFixed(1)),
        popularity: item.popularity || 0,
        genreIds: item.genre_ids || [],
        character: item.character || "",
        roleLabel: item.character ? `as ${item.character}` : "Cast",
        creditKind: "cast",
      });
    }
  }

  const crewMap = new Map<string, TmdbPersonCredit>();
  for (const item of raw.combined_credits?.crew || []) {
    if (item.media_type !== "movie" && item.media_type !== "tv") continue;
    const key = `${item.media_type}_${item.id}`;
    const rawDate = (item.media_type === "movie" ? item.release_date : item.first_air_date) || "";
    const job = item.job || item.department || "Crew";
    const existing = crewMap.get(key);
    if (existing) {
      const jobs = existing.jobs || [];
      if (!jobs.includes(job)) {
        jobs.push(job);
        existing.jobs = jobs;
        existing.roleLabel = jobs.slice(0, 3).join(", ");
      }
    } else {
      crewMap.set(key, {
        tmdbId: item.id,
        mediaType: item.media_type,
        title: (item.media_type === "movie" ? item.title : item.name) || "Untitled",
        overview: item.overview || "",
        posterPath: item.poster_path || null,
        backdropPath: item.backdrop_path || null,
        releaseDate: rawDate,
        releaseYear: rawDate ? rawDate.slice(0, 4) : "",
        tmdbRating: Number((item.vote_average || 0).toFixed(1)),
        popularity: item.popularity || 0,
        genreIds: item.genre_ids || [],
        roleLabel: job,
        creditKind: "crew",
        jobs: [job],
      });
    }
  }

  const sortCredits = (a: TmdbPersonCredit, b: TmdbPersonCredit) =>
    b.popularity - a.popularity || b.releaseYear.localeCompare(a.releaseYear);

  return {
    id: raw.id,
    name: raw.name || "Unknown",
    biography,
    birthday: raw.birthday || null,
    deathday: raw.deathday || null,
    placeOfBirth: raw.place_of_birth || null,
    knownForDepartment: raw.known_for_department || "Acting",
    profilePath: raw.profile_path || null,
    imdbId: raw.imdb_id || null,
    alsoKnownAs: (raw.also_known_as || []).slice(0, 5),
    castCredits: Array.from(castMap.values()).sort(sortCredits),
    crewCredits: Array.from(crewMap.values()).sort(sortCredits),
  };
}

export async function getTmdbSeasonEpisodes(
  tvId: number,
  seasonNumber: number,
  language: AppLocale = DEFAULT_LOCALE
): Promise<TmdbEpisode[]> {
  interface RawSeasonEp {
    id: number;
    season_number: number;
    episode_number: number;
    name: string;
    overview: string;
    air_date: string | null;
    runtime: number | null;
    still_path: string | null;
    vote_average: number;
  }

  const raw = await tmdbFetch<{ episodes?: RawSeasonEp[] }>(
    `/tv/${tvId}/season/${seasonNumber}`,
    { language },
    15 * 60 * 1000
  );

  const episodes = (raw.episodes || []).map((ep) => ({
    id: ep.id,
    seasonNumber: ep.season_number,
    episodeNumber: ep.episode_number,
    name: ep.name || `Episode ${ep.episode_number}`,
    overview: ep.overview || "",
    airDate: ep.air_date || null,
    runtime: ep.runtime || null,
    stillPath: ep.still_path || null,
    voteAverage: Number((ep.vote_average || 0).toFixed(1)),
  }));

  // Fill empty episode overviews from en-GB when localized descriptions are missing
  if (language !== DEFAULT_LOCALE && episodes.some((ep) => !ep.overview)) {
    try {
      const enRaw = await tmdbFetch<{ episodes?: RawSeasonEp[] }>(
        `/tv/${tvId}/season/${seasonNumber}`,
        { language: DEFAULT_LOCALE },
        30 * 60 * 1000
      );
      const enMap = new Map<number, RawSeasonEp>();
      for (const ep of enRaw.episodes || []) {
        enMap.set(ep.episode_number, ep);
      }
      for (const ep of episodes) {
        const fallback = enMap.get(ep.episodeNumber);
        if (!fallback) continue;
        if (!ep.overview && fallback.overview) ep.overview = fallback.overview;
        if (
          (!ep.name || /^Epis[óo]dio\s+\d+$|^Episode\s+\d+$|^Épisode\s+\d+$/i.test(ep.name)) &&
          fallback.name
        ) {
          ep.name = fallback.name;
        }
      }
    } catch {
      // keep localized episodes
    }
  }

  return episodes;
}
