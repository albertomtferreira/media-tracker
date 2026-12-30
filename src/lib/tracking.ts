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

export function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
  });
}

export const RATING_OPTIONS: number[] = Array.from({ length: 20 }, (_, i) => (i + 1) * 0.5);
