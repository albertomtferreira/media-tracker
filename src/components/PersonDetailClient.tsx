"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clapperboard,
  ExternalLink,
  MapPin,
  User,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { MediaCard } from "@/components/MediaCard";
import { entryDocId, tmdbImageUrl } from "@/lib/tracking";
import type { MediaType, TmdbPersonCredit, TmdbPersonDetail } from "@/lib/types";

type CreditTab = "all" | "cast" | "crew";
type SortOption = "popular" | "newest" | "rating";

function formatLifespan(birthday: string | null, deathday: string | null): string | null {
  if (!birthday) return null;
  const birth = new Date(`${birthday}T00:00:00Z`);
  if (Number.isNaN(birth.getTime())) return birthday;
  const end = deathday ? new Date(`${deathday}T00:00:00Z`) : new Date();
  let age = end.getUTCFullYear() - birth.getUTCFullYear();
  const mDiff = end.getUTCMonth() - birth.getUTCMonth();
  if (mDiff < 0 || (mDiff === 0 && end.getUTCDate() < birth.getUTCDate())) {
    age -= 1;
  }
  const bornStr = birth.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  if (deathday) {
    const diedStr = end.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
    return `${bornStr} – ${diedStr} (aged ${age})`;
  }
  return `Born ${bornStr} (age ${age})`;
}

