"use client";

import React, { useEffect, useState } from "react";
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Bell,
  Check,
  Film,
  Globe,
  Sparkles,
  Tv,
  User,
  X,
} from "lucide-react";
import { useApp } from "./AppProvider";
import { updateUserPreferences } from "@/lib/firestore-actions";
import { SUPPORTED_LOCALES } from "@/lib/i18n";
import { isPushSupported, subscribeCurrentDevice } from "@/lib/push-client";
import {
  getEffectiveNickname,
  MIN_RATING_OPTIONS,
  NICKNAME_MAX_LENGTH,
  NICKNAME_MIN_LENGTH,
  PREFERRED_LANGUAGES,
  STREAMING_REGIONS,
  TASTE_GENRES,
  tmdbImageUrl,
} from "@/lib/tracking";
import {
  DEFAULT_ACTIVITY_PRIVACY,
  DEFAULT_MEDIA_PREFS,
  DEFAULT_NOTIFICATION_PREFS,
  type ActivityPrivacyPrefs,
  type MediaFormatFocus,
  type MediaPreferences,
  type NotificationPrefs,
  type TmdbProvider,
} from "@/lib/types";

export function OnboardingWizard() {
  const { profile, onboardingOpen, closeOnboarding, locale, setLocale, t } = useApp();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [nickname, setNickname] = useState("");
  const [region, setRegion] = useState("GB");
  const [selectedServices, setSelectedServices] = useState<number[]>([]);
  const [regionProviders, setRegionProviders] = useState<TmdbProvider[]>([]);
  const [loadingProviders, setLoadingProviders] = useState(false);

  const [mediaPrefs, setMediaPrefs] = useState<MediaPreferences>(DEFAULT_MEDIA_PREFS);
  const [activityPrivacy, setActivityPrivacy] = useState<ActivityPrivacyPrefs>(
    DEFAULT_ACTIVITY_PRIVACY
  );
  const [notifPrefs, setNotifPrefs] = useState<NotificationPrefs>(DEFAULT_NOTIFICATION_PREFS);

  const [saving, setSaving] = useState(false);
  const [pushMsg, setPushMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!onboardingOpen || !profile) return;
    setStep(1);
    setNickname(getEffectiveNickname(profile, ""));
    setRegion(profile.region || "GB");
    setSelectedServices(profile.streamingServiceIds || []);
    setMediaPrefs({ ...DEFAULT_MEDIA_PREFS, ...(profile.mediaPrefs || {}) });
    setActivityPrivacy({
      ...DEFAULT_ACTIVITY_PRIVACY,
      ...(profile.activityPrivacy || {}),
    });
    setNotifPrefs({
      ...DEFAULT_NOTIFICATION_PREFS,
      ...(profile.notificationPrefs || {}),
    });
    setPushMsg(null);
    setErrorMsg(null);
  }, [onboardingOpen, profile?.uid]);

  useEffect(() => {
    if (!onboardingOpen) return;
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
  }, [onboardingOpen, region, locale]);

  if (!onboardingOpen || !profile) {
    return null;
  }

  const toggleService = (id: number) => {
    setSelectedServices((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleFavGenre = (key: string) => {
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
    setMediaPrefs((prev) => ({
      ...prev,
      languages: prev.languages.includes(code)
        ? prev.languages.filter((l) => l !== code)
        : [...prev.languages, code],
    }));
  };

  const handleSkip = async () => {
    setSaving(true);
    try {
      await updateUserPreferences(profile.uid, { onboardingDismissed: true });
      closeOnboarding();
    } catch {
      closeOnboarding();
    } finally {
      setSaving(false);
    }
  };

  const handleFinish = async () => {
    const cleanedNick = nickname.trim().replace(/\s+/g, " ");
    if (
      cleanedNick.length > 0 &&
      (cleanedNick.length < NICKNAME_MIN_LENGTH || cleanedNick.length > NICKNAME_MAX_LENGTH)
    ) {
      setErrorMsg(t("nickname.tooShort"));
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      await updateUserPreferences(profile.uid, {
        ...(cleanedNick.length >= NICKNAME_MIN_LENGTH ? { nickname: cleanedNick } : {}),
        region,
        language: locale,
        streamingServiceIds: selectedServices,
        mediaPrefs,
        activityPrivacy,
        notificationPrefs: notifPrefs,
        onboardingCompleted: true,
        onboardingDismissed: true,
      });
      closeOnboarding();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not save setup.");
    } finally {
      setSaving(false);
    }
  };

  const handleEnablePush = async () => {
    setPushMsg(null);
    const res = await subscribeCurrentDevice(profile.uid);
    setPushMsg(
      res.ok
        ? "Push alerts enabled on this device!"
        : res.error || "Could not enable push alerts."
    );
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t("home.personalizeTitle")}
    >
      <div className="modal-card onboarding-modal">
        <div className="row-between">
          <div>
            <div className="onboarding-step-label">
              <Sparkles size={13} /> {t("onboarding.stepOf", { step })}
            </div>
            <h2 style={{ fontSize: "1.28rem", marginTop: 2 }}>
              {step === 1
                ? t("onboarding.step1Title")
                : step === 2
                ? t("onboarding.step2Title")
                : t("onboarding.step3Title")}
            </h2>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={() => void handleSkip()}
            aria-label={t("common.skip")}
            title={t("common.skip")}
          >
            <X size={16} />
          </button>
        </div>

        <div className="onboarding-progress" aria-hidden="true">
          <div className="onboarding-progress-bar" style={{ width: `${(step / 3) * 100}%` }} />
        </div>

        {step === 1 && (
          <div className="stack-md">
            <p className="muted" style={{ margin: 0, fontSize: "0.88rem" }}>
              {t("onboarding.step1Sub")}
            </p>

            <div className="stack-sm" style={{ gap: 6 }}>
              <label
                htmlFor="onboarding-nickname"
                style={{ fontSize: "0.84rem", fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 6 }}
              >
                <User size={14} /> {t("nickname.label")}
              </label>
              <input
                id="onboarding-nickname"
                type="text"
                className="input"
                value={nickname}
                maxLength={NICKNAME_MAX_LENGTH}
                placeholder={t("nickname.placeholder")}
                onChange={(e) => {
                  setNickname(e.target.value);
                  setErrorMsg(null);
                }}
              />
              <span className="muted" style={{ fontSize: "0.76rem" }}>
                {t("nickname.hint")}
              </span>
            </div>

            <div className="stack-sm" style={{ gap: 6 }}>
              <div
                style={{ fontSize: "0.84rem", fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 6 }}
              >
                <Globe size={14} /> {t("circle.languageTitle")}
              </div>
              <div className="row-wrap" style={{ gap: 8 }}>
                {SUPPORTED_LOCALES.map((loc) => (
                  <button
                    key={loc.code}
                    type="button"
                    className={`taste-chip ${locale === loc.code ? "active" : ""}`}
                    onClick={() => setLocale(loc.code)}
                  >
                    {locale === loc.code && <Check size={12} />} {loc.nativeLabel}
                  </button>
                ))}
              </div>
            </div>

            <div className="stack-sm" style={{ gap: 6 }}>
              <label
                htmlFor="onboarding-region"
                style={{ fontSize: "0.84rem", fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 6 }}
              >
                <Globe size={14} /> {t("circle.regionTitle")}
              </label>
              <select
                id="onboarding-region"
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

            <div className="stack-sm" style={{ gap: 8 }}>
              <div
                style={{
                  fontSize: "0.84rem",
                  fontWeight: 600,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <Tv size={14} /> Your Streaming Subscriptions ({selectedServices.length} selected)
              </div>
              {loadingProviders ? (
                <div className="skeleton" style={{ height: 140 }} />
              ) : (
                <div className="service-picker-grid">
                  {regionProviders.slice(0, 20).map((p) => {
                    const active = selectedServices.includes(p.providerId);
                    return (
                      <button
                        key={p.providerId}
                        type="button"
                        className={`service-tile ${active ? "active" : ""}`}
                        onClick={() => toggleService(p.providerId)}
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
          </div>
        )}

        {step === 2 && (
          <div className="stack-md">
            <p className="muted" style={{ margin: 0, fontSize: "0.88rem" }}>
              Pick your favorite genres, format, and languages to power your{" "}
              <strong>Picked for You</strong> recommendations on Home and Discover.
            </p>

            <div className="stack-sm" style={{ gap: 6 }}>
              <div style={{ fontSize: "0.84rem", fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 6 }}>
                <Film size={14} /> Format Focus
              </div>
              <div className="row-wrap" style={{ gap: 8 }}>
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
                    onClick={() => setMediaPrefs((prev) => ({ ...prev, formatFocus: val }))}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="stack-sm" style={{ gap: 6 }}>
              <div style={{ fontSize: "0.84rem", fontWeight: 600 }}>
                Favorite Genres ({mediaPrefs.favoriteGenres.length} picked)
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
                Hidden / Not For Me (optional)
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

            <div className="row-wrap" style={{ gap: 14, alignItems: "flex-start" }}>
              <div className="stack-sm" style={{ gap: 6, flex: "1 1 220px" }}>
                <div style={{ fontSize: "0.84rem", fontWeight: 600 }}>
                  Preferred Languages (leave empty for any)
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

              <div className="stack-sm" style={{ gap: 6, width: 160 }}>
                <label htmlFor="onboarding-min-rating" style={{ fontSize: "0.84rem", fontWeight: 600 }}>
                  Minimum Rating
                </label>
                <select
                  id="onboarding-min-rating"
                  className="select"
                  value={mediaPrefs.minRating}
                  onChange={(e) =>
                    setMediaPrefs((prev) => ({ ...prev, minRating: Number(e.target.value) }))
                  }
                >
                  {MIN_RATING_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="stack-md">
            <p className="muted" style={{ margin: 0, fontSize: "0.88rem" }}>
              Control whether your watch logs appear in your circles&apos; activity feeds and choose
              which alerts you want to receive.
            </p>

            <div className="friend-card stack-sm">
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={activityPrivacy.publishByDefault}
                  onChange={(e) =>
                    setActivityPrivacy((prev) => ({
                      ...prev,
                      publishByDefault: e.target.checked,
                    }))
                  }
                />
                <span>
                  <strong style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <Activity size={14} /> Share my watch activity to circles
                  </strong>
                  <div className="muted" style={{ fontSize: "0.78rem", marginTop: 2 }}>
                    You can also pause publishing for individual circles anytime in Circle Settings.
                  </div>
                </span>
              </label>
            </div>

            <div className="stack-sm" style={{ gap: 8 }}>
              <div style={{ fontSize: "0.84rem", fontWeight: 600 }}>Alert Categories</div>
              {(
                [
                  ["episodes", "New episodes aired for shows I'm watching"],
                  ["premieres", "Day-before season premieres & movie releases"],
                  ["streaming", "Watchlist titles landing on my streaming services"],
                  ["followedPeople", "New releases from followed cast & directors"],
                  ["sharedLists", "Shared watchlist updates"],
                  ["friendReviews", "Friend ratings & reviews (watched titles only)"],
                  ["activityInteractions", "Reactions & short replies on my circle activity"],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={notifPrefs[key] ?? true}
                    onChange={() =>
                      setNotifPrefs((prev) => ({ ...prev, [key]: !(prev[key] ?? true) }))
                    }
                  />
                  <span style={{ fontSize: "0.85rem" }}>{label}</span>
                </label>
              ))}
            </div>

            {isPushSupported() && (
              <div className="row-wrap">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void handleEnablePush()}
                >
                  <Bell size={14} /> Enable Push Alerts on This Device
                </button>
                {pushMsg && (
                  <span style={{ fontSize: "0.82rem", color: "var(--emerald)" }}>{pushMsg}</span>
                )}
              </div>
            )}
          </div>
        )}

        {errorMsg && (
          <p className="form-error" role="alert">
            {errorMsg}
          </p>
        )}

        <div className="modal-actions" style={{ justifyContent: "space-between", paddingTop: 6 }}>
          <div>
            {step > 1 ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
              >
                <ArrowLeft size={14} /> {t("common.back")}
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={saving}
                onClick={() => void handleSkip()}
              >
                {t("common.skip")}
              </button>
            )}
          </div>

          <div className="row-wrap">
            {step < 3 ? (
              <button
                type="button"
                id="onboarding-next-btn"
                className="btn btn-primary btn-sm"
                onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
              >
                {t("common.next")} <ArrowRight size={14} />
              </button>
            ) : (
              <button
                type="button"
                id="onboarding-finish-btn"
                className="btn btn-primary btn-sm"
                disabled={saving}
                onClick={() => void handleFinish()}
              >
                <Check size={14} /> {saving ? t("onboarding.saving") : t("onboarding.finish")}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
