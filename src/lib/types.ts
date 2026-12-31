export type MediaType = "movie" | "tv";

export type WatchStatus =
  | "want_to_watch"
  | "watching"
  | "caught_up"
  | "watched"
  | "on_hold"
  | "dropped";

export type UserRole = "admin" | "member";

export type NotificationCategory =
  | "episode"
  | "premiere"
  | "streaming"
  | "shared_list"
  | "friend_review"
  | "invite"
  | "person_release"
  | "activity_interaction";

export interface NotificationPrefs {
  pushEnabled: boolean;
  episodes: boolean;
  premieres: boolean;
  streaming: boolean;
  sharedLists: boolean;
  friendReviews: boolean;
  invites: boolean;
  followedPeople: boolean;
  activityInteractions?: boolean;
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  pushEnabled: true,
  episodes: true,
  premieres: true,
  streaming: true,
  sharedLists: true,
  friendReviews: true,
  invites: true,
  followedPeople: true,
  activityInteractions: true,
};

export type MediaFormatFocus = "both" | "movies" | "tv";

export interface MediaPreferences {
  favoriteGenres: string[];
  dislikedGenres: string[];
  formatFocus: MediaFormatFocus;
  languages: string[];
  minRating: number;
}

export const DEFAULT_MEDIA_PREFS: MediaPreferences = {
  favoriteGenres: [],
  dislikedGenres: [],
  formatFocus: "both",
  languages: [],
  minRating: 0,
};

export interface ActivityPrivacyPrefs {
  publishByDefault: boolean;
  disabledCircleIds: string[];
}

export const DEFAULT_ACTIVITY_PRIVACY: ActivityPrivacyPrefs = {
  publishByDefault: true,
  disabledCircleIds: [],
};

export interface CircleMemberSummary {
  uid: string;
  displayName: string;
  nickname?: string;
  photoURL?: string;
  role: UserRole;
  region: string;
  joinedAt: string;
}

export interface Circle {
  id: string;
  name: string;
  description?: string;
  ownerId: string;
  adminIds: string[];
  memberIds: string[];
  memberProfiles: Record<string, CircleMemberSummary>;
  maxMembers: number;
  createdAt: string;
  updatedAt: string;
}

export type AppLocale = "en-GB" | "pt-PT" | "fr-FR" | "es-ES";

