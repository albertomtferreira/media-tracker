"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  Crown,
  Dice5,
  EyeOff,
  Film,
  Heart,
  ListChecks,
  PlayCircle,
  Plus,
  Search,
  Send,
  Settings,
  Shield,
  Star,
  Tag,
  Trophy,
  Tv,
  UserPlus,
  Users,
  Vote,
  X,
} from "lucide-react";
import { collection, limit, onSnapshot, orderBy, query } from "firebase/firestore";
import { useApp } from "@/components/AppProvider";
import { CircleActivityCard } from "@/components/CircleActivityCard";
import { HorizontalCarousel } from "@/components/HorizontalCarousel";
import { MemberSpotlightModal } from "@/components/MemberSpotlightModal";
import { db } from "@/lib/firebase-client";
import { postCircleMessage } from "@/lib/firestore-actions";
import { getEffectiveNickname, resolveMemberName, tmdbImageUrl } from "@/lib/tracking";
import type {
  CircleHubPayload,
  CirclePoll,
  TmdbMediaSummary,
} from "@/lib/types";

type FeedFilter = "all" | "posts" | "reviews" | "watching" | "lists";
type ShelfTab = "watching" | "top_rated";

export default function CircleHubPage() {
  const {
    firebaseUser,
    authLoading,
    profile,
    circles,
    activeCircle,
    setActiveCircleId,
    circleMembers,
    recentActivity,
    sharedLists,
    openSignInModal,
    getIdToken,
    locale,
    t,
  } = useApp();

  // Circle Hub data (Watching Now, Top Rated, Member Taste Match badges)
  const [hub, setHub] = useState<CircleHubPayload | null>(null);
  const [loadingHub, setLoadingHub] = useState(false);
  const [shelfTab, setShelfTab] = useState<ShelfTab>("watching");
  const [feedFilter, setFeedFilter] = useState<FeedFilter>("all");
  const [spotlightUid, setSpotlightUid] = useState<string | null>(null);

  // Composer state
  const [postText, setPostText] = useState("");
  const [postIsSpoiler, setPostIsSpoiler] = useState(false);
  const [tagSearchOpen, setTagSearchOpen] = useState(false);
  const [tagQuery, setTagQuery] = useState("");
  const [tagResults, setTagResults] = useState<TmdbMediaSummary[]>([]);
  const [searchingTag, setSearchingTag] = useState(false);
  const [taggedTitle, setTaggedTitle] = useState<TmdbMediaSummary | null>(null);
  const [posting, setPosting] = useState(false);
  const [postError, setPostError] = useState<string | null>(null);

  // Live Movie Night Polls for activeCircle
  const [polls, setPolls] = useState<CirclePoll[]>([]);
  const [votingBusy, setVotingBusy] = useState<string | null>(null);

  // Load hub data for activeCircle
  useEffect(() => {
    if (!firebaseUser || !profile || !activeCircle) {
      setHub(null);
      return;
    }
    let cancelled = false;
    setLoadingHub(true);
    getIdToken()
      .then(async (token) => {
        if (!token || cancelled) return;
        const res = await fetch(`/api/circles/${encodeURIComponent(activeCircle.id)}/hub`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const data = (await res.json()) as CircleHubPayload;
        if (!cancelled) setHub(data);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingHub(false);
      });
    return () => {
      cancelled = true;
    };
  }, [firebaseUser, profile?.uid, activeCircle?.id, getIdToken]);

  // Subscribe to live polls in activeCircle
  useEffect(() => {
    if (!firebaseUser || !profile || !activeCircle) {
      setPolls([]);
      return;
    }
    const q = query(
      collection(db, "circles", activeCircle.id, "polls"),
      orderBy("createdAt", "desc"),
      limit(6)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setPolls(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<CirclePoll, "id">),
          }))
        );
      },
      () => setPolls([])
    );
    return () => unsub();
  }, [firebaseUser, profile?.uid, activeCircle?.id]);

  // Debounced TMDB search for tagging a movie/series in the composer
  useEffect(() => {
    if (!tagSearchOpen) return;
    const q = tagQuery.trim();
    if (q.length < 2) {
      setTagResults([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearchingTag(true);
      try {
        const res = await fetch(
          `/api/tmdb/search?q=${encodeURIComponent(q)}&page=1&lang=${encodeURIComponent(locale)}`
        );
        if (res.ok && !cancelled) {
          const data = (await res.json()) as { results?: TmdbMediaSummary[] };
          setTagResults((data.results || []).slice(0, 5));
        }
      } catch {
        // ignore search errors
      } finally {
        if (!cancelled) setSearchingTag(false);
      }
    }, 260);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [tagSearchOpen, tagQuery, locale]);

  const circleSharedLists = useMemo(() => {
    if (!activeCircle) return [];
    return sharedLists.filter((l) => l.circleId === activeCircle.id);
  }, [sharedLists, activeCircle?.id]);

  const openPolls = useMemo(
    () => polls.filter((p) => p.status === "open").slice(0, 3),
    [polls]
  );

  const feedCounts = useMemo(() => {
    let posts = 0;
    let reviews = 0;
    let watching = 0;
    let lists = 0;
    for (const ev of recentActivity) {
      if (ev.action === "post" || ev.action === "recommend") posts += 1;
      else if (ev.action === "rated" || ev.action === "reviewed") reviews += 1;
      else if (
        ev.action === "started" ||
        ev.action === "watched" ||
        ev.action === "caught_up"
      ) {
        watching += 1;
      } else if (ev.action === "added_to_shared_list" || ev.action === "added_to_watchlist") {
        lists += 1;
      }
    }
    return { all: recentActivity.length, posts, reviews, watching, lists };
  }, [recentActivity]);

  const filteredFeed = useMemo(() => {
    if (feedFilter === "all") return recentActivity;
    return recentActivity.filter((ev) => {
      if (feedFilter === "posts") return ev.action === "post" || ev.action === "recommend";
      if (feedFilter === "reviews") return ev.action === "rated" || ev.action === "reviewed";
      if (feedFilter === "watching") {
        return ev.action === "started" || ev.action === "watched" || ev.action === "caught_up";
      }
      if (feedFilter === "lists") {
        return ev.action === "added_to_shared_list" || ev.action === "added_to_watchlist";
      }
      return true;
    });
  }, [recentActivity, feedFilter]);

  const handlePublishPost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCircle || !profile) return;
    const trimmed = postText.trim();
    if (!trimmed && !taggedTitle) return;
    setPosting(true);
    setPostError(null);
    try {
      const res = await postCircleMessage({
        circleId: activeCircle.id,
        message: trimmed,
        isSpoiler: postIsSpoiler,
        taggedTitle: taggedTitle
          ? {
              tmdbId: taggedTitle.tmdbId,
              mediaType: taggedTitle.mediaType,
              title: taggedTitle.title,
              posterPath: taggedTitle.posterPath,
            }
          : null,
      });
      if (!res.ok) {
        setPostError(res.error || "Could not publish post.");
        return;
      }
      setPostText("");
      setPostIsSpoiler(false);
      setTaggedTitle(null);
      setTagSearchOpen(false);
      setTagQuery("");
      setTagResults([]);
    } finally {
      setPosting(false);
    }
  };

  const handleVote = async (pollId: string, optionId: string) => {
    if (!activeCircle) return;
    const token = await getIdToken();
    if (!token) return;
    setVotingBusy(`${pollId}:${optionId}`);
    try {
      await fetch(`/api/circles/${encodeURIComponent(activeCircle.id)}/polls`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ pollId, optionId }),
      });
      void import("@/lib/analytics-client").then((m) => m.trackFeature("poll_vote"));
    } finally {
      setVotingBusy(null);
    }
  };

  if (!authLoading && !firebaseUser) {
    return (
      <div className="empty-state">
        <Users size={30} className="muted" />
        <h1>{t("nav.circle")}</h1>
        <p>{t("home.noCircleBody")}</p>
        <button type="button" className="btn btn-primary" onClick={openSignInModal}>
          {t("header.signIn")}
        </button>
      </div>
    );
  }

  const displayMembers =
    hub && hub.circleId === activeCircle?.id
      ? hub.members
      : circleMembers.map((m) => ({
          uid: m.uid,
          name: getEffectiveNickname(m),
          photoURL: m.photoURL || "",
          role: m.role,
          watchingCount: 0,
          matchPercent: null,
        }));

  return (
    <div className="stack-md">
      {/* Circle Hub Header + Switcher Pills */}
      <div className="page-header" style={{ marginBottom: 8 }}>
        <div>
          <h1 style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
            <Users size={25} style={{ color: "var(--accent)" }} />{" "}
            {activeCircle ? activeCircle.name : t("nav.circle")}
          </h1>
          {activeCircle?.description && (
            <p className="page-subtitle">{activeCircle.description}</p>
          )}
        </div>
        <div className="row-wrap" style={{ gap: 8 }}>
          <Link href="/circle/manage?action=join" className="btn btn-ghost btn-sm">
            <UserPlus size={14} /> {t("hub.joinCircle")}
          </Link>
          <Link href="/circle/manage?action=create" className="btn btn-secondary btn-sm">
            <Plus size={14} /> {t("hub.newCircle")}
          </Link>
          <Link href="/circle/manage" id="hub-manage-circle-btn" className="btn btn-secondary btn-sm">
            <Settings size={14} /> {t("hub.manageBtn")}
          </Link>
        </div>
      </div>

      {/* Compact Circle Pills Bar (synced with header switcher) */}
      {circles.length > 1 && (
        <div className="circle-pill-bar" role="tablist" aria-label={t("header.switchCircle")}>
          {circles.map((c) => {
            const selected = activeCircle?.id === c.id;
            const isOwner = profile?.uid === c.ownerId;
            const isAdmin = isOwner || (profile ? c.adminIds.includes(profile.uid) : false);
            return (
              <button
                key={c.id}
                type="button"
                role="tab"
                aria-selected={selected}
                className={`circle-pill ${selected ? "active" : ""}`}
                onClick={() => setActiveCircleId(c.id)}
              >
                <span className="circle-pill-name">{c.name}</span>
                <span className="circle-pill-meta tabular">{c.memberIds.length}</span>
                {isOwner ? <Crown size={11} /> : isAdmin ? <Shield size={11} /> : null}
              </button>
            );
          })}
        </div>
      )}

      {!activeCircle ? (
        <div className="empty-state">
          <Users size={32} className="muted" />
          <h3>{t("manage.title")}</h3>
          <p>{t("home.noCircleBody")}</p>
          <div className="row-wrap">
            <Link href="/circle/manage?action=create" className="btn btn-primary btn-sm">
              <Plus size={14} /> {t("hub.newCircle")}
            </Link>
            <Link href="/circle/manage?action=join" className="btn btn-secondary btn-sm">
              <UserPlus size={14} /> {t("hub.joinCircle")}
            </Link>
          </div>
        </div>
      ) : (
        <>
          {/* Clickable Circle Members Strip */}
          <section className="surface-card stack-sm" style={{ padding: "14px 16px" }}>
            <div className="row-between" style={{ gap: 8 }}>
              <div style={{ fontSize: "0.84rem", fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 6 }}>
                <Users size={15} style={{ color: "var(--accent)" }} />{" "}
                {t("hub.members")} ({displayMembers.length})
              </div>
              <span className="muted" style={{ fontSize: "0.75rem" }}>
                {t("hub.membersHint")}
              </span>
            </div>

            <HorizontalCarousel
              trackClassName="hub-members-strip"
              align="center"
              resetKey={activeCircle.id}
              itemCount={displayMembers.length}
              prevLabel={t("common.prev")}
              nextLabel={t("common.next")}
            >
              {displayMembers.map((m) => {
                const isSelf = m.uid === profile?.uid;
                return (
                  <button
                    key={m.uid}
                    type="button"
                    className="hub-member-chip"
                    onClick={() => setSpotlightUid(m.uid)}
                    title={m.name}
                  >
                    <div className="hub-member-avatar-wrap">
                      {m.photoURL ? (
                        <img src={m.photoURL} alt={m.name} className="avatar-img" />
                      ) : (
                        <span className="avatar-fallback">
                          {m.name[0]?.toUpperCase() || "M"}
                        </span>
                      )}
                      {m.watchingCount > 0 && (
                        <span className="hub-member-live-dot" aria-hidden="true" />
                      )}
                    </div>
                    <div className="hub-member-info">
                      <span className="hub-member-name">
                        {m.name} {isSelf ? "(You)" : ""}
                      </span>
                      {m.matchPercent !== null ? (
                        <span className="hub-member-match tabular">
                          <Heart size={10} fill="currentColor" /> {m.matchPercent}%
                        </span>
                      ) : m.watchingCount > 0 ? (
                        <span className="muted tabular" style={{ fontSize: "0.7rem" }}>
                          <PlayCircle size={10} style={{ verticalAlign: "-1px" }} /> {m.watchingCount}
                        </span>
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </HorizontalCarousel>
          </section>

          {/* Main 2-Column Social Grid */}
          <div className="detail-grid">
            {/* Left Main Column: Composer + Watching/Top Rated Strip + Filterable Feed */}
            <div className="stack-md">
              {/* Post / Recommend Composer with Spoiler Ticker */}
              <form onSubmit={handlePublishPost} className="surface-card stack-sm hub-composer">
                <textarea
                  id="circle-post-textarea"
                  className="textarea"
                  style={{ minHeight: 74 }}
                  maxLength={400}
                  value={postText}
                  onChange={(e) => {
                    setPostText(e.target.value);
                    setPostError(null);
                  }}
                  placeholder={t("hub.composerPlaceholder", { name: activeCircle.name })}
                />

                {taggedTitle && (
                  <div className="hub-tagged-chip">
                    {taggedTitle.posterPath ? (
                      <img
                        src={tmdbImageUrl(taggedTitle.posterPath, "w185") || ""}
                        alt={taggedTitle.title}
                        className="hub-tagged-thumb"
                      />
                    ) : (
                      <Film size={15} />
                    )}
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontWeight: 600, fontSize: "0.84rem" }}>
                        {taggedTitle.title}
                      </div>
                      <div className="muted" style={{ fontSize: "0.73rem" }}>
                        {taggedTitle.mediaType === "tv" ? t("common.series") : t("common.movie")}
                        {taggedTitle.releaseYear ? ` · ${taggedTitle.releaseYear}` : ""}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ width: 28, height: 28 }}
                      aria-label={t("common.close")}
                      onClick={() => setTaggedTitle(null)}
                    >
                      <X size={13} />
                    </button>
                  </div>
                )}

                {tagSearchOpen && !taggedTitle && (
                  <div className="stack-sm" style={{ gap: 6 }}>
                    <div style={{ position: "relative" }}>
                      <Search
                        size={14}
                        style={{
                          position: "absolute",
                          left: 11,
                          top: "50%",
                          transform: "translateY(-50%)",
                          color: "var(--ink-muted)",
                        }}
                      />
                      <input
                        id="circle-tag-search-input"
                        type="search"
                        className="input"
                        style={{ width: "100%", paddingLeft: 34, height: 36, fontSize: "0.86rem" }}
                        placeholder={t("hub.tagPlaceholder")}
                        value={tagQuery}
                        autoFocus
                        onChange={(e) => setTagQuery(e.target.value)}
                      />
                    </div>
                    {searchingTag && (
                      <span className="muted" style={{ fontSize: "0.76rem" }}>
                        {t("common.loading")}
                      </span>
                    )}
                    {tagResults.length > 0 && (
                      <div className="hub-tag-results">
                        {tagResults.map((item) => (
                          <button
                            key={`${item.mediaType}_${item.tmdbId}`}
                            type="button"
                            className="hub-tag-result-item"
                            onClick={() => {
                              setTaggedTitle(item);
                              setTagSearchOpen(false);
                              setTagQuery("");
                              setTagResults([]);
                            }}
                          >
                            {item.posterPath ? (
                              <img
                                src={tmdbImageUrl(item.posterPath, "w185") || ""}
                                alt={item.title}
                                className="hub-tagged-thumb"
                              />
                            ) : (
                              <Film size={14} />
                            )}
                            <span style={{ fontWeight: 600, fontSize: "0.84rem" }}>
                              {item.title}
                            </span>
                            {item.releaseYear && (
                              <span className="muted tabular" style={{ fontSize: "0.75rem" }}>
                                ({item.releaseYear})
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="row-between" style={{ flexWrap: "wrap", gap: 10 }}>
                  <div className="row-wrap" style={{ gap: 12 }}>
                    <button
                      type="button"
                      id="circle-toggle-tag-btn"
                      className={`btn btn-sm ${tagSearchOpen || taggedTitle ? "btn-secondary" : "btn-ghost"}`}
                      onClick={() => setTagSearchOpen((o) => !o)}
                    >
                      <Tag size={14} /> {t("hub.tagTitle")}
                    </button>

                    <label
                      className="checkbox-row"
                      style={{
                        fontSize: "0.82rem",
                        color: postIsSpoiler ? "var(--crimson)" : "var(--ink-secondary)",
                        fontWeight: postIsSpoiler ? 600 : 500,
                      }}
                    >
                      <input
                        id="circle-post-spoiler-toggle"
                        type="checkbox"
                        checked={postIsSpoiler}
                        onChange={(e) => setPostIsSpoiler(e.target.checked)}
                      />
                      <EyeOff size={13} /> {t("hub.containsSpoilers")}
                    </label>
                  </div>

                  <button
                    type="submit"
                    id="circle-post-submit-btn"
                    className="btn btn-primary btn-sm"
                    disabled={posting || (!postText.trim() && !taggedTitle)}
                  >
                    <Send size={14} /> {posting ? t("hub.posting") : t("hub.postBtn")}
                  </button>
                </div>

                {postError && (
                  <p className="form-error" style={{ margin: 0 }} role="alert">
                    {postError}
                  </p>
                )}
              </form>

              {/* Watching Now & Top Rated Poster Strip */}
              {(loadingHub ||
                (hub && (hub.watchingNow.length > 0 || hub.topRated.length > 0))) && (
                <section className="surface-card stack-sm">
                  <div className="row-between" style={{ flexWrap: "wrap", gap: 8 }}>
                    <div className="pill-group" role="tablist">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={shelfTab === "watching"}
                        className={`pill-btn ${shelfTab === "watching" ? "active" : ""}`}
                        onClick={() => setShelfTab("watching")}
                      >
                        <PlayCircle size={13} /> {t("hub.watchingNow")}
                        {hub && <span className="pill-count tabular">{hub.watchingNow.length}</span>}
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={shelfTab === "top_rated"}
                        className={`pill-btn ${shelfTab === "top_rated" ? "active" : ""}`}
                        onClick={() => setShelfTab("top_rated")}
                      >
                        <Star size={13} /> {t("hub.topRated")}
                        {hub && <span className="pill-count tabular">{hub.topRated.length}</span>}
                      </button>
                    </div>
                  </div>

                  {loadingHub ? (
                    <div className="hub-poster-strip">
                      {Array.from({ length: 5 }).map((_, i) => (
                        <div key={i} className="skeleton" style={{ width: 108, height: 162, flexShrink: 0 }} />
                      ))}
                    </div>
                  ) : shelfTab === "watching" ? (
                    hub && hub.watchingNow.length > 0 ? (
                      <HorizontalCarousel
                        trackClassName="hub-poster-strip"
                        align="poster"
                        resetKey={`${activeCircle.id}:watching`}
                        itemCount={hub.watchingNow.length}
                        prevLabel={t("common.prev")}
                        nextLabel={t("common.next")}
                      >
                        {hub.watchingNow.map((item) => {
                          const thumb = tmdbImageUrl(item.posterPath, "w185");
                          return (
                            <Link
                              key={`w_${item.mediaType}_${item.tmdbId}`}
                              href={`/title/${item.mediaType}/${item.tmdbId}`}
                              className="hub-shelf-card"
                            >
                              <div className="hub-shelf-poster-wrap">
                                {thumb ? (
                                  <img src={thumb} alt={item.title} className="hub-shelf-poster" />
                                ) : (
                                  <div className="hub-shelf-poster poster-placeholder">
                                    {item.mediaType === "tv" ? <Tv size={18} /> : <Film size={18} />}
                                  </div>
                                )}
                                <div className="hub-shelf-badge">
                                  {item.watchers.slice(0, 2).map((w) => w.name).join(", ")}
                                  {item.watchers.length > 2 ? ` +${item.watchers.length - 2}` : ""}
                                </div>
                              </div>
                              <span className="hub-shelf-title">{item.title}</span>
                            </Link>
                          );
                        })}
                      </HorizontalCarousel>
                    ) : (
                      <p className="muted" style={{ margin: 0, fontSize: "0.84rem" }}>
                        {t("home.continueEmpty")}
                      </p>
                    )
                  ) : hub && hub.topRated.length > 0 ? (
                    <HorizontalCarousel
                      trackClassName="hub-poster-strip"
                      align="poster"
                      resetKey={`${activeCircle.id}:top_rated`}
                      itemCount={hub.topRated.length}
                      prevLabel={t("common.prev")}
                      nextLabel={t("common.next")}
                    >
                      {hub.topRated.map((item) => {
                        const thumb = tmdbImageUrl(item.posterPath, "w185");
                        return (
                          <Link
                            key={`r_${item.mediaType}_${item.tmdbId}`}
                            href={`/title/${item.mediaType}/${item.tmdbId}`}
                            className="hub-shelf-card"
                          >
                            <div className="hub-shelf-poster-wrap">
                              {thumb ? (
                                <img src={thumb} alt={item.title} className="hub-shelf-poster" />
                              ) : (
                                <div className="hub-shelf-poster poster-placeholder">
                                  {item.mediaType === "tv" ? <Tv size={18} /> : <Film size={18} />}
                                </div>
                              )}
                              <div className="hub-shelf-rating tabular">
                                <Star size={10} fill="currentColor" /> {item.avgRating.toFixed(1)}
                              </div>
                            </div>
                            <span className="hub-shelf-title">{item.title}</span>
                          </Link>
                        );
                      })}
                    </HorizontalCarousel>
                  ) : (
                    <p className="muted" style={{ margin: 0, fontSize: "0.84rem" }}>
                      {t("spotlight.emptyReviews")}
                    </p>
                  )}
                </section>
              )}

              {/* Filterable Circle Activity Feed */}
              <section className="stack-sm">
                <div className="row-between" style={{ flexWrap: "wrap", gap: 10 }}>
                  <h2 style={{ fontSize: "1.15rem", display: "inline-flex", alignItems: "center", gap: 8 }}>
                    <Activity size={18} style={{ color: "var(--accent)" }} /> {t("hub.feedTitle")}
                  </h2>
                  <div className="pill-group" role="tablist" aria-label={t("hub.feedTitle")}>
                    {(
                      [
                        ["all", t("hub.filterAll"), feedCounts.all],
                        ["posts", t("hub.filterPosts"), feedCounts.posts],
                        ["reviews", t("hub.filterReviews"), feedCounts.reviews],
                        ["watching", t("hub.filterWatching"), feedCounts.watching],
                        ["lists", t("hub.filterLists"), feedCounts.lists],
                      ] as const
                    ).map(([key, label, count]) => (
                      <button
                        key={key}
                        type="button"
                        role="tab"
                        aria-selected={feedFilter === key}
                        className={`pill-btn ${feedFilter === key ? "active" : ""}`}
                        onClick={() => setFeedFilter(key)}
                      >
                        <span>{label}</span>
                        <span className="pill-count tabular">{count}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {filteredFeed.length === 0 ? (
                  <div className="empty-state">
                    <Activity size={26} className="muted" />
                    <p>{t("hub.emptyFeedFilter")}</p>
                  </div>
                ) : (
                  <div className="activity-list">
                    {filteredFeed.map((ev) => (
                      <CircleActivityCard key={ev.id} ev={ev} circleId={activeCircle.id} />
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* Right Sidebar: Live Movie Night Polls + Circle Shared Watchlists */}
            <aside className="stack-md">
              {/* Active Movie Night Polls */}
              <section className="surface-card stack-md">
                <div className="row-between">
                  <h2 style={{ fontSize: "1.06rem", display: "inline-flex", alignItems: "center", gap: 8 }}>
                    <Vote size={17} style={{ color: "var(--accent)" }} /> {t("hub.activePolls")}
                  </h2>
                  <Link href="/tonight" className="section-link">
                    <Dice5 size={13} style={{ verticalAlign: "-2px", marginRight: 3 }} />
                    {t("home.watchTonight")}
                  </Link>
                </div>

                {openPolls.length === 0 ? (
                  <div className="stack-sm">
                    <p className="muted" style={{ margin: 0, fontSize: "0.85rem" }}>
                      {t("tonight.noPolls")}
                    </p>
                    <Link
                      href="/tonight"
                      className="btn btn-secondary btn-sm"
                      style={{ alignSelf: "flex-start" }}
                    >
                      <Dice5 size={14} /> {t("home.watchTonight")}
                    </Link>
                  </div>
                ) : (
                  <div className="stack-md">
                    {openPolls.map((poll) => {
                      const totalVotes = poll.options.reduce((s, o) => s + o.voterIds.length, 0);
                      const topVotes = Math.max(0, ...poll.options.map((o) => o.voterIds.length));
                      return (
                        <div key={poll.id} className="friend-card stack-sm">
                          <div>
                            <div style={{ fontWeight: 700, fontSize: "0.92rem" }}>{poll.title}</div>
                            <div className="muted" style={{ fontSize: "0.74rem" }}>
                              {resolveMemberName(
                                activeCircle.memberProfiles,
                                poll.createdBy,
                                poll.createdByName
                              )}{" "}
                              · {totalVotes}{" "}
                              {totalVotes === 1 ? t("tonight.vote") : t("tonight.votes")}
                            </div>
                          </div>
                          <div className="stack-sm" style={{ gap: 6 }}>
                            {poll.options.map((opt) => {
                              const voted = Boolean(profile && opt.voterIds.includes(profile.uid));
                              const pct =
                                totalVotes > 0
                                  ? Math.round((opt.voterIds.length / totalVotes) * 100)
                                  : 0;
                              const isLeader = topVotes > 0 && opt.voterIds.length === topVotes;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  className={`poll-option-btn ${voted ? "voted" : ""}`}
                                  disabled={votingBusy === `${poll.id}:${opt.id}`}
                                  onClick={() => void handleVote(poll.id, opt.id)}
                                >
                                  <div
                                    className="poll-option-fill"
                                    style={{ width: `${pct}%` }}
                                    aria-hidden="true"
                                  />
                                  <div className="poll-option-content">
                                    <span style={{ fontWeight: 600, fontSize: "0.84rem" }}>
                                      {isLeader && topVotes > 0 && (
                                        <Trophy
                                          size={11}
                                          style={{
                                            color: "var(--accent)",
                                            marginRight: 4,
                                            verticalAlign: "-1px",
                                          }}
                                        />
                                      )}
                                      {opt.title}
                                    </span>
                                    <span className="tabular muted" style={{ fontSize: "0.75rem" }}>
                                      {opt.voterIds.length} ({pct}%)
                                    </span>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Circle Shared Watchlists */}
              <section className="surface-card stack-sm">
                <div className="row-between">
                  <h2 style={{ fontSize: "1.06rem", display: "inline-flex", alignItems: "center", gap: 8 }}>
                    <ListChecks size={17} style={{ color: "var(--accent)" }} />{" "}
                    {t("hub.sharedLists")}
                  </h2>
                  <Link href="/lists" className="section-link">
                    {t("common.seeAll")}
                  </Link>
                </div>

                {circleSharedLists.length === 0 ? (
                  <p className="muted" style={{ margin: 0, fontSize: "0.85rem" }}>
                    {t("hub.noSharedLists")}
                  </p>
                ) : (
                  <div className="stack-sm">
                    {circleSharedLists.slice(0, 5).map((list) => (
                      <Link key={list.id} href={`/lists/${list.id}`} className="friend-card row-between">
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: "0.9rem" }}>{list.name}</div>
                          {list.description && (
                            <div
                              className="muted"
                              style={{
                                fontSize: "0.76rem",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {list.description}
                            </div>
                          )}
                        </div>
                        <span className="status-badge tone-slate tabular">
                          {list.memberIds.length}
                        </span>
                      </Link>
                    ))}
                  </div>
                )}
              </section>
            </aside>
          </div>
        </>
      )}

      {spotlightUid && activeCircle && (
        <MemberSpotlightModal
          circleId={activeCircle.id}
          memberUid={spotlightUid}
          onClose={() => setSpotlightUid(null)}
        />
      )}
    </div>
  );
}
