"use client";

import React, { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Bell,
  BellOff,
  Bookmark,
  Compass,
  Search,
  User,
  UserMinus,
  Users,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { MediaCard } from "@/components/MediaCard";
import {
  followOrUpdatePerson,
  toggleFollowedPersonMuted,
  unfollowPerson,
} from "@/lib/firestore-actions";
import { ROLE_FILTER_LABELS } from "@/lib/person-tracking";
import {
  isRegularSeasonEpisodeKey,
  tmdbImageUrl,
  WATCH_STATUS_META,
  WATCH_STATUS_ORDER,
} from "@/lib/tracking";
import type { MediaType, PersonRoleFilter, WatchStatus } from "@/lib/types";

type SortKey = "updated" | "rating" | "watched_date" | "title";
type LibraryView = "titles" | "following";

function LibraryContent() {
  const searchParams = useSearchParams();
  const {
    firebaseUser,
    authLoading,
    profile,
    myEntries,
    followedPeople,
    signInWithGoogle,
  } = useApp();

  const initialTab: LibraryView =
    searchParams.get("tab") === "following" ? "following" : "titles";
  const [view, setView] = useState<LibraryView>(initialTab);
  const [statusFilter, setStatusFilter] = useState<"all" | WatchStatus>("all");
  const [typeFilter, setTypeFilter] = useState<"all" | MediaType>("all");
  const [searchFilter, setSearchFilter] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("updated");
  const [updatingPersonId, setUpdatingPersonId] = useState<number | null>(null);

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

  const filteredPeople = useMemo(() => {
    const q = searchFilter.trim().toLowerCase();
    return followedPeople.filter((p) =>
      q ? p.name.toLowerCase().includes(q) : true
    );
  }, [followedPeople, searchFilter]);

  const handleRoleFilterChange = async (personId: number, roleFilter: PersonRoleFilter) => {
    setUpdatingPersonId(personId);
    try {
      await followOrUpdatePerson(personId, roleFilter);
    } finally {
      setUpdatingPersonId(null);
    }
  };

  if (!authLoading && !firebaseUser) {
    return (
      <div className="empty-state">
        <Bookmark size={30} className="muted" />
        <h1>Your Personal Library</h1>
        <p>Sign in with Google to view your watchlist, episodes in progress, and followed people.</p>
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
            {profile ? ` · ${followedPeople.length} followed people` : ""}
          </p>
        </div>
        <div className="row-wrap">
          <div className="pill-group" role="tablist" aria-label="Library view">
            <button
              type="button"
              id="library-tab-titles"
              className={`pill-btn tabular ${view === "titles" ? "active" : ""}`}
              onClick={() => setView("titles")}
            >
              Movies &amp; Series ({myEntries.length})
            </button>
            <button
              type="button"
              id="library-tab-following"
              className={`pill-btn tabular ${view === "following" ? "active" : ""}`}
              onClick={() => setView("following")}
            >
              Following ({followedPeople.length})
            </button>
          </div>
          <Link href="/discover" className="btn btn-primary btn-sm">
            <Compass size={16} /> Discover
          </Link>
        </div>
      </div>

      {view === "titles" ? (
        <>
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
        </>
      ) : (
        <div className="stack-md">
          <div className="filter-bar" style={{ marginBottom: 4 }}>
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
                id="following-filter-input"
                type="search"
                className="input"
                style={{ width: "100%", paddingLeft: 34 }}
                placeholder="Filter followed cast & directors..."
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
              />
            </div>
          </div>

          {filteredPeople.length === 0 ? (
            <div className="empty-state">
              <Users size={28} className="muted" />
              <h3>Not following any cast or directors yet</h3>
              <p>
                Click any actor, director, or producer on a movie/series page (or search their name)
                and hit Follow to get notified whenever their new work is announced, released, or
                hits streaming.
              </p>
              <Link href="/discover" className="btn btn-primary btn-sm">
                Search People &amp; Titles
              </Link>
            </div>
          ) : (
            <div className="up-next-grid">
              {filteredPeople.map((person) => {
                const avatar = tmdbImageUrl(person.profilePath, "w185");
                const isBusy = updatingPersonId === person.personId;
                return (
                  <article key={person.id} className="surface-card stack-sm" style={{ padding: 16 }}>
                    <div className="row-between" style={{ alignItems: "flex-start" }}>
                      <Link
                        href={`/person/${person.personId}`}
                        className="row-wrap"
                        style={{ gap: 12, flex: 1, minWidth: 0 }}
                      >
                        {avatar ? (
                          <img
                            src={avatar}
                            alt={person.name}
                            style={{
                              width: 52,
                              height: 52,
                              borderRadius: "999px",
                              objectFit: "cover",
                              flexShrink: 0,
                            }}
                          />
                        ) : (
                          <span
                            className="avatar-fallback"
                            style={{ width: 52, height: 52, fontSize: "1.1rem" }}
                          >
                            <User size={22} />
                          </span>
                        )}
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: "1rem" }}>{person.name}</div>
                          <div className="muted" style={{ fontSize: "0.8rem" }}>
                            {person.knownForDepartment}
                            {person.upcomingTitles?.length
                              ? ` · ${person.upcomingTitles.length} upcoming/recent`
                              : ""}
                          </div>
                        </div>
                      </Link>
                    </div>

                    {person.upcomingTitles && person.upcomingTitles.length > 0 && (
                      <div className="stack-sm" style={{ gap: 4 }}>
                        {person.upcomingTitles.slice(0, 2).map((up) => (
                          <Link
                            key={`${up.mediaType}_${up.tmdbId}`}
                            href={`/title/${up.mediaType}/${up.tmdbId}`}
                            className="genre-chip"
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              gap: 8,
                              borderRadius: 8,
                            }}
                          >
                            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {up.title}
                            </span>
                            <span className="muted tabular" style={{ flexShrink: 0 }}>
                              {up.releaseDate}
                            </span>
                          </Link>
                        ))}
                      </div>
                    )}

                    <div className="row-between" style={{ marginTop: "auto", paddingTop: 6 }}>
                      <select
                        className="select"
                        style={{ height: 32, fontSize: "0.8rem" }}
                        value={person.roleFilter}
                        disabled={isBusy}
                        aria-label={`Role filter for ${person.name}`}
                        onChange={(e) =>
                          void handleRoleFilterChange(
                            person.personId,
                            e.target.value as PersonRoleFilter
                          )
                        }
                      >
                        {(["all", "acting", "crew"] as const).map((rf) => (
                          <option key={rf} value={rf}>
                            {ROLE_FILTER_LABELS[rf]}
                          </option>
                        ))}
                      </select>

                      <div className="row-wrap" style={{ gap: 6 }}>
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 32, height: 32 }}
                          title={person.muted ? "Unmute alerts" : "Mute alerts"}
                          aria-label={person.muted ? `Unmute ${person.name}` : `Mute ${person.name}`}
                          onClick={() =>
                            profile &&
                            void toggleFollowedPersonMuted(
                              profile.uid,
                              person.personId,
                              !person.muted
                            )
                          }
                        >
                          {person.muted ? <BellOff size={14} /> : <Bell size={14} />}
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 32, height: 32, color: "var(--crimson)" }}
                          title="Unfollow"
                          aria-label={`Unfollow ${person.name}`}
                          onClick={() =>
                            profile && void unfollowPerson(profile.uid, person.personId)
                          }
                        >
                          <UserMinus size={14} />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function LibraryPage() {
  return (
    <Suspense fallback={<div className="skeleton" style={{ height: 320 }} />}>
      <LibraryContent />
    </Suspense>
  );
}
