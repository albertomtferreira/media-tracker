export type MediaType = "movie" | "tv";

export type WatchStatus =
  | "want_to_watch"
  | "watching"
  | "caught_up"
  | "watched"
  | "on_hold"
  | "dropped";

export type UserRole = "admin" | "member";

export interface UserProfile {
  uid: string;
  displayName: string;
  photoURL?: string;
  role: UserRole;
  region: string;
  createdAt: string;
  updatedAt: string;
}

export interface CircleInvite {
  code: string;
  createdBy: string;
  label?: string;
  maxUses: number;
  usedCount: number;
  revoked: boolean;
  createdAt: string;
  expiresAt?: string;
}

export interface NextEpisodeInfo {
  seasonNumber: number;
  episodeNumber: number;
  name: string;
  airDate?: string | null;
  stillPath?: string | null;
}

export interface MediaEntry {
  id: string;
  ownerId: string;
  ownerName: string;
  ownerPhotoURL?: string;
  tmdbId: number;
  mediaType: MediaType;
  title: string;
  posterPath?: string;
  backdropPath?: string;
  releaseYear?: string;
  genres?: string[];
  runtimeMinutes?: number;
  tmdbRating?: number;
  seriesStatus?: string;
  status: WatchStatus;
  rating?: number | null;
  publicNote?: string;
  hasPrivateNote?: boolean;
  watchedAt?: string;
  watchedEpisodes?: string[];
  airedEpisodesCount?: number;
  totalSeasons?: number;
  nextEpisode?: NextEpisodeInfo | null;
  createdAt: string;
  updatedAt: string;
}

export interface PrivateNote {
  ownerId: string;
  tmdbId: number;
  mediaType: MediaType;
  text: string;
  updatedAt: string;
}

export interface SharedList {
  id: string;
  name: string;
  description?: string;
  ownerId: string;
  memberIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface SharedListItem {
  id: string;
  listId: string;
  tmdbId: number;
  mediaType: MediaType;
  title: string;
  posterPath?: string;
  releaseYear?: string;
  tmdbRating?: number;
  addedBy: string;
  addedByName: string;
  addedAt: string;
}

export type ActivityAction =
  | "started"
  | "watched"
  | "caught_up"
  | "rated"
  | "reviewed"
  | "added_to_watchlist"
  | "added_to_shared_list";

export interface ActivityEvent {
  id: string;
  actorId: string;
  actorName: string;
  actorPhotoURL?: string;
  action: ActivityAction;
  tmdbId: number;
  mediaType: MediaType;
  title: string;
  posterPath?: string;
  rating?: number;
  episodeLabel?: string;
  listName?: string;
  createdAt: string;
}

export interface TmdbMediaSummary {
  tmdbId: number;
  mediaType: MediaType;
  title: string;
  overview: string;
  posterPath: string | null;
  backdropPath: string | null;
  releaseYear: string;
  tmdbRating: number;
  genreIds: number[];
}

export interface TmdbProvider {
  providerId: number;
  providerName: string;
  logoPath: string;
}

export interface TmdbRegionProviders {
  link?: string;
  flatrate: TmdbProvider[];
  rent: TmdbProvider[];
  buy: TmdbProvider[];
  free: TmdbProvider[];
}

export interface TmdbEpisode {
  id: number;
  seasonNumber: number;
  episodeNumber: number;
  name: string;
  overview: string;
  airDate: string | null;
  runtime: number | null;
  stillPath: string | null;
  voteAverage: number;
}

export interface TmdbSeasonSummary {
  id: number;
  seasonNumber: number;
  name: string;
  episodeCount: number;
  airDate: string | null;
  posterPath: string | null;
  overview: string;
}

export interface TmdbCastMember {
  id: number;
  name: string;
  character: string;
  profilePath: string | null;
}

export interface TmdbTitleDetail {
  tmdbId: number;
  mediaType: MediaType;
  title: string;
  tagline: string;
  overview: string;
  posterPath: string | null;
  backdropPath: string | null;
  releaseDate: string;
  releaseYear: string;
  runtimeMinutes: number | null;
  tmdbRating: number;
  voteCount: number;
  genres: { id: number; name: string }[];
  seriesStatus: string;
  numberOfSeasons: number;
  numberOfEpisodes: number;
  seasons: TmdbSeasonSummary[];
  cast: TmdbCastMember[];
  providersByRegion: Record<string, TmdbRegionProviders>;
  trailerKey: string | null;
  recommendations: TmdbMediaSummary[];
}

export interface TmdbGenre {
  id: number;
  name: string;
}
