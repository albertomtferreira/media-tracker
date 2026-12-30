"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { Bookmark, Compass, Search } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { MediaCard } from "@/components/MediaCard";
import {
  isRegularSeasonEpisodeKey,
  WATCH_STATUS_META,
  WATCH_STATUS_ORDER,
} from "@/lib/tracking";
import type { MediaType, WatchStatus } from "@/lib/types";

type SortKey = "updated" | "rating" | "watched_date" | "title";

export default function LibraryPage() {
  const { firebaseUser, authLoading, profile, myEntries, signInWithGoogle } = useApp();

  const [statusFilter, setStatusFilter] = useState<"all" | WatchStatus>("all");
  const [typeFilter, setTypeFilter] = useState<"all" | MediaType>("all");
  const [searchFilter, setSearchFilter] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("updated");

  const counts = useMemo(() => {
    const map: Record<string, number> = { all: myEntries.length };
    for (const s of WATCH_STATUS_ORDER) map[s] = 0;
    for (const e of myEntries) {
      map[e.status] = (map[e.status] || 0) + 1;
    }
    return map;
  }, [myEntries]);

  const filtered = useMemo(() => {
    const q = searchFilter.trim().toLowerCase();
    return myEntries
      .filter((e) => (statusFilter === "all" ? true : e.status === statusFilter))
      .filter((e) => (typeFilter === "all" ? true : e.mediaType === typeFilter))
      .filter((e) => (q ? e.title.toLowerCase().includes(q) : true))
      .sort((a, b) => {
        if (sortBy === "rating") {
          return (b.rating || 0) - (a.rating || 0);
        }
        if (sortBy === "watched_date") {
          return (b.watchedAt || "").localeCompare(a.watchedAt || "");
        }
        if (sortBy === "title") {
          return a.title.localeCompare(b.title);
        }
        return b.updatedAt.localeCompare(a.updatedAt);
      });
  }, [myEntries, statusFilter, typeFilter, searchFilter, sortBy]);

  if (!authLoading && !firebaseUser) {
    return (
      <div className="empty-state">
        <Bookmark size={30} className="muted" />
        <h1>Your Personal Library</h1>
        <p>Sign in with Google to view your watchlist, episodes in progress, and watched history.</p>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void signInWithGoogle()}
        >
          Sign in with Google
        </button>
      </div>
    );
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>My Library</h1>
          <p className="page-subtitle tabular">
            {myEntries.length} tracked title{myEntries.length === 1 ? "" : "s"}
            {profile ? ` · ${counts.watching} watching · ${counts.want_to_watch} to watch` : ""}
          </p>
        </div>
        <Link href="/discover" className="btn btn-primary btn-sm">
          <Compass size={16} /> Add Movies &amp; Series
        </Link>
      </div>

      {/* Status Tabs */}
      <div className="filter-bar">
        <div className="pill-group" role="tablist" aria-label="Filter by watch status">
          <button
            type="button"
            className={`pill-btn tabular ${statusFilter === "all" ? "active" : ""}`}
            onClick={() => setStatusFilter("all")}
          >
            All ({counts.all})
          </button>
          {WATCH_STATUS_ORDER.map((s) => (
            <button
              key={s}
              type="button"
              className={`pill-btn tabular ${statusFilter === s ? "active" : ""}`}
              onClick={() => setStatusFilter(s)}
            >
              {WATCH_STATUS_META[s].shortLabel} ({counts[s] || 0})
            </button>
          ))}
        </div>
      </div>

      {/* Type, Search & Sort */}
      <div className="filter-bar">
        <div style={{ position: "relative", flex: "1 1 220px", maxWidth: 320 }}>
          <Search
            size={15}
            style={{
              position: "absolute",
              left: 11,
              top: "50%",
              transform: "translateY(-50%)",
              color: "var(--ink-muted)",
            }}
          />
          <input
            id="library-filter-input"
            type="search"
            className="input"
            style={{ width: "100%", paddingLeft: 34 }}
            placeholder="Filter your titles..."
            value={searchFilter}
            onChange={(e) => setSearchFilter(e.target.value)}
          />
        </div>

        <div className="pill-group" role="group" aria-label="Filter by media type">
          {(["all", "movie", "tv"] as const).map((t) => (
            <button
              key={t}
              type="button"
              className={`pill-btn ${typeFilter === t ? "active" : ""}`}
              onClick={() => setTypeFilter(t)}
            >
              {t === "all" ? "All" : t === "movie" ? "Movies" : "Series"}
            </button>
          ))}
        </div>

        <select
          id="library-sort-select"
          className="select"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as SortKey)}
          aria-label="Sort library"
        >
          <option value="updated">Recently Updated</option>
          <option value="rating">Highest Rated</option>
          <option value="watched_date">Date Watched</option>
          <option value="title">Title (A–Z)</option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="empty-state">
          <h3>Nothing here yet</h3>
          <p>
            {myEntries.length === 0
              ? "Search TMDB to add your first movie or TV series."
              : "No titles match your current filter."}
          </p>
          <Link href="/discover" className="btn btn-primary btn-sm">
            Browse Trending &amp; Search
          </Link>
        </div>
      ) : (
        <div className="poster-grid">
          {filtered.map((entry) => (
            <MediaCard
              key={entry.id}
              tmdbId={entry.tmdbId}
              mediaType={entry.mediaType}
              title={entry.title}
              posterPath={entry.posterPath}
              backdropPath={entry.backdropPath}
              releaseYear={entry.releaseYear}
              genres={entry.genres}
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
    </div>
  );
}
