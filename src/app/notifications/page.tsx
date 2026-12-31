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
import { localizeNotification } from "@/lib/notification-i18n";
import { formatRelativeTime, tmdbImageUrl } from "@/lib/tracking";
import type { I18nKey } from "@/lib/i18n";
import type { NotificationCategory } from "@/lib/types";

type FilterTab = "all" | "unread" | "releases" | "circle";

const CATEGORY_META: Record<NotificationCategory, { labelKey: I18nKey; tone: string }> = {
  episode: { labelKey: "notif.cat.episode", tone: "emerald" },
  premiere: { labelKey: "notif.cat.premiere", tone: "sky" },
  streaming: { labelKey: "notif.cat.streaming", tone: "gold" },
  person_release: { labelKey: "notif.cat.person_release", tone: "amber" },
  shared_list: { labelKey: "notif.cat.shared_list", tone: "amber" },
  friend_review: { labelKey: "notif.cat.friend_review", tone: "slate" },
  invite: { labelKey: "notif.cat.invite", tone: "gold" },
  activity_interaction: { labelKey: "notif.cat.activity_interaction", tone: "sky" },
};

export default function NotificationsPage() {
  const {
    firebaseUser,
    authLoading,
    profile,
    notifications,
    unreadCount,
    openSignInModal,
    locale,
    t,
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
      setPushMessage(t("notif.pushEnabledMsg"));
    } else {
      setPushMessage(res.error || t("notif.pushFailedMsg"));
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
        <h1>{t("notif.title")}</h1>
        <p>{t("notif.subtitle")}</p>
        <button
          type="button"
          className="btn btn-primary"
          onClick={openSignInModal}
        >
          {t("header.signIn")}
        </button>
      </div>
    );
  }

  return (
    <div className="stack-md">
      <div className="page-header" style={{ marginBottom: 8 }}>
        <div>
          <h1>{t("notif.title")}</h1>
          <p className="page-subtitle tabular">
            {unreadCount > 0
              ? t("notif.unreadSummary", { n: unreadCount })
              : t("notif.allCaughtUpSummary")}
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
              <CheckCheck size={15} /> {t("header.markAllRead")}
            </button>
          )}
          {readIds.length > 0 && (
            <button
              type="button"
              id="clear-read-btn"
              className="btn btn-ghost btn-sm"
              onClick={() => void clearReadNotifications(readIds)}
            >
              <Trash2 size={15} /> {t("notif.clearRead")}
            </button>
          )}
          <Link href="/preferences?tab=notifications" className="btn btn-secondary btn-sm">
            <Settings size={15} /> {t("header.preferences")}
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
                {iosNeedsHomeScreen ? t("notif.pushIosTitle") : t("notif.pushTitle")}
              </div>
              <div className="muted" style={{ fontSize: "0.84rem" }}>
                {iosNeedsHomeScreen ? t("notif.pushIosBody") : t("notif.pushBody")}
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
                {enablingPush ? t("notif.enablingPush") : t("notif.enablePush")}
              </button>
            )}
            <button
              type="button"
              className="icon-btn"
              onClick={dismissBanner}
              aria-label={t("home.dismiss")}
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
      <div className="pill-group" role="tablist" aria-label={t("header.notifications")}>
        {(
          [
            ["all", `${t("notif.all")} (${notifications.length})`],
            ["unread", `${t("notif.unread")} (${unreadCount})`],
            ["releases", t("notif.tabReleases")],
            ["circle", t("notif.tabCircle")],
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
          <h3>{t("notif.empty")}</h3>
          <p>{t("header.noNotifications")}</p>
        </div>
      ) : (
        <div className="stack-sm">
          {filtered.map((n) => {
            const cat = CATEGORY_META[n.category] || {
              labelKey: "notif.cat.default" as I18nKey,
              tone: "slate",
            };
            const thumb = tmdbImageUrl(n.posterPath, "w185");
            const localized = localizeNotification(n, t);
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
                      <span className={`status-badge tone-${cat.tone}`}>
                        {t(cat.labelKey)}
                      </span>
                      <span className="muted" style={{ fontSize: "0.78rem" }}>
                        {formatRelativeTime(n.createdAt, locale)}
                      </span>
                      {!n.read && <span className="unread-dot" />}
                    </div>
                    <div style={{ fontWeight: 700, fontSize: "0.96rem" }}>{localized.title}</div>
                    <div className="secondary" style={{ fontSize: "0.88rem" }}>
                      {localized.body}
                    </div>
                  </div>
                </Link>

                <button
                  type="button"
                  className="icon-btn"
                  title={t("notif.deleteLabel")}
                  aria-label={t("notif.deleteLabel")}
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