export interface UserProfile {
  uid: string;
  displayName: string;
  nickname?: string;
  photoURL?: string;
  role: UserRole;
  region: string;
  language?: AppLocale;
  circleIds?: string[];
  streamingServiceIds?: number[];
  notificationPrefs?: NotificationPrefs;
  mediaPrefs?: MediaPreferences;
  activityPrivacy?: ActivityPrivacyPrefs;
  onboardingCompleted?: boolean;
  onboardingDismissed?: boolean;
  lastSeenAt?: string;
  lastDevice?: "mobile" | "desktop";
  lastTheme?: "dark" | "light";
  isPwa?: boolean;
  authProvider?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CircleInvite {
  code: string;
  circleId: string;
  circleName?: string;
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
  isSpoiler?: boolean;
  hasPrivateNote?: boolean;
  watchedAt?: string;
  watchedEpisodes?: string[];
  airedEpisodesCount?: number;
  totalSeasons?: number;
  nextEpisode?: NextEpisodeInfo | null;
  muted?: boolean;
  notifiedKeys?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface AppNotification {
  id: string;
  recipientId: string;
  category: NotificationCategory;
  title: string;
  body: string;
  titleKey?: string;
  titleParams?: Record<string, string | number>;
  bodyKey?: string;
  bodyParams?: Record<string, string | number>;
  url: string;
  posterPath?: string;
  actorName?: string;
  tmdbId?: number;
  mediaType?: MediaType;
  read: boolean;
  createdAt: string;
}

export interface PushSubscriptionDoc {
  id: string;
  ownerId: string;
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  deviceLabel: string;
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
  circleId?: string;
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
  | "added_to_shared_list"
  | "post"
  | "recommend";

export interface ActivityComment {
  id: string;
  authorId: string;
  authorName: string;
  authorPhotoURL?: string;
  text: string;
  createdAt: string;
}

export interface ActivityEvent {
  id: string;
  circleId?: string;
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
  message?: string;
  isSpoiler?: boolean;
  reactions?: Record<string, string[]>;
  reactionNames?: Record<string, string>;
  commentsCount?: number;
  createdAt: string;
}

export interface CircleHubWatchingItem {
  tmdbId: number;
  mediaType: MediaType;
  title: string;
  posterPath?: string;
  releaseYear?: string;
  tmdbRating?: number;
  watchers: { uid: string; name: string; photoURL?: string }[];
  latestUpdatedAt: string;
}

export interface CircleHubTopRatedItem {
  tmdbId: number;
  mediaType: MediaType;
  title: string;
  posterPath?: string;
  releaseYear?: string;
  avgRating: number;
  raterCount: number;
  raters: { uid: string; name: string; rating: number }[];
  latestUpdatedAt: string;
}

export interface CircleHubMemberBadge {
  uid: string;
  name: string;
  photoURL?: string;
  role: UserRole;
  watchingCount: number;
  matchPercent: number | null;
}

export interface CircleHubPayload {
  circleId: string;
  watchingNow: CircleHubWatchingItem[];
  topRated: CircleHubTopRatedItem[];
  members: CircleHubMemberBadge[];
}

export interface MemberSpotlightPayload {
  uid: string;
  name: string;
  photoURL?: string;
  role: UserRole;
  region: string;
  joinedAt: string;
  matchPercent: number | null;
  overlapCount: number;
  currentlyWatching: MediaEntry[];
  recentRatedReviews: MediaEntry[];
  watchlistOverlaps: {
    tmdbId: number;
    mediaType: MediaType;
    title: string;
    posterPath?: string;
    releaseYear?: string;
  }[];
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

export interface TmdbCrewMember {
  id: number;
  name: string;
  jobs: string[];
  department: string;
  profilePath: string | null;
}

export interface TmdbPersonSummary {
  id: number;
  name: string;
  knownForDepartment: string;
  profilePath: string | null;
  knownForTitles: string[];
}

export type PersonRoleFilter = "all" | "acting" | "crew";

export interface UpcomingPersonTitle {
  tmdbId: number;
  mediaType: MediaType;
  title: string;
  posterPath: string;
  releaseDate: string;
  roleLabel: string;
}

export interface FollowedPerson {
  id: string;
  ownerId: string;
  ownerName: string;
  ownerPhotoURL?: string;
  personId: number;
  name: string;
  profilePath?: string;
  knownForDepartment: string;
  roleFilter: PersonRoleFilter;
  muted: boolean;
  upcomingTitles: UpcomingPersonTitle[];
  knownCreditKeys?: string[];
  notifiedKeys?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface TmdbPersonCredit {
  tmdbId: number;
  mediaType: MediaType;
  title: string;
  overview: string;
  posterPath: string | null;
  backdropPath: string | null;
  releaseDate: string;
  releaseYear: string;
  tmdbRating: number;
  popularity: number;
  genreIds: number[];
  character?: string;
  roleLabel: string;
  creditKind: "cast" | "crew";
  jobs?: string[];
}

export interface TmdbPersonDetail {
  id: number;
  name: string;
  biography: string;
  birthday: string | null;
  deathday: string | null;
  placeOfBirth: string | null;
  knownForDepartment: string;
  profilePath: string | null;
  imdbId: string | null;
  alsoKnownAs: string[];
  castCredits: TmdbPersonCredit[];
  crewCredits: TmdbPersonCredit[];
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
  crew: TmdbCrewMember[];
  providersByRegion: Record<string, TmdbRegionProviders>;
  trailerKey: string | null;
  recommendations: TmdbMediaSummary[];
}

export interface TmdbGenre {
  id: number;
  name: string;
}

export interface CirclePollOption {
  id: string; // e.g., "movie_12345"
  tmdbId: number;
  mediaType: MediaType;
  title: string;
  posterPath?: string;
  releaseYear?: string;
  tmdbRating?: number;
  voterIds: string[];
}

export interface CirclePoll {
  id: string;
  circleId: string;
  title: string;
  createdBy: string;
  createdByName: string;
  status: "open" | "closed";
  options: CirclePollOption[];
  createdAt: string;
  updatedAt: string;
}

export interface WatchTonightSuggestion {
  tmdbId: number;
  mediaType: MediaType;
  title: string;
  posterPath: string | null;
  releaseYear: string;
  tmdbRating: number;
  overview: string;
  wantCount: number;
  wantMemberNames: string[];
  unwatchedByAll: boolean;
  source: "overlap" | "shared_list" | "discover";
}

export interface CircleCompatibilityItem {
  uid: string;
  displayName: string;
  photoURL?: string;
  overlapCount: number;
  ratedOverlapCount: number;
  matchPercent: number | null;
  sharedFavorites: {
    tmdbId: number;
    mediaType: MediaType;
    title: string;
    posterPath?: string;
    myRating?: number | null;
    theirRating?: number | null;
  }[];
}

export interface WatchStatsPayload {
  totalWatchedMovies: number;
  totalWatchedSeries: number;
  totalEpisodesWatched: number;
  totalHoursWatched: number;
  averageRating: number | null;
  ratedCount: number;
  topGenres: { name: string; count: number }[];
  ratingHistogram: { bucket: string; count: number }[];
  monthlyActivity: { month: string; label: string; count: number }[];
  topPeople: {
    personId: number;
    name: string;
    profilePath?: string;
    knownForDepartment: string;
    upcomingCount: number;
  }[];
  compatibility: CircleCompatibilityItem[];
}

export type CalendarEventKind = "episode" | "movie_release" | "followed_person";

export interface CalendarEventItem {
  id: string;
  date: string; // YYYY-MM-DD
  kind: CalendarEventKind;
  tmdbId: number;
  mediaType: MediaType;
  title: string;
  subtitle: string;
  posterPath?: string;
  personName?: string;
  personId?: number;
}

export type AnalyticsRange = "7d" | "30d" | "90d" | "all";

export type AnalyticsFeatureName =
  | "hover_quick_mark"
  | "circle_post"
  | "circle_recommend"
  | "spoiler_post"
  | "reaction"
  | "comment"
  | "poll_create"
  | "poll_vote"
  | "shared_list_create"
  | "shared_list_add"
  | "watched_together"
  | "person_follow"
  | "taste_filter"
  | "watch_tonight_spin"
  | "push_enable"
  | "entry_save";

export interface AnalyticsTrackEvent {
  type: "page_view" | "feature" | "search";
  route?: string;
  feature?: AnalyticsFeatureName;
  query?: string;
}

export interface AnalyticsDailyPoint {
  date: string; // YYYY-MM-DD
  activeUsers: number;
  pageViews: number;
  signups: number;
  searches: number;
  apiErrors: number;
}

export interface AnalyticsUserRow {
  uid: string;
  name: string;
  role: UserRole;
  circlesCount: number;
  trackedEntries: number;
  watchedCount: number;
  episodesLogged: number;
  ratedCount: number;
  followedPeople: number;
  pushEnabled: boolean;
  pushDevices: number;
  onboardingCompleted: boolean;
  locale: string;
  region: string;
  device: "mobile" | "desktop" | "unknown";
  isPwa: boolean;
  theme: "dark" | "light" | "unknown";
  authProvider: string;
  createdAt: string;
  lastSeenAt: string | null;
}

export interface AnalyticsCircleRow {
  id: string;
  name: string;
  memberCount: number;
  maxMembers: number;
  capacityPct: number;
  activityCount: number;
  postsCount: number;
  spoilerPostsCount: number;
  reactionsCount: number;
  commentsCount: number;
  pollsCount: number;
  votesCount: number;
  sharedListsCount: number;
  lastActivityAt: string | null;
  createdAt: string;
}

export interface AnalyticsCronRun {
  id: string;
  startedAt: string;
  durationMs: number;
  ok: boolean;
  usersChecked: number;
  entriesRefreshed: number;
  peopleChecked: number;
  notificationsSent: number;
  expiredCleaned: number;
  errorMessage?: string;
}

export interface OwnerAnalyticsPayload {
  generatedAt: string;
  range: AnalyticsRange;
  excludeOwner: boolean;
  ownerUid: string;
  growth: {
    totalUsers: number;
    newUsersInRange: number;
    dau: number;
    wau: number;
    mau: number;
    stickinessPct: number;
    onboardingCompletedCount: number;
    onboardingRatePct: number;
    invitesCreated: number;
    invitesRedeemed: number;
    inviteConversionPct: number;
    dailySeries: AnalyticsDailyPoint[];
  };
  traffic: {
    totalPageViews: number;
    totalSearches: number;
    totalFeatureEvents: number;
    topRoutes: { route: string; views: number }[];
    featureAdoption: { feature: string; count: number }[];
    topSearches: { query: string; count: number }[];
  };
  content: {
    totalEntries: number;
    moviesCount: number;
    seriesCount: number;
    totalEpisodesLogged: number;
    totalWatchHours: number;
    totalRated: number;
    avgGlobalRating: number | null;
    statusBreakdown: { status: WatchStatus; count: number }[];
    ratingHistogram: { bucket: string; count: number }[];
    topTitles: {
      tmdbId: number;
      mediaType: MediaType;
      title: string;
      posterPath?: string;
      trackerCount: number;
      watchedCount: number;
      avgRating: number | null;
    }[];
    topGenres: { name: string; count: number }[];
    topFollowedPeople: {
      personId: number;
      name: string;
      profilePath?: string;
      department: string;
      followers: number;
    }[];
  };
  social: {
    totalCircles: number;
    avgMembersPerCircle: number;
    avgCapacityPct: number;
    totalActivityEvents: number;
    postsCount: number;
    recommendationsCount: number;
    spoilerPostsCount: number;
    reviewsCount: number;
    totalReactions: number;
    totalComments: number;
    totalPolls: number;
    totalPollVotes: number;
    totalSharedLists: number;
    totalSharedListItems: number;
    activityByAction: { action: string; count: number }[];
    circles: AnalyticsCircleRow[];
  };
  audience: {
    locales: { name: string; count: number }[];
    regions: { name: string; count: number }[];
    streamingServices: { id: number; count: number }[];
    authProviders: { name: string; count: number }[];
    themes: { name: string; count: number }[];
    devices: { name: string; count: number }[];
    pwaInstalledCount: number;
    pwaRatePct: number;
    pushOptInUsers: number;
    pushOptInPct: number;
    totalPushDevices: number;
    totalNotifications: number;
    unreadNotifications: number;
    notificationReadRatePct: number;
    notificationsByCategory: {
      category: NotificationCategory;
      total: number;
      read: number;
      readPct: number;
    }[];
  };
  system: {
    users: AnalyticsUserRow[];
    cronRuns: AnalyticsCronRun[];
    totalApiErrorsInRange: number;
    apiErrorsByRoute: { route: string; count: number }[];
    collectionCounts: {
      users: number;
      circles: number;
      entries: number;
      sharedLists: number;
      followedPeople: number;
      notifications: number;
      pushSubscriptions: number;
      invites: number;
      analyticsDailyDocs: number;
    };
  };
}

