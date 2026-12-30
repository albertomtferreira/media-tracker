import type {
  MediaType,
  NextEpisodeInfo,
  TmdbEpisode,
  WatchStatus,
} from "./types";

export const WATCH_STATUS_ORDER: WatchStatus[] = [
  "watching",
  "want_to_watch",
  "caught_up",
  "watched",
  "on_hold",
  "dropped",
];

export const WATCH_STATUS_META: Record<
  WatchStatus,
  { label: string; shortLabel: string; tone: string }
> = {
  want_to_watch: {
    label: "Want to Watch",
    shortLabel: "Watchlist",
    tone: "amber",
  },
  watching: {
    label: "Watching",
    shortLabel: "Watching",
    tone: "emerald",
  },
  caught_up: {
    label: "Caught Up",
    shortLabel: "Caught Up",
    tone: "sky",
  },
  watched: {
    label: "Watched",
    shortLabel: "Watched",
    tone: "gold",
  },
  on_hold: {
    label: "On Hold",
    shortLabel: "On Hold",
    tone: "slate",
  },
  dropped: {
    label: "Dropped",
    shortLabel: "Dropped",
    tone: "crimson",
  },
};

export const STREAMING_REGIONS = [
  { code: "GB", name: "United Kingdom" },
  { code: "US", name: "United States" },
  { code: "IE", name: "Ireland" },
  { code: "CA", name: "Canada" },
  { code: "AU", name: "Australia" },
  { code: "DE", name: "Germany" },
  { code: "FR", name: "France" },
  { code: "ES", name: "Spain" },
  { code: "PT", name: "Portugal" },
  { code: "IT", name: "Italy" },
  { code: "NL", name: "Netherlands" },
  { code: "BR", name: "Brazil" },
  { code: "JP", name: "Japan" },
];

export interface TasteGenreOption {
  key: string;
  label: string;
  movieIds: number[];
  tvIds: number[];
}

export const TASTE_GENRES: TasteGenreOption[] = [
  { key: "action", label: "Action & Adventure", movieIds: [28, 12], tvIds: [10759] },
  { key: "scifi", label: "Sci-Fi", movieIds: [878], tvIds: [10765] },
  { key: "fantasy", label: "Fantasy", movieIds: [14], tvIds: [10765] },
  { key: "drama", label: "Drama", movieIds: [18], tvIds: [18] },
  { key: "comedy", label: "Comedy", movieIds: [35], tvIds: [35] },
  { key: "thriller", label: "Thriller", movieIds: [53], tvIds: [9648, 80] },
  { key: "crime", label: "Crime", movieIds: [80], tvIds: [80] },
  { key: "mystery", label: "Mystery", movieIds: [9648], tvIds: [9648] },
  { key: "horror", label: "Horror", movieIds: [27], tvIds: [9648] },
  { key: "romance", label: "Romance", movieIds: [10749], tvIds: [10749] },
  { key: "animation", label: "Animation", movieIds: [16], tvIds: [16] },
  { key: "documentary", label: "Documentary", movieIds: [99], tvIds: [99] },
  { key: "family", label: "Family", movieIds: [10751], tvIds: [10751] },
  { key: "history", label: "History & War", movieIds: [36, 10752], tvIds: [10768] },
  { key: "music", label: "Music", movieIds: [10402], tvIds: [10402] },
];

export const PREFERRED_LANGUAGES = [
  { code: "en", name: "English" },
  { code: "pt", name: "Portuguese" },
  { code: "es", name: "Spanish" },
  { code: "fr", name: "French" },
  { code: "ko", name: "Korean" },
  { code: "ja", name: "Japanese" },
  { code: "de", name: "German" },
  { code: "it", name: "Italian" },
  { code: "hi", name: "Hindi" },
  { code: "sv", name: "Swedish" },
  { code: "da", name: "Danish" },
  { code: "zh", name: "Chinese" },
];

export const MIN_RATING_OPTIONS = [
  { value: 0, label: "Any rating" },
  { value: 6.5, label: "6.5+ TMDB" },
  { value: 7, label: "7.0+ TMDB" },
  { value: 7.5, label: "7.5+ TMDB" },
];

export const ACTIVITY_REACTIONS = ["🔥", "❤️", "😂", "🤯", "👏", "🍿"] as const;

export function entryDocId(uid: string, mediaType: MediaType, tmdbId: number): string {
  return `${uid}_${mediaType}_${tmdbId}`;
}

export function episodeKey(seasonNumber: number, episodeNumber: number): string {
  return `S${seasonNumber}E${episodeNumber}`;
}

export function formatEpisodeLabel(seasonNumber: number, episodeNumber: number): string {
  return `S${seasonNumber} E${episodeNumber}`;
}

export function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function isEpisodeAired(airDate: string | null | undefined): boolean {
  if (!airDate) return false;
  return airDate <= todayIsoDate();
}

export function isRegularSeasonEpisodeKey(key: string): boolean {
  return /^S[1-9]\d*E\d+$/.test(key);
}

