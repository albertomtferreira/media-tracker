"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  BarChart3,
  Bookmark,
  Calendar,
  Check,
  Compass,
  Dice5,
  PlayCircle,
  Sparkles,
  Star,
  Tv,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { CircleActivityCard } from "@/components/CircleActivityCard";
import { MediaCard } from "@/components/MediaCard";
import { saveMediaEntry, updateUserPreferences } from "@/lib/firestore-actions";
import {
  computeTvProgressFromEpisodes,
  episodeKey,
  formatEpisodeLabel,
  isRegularSeasonEpisodeKey,
  tmdbImageUrl,
  todayIsoDate,
} from "@/lib/tracking";
import type {
  ActivityAction,
  MediaEntry,
  TmdbEpisode,
  TmdbMediaSummary,
  TmdbTitleDetail,
} from "@/lib/types";

export default function HomePage() {
  const {
    firebaseUser,
    authLoading,
    profile,
    activeCircle,
    myEntries,
    followedPeople,
    recentActivity,
    openSignInModal,
    openOnboarding,
    getIdToken,
  } = useApp();

  const [trendingPreview, setTrendingPreview] = useState<TmdbMediaSummary[]>([]);
  const [trendingError, setTrendingError] = useState<string | null>(null);
  const [checkingEntryId, setCheckingEntryId] = useState<string | null>(null);

  const [forYouItems, setForYouItems] = useState<TmdbMediaSummary[]>([]);
  const [forYouLoading, setForYouLoading] = useState(false);
  const [forYouOnMyServices, setForYouOnMyServices] = useState(false);
  const [dismissingBanner, setDismissingBanner] = useState(false);

  const hasUserServices = Boolean(
    profile?.streamingServiceIds && profile.streamingServiceIds.length > 0
  );

  // Fetch personalized "Picked for You" recommendations for signed-in users
  useEffect(() => {
    if (!firebaseUser || !profile) {
      setForYouItems([]);
      return;
    }
    let cancelled = false;
    setForYouLoading(true);
    getIdToken()
      .then(async (token) => {
        if (!token || cancelled) return;
        const res = await fetch(
          `/api/tmdb/for-you?page=1&onMyServices=${forYouOnMyServices ? "true" : "false"}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (!res.ok) return;
        const data = (await res.json()) as { results?: TmdbMediaSummary[] };
        if (!cancelled) {
          setForYouItems((data.results || []).slice(0, 6));
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setForYouLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    firebaseUser,
    profile?.uid,
    profile?.region,
    JSON.stringify(profile?.mediaPrefs || {}),
    JSON.stringify(profile?.streamingServiceIds || []),
    forYouOnMyServices,
    getIdToken,
  ]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/tmdb/discover?mode=trending&type=all&page=1")
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Could not load trending titles");
        return (data.results || []) as TmdbMediaSummary[];
      })
      .then((items) => {
        if (!cancelled) setTrendingPreview(items.slice(0, 8));
      })
      .catch((err) => {
        if (!cancelled) {
          setTrendingError(err instanceof Error ? err.message : null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const upNextShows = useMemo(
    () =>
      myEntries.filter(
        (e) =>
          e.mediaType === "tv" &&
          (e.status === "watching" || e.status === "caught_up") &&
          Boolean(e.nextEpisode)
      ),
    [myEntries]
  );

  const continueWatching = useMemo(
    () => myEntries.filter((e) => e.status === "watching"),
    [myEntries]
  );

  const wantToWatchPreview = useMemo(
    () => myEntries.filter((e) => e.status === "want_to_watch").slice(0, 6),
    [myEntries]
  );

  const upcomingFromFollowed = useMemo(() => {
    const map = new Map<
      string,
      {
        tmdbId: number;
        mediaType: "movie" | "tv";
        title: string;
        posterPath: string;
        releaseDate: string;
        people: string[];
      }
    >();
    for (const fp of followedPeople) {
      for (const item of fp.upcomingTitles || []) {
        const key = `${item.mediaType}_${item.tmdbId}`;
        const existing = map.get(key);
        if (existing) {
          if (!existing.people.includes(fp.name)) {
            existing.people.push(fp.name);
          }
        } else {
          map.set(key, {
            tmdbId: item.tmdbId,
            mediaType: item.mediaType,
            title: item.title,
            posterPath: item.posterPath,
            releaseDate: item.releaseDate,
            people: [fp.name],
          });
        }
      }
    }
    return Array.from(map.values())
      .sort((a, b) => a.releaseDate.localeCompare(b.releaseDate))
      .slice(0, 6);
  }, [followedPeople]);

  const handleQuickMarkNextEpisode = async (entry: MediaEntry) => {
    if (!profile || !entry.nextEpisode) return;
    setCheckingEntryId(entry.id);
    try {
      const targetKey = episodeKey(
        entry.nextEpisode.seasonNumber,
        entry.nextEpisode.episodeNumber
      );
      const label = formatEpisodeLabel(
        entry.nextEpisode.seasonNumber,
        entry.nextEpisode.episodeNumber
      );
      const nextWatchedEpisodes = Array.from(
        new Set([...(entry.watchedEpisodes || []), targetKey])
      );

      // Fetch title details & regular seasons to recompute exact Up Next & Caught Up / Watched transition
      const detailRes = await fetch(`/api/tmdb/title/tv/${entry.tmdbId}`);
      if (!detailRes.ok) {
        await saveMediaEntry({
          profile,
          existing: entry,
          tmdbId: entry.tmdbId,
          mediaType: "tv",
          title: entry.title,
          posterPath: entry.posterPath,
          backdropPath: entry.backdropPath,
          releaseYear: entry.releaseYear,
          genres: entry.genres,
          runtimeMinutes: entry.runtimeMinutes,
          tmdbRating: entry.tmdbRating,
          seriesStatus: entry.seriesStatus,
          status: entry.status,
          watchedEpisodes: nextWatchedEpisodes,
          nextEpisode: null,
        });
        return;
      }

      const detail = (await detailRes.json()) as TmdbTitleDetail;
      const regularSeasons = detail.seasons.filter((s) => s.seasonNumber > 0);
      const seasonEpisodes = await Promise.all(
        regularSeasons.map(async (s) => {
          const r = await fetch(`/api/tmdb/title/tv/${entry.tmdbId}/season/${s.seasonNumber}`);
          if (!r.ok) return [] as TmdbEpisode[];
          const d = (await r.json()) as { episodes?: TmdbEpisode[] };
          return d.episodes || [];
        })
      );

      const progress = computeTvProgressFromEpisodes({
        allRegularEpisodes: seasonEpisodes.flat(),
        watchedEpisodes: nextWatchedEpisodes,
        seriesStatus: detail.seriesStatus,
        previousStatus: entry.status,
        trigger: "episode_toggle",
      });

      let activityAction: ActivityAction | null = null;
      if (progress.status === "caught_up") activityAction = "caught_up";
      else if (progress.status === "watched") activityAction = "watched";

      await saveMediaEntry({
        profile,
        existing: entry,
        tmdbId: entry.tmdbId,
        mediaType: "tv",
        title: detail.title,
        posterPath: detail.posterPath,
        backdropPath: detail.backdropPath,
        releaseYear: detail.releaseYear,
        genres: detail.genres.map((g) => g.name),
        runtimeMinutes: detail.runtimeMinutes,
        tmdbRating: detail.tmdbRating,
        seriesStatus: detail.seriesStatus,
        status: progress.status,
        watchedAt:
          progress.status === "watched" || progress.status === "caught_up"
            ? todayIsoDate()
            : entry.watchedAt || "",
        watchedEpisodes: nextWatchedEpisodes,
        airedEpisodesCount: progress.airedEpisodesCount,
        totalSeasons: regularSeasons.length,
        nextEpisode: progress.nextEpisode,
        activityAction,
        episodeLabel: label,
      });
    } finally {
      setCheckingEntryId(null);
    }
  };

  if (authLoading) {
    return (
      <div className="stack-md">
        <div className="skeleton" style={{ height: 180 }} />
        <div className="poster-grid">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="skeleton" style={{ aspectRatio: "2/3" }} />
          ))}
        </div>
      </div>
    );
  }

  // Signed-out visitor landing view (shows real TMDB catalog + Sign in with Google)
  if (!firebaseUser || !profile) {
    return (
      <div>
        <section className="welcome-hero">
          <h1>Track every film and series with your inner circle.</h1>
          <p>
            Search any movie or show, check off episodes with an automatic Up Next queue, see where
            to stream in your region, and share watchlists and ratings with friends and family.
          </p>
          <div className="hero-actions">
            <button
              type="button"
              id="hero-signin-btn"
              className="btn btn-primary"
              onClick={openSignInModal}
            >
              Sign in
            </button>
            <Link href="/discover" className="btn btn-secondary">
              <Compass size={16} /> Explore Movies &amp; Series
            </Link>
          </div>
        </section>

        {trendingError && (
          <div className="alert-banner" role="alert">
            {trendingError}
          </div>
        )}

        {trendingPreview.length > 0 && (
          <section className="section-block">
            <div className="section-head">
              <h2>
                <Sparkles size={18} /> Trending This Week
              </h2>
              <Link href="/discover" className="section-link">
                Browse all
              </Link>
            </div>
            <div className="poster-grid">
              {trendingPreview.map((item) => (
                <MediaCard
                  key={`${item.mediaType}-${item.tmdbId}`}
                  tmdbId={item.tmdbId}
                  mediaType={item.mediaType}
                  title={item.title}
                  overview={item.overview}
                  posterPath={item.posterPath}
                  backdropPath={item.backdropPath}
                  releaseYear={item.releaseYear}
                  tmdbRating={item.tmdbRating}
                />
              ))}
            </div>
          </section>
        )}
      </div>
    );
  }

  const showExistingUserSetupBanner =
    !profile.onboardingCompleted && !profile.onboardingDismissed;

  const handleDismissBanner = async () => {
    setDismissingBanner(true);
    try {
      await updateUserPreferences(profile.uid, { onboardingDismissed: true });
    } finally {
      setDismissingBanner(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Welcome back, {profile.displayName.split(" ")[0]}</h1>
          <p className="page-subtitle">
            Your Up Next queue, personalized picks, and what your circle has been watching.
          </p>
        </div>
        <div className="row-wrap" style={{ gap: 8 }}>
          <Link href="/tonight" className="btn btn-secondary btn-sm">
            <Dice5 size={15} /> Watch Tonight
          </Link>
          <Link href="/calendar" className="btn btn-secondary btn-sm">
            <Calendar size={15} /> Calendar
          </Link>
          <Link href="/stats" className="btn btn-secondary btn-sm">
            <BarChart3 size={15} /> Stats
          </Link>
          <Link href="/discover" className="btn btn-primary btn-sm">
            <Compass size={15} /> Discover
          </Link>
        </div>
      </div>

      {showExistingUserSetupBanner && (
        <div className="onboarding-banner" role="region" aria-label="Personalize your preferences">
          <div>
            <div style={{ fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 6 }}>
              <Sparkles size={16} style={{ color: "var(--accent)" }} /> Personalize ReelCircle
            </div>
            <p className="muted" style={{ margin: "3px 0 0", fontSize: "0.86rem" }}>
              Pick your streaming subscriptions, favorite genres, and circle activity privacy in 3
              quick steps to unlock tailored recommendations.
            </p>
          </div>
          <div className="row-wrap" style={{ gap: 8 }}>
            <button
              type="button"
              id="banner-start-onboarding-btn"
              className="btn btn-primary btn-sm"
              onClick={openOnboarding}
            >
              Start Setup
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={dismissingBanner}
              onClick={() => void handleDismissBanner()}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div className="dashboard-split">
        {/* Main Column */}
        <div>
          {/* Up Next Queue */}
          <section className="section-block">
            <div className="section-head">
              <h2>
                <Tv size={19} /> Up Next
              </h2>
              <Link href="/library" className="section-link">
                My Library
              </Link>
            </div>

            {upNextShows.length === 0 ? (
              <div className="empty-state">
                <h3>Your Up Next queue is clear</h3>
                <p>
                  Start tracking a TV series and tick off an episode — your next unwatched aired
                  episode will appear right here.
                </p>
                <Link href="/discover" className="btn btn-secondary btn-sm">
                  Search TV Series
                </Link>
              </div>
            ) : (
              <div className="up-next-grid">
                {upNextShows.map((entry) => {
                  const ep = entry.nextEpisode!;
                  const still =
                    tmdbImageUrl(ep.stillPath, "w500") ||
                    tmdbImageUrl(entry.backdropPath, "w780") ||
                    tmdbImageUrl(entry.posterPath, "w500");
                  const watchedCount = (entry.watchedEpisodes || []).filter(
                    isRegularSeasonEpisodeKey
                  ).length;

                  return (
                    <article key={entry.id} className="up-next-card">
                      <Link href={`/title/tv/${entry.tmdbId}`} className="up-next-still">
                        {still ? (
                          <img src={still} alt={`${entry.title} ${ep.name}`} />
                        ) : (
                          <div className="poster-placeholder">
                            <Tv size={28} />
                          </div>
                        )}
                        <div className="up-next-still-overlay">
                          <span className="up-next-ep-label tabular">
                            {formatEpisodeLabel(ep.seasonNumber, ep.episodeNumber)}
                          </span>
                          <div className="up-next-show-title">{entry.title}</div>
                          <div className="up-next-ep-name">{ep.name}</div>
                        </div>
                      </Link>
                      <div className="up-next-footer">
                        <span className="muted tabular" style={{ fontSize: "0.8rem" }}>
                          {watchedCount}
                          {entry.airedEpisodesCount ? ` / ${entry.airedEpisodesCount}` : ""} watched
                        </span>
                        <button
                          type="button"
                          id={`up-next-mark-${entry.tmdbId}`}
                          className="btn btn-primary btn-sm"
                          disabled={checkingEntryId === entry.id}
                          onClick={() => void handleQuickMarkNextEpisode(entry)}
                        >
                          <Check size={14} />
                          {checkingEntryId === entry.id ? "Updating..." : "Mark Watched"}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* Continue Watching */}
          <section className="section-block">
            <div className="section-head">
              <h2>
                <PlayCircle size={19} /> Continue Watching
              </h2>
              <Link href="/library" className="section-link">
                See all
              </Link>
            </div>
            {continueWatching.length === 0 ? (
              <div className="empty-state">
                <p>No movies or series currently marked as Watching.</p>
              </div>
            ) : (
              <div className="poster-grid">
                {continueWatching.slice(0, 6).map((entry) => (
                  <MediaCard
                    key={entry.id}
                    tmdbId={entry.tmdbId}
                    mediaType={entry.mediaType}
                    title={entry.title}
                    posterPath={entry.posterPath}
                    releaseYear={entry.releaseYear}
                    tmdbRating={entry.tmdbRating}
                    userRating={entry.rating}
                    status={entry.status}
                    watchedEpisodesCount={(entry.watchedEpisodes || []).filter(
                      isRegularSeasonEpisodeKey
                    ).length}
                    airedEpisodesCount={entry.airedEpisodesCount}
                  />
                ))}
              </div>
            )}
          </section>

          {/* Upcoming from People You Follow */}
          {upcomingFromFollowed.length > 0 && (
            <section className="section-block">
              <div className="section-head">
                <h2>
                  <Sparkles size={18} /> Upcoming from People You Follow
                </h2>
                <Link href="/library?tab=following" className="section-link">
                  Manage Following ({followedPeople.length})
                </Link>
              </div>
              <div className="poster-grid">
                {upcomingFromFollowed.map((item) => (
                  <MediaCard
                    key={`upcoming-${item.mediaType}-${item.tmdbId}`}
                    tmdbId={item.tmdbId}
                    mediaType={item.mediaType}
                    title={item.title}
                    posterPath={item.posterPath}
                    releaseYear={item.releaseDate.slice(0, 4)}
                    subtitle={`${item.releaseDate} · ${item.people.slice(0, 2).join(", ")}`}
                  />
                ))}
              </div>
            </section>
          )}

          {/* Want to Watch Preview */}
          {wantToWatchPreview.length > 0 && (
            <section className="section-block">
              <div className="section-head">
                <h2>
                  <Bookmark size={18} /> On Your Watchlist
                </h2>
                <Link href="/library" className="section-link">
                  View full list
                </Link>
              </div>
              <div className="poster-grid">
                {wantToWatchPreview.map((entry) => (
                  <MediaCard
                    key={entry.id}
                    tmdbId={entry.tmdbId}
                    mediaType={entry.mediaType}
                    title={entry.title}
                    posterPath={entry.posterPath}
                    releaseYear={entry.releaseYear}
                    tmdbRating={entry.tmdbRating}
                    status={entry.status}
                  />
                ))}
              </div>
            </section>
          )}
          {/* Picked for You */}
          <section className="section-block">
            <div className="section-head" style={{ flexWrap: "wrap", gap: 8 }}>
              <h2>
                <Sparkles size={18} /> Picked for You
              </h2>
              <div className="row-wrap" style={{ gap: 8 }}>
                {hasUserServices && (
                  <button
                    type="button"
                    id="home-my-services-toggle"
                    className={`taste-chip ${forYouOnMyServices ? "active" : ""}`}
                    style={{ padding: "4px 10px", fontSize: "0.78rem" }}
                    onClick={() => setForYouOnMyServices((v) => !v)}
                  >
                    <Tv size={12} /> On My Services
                  </button>
                )}
                <Link href="/circle#taste" className="section-link">
                  Tune Taste
                </Link>
                <Link href="/discover?mode=for_you" className="section-link">
                  See all
                </Link>
              </div>
            </div>

            {forYouLoading ? (
              <div className="poster-grid">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="skeleton" style={{ aspectRatio: "2/3" }} />
                ))}
              </div>
            ) : forYouItems.length === 0 ? (
              <div className="surface-card row-between" style={{ flexWrap: "wrap", gap: 10 }}>
                <p className="muted" style={{ margin: 0, fontSize: "0.88rem" }}>
                  {forYouOnMyServices
                    ? "No matches on your selected streaming services right now — try turning off 'On My Services' or adjusting your taste settings."
                    : "Set your favorite genres and languages to get tailored movie and series picks."}
                </p>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={openOnboarding}
                >
                  Set Taste Preferences
                </button>
              </div>
            ) : (
              <div className="poster-grid">
                {forYouItems.map((item) => (
                  <MediaCard
                    key={`${item.mediaType}-${item.tmdbId}`}
                    tmdbId={item.tmdbId}
                    mediaType={item.mediaType}
                    title={item.title}
                    overview={item.overview}
                    posterPath={item.posterPath}
                    backdropPath={item.backdropPath}
                    releaseYear={item.releaseYear}
                    tmdbRating={item.tmdbRating}
                  />
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Friend Activity Feed */}
        <aside className="section-block">
          <div className="section-head">
            <h2>
              <Activity size={18} /> {activeCircle ? `${activeCircle.name} Activity` : "Circle Activity"}
            </h2>
            <Link href="/circle" className="section-link">
              {activeCircle ? "Manage" : "Circles"}
            </Link>
          </div>

          {!activeCircle ? (
            <div className="surface-card stack-sm">
              <p className="muted" style={{ margin: 0, fontSize: "0.88rem" }}>
                You&apos;re not in any circle right now. Create a circle or redeem an invite code to
                share watch activity with friends.
              </p>
              <Link href="/circle" className="btn btn-primary btn-sm" style={{ alignSelf: "flex-start" }}>
                Manage Circles
              </Link>
            </div>
          ) : recentActivity.length === 0 ? (
            <div className="surface-card">
              <p className="muted" style={{ margin: 0, fontSize: "0.88rem" }}>
                Activity from you and friends in <strong>{activeCircle.name}</strong> will appear
                here as you log movies, episodes, ratings, and shared lists.
              </p>
            </div>
          ) : (
            <div className="activity-list">
              {recentActivity.slice(0, 15).map((ev) => (
                <CircleActivityCard
                  key={ev.id}
                  ev={ev}
                  circleId={activeCircle.id}
                />
              ))}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
