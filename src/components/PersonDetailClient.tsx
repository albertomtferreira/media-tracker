"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Bell,
  BellOff,
  Calendar,
  CheckCircle2,
  Clapperboard,
  ExternalLink,
  MapPin,
  User,
  UserCheck,
  UserPlus,
  Users,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { MediaCard } from "@/components/MediaCard";
import {
  followOrUpdatePerson,
  toggleFollowedPersonMuted,
  unfollowPerson,
} from "@/lib/firestore-actions";
import {
  followPersonDocId,
  ROLE_FILTER_LABELS,
} from "@/lib/person-tracking";
import { entryDocId, tmdbImageUrl } from "@/lib/tracking";
import type {
  FollowedPerson,
  MediaType,
  PersonRoleFilter,
  TmdbPersonCredit,
  TmdbPersonDetail,
} from "@/lib/types";

type CreditTab = "all" | "cast" | "crew";
type SortOption = "popular" | "newest" | "rating";

function formatLifespan(
  birthday: string | null,
  deathday: string | null,
  locale: string = "en-GB"
): string | null {
  if (!birthday) return null;
  const birth = new Date(`${birthday}T00:00:00Z`);
  if (Number.isNaN(birth.getTime())) return birthday;
  const end = deathday ? new Date(`${deathday}T00:00:00Z`) : new Date();
  let age = end.getUTCFullYear() - birth.getUTCFullYear();
  const mDiff = end.getUTCMonth() - birth.getUTCMonth();
  if (mDiff < 0 || (mDiff === 0 && end.getUTCDate() < birth.getUTCDate())) {
    age -= 1;
  }
  const bornStr = birth.toLocaleDateString(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  if (deathday) {
    const diedStr = end.toLocaleDateString(locale, {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
    return `${bornStr} – ${diedStr} (${age})`;
  }
  return `${bornStr} (${age})`;
}

export function PersonDetailClient({ personId }: { personId: number }) {
  const router = useRouter();
  const {
    firebaseUser,
    profile,
    activeCircle,
    myEntries,
    followedPeople,
    openSignInModal,
    getIdToken,
    locale,
    t,
  } = useApp();

  const [person, setPerson] = useState<TmdbPersonDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [tab, setTab] = useState<CreditTab>("all");
  const [typeFilter, setTypeFilter] = useState<"all" | MediaType>("all");
  const [sortBy, setSortBy] = useState<SortOption>("popular");
  const [bioExpanded, setBioExpanded] = useState(false);

  const [followBusy, setFollowBusy] = useState(false);
  const [followFeedback, setFollowFeedback] = useState<string | null>(null);
  const [circleFollowers, setCircleFollowers] = useState<FollowedPerson[]>([]);

  const myFollow = useMemo(() => {
    if (!profile) return null;
    const id = followPersonDocId(profile.uid, personId);
    return followedPeople.find((f) => f.id === id) || null;
  }, [followedPeople, profile, personId]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch(`/api/tmdb/person/${personId}?lang=${encodeURIComponent(locale)}`)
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
  }, [personId, locale]);

  // Fetch active circle members who also follow this person via isolated server API
  useEffect(() => {
    if (!firebaseUser || !profile || !activeCircle) {
      setCircleFollowers([]);
      return;
    }
    let cancelled = false;
    getIdToken()
      .then(async (token) => {
        if (!token || cancelled) return;
        const res = await fetch(
          `/api/circles/${encodeURIComponent(activeCircle.id)}/person/${personId}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (!res.ok) return;
        const data = (await res.json()) as { followers?: FollowedPerson[] };
        if (!cancelled) {
          setCircleFollowers(data.followers || []);
        }
      })
      .catch((err) => {
        if (!cancelled) console.warn("Could not load circle followers:", err);
      });

    return () => {
      cancelled = true;
    };
  }, [firebaseUser, profile, activeCircle?.id, personId, getIdToken]);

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
        return (
          b.popularity - a.popularity ||
          (b.releaseYear || "").localeCompare(a.releaseYear || "")
        );
      });
  }, [person, tab, typeFilter, sortBy, allCombinedCredits]);

  const handleToggleFollow = async () => {
    if (!firebaseUser) {
      openSignInModal();
      return;
    }
    if (!profile) return;
    setFollowBusy(true);
    setFollowFeedback(null);
    try {
      if (myFollow) {
        await unfollowPerson(profile.uid, personId);
        setFollowFeedback("Unfollowed.");
      } else {
        const res = await followOrUpdatePerson(personId);
        if (res.ok) {
          setFollowFeedback(t("person.following"));
        } else {
          setFollowFeedback(res.error || "Could not follow person.");
        }
      }
    } finally {
      setFollowBusy(false);
    }
  };

  const handleRoleFilterChange = async (roleFilter: PersonRoleFilter) => {
    if (!profile) return;
    setFollowBusy(true);
    setFollowFeedback(null);
    try {
      const res = await followOrUpdatePerson(personId, roleFilter);
      if (res.ok) {
        setFollowFeedback(`Tracking: ${ROLE_FILTER_LABELS[roleFilter]}`);
      }
    } finally {
      setFollowBusy(false);
    }
  };

  const handleToggleMute = async () => {
    if (!profile || !myFollow) return;
    setFollowBusy(true);
    try {
      await toggleFollowedPersonMuted(profile.uid, personId, !myFollow.muted);
    } finally {
      setFollowBusy(false);
    }
  };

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
          <ArrowLeft size={16} /> {t("common.back")}
        </button>
        <div className="alert-banner" role="alert">
          {error || "Person not found."}
        </div>
      </div>
    );
  }

  const photoUrl = tmdbImageUrl(person.profilePath, "w500");
  const lifespan = formatLifespan(person.birthday, person.deathday, locale);
  const longBio = person.biography.length > 460;
  const shownBio =
    !longBio || bioExpanded ? person.biography : `${person.biography.slice(0, 460).trim()}…`;

  return (
    <div className="stack-md">
      <div className="row-between">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => router.back()}>
          <ArrowLeft size={16} /> {t("common.back")}
        </button>
        {person.imdbId && (
          <a
            href={`https://www.imdb.com/name/${person.imdbId}/`}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-secondary btn-sm"
          >
            {t("person.viewImdb")} <ExternalLink size={13} />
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
                <CheckCircle2 size={12} />{" "}
                {t("person.watchedOf", {
                  watched: watchedByMeCount,
                  total: allCombinedCredits.length,
                })}
              </span>
            )}
            {circleFollowers.length > 0 && (
              <span className="status-badge tone-sky">
                <Users size={12} /> {activeCircle?.name || t("nav.circle")}:{" "}
                {circleFollowers
                  .slice(0, 3)
                  .map((f) => f.ownerName)
                  .join(", ")}
                {circleFollowers.length > 3 ? ` +${circleFollowers.length - 3}` : ""}
              </span>
            )}
          </div>

          <h1 style={{ fontSize: "clamp(1.75rem, 3.5vw, 2.5rem)" }}>{person.name}</h1>

          {/* Follow, Role Focus & Mute Controls */}
          <div className="row-wrap" style={{ marginTop: 4 }}>
            <button
              type="button"
              id="follow-person-btn"
              className={`btn btn-sm ${myFollow ? "btn-secondary" : "btn-primary"}`}
              disabled={followBusy}
              onClick={() => void handleToggleFollow()}
            >
              {myFollow ? <UserCheck size={15} /> : <UserPlus size={15} />}
              {followBusy
                ? t("home.updating")
                : myFollow
                ? t("person.following")
                : t("person.follow")}
            </button>

            {myFollow && (
              <>
                <select
                  id="person-role-filter-select"
                  className="select"
                  style={{ height: 34, fontSize: "0.82rem" }}
                  value={myFollow.roleFilter}
                  disabled={followBusy}
                  aria-label="Tracked role filter"
                  onChange={(e) =>
                    void handleRoleFilterChange(e.target.value as PersonRoleFilter)
                  }
                >
                  {(["all", "acting", "crew"] as const).map((rf) => (
                    <option key={rf} value={rf}>
                      {rf === "all"
                        ? t("common.all")
                        : rf === "acting"
                        ? t("person.castCredits")
                        : t("person.crewCredits")}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  id="mute-person-btn"
                  className={`btn btn-sm ${myFollow.muted ? "btn-secondary" : "btn-ghost"}`}
                  disabled={followBusy}
                  onClick={() => void handleToggleMute()}
                  title={myFollow.muted ? t("title.alertsOn") : t("title.muteAlerts")}
                >
                  {myFollow.muted ? <BellOff size={14} /> : <Bell size={14} />}
                  {myFollow.muted ? t("title.muted") : t("title.muteAlerts")}
                </button>
              </>
            )}
          </div>

          {followFeedback && (
            <p style={{ margin: 0, fontSize: "0.84rem", color: "var(--emerald)" }}>
              {followFeedback}
            </p>
          )}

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
                  {bioExpanded ? t("person.showLess") : t("person.readFullBio")}
                </button>
              )}
            </div>
          ) : (
            <p className="muted" style={{ margin: 0 }}>
              {t("person.noBio", { name: person.name })}
            </p>
          )}
        </div>
      </section>

      {/* Filmography Controls */}
      <section className="stack-md">
        <div className="row-between">
          <div>
            <h2 style={{ fontSize: "1.25rem" }}>{t("person.knownFor")}</h2>
            <p className="muted" style={{ margin: "4px 0 0", fontSize: "0.85rem" }}>
              {t("person.filmographyHint")}
            </p>
          </div>
          <Link href="/library?tab=following" className="section-link">
            {t("person.viewFollowing")}
          </Link>
        </div>

        <div className="filter-bar" style={{ marginBottom: 4 }}>
          <div className="pill-group" role="tablist" aria-label={t("person.knownFor")}>
            <button
              type="button"
              className={`pill-btn tabular ${tab === "all" ? "active" : ""}`}
              onClick={() => setTab("all")}
            >
              {t("common.all")} ({allCombinedCredits.length})
            </button>
            {person.castCredits.length > 0 && (
              <button
                type="button"
                className={`pill-btn tabular ${tab === "cast" ? "active" : ""}`}
                onClick={() => setTab("cast")}
              >
                {t("person.castCredits")} ({person.castCredits.length})
              </button>
            )}
            {person.crewCredits.length > 0 && (
              <button
                type="button"
                className={`pill-btn tabular ${tab === "crew" ? "active" : ""}`}
                onClick={() => setTab("crew")}
              >
                {t("person.crewCredits")} ({person.crewCredits.length})
              </button>
            )}
          </div>

          <div className="pill-group" role="group" aria-label="Media type">
            {(["all", "movie", "tv"] as const).map((mt) => (
              <button
                key={mt}
                type="button"
                className={`pill-btn ${typeFilter === mt ? "active" : ""}`}
                onClick={() => setTypeFilter(mt)}
              >
                {mt === "all"
                  ? t("common.all")
                  : mt === "movie"
                  ? t("common.movies")
                  : t("common.series")}
              </button>
            ))}
          </div>

          <select
            id="person-sort-select"
            className="select"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortOption)}
            aria-label={t("person.knownFor")}
          >
            <option value="popular">{t("person.sortPopular")}</option>
            <option value="newest">{t("person.sortNewest")}</option>
            <option value="rating">{t("person.sortRating")}</option>
          </select>
        </div>

        {displayedCredits.length === 0 ? (
          <div className="empty-state">
            <h3>{t("person.noCredits")}</h3>
            <p>{t("person.noCreditsHint")}</p>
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
