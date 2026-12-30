"use client";

import React, { useEffect, useState } from "react";
import {
  Activity,
  Check,
  Film,
  Link2,
  Mail,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useApp } from "./AppProvider";
import {
  clearMyCircleActivity,
  updateUserPreferences,
} from "@/lib/firestore-actions";
import {
  MIN_RATING_OPTIONS,
  PREFERRED_LANGUAGES,
  TASTE_GENRES,
} from "@/lib/tracking";
import {
  DEFAULT_ACTIVITY_PRIVACY,
  DEFAULT_MEDIA_PREFS,
  type ActivityPrivacyPrefs,
  type MediaFormatFocus,
  type MediaPreferences,
} from "@/lib/types";

export function TastePreferencesCard() {
  const { profile, openOnboarding } = useApp();

  const [mediaPrefs, setMediaPrefs] = useState<MediaPreferences>(DEFAULT_MEDIA_PREFS);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (profile) {
      setMediaPrefs({
        ...DEFAULT_MEDIA_PREFS,
        ...(profile.mediaPrefs || {}),
      });
    }
  }, [profile]);

  if (!profile) return null;

  const toggleFavGenre = (key: string) => {
    setSaved(false);
    setMediaPrefs((prev) => {
      const exists = prev.favoriteGenres.includes(key);
      return {
        ...prev,
        favoriteGenres: exists
          ? prev.favoriteGenres.filter((g) => g !== key)
          : [...prev.favoriteGenres, key],
        dislikedGenres: prev.dislikedGenres.filter((g) => g !== key),
      };
    });
  };

  const toggleDislikedGenre = (key: string) => {
    setSaved(false);
    setMediaPrefs((prev) => {
      const exists = prev.dislikedGenres.includes(key);
      return {
        ...prev,
        dislikedGenres: exists
          ? prev.dislikedGenres.filter((g) => g !== key)
          : [...prev.dislikedGenres, key],
        favoriteGenres: prev.favoriteGenres.filter((g) => g !== key),
      };
    });
  };

  const toggleLanguage = (code: string) => {
    setSaved(false);
    setMediaPrefs((prev) => ({
      ...prev,
      languages: prev.languages.includes(code)
        ? prev.languages.filter((l) => l !== code)
        : [...prev.languages, code],
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      await updateUserPreferences(profile.uid, {
        mediaPrefs,
        onboardingCompleted: true,
      });
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save taste preferences.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section id="taste" className="surface-card stack-md">
      <div className="row-between" style={{ flexWrap: "wrap", gap: 8 }}>
        <div>
          <h2
            style={{
              fontSize: "1.15rem",
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
            }}
          >
            <Film size={18} /> Movie &amp; Series Preferences
          </h2>
          <p className="muted" style={{ margin: "4px 0 0", fontSize: "0.84rem" }}>
            Powers your <strong>Picked for You</strong> row on Home and the <strong>For You</strong>{" "}
            tab in Discover.
          </p>
        </div>
        <button
          type="button"
          id="run-setup-wizard-btn"
          className="btn btn-secondary btn-sm"
          onClick={openOnboarding}
        >
          <Sparkles size={14} /> Run Setup Wizard
        </button>
      </div>

      <form onSubmit={handleSave} className="stack-md">
        <div className="stack-sm" style={{ gap: 6 }}>
          <div style={{ fontSize: "0.84rem", fontWeight: 600 }}>Format Focus</div>
          <div className="row-wrap" style={{ gap: 6 }}>
            {(
              [
                ["both", "Both Movies & Series"],
                ["movies", "Mostly Movies"],
                ["tv", "Mostly TV Series"],
              ] as [MediaFormatFocus, string][]
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                className={`taste-chip ${mediaPrefs.formatFocus === val ? "active" : ""}`}
                onClick={() => {
                  setSaved(false);
                  setMediaPrefs((prev) => ({ ...prev, formatFocus: val }));
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="stack-sm" style={{ gap: 6 }}>
          <div style={{ fontSize: "0.84rem", fontWeight: 600 }}>
            Favorite Genres ({mediaPrefs.favoriteGenres.length})
          </div>
          <div className="row-wrap" style={{ gap: 6 }}>
            {TASTE_GENRES.map((g) => {
              const active = mediaPrefs.favoriteGenres.includes(g.key);
              return (
                <button
                  key={g.key}
                  type="button"
                  className={`taste-chip ${active ? "active" : ""}`}
                  onClick={() => toggleFavGenre(g.key)}
                >
                  {active && <Check size={12} />} {g.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="stack-sm" style={{ gap: 6 }}>
          <div style={{ fontSize: "0.84rem", fontWeight: 600 }}>
            Hidden / Disliked Genres ({mediaPrefs.dislikedGenres.length})
          </div>
          <div className="row-wrap" style={{ gap: 6 }}>
            {TASTE_GENRES.map((g) => {
              const disliked = mediaPrefs.dislikedGenres.includes(g.key);
              return (
                <button
                  key={g.key}
                  type="button"
                  className={`taste-chip ${disliked ? "disliked" : ""}`}
                  onClick={() => toggleDislikedGenre(g.key)}
                >
                  {g.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="stack-sm" style={{ gap: 6 }}>
          <div style={{ fontSize: "0.84rem", fontWeight: 600 }}>
            Preferred Original Languages (leave empty for any)
          </div>
          <div className="row-wrap" style={{ gap: 6 }}>
            {PREFERRED_LANGUAGES.map((l) => {
              const active = mediaPrefs.languages.includes(l.code);
              return (
                <button
                  key={l.code}
                  type="button"
                  className={`taste-chip ${active ? "active" : ""}`}
                  onClick={() => toggleLanguage(l.code)}
                >
                  {l.name}
                </button>
              );
            })}
          </div>
        </div>

        <div className="stack-sm" style={{ gap: 6, maxWidth: 220 }}>
          <label htmlFor="pref-min-rating" style={{ fontSize: "0.84rem", fontWeight: 600 }}>
            Minimum TMDB Rating
          </label>
          <select
            id="pref-min-rating"
            className="select"
            value={mediaPrefs.minRating}
            onChange={(e) => {
              setSaved(false);
              setMediaPrefs((prev) => ({ ...prev, minRating: Number(e.target.value) }));
            }}
          >
            {MIN_RATING_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="row-between">
          <button
            type="submit"
            id="save-taste-prefs-btn"
            className="btn btn-primary btn-sm"
            disabled={saving}
          >
            {saving ? "Saving..." : "Save Taste Preferences"}
          </button>
          {saved && (
            <span style={{ fontSize: "0.84rem", color: "var(--emerald)" }}>Saved!</span>
          )}
          {error && (
            <span className="form-error" style={{ margin: 0 }}>
              {error}
            </span>
          )}
        </div>
      </form>
    </section>
  );
}

export function ActivityPrivacyCard() {
  const { profile, circles, activeCircle } = useApp();

  const [privacy, setPrivacy] = useState<ActivityPrivacyPrefs>(DEFAULT_ACTIVITY_PRIVACY);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [clearFeedback, setClearFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (profile) {
      setPrivacy({
        ...DEFAULT_ACTIVITY_PRIVACY,
        ...(profile.activityPrivacy || {}),
      });
    }
  }, [profile]);

  useEffect(() => {
    setConfirmClear(false);
    setClearFeedback(null);
  }, [activeCircle?.id]);

  if (!profile) return null;

  const toggleCirclePublish = (circleId: string) => {
    setSaved(false);
    setPrivacy((prev) => {
      const disabled = prev.disabledCircleIds.includes(circleId);
      return {
        ...prev,
        disabledCircleIds: disabled
          ? prev.disabledCircleIds.filter((id) => id !== circleId)
          : [...prev.disabledCircleIds, circleId],
      };
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      await updateUserPreferences(profile.uid, { activityPrivacy: privacy });
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save privacy settings.");
    } finally {
      setSaving(false);
    }
  };

  const handleClearMine = async () => {
    if (!activeCircle) return;
    setClearing(true);
    setClearFeedback(null);
    try {
      const res = await clearMyCircleActivity(activeCircle.id);
      if (res.ok) {
        setConfirmClear(false);
        setClearFeedback(
          res.deletedCount
            ? `Cleared ${res.deletedCount} past activity item${res.deletedCount === 1 ? "" : "s"} in "${activeCircle.name}".`
            : `No past activity items from you in "${activeCircle.name}".`
        );
      } else {
        setClearFeedback(res.error || "Could not clear activity.");
      }
    } finally {
      setClearing(false);
    }
  };

  return (
    <section id="activity-privacy" className="surface-card stack-md">
      <div>
        <h2
          style={{
            fontSize: "1.15rem",
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
          }}
        >
          <Activity size={18} /> Circle Activity Publishing
        </h2>
        <p className="muted" style={{ margin: "4px 0 0", fontSize: "0.84rem" }}>
          Opt in or out of publishing your watch logs to Circle Activity — globally or per circle.
          You can still react and reply to friends even when publishing is paused.
        </p>
      </div>

      <form onSubmit={handleSave} className="stack-md">
        <div className="friend-card">
          <label className="checkbox-row">
            <input
              id="global-activity-publish-toggle"
              type="checkbox"
              checked={privacy.publishByDefault}
              onChange={(e) => {
                setSaved(false);
                setPrivacy((prev) => ({
                  ...prev,
                  publishByDefault: e.target.checked,
                }));
              }}
            />
            <span>
              <strong>Publish my watch activity by default</strong>
              <div className="muted" style={{ fontSize: "0.78rem", marginTop: 2 }}>
                Turn this off to pause publishing across all circles at once.
              </div>
            </span>
          </label>
        </div>

        {circles.length > 0 && (
          <div className="stack-sm" style={{ gap: 6 }}>
            <div style={{ fontSize: "0.84rem", fontWeight: 600 }}>Per-Circle Publishing</div>
            {circles.map((c) => {
              const enabledForCircle =
                privacy.publishByDefault && !privacy.disabledCircleIds.includes(c.id);
              return (
                <label
                  key={c.id}
                  className="checkbox-row"
                  style={{ opacity: privacy.publishByDefault ? 1 : 0.55 }}
                >
                  <input
                    type="checkbox"
                    disabled={!privacy.publishByDefault}
                    checked={enabledForCircle}
                    onChange={() => toggleCirclePublish(c.id)}
                  />
                  <span style={{ fontSize: "0.86rem" }}>
                    Share activity in <strong>{c.name}</strong>
                  </span>
                </label>
              );
            })}
          </div>
        )}

        <div className="row-between">
          <button
            type="submit"
            id="save-activity-privacy-btn"
            className="btn btn-primary btn-sm"
            disabled={saving}
          >
            {saving ? "Saving..." : "Save Activity Privacy"}
          </button>
          {saved && (
            <span style={{ fontSize: "0.84rem", color: "var(--emerald)" }}>Saved!</span>
          )}
          {error && (
            <span className="form-error" style={{ margin: 0 }}>
              {error}
            </span>
          )}
        </div>
      </form>

      {activeCircle && (
        <div
          className="row-between"
          style={{
            paddingTop: 12,
            borderTop: "1px solid var(--border)",
            flexWrap: "wrap",
            gap: 8,
          }}
        >
          <span className="muted" style={{ fontSize: "0.8rem" }}>
            Want a clean slate in <strong>{activeCircle.name}</strong>?
          </span>
          {confirmClear ? (
            <div className="row-wrap" style={{ gap: 6 }}>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                disabled={clearing}
                onClick={() => void handleClearMine()}
              >
                {clearing ? "Clearing..." : "Confirm Clear My Activity"}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={clearing}
                onClick={() => setConfirmClear(false)}
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              id="clear-my-activity-btn"
              className="btn btn-ghost btn-sm"
              onClick={() => setConfirmClear(true)}
            >
              <Trash2 size={13} /> Clear my past activity in {activeCircle.name}
            </button>
          )}
        </div>
      )}

      {clearFeedback && (
        <p style={{ margin: 0, fontSize: "0.84rem", color: "var(--sky)" }}>{clearFeedback}</p>
      )}
    </section>
  );
}

export function ConnectedSignInMethodsCard() {
  const {
    firebaseUser,
    linkedProviders,
    linkGoogleAccount,
    sendEmailLinkForAccountLinking,
  } = useApp();

  const [emailInput, setEmailInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (firebaseUser?.email && !emailInput) {
      setEmailInput(firebaseUser.email);
    }
  }, [firebaseUser?.email]);

  if (!firebaseUser) return null;

  const hasGoogle = linkedProviders.includes("google.com");
  const hasEmail = linkedProviders.includes("password");

  const handleLinkGoogle = async () => {
    setBusy(true);
    setFeedback(null);
    setError(null);
    try {
      const res = await linkGoogleAccount();
      if (res.ok) setFeedback("Google account linked!");
      else setError(res.error || "Could not link Google account.");
    } finally {
      setBusy(false);
    }
  };

  const handleLinkEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    setError(null);
    try {
      const res = await sendEmailLinkForAccountLinking(emailInput);
      if (res.ok) {
        setFeedback(
          `Magic link sent to ${emailInput.trim()}! Click it in your inbox to link passwordless email sign-in to this account.`
        );
      } else {
        setError(res.error || "Could not send linking email.");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="signin-methods" className="surface-card stack-md">
      <div>
        <h2
          style={{
            fontSize: "1.15rem",
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
          }}
        >
          <Link2 size={18} /> Connected Sign-In Methods
        </h2>
        <p className="muted" style={{ margin: "4px 0 0", fontSize: "0.84rem" }}>
          Signed in as <strong>{firebaseUser.email}</strong>. Link both Google and Passwordless
          Email so you can sign in either way on any device.
        </p>
      </div>

      <div className="stack-sm">
        <div className="friend-card row-between">
          <div>
            <div style={{ fontWeight: 600, fontSize: "0.9rem" }}>Google Sign-In</div>
            <div className="muted" style={{ fontSize: "0.78rem" }}>
              One-click Google authentication
            </div>
          </div>
          {hasGoogle ? (
            <span className="status-badge tone-emerald">
              <Check size={12} /> Connected
            </span>
          ) : (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={busy}
              onClick={() => void handleLinkGoogle()}
            >
              Link Google
            </button>
          )}
        </div>

        <div className="friend-card stack-sm">
          <div className="row-between">
            <div>
              <div style={{ fontWeight: 600, fontSize: "0.9rem" }}>
                Passwordless Email Magic Link
              </div>
              <div className="muted" style={{ fontSize: "0.78rem" }}>
                Sign in via one-click email link (no password needed)
              </div>
            </div>
            {hasEmail && (
              <span className="status-badge tone-emerald">
                <Check size={12} /> Connected
              </span>
            )}
          </div>

          {!hasEmail && (
            <form onSubmit={handleLinkEmail} className="row-wrap" style={{ gap: 8 }}>
              <input
                type="email"
                className="input"
                style={{ flex: "1 1 180px" }}
                placeholder="you@example.com"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                required
              />
              <button
                type="submit"
                className="btn btn-secondary btn-sm"
                disabled={busy || !emailInput.trim()}
              >
                <Mail size={14} /> Link Email Sign-In
              </button>
            </form>
          )}
        </div>
      </div>

      {feedback && (
        <p style={{ margin: 0, fontSize: "0.84rem", color: "var(--emerald)" }}>{feedback}</p>
      )}
      {error && (
        <p className="form-error" style={{ margin: 0 }}>
          {error}
        </p>
      )}
    </section>
  );
}
