"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Bell,
  BellRing,
  Check,
  Globe,
  RefreshCw,
  Send,
  Settings,
  Shield,
  Smartphone,
  Sparkles,
  Trash2,
  Tv,
  User,
  Users,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import {
  ActivityPrivacyCard,
  ConnectedSignInMethodsCard,
  TastePreferencesCard,
} from "@/components/TasteAndPrivacyPanels";
import { updateUserPreferences } from "@/lib/firestore-actions";
import { getLocaleNativeName, SUPPORTED_LOCALES } from "@/lib/i18n";
import {
  getCurrentPushEndpoint,
  isIosDevice,
  isPushSupported,
  isStandalonePwa,
  removePushSubscriptionDoc,
  subscribeCurrentDevice,
  unsubscribeCurrentDevice,
} from "@/lib/push-client";
import {
  getEffectiveNickname,
  NICKNAME_MAX_LENGTH,
  NICKNAME_MIN_LENGTH,
  STREAMING_REGIONS,
  tmdbImageUrl,
} from "@/lib/tracking";
import {
  DEFAULT_NOTIFICATION_PREFS,
  type NotificationPrefs,
  type TmdbProvider,
} from "@/lib/types";

type PrefsTab = "general" | "taste" | "notifications" | "privacy";

export default function PreferencesPage() {
  const {
    firebaseUser,
    authLoading,
    profile,
    circles,
    pushSubscriptions,
    openSignInModal,
    getIdToken,
    locale,
    setLocale,
    t,
  } = useApp();

  const [tab, setTab] = useState<PrefsTab>("general");

  // Profile, region, streaming & notification prefs
  const [nickname, setNickname] = useState("");
  const [region, setRegion] = useState("GB");
  const [selectedServices, setSelectedServices] = useState<number[]>([]);
  const [notifPrefs, setNotifPrefs] = useState<NotificationPrefs>(DEFAULT_NOTIFICATION_PREFS);
  const [regionProviders, setRegionProviders] = useState<TmdbProvider[]>([]);
  const [loadingProviders, setLoadingProviders] = useState(false);

  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefSaved, setPrefSaved] = useState(false);
  const [prefError, setPrefError] = useState<string | null>(null);
  const [syncingLibrary, setSyncingLibrary] = useState(false);
  const [syncLibraryMsg, setSyncLibraryMsg] = useState<string | null>(null);

  // Push notifications & devices
  const [currentEndpoint, setCurrentEndpoint] = useState<string | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushStatus, setPushStatus] = useState<string | null>(null);
  const [sendingTest, setSendingTest] = useState(false);
  const [iosNeedsHomeScreen, setIosNeedsHomeScreen] = useState(false);
  const [runningCron, setRunningCron] = useState(false);
  const [cronResult, setCronResult] = useState<string | null>(null);

  const isAnyCircleAdmin = useMemo(() => {
    if (!profile) return false;
    return (
      profile.role === "admin" ||
      circles.some((c) => c.ownerId === profile.uid || c.adminIds.includes(profile.uid))
    );
  }, [profile, circles]);

  // Honor ?tab= or #hash deep links (e.g., /preferences?tab=notifications or /preferences#taste)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    const raw = (sp.get("tab") || window.location.hash.replace(/^#/, "")).toLowerCase();
    if (raw === "taste" || raw === "streaming") setTab("taste");
    else if (raw === "notifications" || raw === "alerts") setTab("notifications");
    else if (raw === "privacy" || raw === "account") setTab("privacy");
    else if (raw === "general" || raw === "language") setTab("general");
  }, []);

  useEffect(() => {
    setIosNeedsHomeScreen(isIosDevice() && !isStandalonePwa());
    getCurrentPushEndpoint().then(setCurrentEndpoint);
  }, [pushSubscriptions.length]);

  useEffect(() => {
    if (profile) {
      setNickname(getEffectiveNickname(profile, ""));
      setRegion(profile.region || "GB");
      setSelectedServices(profile.streamingServiceIds || []);
      setNotifPrefs({
        ...DEFAULT_NOTIFICATION_PREFS,
        ...(profile.notificationPrefs || {}),
      });
    }
  }, [profile]);

  useEffect(() => {
    let cancelled = false;
    setLoadingProviders(true);
    fetch(
      `/api/tmdb/providers?region=${encodeURIComponent(region)}&lang=${encodeURIComponent(locale)}`
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { providers?: TmdbProvider[] } | null) => {
        if (!cancelled && data?.providers) {
          setRegionProviders(data.providers);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingProviders(false);
      });
    return () => {
      cancelled = true;
    };
  }, [region, locale]);

  const handleSyncLibraryLanguage = async () => {
    if (!profile || syncingLibrary) return;
    setSyncingLibrary(true);
    setSyncLibraryMsg(null);
    try {
      const token = await getIdToken();
      if (!token) return;
      const res = await fetch("/api/entries/sync-language", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ lang: locale }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        setSyncLibraryMsg(err.error || "Could not sync library titles.");
        return;
      }
      const data = (await res.json()) as { updatedCount?: number };
      setSyncLibraryMsg(
        t("circle.syncLibraryDone", {
          n: data.updatedCount ?? 0,
          lang: getLocaleNativeName(locale),
        })
      );
    } catch {
      setSyncLibraryMsg("Could not sync library titles.");
    } finally {
      setSyncingLibrary(false);
    }
  };

  const handleSavePrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const cleanedNick = nickname.trim().replace(/\s+/g, " ");
    if (cleanedNick.length < NICKNAME_MIN_LENGTH || cleanedNick.length > NICKNAME_MAX_LENGTH) {
      setPrefError(t("nickname.tooShort"));
      return;
    }
    setSavingPrefs(true);
    setPrefSaved(false);
    setPrefError(null);
    try {
      await updateUserPreferences(profile.uid, {
        nickname: cleanedNick,
        region,
        language: locale,
        streamingServiceIds: selectedServices,
        notificationPrefs: notifPrefs,
      });
      setPrefSaved(true);
    } catch (err) {
      setPrefError(err instanceof Error ? err.message : "Could not save preferences.");
    } finally {
      setSavingPrefs(false);
    }
  };

  const toggleService = (providerId: number) => {
    setSelectedServices((prev) =>
      prev.includes(providerId)
        ? prev.filter((id) => id !== providerId)
        : [...prev, providerId]
    );
    setPrefSaved(false);
  };

  const toggleNotifPref = (key: keyof NotificationPrefs) => {
    setNotifPrefs((prev) => ({ ...prev, [key]: !prev[key] }));
    setPrefSaved(false);
  };

  const handleToggleDevicePush = async () => {
    if (!profile) return;
    setPushBusy(true);
    setPushStatus(null);
    try {
      if (currentEndpoint) {
        await unsubscribeCurrentDevice(profile.uid);
        setCurrentEndpoint(null);
        setPushStatus("Push notifications turned off on this device.");
      } else {
        const res = await subscribeCurrentDevice(profile.uid);
        if (res.ok) {
          const ep = await getCurrentPushEndpoint();
          setCurrentEndpoint(ep);
          setPushStatus(t("notif.pushEnabledMsg"));
        } else {
          setPushStatus(res.error || t("notif.pushFailedMsg"));
        }
      }
    } finally {
      setPushBusy(false);
    }
  };

  const handleSendTestPush = async () => {
    const token = await getIdToken();
    if (!token) return;
    setSendingTest(true);
    setPushStatus(null);
    try {
      const res = await fetch("/api/notifications/test", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json().catch(() => ({}))) as {
        pushSent?: number;
        error?: string;
      };
      if (res.ok) {
        setPushStatus(
          data.pushSent
            ? `Test alert sent to your inbox and ${data.pushSent} device${data.pushSent === 1 ? "" : "s"}!`
            : "Test alert added to your Notification Center."
        );
      } else {
        setPushStatus(data.error || "Failed to send test notification.");
      }
    } finally {
      setSendingTest(false);
    }
  };

  const handleManualReleaseCheck = async () => {
    const token = await getIdToken();
    if (!token) return;
    setRunningCron(true);
    setCronResult(null);
    try {
      const res = await fetch("/api/cron/check-releases", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json().catch(() => ({}))) as {
        checkedTv?: number;
        checkedMovies?: number;
        checkedPeople?: number;
        entriesRefreshed?: number;
        notificationsSent?: number;
        error?: string;
      };
      if (res.ok) {
        setCronResult(
          `Checked ${data.checkedTv || 0} series, ${data.checkedMovies || 0} movies & ${data.checkedPeople || 0} followed people · refreshed ${data.entriesRefreshed || 0} entries · sent ${data.notificationsSent || 0} alerts.`
        );
      } else {
        setCronResult(data.error || "Release check failed.");
      }
    } finally {
      setRunningCron(false);
    }
  };

  if (!authLoading && !firebaseUser) {
    return (
      <div className="empty-state">
        <Settings size={30} className="muted" />
        <h1>{t("prefs.title")}</h1>
        <p>{t("prefs.subtitle")}</p>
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
            <Settings size={25} style={{ color: "var(--accent)" }} /> {t("prefs.title")}
          </h1>
          <p className="page-subtitle">{t("prefs.subtitle")}</p>
        </div>
        <Link href="/circle/manage" className="btn btn-secondary btn-sm">
          <Users size={15} /> {t("header.myCircles")}
        </Link>
      </div>

      {/* 4-Tab Bar */}
      <div className="filter-bar" style={{ marginBottom: 4 }}>
        <div className="pill-group" role="tablist" aria-label={t("prefs.title")}>
          {(
            [
              ["general", t("prefs.tabGeneral"), User],
              ["taste", t("prefs.tabTaste"), Sparkles],
              ["notifications", t("prefs.tabNotifications"), Bell],
              ["privacy", t("prefs.tabPrivacy"), Shield],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              className={`pill-btn ${tab === key ? "active" : ""}`}
              onClick={() => {
                setTab(key);
                setPrefSaved(false);
                setPrefError(null);
              }}
            >
              <Icon size={14} />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Tab 1: Profile & Language */}
      {tab === "general" && (
        <div className="detail-grid">
          <section className="surface-card stack-md">
            <h2 style={{ fontSize: "1.15rem", display: "inline-flex", alignItems: "center", gap: 8 }}>
              <User size={18} style={{ color: "var(--accent)" }} /> {t("nickname.label")}
            </h2>
            <form onSubmit={handleSavePrefs} className="stack-md">
              <div className="stack-sm" style={{ gap: 6 }}>
                <label htmlFor="pref-nickname" style={{ fontSize: "0.84rem", fontWeight: 600 }}>
                  {t("nickname.label")}
                </label>
                <input
                  id="pref-nickname"
                  className="input"
                  value={nickname}
                  minLength={NICKNAME_MIN_LENGTH}
                  maxLength={NICKNAME_MAX_LENGTH}
                  placeholder={t("nickname.placeholder")}
                  onChange={(e) => {
                    setNickname(e.target.value);
                    setPrefSaved(false);
                    setPrefError(null);
                  }}
                  required
                />
                <span className="muted" style={{ fontSize: "0.78rem" }}>
                  {t("nickname.hint")}
                </span>
              </div>

              <div className="row-between">
                <button
                  type="submit"
                  id="save-general-prefs-btn"
                  className="btn btn-primary btn-sm"
                  disabled={savingPrefs}
                >
                  {savingPrefs ? t("common.saving") : t("common.save")}
                </button>
                {prefSaved && (
                  <span style={{ fontSize: "0.84rem", color: "var(--emerald)" }}>
                    {t("common.saved")}
                  </span>
                )}
                {prefError && (
                  <span className="form-error" style={{ margin: 0 }}>
                    {prefError}
                  </span>
                )}
              </div>
            </form>
          </section>

          <section id="language" className="surface-card stack-md">
            <div className="stack-sm" style={{ gap: 4 }}>
              <h2 style={{ fontSize: "1.15rem", display: "inline-flex", alignItems: "center", gap: 8 }}>
                <Globe size={18} style={{ color: "var(--accent)" }} /> {t("circle.languageTitle")}
              </h2>
              <p className="muted" style={{ margin: 0, fontSize: "0.84rem" }}>
                {t("circle.languageSubtitle")}
              </p>
            </div>

            <div className="row-wrap" style={{ gap: 8 }} role="radiogroup" aria-label={t("circle.languageTitle")}>
              {SUPPORTED_LOCALES.map((loc) => {
                const active = locale === loc.code;
                return (
                  <button
                    key={loc.code}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={`taste-chip ${active ? "active" : ""}`}
                    onClick={() => {
                      setSyncLibraryMsg(null);
                      setLocale(loc.code);
                    }}
                  >
                    {active && <Check size={12} />}
                    <strong>{loc.shortCode}</strong>
                    <span>{loc.nativeLabel}</span>
                  </button>
                );
              })}
            </div>

            <div className="row-wrap" style={{ gap: 10 }}>
              <button
                type="button"
                id="sync-library-lang-btn"
                className="btn btn-secondary btn-sm"
                disabled={syncingLibrary}
                onClick={() => void handleSyncLibraryLanguage()}
              >
                <RefreshCw size={14} />{" "}
                {syncingLibrary ? t("circle.syncingLibrary") : t("circle.syncLibraryBtn")}
              </button>
            </div>

            {syncLibraryMsg && (
              <p style={{ margin: 0, fontSize: "0.84rem", color: "var(--emerald)" }}>
                {syncLibraryMsg}
              </p>
            )}
          </section>
        </div>
      )}

      {/* Tab 2: Taste & Streaming */}
      {tab === "taste" && (
        <div className="detail-grid">
          <TastePreferencesCard />

          <section className="surface-card stack-md">
            <h2 style={{ fontSize: "1.15rem", display: "inline-flex", alignItems: "center", gap: 8 }}>
              <Tv size={18} style={{ color: "var(--accent)" }} /> {t("circle.regionTitle")}
            </h2>
            <form onSubmit={handleSavePrefs} className="stack-md">
              <div className="stack-sm" style={{ gap: 6 }}>
                <label htmlFor="pref-region" style={{ fontSize: "0.84rem", fontWeight: 600 }}>
                  {t("circle.regionTitle")}
                </label>
                <select
                  id="pref-region"
                  className="select"
                  value={region}
                  onChange={(e) => {
                    setRegion(e.target.value);
                    setPrefSaved(false);
                  }}
                >
                  {STREAMING_REGIONS.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.name} ({r.code})
                    </option>
                  ))}
                </select>
              </div>

              <div className="stack-sm" style={{ gap: 8 }}>
                <div className="muted" style={{ fontSize: "0.8rem" }}>
                  {selectedServices.length === 0
                    ? "None selected yet — streaming highlights will cover all services."
                    : `${selectedServices.length} selected (${region})`}
                </div>
                {loadingProviders ? (
                  <div className="skeleton" style={{ height: 120 }} />
                ) : (
                  <div className="service-picker-grid">
                    {regionProviders.slice(0, 24).map((p) => {
                      const active = selectedServices.includes(p.providerId);
                      return (
                        <button
                          key={p.providerId}
                          type="button"
                          className={`service-tile ${active ? "active" : ""}`}
                          onClick={() => toggleService(p.providerId)}
                          title={p.providerName}
                        >
                          <img
                            src={tmdbImageUrl(p.logoPath, "w185") || ""}
                            alt={p.providerName}
                          />
                          <span>{p.providerName}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="row-between">
                <button
                  type="submit"
                  id="save-streaming-prefs-btn"
                  className="btn btn-primary btn-sm"
                  disabled={savingPrefs}
                >
                  {savingPrefs ? t("common.saving") : t("common.save")}
                </button>
                {prefSaved && (
                  <span style={{ fontSize: "0.84rem", color: "var(--emerald)" }}>
                    {t("common.saved")}
                  </span>
                )}
                {prefError && (
                  <span className="form-error" style={{ margin: 0 }}>
                    {prefError}
                  </span>
                )}
              </div>
            </form>
          </section>
        </div>
      )}

      {/* Tab 3: Notifications & Push Devices */}
      {tab === "notifications" && (
        <div className="detail-grid">
          <section className="surface-card stack-md">
            <h2 style={{ fontSize: "1.15rem", display: "inline-flex", alignItems: "center", gap: 8 }}>
              <Bell size={18} style={{ color: "var(--accent)" }} /> Alert Categories
            </h2>
            <form onSubmit={handleSavePrefs} className="stack-md">
              <div className="stack-sm" style={{ gap: 8 }}>
                {(
                  [
                    ["episodes", "New episodes aired (Watching & Caught Up)"],
                    ["premieres", "Day-before season premieres & movie releases"],
                    ["streaming", "Want to Watch titles landing on streaming"],
                    [
                      "followedPeople",
                      "Followed cast, directors & producers (new projects & releases)",
                    ],
                    ["sharedLists", "Shared watchlist additions & watched-together"],
                    ["friendReviews", "Friend ratings & reviews (Watched titles only)"],
                    ["activityInteractions", "Circle posts, reactions & short replies"],
                    ...(isAnyCircleAdmin
                      ? ([["invites", "Admin: Friend joined one of your circles"]] as const)
                      : []),
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={notifPrefs[key] ?? true}
                      onChange={() => toggleNotifPref(key)}
                    />
                    <span style={{ fontSize: "0.86rem" }}>{label}</span>
                  </label>
                ))}
              </div>

              <div className="row-between">
                <button
                  type="submit"
                  id="save-notif-prefs-btn"
                  className="btn btn-primary btn-sm"
                  disabled={savingPrefs}
                >
                  {savingPrefs ? t("common.saving") : t("common.save")}
                </button>
                {prefSaved && (
                  <span style={{ fontSize: "0.84rem", color: "var(--emerald)" }}>
                    {t("common.saved")}
                  </span>
                )}
              </div>
            </form>
          </section>

          <section id="notifications" className="surface-card stack-md">
            <div>
              <h2 style={{ fontSize: "1.15rem", display: "inline-flex", alignItems: "center", gap: 8 }}>
                <BellRing size={18} style={{ color: "var(--accent)" }} /> Push Devices
              </h2>
              <p className="muted" style={{ margin: "4px 0 0", fontSize: "0.85rem" }}>
                {t("notif.pushBody")}
              </p>
            </div>

            {iosNeedsHomeScreen && (
              <div className="friend-card" style={{ borderColor: "var(--accent)" }}>
                <div className="row-wrap" style={{ fontSize: "0.85rem" }}>
                  <Smartphone size={16} style={{ color: "var(--accent)" }} />
                  <span>{t("notif.pushIosBody")}</span>
                </div>
              </div>
            )}

            <div className="row-wrap">
              <button
                type="button"
                id="toggle-device-push-btn"
                className={`btn btn-sm ${currentEndpoint ? "btn-secondary" : "btn-primary"}`}
                disabled={pushBusy || (!currentEndpoint && !isPushSupported())}
                onClick={() => void handleToggleDevicePush()}
              >
                <BellRing size={14} />{" "}
                {pushBusy
                  ? t("notif.enablingPush")
                  : currentEndpoint
                  ? "Disable Push"
                  : t("notif.enablePush")}
              </button>

              <button
                type="button"
                id="send-test-push-btn"
                className="btn btn-secondary btn-sm"
                disabled={sendingTest}
                onClick={() => void handleSendTestPush()}
              >
                <Send size={14} /> {sendingTest ? "..." : "Send Test Alert"}
              </button>

              {isAnyCircleAdmin && (
                <button
                  type="button"
                  id="run-release-check-btn"
                  className="btn btn-ghost btn-sm"
                  disabled={runningCron}
                  onClick={() => void handleManualReleaseCheck()}
                >
                  <RefreshCw size={14} /> {runningCron ? "..." : "Run Release Check"}
                </button>
              )}
            </div>

            {pushStatus && (
              <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--emerald)" }}>
                {pushStatus}
              </p>
            )}
            {cronResult && (
              <p style={{ margin: 0, fontSize: "0.84rem", color: "var(--sky)" }}>
                {cronResult}
              </p>
            )}

            <div className="stack-sm">
              <div className="muted" style={{ fontSize: "0.78rem", fontWeight: 600 }}>
                SUBSCRIBED DEVICES ({pushSubscriptions.length})
              </div>
              {pushSubscriptions.length === 0 ? (
                <p className="muted" style={{ margin: 0, fontSize: "0.85rem" }}>
                  No devices subscribed to push yet.
                </p>
              ) : (
                pushSubscriptions.map((sub) => (
                  <div key={sub.id} className="friend-card">
                    <div className="row-between">
                      <div>
                        <div style={{ fontWeight: 600, fontSize: "0.9rem" }}>
                          {sub.deviceLabel}
                          {sub.endpoint === currentEndpoint && (
                            <span className="status-badge tone-emerald" style={{ marginLeft: 8 }}>
                              This device
                            </span>
                          )}
                        </div>
                        <div className="muted" style={{ fontSize: "0.76rem" }}>
                          {new Date(sub.updatedAt).toLocaleDateString(locale)}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="icon-btn"
                        title={t("common.delete")}
                        onClick={() => void removePushSubscriptionDoc(sub.id)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* Tab 4: Privacy & Account */}
      {tab === "privacy" && (
        <div className="detail-grid">
          <ActivityPrivacyCard />
          <ConnectedSignInMethodsCard />
        </div>
      )}
    </div>
  );
}
