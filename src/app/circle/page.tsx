"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Check,
  Copy,
  Globe,
  KeyRound,
  Plus,
  Shield,
  Trash2,
  Users,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { updateUserPreferences } from "@/lib/firestore-actions";
import { STREAMING_REGIONS } from "@/lib/tracking";
import type { CircleInvite } from "@/lib/types";

export default function CirclePage() {
  const {
    firebaseUser,
    authLoading,
    profile,
    circleMembers,
    signInWithGoogle,
    getIdToken,
  } = useApp();

  const [displayName, setDisplayName] = useState("");
  const [region, setRegion] = useState("GB");
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefSaved, setPrefSaved] = useState(false);

  const [invites, setInvites] = useState<CircleInvite[]>([]);
  const [inviteLabel, setInviteLabel] = useState("");
  const [inviteMaxUses, setInviteMaxUses] = useState(5);
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName);
      setRegion(profile.region || "GB");
    }
  }, [profile]);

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
      await updateUserPreferences(profile.uid, { displayName, region });
      setPrefSaved(true);
    } finally {
      setSavingPrefs(false);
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
        <p>Sign in with Google to view your circle members, streaming region, and invite links.</p>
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
            Everyone in your private circle can see each other&apos;s ratings, public reviews, and
            collaborate on shared watchlists.
          </p>
        </div>
      </div>

      <div className="detail-grid">
        {/* Left: Members & Admin Invite Links */}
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
                            Share URL: {typeof window !== "undefined" ? `${window.location.origin}/join/${inv.code}` : `/join/${inv.code}`}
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

        {/* Right: User Preferences */}
        <aside>
          <section className="surface-card stack-md">
            <h2 style={{ fontSize: "1.15rem", display: "inline-flex", alignItems: "center", gap: 8 }}>
              <Globe size={18} /> Your Preferences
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
                  onChange={(e) => setDisplayName(e.target.value)}
                  required
                />
              </div>

              <div className="stack-sm" style={{ gap: 6 }}>
                <label htmlFor="pref-region" style={{ fontSize: "0.84rem", fontWeight: 600 }}>
                  Default Streaming Region (&ldquo;Where to Watch&rdquo;)
                </label>
                <select
                  id="pref-region"
                  className="select"
                  value={region}
                  onChange={(e) => setRegion(e.target.value)}
                >
                  {STREAMING_REGIONS.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.name} ({r.code})
                    </option>
                  ))}
                </select>
              </div>

              <div className="row-between">
                <button
                  type="submit"
                  id="save-prefs-btn"
                  className="btn btn-primary btn-sm"
                  disabled={savingPrefs}
                >
                  {savingPrefs ? "Saving..." : "Save Preferences"}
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