export function PersonDetailClient({ personId }: { personId: number }) {
  const router = useRouter();
  const { profile, myEntries } = useApp();

  const [person, setPerson] = useState<TmdbPersonDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [tab, setTab] = useState<CreditTab>("all");
  const [typeFilter, setTypeFilter] = useState<"all" | MediaType>("all");
  const [sortBy, setSortBy] = useState<SortOption>("popular");
  const [bioExpanded, setBioExpanded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch(`/api/tmdb/person/${personId}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Could not load person details");
        return data as TmdbPersonDetail;
      })
      .then((data) => {
        if (cancelled) return;
        setPerson(data);
        const dept = (data.knownForDepartment || "").toLowerCase();
        if ((dept === "directing" || dept === "production") && data.crewCredits.length > 0) {
          setTab("crew");
        } else if (data.castCredits.length > 0 && data.crewCredits.length === 0) {
          setTab("cast");
        } else if (data.crewCredits.length > 0 && data.castCredits.length === 0) {
          setTab("crew");
        } else {
          setTab("all");
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load person");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [personId]);

  const entryLookup = useMemo(() => {
    const map = new Map<string, (typeof myEntries)[number]>();
    for (const e of myEntries) map.set(e.id, e);
    return map;
  }, [myEntries]);

  const allCombinedCredits = useMemo<TmdbPersonCredit[]>(() => {
    if (!person) return [];
    const merged = new Map<string, TmdbPersonCredit>();
    for (const c of person.crewCredits) {
      merged.set(`${c.mediaType}_${c.tmdbId}`, { ...c });
    }
    for (const c of person.castCredits) {
      const key = `${c.mediaType}_${c.tmdbId}`;
      const existing = merged.get(key);
      if (existing) {
        existing.roleLabel = `${existing.roleLabel} · ${c.roleLabel}`;
      } else {
        merged.set(key, { ...c });
      }
    }
    return Array.from(merged.values());
  }, [person]);

  const watchedByMeCount = useMemo(() => {
    if (!profile) return 0;
    let count = 0;
    for (const c of allCombinedCredits) {
      const entry = entryLookup.get(entryDocId(profile.uid, c.mediaType, c.tmdbId));
      if (entry && (entry.status === "watched" || entry.status === "caught_up")) {
        count += 1;
      }
    }
    return count;
  }, [allCombinedCredits, entryLookup, profile]);

  const displayedCredits = useMemo(() => {
    if (!person) return [];
    const source =
      tab === "cast"
        ? person.castCredits
        : tab === "crew"
        ? person.crewCredits
        : allCombinedCredits;

    return source
      .filter((c) => (typeFilter === "all" ? true : c.mediaType === typeFilter))
      .sort((a, b) => {
        if (sortBy === "newest") {
          return (b.releaseYear || "0000").localeCompare(a.releaseYear || "0000");
        }
        if (sortBy === "rating") {
          return b.tmdbRating - a.tmdbRating || b.popularity - a.popularity;
        }
        return b.popularity - a.popularity || (b.releaseYear || "").localeCompare(a.releaseYear || "");
      });
  }, [person, tab, typeFilter, sortBy, allCombinedCredits]);

  if (loading) {
    return (
      <div className="stack-md">
        <div className="skeleton" style={{ height: 280 }} />
        <div className="poster-grid">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="skeleton" style={{ aspectRatio: "2/3" }} />
          ))}
        </div>
      </div>
    );
  }

  if (error || !person) {
    return (
      <div className="stack-md">
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          style={{ alignSelf: "flex-start" }}
          onClick={() => router.back()}
        >
          <ArrowLeft size={16} /> Back
        </button>
        <div className="alert-banner" role="alert">
          {error || "Person not found."}
        </div>
      </div>
    );
  }

  const photoUrl = tmdbImageUrl(person.profilePath, "w500");
  const lifespan = formatLifespan(person.birthday, person.deathday);
  const longBio = person.biography.length > 460;
  const shownBio =
    !longBio || bioExpanded ? person.biography : `${person.biography.slice(0, 460).trim()}…`;

  return (
    <div className="stack-md">
      <div className="row-between">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => router.back()}>
          <ArrowLeft size={16} /> Back
        </button>
        {person.imdbId && (
          <a
            href={`https://www.imdb.com/name/${person.imdbId}/`}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-secondary btn-sm"
          >
            View on IMDb <ExternalLink size={13} />
          </a>
        )}
      </div>

      {/* Person Profile Hero */}
      <section className="surface-card person-hero">
        <div>
          {photoUrl ? (
            <img src={photoUrl} alt={person.name} className="detail-poster" />
          ) : (
            <div className="detail-poster poster-placeholder">
              <User size={40} />
              <span>{person.name}</span>
            </div>
          )}
        </div>

        <div className="stack-sm">
          <div className="row-wrap" style={{ gap: 8 }}>
            <span className="status-badge tone-gold">
              <Clapperboard size={12} /> {person.knownForDepartment}
            </span>
            {profile && watchedByMeCount > 0 && (
              <span className="status-badge tone-emerald tabular">
                <CheckCircle2 size={12} /> You&apos;ve watched {watchedByMeCount} of{" "}
                {allCombinedCredits.length}
              </span>
            )}
          </div>

          <h1 style={{ fontSize: "clamp(1.75rem, 3.5vw, 2.5rem)" }}>{person.name}</h1>

          <div className="detail-meta-row">
            {lifespan && (
              <span className="row-wrap" style={{ gap: 5 }}>
                <Calendar size={14} /> {lifespan}
              </span>
            )}
            {person.placeOfBirth && (
              <span className="row-wrap" style={{ gap: 5 }}>
                <MapPin size={14} /> {person.placeOfBirth}
              </span>
            )}
          </div>

          {person.biography ? (
            <div>
              <p
                className="detail-overview"
                style={{ marginBottom: longBio ? 8 : 0, whiteSpace: "pre-line" }}
              >
                {shownBio}
              </p>
              {longBio && (
                <button
                  type="button"
                  className="section-link"
                  style={{ background: "none", border: "none", cursor: "pointer", padding: 0 }}
                  onClick={() => setBioExpanded((v) => !v)}
                >
                  {bioExpanded ? "Show less" : "Read full biography"}
                </button>
              )}
            </div>
          ) : (
            <p className="muted" style={{ margin: 0 }}>
              No biography available for {person.name} yet.
            </p>
          )}
        </div>
      </section>

      {/* Filmography Controls */}
      <section className="stack-md">
        <div className="row-between">
          <div>
            <h2 style={{ fontSize: "1.25rem" }}>Filmography</h2>
            <p className="muted" style={{ margin: "4px 0 0", fontSize: "0.85rem" }}>
              Hover any title for a quick snapshot or to mark it watched directly.
            </p>
          </div>
          <Link href="/discover" className="section-link">
            Explore more on Discover
          </Link>
        </div>

        <div className="filter-bar" style={{ marginBottom: 4 }}>
          <div className="pill-group" role="tablist" aria-label="Credit role filter">
            <button
              type="button"
              className={`pill-btn tabular ${tab === "all" ? "active" : ""}`}
              onClick={() => setTab("all")}
            >
              All ({allCombinedCredits.length})
            </button>
            {person.castCredits.length > 0 && (
              <button
                type="button"
                className={`pill-btn tabular ${tab === "cast" ? "active" : ""}`}
                onClick={() => setTab("cast")}
              >
                Acting ({person.castCredits.length})
              </button>
            )}
            {person.crewCredits.length > 0 && (
              <button
                type="button"
                className={`pill-btn tabular ${tab === "crew" ? "active" : ""}`}
                onClick={() => setTab("crew")}
              >
                Directing &amp; Producing ({person.crewCredits.length})
              </button>
            )}
          </div>

          <div className="pill-group" role="group" aria-label="Media type">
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
            id="person-sort-select"
            className="select"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortOption)}
            aria-label="Sort credits"
          >
            <option value="popular">Most Popular</option>
            <option value="newest">Newest First</option>
            <option value="rating">Highest Rated</option>
          </select>
        </div>

        {displayedCredits.length === 0 ? (
          <div className="empty-state">
            <h3>No credits match this filter</h3>
            <p>Try switching between Movies, Series, or All credits.</p>
          </div>
        ) : (
          <div className="poster-grid">
            {displayedCredits.slice(0, 60).map((credit) => (
              <MediaCard
                key={`${tab}-${credit.mediaType}-${credit.tmdbId}`}
                tmdbId={credit.tmdbId}
                mediaType={credit.mediaType}
                title={credit.title}
                overview={credit.overview}
                posterPath={credit.posterPath}
                backdropPath={credit.backdropPath}
                releaseYear={credit.releaseYear}
                tmdbRating={credit.tmdbRating}
                subtitle={credit.roleLabel}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
