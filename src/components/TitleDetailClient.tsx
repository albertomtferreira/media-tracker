"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Bell,
  BellOff,
  Calendar,
  Check,
  Clock,
  ExternalLink,
  Eye,
  EyeOff,
  Film,
  Globe,
  ListPlus,
  Lock,
  Play,
  Star,
  Trash2,
  Tv,
  Users,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { MediaCard } from "@/components/MediaCard";
import {
  addItemToSharedList,
  emitCircleNotification,
  loadPrivateNote,
  removeMediaEntry,
  saveMediaEntry,
  savePrivateNote,
  toggleEntryMuted,
} from "@/lib/firestore-actions";
import {
  computeTvProgressFromEpisodes,
  entryDocId,
  episodeKey,
  formatEpisodeLabel,
  isEpisodeAired,
  isRegularSeasonEpisodeKey,
  RATING_OPTIONS,
  STREAMING_REGIONS,
  tmdbImageUrl,
  todayIsoDate,
  WATCH_STATUS_META,
  WATCH_STATUS_ORDER,
} from "@/lib/tracking";
import { getLocalizedSeriesStatus, getLocalizedStatusLabel } from "@/lib/i18n";
import type {
  ActivityAction,
  MediaEntry,
  MediaType,
  TmdbEpisode,
  TmdbTitleDetail,
  WatchStatus,
} from "@/lib/types";

interface TitleDetailClientProps {
  mediaType: MediaType;
  tmdbId: number;
}

