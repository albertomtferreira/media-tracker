"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  Copy,
  Crown,
  KeyRound,
  Lock,
  LogOut,
  Plus,
  Settings,
  Shield,
  ShieldOff,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import {
  createCircle,
  deleteCircle,
  removeOrLeaveCircle,
  updateCircleMemberRole,
  updateCircleSettings,
} from "@/lib/firestore-actions";
import { getEffectiveNickname } from "@/lib/tracking";
import type { CircleInvite } from "@/lib/types";

export default function ManageCirclesPage() {
  const {
    firebaseUser,
    authLoading,
    profile,
    circles,
    activeCircle,
    isActiveCircleAdmin,
    setActiveCircleId,
    circleMembers,
    openSignInModal,
    redeemInviteCode,
    getIdToken,
    t,
  } = useApp();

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

  const isActiveCircleOwner = Boolean(
    activeCircle && profile && activeCircle.ownerId === profile.uid
  );

  // Support ?action=create or ?action=join shortcuts from /circle hub
  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    const act = sp.get("action");
    if (act === "create") setShowCreateCircle(true);
    else if (act === "join") setShowJoinCircle(true);
  }, []);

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
      setCircleSettingsFeedback(t("common.saved"));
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
    setTimeout(() => setCopiedCode(null), 2000);
  };

  if (!authLoading && !firebaseUser) {
    return (
      <div className="empty-state">
        <Users size={30} className="muted" />
        <h1>{t("manage.title")}</h1>
        <p>{t("manage.subtitle")}</p>
        <button type="button" className="btn btn-primary" onClick={openSignInModal}>
          {t("header.signIn")}
        </button>
      </div>
    );
  }

  const circleAtCapacity = Boolean(
    activeCircle && activeCircle.memberIds.length >= (activeCircle.maxMembers || 15)
  );

  return (
    <div className="stack-md">
      <div className="row-between" style={{ flexWrap: "wrap", gap: 8 }}>
        <Link href="/circle" className="btn btn-ghost btn-sm">
          <ArrowLeft size={15} /> {t("manage.backToHub")}
        </Link>
        <Link href="/preferences" className="btn btn-ghost btn-sm">
          <Settings size={15} /> {t("header.preferences")}
        </Link>
      </div>

      <div className="page-header">
        <div>
          <h1>{t("manage.title")}</h1>
          <p className="page-subtitle">{t("manage.subtitle")}</p>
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
            <UserPlus size={15} /> {t("invite.joinBtn")}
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
            <Plus size={15} /> {t("hub.newCircle")}
          </button>
        </div>
      </div>

      {/* Your Circles Bar */}
      <section className="surface-card stack-sm">
        <div className="row-between">
          <h2 style={{ fontSize: "1.05rem", display: "inline-flex", alignItems: "center", gap: 8 }}>
            <Users size={17} /> {t("manage.title")} ({circles.length})
          </h2>
          <span className="status-badge tone-emerald">
            <Lock size={12} /> Strict Circle Isolation
          </span>
        </div>

        {circles.length === 0 ? (
          <p className="muted" style={{ margin: 0, fontSize: "0.88rem" }}>
            {t("home.noCircleBody")}
          </p>
        ) : (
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

      {activeCircle && (
        <div className="detail-grid">
          {/* Left: Circle Settings & Members Roster */}
          <div className="stack-md">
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
                    <p className="muted" style={{ margin: "3px 0 0", fontSize: "0.86rem" }}>
                      {activeCircle.description}
                    </p>
                  )}
                </div>
                <span
                  className={`status-badge tabular ${
                    circleAtCapacity ? "tone-crimson" : "tone-sky"
                  }`}
                >
                  {activeCircle.memberIds.length} / {activeCircle.maxMembers || 15}{" "}
                  {t("header.memberPlural")}
                </span>
              </div>

              {isActiveCircleAdmin && (
                <form
                  onSubmit={handleSaveCircleSettings}
                  className="stack-sm"
                  style={{
                    paddingTop: 10,
                    borderTop: "1px solid var(--border)",
                  }}
                >
                  <div className="row-wrap" style={{ gap: 10 }}>
                    <div className="stack-sm" style={{ flex: "2 1 180px", gap: 5 }}>
                      <label htmlFor="edit-circle-name" style={{ fontSize: "0.82rem", fontWeight: 600 }}>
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
                    <div className="stack-sm" style={{ flex: "1 1 110px", gap: 5 }}>
                      <label htmlFor="edit-circle-max" style={{ fontSize: "0.82rem", fontWeight: 600 }}>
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
                    <label htmlFor="edit-circle-desc" style={{ fontSize: "0.82rem", fontWeight: 600 }}>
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
                      {savingCircle ? t("common.saving") : t("common.save")}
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
                  <div className="muted" style={{ fontSize: "0.78rem", fontWeight: 700, textTransform: "uppercase" }}>
                    {t("hub.members")} ({circleMembers.length})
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
                          {t("common.cancel")}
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
                            <img src={member.photoURL} alt={memberName} className="avatar-img" />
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
                              Region: {member.region || "GB"}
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
                                  {busy ? "..." : "Confirm Remove"}
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  disabled={busy}
                                  onClick={() => setConfirmRemoveUid(null)}
                                >
                                  {t("common.cancel")}
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  disabled={busy}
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
                                  title={`Remove ${memberName}`}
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
                    Deleting a circle removes its shared lists and revokes invite links. Personal
                    libraries are kept.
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
                        {deletingCircle ? "..." : `${t("common.delete")} "${activeCircle.name}"`}
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={deletingCircle}
                        onClick={() => setConfirmDeleteCircle(false)}
                      >
                        {t("common.cancel")}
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
          </div>

          {/* Right: Invite Links */}
          <aside className="stack-md">
            {isActiveCircleAdmin ? (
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
                    <KeyRound size={18} /> Invite Links · {activeCircle.name}
                  </h2>
                  <p className="muted" style={{ margin: "4px 0 0", fontSize: "0.85rem" }}>
                    Share a private link to bring friends or family into{" "}
                    <strong>{activeCircle.name}</strong> only.
                    {circleAtCapacity && (
                      <>
                        {" "}
                        <strong style={{ color: "var(--crimson)" }}>
                          Circle is full ({activeCircle.memberIds.length}/{activeCircle.maxMembers}).
                        </strong>
                      </>
                    )}
                  </p>
                </div>

                <form onSubmit={handleCreateInvite} className="stack-sm">
                  <input
                    id="invite-label-input"
                    className="input"
                    placeholder={`Label (e.g., ${activeCircle.name} Invite)`}
                    value={inviteLabel}
                    maxLength={80}
                    onChange={(e) => setInviteLabel(e.target.value)}
                  />
                  <div className="row-wrap" style={{ gap: 8 }}>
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
                      <Plus size={15} /> {creatingInvite ? "..." : "Create Invite Link"}
                    </button>
                  </div>
                </form>

                {invites.length === 0 ? (
                  <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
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
                                <code>{inv.code}</code> · {inv.usedCount}/{inv.maxUses}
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
                                        <Copy size={14} /> Copy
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
                              style={{ fontSize: "0.75rem", wordBreak: "break-all" }}
                            >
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
            ) : (
              <section className="surface-card stack-sm">
                <h2 style={{ fontSize: "1.05rem" }}>{activeCircle.name}</h2>
                <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                  Only circle admins can edit circle settings or generate new invite links.
                </p>
              </section>
            )}
          </aside>
        </div>
      )}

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
                aria-label={t("common.close")}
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
                  {t("common.cancel")}
                </button>
                <button
                  type="submit"
                  id="submit-create-circle-btn"
                  className="btn btn-primary"
                  disabled={creatingCircle || !newCircleName.trim()}
                >
                  {creatingCircle ? "..." : t("common.create")}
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
              <h2 style={{ fontSize: "1.2rem" }}>{t("invite.joinBtn")}</h2>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowJoinCircle(false)}
                aria-label={t("common.close")}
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
                  placeholder={t("invite.placeholder")}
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
                  {t("common.cancel")}
                </button>
                <button
                  type="submit"
                  id="submit-join-circle-btn"
                  className="btn btn-primary"
                  disabled={joiningCircle || !joinCodeInput.trim()}
                >
                  {joiningCircle ? t("invite.joining") : t("invite.joinBtn")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
