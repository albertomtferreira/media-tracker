"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Bell,
  BellRing,
  CheckCheck,
  Settings,
  Smartphone,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import {
  clearReadNotifications,
  deleteNotification,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/lib/firestore-actions";
import {
  getCurrentPushEndpoint,
  isIosDevice,
  isPushSupported,
  isStandalonePwa,
  subscribeCurrentDevice,
} from "@/lib/push-client";
import { formatRelativeTime, tmdbImageUrl } from "@/lib/tracking";
import type { NotificationCategory } from "@/lib/types";

type FilterTab = "all" | "unread" | "releases" | "circle";

const CATEGORY_LABELS: Record<NotificationCategory, { label: string; tone: string }> = {
  episode: { label: "New Episode", tone: "emerald" },
  premiere: { label: "Premiere", tone: "sky" },
  streaming: { label: "Streaming", tone: "gold" },
  person_release: { label: "Followed Person", tone: "amber" },
  shared_list: { label: "Shared List", tone: "amber" },
  friend_review: { label: "Friend Review", tone: "slate" },
  invite: { label: "Circle Invite", tone: "gold" },
  activity_interaction: { label: "Circle Activity", tone: "sky" },
};

export default function NotificationsPage() {
  const {
    firebaseUser,
    authLoading,
    profile,
    notifications,
    unreadCount,
    openSignInModal,
  } = useApp();

  const [filter, setFilter] = useState<FilterTab>("all");
  const [bannerDismissed, setBannerDismissed] = useState(true);
  const [deviceSubscribed, setDeviceSubscribed] = useState(false);
  const [enablingPush, setEnablingPush] = useState(false);
  const [pushMessage, setPushMessage] = useState<string | null>(null);
  const [iosNeedsHomeScreen, setIosNeedsHomeScreen] = useState(false);

  useEffect(() => {
    const dismissed = window.localStorage.getItem("mt-push-banner-dismissed") === "1";
    setBannerDismissed(dismissed);
    setIosNeedsHomeScreen(isIosDevice() && !isStandalonePwa());
    getCurrentPushEndpoint().then((ep) => setDeviceSubscribed(Boolean(ep)));
  }, []);

  const filtered = useMemo(() => {
    return notifications.filter((n) => {
      if (filter === "unread") return !n.read;
      if (filter === "releases") {
        return (
          n.category === "episode" ||
          n.category === "premiere" ||
          n.category === "streaming" ||
          n.category === "person_release"
        );
      }
      if (filter === "circle") {
        return (
          n.category === "shared_list" ||
          n.category === "friend_review" ||
          n.category === "invite" ||
          n.category === "activity_interaction"
        );
      }
      return true;
    });
  }, [notifications, filter]);

  const readIds = useMemo(
    () => notifications.filter((n) => n.read).map((n) => n.id),
    [notifications]
  );

  const handleEnablePush = async () => {
    if (!profile) return;
    setEnablingPush(true);
    setPushMessage(null);
    const res = await subscribeCurrentDevice(profile.uid);
    setEnablingPush(false);
    if (res.ok) {
      setDeviceSubscribed(true);
      setPushMessage("Push notifications enabled on this device!");
    } else {
      setPushMessage(res.error || "Could not enable push notifications.");
    }
  };

  const dismissBanner = () => {
    setBannerDismissed(true);
    window.localStorage.setItem("mt-push-banner-dismissed", "1");
  };

  if (!authLoading && !firebaseUser) {
    return (
      <div className="empty-state">
        <Bell size={30} className="muted" />
        <h1>Notification Center</h1>
        <p>Sign in to view new episode alerts, streaming drops, and circle updates.</p>
        <button
          type="button"
          className="btn btn-primary"
          onClick={openSignInModal}
        >
          Sign in
        </button>
      </div>
    );
  }

  return (
    <div className="stack-md">
      <div className="page-header" style={{ marginBottom: 8 }}>
        <div>
          <h1>Notifications</h1>
          <p className="page-subtitle tabular">
            {unreadCount > 0
              ? `${unreadCount} unread alert${unreadCount === 1 ? "" : "s"}`
              : "You're all caught up"}{" "}
            · Alerts older than 30 days are automatically cleared.
          </p>
        </div>
        <div className="row-wrap">
          {unreadCount > 0 && (
            <button
              type="button"
              id="mark-all-read-btn"
              className="btn btn-secondary btn-sm"
              onClick={() =>
                void markAllNotificationsRead(
                  notifications.filter((n) => !n.read).map((n) => n.id)
                )
              }
            >
              <CheckCheck size={15} /> Mark all read
            </button>
          )}
          {readIds.length > 0 && (
            <button
              type="button"
              id="clear-read-btn"
              className="btn btn-ghost btn-sm"
              onClick={() => void clearReadNotifications(readIds)}
            >
              <Trash2 size={15} /> Clear read
            </button>
          )}
          <Link href="/circle#notifications" className="btn btn-secondary btn-sm">
            <Settings size={15} /> Preferences
          </Link>
        </div>
      </div>

      {/* Dismissible Push Opt-In Banner */}
      {!bannerDismissed && !deviceSubscribed && (
        <div className="surface-card row-between" style={{ padding: 16 }}>
          <div className="row-wrap" style={{ flex: 1 }}>
            <span className="invite-gate-icon" style={{ width: 40, height: 40, borderRadius: 10 }}>
              {iosNeedsHomeScreen ? <Smartphone size={20} /> : <BellRing size={20} />}
            </span>
            <div>
              <div style={{ fontWeight: 700, fontSize: "0.95rem" }}>
                {iosNeedsHomeScreen
                  ? "Get iPhone push alerts via Home Screen"
                  : "Enable Push Notifications on this device"}
              </div>
              <div className="muted" style={{ fontSize: "0.84rem" }}>
                {iosNeedsHomeScreen
                  ? "In Safari, tap Share → Add to Home Screen, then open ReelCircle from your Home Screen to enable native push alerts."
                  : "Get instant pings when new episodes drop at 08:00 UK time, movies hit your streaming services, or friends update shared lists."}
              </div>
            </div>
          </div>
          <div className="row-wrap">
            {!iosNeedsHomeScreen && isPushSupported() && (
              <button
                type="button"
                id="banner-enable-push-btn"
                className="btn btn-primary btn-sm"
                disabled={enablingPush}
                onClick={() => void handleEnablePush()}
              >
                {enablingPush ? "Enabling..." : "Enable Push"}
              </button>
            )}
            <button
              type="button"
              className="icon-btn"
              onClick={dismissBanner}
              aria-label="Dismiss tip"
            >
              <X size={15} />
            </button>
          </div>
        </div>
      )}

      {pushMessage && (
        <div className="surface-card" style={{ padding: "10px 14px", fontSize: "0.88rem" }}>
          {pushMessage}
        </div>
      )}

      {/* Filter Tabs */}
      <div className="pill-group" role="tablist" aria-label="Filter notifications">
        {(
          [
            ["all", `All (${notifications.length})`],
            ["unread", `Unread (${unreadCount})`],
            ["releases", "Episodes & Streaming"],
            ["circle", "Circle & Lists"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`pill-btn tabular ${filter === key ? "active" : ""}`}
            onClick={() => setFilter(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="empty-state">
          <Sparkles size={26} className="muted" />
          <h3>No notifications here</h3>
          <p>
            When new episodes air, Watchlist movies hit your streaming services, or friends update
            shared lists, they&apos;ll show up right here.
          </p>
        </div>
      ) : (
        <div className="stack-sm">
          {filtered.map((n) => {
            const cat = CATEGORY_LABELS[n.category] || { label: "Alert", tone: "slate" };
            const thumb = tmdbImageUrl(n.posterPath, "w185");
            return (
              <div
                key={n.id}
                className={`surface-card notif-row ${n.read ? "" : "unread"}`}
              >
                <Link
                  href={n.url || "/"}
                  className="notif-row-link"
                  onClick={() => {
                    if (!n.read) void markNotificationRead(n.id);
                  }}
                >
                  {thumb ? (
                    <img src={thumb} alt="" className="activity-thumb" />
                  ) : (
                    <span className="notif-row-icon">
                      <Bell size={18} />
                    </span>
                  )}
                  <div className="stack-sm" style={{ gap: 4, flex: 1, minWidth: 0 }}>
                    <div className="row-wrap" style={{ gap: 8 }}>
                      <span className={`status-badge tone-${cat.tone}`}>{cat.label}</span>
                      <span className="muted" style={{ fontSize: "0.78rem" }}>
                        {formatRelativeTime(n.createdAt)}
                      </span>
                      {!n.read && <span className="unread-dot" />}
                    </div>
                    <div style={{ fontWeight: 700, fontSize: "0.96rem" }}>{n.title}</div>
                    <div className="secondary" style={{ fontSize: "0.88rem" }}>
                      {n.body}
                    </div>
                  </div>
                </Link>

                <button
                  type="button"
                  className="icon-btn"
                  title="Delete notification"
                  aria-label="Delete notification"
                  onClick={() => void deleteNotification(n.id)}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
