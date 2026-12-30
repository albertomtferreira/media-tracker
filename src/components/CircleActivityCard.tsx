"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  MessageCircle,
  Send,
  SmilePlus,
  Star,
  Trash2,
} from "lucide-react";
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
} from "firebase/firestore";
import { useApp } from "./AppProvider";
import { db } from "@/lib/firebase-client";
import {
  addActivityComment,
  deleteActivityComment,
  deleteActivityItem,
  toggleActivityReaction,
} from "@/lib/firestore-actions";
import {
  ACTIVITY_REACTIONS,
  formatRelativeTime,
  tmdbImageUrl,
} from "@/lib/tracking";
import type { ActivityComment, ActivityEvent } from "@/lib/types";

function describeActivity(ev: ActivityEvent): string {
  switch (ev.action) {
    case "started":
      return ev.episodeLabel ? `started watching (${ev.episodeLabel})` : "started watching";
    case "watched":
      return ev.listName ? `watched from "${ev.listName}"` : "finished watching";
    case "caught_up":
      return "caught up on";
    case "rated":
      return ev.rating ? `rated ${ev.rating.toFixed(1)}/10` : "rated";
    case "reviewed":
      return "wrote a review for";
    case "added_to_watchlist":
      return "wants to watch";
    case "added_to_shared_list":
      return ev.listName ? `added to "${ev.listName}"` : "added to a shared list";
    default:
      return "updated";
  }
}

interface CircleActivityCardProps {
  ev: ActivityEvent;
  circleId: string;
}

