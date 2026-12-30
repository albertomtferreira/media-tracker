"use client";

import React from "react";
import Link from "next/link";
import { Film, Star, Tv } from "lucide-react";
import { tmdbImageUrl, WATCH_STATUS_META } from "@/lib/tracking";
import type { MediaType, WatchStatus } from "@/lib/types";

interface MediaCardProps {
  tmdbId: number;
  mediaType: MediaType;
  title: string;
  posterPath?: string | null;
  releaseYear?: string;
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
  posterPath,
  releaseYear,
  tmdbRating,
  userRating,
  status,
  watchedEpisodesCount,
  airedEpisodesCount,
  subtitle,
}: MediaCardProps) {
  const posterUrl = tmdbImageUrl(posterPath, "w342");
  const statusMeta = status ? WATCH_STATUS_META[status] : null;
  const showProgress =
    mediaType === "tv" &&
    typeof airedEpisodesCount === "number" &&
    airedEpisodesCount > 0 &&
    typeof watchedEpisodesCount === "number" &&
    watchedEpisodesCount > 0;
  const progressPct = showProgress
    ? Math.min(100, Math.round((watchedEpisodesCount / airedEpisodesCount) * 100))
    : 0;

  return (
    <Link href={`/title/${mediaType}/${tmdbId}`} className="media-card">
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
        <span className="media-type-chip">{mediaType === "tv" ? "Series" : "Movie"}</span>
        {typeof userRating === "number" && userRating > 0 ? (
          <span className="media-rating-chip tabular" title="Your rating">
            <Star size={11} fill="currentColor" />
            {userRating.toFixed(1)}
          </span>
        ) : typeof tmdbRating === "number" && tmdbRating > 0 ? (
          <span className="media-rating-chip tabular" title="TMDB rating">
            <Star size={11} fill="currentColor" />
            {tmdbRating.toFixed(1)}
          </span>
        ) : null}
      </div>

      <div className="media-card-body">
        <div className="media-card-title">{title}</div>
        {subtitle && <div className="muted" style={{ fontSize: "0.78rem" }}>{subtitle}</div>}
        {statusMeta && (
          <div>
            <span className={`status-badge tone-${statusMeta.tone}`}>
              {statusMeta.shortLabel}
            </span>
          </div>
        )}
        {showProgress && (
          <div className="stack-sm" style={{ gap: 4 }}>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${progressPct}%` }} />
            </div>
            <span className="muted tabular" style={{ fontSize: "0.72rem" }}>
              {watchedEpisodesCount}/{airedEpisodesCount} aired eps
            </span>
          </div>
        )}
        <div className="media-card-meta">
          <span className="tabular">{releaseYear || "TBA"}</span>
          {typeof userRating === "number" && userRating > 0 && (
            <span className="tabular" style={{ color: "var(--accent)", fontWeight: 600 }}>
              You: {userRating}/10
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}
