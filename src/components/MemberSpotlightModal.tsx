"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Bookmark,
  Crown,
  Eye,
  Film,
  Heart,
  PlayCircle,
  Star,
  Tv,
  X,
} from "lucide-react";
import { useApp } from "./AppProvider";
import { HorizontalCarousel } from "./HorizontalCarousel";
import { entryDocId, tmdbImageUrl } from "@/lib/tracking";
import type { MemberSpotlightPayload } from "@/lib/types";

interface MemberSpotlightModalProps {
  circleId: string;
  memberUid: string;
  onClose: () => void;
}

export function MemberSpotlightModal({
  circleId,
  memberUid,
  onClose,
}: MemberSpotlightModalProps) {
  const { profile, myEntries, getIdToken, t } = useApp();
  const [data, setData] = useState<MemberSpotlightPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revealedSpoilers, setRevealedSpoilers] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    getIdToken()
      .then(async (token) => {
        if (!token || cancelled) return;
        const res = await fetch(
          `/api/circles/${encodeURIComponent(circleId)}/members/${encodeURIComponent(memberUid)}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(err.error || "Could not load member spotlight.");
        }
        const payload = (await res.json()) as MemberSpotlightPayload;
        if (!cancelled) setData(payload);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load spotlight.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [circleId, memberUid, getIdToken]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const isSelf = profile?.uid === memberUid;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={data?.name || "Member Spotlight"}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card spotlight-modal">
        {loading ? (
          <div className="stack-md">
            <div className="row-between">
              <div className="skeleton" style={{ width: 180, height: 28 }} />
              <button type="button" className="icon-btn" onClick={onClose} aria-label={t("common.close")}>
                <X size={16} />
              </button>
            </div>
            <div className="skeleton" style={{ height: 110 }} />
            <div className="skeleton" style={{ height: 140 }} />
          </div>
        ) : error || !data ? (
          <div className="stack-md">
            <div className="row-between">
              <h2 style={{ fontSize: "1.1rem" }}>Spotlight</h2>
              <button type="button" className="icon-btn" onClick={onClose} aria-label={t("common.close")}>
                <X size={16} />
              </button>
            </div>
            <p className="form-error" style={{ margin: 0 }}>
              {error || "Could not load member."}
            </p>
          </div>
        ) : (
          <div className="stack-md">
            {/* Header */}
            <div className="row-between" style={{ alignItems: "flex-start", gap: 12 }}>
              <div className="row-wrap" style={{ gap: 12 }}>
                {data.photoURL ? (
                  <img
                    src={data.photoURL}
                    alt={data.name}
                    className="avatar-img"
                    style={{ width: 48, height: 48 }}
                  />
                ) : (
                  <span
                    className="avatar-fallback"
                    style={{ width: 48, height: 48, fontSize: "1.1rem" }}
                  >
                    {data.name[0]?.toUpperCase() || "M"}
                  </span>
                )}
                <div>
                  <div className="row-wrap" style={{ gap: 8 }}>
                    <h2 style={{ fontSize: "1.22rem", margin: 0 }}>{data.name}</h2>
                    {data.role === "admin" && (
                      <span className="status-badge tone-gold">
                        <Crown size={11} /> Admin
                      </span>
                    )}
                  </div>
                  <div className="row-wrap" style={{ gap: 8, marginTop: 4 }}>
                    {data.matchPercent !== null && !isSelf && (
                      <span className="status-badge tone-emerald tabular">
                        <Heart size={11} fill="currentColor" />{" "}
                        {t("spotlight.tasteMatch", { pct: data.matchPercent })}
                      </span>
                    )}
                    <span className="muted" style={{ fontSize: "0.78rem" }}>
                      {data.region}
                    </span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                className="icon-btn"
                onClick={onClose}
                aria-label={t("common.close")}
              >
                <X size={16} />
              </button>
            </div>

            {/* Currently Watching */}
            <section className="stack-sm">
              <h3 className="spotlight-section-title">
                <PlayCircle size={15} style={{ color: "var(--emerald)" }} />{" "}
                {t("spotlight.currentlyWatching")} ({data.currentlyWatching.length})
              </h3>
              {data.currentlyWatching.length === 0 ? (
                <p className="muted" style={{ margin: 0, fontSize: "0.84rem" }}>
                  {t("spotlight.emptyWatching")}
                </p>
              ) : (
                <HorizontalCarousel
                  trackClassName="hub-poster-strip"
                  align="poster"
                  resetKey={`${circleId}:${memberUid}:watching`}
                  itemCount={data.currentlyWatching.length}
                  prevLabel={t("common.prev")}
                  nextLabel={t("common.next")}
                >
                  {data.currentlyWatching.map((entry) => {
                    const thumb = tmdbImageUrl(entry.posterPath, "w185");
                    return (
                      <Link
                        key={entry.id}
                        href={`/title/${entry.mediaType}/${entry.tmdbId}`}
                        className="spotlight-mini-card"
                        onClick={onClose}
                      >
                        {thumb ? (
                          <img src={thumb} alt={entry.title} className="spotlight-mini-poster" />
                        ) : (
                          <div className="spotlight-mini-poster poster-placeholder">
                            {entry.mediaType === "tv" ? <Tv size={18} /> : <Film size={18} />}
                          </div>
                        )}
                        <span className="spotlight-mini-title">{entry.title}</span>
                      </Link>
                    );
                  })}
                </HorizontalCarousel>
              )}
            </section>

            {/* Watchlist Overlaps (friends only) */}
            {!isSelf && (
              <section className="stack-sm">
                <h3 className="spotlight-section-title">
                  <Bookmark size={15} style={{ color: "var(--accent)" }} />{" "}
                  {t("spotlight.watchlistOverlaps")} ({data.watchlistOverlaps.length})
                </h3>
                {data.watchlistOverlaps.length === 0 ? (
                  <p className="muted" style={{ margin: 0, fontSize: "0.84rem" }}>
                    {t("spotlight.emptyOverlaps")}
                  </p>
                ) : (
                  <HorizontalCarousel
                    trackClassName="hub-poster-strip"
                    align="poster"
                    resetKey={`${circleId}:${memberUid}:overlaps`}
                    itemCount={data.watchlistOverlaps.length}
                    prevLabel={t("common.prev")}
                    nextLabel={t("common.next")}
                  >
                    {data.watchlistOverlaps.map((item) => {
                      const thumb = tmdbImageUrl(item.posterPath, "w185");
                      return (
                        <Link
                          key={`${item.mediaType}_${item.tmdbId}`}
                          href={`/title/${item.mediaType}/${item.tmdbId}`}
                          className="spotlight-mini-card"
                          onClick={onClose}
                        >
                          {thumb ? (
                            <img src={thumb} alt={item.title} className="spotlight-mini-poster" />
                          ) : (
                            <div className="spotlight-mini-poster poster-placeholder">
                              {item.mediaType === "tv" ? <Tv size={18} /> : <Film size={18} />}
                            </div>
                          )}
                          <span className="spotlight-mini-title">{item.title}</span>
                        </Link>
                      );
                    })}
                  </HorizontalCarousel>
                )}
              </section>
            )}

            {/* Recent Ratings & Reviews (respecting spoiler blur!) */}
            <section className="stack-sm">
              <h3 className="spotlight-section-title">
                <Star size={15} style={{ color: "var(--accent)" }} />{" "}
                {t("spotlight.recentReviews")} ({data.recentRatedReviews.length})
              </h3>
              {data.recentRatedReviews.length === 0 ? (
                <p className="muted" style={{ margin: 0, fontSize: "0.84rem" }}>
                  {t("spotlight.emptyReviews")}
                </p>
              ) : (
                <div className="stack-sm">
                  {data.recentRatedReviews.map((entry) => {
                    const thumb = tmdbImageUrl(entry.posterPath, "w185");
                    const myEntry = profile
                      ? myEntries.find(
                          (e) => e.id === entryDocId(profile.uid, entry.mediaType, entry.tmdbId)
                        )
                      : null;
                    const viewerWatched =
                      isSelf ||
                      myEntry?.status === "watched" ||
                      myEntry?.status === "caught_up";
                    const shouldBlur = Boolean(
                      entry.isSpoiler &&
                        entry.publicNote &&
                        !viewerWatched &&
                        !revealedSpoilers[entry.id]
                    );

                    return (
                      <div key={entry.id} className="friend-card stack-sm" style={{ gap: 6 }}>
                        <Link
                          href={`/title/${entry.mediaType}/${entry.tmdbId}`}
                          className="row-between"
                          style={{ gap: 10 }}
                          onClick={onClose}
                        >
                          <div className="row-wrap" style={{ gap: 10, minWidth: 0, flex: 1 }}>
                            {thumb ? (
                              <img src={thumb} alt={entry.title} className="activity-thumb" />
                            ) : (
                              <div className="activity-thumb poster-placeholder">
                                {entry.mediaType === "tv" ? <Tv size={14} /> : <Film size={14} />}
                              </div>
                            )}
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontWeight: 700, fontSize: "0.9rem" }}>
                                {entry.title}
                              </div>
                              {entry.releaseYear && (
                                <div className="muted tabular" style={{ fontSize: "0.74rem" }}>
                                  {entry.releaseYear}
                                </div>
                              )}
                            </div>
                          </div>
                          {typeof entry.rating === "number" && entry.rating > 0 && (
                            <span
                              className="status-badge tone-gold tabular"
                              style={{ flexShrink: 0 }}
                            >
                              <Star size={11} fill="currentColor" /> {entry.rating.toFixed(1)}
                            </span>
                          )}
                        </Link>

                        {entry.publicNote && (
                          shouldBlur ? (
                            <div className="spoiler-box" style={{ marginTop: 2 }}>
                              <p className="friend-note spoiler-blurred" aria-hidden="true">
                                {entry.publicNote}
                              </p>
                              <button
                                type="button"
                                className="spoiler-reveal-btn"
                                onClick={() =>
                                  setRevealedSpoilers((prev) => ({
                                    ...prev,
                                    [entry.id]: true,
                                  }))
                                }
                              >
                                <Eye size={13} /> {t("title.spoilerHidden")}
                              </button>
                            </div>
                          ) : (
                            <p className="friend-note">{entry.publicNote}</p>
                          )
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
