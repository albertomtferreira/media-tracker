"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  Sparkles,
  Tv,
  User,
} from "lucide-react";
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

type BrowseMode = "for_you" | "trending" | "popular";

function DiscoverContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { firebaseUser, profile, myEntries, openOnboarding, getIdToken, locale, t } = useApp();

  const initialQuery = searchParams.get("q") || "";
  const initialModeParam = searchParams.get("mode");
  const [queryText, setQueryText] = useState(initialQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQuery);

  const [mode, setMode] = useState<BrowseMode>(
    initialModeParam === "for_you" ? "for_you" : "trending"
  );
  const [onMyServices, setOnMyServices] = useState(false);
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

  const hasUserServices = Boolean(
    profile?.streamingServiceIds && profile.streamingServiceIds.length > 0
  );

  useEffect(() => {
    const urlQ = searchParams.get("q") || "";
    const urlMode = searchParams.get("mode");
    setQueryText(urlQ);
    setDebouncedQuery(urlQ);
    if (urlMode === "for_you" && profile) {
      setMode("for_you");
    }
    setPage(1);
  }, [searchParams, profile?.uid]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(queryText.trim());
      setPage(1);
    }, 320);
    return () => clearTimeout(timer);
  }, [queryText]);

  useEffect(() => {
    fetch(`/api/tmdb/genres?lang=${encodeURIComponent(locale)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.movie && data?.tv) setGenres(data);
      })
      .catch(() => {});
  }, [locale]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    const run = async () => {
      try {
        if (!debouncedQuery && mode === "for_you" && firebaseUser && profile) {
          const token = await getIdToken();
          if (!token) throw new Error("Sign in to view personalized recommendations.");
          const res = await fetch(
            `/api/tmdb/for-you?page=${page}&onMyServices=${onMyServices ? "true" : "false"}&type=${mediaFilter}&lang=${encodeURIComponent(locale)}`,
            { headers: { Authorization: `Bearer ${token}` } }
          );
          const data = (await res.json()) as {
            results?: TmdbMediaSummary[];
            totalPages?: number;
            error?: string;
          };
          if (!res.ok) throw new Error(data.error || "Failed to load For You feed");
          if (!cancelled) {
            setResults(data.results || []);
            setPeople([]);
            setTotalPages(data.totalPages || 1);
          }
          return;
        }

        const effectiveMode = mode === "for_you" ? "trending" : mode;
        const url = debouncedQuery
          ? `/api/tmdb/search?q=${encodeURIComponent(debouncedQuery)}&type=${mediaFilter}&page=${page}&lang=${encodeURIComponent(locale)}`
          : `/api/tmdb/discover?mode=${genreId || year ? "discover" : effectiveMode}&type=${
              (genreId || year) && mediaFilter === "all" ? "movie" : mediaFilter
            }&genre=${encodeURIComponent(genreId)}&year=${encodeURIComponent(year)}&page=${page}&lang=${encodeURIComponent(locale)}`;

        const res = await fetch(url);
        const data = (await res.json()) as {
          results?: TmdbMediaSummary[];
          people?: TmdbPersonSummary[];
          totalPages?: number;
          error?: string;
        };
        if (!res.ok) throw new Error(data.error || "Failed to fetch titles");
        if (!cancelled) {
          setResults(data.results || []);
          setPeople(debouncedQuery ? data.people || [] : []);
          setTotalPages(data.totalPages || 1);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Could not load catalog");
          setResults([]);
          setPeople([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void run();

    return () => {
      cancelled = true;
    };
  }, [
    debouncedQuery,
    mode,
    onMyServices,
    mediaFilter,
    genreId,
    year,
    page,
    locale,
    firebaseUser,
    profile?.uid,
    JSON.stringify(profile?.mediaPrefs || {}),
    JSON.stringify(profile?.streamingServiceIds || []),
    getIdToken,
  ]);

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
          <h1>{t("discover.title")}</h1>
          <p className="page-subtitle">{t("discover.subtitle")}</p>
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
              placeholder={t("discover.searchPlaceholder")}
            />
          </div>

          <div className="pill-group" role="group" aria-label="Media type">
            {(["all", "movie", "tv"] as const).map((mt) => (
              <button
                key={mt}
                type="button"
                className={`pill-btn ${mediaFilter === mt ? "active" : ""}`}
                onClick={() => {
                  setMediaFilter(mt);
                  setGenreId("");
                  setPage(1);
                }}
              >
                {mt === "all"
                  ? t("common.all")
                  : mt === "movie"
                  ? t("common.movies")
                  : t("common.series")}
              </button>
            ))}
          </div>
        </div>

        {!debouncedQuery && (
          <div className="row-wrap">
            <SlidersHorizontal size={15} className="muted" />
            <div className="pill-group" role="group" aria-label="Browse mode">
              {profile && (
                <button
                  type="button"
                  id="discover-for-you-tab"
                  className={`pill-btn ${mode === "for_you" ? "active" : ""}`}
                  onClick={() => {
                    setMode("for_you");
                    setGenreId("");
                    setYear("");
                    setPage(1);
                  }}
                >
                  <Sparkles size={13} />
                  <span>{t("discover.forYou")}</span>
                </button>
              )}
              <button
                type="button"
                className={`pill-btn ${mode === "trending" ? "active" : ""}`}
                onClick={() => {
                  setMode("trending");
                  setPage(1);
                }}
              >
                {t("discover.trending")}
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

            {mode === "for_you" && profile ? (
              <>
                {hasUserServices && (
                  <button
                    type="button"
                    id="discover-my-services-toggle"
                    className={`taste-chip ${onMyServices ? "active" : ""}`}
                    onClick={() => {
                      setOnMyServices((v) => !v);
                      setPage(1);
                    }}
                  >
                    <Tv size={13} /> On My Services Only ({profile.region})
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={openOnboarding}
                >
                  Tune Taste Preferences
                </button>
              </>
            ) : (
              <>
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
              </>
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
          <p>
            {mode === "for_you"
              ? "Try relaxing your taste filters or turning off 'On My Services Only'."
              : "Try a different title, person name, or clear your genre/year filters."}
          </p>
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
