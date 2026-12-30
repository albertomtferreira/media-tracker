"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, SlidersHorizontal, User } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { MediaCard } from "@/components/MediaCard";
import { SearchAutocomplete } from "@/components/SearchAutocomplete";
import { entryDocId, tmdbImageUrl } from "@/lib/tracking";
import type {
  MediaType,
  TmdbGenre,
  TmdbMediaSummary,
  TmdbPersonSummary,
} from "@/lib/types";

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
  const [people, setPeople] = useState<TmdbPersonSummary[]>([]);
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
        return data as {
          results: TmdbMediaSummary[];
          people?: TmdbPersonSummary[];
          totalPages: number;
        };
      })
      .then((data) => {
        if (cancelled) return;
        setResults(data.results || []);
        setPeople(debouncedQuery ? data.people || [] : []);
        setTotalPages(data.totalPages || 1);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Could not load catalog");
          setResults([]);
          setPeople([]);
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
            Search movies, TV series, cast, and directors — hover any card for a quick snapshot or
            one-click status update.
          </p>
        </div>
      </div>

      {/* Search + Filters */}
      <div className="surface-card stack-md" style={{ marginBottom: 24 }}>
        <div className="row-wrap">
          <div style={{ flex: "1 1 280px" }}>
            <SearchAutocomplete
              id="discover-search-input"
              value={queryText}
              onChange={(val) => {
                setQueryText(val);
                if (!val.trim() && searchParams.get("q")) {
                  router.replace("/discover");
                }
              }}
              onSubmitQuery={(q) => {
                setDebouncedQuery(q);
                setPage(1);
              }}
              inputClassName="input"
              inputStyle={{ width: "100%", paddingLeft: 38, height: 42 }}
              placeholder="Search movies, TV shows, actors, or directors (e.g., Severance, Nolan, Dune)..."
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

      {/* Matching People when searching */}
      {people.length > 0 && (
        <section className="section-block" style={{ marginBottom: 24 }}>
          <div className="section-head" style={{ marginBottom: 10 }}>
            <h2 style={{ fontSize: "1.05rem" }}>People</h2>
          </div>
          <div className="row-wrap" style={{ gap: 10 }}>
            {people.map((person) => (
              <Link
                key={person.id}
                href={`/person/${person.id}`}
                className="person-pill-link"
              >
                {person.profilePath ? (
                  <img
                    src={tmdbImageUrl(person.profilePath, "w185") || ""}
                    alt={person.name}
                    className="person-pill-avatar"
                  />
                ) : (
                  <span className="avatar-fallback avatar-sm">
                    <User size={13} />
                  </span>
                )}
                <div>
                  <div style={{ fontWeight: 600, fontSize: "0.86rem" }}>{person.name}</div>
                  <div className="muted" style={{ fontSize: "0.74rem" }}>
                    {person.knownForDepartment}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {loading ? (
        <div className="poster-grid">
          {Array.from({ length: 12 }).map((_, idx) => (
            <div key={idx} className="skeleton" style={{ aspectRatio: "2/3" }} />
          ))}
        </div>
      ) : results.length === 0 && people.length === 0 ? (
        <div className="empty-state">
          <h3>No matching titles</h3>
          <p>Try a different title, person name, or clear your genre/year filters.</p>
        </div>
      ) : results.length > 0 ? (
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
                  overview={item.overview}
                  posterPath={item.posterPath}
                  backdropPath={item.backdropPath}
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
      ) : null}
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
