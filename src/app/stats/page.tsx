"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  BarChart3,
  Clock,
  Film,
  HeartHandshake,
  Sparkles,
  Star,
  Tv,
  UserCheck,
  Users,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { tmdbImageUrl } from "@/lib/tracking";
import type { WatchStatsPayload } from "@/lib/types";

export default function StatsPage() {
  const {
    firebaseUser,
    authLoading,
    profile,
    activeCircle,
    openSignInModal,
    getIdToken,
  } = useApp();

  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState<string>("all");
  const [stats, setStats] = useState<WatchStatsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!firebaseUser || !profile) {
      setStats(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);

    getIdToken()
      .then(async (token) => {
        if (!token || cancelled) return;
        const params = new URLSearchParams({ year });
        if (activeCircle?.id) params.set("circleId", activeCircle.id);
        const res = await fetch(`/api/stats?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Could not load stats");
        if (!cancelled) setStats(data as WatchStatsPayload);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load watch stats");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [firebaseUser, profile?.uid, activeCircle?.id, year, getIdToken]);

  if (!authLoading && !firebaseUser) {
    return (
      <div className="empty-state">
        <BarChart3 size={32} className="muted" />
        <h1>Watch Stats &amp; Circle Compatibility</h1>
        <p>
          Sign in to explore your watch hours, top genres, rating breakdown, and taste match with
          friends in your circles.
        </p>
        <button type="button" className="btn btn-primary" onClick={openSignInModal}>
          Sign in
        </button>
      </div>
    );
  }

  const maxGenreCount = Math.max(1, ...(stats?.topGenres.map((g) => g.count) || [1]));
  const maxBucketCount = Math.max(1, ...(stats?.ratingHistogram.map((b) => b.count) || [1]));
  const maxMonthlyCount = Math.max(1, ...(stats?.monthlyActivity.map((m) => m.count) || [1]));

  return (
    <div className="stack-md">
      <div className="page-header">
        <div>
          <h1 style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
            <BarChart3 size={25} style={{ color: "var(--accent)" }} /> Watch Stats &amp; Taste Match
          </h1>
          <p className="page-subtitle">
            Your personal viewing breakdown and taste compatibility
            {activeCircle ? ` with "${activeCircle.name}"` : ""}.
          </p>
        </div>

        <div className="pill-group" role="group" aria-label="Time range">
          {(["all", String(currentYear), String(currentYear - 1)] as const).map((y) => (
            <button
              key={y}
              type="button"
              className={`pill-btn ${year === y ? "active" : ""}`}
              onClick={() => setYear(y)}
            >
              {y === "all" ? "All Time" : y}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="alert-banner" role="alert">
          {error}
        </div>
      )}

      {loading || !stats ? (
        <div className="stack-md">
          <div className="stats-kpi-grid">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="skeleton" style={{ height: 106 }} />
            ))}
          </div>
          <div className="skeleton" style={{ height: 240 }} />
        </div>
      ) : (
        <>
          {/* Hero KPI Grid */}
          <div className="stats-kpi-grid">
            <div className="surface-card stats-kpi-card">
              <div className="stats-kpi-icon">
                <Clock size={18} />
              </div>
              <div className="stats-kpi-value tabular">{stats.totalHoursWatched}h</div>
              <div className="muted" style={{ fontSize: "0.8rem" }}>
                Total Time Watched
              </div>
            </div>

            <div className="surface-card stats-kpi-card">
              <div className="stats-kpi-icon">
                <Film size={18} />
              </div>
              <div className="stats-kpi-value tabular">{stats.totalWatchedMovies}</div>
              <div className="muted" style={{ fontSize: "0.8rem" }}>
                Movies Finished
              </div>
            </div>

            <div className="surface-card stats-kpi-card">
              <div className="stats-kpi-icon">
                <Tv size={18} />
              </div>
              <div className="stats-kpi-value tabular">{stats.totalEpisodesWatched}</div>
              <div className="muted" style={{ fontSize: "0.8rem" }}>
                Episodes Logged ({stats.totalWatchedSeries} series)
              </div>
            </div>

            <div className="surface-card stats-kpi-card">
              <div className="stats-kpi-icon">
                <Star size={18} />
              </div>
              <div className="stats-kpi-value tabular">
                {stats.averageRating !== null ? `${stats.averageRating}/10` : "—"}
              </div>
              <div className="muted" style={{ fontSize: "0.8rem" }}>
                Avg Rating ({stats.ratedCount} rated)
              </div>
            </div>
          </div>

          <div className="detail-grid">
            {/* Left: Genres, Rating Histogram & Monthly Rhythm */}
            <div className="stack-md">
              {/* Top Genres */}
              <section className="surface-card stack-md">
                <h2 style={{ fontSize: "1.12rem", display: "inline-flex", alignItems: "center", gap: 8 }}>
                  <Sparkles size={17} style={{ color: "var(--accent)" }} /> Top Genres
                </h2>
                {stats.topGenres.length === 0 ? (
                  <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                    Log a few movies or series to see your favorite genres here.
                  </p>
                ) : (
                  <div className="stack-sm">
                    {stats.topGenres.map((g) => (
                      <div key={g.name} className="stats-bar-row">
                        <div className="row-between" style={{ fontSize: "0.85rem" }}>
                          <span style={{ fontWeight: 600 }}>{g.name}</span>
                          <span className="muted tabular">{g.count}</span>
                        </div>
                        <div className="capacity-track">
                          <div
                            className="capacity-fill"
                            style={{ width: `${Math.round((g.count / maxGenreCount) * 100)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Rating Distribution Histogram */}
              <section className="surface-card stack-md">
                <h2 style={{ fontSize: "1.12rem", display: "inline-flex", alignItems: "center", gap: 8 }}>
                  <Star size={17} style={{ color: "var(--accent)" }} /> Rating Distribution
                </h2>
                <div className="stats-histogram" role="img" aria-label="Rating histogram from 1 to 10">
                  {stats.ratingHistogram.map((b) => {
                    const heightPct = b.count > 0 ? Math.max(10, Math.round((b.count / maxBucketCount) * 100)) : 3;
                    return (
                      <div key={b.bucket} className="stats-hist-col" title={`${b.bucket}/10: ${b.count} titles`}>
                        <div className="stats-hist-count tabular">{b.count > 0 ? b.count : ""}</div>
                        <div className="stats-hist-bar-wrap">
                          <div
                            className={`stats-hist-bar ${b.count > 0 ? "filled" : ""}`}
                            style={{ height: `${heightPct}%` }}
                          />
                        </div>
                        <div className="stats-hist-label tabular">{b.bucket}</div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Monthly Rhythm */}
              <section className="surface-card stack-md">
                <h2 style={{ fontSize: "1.12rem" }}>Last 12 Months Activity</h2>
                <div className="stats-histogram">
                  {stats.monthlyActivity.map((m) => {
                    const heightPct = m.count > 0 ? Math.max(12, Math.round((m.count / maxMonthlyCount) * 100)) : 4;
                    return (
                      <div key={m.month} className="stats-hist-col" title={`${m.month}: ${m.count} completed`}>
                        <div className="stats-hist-count tabular">{m.count > 0 ? m.count : ""}</div>
                        <div className="stats-hist-bar-wrap">
                          <div
                            className={`stats-hist-bar monthly ${m.count > 0 ? "filled" : ""}`}
                            style={{ height: `${heightPct}%` }}
                          />
                        </div>
                        <div className="stats-hist-label">{m.label}</div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>

            {/* Right: Circle Compatibility & Followed Talent */}
            <aside className="stack-md">
              <section className="surface-card stack-md">
                <div className="row-between">
                  <h2 style={{ fontSize: "1.12rem", display: "inline-flex", alignItems: "center", gap: 8 }}>
                    <HeartHandshake size={18} style={{ color: "var(--emerald)" }} /> Taste Match
                  </h2>
                  {activeCircle && (
                    <span className="status-badge tone-sky">{activeCircle.name}</span>
                  )}
                </div>

                {!activeCircle ? (
                  <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                    Join or create a circle to compare taste compatibility with friends.
                  </p>
                ) : stats.compatibility.length === 0 ? (
                  <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                    Invite friends to <strong>{activeCircle.name}</strong> to see your Taste Match
                    scores!
                  </p>
                ) : (
                  <div className="stack-sm">
                    {stats.compatibility.map((friend) => (
                      <div key={friend.uid} className="friend-card stack-sm">
                        <div className="friend-card-head">
                          <div className="friend-identity">
                            {friend.photoURL ? (
                              <img
                                src={friend.photoURL}
                                alt={friend.displayName}
                                className="avatar-img avatar-sm"
                              />
                            ) : (
                              <span className="avatar-fallback avatar-sm">
                                {friend.displayName[0]?.toUpperCase() || "F"}
                              </span>
                            )}
                            <div>
                              <div style={{ fontWeight: 600 }}>{friend.displayName}</div>
                              <div className="muted" style={{ fontSize: "0.75rem" }}>
                                {friend.overlapCount} shared title
                                {friend.overlapCount === 1 ? "" : "s"}
                                {friend.ratedOverlapCount > 0
                                  ? ` · ${friend.ratedOverlapCount} both rated`
                                  : ""}
                              </div>
                            </div>
                          </div>

                          <span
                            className={`status-badge tabular ${
                              friend.matchPercent === null
                                ? "tone-slate"
                                : friend.matchPercent >= 75
                                ? "tone-emerald"
                                : friend.matchPercent >= 50
                                ? "tone-amber"
                                : "tone-sky"
                            }`}
                          >
                            {friend.matchPercent !== null ? `${friend.matchPercent}% Match` : "New"}
                          </span>
                        </div>

                        {friend.sharedFavorites.length > 0 && (
                          <div className="stack-sm" style={{ gap: 4 }}>
                            <div className="muted" style={{ fontSize: "0.72rem", fontWeight: 600 }}>
                              BOTH LOVED
                            </div>
                            <div className="row-wrap" style={{ gap: 6 }}>
                              {friend.sharedFavorites.map((fav) => (
                                <Link
                                  key={`${fav.mediaType}_${fav.tmdbId}`}
                                  href={`/title/${fav.mediaType}/${fav.tmdbId}`}
                                  className="genre-chip"
                                >
                                  {fav.title}
                                </Link>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {stats.topPeople.length > 0 && (
                <section className="surface-card stack-md">
                  <h2 style={{ fontSize: "1.08rem", display: "inline-flex", alignItems: "center", gap: 8 }}>
                    <UserCheck size={17} style={{ color: "var(--accent)" }} /> Followed Talent ({stats.topPeople.length})
                  </h2>
                  <div className="stack-sm">
                    {stats.topPeople.map((p) => {
                      const img = tmdbImageUrl(p.profilePath, "w185");
                      return (
                        <Link
                          key={p.personId}
                          href={`/person/${p.personId}`}
                          className="friend-card row-between"
                        >
                          <div className="friend-identity">
                            {img ? (
                              <img src={img} alt={p.name} className="avatar-img avatar-sm" />
                            ) : (
                              <span className="avatar-fallback avatar-sm">
                                {p.name[0]?.toUpperCase() || "P"}
                              </span>
                            )}
                            <div>
                              <div style={{ fontWeight: 600, fontSize: "0.88rem" }}>{p.name}</div>
                              <div className="muted" style={{ fontSize: "0.74rem" }}>
                                {p.knownForDepartment}
                              </div>
                            </div>
                          </div>
                          {p.upcomingCount > 0 && (
                            <span className="status-badge tone-amber">
                              {p.upcomingCount} upcoming
                            </span>
                          )}
                        </Link>
                      );
                    })}
                  </div>
                </section>
              )}
            </aside>
          </div>
        </>
      )}
    </div>
  );
}
