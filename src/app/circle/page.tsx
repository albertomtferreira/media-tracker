"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bell,
  BellRing,
  Check,
  Copy,
  Crown,
  Globe,
  KeyRound,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Send,
  Settings,
  Shield,
  ShieldOff,
  Smartphone,
  Trash2,
  Tv,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import {
  ActivityPrivacyCard,
  ConnectedSignInMethodsCard,
  TastePreferencesCard,
} from "@/components/TasteAndPrivacyPanels";
import {
  createCircle,
  deleteCircle,
  removeOrLeaveCircle,
  updateCircleMemberRole,
  updateCircleSettings,
  updateUserPreferences,
} from "@/lib/firestore-actions";
import {
  getCurrentPushEndpoint,
  isIosDevice,
  isPushSupported,
  isStandalonePwa,
  removePushSubscriptionDoc,
  subscribeCurrentDevice,
  unsubscribeCurrentDevice,
} from "@/lib/push-client";
import { getLocaleNativeName, SUPPORTED_LOCALES } from "@/lib/i18n";
import {
  getEffectiveNickname,
  NICKNAME_MAX_LENGTH,
  NICKNAME_MIN_LENGTH,
  STREAMING_REGIONS,
  tmdbImageUrl,
} from "@/lib/tracking";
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
    circles,
    activeCircle,
    isActiveCircleAdmin,
    setActiveCircleId,
    circleMembers,
    pushSubscriptions,
    openSignInModal,
    redeemInviteCode,
    getIdToken,
    locale,
    setLocale,
    t,
  } = useApp();

  // Profile & notification preferences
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

  // Manual release check
  const [runningCron, setRunningCron] = useState(false);
  const [cronResult, setCronResult] = useState<string | null>(null);

  // Circle invites (scoped to activeCircle)
  const [invites, setInvites] = useState<CircleInvite[]>([]);
  const [inviteLabel, setInviteLabel] = useState("");
  const [inviteMaxUses, setInviteMaxUses] = useState(5);
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Create new circle modal
  const [showCreateCircle, setShowCreateCircle] = useState(false);
  const [newCircleName, setNewCircleName] = useState("");
  const [newCircleDesc, setNewCircleDesc] = useState("");
  const [newCircleMax, setNewCircleMax] = useState(15);
  const [creatingCircle, setCreatingCircle] = useState(false);
  const [createCircleError, setCreateCircleError] = useState<string | null>(null);

  // Join another circle modal
  const [showJoinCircle, setShowJoinCircle] = useState(false);
  const [joinCodeInput, setJoinCodeInput] = useState("");
  const [joiningCircle, setJoiningCircle] = useState(false);
  const [joinCircleError, setJoinCircleError] = useState<string | null>(null);
  const [joinCircleSuccess, setJoinCircleSuccess] = useState<string | null>(null);

  // Active circle settings (admin edit)
  const [editCircleName, setEditCircleName] = useState("");
  const [editCircleDesc, setEditCircleDesc] = useState("");
  const [editCircleMax, setEditCircleMax] = useState(15);
  const [savingCircle, setSavingCircle] = useState(false);
  const [circleSettingsFeedback, setCircleSettingsFeedback] = useState<string | null>(null);
  const [circleSettingsError, setCircleSettingsError] = useState<string | null>(null);

  // Member actions & confirmations
  const [memberBusyUid, setMemberBusyUid] = useState<string | null>(null);
  const [confirmRemoveUid, setConfirmRemoveUid] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [confirmDeleteCircle, setConfirmDeleteCircle] = useState(false);
  const [deletingCircle, setDeletingCircle] = useState(false);
  const [memberActionFeedback, setMemberActionFeedback] = useState<string | null>(null);

  const isAnyCircleAdmin = useMemo(() => {
    if (!profile) return false;
    return (
      profile.role === "admin" ||
      circles.some((c) => c.ownerId === profile.uid || c.adminIds.includes(profile.uid))
    );
  }, [profile, circles]);

  const isActiveCircleOwner = Boolean(
    activeCircle && profile && activeCircle.ownerId === profile.uid
  );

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
    if (activeCircle) {
      setEditCircleName(activeCircle.name);
      setEditCircleDesc(activeCircle.description || "");
      setEditCircleMax(activeCircle.maxMembers || 15);
      setCircleSettingsFeedback(null);
      setCircleSettingsError(null);
      setConfirmRemoveUid(null);
      setConfirmLeave(false);
      setConfirmDeleteCircle(false);
      setMemberActionFeedback(null);
    }
  }, [activeCircle?.id, activeCircle?.name, activeCircle?.description, activeCircle?.maxMembers]);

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

  const loadInvites = useCallback(async () => {
    if (!profile || !activeCircle || !isActiveCircleAdmin) {
      setInvites([]);
      return;
    }
    const token = await getIdToken();
    if (!token) return;
    const res = await fetch(
      `/api/circle/invites?circleId=${encodeURIComponent(activeCircle.id)}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (res.ok) {
      const data = (await res.json()) as { invites?: CircleInvite[] };
      setInvites(data.invites || []);
    }
  }, [profile, activeCircle?.id, isActiveCircleAdmin, getIdToken]);

  useEffect(() => {
    void loadInvites();
  }, [loadInvites]);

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

  const handleCreateCircle = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateCircleError(null);
    setCreatingCircle(true);
    try {
      const res = await createCircle({
        name: newCircleName.trim(),
        description: newCircleDesc.trim(),
        maxMembers: newCircleMax,
      });
      if (!res.ok || !res.circle) {
        setCreateCircleError(res.error || "Could not create circle.");
        return;
      }
      setActiveCircleId(res.circle.id);
      setNewCircleName("");
      setNewCircleDesc("");
      setNewCircleMax(15);
      setShowCreateCircle(false);
    } finally {
      setCreatingCircle(false);
    }
  };

  const handleJoinCircle = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoinCircleError(null);
    setJoinCircleSuccess(null);
    setJoiningCircle(true);
    try {
      // Support pasting full /join/CODE URL or raw code
      const raw = joinCodeInput.trim();
      const match = raw.match(/\/join\/([a-zA-Z0-9_-]+)/);
      const code = match ? match[1] : raw;
      const res = await redeemInviteCode(code);
      if (!res.ok) {
        setJoinCircleError(res.error || "Could not redeem invite code.");
        return;
      }
      setJoinCircleSuccess(
        res.circleName ? `Joined "${res.circleName}"!` : "Joined circle!"
      );
      setJoinCodeInput("");
      setTimeout(() => {
        setShowJoinCircle(false);
        setJoinCircleSuccess(null);
      }, 900);
    } finally {
      setJoiningCircle(false);
    }
  };

  const handleSaveCircleSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCircle) return;
    setSavingCircle(true);
    setCircleSettingsFeedback(null);
    setCircleSettingsError(null);
    try {
      const res = await updateCircleSettings(activeCircle.id, {
        name: editCircleName.trim(),
        description: editCircleDesc.trim(),
        maxMembers: editCircleMax,
      });
      if (!res.ok) {
        setCircleSettingsError(res.error || "Could not update circle settings.");
        return;
      }
      setCircleSettingsFeedback("Circle settings saved!");
    } finally {
      setSavingCircle(false);
    }
  };

  const handleToggleAdmin = async (targetUid: string, currentlyAdmin: boolean) => {
    if (!activeCircle) return;
    setMemberBusyUid(targetUid);
    setMemberActionFeedback(null);
    try {
      const res = await updateCircleMemberRole(
        activeCircle.id,
        targetUid,
        currentlyAdmin ? "demote" : "promote"
      );
      if (!res.ok) {
        setMemberActionFeedback(res.error || "Could not update member role.");
      } else {
        setMemberActionFeedback(
          currentlyAdmin ? "Removed admin role." : "Promoted to circle admin."
        );
      }
    } finally {
      setMemberBusyUid(null);
    }
  };

  const handleRemoveMember = async (targetUid: string) => {
    if (!activeCircle) return;
    setMemberBusyUid(targetUid);
    setMemberActionFeedback(null);
    try {
      const res = await removeOrLeaveCircle(activeCircle.id, targetUid);
      if (!res.ok) {
        setMemberActionFeedback(res.error || "Could not remove member.");
      } else {
        setConfirmRemoveUid(null);
        setConfirmLeave(false);
        setMemberActionFeedback(
          targetUid === profile?.uid
            ? `You left "${activeCircle.name}".`
            : "Member removed from this circle."
        );
      }
    } finally {
      setMemberBusyUid(null);
    }
  };

  const handleDeleteCircle = async () => {
    if (!activeCircle) return;
    setDeletingCircle(true);
    setCircleSettingsError(null);
    try {
      const res = await deleteCircle(activeCircle.id);
      if (!res.ok) {
        setCircleSettingsError(res.error || "Could not delete circle.");
      } else {
        setConfirmDeleteCircle(false);
      }
    } finally {
      setDeletingCircle(false);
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
    if (!activeCircle) return;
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
          circleId: activeCircle.id,
          label: inviteLabel.trim() || `${activeCircle.name} Invite`,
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
    if (!activeCircle) return;
    const token = await getIdToken();
    if (!token) return;
    const res = await fetch(
      `/api/circle/invites?code=${encodeURIComponent(code)}&circleId=${encodeURIComponent(activeCircle.id)}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      }
    );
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
        <h1>Private Circles &amp; Settings</h1>
        <p>
          Sign in to manage your isolated circles, members, movie preferences, streaming region,
          notifications, and invite links.
        </p>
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

  const capacityPercent = activeCircle
    ? Math.min(100, Math.round((activeCircle.memberIds.length / (activeCircle.maxMembers || 15)) * 100))
    : 0;
  const circleAtCapacity = Boolean(
    activeCircle && activeCircle.memberIds.length >= (activeCircle.maxMembers || 15)
  );

  return (
    <div className="stack-md">
      <div className="page-header">
        <div>
          <h1>{t("circle.title")}</h1>
          <p className="page-subtitle">
            Each circle is completely private — members of one circle can never see members,
            activity, reviews, or shared lists from your other circles.
          </p>
        </div>
        <div className="row-wrap">
          <button
            type="button"
            id="open-join-circle-btn"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setJoinCircleError(null);
              setJoinCircleSuccess(null);
              setShowJoinCircle(true);
            }}
          >
            <UserPlus size={15} /> Join Circle
          </button>
          <button
            type="button"
            id="open-create-circle-btn"
            className="btn btn-primary btn-sm"
            onClick={() => {
              setCreateCircleError(null);
              setShowCreateCircle(true);
            }}
          >
            <Plus size={15} /> New Circle
          </button>
        </div>
      </div>

      {/* Your Circles Bar */}
      <section className="surface-card stack-sm">
        <div className="row-between">
          <h2 style={{ fontSize: "1.05rem", display: "inline-flex", alignItems: "center", gap: 8 }}>
            <Users size={17} /> Your Circles ({circles.length})
          </h2>
          <span className="status-badge tone-emerald">
            <Lock size={12} /> Strict Circle Isolation
          </span>
        </div>

        {circles.length === 0 ? (
          <p className="muted" style={{ margin: 0, fontSize: "0.88rem" }}>
            You don&apos;t belong to any circle yet. Create a new circle or join one with an invite
            code above.
          </p>
        ) : (
          <div className="circle-pill-bar" role="tablist" aria-label="Select circle to manage">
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
                  <span className="circle-pill-meta tabular">
                    {c.memberIds.length}/{c.maxMembers || 15}
                  </span>
                  {isOwner ? (
                    <Crown size={12} aria-label="Creator" />
                  ) : isAdmin ? (
                    <Shield size={12} aria-label="Admin" />
                  ) : null}
                </button>
              );
            })}
          </div>
        )}
      </section>

      <div className="detail-grid">
        {/* Left: Active Circle Management, Members, Invites & Push Devices */}
        <div className="stack-md">
          {activeCircle && (
            <>
              {/* Circle Capacity & Settings */}
              <section className="surface-card stack-md">
                <div className="row-between">
                  <div>
                    <h2
                      style={{
                        fontSize: "1.18rem",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <Settings size={17} /> {activeCircle.name}
                    </h2>
                    {activeCircle.description && (
                      <p className="muted" style={{ margin: "4px 0 0", fontSize: "0.86rem" }}>
                        {activeCircle.description}
                      </p>
                    )}
                  </div>
                  <span
                    className={`status-badge tabular ${
                      circleAtCapacity ? "tone-crimson" : "tone-sky"
                    }`}
                  >
                    {activeCircle.memberIds.length} / {activeCircle.maxMembers || 15} members
                  </span>
                </div>

                <div className="capacity-track" aria-label="Circle capacity">
                  <div
                    className={`capacity-fill ${circleAtCapacity ? "full" : ""}`}
                    style={{ width: `${capacityPercent}%` }}
                  />
                </div>

                {isActiveCircleAdmin && (
                  <form onSubmit={handleSaveCircleSettings} className="stack-sm">
                    <div className="row-wrap" style={{ gap: 10 }}>
                      <div className="stack-sm" style={{ gap: 5, flex: "1 1 200px" }}>
                        <label
                          htmlFor="edit-circle-name"
                          style={{ fontSize: "0.82rem", fontWeight: 600 }}
                        >
                          Circle Name
                        </label>
                        <input
                          id="edit-circle-name"
                          className="input"
                          value={editCircleName}
                          maxLength={60}
                          onChange={(e) => {
                            setEditCircleName(e.target.value);
                            setCircleSettingsFeedback(null);
                          }}
                          required
                        />
                      </div>

                      <div className="stack-sm" style={{ gap: 5, width: 150 }}>
                        <label
                          htmlFor="edit-circle-max"
                          style={{ fontSize: "0.82rem", fontWeight: 600 }}
                        >
                          Max Size (2–100)
                        </label>
                        <input
                          id="edit-circle-max"
                          type="number"
                          className="input tabular"
                          min={Math.max(2, activeCircle.memberIds.length)}
                          max={100}
                          value={editCircleMax}
                          onChange={(e) => {
                            setEditCircleMax(Number(e.target.value));
                            setCircleSettingsFeedback(null);
                          }}
                          required
                        />
                      </div>
                    </div>

                    <div className="stack-sm" style={{ gap: 5 }}>
                      <label
                        htmlFor="edit-circle-desc"
                        style={{ fontSize: "0.82rem", fontWeight: 600 }}
                      >
                        Description (optional)
                      </label>
                      <input
                        id="edit-circle-desc"
                        className="input"
                        placeholder="e.g., Family movie night crew"
                        value={editCircleDesc}
                        maxLength={240}
                        onChange={(e) => {
                          setEditCircleDesc(e.target.value);
                          setCircleSettingsFeedback(null);
                        }}
                      />
                    </div>

                    <div className="row-between">
                      <button
                        type="submit"
                        id="save-circle-settings-btn"
                        className="btn btn-primary btn-sm"
                        disabled={savingCircle || !editCircleName.trim()}
                      >
                        {savingCircle ? "Saving..." : "Save Circle Settings"}
                      </button>
                      {circleSettingsFeedback && (
                        <span style={{ fontSize: "0.84rem", color: "var(--emerald)" }}>
                          {circleSettingsFeedback}
                        </span>
                      )}
                      {circleSettingsError && (
                        <span className="form-error" style={{ margin: 0 }}>
                          {circleSettingsError}
                        </span>
                      )}
                    </div>
                  </form>
                )}

                {/* Members Roster */}
                <div className="stack-sm" style={{ paddingTop: 6 }}>
                  <div className="row-between">
                    <div className="muted" style={{ fontSize: "0.78rem", fontWeight: 700 }}>
                      MEMBERS ({circleMembers.length})
                    </div>
                    {!isActiveCircleOwner && profile && (
                      confirmLeave ? (
                        <div className="row-wrap" style={{ gap: 6 }}>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            disabled={memberBusyUid === profile.uid}
                            onClick={() => void handleRemoveMember(profile.uid)}
                          >
                            Confirm Leave
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setConfirmLeave(false)}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          id="leave-circle-btn"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setConfirmLeave(true)}
                        >
                          <LogOut size={13} /> Leave Circle
                        </button>
                      )
                    )}
                  </div>

                  {memberActionFeedback && (
                    <p style={{ margin: 0, fontSize: "0.84rem", color: "var(--sky)" }}>
                      {memberActionFeedback}
                    </p>
                  )}

                  {circleMembers.map((member) => {
                    const isOwner = member.uid === activeCircle.ownerId;
                    const isAdmin = isOwner || activeCircle.adminIds.includes(member.uid);
                    const isSelf = member.uid === profile?.uid;
                    const canManageMember = isActiveCircleAdmin && !isOwner && !isSelf;
                    const busy = memberBusyUid === member.uid;
                    const memberName = getEffectiveNickname(member);

                    return (
                      <div key={member.uid} className="friend-card">
                        <div className="friend-card-head" style={{ flexWrap: "wrap", gap: 8 }}>
                          <div className="friend-identity">
                            {member.photoURL ? (
                              <img
                                src={member.photoURL}
                                alt={memberName}
                                className="avatar-img"
                              />
                            ) : (
                              <span className="avatar-fallback">
                                {memberName[0]?.toUpperCase() || "M"}
                              </span>
                            )}
                            <div>
                              <div>
                                {memberName} {isSelf ? "(You)" : ""}
                              </div>
                              <div className="muted" style={{ fontSize: "0.78rem", fontWeight: 400 }}>
                                Streaming region: {member.region || "GB"}
                              </div>
                            </div>
                          </div>

                          <div className="row-wrap" style={{ gap: 6 }}>
                            {isOwner ? (
                              <span className="status-badge tone-gold">
                                <Crown size={12} /> Creator
                              </span>
                            ) : isAdmin ? (
                              <span className="status-badge tone-amber">
                                <Shield size={12} /> Admin
                              </span>
                            ) : null}

                            {canManageMember && (
                              confirmRemoveUid === member.uid ? (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn-danger btn-sm"
                                    disabled={busy}
                                    onClick={() => void handleRemoveMember(member.uid)}
                                  >
                                    {busy ? "Removing..." : "Confirm Remove"}
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    disabled={busy}
                                    onClick={() => setConfirmRemoveUid(null)}
                                  >
                                    Cancel
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    disabled={busy}
                                    title={isAdmin ? "Remove admin privileges" : "Promote to circle admin"}
                                    onClick={() => void handleToggleAdmin(member.uid, isAdmin)}
                                  >
                                    {isAdmin ? (
                                      <>
                                        <ShieldOff size={13} /> Demote
                                      </>
                                    ) : (
                                      <>
                                        <Shield size={13} /> Make Admin
                                      </>
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    className="icon-btn"
                                    disabled={busy}
                                    title={`Remove ${memberName} from ${activeCircle.name}`}
                                    aria-label={`Remove ${memberName}`}
                                    onClick={() => setConfirmRemoveUid(member.uid)}
                                  >
                                    <UserMinus size={14} />
                                  </button>
                                </>
                              )
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Owner Danger Zone: Delete Circle */}
                {isActiveCircleOwner && (
                  <div
                    className="row-between"
                    style={{
                      paddingTop: 12,
                      borderTop: "1px solid var(--border)",
                      flexWrap: "wrap",
                      gap: 10,
                    }}
                  >
                    <span className="muted" style={{ fontSize: "0.8rem" }}>
                      Deleting a circle removes its shared lists and revokes all invite links.
                      Personal libraries are kept.
                    </span>
                    {confirmDeleteCircle ? (
                      <div className="row-wrap" style={{ gap: 6 }}>
                        <button
                          type="button"
                          id="confirm-delete-circle-btn"
                          className="btn btn-danger btn-sm"
                          disabled={deletingCircle}
                          onClick={() => void handleDeleteCircle()}
                        >
                          {deletingCircle ? "Deleting..." : `Delete "${activeCircle.name}"`}
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={deletingCircle}
                          onClick={() => setConfirmDeleteCircle(false)}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        id="delete-circle-btn"
                        className="btn btn-danger btn-sm"
                        onClick={() => setConfirmDeleteCircle(true)}
                      >
                        <Trash2 size={14} /> Delete Circle
                      </button>
                    )}
                  </div>
                )}
              </section>

              {/* Circle-Scoped Invite Links (Admins Only) */}
              {isActiveCircleAdmin && (
                <section className="surface-card stack-md">
                  <div>
                    <h2
                      style={{
                        fontSize: "1.15rem",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <KeyRound size={18} /> Invite Links for {activeCircle.name}
                    </h2>
                    <p className="muted" style={{ margin: "4px 0 0", fontSize: "0.86rem" }}>
                      Share a private invite link to bring friends or family into{" "}
                      <strong>{activeCircle.name}</strong> only.
                      {circleAtCapacity && (
                        <>
                          {" "}
                          <strong style={{ color: "var(--crimson)" }}>
                            Circle is currently full ({activeCircle.memberIds.length}/
                            {activeCircle.maxMembers}) — increase Max Size above to accept new
                            members.
                          </strong>
                        </>
                      )}
                    </p>
                  </div>

                  <form onSubmit={handleCreateInvite} className="row-wrap">
                    <input
                      id="invite-label-input"
                      className="input"
                      style={{ flex: "1 1 180px" }}
                      placeholder={`Label (e.g., ${activeCircle.name} Invite)`}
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
                      No invite links generated for {activeCircle.name} yet.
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
                              <div
                                className="muted"
                                style={{ fontSize: "0.76rem", wordBreak: "break-all" }}
                              >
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
            </>
          )}

          {/* Push Notifications & Devices */}
          <section id="notifications" className="surface-card stack-md">
            <div className="row-between">
              <div>
                <h2
                  style={{
                    fontSize: "1.15rem",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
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

              {isAnyCircleAdmin && (
                <button
                  type="button"
                  id="run-release-check-btn"
                  className="btn btn-ghost btn-sm"
                  disabled={runningCron}
                  onClick={() => void handleManualReleaseCheck()}
                >
                  <RefreshCw size={14} />{" "}
                  {runningCron ? "Checking TMDB..." : "Run Release Check Now"}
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
          <ActivityPrivacyCard />
          <ConnectedSignInMethodsCard />
        </div>

        {/* Right: Language, User Preferences, Taste Profile, Notification Categories & My Streaming Services */}
        <aside className="stack-md">
          <section id="language" className="surface-card stack-md">
            <div className="stack-sm" style={{ gap: 4 }}>
              <h2
                style={{
                  fontSize: "1.15rem",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                }}
              >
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

            <div className="row-wrap" style={{ gap: 10, alignItems: "center" }}>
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

          <TastePreferencesCard />

          <section className="surface-card stack-md">
            <h2
              style={{
                fontSize: "1.15rem",
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
              }}
            >
              <Globe size={18} /> Profile &amp; Alert Preferences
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
                <span className="muted" style={{ fontSize: "0.76rem" }}>
                  {t("nickname.hint")}
                </span>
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
                    [
                      "followedPeople",
                      "Followed cast, directors & producers (new projects, releases & streaming)",
                    ],
                    ["sharedLists", "Shared watchlist additions & watched-together"],
                    ["friendReviews", "Friend ratings & reviews (Watched titles only)"],
                    ["activityInteractions", "Reactions & short replies on my circle activity"],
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
                {prefError && (
                  <span className="form-error" style={{ margin: 0 }}>
                    {prefError}
                  </span>
                )}
              </div>
            </form>
          </section>
        </aside>
      </div>

      {/* Create New Circle Modal */}
      {showCreateCircle && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Create new circle">
          <div className="modal-card">
            <div className="row-between">
              <h2 style={{ fontSize: "1.2rem" }}>Create New Private Circle</h2>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowCreateCircle(false)}
                aria-label="Close modal"
              >
                <X size={16} />
              </button>
            </div>
            <p className="muted" style={{ margin: 0, fontSize: "0.85rem" }}>
              Members of this circle are completely isolated from your other circles.
            </p>
            <form onSubmit={handleCreateCircle} className="stack-md">
              <div className="stack-sm" style={{ gap: 6 }}>
                <label htmlFor="new-circle-name" style={{ fontSize: "0.85rem", fontWeight: 600 }}>
                  Circle Name
                </label>
                <input
                  id="new-circle-name"
                  className="input"
                  placeholder="e.g., Family, Work Film Club, Uni Friends"
                  value={newCircleName}
                  maxLength={60}
                  onChange={(e) => setNewCircleName(e.target.value)}
                  required
                />
              </div>

              <div className="stack-sm" style={{ gap: 6 }}>
                <label htmlFor="new-circle-desc" style={{ fontSize: "0.85rem", fontWeight: 600 }}>
                  Description (optional)
                </label>
                <input
                  id="new-circle-desc"
                  className="input"
                  placeholder="What brings this group together?"
                  value={newCircleDesc}
                  maxLength={240}
                  onChange={(e) => setNewCircleDesc(e.target.value)}
                />
              </div>

              <div className="stack-sm" style={{ gap: 6 }}>
                <label htmlFor="new-circle-max" style={{ fontSize: "0.85rem", fontWeight: 600 }}>
                  Maximum Circle Size (2–100)
                </label>
                <input
                  id="new-circle-max"
                  type="number"
                  className="input tabular"
                  min={2}
                  max={100}
                  value={newCircleMax}
                  onChange={(e) => setNewCircleMax(Number(e.target.value))}
                  required
                />
              </div>

              {createCircleError && (
                <p className="form-error" role="alert">
                  {createCircleError}
                </p>
              )}

              <div className="modal-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setShowCreateCircle(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  id="submit-create-circle-btn"
                  className="btn btn-primary"
                  disabled={creatingCircle || !newCircleName.trim()}
                >
                  {creatingCircle ? "Creating..." : "Create Circle"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Join Another Circle Modal */}
      {showJoinCircle && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Join another circle">
          <div className="modal-card">
            <div className="row-between">
              <h2 style={{ fontSize: "1.2rem" }}>Join Another Circle</h2>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowJoinCircle(false)}
                aria-label="Close modal"
              >
                <X size={16} />
              </button>
            </div>
            <p className="muted" style={{ margin: 0, fontSize: "0.85rem" }}>
              Paste an invite link or code from a friend to join their private circle without
              sharing members across your existing circles.
            </p>
            <form onSubmit={handleJoinCircle} className="stack-md">
              <div className="stack-sm" style={{ gap: 6 }}>
                <label htmlFor="join-circle-code" style={{ fontSize: "0.85rem", fontWeight: 600 }}>
                  Invite Code or Link
                </label>
                <input
                  id="join-circle-code"
                  className="input"
                  placeholder="Paste invite code or /join/... link"
                  value={joinCodeInput}
                  onChange={(e) => setJoinCodeInput(e.target.value)}
                  required
                />
              </div>

              {joinCircleError && (
                <p className="form-error" role="alert">
                  {joinCircleError}
                </p>
              )}
              {joinCircleSuccess && (
                <p style={{ margin: 0, fontSize: "0.88rem", color: "var(--emerald)" }}>
                  {joinCircleSuccess}
                </p>
              )}

              <div className="modal-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setShowJoinCircle(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  id="submit-join-circle-btn"
                  className="btn btn-primary"
                  disabled={joiningCircle || !joinCodeInput.trim()}
                >
                  {joiningCircle ? "Joining..." : "Join Circle"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