export function CircleActivityCard({ ev, circleId }: CircleActivityCardProps) {
  const { profile, isActiveCircleAdmin } = useApp();

  const [pickerOpen, setPickerOpen] = useState(false);
  const [threadOpen, setThreadOpen] = useState(false);
  const [comments, setComments] = useState<ActivityComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [postingReply, setPostingReply] = useState(false);
  const [reactingEmoji, setReactingEmoji] = useState<string | null>(null);
  const [deletingSelf, setDeletingSelf] = useState(false);

  // Attach live listener on comments ONLY when user expands this thread
  useEffect(() => {
    if (!threadOpen || !profile) return;
    setLoadingComments(true);
    const q = query(
      collection(db, "circles", circleId, "activity", ev.id, "comments"),
      orderBy("createdAt", "asc"),
      limit(50)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ActivityComment, "id">),
        }));
        setComments(list);
        setLoadingComments(false);
      },
      () => {
        setComments([]);
        setLoadingComments(false);
      }
    );
    return () => unsub();
  }, [threadOpen, circleId, ev.id, profile?.uid]);

  const thumb = tmdbImageUrl(ev.posterPath, "w185");
  const reactionsMap = ev.reactions || {};
  const reactionNames = ev.reactionNames || {};
  const activeReactionEntries = ACTIVITY_REACTIONS.filter(
    (emoji) => Array.isArray(reactionsMap[emoji]) && reactionsMap[emoji].length > 0
  );
  const replyCount = threadOpen
    ? Math.max(comments.length, ev.commentsCount || 0)
    : ev.commentsCount || 0;

  const canDeleteActivity =
    Boolean(profile) && (ev.actorId === profile?.uid || isActiveCircleAdmin);

  const handleToggleReaction = async (emoji: string) => {
    if (!profile) return;
    setReactingEmoji(emoji);
    setPickerOpen(false);
    try {
      await toggleActivityReaction(circleId, ev.id, emoji);
    } finally {
      setReactingEmoji(null);
    }
  };

  const handlePostReply = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = replyText.trim();
    if (!trimmed || !profile) return;
    setPostingReply(true);
    try {
      const res = await addActivityComment(circleId, ev.id, trimmed);
      if (res.ok) {
        setReplyText("");
      }
    } finally {
      setPostingReply(false);
    }
  };

  const handleDeleteActivity = async () => {
    setDeletingSelf(true);
    try {
      await deleteActivityItem(circleId, ev.id);
    } finally {
      setDeletingSelf(false);
    }
  };

  return (
    <div className="activity-card">
      <div className="activity-card-top">
        <Link href={`/title/${ev.mediaType}/${ev.tmdbId}`} className="activity-card-link">
          {thumb ? (
            <img src={thumb} alt={ev.title} className="activity-thumb" loading="lazy" />
          ) : (
            <div className="activity-thumb poster-placeholder" />
          )}
          <div className="activity-body">
            <div>
              <strong>{ev.actorName}</strong> {describeActivity(ev)}{" "}
              <strong style={{ color: "var(--accent)" }}>{ev.title}</strong>
            </div>
            <div className="activity-time row-wrap" style={{ gap: 8 }}>
              <span>{formatRelativeTime(ev.createdAt)}</span>
              {typeof ev.rating === "number" && ev.rating > 0 && (
                <span
                  className="row-wrap tabular"
                  style={{ gap: 3, color: "var(--accent)", fontWeight: 600 }}
                >
                  <Star size={11} fill="currentColor" /> {ev.rating.toFixed(1)}
                </span>
              )}
            </div>
          </div>
        </Link>

        {canDeleteActivity && (
          <button
            type="button"
            className="activity-delete-btn"
            disabled={deletingSelf}
            title="Remove this activity item"
            aria-label="Remove activity item"
            onClick={() => void handleDeleteActivity()}
          >
            <Trash2 size={13} />
          </button>
        )}
      </div>

      {/* Compact Reactions + Reply Toggle Bar */}
      <div className="activity-reactions-bar">
        {activeReactionEntries.map((emoji) => {
          const uids = reactionsMap[emoji] || [];
          const mine = Boolean(profile && uids.includes(profile.uid));
          const tooltipNames = uids
            .map((uid) => reactionNames[uid] || "Member")
            .join(", ");
          return (
            <button
              key={emoji}
              type="button"
              className={`reaction-pill ${mine ? "mine" : ""}`}
              title={tooltipNames}
              disabled={reactingEmoji === emoji}
              onClick={() => void handleToggleReaction(emoji)}
            >
              <span>{emoji}</span>
              <span className="tabular">{uids.length}</span>
            </button>
          );
        })}

        <div className="reaction-picker-wrap">
          <button
            type="button"
            className="reaction-add-btn"
            title="Add reaction"
            aria-label="Add reaction"
            onClick={() => setPickerOpen((o) => !o)}
          >
            <SmilePlus size={14} />
          </button>

          {pickerOpen && (
            <div className="reaction-picker" role="menu" aria-label="Choose emoji reaction">
              {ACTIVITY_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  className="reaction-picker-btn"
                  onClick={() => void handleToggleReaction(emoji)}
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          className={`reaction-reply-toggle ${threadOpen ? "open" : ""}`}
          onClick={() => setThreadOpen((o) => !o)}
        >
          <MessageCircle size={13} />
          <span>{replyCount > 0 ? `Replies (${replyCount})` : "Reply"}</span>
        </button>
      </div>

      {/* Collapsible Short Reply Thread */}
      {threadOpen && (
        <div className="activity-replies">
          {loadingComments ? (
            <div className="muted" style={{ fontSize: "0.76rem" }}>
              Loading replies...
            </div>
          ) : comments.length === 0 ? (
            <div className="muted" style={{ fontSize: "0.76rem" }}>
              No replies yet — drop a quick note!
            </div>
          ) : (
            <div className="stack-sm" style={{ gap: 6 }}>
              {comments.map((c) => {
                const canDeleteComment =
                  Boolean(profile) &&
                  (c.authorId === profile?.uid ||
                    ev.actorId === profile?.uid ||
                    isActiveCircleAdmin);
                return (
                  <div key={c.id} className="activity-reply-item">
                    <div className="activity-reply-body">
                      <span style={{ fontWeight: 600 }}>{c.authorName}</span>{" "}
                      <span>{c.text}</span>
                      <span className="muted" style={{ marginLeft: 6, fontSize: "0.72rem" }}>
                        {formatRelativeTime(c.createdAt)}
                      </span>
                    </div>
                    {canDeleteComment && (
                      <button
                        type="button"
                        className="activity-delete-btn"
                        title="Delete reply"
                        aria-label="Delete reply"
                        onClick={() => void deleteActivityComment(circleId, ev.id, c.id)}
                      >
                        <Trash2 size={11} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <form onSubmit={handlePostReply} className="activity-reply-form">
            <input
              type="text"
              className="activity-reply-input"
              placeholder="Write a short reply..."
              value={replyText}
              maxLength={280}
              onChange={(e) => setReplyText(e.target.value)}
            />
            <button
              type="submit"
              className="activity-reply-send"
              disabled={postingReply || !replyText.trim()}
              aria-label="Send reply"
            >
              <Send size={13} />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
