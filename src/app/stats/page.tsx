"use client";

import React, { useEffect, useMemo, useState } from "react";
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
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { getLocalizedDepartment, getLocalizedGenreName } from "@/lib/i18n";
import { tmdbImageUrl } from "@/lib/tracking";
import type { WatchStatsPayload } from "@/lib/types";

function formatMonthShort(ym: string, locale: string, fallback: string): string {
  const parts = ym.split("-");
  if (parts.length !== 2) return fallback;
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  if (!Number.isFinite(year) || !Number.isFinite(month)) return fallback;
  const d = new Date(Date.UTC(year, month - 1, 1));
  try {
    return d.toLocaleDateString(locale, { month: "short", timeZone: "UTC" });
  } catch {
    return fallback;
  }
}

export default function StatsPage() {
  const {
    firebaseUser,
    authLoading,
    profile,
    activeCircle,
    openSignInModal,
    getIdToken,
    locale,
    t,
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
        if (!res.ok) throw new Error(data.error || t("stats.loadError"));
        if (!cancelled) setStats(data as WatchStatsPayload);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : t("stats.loadError"));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [firebaseUser, profile?.uid, activeCircle?.id, year, getIdToken, t]);

  // Localize stored genre names and merge any cross-locale duplicates (e.g. "Action" + "Ação")
  const localizedGenres = useMemo(() => {
    if (!stats?.topGenres) return [];
    const merged = new Map<string, number>();
    for (const g of stats.topGenres) {
      const label = getLocalizedGenreName(locale, g.name);
      merged.set(label, (merged.get(label) || 0) + g.count);
    }
    return Array.from(merged.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);
  }, [stats?.topGenres, locale]);

  if (!authLoading && !firebaseUser) {
    return (
      <div className="empty-state">
        <BarChart3 size={32} className="muted" />
        <h1>{t("stats.signInTitle")}</h1>
        <p>{t("stats.signInBody")}</p>
        <button type="button" className="btn btn-primary" onClick={openSignInModal}>
          {t("header.signIn")}
        </button>
      </div>
    );
  }

  const maxGenreCount = Math.max(1, ...(localizedGenres.map((g) => g.count) || [1]));
  const maxBucketCount = Math.max(1, ...(stats?.ratingHistogram.map((b) => b.count) || [1]));
  const maxMonthlyCount = Math.max(1, ...(stats?.monthlyActivity.map((m) => m.count) || [1]));

  return (
    <div className="stack-md">
      <div className="page-header">
        <div>
          <h1 style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
            <BarChart3 size={25} style={{ color: "var(--accent)" }} /> {t("stats.title")}
          </h1>
          <p className="page-subtitle">
            {t("stats.subtitle")}
            {activeCircle ? ` · "${activeCircle.name}"` : ""}.
          </p>
        </div>

        <div className="pill-group" role="group" aria-label={t("stats.timeRange")}>
          {(["all", String(currentYear), String(currentYear - 1)] as const).map((y) => (
            <button
              key={y}
              type="button"
              className={`pill-btn ${year === y ? "active" : ""}`}
              onClick={() => setYear(y)}
            >
              {y === "all" ? t("stats.allTime") : y}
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
                {t("stats.hoursWatched")}
              </div>
            </div>

            <div className="surface-card stats-kpi-card">
              <div className="stats-kpi-icon">
                <Film size={18} />
              </div>
              <div className="stats-kpi-value tabular">{stats.totalWatchedMovies}</div>
              <div className="muted" style={{ fontSize: "0.8rem" }}>
                {t("stats.moviesFinished")}
              </div>
            </div>

            <div className="surface-card stats-kpi-card">
              <div className="stats-kpi-icon">
                <Tv size={18} />
              </div>
              <div className="stats-kpi-value tabular">{stats.totalEpisodesWatched}</div>
              <div className="muted" style={{ fontSize: "0.8rem" }}>
                {t("stats.episodesLogged")} ({stats.totalWatchedSeries} {t("stats.seriesWord")})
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
                {t("stats.avgRating")} ({stats.ratedCount} {t("stats.ratedWord")})
              </div>
            </div>
          </div>

          <div className="detail-grid">
            {/* Left: Genres, Rating Histogram & Monthly Rhythm */}
            <div className="stack-md">
              {/* Top Genres */}
              <section className="surface-card stack-md">
                <h2 style={{ fontSize: "1.12rem", display: "inline-flex", alignItems: "center", gap: 8 }}>
                  <Sparkles size={17} style={{ color: "var(--accent)" }} /> {t("stats.topGenres")}
                </h2>
                {localizedGenres.length === 0 ? (
                  <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                    {t("stats.emptyGenres")}
                  </p>
                ) : (
                  <div className="stack-sm">
                    {localizedGenres.map((g) => (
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
                  <Star size={17} style={{ color: "var(--accent)" }} /> {t("stats.ratingDist")}
                </h2>
                <div
                  className="stats-histogram"
                  role="img"
                  aria-label={t("stats.ratingHistogramAria")}
                >
                  {stats.ratingHistogram.map((b) => {
                    const heightPct = b.count > 0 ? Math.max(10, Math.round((b.count / maxBucketCount) * 100)) : 3;
                    return (
                      <div
                        key={b.bucket}
                        className="stats-hist-col"
                        title={t("stats.ratingTooltip", { bucket: b.bucket, count: b.count })}
                      >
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
                <h2 style={{ fontSize: "1.12rem" }}>{t("stats.last12Months")}</h2>
                <div className="stats-histogram">
                  {stats.monthlyActivity.map((m) => {
                    const heightPct = m.count > 0 ? Math.max(12, Math.round((m.count / maxMonthlyCount) * 100)) : 4;
                    const monthLabel = formatMonthShort(m.month, locale, m.label);
                    return (
                      <div
                        key={m.month}
                        className="stats-hist-col"
                        title={t("stats.completedTooltip", { month: m.month, count: m.count })}
                      >
                        <div className="stats-hist-count tabular">{m.count > 0 ? m.count : ""}</div>
                        <div className="stats-hist-bar-wrap">
                          <div
                            className={`stats-hist-bar monthly ${m.count > 0 ? "filled" : ""}`}
                            style={{ height: `${heightPct}%` }}
                          />
                        </div>
                        <div className="stats-hist-label">{monthLabel}</div>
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
                    <HeartHandshake size={18} style={{ color: "var(--emerald)" }} />{" "}
                    {t("stats.circleMatch")}
                  </h2>
                  {activeCircle && (
                    <span className="status-badge tone-sky">{activeCircle.name}</span>
                  )}
                </div>

                {!activeCircle ? (
                  <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                    {t("stats.noCircleMatch")}
                  </p>
                ) : stats.compatibility.length === 0 ? (
                  <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                    {t("stats.inviteForMatch", { name: activeCircle.name })}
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
                                {friend.overlapCount === 1
                                  ? t("stats.sharedTitleOne", { n: friend.overlapCount })
                                  : t("stats.sharedTitleMany", { n: friend.overlapCount })}
                                {friend.ratedOverlapCount > 0
                                  ? ` · ${t("stats.bothRated", { n: friend.ratedOverlapCount })}`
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
                            {friend.matchPercent !== null
                              ? t("stats.matchBadge", { pct: friend.matchPercent })
                              : t("stats.matchNew")}
                          </span>
                        </div>

                        {friend.sharedFavorites.length > 0 && (
                          <div className="stack-sm" style={{ gap: 4 }}>
                            <div
                              className="muted"
                              style={{
                                fontSize: "0.72rem",
                                fontWeight: 600,
                                textTransform: "uppercase",
                              }}
                            >
                              {t("stats.bothLoved")}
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
                    <UserCheck size={17} style={{ color: "var(--accent)" }} />{" "}
                    {t("stats.followedTalent")} ({stats.topPeople.length})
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
                                {getLocalizedDepartment(locale, p.knownForDepartment)}
                              </div>
                            </div>
                          </div>
                          {p.upcomingCount > 0 && (
                            <span className="status-badge tone-amber">
                              {t("stats.upcomingCount", { n: p.upcomingCount })}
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
