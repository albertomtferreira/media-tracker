"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Check,
  Clapperboard,
  Clock,
  Dice5,
  Film,
  Lock,
  Sparkles,
  Star,
  Trash2,
  Trophy,
  Tv,
  Users,
  Vote,
} from "lucide-react";
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
} from "firebase/firestore";
import { useApp } from "@/components/AppProvider";
import { db } from "@/lib/firebase-client";
import {
  getEffectiveNickname,
  resolveMemberName,
  TASTE_GENRES,
  tmdbImageUrl,
} from "@/lib/tracking";
import type {
  CirclePoll,
  MediaType,
  WatchTonightSuggestion,
} from "@/lib/types";

export default function WatchTonightPage() {
  const {
    firebaseUser,
    authLoading,
    profile,
    activeCircle,
    isActiveCircleAdmin,
    circleMembers,
    sharedLists,
    openSignInModal,
    getIdToken,
    locale,
    t,
  } = useApp();

  const [selectedUids, setSelectedUids] = useState<string[]>([]);
  const [mediaType, setMediaType] = useState<"all" | MediaType>("all");
  const [genreKey, setGenreKey] = useState("");
  const [maxRuntime, setMaxRuntime] = useState<number>(0);
  const [sharedServicesOnly, setSharedServicesOnly] = useState(false);
  const [selectedListId, setSelectedListId] = useState("");

  const [suggestions, setSuggestions] = useState<WatchTonightSuggestion[]>([]);
  const [sharedServiceCount, setSharedServiceCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  // Poll creation state
  const [pollSelectedKeys, setPollSelectedKeys] = useState<string[]>([]);
  const [pollTitle, setPollTitle] = useState("Friday Movie Night");
  const [creatingPoll, setCreatingPoll] = useState(false);
  const [pollFeedback, setPollFeedback] = useState<string | null>(null);

  // Live circle polls
  const [polls, setPolls] = useState<CirclePoll[]>([]);
  const [votingBusy, setVotingBusy] = useState<string | null>(null);

  const circleSharedLists = useMemo(() => {
    if (!activeCircle) return [];
    return sharedLists.filter((l) => l.circleId === activeCircle.id);
  }, [sharedLists, activeCircle]);

  // Default participants to members of active circle (up to 6)
  useEffect(() => {
    if (!activeCircle || !profile) {
      setSelectedUids([]);
      return;
    }
    const defaultIds = Array.from(
      new Set([profile.uid, ...activeCircle.memberIds.slice(0, 6)])
    );
    setSelectedUids(defaultIds);
    setSelectedListId("");
    setSuggestions([]);
    setPollSelectedKeys([]);
    setHasSearched(false);
  }, [activeCircle?.id, profile?.uid]);

  // Live listener for active circle's Movie Night polls
  useEffect(() => {
    if (!firebaseUser || !profile || !activeCircle) {
      setPolls([]);
      return;
    }
    const q = query(
      collection(db, "circles", activeCircle.id, "polls"),
      orderBy("createdAt", "desc"),
      limit(10)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setPolls(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CirclePoll, "id">) }))
        );
      },
      () => {
        setPolls([]);
      }
    );
    return () => unsub();
  }, [firebaseUser, profile?.uid, activeCircle?.id]);

  const toggleParticipant = (uid: string) => {
    if (uid === profile?.uid) return; // Always include yourself
    setSelectedUids((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const handleFindMatches = async () => {
    if (!activeCircle) return;
    setLoading(true);
    setErrorMsg(null);
    setPollFeedback(null);
    try {
      const token = await getIdToken();
      if (!token) return;
      const res = await fetch(
        `/api/circles/${encodeURIComponent(activeCircle.id)}/watch-tonight`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            memberIds: selectedUids,
            mediaType,
            genreKey: genreKey || undefined,
            maxRuntime: maxRuntime || undefined,
            sharedServicesOnly,
            listId: selectedListId || undefined,
            lang: locale,
          }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        suggestions?: WatchTonightSuggestion[];
        sharedServiceCount?: number;
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(data.error || "Could not load Watch Tonight matches.");
        return;
      }
      setSuggestions(data.suggestions || []);
      setSharedServiceCount(data.sharedServiceCount || 0);
      setPollSelectedKeys([]);
      setHasSearched(true);
    } finally {
      setLoading(false);
    }
  };

  const togglePollOption = (key: string) => {
    setPollSelectedKeys((prev) => {
      if (prev.includes(key)) return prev.filter((k) => k !== key);
      if (prev.length >= 5) return prev;
      return [...prev, key];
    });
  };

  const handleCreatePoll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCircle || pollSelectedKeys.length < 2) return;
    const chosen = suggestions.filter((s) =>
      pollSelectedKeys.includes(`${s.mediaType}_${s.tmdbId}`)
    );
    if (chosen.length < 2) return;

    setCreatingPoll(true);
    setPollFeedback(null);
    try {
      const token = await getIdToken();
      if (!token) return;
      const res = await fetch(
        `/api/circles/${encodeURIComponent(activeCircle.id)}/polls`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            title: pollTitle.trim() || "Movie Night Poll",
            options: chosen.map((c) => ({
              tmdbId: c.tmdbId,
              mediaType: c.mediaType,
              title: c.title,
              posterPath: c.posterPath || "",
              releaseYear: c.releaseYear,
              tmdbRating: c.tmdbRating,
            })),
          }),
        }
      );
      if (res.ok) {
        setPollSelectedKeys([]);
        setPollFeedback("Poll created! Everyone in the circle can vote below.");
      }
    } finally {
      setCreatingPoll(false);
    }
  };

  const handleVote = async (pollId: string, optionId: string) => {
    if (!activeCircle) return;
    setVotingBusy(`${pollId}:${optionId}`);
    try {
      const token = await getIdToken();
      if (!token) return;
      await fetch(`/api/circles/${encodeURIComponent(activeCircle.id)}/polls`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ pollId, optionId }),
      });
    } finally {
      setVotingBusy(null);
    }
  };

  const handleTogglePollStatus = async (poll: CirclePoll) => {
    if (!activeCircle) return;
    const token = await getIdToken();
    if (!token) return;
    await fetch(`/api/circles/${encodeURIComponent(activeCircle.id)}/polls`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        pollId: poll.id,
        status: poll.status === "open" ? "closed" : "open",
      }),
    });
  };

  const handleDeletePoll = async (pollId: string) => {
    if (!activeCircle) return;
    const token = await getIdToken();
    if (!token) return;
    await fetch(
      `/api/circles/${encodeURIComponent(activeCircle.id)}/polls?pollId=${encodeURIComponent(pollId)}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      }
    );
  };

  if (!authLoading && !firebaseUser) {
    return (
      <div className="empty-state">
        <Dice5 size={32} className="muted" />
        <h1>{t("tonight.signInTitle")}</h1>
        <p>{t("tonight.signInBody")}</p>
        <button type="button" className="btn btn-primary" onClick={openSignInModal}>
          {t("header.signIn")}
        </button>
      </div>
    );
  }

  return (
    <div className="stack-md">
      <div className="page-header">
        <div>
          <h1 style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
            <Dice5 size={26} style={{ color: "var(--accent)" }} /> {t("tonight.title")}
          </h1>
          <p className="page-subtitle">
            {t("tonight.subtitle")}
          </p>
        </div>
      </div>

      {!activeCircle ? (
        <div className="empty-state">
          <Users size={30} className="muted" />
          <h3>{t("header.manageCircles")}</h3>
          <p>{t("home.noCircleBody")}</p>
          <Link href="/circle/manage" className="btn btn-primary btn-sm">
            {t("header.manageCircles")}
          </Link>
        </div>
      ) : (
        <div className="detail-grid">
          {/* Left: Picker Controls & Suggestions */}
          <div className="stack-md">
            <section className="surface-card stack-md">
              <div className="stack-sm" style={{ gap: 8 }}>
                <div style={{ fontSize: "0.86rem", fontWeight: 700 }}>
                  {t("tonight.whosWatching")} ({selectedUids.length} {t("tonight.selected")})
                </div>
                <div className="row-wrap" style={{ gap: 8 }}>
                  {circleMembers.map((m) => {
                    const selected = selectedUids.includes(m.uid);
                    const isSelf = m.uid === profile?.uid;
                    return (
                      <button
                        key={m.uid}
                        type="button"
                        className={`taste-chip ${selected ? "active" : ""}`}
                        onClick={() => toggleParticipant(m.uid)}
                      >
                        {selected && <Check size={12} />}
                        {getEffectiveNickname(m)} {isSelf ? "(You)" : ""}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="row-wrap" style={{ gap: 10 }}>
                <div className="pill-group" role="group" aria-label={t("tonight.format")}>
                  {(["all", "movie", "tv"] as const).map((mt) => (
                    <button
                      key={mt}
                      type="button"
                      className={`pill-btn ${mediaType === mt ? "active" : ""}`}
                      onClick={() => setMediaType(mt)}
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
                  className="select"
                  value={genreKey}
                  onChange={(e) => setGenreKey(e.target.value)}
                  aria-label={t("tonight.genre")}
                >
                  <option value="">{t("discover.allGenres")}</option>
                  {TASTE_GENRES.map((g) => (
                    <option key={g.key} value={g.key}>
                      {g.label}
                    </option>
                  ))}
                </select>

                <select
                  className="select"
                  value={maxRuntime}
                  onChange={(e) => setMaxRuntime(Number(e.target.value))}
                  aria-label={t("tonight.maxRuntime")}
                >
                  <option value={0}>{t("tonight.anyLength")}</option>
                  <option value={90}>{t("tonight.under90")}</option>
                  <option value={120}>{t("tonight.under120")}</option>
                  <option value={150}>{t("tonight.under150")}</option>
                </select>

                {circleSharedLists.length > 0 && (
                  <select
                    className="select"
                    value={selectedListId}
                    onChange={(e) => setSelectedListId(e.target.value)}
                    aria-label={t("tonight.sharedList")}
                  >
                    <option value="">{t("tonight.anyList")}</option>
                    {circleSharedLists.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="row-between" style={{ flexWrap: "wrap", gap: 10 }}>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={sharedServicesOnly}
                    onChange={(e) => setSharedServicesOnly(e.target.checked)}
                  />
                  <span style={{ fontSize: "0.86rem" }}>
                    {t("home.onMyServices")}
                  </span>
                </label>

                <button
                  type="button"
                  id="find-watch-tonight-btn"
                  className="btn btn-primary"
                  disabled={loading}
                  onClick={() => void handleFindMatches()}
                >
                  <Sparkles size={16} />
                  {loading ? t("tonight.finding") : t("tonight.findPicks")}
                </button>
              </div>

              {errorMsg && (
                <p className="form-error" role="alert">
                  {errorMsg}
                </p>
              )}
            </section>

            {/* Poll Builder Bar when user picks 2-5 suggestions */}
            {pollSelectedKeys.length > 0 && (
              <form
                onSubmit={handleCreatePoll}
                className="surface-card row-between"
                style={{
                  borderColor: "var(--accent)",
                  flexWrap: "wrap",
                  gap: 10,
                }}
              >
                <div className="row-wrap" style={{ flex: "1 1 240px", gap: 8 }}>
                  <Vote size={17} style={{ color: "var(--accent)" }} />
                  <input
                    className="input"
                    style={{ flex: "1 1 180px" }}
                    value={pollTitle}
                    maxLength={80}
                    onChange={(e) => setPollTitle(e.target.value)}
                    placeholder={t("tonight.pollTitlePlaceholder")}
                  />
                  <span className="muted" style={{ fontSize: "0.82rem" }}>
                    {pollSelectedKeys.length}/5 {t("tonight.selected")}
                  </span>
                </div>
                <button
                  type="submit"
                  id="create-poll-btn"
                  className="btn btn-primary btn-sm"
                  disabled={creatingPoll || pollSelectedKeys.length < 2}
                >
                  {creatingPoll ? t("tonight.creatingPoll") : t("tonight.createPoll")}
                </button>
              </form>
            )}

            {pollFeedback && (
              <p style={{ margin: 0, fontSize: "0.86rem", color: "var(--emerald)" }}>
                {pollFeedback}
              </p>
            )}

            {/* Suggestions Grid */}
            {loading ? (
              <div className="stack-sm">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="skeleton" style={{ height: 104 }} />
                ))}
              </div>
            ) : !hasSearched ? (
              <div className="empty-state">
                <Clapperboard size={30} className="muted" />
                <h3>Ready to pick tonight&apos;s watch</h3>
                <p>
                  Select who&apos;s watching above and click <strong>Find What to Watch</strong> to
                  surface unwatched overlaps and start a quick vote.
                </p>
              </div>
            ) : suggestions.length === 0 ? (
              <div className="empty-state">
                <h3>No matches found</h3>
                <p>Try widening the genre, runtime, or shared streaming service filters.</p>
              </div>
            ) : (
              <div className="stack-sm">
                <div className="row-between">
                  <div className="muted" style={{ fontSize: "0.82rem", fontWeight: 600 }}>
                    {suggestions.length} UNWATCHED PICKS — SELECT 2–5 TO CREATE A POLL
                  </div>
                  {sharedServicesOnly && sharedServiceCount > 0 && (
                    <span className="status-badge tone-sky">
                      <Tv size={12} /> {sharedServiceCount} shared service
                      {sharedServiceCount === 1 ? "" : "s"}
                    </span>
                  )}
                </div>

                {suggestions.map((s) => {
                  const key = `${s.mediaType}_${s.tmdbId}`;
                  const checked = pollSelectedKeys.includes(key);
                  const poster = tmdbImageUrl(s.posterPath, "w185");
                  return (
                    <div
                      key={key}
                      className={`surface-card row-between ${checked ? "poll-selected-card" : ""}`}
                      style={{ padding: 12, gap: 12 }}
                    >
                      <Link
                        href={`/title/${s.mediaType}/${s.tmdbId}`}
                        className="row-wrap"
                        style={{ flex: 1, minWidth: 200, gap: 12, alignItems: "flex-start" }}
                      >
                        {poster ? (
                          <img
                            src={poster}
                            alt={s.title}
                            style={{
                              width: 54,
                              height: 81,
                              borderRadius: 8,
                              objectFit: "cover",
                              flexShrink: 0,
                            }}
                          />
                        ) : (
                          <div
                            className="poster-placeholder"
                            style={{
                              width: 54,
                              height: 81,
                              borderRadius: 8,
                              background: "var(--bg-elevated)",
                              flexShrink: 0,
                            }}
                          >
                            {s.mediaType === "tv" ? <Tv size={18} /> : <Film size={18} />}
                          </div>
                        )}
                        <div className="stack-sm" style={{ gap: 4, flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: "0.98rem" }}>{s.title}</div>
                          <div className="row-wrap muted tabular" style={{ fontSize: "0.8rem" }}>
                            <span>{s.mediaType === "tv" ? "TV Series" : "Movie"}</span>
                            {s.releaseYear && <span>· {s.releaseYear}</span>}
                            {s.tmdbRating > 0 && (
                              <span
                                className="row-wrap"
                                style={{ gap: 3, color: "var(--accent)", fontWeight: 600 }}
                              >
                                <Star size={12} fill="currentColor" /> {s.tmdbRating.toFixed(1)}
                              </span>
                            )}
                          </div>
                          <div className="row-wrap" style={{ gap: 6 }}>
                            {s.wantCount > 0 && (
                              <span className="status-badge tone-emerald">
                                {s.wantCount} want to watch ({s.wantMemberNames.slice(0, 3).join(", ")})
                              </span>
                            )}
                            {s.source === "shared_list" && (
                              <span className="status-badge tone-amber">On Shared List</span>
                            )}
                            {s.source === "discover" && (
                              <span className="status-badge tone-sky">Fresh Unwatched Pick</span>
                            )}
                          </div>
                        </div>
                      </Link>

                      <button
                        type="button"
                        className={`btn btn-sm ${checked ? "btn-primary" : "btn-secondary"}`}
                        onClick={() => togglePollOption(key)}
                      >
                        {checked ? (
                          <>
                            <Check size={14} /> In Poll
                          </>
                        ) : (
                          <>
                            <Vote size={14} /> Add to Poll
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right: Live Movie Night Polls for Active Circle */}
          <aside className="stack-md">
            <section className="surface-card stack-md">
              <div className="row-between">
                <h2
                  style={{
                    fontSize: "1.12rem",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <Vote size={18} style={{ color: "var(--accent)" }} /> {t("tonight.pollsTitle")}
                </h2>
                <span className="muted" style={{ fontSize: "0.78rem" }}>
                  {activeCircle.name}
                </span>
              </div>

              {polls.length === 0 ? (
                <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                  {t("tonight.noPolls")}
                </p>
              ) : (
                <div className="stack-md">
                  {polls.map((poll) => {
                    const totalVotes = poll.options.reduce(
                      (sum, o) => sum + o.voterIds.length,
                      0
                    );
                    const topVotes = Math.max(
                      0,
                      ...poll.options.map((o) => o.voterIds.length)
                    );
                    const canManagePoll =
                      Boolean(profile) &&
                      (poll.createdBy === profile?.uid || isActiveCircleAdmin);

                    return (
                      <div key={poll.id} className="friend-card stack-sm">
                        <div className="row-between">
                          <div>
                            <div style={{ fontWeight: 700, fontSize: "0.95rem" }}>
                              {poll.title}
                            </div>
                            <div className="muted" style={{ fontSize: "0.75rem" }}>
                              {resolveMemberName(
                                activeCircle.memberProfiles,
                                poll.createdBy,
                                poll.createdByName
                              )}{" "}
                              · {totalVotes}{" "}
                              {totalVotes === 1 ? t("tonight.vote") : t("tonight.votes")}
                            </div>
                          </div>
                          <div className="row-wrap" style={{ gap: 6 }}>
                            <span
                              className={`status-badge ${
                                poll.status === "open" ? "tone-emerald" : "tone-slate"
                              }`}
                            >
                              {poll.status === "open" ? t("tonight.open") : t("tonight.closed")}
                            </span>
                            {canManagePoll && (
                              <>
                                <button
                                  type="button"
                                  className="icon-btn"
                                  title={
                                    poll.status === "open"
                                      ? t("tonight.closePoll")
                                      : t("tonight.reopenPoll")
                                  }
                                  onClick={() => void handleTogglePollStatus(poll)}
                                >
                                  {poll.status === "open" ? <Lock size={13} /> : <Clock size={13} />}
                                </button>
                                <button
                                  type="button"
                                  className="icon-btn"
                                  title={t("common.delete")}
                                  onClick={() => void handleDeletePoll(poll.id)}
                                >
                                  <Trash2 size={13} />
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="stack-sm" style={{ gap: 6 }}>
                          {poll.options.map((opt) => {
                            const voted = Boolean(
                              profile && opt.voterIds.includes(profile.uid)
                            );
                            const pct =
                              totalVotes > 0
                                ? Math.round((opt.voterIds.length / totalVotes) * 100)
                                : 0;
                            const isLeader = topVotes > 0 && opt.voterIds.length === topVotes;
                            const voterNames = opt.voterIds
                              .map((u) =>
                                resolveMemberName(activeCircle.memberProfiles, u, "Member")
                              )
                              .join(", ");

                            return (
                              <button
                                key={opt.id}
                                type="button"
                                className={`poll-option-btn ${voted ? "voted" : ""} ${
                                  isLeader && poll.status === "closed" ? "winner" : ""
                                }`}
                                disabled={
                                  poll.status !== "open" ||
                                  votingBusy === `${poll.id}:${opt.id}`
                                }
                                title={voterNames || "Click to vote"}
                                onClick={() => void handleVote(poll.id, opt.id)}
                              >
                                <div
                                  className="poll-option-fill"
                                  style={{ width: `${pct}%` }}
                                  aria-hidden="true"
                                />
                                <div className="poll-option-content">
                                  <span style={{ fontWeight: 600 }}>
                                    {isLeader && topVotes > 0 && (
                                      <Trophy
                                        size={12}
                                        style={{
                                          color: "var(--accent)",
                                          marginRight: 5,
                                          verticalAlign: "-1px",
                                        }}
                                      />
                                    )}
                                    {opt.title}
                                  </span>
                                  <span className="tabular muted" style={{ fontSize: "0.78rem" }}>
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
          </aside>
        </div>
      )}
    </div>
  );
}
