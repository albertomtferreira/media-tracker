"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  Check,
  Film,
  Plus,
  Search,
  Star,
  Trash2,
  Tv,
  Users,
  X,
} from "lucide-react";
import { collection, onSnapshot } from "firebase/firestore";
import { useApp } from "@/components/AppProvider";
import { db, handleFirestoreError, OperationType } from "@/lib/firebase-client";
import {
  addItemToSharedList,
  deleteSharedList,
  removeItemFromSharedList,
  updateSharedListMembers,
} from "@/lib/firestore-actions";
import {
  entryDocId,
  getEffectiveNickname,
  resolveMemberName,
  tmdbImageUrl,
  WATCH_STATUS_META,
} from "@/lib/tracking";
import type { SharedListItem, TmdbMediaSummary } from "@/lib/types";

export default function SharedListDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const listId = params.id;

  const {
    firebaseUser,
    profile,
    circles,
    activeCircle,
    sharedLists,
    myEntries,
    getIdToken,
  } = useApp();

  const list = useMemo(
    () => sharedLists.find((l) => l.id === listId) || null,
    [sharedLists, listId]
  );

  const parentCircle = useMemo(() => {
    if (list?.circleId) {
      return circles.find((c) => c.id === list.circleId) || null;
    }
    return activeCircle;
  }, [circles, list?.circleId, activeCircle]);

  const parentCircleMembers = useMemo(() => {
    if (!parentCircle) return [];
    const map = parentCircle.memberProfiles || {};
    return parentCircle.memberIds
      .map((uid) => map[uid])
      .filter((m): m is NonNullable<typeof m> => Boolean(m))
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
  }, [parentCircle]);

  const [items, setItems] = useState<SharedListItem[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<TmdbMediaSummary[]>([]);
  const [searching, setSearching] = useState(false);

  const [markModalItem, setMarkModalItem] = useState<SharedListItem | null>(null);
  const [selectedTargets, setSelectedTargets] = useState<string[]>([]);
  const [marking, setMarking] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [showMembersModal, setShowMembersModal] = useState(false);
  const [deletingList, setDeletingList] = useState(false);

  useEffect(() => {
    if (!firebaseUser || !profile || !list || deletingList) {
      setItems([]);
      return;
    }
    const path = `sharedLists/${list.id}/items`;
    const unsub = onSnapshot(
      collection(db, "sharedLists", list.id, "items"),
      (snap) => {
        const listItems = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<SharedListItem, "id">) }))
          .sort((a, b) => b.addedAt.localeCompare(a.addedAt));
        setItems(listItems);
      },
      (err) => {
        if ((err as { code?: string })?.code === "permission-denied") {
          setItems([]);
          return;
        }
        handleFirestoreError(err, OperationType.LIST, path);
      }
    );
    return () => unsub();
  }, [firebaseUser, profile, list?.id, deletingList]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(`/api/tmdb/search?q=${encodeURIComponent(q)}&page=1`);
        if (res.ok) {
          const data = (await res.json()) as { results?: TmdbMediaSummary[] };
          setSearchResults((data.results || []).slice(0, 6));
        }
      } finally {
        setSearching(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const openMarkWatchedModal = (item: SharedListItem) => {
    if (!profile || !list) return;
    setMarkModalItem(item);
    setSelectedTargets([profile.uid]);
  };

  const toggleTarget = (uid: string) => {
    setSelectedTargets((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const handleConfirmMarkWatched = async () => {
    if (!markModalItem || !list || selectedTargets.length === 0) return;
    setMarking(true);
    setFeedback(null);
    try {
      const token = await getIdToken();
      if (!token) return;
      const res = await fetch(`/api/shared-lists/${list.id}/mark-watched`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          tmdbId: markModalItem.tmdbId,
          mediaType: markModalItem.mediaType,
          title: markModalItem.title,
          posterPath: markModalItem.posterPath || "",
          releaseYear: markModalItem.releaseYear || "",
          tmdbRating: markModalItem.tmdbRating || 0,
          memberIds: selectedTargets,
        }),
      });
      if (res.ok) {
        setFeedback(
          `Marked "${markModalItem.title}" watched for ${selectedTargets.length} member${
            selectedTargets.length === 1 ? "" : "s"
          }.`
        );
        setMarkModalItem(null);
      }
    } finally {
      setMarking(false);
    }
  };

  const handleQuickAdd = async (result: TmdbMediaSummary) => {
    if (!profile || !list || !list.circleId) return;
    await addItemToSharedList({
      listId: list.id,
      listName: list.name,
      circleId: list.circleId,
      profile,
      tmdbId: result.tmdbId,
      mediaType: result.mediaType,
      title: result.title,
      posterPath: result.posterPath,
      releaseYear: result.releaseYear,
      tmdbRating: result.tmdbRating,
    });
    setSearchQuery("");
    setSearchResults([]);
  };

  const handleDeleteList = async () => {
    if (!list) return;
    setDeletingList(true);
    await deleteSharedList(list.id);
    router.push("/lists");
  };

  const handleToggleListMember = async (uid: string) => {
    if (!list || uid === list.ownerId) return;
    const allowedSet = parentCircle ? new Set(parentCircle.memberIds) : null;
    const baseMembers = allowedSet
      ? list.memberIds.filter((id) => id === list.ownerId || allowedSet.has(id))
      : list.memberIds;
    const nextMembers = baseMembers.includes(uid)
      ? baseMembers.filter((id) => id !== uid)
      : [...baseMembers, uid].slice(0, 50);
    await updateSharedListMembers(list.id, nextMembers);
  };

  if (!list) {
    return (
      <div className="stack-md">
        <Link href="/lists" className="btn btn-ghost btn-sm" style={{ alignSelf: "flex-start" }}>
          <ArrowLeft size={16} /> Back to Shared Lists
        </Link>
        <div className="empty-state">
          <h3>Shared list not found</h3>
          <p>This list may have been removed or you are not a member of it.</p>
        </div>
      </div>
    );
  }

  const listMembers = list.memberIds
    .map((uid) => parentCircleMembers.find((m) => m.uid === uid))
    .filter((m): m is NonNullable<typeof m> => Boolean(m));

  const isOwner = profile?.uid === list.ownerId;

  return (
    <div className="stack-md">
      <div className="row-between">
        <Link href="/lists" className="btn btn-ghost btn-sm">
          <ArrowLeft size={16} /> Shared Lists
        </Link>
        <div className="row-wrap">
          {isOwner && (
            <>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setShowMembersModal(true)}
              >
                <Users size={15} /> Manage Members
              </button>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => void handleDeleteList()}
              >
                <Trash2 size={15} /> Delete List
              </button>
            </>
          )}
        </div>
      </div>

      <div className="page-header" style={{ marginBottom: 8 }}>
        <div>
          <h1>{list.name}</h1>
          {list.description && <p className="page-subtitle">{list.description}</p>}
        </div>
        <div className="row-wrap">
          {listMembers.map((m) => (
            <span key={m.uid} className="genre-chip">
              {getEffectiveNickname(m)}
            </span>
          ))}
        </div>
      </div>

      {feedback && (
        <div
          className="surface-card"
          style={{
            padding: "12px 16px",
            borderColor: "var(--emerald)",
            color: "var(--emerald)",
            fontSize: "0.9rem",
          }}
        >
          {feedback}
        </div>
      )}

      {/* Quick Add Search Bar */}
      <section className="surface-card stack-sm">
        <div style={{ position: "relative" }}>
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
            id="shared-list-add-search"
            type="search"
            className="input"
            style={{ width: "100%", paddingLeft: 38, height: 42 }}
            placeholder="Search movies or series to add to this shared queue..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        {searching && <p className="muted" style={{ margin: 0, fontSize: "0.84rem" }}>Searching TMDB...</p>}

        {searchResults.length > 0 && (
          <div className="stack-sm">
            {searchResults.map((res) => {
              const poster = tmdbImageUrl(res.posterPath, "w185");
              return (
                <div
                  key={`${res.mediaType}-${res.tmdbId}`}
                  className="activity-item"
                  style={{ justifyContent: "space-between" }}
                >
                  <div className="row-wrap" style={{ minWidth: 0 }}>
                    {poster ? (
                      <img src={poster} alt={res.title} className="activity-thumb" />
                    ) : (
                      <div className="activity-thumb poster-placeholder">
                        {res.mediaType === "tv" ? <Tv size={16} /> : <Film size={16} />}
                      </div>
                    )}
                    <div>
                      <div style={{ fontWeight: 600 }}>{res.title}</div>
                      <div className="muted tabular" style={{ fontSize: "0.8rem" }}>
                        {res.mediaType === "tv" ? "Series" : "Movie"}
                        {res.releaseYear ? ` · ${res.releaseYear}` : ""}
                        {res.tmdbRating > 0 ? ` · TMDB ${res.tmdbRating}` : ""}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => void handleQuickAdd(res)}
                  >
                    <Plus size={14} /> Add
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Queue Items */}
      {items.length === 0 ? (
        <div className="empty-state">
          <h3>Queue is empty</h3>
          <p>Use the search box above (or any title page) to add movies and series here.</p>
        </div>
      ) : (
        <div className="stack-sm">
          {items.map((item) => {
            const poster = tmdbImageUrl(item.posterPath, "w185");
            const myEntry = profile
              ? myEntries.find(
                  (e) => e.id === entryDocId(profile.uid, item.mediaType, item.tmdbId)
                )
              : null;

            return (
              <div key={item.id} className="surface-card row-between" style={{ padding: 14 }}>
                <Link
                  href={`/title/${item.mediaType}/${item.tmdbId}`}
                  className="row-wrap"
                  style={{ flex: 1, minWidth: 220 }}
                >
                  {poster ? (
                    <img
                      src={poster}
                      alt={item.title}
                      style={{
                        width: 52,
                        height: 78,
                        borderRadius: 8,
                        objectFit: "cover",
                      }}
                    />
                  ) : (
                    <div
                      className="poster-placeholder"
                      style={{ width: 52, height: 78, borderRadius: 8, background: "var(--bg-surface)" }}
                    >
                      {item.mediaType === "tv" ? <Tv size={18} /> : <Film size={18} />}
                    </div>
                  )}
                  <div className="stack-sm" style={{ gap: 4 }}>
                    <div style={{ fontWeight: 700, fontSize: "1rem" }}>{item.title}</div>
                    <div className="row-wrap muted tabular" style={{ fontSize: "0.82rem" }}>
                      <span>{item.mediaType === "tv" ? "TV Series" : "Movie"}</span>
                      {item.releaseYear && <span>· {item.releaseYear}</span>}
                      {item.tmdbRating && item.tmdbRating > 0 ? (
                        <span className="row-wrap" style={{ gap: 3, color: "var(--accent)" }}>
                          <Star size={12} fill="currentColor" /> {item.tmdbRating.toFixed(1)}
                        </span>
                      ) : null}
                      <span>
                        · Added by{" "}
                        {resolveMemberName(
                          parentCircle?.memberProfiles,
                          item.addedBy,
                          item.addedByName
                        )}
                      </span>
                    </div>
                    {myEntry && (
                      <div>
                        <span
                          className={`status-badge tone-${WATCH_STATUS_META[myEntry.status].tone}`}
                        >
                          You: {WATCH_STATUS_META[myEntry.status].label}
                        </span>
                      </div>
                    )}
                  </div>
                </Link>

                <div className="row-wrap">
                  <button
                    type="button"
                    id={`mark-watched-shared-${item.id}`}
                    className="btn btn-primary btn-sm"
                    onClick={() => openMarkWatchedModal(item)}
                  >
                    <Check size={14} /> Mark Watched
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    title="Remove from shared list"
                    aria-label={`Remove ${item.title}`}
                    onClick={() => void removeItemFromSharedList(list.id, item.id)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Optional "Also Mark Watched for List Members" Prompt */}
      {markModalItem && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Mark watched together">
          <div className="modal-card">
            <div className="row-between">
              <h2 style={{ fontSize: "1.15rem" }}>Mark Watched</h2>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setMarkModalItem(null)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>
            <p className="secondary" style={{ margin: 0, fontSize: "0.9rem" }}>
              Mark <strong>{markModalItem.title}</strong> as watched in your library. Watch it
              together? Optionally check other members of <strong>{list.name}</strong> below:
            </p>
            <div className="stack-sm">
              {listMembers.map((m) => (
                <label key={m.uid} className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={selectedTargets.includes(m.uid)}
                    onChange={() => toggleTarget(m.uid)}
                  />
                  <span>
                    {getEffectiveNickname(m)} {m.uid === profile?.uid ? "(You)" : ""}
                  </span>
                </label>
              ))}
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setMarkModalItem(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                id="confirm-mark-watched-together-btn"
                className="btn btn-primary"
                disabled={marking || selectedTargets.length === 0}
                onClick={() => void handleConfirmMarkWatched()}
              >
                {marking
                  ? "Saving..."
                  : `Mark Watched (${selectedTargets.length})`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manage List Members Modal */}
      {showMembersModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Manage list members">
          <div className="modal-card">
            <div className="row-between">
              <h2 style={{ fontSize: "1.15rem" }}>
                List Members{parentCircle ? ` · ${parentCircle.name}` : ""}
              </h2>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowMembersModal(false)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>
            <div className="stack-sm">
              {parentCircleMembers.map((m) => {
                const inList = list.memberIds.includes(m.uid);
                const locked = m.uid === list.ownerId;
                return (
                  <label key={m.uid} className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={inList}
                      disabled={locked}
                      onChange={() => void handleToggleListMember(m.uid)}
                    />
                    <span>
                      {getEffectiveNickname(m)} {locked ? "(Creator)" : ""}
                    </span>
                  </label>
                );
              })}
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setShowMembersModal(false)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
