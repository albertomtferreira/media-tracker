"use client";

import React, { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Bookmark, Check, Film, Play, Star, Tv } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { trackFeature } from "@/lib/analytics-client";
import { saveMediaEntry } from "@/lib/firestore-actions";
import { getLocalizedStatusLabel } from "@/lib/i18n";
import {
  entryDocId,
  isRegularSeasonEpisodeKey,
  tmdbImageUrl,
  todayIsoDate,
  WATCH_STATUS_META,
} from "@/lib/tracking";
import type { ActivityAction, MediaType, TmdbTitleDetail, WatchStatus } from "@/lib/types";

const overviewCache = new Map<string, { overview: string; genres: string[]; runtimeMinutes: number | null }>();

interface MediaCardProps {
  tmdbId: number;
  mediaType: MediaType;
  title: string;
  overview?: string;
  posterPath?: string | null;
  backdropPath?: string | null;
  releaseYear?: string;
  genres?: string[];
  tmdbRating?: number;
  userRating?: number | null;
  status?: WatchStatus;
  watchedEpisodesCount?: number;
  airedEpisodesCount?: number;
  subtitle?: string;
}

export function MediaCard({
  tmdbId,
  mediaType,
  title,
  overview,
  posterPath,
  backdropPath,
  releaseYear,
  genres,
  tmdbRating,
  userRating,
  status,
  watchedEpisodesCount,
  airedEpisodesCount,
  subtitle,
}: MediaCardProps) {
  const { firebaseUser, profile, myEntries, openSignInModal, locale, t } = useApp();
  const [busyStatus, setBusyStatus] = useState<WatchStatus | null>(null);
  const [justSaved, setJustSaved] = useState<WatchStatus | null>(null);
  const [fetchedInfo, setFetchedInfo] = useState<{
    overview: string;
    genres: string[];
    runtimeMinutes: number | null;
  } | null>(null);
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const liveEntry = useMemo(() => {
    if (!profile) return null;
    return myEntries.find((e) => e.id === entryDocId(profile.uid, mediaType, tmdbId)) || null;
  }, [myEntries, profile, mediaType, tmdbId]);

  const effectiveStatus = liveEntry?.status ?? status;
  const effectiveUserRating = liveEntry?.rating ?? userRating;
  const effectiveWatchedEps =
    liveEntry?.watchedEpisodes
      ? liveEntry.watchedEpisodes.filter(isRegularSeasonEpisodeKey).length
      : watchedEpisodesCount;
  const effectiveAiredEps = liveEntry?.airedEpisodesCount ?? airedEpisodesCount;
  const effectiveOverview = overview || fetchedInfo?.overview || "";
  const effectiveGenres =
    (genres && genres.length > 0 ? genres : liveEntry?.genres?.length ? liveEntry.genres : fetchedInfo?.genres) ||
    [];

  const posterUrl = tmdbImageUrl(posterPath, "w342");
  const statusMeta = effectiveStatus ? WATCH_STATUS_META[effectiveStatus] : null;
  const showProgress =
    mediaType === "tv" &&
    typeof effectiveAiredEps === "number" &&
    effectiveAiredEps > 0 &&
    typeof effectiveWatchedEps === "number" &&
    effectiveWatchedEps > 0;
  const progressPct = showProgress
    ? Math.min(100, Math.round((effectiveWatchedEps / effectiveAiredEps) * 100))
    : 0;

  const handleMouseEnter = () => {
    if (effectiveOverview) return;
    const cacheKey = `${locale}_${mediaType}_${tmdbId}`;
    const cached = overviewCache.get(cacheKey);
    if (cached) {
      setFetchedInfo(cached);
      return;
    }
    hoverTimerRef.current = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/tmdb/title/${mediaType}/${tmdbId}?lang=${encodeURIComponent(locale)}`
        );
        if (!res.ok) return;
        const data = (await res.json()) as TmdbTitleDetail;
        const info = {
          overview: data.overview || "",
          genres: (data.genres || []).map((g) => g.name).slice(0, 3),
          runtimeMinutes: data.runtimeMinutes,
        };
        overviewCache.set(cacheKey, info);
        setFetchedInfo(info);
      } catch {
        // Ignore hover preview errors silently
      }
    }, 280);
  };

  const handleMouseLeave = () => {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  };

  const handleQuickStatus = async (
    e: React.MouseEvent,
    targetStatus: WatchStatus
  ) => {
    e.preventDefault();
    e.stopPropagation();

    if (!firebaseUser) {
      openSignInModal();
      return;
    }
    if (!profile) return;

    setBusyStatus(targetStatus);
    setJustSaved(null);
    trackFeature("hover_quick_mark");
    try {
      const activityAction: ActivityAction =
        targetStatus === "watched"
          ? "watched"
          : targetStatus === "watching"
          ? "started"
          : "added_to_watchlist";

      await saveMediaEntry({
        profile,
        existing: liveEntry,
        tmdbId,
        mediaType,
        title,
        posterPath: posterPath || liveEntry?.posterPath || "",
        backdropPath: backdropPath || liveEntry?.backdropPath || "",
        releaseYear: releaseYear || liveEntry?.releaseYear || "",
        genres: effectiveGenres,
        runtimeMinutes: fetchedInfo?.runtimeMinutes ?? liveEntry?.runtimeMinutes ?? 0,
        tmdbRating: tmdbRating ?? liveEntry?.tmdbRating ?? 0,
        status: targetStatus,
        watchedAt: targetStatus === "watched" ? liveEntry?.watchedAt || todayIsoDate() : liveEntry?.watchedAt || "",
        activityAction,
      });

      setJustSaved(targetStatus);
      setTimeout(() => setJustSaved(null), 1800);
    } finally {
      setBusyStatus(null);
    }
  };

  return (
    <Link
      href={`/title/${mediaType}/${tmdbId}`}
      className="media-card"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      <div className="media-poster-wrap">
        {posterUrl ? (
          <img
            src={posterUrl}
            alt={title}
            className="media-poster-img"
            loading="lazy"
          />
        ) : (
          <div className="poster-placeholder">
            {mediaType === "tv" ? <Tv size={28} /> : <Film size={28} />}
            <span>{title}</span>
          </div>
        )}
        <span className="media-type-chip">
          {mediaType === "tv" ? t("common.tv") : t("common.movie")}
        </span>
        {typeof effectiveUserRating === "number" && effectiveUserRating > 0 ? (
          <span className="media-rating-chip tabular" title={t("title.myRating")}>
            <Star size={11} fill="currentColor" />
            {effectiveUserRating.toFixed(1)}
          </span>
        ) : typeof tmdbRating === "number" && tmdbRating > 0 ? (
          <span className="media-rating-chip tabular" title="TMDB">
            <Star size={11} fill="currentColor" />
            {tmdbRating.toFixed(1)}
          </span>
        ) : null}

        {/* Desktop Hover Snapshot & Quick Actions Overlay */}
        <div className="card-hover-overlay">
          <div className="card-hover-top">
            <div className="card-hover-title">{title}</div>
            <div className="card-hover-meta tabular">
              <span>{releaseYear || "TBA"}</span>
              {typeof tmdbRating === "number" && tmdbRating > 0 && (
                <span className="card-hover-score">
                  <Star size={11} fill="currentColor" /> {tmdbRating.toFixed(1)}
                </span>
              )}
            </div>
            {effectiveGenres.length > 0 && (
              <div className="card-hover-genres">
                {effectiveGenres.slice(0, 3).join(" · ")}
              </div>
            )}
          </div>

          <p className="card-hover-overview">
            {effectiveOverview || t("card.viewDetails")}
          </p>

          <div className="card-hover-actions">
            <button
              type="button"
              className={`quick-btn quick-btn-watched ${
                effectiveStatus === "watched" ? "is-active" : ""
              }`}
              disabled={busyStatus !== null}
              onClick={(e) => void handleQuickStatus(e, "watched")}
              title={t("home.markWatched")}
            >
              <Check size={13} strokeWidth={2.6} />
              <span>
                {busyStatus === "watched"
                  ? t("common.saving")
                  : justSaved === "watched"
                  ? t("common.saved")
                  : effectiveStatus === "watched"
                  ? t("card.watched")
                  : t("home.markWatched")}
              </span>
            </button>

            <button
              type="button"
              className={`quick-icon-btn ${
                effectiveStatus === "watching" ? "is-active" : ""
              }`}
              disabled={busyStatus !== null}
              onClick={(e) => void handleQuickStatus(e, "watching")}
              title={t("card.watching")}
              aria-label={t("card.watching")}
            >
              <Play size={13} />
            </button>

            <button
              type="button"
              className={`quick-icon-btn ${
                effectiveStatus === "want_to_watch" ? "is-active" : ""
              }`}
              disabled={busyStatus !== null}
              onClick={(e) => void handleQuickStatus(e, "want_to_watch")}
              title={t("card.watchlist")}
              aria-label={t("card.watchlist")}
            >
              <Bookmark size={13} />
            </button>
          </div>
        </div>
      </div>

      <div className="media-card-body">
        <div className="media-card-title">{title}</div>
        {subtitle && (
          <div className="muted card-subtitle-clamp" style={{ fontSize: "0.78rem" }}>
            {subtitle}
          </div>
        )}
        {statusMeta && effectiveStatus && (
          <div>
            <span className={`status-badge tone-${statusMeta.tone}`}>
              {getLocalizedStatusLabel(locale, effectiveStatus, true)}
            </span>
          </div>
        )}
        {showProgress && (
          <div className="stack-sm" style={{ gap: 4 }}>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${progressPct}%` }} />
            </div>
            <span className="muted tabular" style={{ fontSize: "0.72rem" }}>
              {effectiveWatchedEps}/{effectiveAiredEps} {t("home.watchedCount")}
            </span>
          </div>
        )}
        <div className="media-card-meta">
          <span className="tabular">{releaseYear || "TBA"}</span>
          {typeof effectiveUserRating === "number" && effectiveUserRating > 0 && (
            <span className="tabular" style={{ color: "var(--accent)", fontWeight: 600 }}>
              ★ {effectiveUserRating}/10
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}