export function TitleDetailClient({ mediaType, tmdbId }: TitleDetailClientProps) {
  const {
    firebaseUser,
    profile,
    activeCircle,
    myEntries,
    sharedLists,
    openSignInModal,
    getIdToken,
    locale,
    t,
  } = useApp();

  const [detail, setDetail] = useState<TmdbTitleDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [selectedRegion, setSelectedRegion] = useState<string>("GB");
  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [episodesBySeason, setEpisodesBySeason] = useState<Record<number, TmdbEpisode[]>>({});
  const [loadingSeason, setLoadingSeason] = useState(false);

  const [circleEntries, setCircleEntries] = useState<MediaEntry[]>([]);
  const [ratingInput, setRatingInput] = useState<string>("");
  const [watchedAtInput, setWatchedAtInput] = useState<string>("");
  const [noteInput, setNoteInput] = useState<string>("");
  const [isPrivateNote, setIsPrivateNote] = useState<boolean>(false);
  const [isSpoilerNote, setIsSpoilerNote] = useState<boolean>(false);
  const [revealedSpoilers, setRevealedSpoilers] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState<boolean>(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [selectedListId, setSelectedListId] = useState<string>("");
  const [listFeedback, setListFeedback] = useState<string | null>(null);

  const myEntry = useMemo(() => {
    if (!profile) return null;
    const id = entryDocId(profile.uid, mediaType, tmdbId);
    return myEntries.find((e) => e.id === id) || null;
  }, [myEntries, profile, mediaType, tmdbId]);

  useEffect(() => {
    if (profile?.region) {
      setSelectedRegion(profile.region);
    }
  }, [profile?.region]);

  // Load TMDB title detail in active locale
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);
    setEpisodesBySeason({});
    fetch(`/api/tmdb/title/${mediaType}/${tmdbId}?lang=${encodeURIComponent(locale)}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Could not load title details");
        }
        return data as TmdbTitleDetail;
      })
      .then((data) => {
        if (cancelled) return;
        setDetail(data);
        if (data.mediaType === "tv" && data.seasons.length > 0) {
          const firstRegular = data.seasons.find((s) => s.seasonNumber > 0) || data.seasons[0];
          setSelectedSeason(firstRegular.seasonNumber);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : "Failed to load details");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [mediaType, tmdbId, locale]);

  // Fetch season episodes for selected TV season & preload regular seasons for accurate Up Next math
  const fetchSeason = useCallback(
    async (seasonNumber: number): Promise<TmdbEpisode[]> => {
      if (episodesBySeason[seasonNumber]) {
        return episodesBySeason[seasonNumber];
      }
      const res = await fetch(
        `/api/tmdb/title/tv/${tmdbId}/season/${seasonNumber}?lang=${encodeURIComponent(locale)}`
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not load episodes");
      }
      const eps = (data.episodes || []) as TmdbEpisode[];
      setEpisodesBySeason((prev) => ({ ...prev, [seasonNumber]: eps }));
      return eps;
    },
    [episodesBySeason, tmdbId, locale]
  );

  useEffect(() => {
    if (!detail || detail.mediaType !== "tv") return;
    let cancelled = false;
    setLoadingSeason(true);
    fetchSeason(selectedSeason)
      .catch((err) => console.error(err))
      .finally(() => {
        if (!cancelled) setLoadingSeason(false);
      });
    return () => {
      cancelled = true;
    };
  }, [detail, selectedSeason, fetchSeason]);

  // Hydrate form inputs from myEntry + privateNote
  useEffect(() => {
    setRatingInput(
      typeof myEntry?.rating === "number" && myEntry.rating > 0
        ? String(myEntry.rating)
        : ""
    );
    setWatchedAtInput(myEntry?.watchedAt || "");

    if (!profile) {
      setNoteInput("");
      setIsPrivateNote(false);
      return;
    }

    if (myEntry?.hasPrivateNote) {
      setIsPrivateNote(true);
      setIsSpoilerNote(false);
      loadPrivateNote(profile.uid, mediaType, tmdbId)
        .then((note) => setNoteInput(note?.text || ""))
        .catch(() => setNoteInput(""));
    } else {
      setIsPrivateNote(false);
      setIsSpoilerNote(Boolean(myEntry?.isSpoiler));
      setNoteInput(myEntry?.publicNote || "");
    }
  }, [myEntry?.id, myEntry?.rating, myEntry?.watchedAt, myEntry?.publicNote, myEntry?.isSpoiler, myEntry?.hasPrivateNote, profile, mediaType, tmdbId]);

  // Fetch active circle members' entries on this title via isolated server API
  useEffect(() => {
    if (!firebaseUser || !profile || !activeCircle) {
      setCircleEntries([]);
      return;
    }
    let cancelled = false;
    getIdToken()
      .then(async (token) => {
        if (!token || cancelled) return;
        const res = await fetch(
          `/api/circles/${encodeURIComponent(activeCircle.id)}/title/${mediaType}/${tmdbId}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (!res.ok) return;
        const data = (await res.json()) as { entries?: MediaEntry[] };
        if (!cancelled) {
          setCircleEntries(data.entries || []);
        }
      })
      .catch((err) => {
        if (!cancelled) console.warn("Could not load circle entries:", err);
      });

    return () => {
      cancelled = true;
    };
  }, [firebaseUser, profile, activeCircle?.id, tmdbId, mediaType, getIdToken]);

  const ensureSignedInProfile = async (): Promise<boolean> => {
    if (!firebaseUser) {
      openSignInModal();
      return false;
    }
    return Boolean(profile);
  };

  const loadAllRegularEpisodes = async (): Promise<TmdbEpisode[]> => {
    if (!detail || detail.mediaType !== "tv") return [];
    const regularSeasons = detail.seasons.filter((s) => s.seasonNumber > 0);
    const results = await Promise.all(
      regularSeasons.map(async (s) => {
        if (episodesBySeason[s.seasonNumber]) {
          return episodesBySeason[s.seasonNumber];
        }
        try {
          return await fetchSeason(s.seasonNumber);
        } catch {
          return [] as TmdbEpisode[];
        }
      })
    );
    return results.flat();
  };

  const handleStatusChange = async (newStatus: WatchStatus) => {
    if (!detail) return;
    if (!(await ensureSignedInProfile()) || !profile) return;

    setSaving(true);
    setSaveFeedback(null);
    try {
      let activityAction: ActivityAction | null = null;
      if (newStatus === "want_to_watch") activityAction = "added_to_watchlist";
      else if (newStatus === "watching") activityAction = "started";
      else if (newStatus === "caught_up") activityAction = "caught_up";
      else if (newStatus === "watched") activityAction = "watched";

      let watchedEpisodes = myEntry?.watchedEpisodes || [];
      let airedEpisodesCount = myEntry?.airedEpisodesCount || 0;
      let nextEpisode = myEntry?.nextEpisode ?? null;
      let totalSeasons = detail.seasons.filter((s) => s.seasonNumber > 0).length;

      if (detail.mediaType === "tv") {
        const allRegular = await loadAllRegularEpisodes();
        if (newStatus === "watched") {
          const airedKeys = allRegular
            .filter((ep) => isEpisodeAired(ep.airDate))
            .map((ep) => episodeKey(ep.seasonNumber, ep.episodeNumber));
          watchedEpisodes = Array.from(new Set([...watchedEpisodes, ...airedKeys]));
        }
        const computed = computeTvProgressFromEpisodes({
          allRegularEpisodes: allRegular,
          watchedEpisodes,
          seriesStatus: detail.seriesStatus,
          previousStatus: newStatus,
          trigger: "sync",
        });
        airedEpisodesCount = computed.airedEpisodesCount;
        nextEpisode = computed.nextEpisode;
      }

      const nextWatchedAt =
        newStatus === "watched" || newStatus === "caught_up"
          ? watchedAtInput || todayIsoDate()
          : watchedAtInput;

      await saveMediaEntry({
        profile,
        existing: myEntry,
        tmdbId: detail.tmdbId,
        mediaType: detail.mediaType,
        title: detail.title,
        posterPath: detail.posterPath,
        backdropPath: detail.backdropPath,
        releaseYear: detail.releaseYear,
        genres: detail.genres.map((g) => g.name),
        runtimeMinutes: detail.runtimeMinutes,
        tmdbRating: detail.tmdbRating,
        seriesStatus: detail.seriesStatus,
        status: newStatus,
        watchedAt: nextWatchedAt,
        watchedEpisodes,
        airedEpisodesCount,
        totalSeasons,
        nextEpisode,
        activityAction,
      });
      setSaveFeedback(
        t("title.savedAs", { status: getLocalizedStatusLabel(locale, newStatus) })
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    if (!(await ensureSignedInProfile()) || !profile) return;

    setSaving(true);
    setSaveFeedback(null);
    try {
      const parsedRating = ratingInput ? Number(ratingInput) : null;
      const trimmedNote = noteInput.trim();
      const targetStatus: WatchStatus =
        myEntry?.status || (parsedRating ? "watched" : "want_to_watch");

      if (isPrivateNote) {
        if (trimmedNote.length > 0 || myEntry?.hasPrivateNote) {
          await savePrivateNote({
            uid: profile.uid,
            mediaType: detail.mediaType,
            tmdbId: detail.tmdbId,
            text: trimmedNote,
          });
        }
      } else if (myEntry?.hasPrivateNote) {
        // Switched from private -> public; clear old private doc
        await savePrivateNote({
          uid: profile.uid,
          mediaType: detail.mediaType,
          tmdbId: detail.tmdbId,
          text: "",
        });
      }

      let activityAction: ActivityAction | null = null;
      if (parsedRating && parsedRating !== myEntry?.rating) {
        activityAction = "rated";
      } else if (!isPrivateNote && trimmedNote && trimmedNote !== myEntry?.publicNote) {
        activityAction = "reviewed";
      }

      await saveMediaEntry({
        profile,
        existing: myEntry,
        tmdbId: detail.tmdbId,
        mediaType: detail.mediaType,
        title: detail.title,
        posterPath: detail.posterPath,
        backdropPath: detail.backdropPath,
        releaseYear: detail.releaseYear,
        genres: detail.genres.map((g) => g.name),
        runtimeMinutes: detail.runtimeMinutes,
        tmdbRating: detail.tmdbRating,
        seriesStatus: detail.seriesStatus,
        status: targetStatus,
        rating: parsedRating,
        publicNote: isPrivateNote ? "" : trimmedNote,
        isSpoiler: !isPrivateNote && trimmedNote.length > 0 && isSpoilerNote,
        hasPrivateNote: isPrivateNote && trimmedNote.length > 0,
        watchedAt: watchedAtInput,
        activityAction,
      });

      if (activityAction === "rated" || activityAction === "reviewed") {
        void emitCircleNotification({
          type: "friend_review",
          tmdbId: detail.tmdbId,
          mediaType: detail.mediaType,
          title: detail.title,
          posterPath: detail.posterPath || "",
          rating: parsedRating,
          hasNote: !isPrivateNote && trimmedNote.length > 0,
        });
      }

      setSaveFeedback(t("title.detailsSaved"));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEpisodes = async (
    keysToToggle: string[],
    forceChecked?: boolean,
    episodeLabel?: string
  ) => {
    if (!detail || detail.mediaType !== "tv") return;
    if (!(await ensureSignedInProfile()) || !profile) return;

    setSaving(true);
    setSaveFeedback(null);
    try {
      const currentSet = new Set(myEntry?.watchedEpisodes || []);
      for (const k of keysToToggle) {
        const shouldCheck = forceChecked !== undefined ? forceChecked : !currentSet.has(k);
        if (shouldCheck) currentSet.add(k);
        else currentSet.delete(k);
      }
      const nextWatchedEpisodes = Array.from(currentSet);
      const allRegular = await loadAllRegularEpisodes();
      const progress = computeTvProgressFromEpisodes({
        allRegularEpisodes: allRegular,
        watchedEpisodes: nextWatchedEpisodes,
        seriesStatus: detail.seriesStatus,
        previousStatus: myEntry?.status,
        trigger: "episode_toggle",
      });

      let activityAction: ActivityAction | null = null;
      if (progress.status === "caught_up" && myEntry?.status !== "caught_up") {
        activityAction = "caught_up";
      } else if (progress.status === "watched" && myEntry?.status !== "watched") {
        activityAction = "watched";
      } else if (
        progress.status === "watching" &&
        (!myEntry || myEntry.status === "want_to_watch")
      ) {
        activityAction = "started";
      }

      await saveMediaEntry({
        profile,
        existing: myEntry,
        tmdbId: detail.tmdbId,
        mediaType: "tv",
        title: detail.title,
        posterPath: detail.posterPath,
        backdropPath: detail.backdropPath,
        releaseYear: detail.releaseYear,
        genres: detail.genres.map((g) => g.name),
        runtimeMinutes: detail.runtimeMinutes,
        tmdbRating: detail.tmdbRating,
        seriesStatus: detail.seriesStatus,
        status: progress.status,
        watchedAt:
          progress.status === "watched" || progress.status === "caught_up"
            ? myEntry?.watchedAt || todayIsoDate()
            : myEntry?.watchedAt || "",
        watchedEpisodes: nextWatchedEpisodes,
        airedEpisodesCount: progress.airedEpisodesCount,
        totalSeasons: detail.seasons.filter((s) => s.seasonNumber > 0).length,
        nextEpisode: progress.nextEpisode,
        activityAction,
        episodeLabel,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async () => {
    if (!profile || !myEntry) return;
    setSaving(true);
    try {
      await removeMediaEntry(profile.uid, mediaType, tmdbId);
      setSaveFeedback(t("title.removedFromLibrary"));
    } finally {
      setSaving(false);
    }
  };

  const handleAddToSharedList = async () => {
    if (!detail || !profile || !selectedListId) return;
    const list = sharedLists.find((l) => l.id === selectedListId);
    if (!list || !list.circleId) return;
    setListFeedback(null);
    await addItemToSharedList({
      listId: list.id,
      listName: list.name,
      circleId: list.circleId,
      profile,
      tmdbId: detail.tmdbId,
      mediaType: detail.mediaType,
      title: detail.title,
      posterPath: detail.posterPath,
      releaseYear: detail.releaseYear,
      tmdbRating: detail.tmdbRating,
    });
    setListFeedback(t("title.addedToList", { name: list.name }));
    setSelectedListId("");
  };

  if (loading) {
    return (
      <div className="stack-md">
        <div className="skeleton" style={{ height: 320 }} />
        <div className="skeleton" style={{ height: 220 }} />
      </div>
    );
  }

  if (errorMsg || !detail) {
    return (
      <div className="stack-md">
        <Link href="/discover" className="btn btn-ghost btn-sm" style={{ alignSelf: "flex-start" }}>
          <ArrowLeft size={16} /> {t("common.back")}
        </Link>
        <div className="alert-banner" role="alert">
          {errorMsg || "Title not found."}
        </div>
      </div>
    );
  }

  const backdropUrl = tmdbImageUrl(detail.backdropPath, "w1280");
  const posterUrl = tmdbImageUrl(detail.posterPath, "w500");
  const regionProviders = detail.providersByRegion[selectedRegion];
  const watchedSet = new Set(myEntry?.watchedEpisodes || []);
  const regularWatchedCount = (myEntry?.watchedEpisodes || []).filter(isRegularSeasonEpisodeKey).length;
  const currentSeasonEpisodes = episodesBySeason[selectedSeason] || [];
  const currentSeasonAiredKeys = currentSeasonEpisodes
    .filter((ep) => isEpisodeAired(ep.airDate))
    .map((ep) => episodeKey(ep.seasonNumber, ep.episodeNumber));
  const allCurrentSeasonWatched =
    currentSeasonAiredKeys.length > 0 &&
    currentSeasonAiredKeys.every((k) => watchedSet.has(k));

  const sortedSeasons = [...detail.seasons].sort((a, b) => {
    if (a.seasonNumber === 0) return 1;
    if (b.seasonNumber === 0) return -1;
    return a.seasonNumber - b.seasonNumber;
  });

  return (
    <div className="stack-md">
      <div className="row-between">
        <Link href="/discover" className="btn btn-ghost btn-sm">
          <ArrowLeft size={16} /> {t("common.back")}
        </Link>
        {detail.trailerKey && (
          <a
            href={`https://www.youtube.com/watch?v=${detail.trailerKey}`}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-secondary btn-sm"
          >
            <Play size={15} /> {t("title.watchTrailer")} <ExternalLink size={13} />
          </a>
        )}
      </div>

      <section className="detail-backdrop">
        {backdropUrl && (
          <img src={backdropUrl} alt="" className="detail-backdrop-img" />
        )}
        <div className="detail-backdrop-scrim">
          <div>
            {posterUrl ? (
              <img src={posterUrl} alt={detail.title} className="detail-poster" />
            ) : (
              <div className="detail-poster poster-placeholder">
                {detail.mediaType === "tv" ? <Tv size={36} /> : <Film size={36} />}
                <span>{detail.title}</span>
              </div>
            )}
          </div>

          <div className="detail-info">
            <div className="row-wrap" style={{ marginBottom: 8 }}>
              <span className="status-badge tone-slate">
                {detail.mediaType === "tv" ? t("common.series") : t("common.movie")}
              </span>
              {detail.seriesStatus && (
                <span className="status-badge tone-sky">
                  {getLocalizedSeriesStatus(locale, detail.seriesStatus)}
                </span>
              )}
              {myEntry && (
                <span className={`status-badge tone-${WATCH_STATUS_META[myEntry.status].tone}`}>
                  {getLocalizedStatusLabel(locale, myEntry.status)}
                </span>
              )}
            </div>

            <h1>{detail.title}</h1>
            {detail.tagline && <p className="detail-tagline">&ldquo;{detail.tagline}&rdquo;</p>}

            <div className="detail-meta-row tabular">
              {detail.releaseYear && (
                <span className="row-wrap" style={{ gap: 5 }}>
                  <Calendar size={14} /> {detail.releaseYear}
                </span>
              )}
              {detail.runtimeMinutes ? (
                <span className="row-wrap" style={{ gap: 5 }}>
                  <Clock size={14} /> {detail.runtimeMinutes}m
                  {detail.mediaType === "tv" ? " / ep" : ""}
                </span>
              ) : null}
              {detail.tmdbRating > 0 && (
                <span className="row-wrap" style={{ gap: 5, color: "var(--accent)", fontWeight: 700 }}>
                  <Star size={14} fill="currentColor" /> {detail.tmdbRating.toFixed(1)} / 10
                  <span className="muted" style={{ fontWeight: 400 }}>
                    ({detail.voteCount.toLocaleString(locale)})
                  </span>
                </span>
              )}
              {detail.mediaType === "tv" && detail.numberOfSeasons > 0 && (
                <span>
                  {detail.numberOfSeasons}{" "}
                  {detail.numberOfSeasons === 1
                    ? t("title.seasonSingular")
                    : t("title.seasonPlural")}
                </span>
              )}
            </div>

            {detail.genres.length > 0 && (
              <div className="genre-chips">
                {detail.genres.map((g) => (
                  <span key={g.id} className="genre-chip">
                    {g.name}
                  </span>
                ))}
              </div>
            )}

            <p className="detail-overview">
              {detail.overview || t("title.noOverview")}
            </p>

            {/* Quick Status Buttons */}
            <div className="stack-sm">
              <div className="row-wrap">
                {WATCH_STATUS_ORDER.map((statusKey) => {
                  const active = myEntry?.status === statusKey;
                  return (
                    <button
                      key={statusKey}
                      type="button"
                      id={`status-btn-${statusKey}`}
                      className={`btn btn-sm ${active ? "btn-primary" : "btn-secondary"}`}
                      onClick={() => void handleStatusChange(statusKey)}
                      disabled={saving}
                    >
                      {active && <Check size={14} />}
                      {getLocalizedStatusLabel(locale, statusKey)}
                    </button>
                  );
                })}
                {myEntry && (
                  <>
                    <button
                      type="button"
                      id="mute-title-btn"
                      className={`btn btn-sm ${myEntry.muted ? "btn-secondary" : "btn-ghost"}`}
                      onClick={() =>
                        void toggleEntryMuted(
                          profile!.uid,
                          mediaType,
                          tmdbId,
                          !myEntry.muted
                        )
                      }
                      disabled={saving}
                      title={myEntry.muted ? t("title.alertsOn") : t("title.muteAlerts")}
                    >
                      {myEntry.muted ? <BellOff size={14} /> : <Bell size={14} />}
                      {myEntry.muted ? t("title.muted") : t("title.muteAlerts")}
                    </button>
                    <button
                      type="button"
                      id="remove-entry-btn"
                      className="btn btn-sm btn-danger"
                      onClick={() => void handleRemove()}
                      disabled={saving}
                      title={t("title.removeEntry")}
                    >
                      <Trash2 size={14} /> {t("title.remove")}
                    </button>
                  </>
                )}
              </div>

              {sharedLists.length > 0 && (
                <div className="row-wrap" style={{ marginTop: 4 }}>
                  <select
                    id="add-to-shared-list-select"
                    className="select"
                    value={selectedListId}
                    onChange={(e) => setSelectedListId(e.target.value)}
                    aria-label={t("title.addToSharedList")}
                  >
                    <option value="">{t("title.selectSharedList")}</option>
                    {sharedLists.map((list) => (
                      <option key={list.id} value={list.id}>
                        {list.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    id="add-to-shared-list-btn"
                    className="btn btn-secondary btn-sm"
                    onClick={() => void handleAddToSharedList()}
                    disabled={!selectedListId}
                  >
                    <ListPlus size={15} /> {t("title.add")}
                  </button>
                  {listFeedback && (
                    <span style={{ fontSize: "0.84rem", color: "var(--emerald)" }}>
                      {listFeedback}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      <div className="detail-grid">
        {/* Left Main Column: Episodes (for TV) + Where to Watch + Cast */}
        <div className="stack-md">
          {/* Where to Watch */}
          <section className="surface-card stack-sm">
            <div className="row-between">
              <div className="row-wrap" style={{ gap: 8 }}>
                <h2 style={{ fontSize: "1.1rem", display: "inline-flex", alignItems: "center", gap: 8 }}>
                  <Globe size={18} /> {t("title.whereToWatch")}
                </h2>
                {regionProviders &&
                  profile?.streamingServiceIds &&
                  profile.streamingServiceIds.length > 0 &&
                  [...regionProviders.flatrate, ...regionProviders.free].some((p) =>
                    profile.streamingServiceIds?.includes(p.providerId)
                  ) && (
                    <span className="status-badge tone-emerald">
                      {t("title.onYourServices")}
                    </span>
                  )}
              </div>
              <select
                id="provider-region-select"
                className="select"
                style={{ height: 32 }}
                value={selectedRegion}
                onChange={(e) => setSelectedRegion(e.target.value)}
                aria-label={t("circle.regionTitle")}
              >
                {STREAMING_REGIONS.map((r) => (
                  <option key={r.code} value={r.code}>
                    {r.name} ({r.code})
                  </option>
                ))}
              </select>
            </div>

            {!regionProviders ||
            (regionProviders.flatrate.length === 0 &&
              regionProviders.free.length === 0 &&
              regionProviders.rent.length === 0 &&
              regionProviders.buy.length === 0) ? (
              <p className="muted" style={{ margin: 0, fontSize: "0.9rem" }}>
                {t("title.noProviders")} ({selectedRegion})
              </p>
            ) : (
              <div className="stack-sm">
                {regionProviders.flatrate.length > 0 && (
                  <div>
                    <div
                      className="muted"
                      style={{ fontSize: "0.78rem", fontWeight: 600, textTransform: "uppercase" }}
                    >
                      {t("title.stream")}
                    </div>
                    <div className="provider-row">
                      {regionProviders.flatrate.map((p) => {
                        const isMine = profile?.streamingServiceIds?.includes(p.providerId);
                        return (
                          <span
                            key={`flat-${p.providerId}`}
                            className={`provider-badge ${isMine ? "provider-mine" : ""}`}
                          >
                            <img src={tmdbImageUrl(p.logoPath, "w185") || ""} alt={p.providerName} />
                            {p.providerName}
                            {isMine && <Check size={13} style={{ color: "var(--emerald)" }} />}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                )}
                {regionProviders.free.length > 0 && (
                  <div>
                    <div
                      className="muted"
                      style={{ fontSize: "0.78rem", fontWeight: 600, textTransform: "uppercase" }}
                    >
                      {t("title.freeWithAds")}
                    </div>
                    <div className="provider-row">
                      {regionProviders.free.map((p) => (
                        <span key={`free-${p.providerId}`} className="provider-badge">
                          <img src={tmdbImageUrl(p.logoPath, "w185") || ""} alt={p.providerName} />
                          {p.providerName}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {(regionProviders.rent.length > 0 || regionProviders.buy.length > 0) && (
                  <div>
                    <div
                      className="muted"
                      style={{ fontSize: "0.78rem", fontWeight: 600, textTransform: "uppercase" }}
                    >
                      {t("title.rentBuy")}
                    </div>
                    <div className="provider-row">
                      {Array.from(
                        new Map(
                          [...regionProviders.rent, ...regionProviders.buy].map((p) => [
                            p.providerId,
                            p,
                          ])
                        ).values()
                      )
                        .slice(0, 8)
                        .map((p) => (
                          <span key={`rb-${p.providerId}`} className="provider-badge">
                            <img src={tmdbImageUrl(p.logoPath, "w185") || ""} alt={p.providerName} />
                            {p.providerName}
                          </span>
                        ))}
                    </div>
                  </div>
                )}
                {regionProviders.link && (
                  <a
                    href={regionProviders.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="section-link"
                    style={{ alignSelf: "flex-start" }}
                  >
                    {t("title.viewAllProviders")}
                  </a>
                )}
              </div>
            )}
          </section>

          {/* TV Episode Checklist */}
          {detail.mediaType === "tv" && sortedSeasons.length > 0 && (
            <section className="surface-card stack-md">
              <div className="row-between">
                <div>
                  <h2 style={{ fontSize: "1.15rem" }}>{t("title.episodesAndSeasons")}</h2>
                  <p className="muted tabular" style={{ margin: "4px 0 0", fontSize: "0.84rem" }}>
                    {t("title.airedWatchedSummary", {
                      watched: regularWatchedCount,
                      total: myEntry?.airedEpisodesCount ? ` / ${myEntry.airedEpisodesCount}` : "",
                    })}
                  </p>
                </div>

                {currentSeasonAiredKeys.length > 0 && (() => {
                  const activeSeasonObj = sortedSeasons.find(
                    (s) => s.seasonNumber === selectedSeason
                  );
                  const activeSeasonName = activeSeasonObj?.name?.trim() || "";
                  const isGenericSeasonName =
                    !activeSeasonName ||
                    /^(season|temporada|saison)\s+\d+$/i.test(activeSeasonName);
                  const activeSeasonLabel =
                    selectedSeason === 0
                      ? t("title.specials")
                      : isGenericSeasonName
                        ? t("title.seasonN", { n: selectedSeason })
                        : activeSeasonName;
                  return (
                    <button
                      type="button"
                      id="bulk-season-toggle-btn"
                      className="btn btn-secondary btn-sm"
                      disabled={saving}
                      onClick={() =>
                        void handleToggleEpisodes(
                          currentSeasonAiredKeys,
                          !allCurrentSeasonWatched,
                          activeSeasonLabel
                        )
                      }
                    >
                      <Check size={14} />
                      {allCurrentSeasonWatched
                        ? t("title.unmarkSeasonN", { n: selectedSeason })
                        : t("title.markSeasonNWatched", { n: selectedSeason })}
                    </button>
                  );
                })()}
              </div>

              <div className="pill-group" role="tablist" aria-label={t("title.episodesAndSeasons")}>
                {sortedSeasons.map((season) => {
                  const rawName = (season.name || "").trim();
                  const isGeneric =
                    !rawName || /^(season|temporada|saison)\s+\d+$/i.test(rawName);
                  const label =
                    season.seasonNumber === 0
                      ? t("title.specials")
                      : isGeneric
                        ? t("title.seasonN", { n: season.seasonNumber })
                        : rawName;
                  return (
                    <button
                      key={season.id}
                      type="button"
                      role="tab"
                      aria-selected={selectedSeason === season.seasonNumber}
                      className={`pill-btn ${selectedSeason === season.seasonNumber ? "active" : ""}`}
                      onClick={() => setSelectedSeason(season.seasonNumber)}
                    >
                      <span>{label}</span>
                      {season.episodeCount > 0 && (
                        <span className="pill-count tabular">{season.episodeCount}</span>
                      )}
                    </button>
                  );
                })}
              </div>

              {selectedSeason === 0 && (
                <p className="muted" style={{ margin: 0, fontSize: "0.84rem" }}>
                  {t("title.specialsNote")}
                </p>
              )}

              {loadingSeason ? (
                <div className="stack-sm">
                  <div className="skeleton" style={{ height: 76 }} />
                  <div className="skeleton" style={{ height: 76 }} />
                  <div className="skeleton" style={{ height: 76 }} />
                </div>
              ) : currentSeasonEpisodes.length === 0 ? (
                <p className="muted">{t("title.noEpisodes")}</p>
              ) : (
                <div className="episode-list">
                  {currentSeasonEpisodes.map((ep) => {
                    const key = episodeKey(ep.seasonNumber, ep.episodeNumber);
                    const isChecked = watchedSet.has(key);
                    const aired = isEpisodeAired(ep.airDate);
                    const stillUrl = tmdbImageUrl(ep.stillPath, "w342");

                    return (
                      <div key={ep.id} className={`episode-row ${isChecked ? "watched" : ""}`}>
                        <button
                          type="button"
                          id={`ep-check-${key}`}
                          className={`episode-check ${isChecked ? "checked" : ""}`}
                          aria-label={formatEpisodeLabel(ep.seasonNumber, ep.episodeNumber)}
                          disabled={saving}
                          onClick={() =>
                            void handleToggleEpisodes(
                              [key],
                              !isChecked,
                              formatEpisodeLabel(ep.seasonNumber, ep.episodeNumber)
                            )
                          }
                        >
                          {isChecked && <Check size={15} strokeWidth={2.8} />}
                        </button>

                        {stillUrl ? (
                          <img src={stillUrl} alt={ep.name} className="episode-still" loading="lazy" />
                        ) : (
                          <div className="episode-still poster-placeholder" style={{ fontSize: "0.72rem" }}>
                            {formatEpisodeLabel(ep.seasonNumber, ep.episodeNumber)}
                          </div>
                        )}

                        <div>
                          <div className="row-wrap" style={{ gap: 8 }}>
                            <span className="episode-title">
                              {formatEpisodeLabel(ep.seasonNumber, ep.episodeNumber)} · {ep.name}
                            </span>
                            {!aired && (
                              <span className="status-badge tone-slate">
                                {ep.airDate ? t("title.airsOn", { date: ep.airDate }) : "TBA"}
                              </span>
                            )}
                          </div>
                          <div className="episode-meta tabular">
                            {ep.airDate || t("title.airDateTba")}
                            {ep.runtime ? ` · ${ep.runtime}m` : ""}
                            {ep.voteAverage > 0 ? ` · TMDB ${ep.voteAverage}` : ""}
                          </div>
                          {ep.overview && <p className="episode-overview">{ep.overview}</p>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* Directors & Producers */}
          {detail.crew && detail.crew.length > 0 && (
            <section className="surface-card stack-sm">
              <div className="row-between">
                <h2 style={{ fontSize: "1.1rem" }}>{t("title.crew")}</h2>
                <span className="muted" style={{ fontSize: "0.78rem" }}>
                  {t("title.clickExploreCrew")}
                </span>
              </div>
              <div className="row-wrap" style={{ gap: 10 }}>
                {detail.crew.map((person) => (
                  <Link
                    key={`crew-${person.id}`}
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
                      <span className="avatar-fallback avatar-sm">{person.name[0]}</span>
                    )}
                    <div>
                      <div style={{ fontWeight: 600, fontSize: "0.84rem" }}>{person.name}</div>
                      <div className="muted" style={{ fontSize: "0.73rem" }}>
                        {person.jobs.slice(0, 2).join(", ")}
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {/* Top Cast */}
          {detail.cast.length > 0 && (
            <section className="surface-card stack-sm">
              <div className="row-between">
                <h2 style={{ fontSize: "1.1rem" }}>{t("title.cast")}</h2>
                <span className="muted" style={{ fontSize: "0.78rem" }}>
                  {t("title.clickExploreCast")}
                </span>
              </div>
              <div className="row-wrap" style={{ gap: 10 }}>
                {detail.cast.slice(0, 12).map((person) => (
                  <Link
                    key={`cast-${person.id}`}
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
                      <span className="avatar-fallback avatar-sm">{person.name[0]}</span>
                    )}
                    <div>
                      <div style={{ fontWeight: 600, fontSize: "0.84rem" }}>{person.name}</div>
                      {person.character && (
                        <div className="muted" style={{ fontSize: "0.73rem" }}>
                          {person.character}
                        </div>
                      )}
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* Right Sidebar: Personal Log (Rating, Date, Note + Private Toggle) + Friends */}
        <aside className="stack-md">
          <section className="surface-card stack-md">
            <h2 style={{ fontSize: "1.1rem" }}>{t("title.yourLog")}</h2>
            <form onSubmit={handleSaveDetails} className="stack-md">
              <div className="stack-sm" style={{ gap: 6 }}>
                <label htmlFor="rating-select" style={{ fontSize: "0.84rem", fontWeight: 600 }}>
                  {t("title.ratingScale")}
                </label>
                <select
                  id="rating-select"
                  className="select"
                  value={ratingInput}
                  onChange={(e) => setRatingInput(e.target.value)}
                >
                  <option value="">{t("title.noRating")}</option>
                  {[...RATING_OPTIONS].reverse().map((r) => (
                    <option key={r} value={String(r)}>
                      {r.toFixed(1)} / 10
                    </option>
                  ))}
                </select>
              </div>

              <div className="stack-sm" style={{ gap: 6 }}>
                <label htmlFor="watched-date-input" style={{ fontSize: "0.84rem", fontWeight: 600 }}>
                  {t("title.watchedDate")}
                </label>
                <input
                  id="watched-date-input"
                  type="date"
                  className="input"
                  value={watchedAtInput}
                  onChange={(e) => setWatchedAtInput(e.target.value)}
                />
              </div>

              <div className="stack-sm" style={{ gap: 6 }}>
                <div className="row-between" style={{ flexWrap: "wrap", gap: 8 }}>
                  <label htmlFor="note-textarea" style={{ fontSize: "0.84rem", fontWeight: 600 }}>
                    {t("title.reviewLabel")}
                  </label>
                  <div className="row-wrap" style={{ gap: 12 }}>
                    {!isPrivateNote && (
                      <label
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 5,
                          fontSize: "0.8rem",
                          cursor: "pointer",
                          color: isSpoilerNote ? "var(--crimson)" : "var(--ink-secondary)",
                        }}
                      >
                        <input
                          id="spoiler-note-toggle"
                          type="checkbox"
                          checked={isSpoilerNote}
                          onChange={(e) => setIsSpoilerNote(e.target.checked)}
                        />
                        <EyeOff size={13} /> {t("title.spoilerBadge")}
                      </label>
                    )}
                    <label
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                        fontSize: "0.8rem",
                        cursor: "pointer",
                        color: isPrivateNote ? "var(--accent)" : "var(--ink-secondary)",
                      }}
                    >
                      <input
                        id="private-note-toggle"
                        type="checkbox"
                        checked={isPrivateNote}
                        onChange={(e) => setIsPrivateNote(e.target.checked)}
                      />
                      <Lock size={13} /> {t("title.privateNote")}
                    </label>
                  </div>
                </div>
                <textarea
                  id="note-textarea"
                  className="textarea"
                  placeholder={
                    isPrivateNote
                      ? t("title.privatePlaceholder")
                      : t("title.reviewPlaceholder")
                  }
                  value={noteInput}
                  maxLength={2000}
                  onChange={(e) => setNoteInput(e.target.value)}
                />
                <span className="muted" style={{ fontSize: "0.75rem" }}>
                  {isPrivateNote
                    ? t("title.privateHint")
                    : isSpoilerNote
                    ? t("title.spoilerHint")
                    : t("title.publicHint")}
                </span>
              </div>

              <div className="row-between">
                <button
                  type="submit"
                  id="save-log-btn"
                  className="btn btn-primary"
                  disabled={saving}
                >
                  {saving ? t("common.saving") : firebaseUser ? t("title.saveEntry") : t("header.signIn")}
                </button>
                {saveFeedback && (
                  <span style={{ fontSize: "0.82rem", color: "var(--emerald)" }}>
                    {saveFeedback}
                  </span>
                )}
              </div>
            </form>
          </section>

          {/* Friends Activity & Reviews on this Title */}
          <section className="surface-card stack-sm">
            <h2 style={{ fontSize: "1.1rem", display: "inline-flex", alignItems: "center", gap: 8 }}>
              <Users size={17} /> {activeCircle ? `${activeCircle.name}` : t("title.circleActivity")}
            </h2>
            {!profile ? (
              <p className="muted" style={{ margin: 0, fontSize: "0.88rem" }}>
                {t("header.signIn")}
              </p>
            ) : !activeCircle ? (
              <p className="muted" style={{ margin: 0, fontSize: "0.88rem" }}>
                {t("home.noCircleBody")}
              </p>
            ) : circleEntries.length === 0 ? (
              <p className="muted" style={{ margin: 0, fontSize: "0.88rem" }}>
                {t("title.noCircleTracking")}
              </p>
            ) : (
              <div className="stack-sm">
                {circleEntries.map((entry) => {
                  const meta = WATCH_STATUS_META[entry.status];
                  const viewerHasWatched =
                    myEntry?.status === "watched" || myEntry?.status === "caught_up";
                  const shouldBlurSpoiler =
                    Boolean(entry.isSpoiler) &&
                    !viewerHasWatched &&
                    !revealedSpoilers[entry.id];

                  return (
                    <div key={entry.id} className="friend-card">
                      <div className="friend-card-head">
                        <div className="friend-identity">
                          {entry.ownerPhotoURL ? (
                            <img
                              src={entry.ownerPhotoURL}
                              alt={entry.ownerName}
                              className="avatar-img avatar-sm"
                            />
                          ) : (
                            <span className="avatar-fallback avatar-sm">
                              {entry.ownerName[0]?.toUpperCase() || "F"}
                            </span>
                          )}
                          <span>{entry.ownerName}</span>
                        </div>
                        <span className={`status-badge tone-${meta.tone}`}>
                          {getLocalizedStatusLabel(locale, entry.status, true)}
                        </span>
                      </div>

                      <div className="row-wrap tabular" style={{ fontSize: "0.82rem" }}>
                        {typeof entry.rating === "number" && entry.rating > 0 && (
                          <span
                            className="row-wrap"
                            style={{ gap: 4, color: "var(--accent)", fontWeight: 700 }}
                          >
                            <Star size={13} fill="currentColor" /> {entry.rating.toFixed(1)}/10
                          </span>
                        )}
                        {entry.mediaType === "tv" &&
                          entry.watchedEpisodes &&
                          entry.watchedEpisodes.length > 0 && (
                            <span className="muted">
                              {entry.watchedEpisodes.filter(isRegularSeasonEpisodeKey).length}
                              {entry.airedEpisodesCount ? `/${entry.airedEpisodesCount}` : ""} eps
                            </span>
                          )}
                        {entry.watchedAt && (
                          <span className="muted">{entry.watchedAt}</span>
                        )}
                        {entry.isSpoiler && !shouldBlurSpoiler && (
                          <span className="status-badge tone-crimson" style={{ fontSize: "0.7rem" }}>
                            {t("title.spoilerBadge")}
                          </span>
                        )}
                      </div>

                      {entry.publicNote && (
                        shouldBlurSpoiler ? (
                          <div className="spoiler-box">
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
        </aside>
      </div>

      {/* Recommendations */}
      {detail.recommendations.length > 0 && (
        <section className="section-block" style={{ marginTop: 12 }}>
          <div className="section-head">
            <h2>{t("title.moreLikeThis")}</h2>
          </div>
          <div className="poster-grid">
            {detail.recommendations.slice(0, 6).map((item) => (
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
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