export function isSeriesEnded(seriesStatus?: string): boolean {
  if (!seriesStatus) return false;
  const normalized = seriesStatus.toLowerCase();
  return normalized === "ended" || normalized === "canceled" || normalized === "cancelled";
}

export function computeTvProgressFromEpisodes(params: {
  allRegularEpisodes: TmdbEpisode[];
  watchedEpisodes: string[];
  seriesStatus?: string;
  previousStatus?: WatchStatus;
  trigger: "episode_toggle" | "sync";
}): {
  airedEpisodesCount: number;
  watchedAiredCount: number;
  nextEpisode: NextEpisodeInfo | null;
  status: WatchStatus;
} {
  const watchedSet = new Set(params.watchedEpisodes);
  const regularEpisodes = params.allRegularEpisodes
    .filter((ep) => ep.seasonNumber > 0)
    .sort((a, b) =>
      a.seasonNumber !== b.seasonNumber
        ? a.seasonNumber - b.seasonNumber
        : a.episodeNumber - b.episodeNumber
    );

  const airedRegular = regularEpisodes.filter((ep) => isEpisodeAired(ep.airDate));
  const airedEpisodesCount = airedRegular.length;

  let watchedAiredCount = 0;
  let nextEpisode: NextEpisodeInfo | null = null;

  for (const ep of airedRegular) {
    const key = episodeKey(ep.seasonNumber, ep.episodeNumber);
    if (watchedSet.has(key)) {
      watchedAiredCount += 1;
    } else if (!nextEpisode) {
      nextEpisode = {
        seasonNumber: ep.seasonNumber,
        episodeNumber: ep.episodeNumber,
        name: ep.name,
        airDate: ep.airDate,
        stillPath: ep.stillPath,
      };
    }
  }

  let status: WatchStatus = params.previousStatus || "want_to_watch";

  // Keep explicit manual On Hold / Dropped during background sync; re-evaluate on active episode check
  const preserveManual =
    params.trigger === "sync" &&
    (params.previousStatus === "on_hold" || params.previousStatus === "dropped");

  if (!preserveManual) {
    if (airedEpisodesCount === 0) {
      status = params.previousStatus || "want_to_watch";
    } else if (watchedAiredCount === 0) {
      status = "want_to_watch";
    } else if (watchedAiredCount >= airedEpisodesCount) {
      status = isSeriesEnded(params.seriesStatus) ? "watched" : "caught_up";
    } else {
      status = "watching";
    }
  }

  return {
    airedEpisodesCount,
    watchedAiredCount,
    nextEpisode,
    status,
  };
}

export function tmdbImageUrl(
  path: string | null | undefined,
  size: "w185" | "w342" | "w500" | "w780" | "w1280" | "original" = "w500"
): string | null {
  if (!path) return null;
  return `https://image.tmdb.org/t/p/${size}${path}`;
}

export function formatRelativeTime(iso: string, locale: "en-GB" | "pt-PT" | "fr-FR" | "es-ES" = "en-GB"): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) {
    if (locale === "pt-PT") return "agora mesmo";
    if (locale === "fr-FR") return "à l'instant";
    if (locale === "es-ES") return "ahora mismo";
    return "just now";
  }
  if (mins < 60) {
    if (locale === "pt-PT") return `há ${mins} min`;
    if (locale === "fr-FR") return `il y a ${mins} min`;
    if (locale === "es-ES") return `hace ${mins} min`;
    return `${mins}m ago`;
  }
  const hours = Math.floor(mins / 60);
  if (hours < 24) {
    if (locale === "pt-PT") return `há ${hours} h`;
    if (locale === "fr-FR") return `il y a ${hours} h`;
    if (locale === "es-ES") return `hace ${hours} h`;
    return `${hours}h ago`;
  }
  const days = Math.floor(hours / 24);
  if (days < 7) {
    if (locale === "pt-PT") return `há ${days} d`;
    if (locale === "fr-FR") return `il y a ${days} j`;
    if (locale === "es-ES") return `hace ${days} d`;
    return `${days}d ago`;
  }
  return new Date(iso).toLocaleDateString(locale, {
    day: "numeric",
    month: "short",
  });
}

export const RATING_OPTIONS: number[] = Array.from({ length: 20 }, (_, i) => (i + 1) * 0.5);

export const NICKNAME_MIN_LENGTH = 2;
export const NICKNAME_MAX_LENGTH = 30;

export function getEffectiveNickname(
  user?: { nickname?: string | null; displayName?: string | null } | null,
  fallback = "Member"
): string {
  const custom = user?.nickname?.trim();
  if (custom) return custom;
  const full = user?.displayName?.trim();
  if (full) {
    const first = full.split(/\s+/)[0];
    return first || full;
  }
  return fallback;
}

export function resolveMemberName(
  memberProfiles:
    | Record<string, { nickname?: string | null; displayName?: string | null }>
    | null
    | undefined,
  uid: string | null | undefined,
  fallbackName?: string | null
): string {
  if (uid && memberProfiles?.[uid]) {
    return getEffectiveNickname(memberProfiles[uid], fallbackName || "Member");
  }
  return fallbackName?.trim() || "Member";
}
