"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Bell,
  BellRing,
  Check,
  Copy,
  Globe,
  KeyRound,
  Plus,
  RefreshCw,
  Send,
  Shield,
  Smartphone,
  Trash2,
  Tv,
  Users,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { updateUserPreferences } from "@/lib/firestore-actions";
import {
  getCurrentPushEndpoint,
  isIosDevice,
  isPushSupported,
  isStandalonePwa,
  removePushSubscriptionDoc,
  subscribeCurrentDevice,
  unsubscribeCurrentDevice,
} from "@/lib/push-client";
import { STREAMING_REGIONS, tmdbImageUrl } from "@/lib/tracking";
import {
  DEFAULT_NOTIFICATION_PREFS,
  type CircleInvite,
  type NotificationPrefs,
  type TmdbProvider,
} from "@/lib/types";

export default function CirclePage() {
  const {
    firebaseUser,
    authLoading,
    profile,
    circleMembers,
    pushSubscriptions,
    signInWithGoogle,
    getIdToken,
  } = useApp();

  const [displayName, setDisplayName] = useState("");
  const [region, setRegion] = useState("GB");
  const [selectedServices, setSelectedServices] = useState<number[]>([]);
  const [notifPrefs, setNotifPrefs] = useState<NotificationPrefs>(DEFAULT_NOTIFICATION_PREFS);
  const [regionProviders, setRegionProviders] = useState<TmdbProvider[]>([]);
  const [loadingProviders, setLoadingProviders] = useState(false);

  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefSaved, setPrefSaved] = useState(false);

  const [currentEndpoint, setCurrentEndpoint] = useState<string | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushStatus, setPushStatus] = useState<string | null>(null);
  const [sendingTest, setSendingTest] = useState(false);
  const [iosNeedsHomeScreen, setIosNeedsHomeScreen] = useState(false);

  const [runningCron, setRunningCron] = useState(false);
  const [cronResult, setCronResult] = useState<string | null>(null);

  const [invites, setInvites] = useState<CircleInvite[]>([]);
  const [inviteLabel, setInviteLabel] = useState("");
  const [inviteMaxUses, setInviteMaxUses] = useState(5);
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  useEffect(() => {
    setIosNeedsHomeScreen(isIosDevice() && !isStandalonePwa());
    getCurrentPushEndpoint().then(setCurrentEndpoint);
  }, [pushSubscriptions.length]);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName);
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
    fetch(`/api/tmdb/providers?region=${encodeURIComponent(region)}`)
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
  }, [region]);

  const loadInvites = useCallback(async () => {
    if (!profile || profile.role !== "admin") return;
    const token = await getIdToken();
    if (!token) return;
    const res = await fetch("/api/circle/invites", {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      const data = (await res.json()) as { invites?: CircleInvite[] };
      setInvites(data.invites || []);
    }
  }, [profile, getIdToken]);

  useEffect(() => {
    void loadInvites();
  }, [loadInvites]);

  const handleSavePrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSavingPrefs(true);
    setPrefSaved(false);
    try {
      await updateUserPreferences(profile.uid, {
        displayName,
        region,
        streamingServiceIds: selectedServices,
        notificationPrefs: notifPrefs,
      });
      setPrefSaved(true);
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
          setPushStatus("Push notifications enabled on this device!");
        } else {
          setPushStatus(res.error || "Could not enable push notifications.");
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
        pushFailed?: number;
        error?: string;
      };
      if (res.ok) {
        setPushStatus(
          data.pushSent
            ? `Test alert sent to your inbox and ${data.pushSent} device${data.pushSent === 1 ? "" : "s"}!`
            : "Test alert added to your in-app Notification Center (enable push above to also receive native OS pop-ups)."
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
          `Checked ${data.checkedTv || 0} series, ${data.checkedMovies || 0} movies & ${data.checkedPeople || 0} followed people · refreshed ${data.entriesRefreshed || 0} entries · sent ${data.notificationsSent || 0} alert${data.notificationsSent === 1 ? "" : "s"}.`
        );
      } else {
        setCronResult(data.error || "Release check failed.");
      }
    } finally {
      setRunningCron(false);
    }
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = await getIdToken();
    if (!token) return;
    setCreatingInvite(true);
    try {
      const res = await fetch("/api/circle/invites", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          label: inviteLabel.trim() || "Friends & Family",
          maxUses: inviteMaxUses,
        }),
      });
      if (res.ok) {
        setInviteLabel("");
        await loadInvites();
      }
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleRevokeInvite = async (code: string) => {
    const token = await getIdToken();
    if (!token) return;
    const res = await fetch(`/api/circle/invites?code=${encodeURIComponent(code)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      await loadInvites();
    }
  };

  const copyInviteLink = async (code: string) => {
    const url = `${window.location.origin}/join/${code}`;
    await navigator.clipboard.writeText(url);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 2200);
  };

  if (!authLoading && !firebaseUser) {
    return (
      <div className="empty-state">
        <Users size={30} className="muted" />
        <h1>Private Circle &amp; Settings</h1>
        <p>Sign in with Google to view your circle members, streaming region, notifications, and invite links.</p>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void signInWithGoogle()}
        >
          Sign in with Google
        </button>
      </div>
    );
  }

  return (
    <div className="stack-md">
      <div className="page-header">
        <div>
          <h1>Your Circle &amp; Settings</h1>
          <p className="page-subtitle">
            Manage your private circle, streaming services, and notification preferences.
          </p>
        </div>
      </div>

      <div className="detail-grid">
        {/* Left: Members, Push Devices & Admin Invites */}
        <div className="stack-md">
          <section className="surface-card stack-md">
            <h2 style={{ fontSize: "1.15rem", display: "inline-flex", alignItems: "center", gap: 8 }}>
              <Users size={18} /> Circle Members ({circleMembers.length})
            </h2>
            <div className="stack-sm">
              {circleMembers.map((member) => (
                <div key={member.uid} className="friend-card">
                  <div className="friend-card-head">
                    <div className="friend-identity">
                      {member.photoURL ? (
                        <img
                          src={member.photoURL}
                          alt={member.displayName}
                          className="avatar-img"
                        />
                      ) : (
                        <span className="avatar-fallback">
                          {member.displayName[0]?.toUpperCase() || "M"}
                        </span>
                      )}
                      <div>
                        <div>
                          {member.displayName} {member.uid === profile?.uid ? "(You)" : ""}
                        </div>
                        <div className="muted" style={{ fontSize: "0.78rem", fontWeight: 400 }}>
                          Streaming region: {member.region || "GB"}
                        </div>
                      </div>
                    </div>
                    {member.role === "admin" && (
                      <span className="status-badge tone-gold">
                        <Shield size={12} /> Admin
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Push Notifications & Devices */}
          <section id="notifications" className="surface-card stack-md">
            <div className="row-between">
              <div>
                <h2 style={{ fontSize: "1.15rem", display: "inline-flex", alignItems: "center", gap: 8 }}>
                  <BellRing size={18} /> Push Notifications &amp; Devices
                </h2>
                <p className="muted" style={{ margin: "4px 0 0", fontSize: "0.85rem" }}>
                  Subscribe your phone and desktop to receive native push alerts. Daily release
                  checks run at 08:00 UK time.
                </p>
              </div>
            </div>

            {iosNeedsHomeScreen && (
              <div className="friend-card" style={{ borderColor: "var(--accent)" }}>
                <div className="row-wrap" style={{ fontSize: "0.86rem" }}>
                  <Smartphone size={16} style={{ color: "var(--accent)" }} />
                  <strong>iPhone / iPad Tip:</strong> Tap <em>Share → Add to Home Screen</em> in
                  Safari, then open ReelCircle from your Home Screen to enable iOS push alerts.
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
                <Bell size={15} />
                {pushBusy
                  ? "Updating..."
                  : currentEndpoint
                  ? "Disable Push on This Device"
                  : "Enable Push on This Device"}
              </button>

              <button
                type="button"
                id="send-test-notif-btn"
                className="btn btn-secondary btn-sm"
                disabled={sendingTest}
                onClick={() => void handleSendTestPush()}
              >
                <Send size={14} /> {sendingTest ? "Sending..." : "Send Test Notification"}
              </button>

              {profile?.role === "admin" && (
                <button
                  type="button"
                  id="run-release-check-btn"
                  className="btn btn-ghost btn-sm"
                  disabled={runningCron}
                  onClick={() => void handleManualReleaseCheck()}
                >
                  <RefreshCw size={14} /> {runningCron ? "Checking TMDB..." : "Run Release Check Now"}
                </button>
              )}
            </div>

            {pushStatus && (
              <p style={{ margin: 0, fontSize: "0.86rem", color: "var(--emerald)" }}>
                {pushStatus}
              </p>
            )}
            {cronResult && (
              <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--sky)" }}>
                {cronResult}
              </p>
            )}

            <div className="stack-sm">
              <div className="muted" style={{ fontSize: "0.78rem", fontWeight: 600 }}>
                SUBSCRIBED DEVICES ({pushSubscriptions.length})
              </div>
              {pushSubscriptions.length === 0 ? (
                <p className="muted" style={{ margin: 0, fontSize: "0.85rem" }}>
                  No devices subscribed to push yet. In-app notifications still appear in your bell
                  inbox.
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
                          Connected {new Date(sub.updatedAt).toLocaleDateString("en-GB")}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="icon-btn"
                        title="Remove device"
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

          {profile?.role === "admin" && (
            <section className="surface-card stack-md">
              <div>
                <h2 style={{ fontSize: "1.15rem", display: "inline-flex", alignItems: "center", gap: 8 }}>
                  <KeyRound size={18} /> Invite Links
                </h2>
                <p className="muted" style={{ margin: "4px 0 0", fontSize: "0.86rem" }}>
                  Generate private invite links to bring friends &amp; family into your circle.
                </p>
              </div>

              <form onSubmit={handleCreateInvite} className="row-wrap">
                <input
                  id="invite-label-input"
                  className="input"
                  style={{ flex: "1 1 180px" }}
                  placeholder="Label (e.g., Family Group)"
                  value={inviteLabel}
                  maxLength={80}
                  onChange={(e) => setInviteLabel(e.target.value)}
                />
                <select
                  id="invite-max-uses-select"
                  className="select"
                  value={inviteMaxUses}
                  onChange={(e) => setInviteMaxUses(Number(e.target.value))}
                  aria-label="Maximum uses"
                >
                  <option value={1}>1 use</option>
                  <option value={3}>3 uses</option>
                  <option value={5}>5 uses</option>
                  <option value={10}>10 uses</option>
                  <option value={25}>25 uses</option>
                </select>
                <button
                  type="submit"
                  id="generate-invite-btn"
                  className="btn btn-primary btn-sm"
                  disabled={creatingInvite}
                >
                  <Plus size={15} /> {creatingInvite ? "Creating..." : "Create Invite Link"}
                </button>
              </form>

              {invites.length === 0 ? (
                <p className="muted" style={{ margin: 0, fontSize: "0.88rem" }}>
                  No invite links generated yet.
                </p>
              ) : (
                <div className="stack-sm">
                  {invites.map((inv) => {
                    const exhausted = inv.usedCount >= inv.maxUses;
                    const active = !inv.revoked && !exhausted;
                    return (
                      <div key={inv.code} className="friend-card">
                        <div className="row-between">
                          <div>
                            <div style={{ fontWeight: 600 }}>{inv.label || "Invite Link"}</div>
                            <div className="muted tabular" style={{ fontSize: "0.8rem" }}>
                              Code: <code>{inv.code}</code> · Used {inv.usedCount}/{inv.maxUses}
                            </div>
                          </div>
                          <div className="row-wrap">
                            {inv.revoked ? (
                              <span className="status-badge tone-crimson">Revoked</span>
                            ) : exhausted ? (
                              <span className="status-badge tone-slate">Used Up</span>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => void copyInviteLink(inv.code)}
                                >
                                  {copiedCode === inv.code ? (
                                    <>
                                      <Check size={14} /> Copied
                                    </>
                                  ) : (
                                    <>
                                      <Copy size={14} /> Copy Link
                                    </>
                                  )}
                                </button>
                                <button
                                  type="button"
                                  className="icon-btn"
                                  title="Revoke invite"
                                  onClick={() => void handleRevokeInvite(inv.code)}
                                >
                                  <Trash2 size={14} />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                        {active && (
                          <div className="muted" style={{ fontSize: "0.76rem", wordBreak: "break-all" }}>
                            Share URL:{" "}
                            {typeof window !== "undefined"
                              ? `${window.location.origin}/join/${inv.code}`
                              : `/join/${inv.code}`}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>

        {/* Right: User Preferences, Notification Categories & My Streaming Services */}
        <aside>
          <section className="surface-card stack-md">
            <h2 style={{ fontSize: "1.15rem", display: "inline-flex", alignItems: "center", gap: 8 }}>
              <Globe size={18} /> Profile &amp; Alert Preferences
            </h2>
            <form onSubmit={handleSavePrefs} className="stack-md">
              <div className="stack-sm" style={{ gap: 6 }}>
                <label htmlFor="pref-display-name" style={{ fontSize: "0.84rem", fontWeight: 600 }}>
                  Display Name
                </label>
                <input
                  id="pref-display-name"
                  className="input"
                  value={displayName}
                  maxLength={80}
                  onChange={(e) => {
                    setDisplayName(e.target.value);
                    setPrefSaved(false);
                  }}
                  required
                />
              </div>

              <div className="stack-sm" style={{ gap: 6 }}>
                <label htmlFor="pref-region" style={{ fontSize: "0.84rem", fontWeight: 600 }}>
                  Default Streaming Region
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

              {/* Notification Category Toggles */}
              <div className="stack-sm" style={{ gap: 8 }}>
                <div style={{ fontSize: "0.84rem", fontWeight: 600 }}>Alert Categories</div>
                {(
                  [
                    ["episodes", "New episodes aired (Watching & Caught Up)"],
                    ["premieres", "Day-before season premieres & movie releases"],
                    ["streaming", "Want to Watch titles landing on streaming"],
                    ["followedPeople", "Followed cast, directors & producers (new projects, releases & streaming)"],
                    ["sharedLists", "Shared watchlist additions & watched-together"],
                    ["friendReviews", "Friend ratings & reviews (Watched titles only)"],
                    ...(profile?.role === "admin"
                      ? ([["invites", "Admin: Friend redeemed an invite link"]] as const)
                      : []),
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={notifPrefs[key]}
                      onChange={() => toggleNotifPref(key)}
                    />
                    <span style={{ fontSize: "0.85rem" }}>{label}</span>
                  </label>
                ))}
              </div>

              {/* My Streaming Services Picker */}
              <div className="stack-sm" style={{ gap: 8 }}>
                <div>
                  <div
                    style={{
                      fontSize: "0.84rem",
                      fontWeight: 600,
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                    }}
                  >
                    <Tv size={15} /> My Streaming Services ({region})
                  </div>
                  <p className="muted" style={{ margin: "3px 0 0", fontSize: "0.78rem" }}>
                    {selectedServices.length === 0
                      ? "None picked yet — streaming alerts cover any subscription/free service."
                      : `${selectedServices.length} selected — highlighted on title pages and used to filter streaming alerts.`}
                  </p>
                </div>

                {loadingProviders ? (
                  <div className="skeleton" style={{ height: 110 }} />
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
                  id="save-prefs-btn"
                  className="btn btn-primary btn-sm"
                  disabled={savingPrefs}
                >
                  {savingPrefs ? "Saving..." : "Save All Preferences"}
                </button>
                {prefSaved && (
                  <span style={{ fontSize: "0.84rem", color: "var(--emerald)" }}>Saved!</span>
                )}
              </div>
            </form>
          </section>
        </aside>
      </div>
    </div>
  );
}
