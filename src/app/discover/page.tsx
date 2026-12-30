"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, Search, SlidersHorizontal } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { MediaCard } from "@/components/MediaCard";
import { entryDocId } from "@/lib/tracking";
import type { MediaType, TmdbGenre, TmdbMediaSummary } from "@/lib/types";

function DiscoverContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { profile, myEntries } = useApp();

  const initialQuery = searchParams.get("q") || "";
  const [queryText, setQueryText] = useState(initialQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQuery);

  const [mode, setMode] = useState<"trending" | "popular">("trending");
  const [mediaFilter, setMediaFilter] = useState<"all" | MediaType>("all");
  const [genreId, setGenreId] = useState("");
  const [year, setYear] = useState("");
  const [page, setPage] = useState(1);

  const [genres, setGenres] = useState<{ movie: TmdbGenre[]; tv: TmdbGenre[] }>({
    movie: [],
    tv: [],
  });
  const [results, setResults] = useState<TmdbMediaSummary[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const urlQ = searchParams.get("q") || "";
    setQueryText(urlQ);
    setDebouncedQuery(urlQ);
    setPage(1);
  }, [searchParams]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(queryText.trim());
      setPage(1);
    }, 320);
    return () => clearTimeout(timer);
  }, [queryText]);

  useEffect(() => {
    fetch("/api/tmdb/genres")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.movie && data?.tv) setGenres(data);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    const url = debouncedQuery
      ? `/api/tmdb/search?q=${encodeURIComponent(debouncedQuery)}&type=${mediaFilter}&page=${page}`
      : `/api/tmdb/discover?mode=${genreId || year ? "discover" : mode}&type=${
          (genreId || year) && mediaFilter === "all" ? "movie" : mediaFilter
        }&genre=${encodeURIComponent(genreId)}&year=${encodeURIComponent(year)}&page=${page}`;

    fetch(url)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to fetch titles");
        return data as { results: TmdbMediaSummary[]; totalPages: number };
      })
      .then((data) => {
        if (cancelled) return;
        setResults(data.results || []);
        setTotalPages(data.totalPages || 1);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Could not load catalog");
          setResults([]);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [debouncedQuery, mode, mediaFilter, genreId, year, page]);

  const entryLookup = useMemo(() => {
    const map = new Map<string, (typeof myEntries)[number]>();
    for (const e of myEntries) {
      map.set(e.id, e);
    }
    return map;
  }, [myEntries]);

  const activeGenres = mediaFilter === "tv" ? genres.tv : genres.movie;
  const currentYear = new Date().getFullYear();
  const yearOptions = Array.from({ length: 45 }, (_, i) => String(currentYear - i));

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Discover &amp; Search</h1>
          <p className="page-subtitle">
            Search any movie or TV series, filter by genre or year, and add directly to your queue.
          </p>
        </div>
      </div>

      {/* Search + Filters */}
      <div className="surface-card stack-md" style={{ marginBottom: 24 }}>
        <div className="row-wrap">
          <div style={{ position: "relative", flex: "1 1 280px" }}>
            <Search
              size={16}
              style={{
                position: "absolute",
                left: 12,
                top: "50%",
                transform: "translateY(-50%)",
                color: "var(--ink-muted)",
              }}
            />
            <input
              id="discover-search-input"
              type="search"
              className="input"
              style={{ width: "100%", paddingLeft: 38, height: 42 }}
              placeholder="Search movies or TV shows (e.g., Severance, Dune, The Bear)..."
              value={queryText}
              onChange={(e) => {
                setQueryText(e.target.value);
                if (!e.target.value.trim() && searchParams.get("q")) {
                  router.replace("/discover");
                }
              }}
            />
          </div>

          <div className="pill-group" role="group" aria-label="Media type">
            {(["all", "movie", "tv"] as const).map((t) => (
              <button
                key={t}
                type="button"
                className={`pill-btn ${mediaFilter === t ? "active" : ""}`}
                onClick={() => {
                  setMediaFilter(t);
                  setGenreId("");
                  setPage(1);
                }}
              >
                {t === "all" ? "All" : t === "movie" ? "Movies" : "TV Series"}
              </button>
            ))}
          </div>
        </div>

        {!debouncedQuery && (
          <div className="row-wrap">
            <SlidersHorizontal size={15} className="muted" />
            <div className="pill-group" role="group" aria-label="Browse mode">
              <button
                type="button"
                className={`pill-btn ${mode === "trending" ? "active" : ""}`}
                onClick={() => {
                  setMode("trending");
                  setPage(1);
                }}
              >
                Trending
              </button>
              <button
                type="button"
                className={`pill-btn ${mode === "popular" ? "active" : ""}`}
                onClick={() => {
                  setMode("popular");
                  setPage(1);
                }}
              >
                Popular
              </button>
            </div>

            <select
              id="discover-genre-select"
              className="select"
              value={genreId}
              onChange={(e) => {
                setGenreId(e.target.value);
                if (e.target.value && mediaFilter === "all") {
                  setMediaFilter("movie");
                }
                setPage(1);
              }}
              aria-label="Filter by genre"
            >
              <option value="">All Genres</option>
              {activeGenres.map((g) => (
                <option key={g.id} value={String(g.id)}>
                  {g.name}
                </option>
              ))}
            </select>

            <select
              id="discover-year-select"
              className="select"
              value={year}
              onChange={(e) => {
                setYear(e.target.value);
                if (e.target.value && mediaFilter === "all") {
                  setMediaFilter("movie");
                }
                setPage(1);
              }}
              aria-label="Filter by release year"
            >
              <option value="">Any Year</option>
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>

            {(genreId || year) && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setGenreId("");
                  setYear("");
                  setPage(1);
                }}
              >
                Clear filters
              </button>
            )}
          </div>
        )}
      </div>

      {error && (
        <div className="alert-banner" role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <div className="poster-grid">
          {Array.from({ length: 12 }).map((_, idx) => (
            <div key={idx} className="skeleton" style={{ aspectRatio: "2/3" }} />
          ))}
        </div>
      ) : results.length === 0 ? (
        <div className="empty-state">
          <h3>No matching titles</h3>
          <p>Try a different title, clear your genre/year filters, or switch between Movies and TV Series.</p>
        </div>
      ) : (
        <>
          <div className="poster-grid">
            {results.map((item) => {
              const tracked = profile
                ? entryLookup.get(entryDocId(profile.uid, item.mediaType, item.tmdbId))
                : undefined;
              return (
                <MediaCard
                  key={`${item.mediaType}-${item.tmdbId}`}
                  tmdbId={item.tmdbId}
                  mediaType={item.mediaType}
                  title={item.title}
                  posterPath={item.posterPath}
                  releaseYear={item.releaseYear}
                  tmdbRating={item.tmdbRating}
                  userRating={tracked?.rating}
                  status={tracked?.status}
                  watchedEpisodesCount={tracked?.watchedEpisodes?.length}
                  airedEpisodesCount={tracked?.airedEpisodesCount}
                />
              );
            })}
          </div>

          {totalPages > 1 && (
            <div className="row-wrap" style={{ justifyContent: "center", marginTop: 28 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft size={16} /> Previous
              </button>
              <span className="muted tabular" style={{ fontSize: "0.88rem" }}>
                Page {page} of {totalPages}
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next <ChevronRight size={16} />
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function DiscoverPage() {
  return (
    <Suspense fallback={<div className="skeleton" style={{ height: 320 }} />}>
      <DiscoverContent />
    </Suspense>
  );
}
