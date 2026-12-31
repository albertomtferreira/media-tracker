"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Bell,
  Bookmark,
  Calendar,
  Check,
  CheckCheck,
  ChevronDown,
  Compass,
  Dice5,
  ExternalLink,
  Film,
  Globe,
  Home,
  KeyRound,
  ListChecks,
  LogOut,
  Moon,
  Pencil,
  Settings,
  Sun,
  Users,
  WifiOff,
} from "lucide-react";
import { useApp } from "./AppProvider";
import { OnboardingWizard } from "./OnboardingWizard";
import { SearchAutocomplete } from "./SearchAutocomplete";
import { SignInModal } from "./SignInModal";
import {
  configureAnalyticsTransport,
  flushAnalyticsQueue,
  trackPageView,
} from "@/lib/analytics-client";
import {
  markAllNotificationsRead,
  markNotificationRead,
  updateUserPreferences,
} from "@/lib/firestore-actions";
import { SUPPORTED_LOCALES, type I18nKey } from "@/lib/i18n";
import { localizeNotification } from "@/lib/notification-i18n";
import {
  formatRelativeTime,
  getEffectiveNickname,
  NICKNAME_MAX_LENGTH,
  NICKNAME_MIN_LENGTH,
  tmdbImageUrl,
} from "@/lib/tracking";

const DESKTOP_NAV_ITEMS: { href: string; labelKey: I18nKey; icon: React.ComponentType<{ size?: number }> }[] = [
  { href: "/", labelKey: "nav.home", icon: Home },
  { href: "/discover", labelKey: "nav.discover", icon: Compass },
  { href: "/library", labelKey: "nav.library", icon: Bookmark },
  { href: "/tonight", labelKey: "nav.tonight", icon: Dice5 },
  { href: "/calendar", labelKey: "nav.calendar", icon: Calendar },
  { href: "/stats", labelKey: "nav.stats", icon: BarChart3 },
  { href: "/lists", labelKey: "nav.shared", icon: ListChecks },
  { href: "/circle", labelKey: "nav.circle", icon: Users },
];

const MOBILE_NAV_ITEMS: { href: string; labelKey: I18nKey; icon: React.ComponentType<{ size?: number }> }[] = [
  { href: "/", labelKey: "nav.home", icon: Home },
  { href: "/discover", labelKey: "nav.discover", icon: Compass },
  { href: "/library", labelKey: "nav.library", icon: Bookmark },
  { href: "/lists", labelKey: "nav.shared", icon: ListChecks },
  { href: "/circle", labelKey: "nav.circle", icon: Users },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    firebaseUser,
    authLoading,
    profile,
    needsInvite,
    circles,
    activeCircle,
    setActiveCircleId,
    notifications,
    unreadCount,
    theme,
    toggleTheme,
    locale,
    setLocale,
    t,
    isOnline,
    openSignInModal,
    signOut,
    signInError,
    isEmbeddedPreview,
    standaloneUrl,
    redeemInviteCode,
    getIdToken,
  } = useApp();

  const [quickQuery, setQuickQuery] = useState("");
  const [inviteInput, setInviteInput] = useState("");
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [circleMenuOpen, setCircleMenuOpen] = useState(false);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [editingNickname, setEditingNickname] = useState(false);
  const [nicknameDraft, setNicknameDraft] = useState("");
  const [savingNickname, setSavingNickname] = useState(false);
  const [nicknameErr, setNicknameErr] = useState<string | null>(null);
  const bellRef = useRef<HTMLDivElement | null>(null);
  const circleRef = useRef<HTMLDivElement | null>(null);
  const langRef = useRef<HTMLDivElement | null>(null);
  const userRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setBellOpen(false);
    setCircleMenuOpen(false);
    setLangMenuOpen(false);
    setUserMenuOpen(false);
    setEditingNickname(false);
  }, [pathname]);

  useEffect(() => {
    if (!firebaseUser || !profile) {
      configureAnalyticsTransport(null, null);
      return;
    }
    const primaryProvider = firebaseUser.providerData?.[0]?.providerId || "google.com";
    configureAnalyticsTransport(getIdToken, () => ({
      device:
        typeof window !== "undefined" && window.innerWidth <= 768 ? "mobile" : "desktop",
      theme,
      isPwa:
        typeof window !== "undefined" &&
        (window.matchMedia?.("(display-mode: standalone)").matches ||
          (window.navigator as unknown as { standalone?: boolean }).standalone === true),
      authProvider: primaryProvider,
    }));

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        void flushAnalyticsQueue();
      }
    };
    const onPageHide = () => {
      void flushAnalyticsQueue();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [firebaseUser, profile?.uid, theme, getIdToken]);

  useEffect(() => {
    if (!firebaseUser || !profile || !pathname) return;
    trackPageView(pathname);
  }, [firebaseUser, profile?.uid, pathname]);

  useEffect(() => {
    if (!userMenuOpen) {
      setEditingNickname(false);
      setNicknameErr(null);
    }
  }, [userMenuOpen]);

  useEffect(() => {
    if (!bellOpen && !circleMenuOpen && !langMenuOpen && !userMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (bellOpen && bellRef.current && !bellRef.current.contains(e.target as Node)) {
        setBellOpen(false);
      }
      if (circleMenuOpen && circleRef.current && !circleRef.current.contains(e.target as Node)) {
        setCircleMenuOpen(false);
      }
      if (langMenuOpen && langRef.current && !langRef.current.contains(e.target as Node)) {
        setLangMenuOpen(false);
      }
      if (userMenuOpen && userRef.current && !userRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setBellOpen(false);
        setCircleMenuOpen(false);
        setLangMenuOpen(false);
        setUserMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [bellOpen, circleMenuOpen, langMenuOpen, userMenuOpen]);

  const effectiveNickname = getEffectiveNickname(
    profile || { displayName: firebaseUser?.displayName || firebaseUser?.email?.split("@")[0] },
    firebaseUser?.email || "Account"
  );

  const handleSaveMenuNickname = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const cleaned = nicknameDraft.trim().replace(/\s+/g, " ");
    if (cleaned.length < NICKNAME_MIN_LENGTH || cleaned.length > NICKNAME_MAX_LENGTH) {
      setNicknameErr(t("nickname.tooShort"));
      return;
    }
    setSavingNickname(true);
    setNicknameErr(null);
    try {
      await updateUserPreferences(profile.uid, { nickname: cleaned });
      setEditingNickname(false);
    } catch (err) {
      setNicknameErr(err instanceof Error ? err.message : t("nickname.tooShort"));
    } finally {
      setSavingNickname(false);
    }
  };

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteError(null);
    setJoining(true);
    const res = await redeemInviteCode(inviteInput);
    setJoining(false);
    if (!res.ok) {
      setInviteError(res.error || "Could not redeem invite code.");
    }
  };

  const handleMarkAllRead = async () => {
    const unreadIds = notifications.filter((n) => !n.read).map((n) => n.id);
    if (unreadIds.length > 0) {
      await markAllNotificationsRead(unreadIds);
    }
  };

  const isJoinRoute = pathname.startsWith("/join");

  return (
    <div className="app-frame">
      <header className="topbar">
        <div className="topbar-inner">
          <Link href="/" className="brand" aria-label="ReelCircle Home">
            <span className="brand-mark">
              <Film size={18} strokeWidth={2.2} />
            </span>
            <span className="brand-name">ReelCircle</span>
          </Link>

          <nav className="desktop-nav" aria-label="Main navigation">
            {DESKTOP_NAV_ITEMS.map((item) => {
              const active =
                item.href === "/"
                  ? pathname === "/"
                  : pathname.startsWith(item.href);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`nav-link ${active ? "active" : ""}`}
                >
                  <Icon size={15} />
                  <span>{t(item.labelKey)}</span>
                </Link>
              );
            })}
          </nav>

          <SearchAutocomplete
            id="topbar-search-input"
            className="topbar-search"
            value={quickQuery}
            onChange={setQuickQuery}
            onSubmitQuery={(q) => {
              if (!q) router.push("/discover");
              else router.push(`/discover?q=${encodeURIComponent(q)}`);
            }}
            placeholder={t("nav.searchPlaceholder")}
          />

          <div className="topbar-actions">
            {!authLoading && profile && circles.length > 1 && activeCircle && (
              <div className="circle-switcher-wrap" ref={circleRef}>
                <button
                  type="button"
                  id="header-circle-switcher"
                  className={`circle-switcher ${circleMenuOpen ? "open" : ""}`}
                  onClick={() => {
                    setBellOpen(false);
                    setLangMenuOpen(false);
                    setUserMenuOpen(false);
                    setCircleMenuOpen((o) => !o);
                  }}
                  aria-haspopup="listbox"
                  aria-expanded={circleMenuOpen}
                  aria-label={`${t("header.switchCircle")}: ${activeCircle.name}`}
                  title={t("header.switchCircle")}
                >
                  <Users size={14} className="circle-switcher-icon" />
                  <span className="circle-switcher-label">{activeCircle.name}</span>
                  <ChevronDown
                    size={13}
                    className={`circle-switcher-chevron ${circleMenuOpen ? "open" : ""}`}
                  />
                </button>

                {circleMenuOpen && (
                  <div
                    className="circle-switcher-menu"
                    role="listbox"
                    aria-label={t("header.switchCircle")}
                  >
                    <div className="circle-switcher-head">{t("header.switchCircle")}</div>
                    <div className="circle-switcher-list">
                      {circles.map((c) => {
                        const isSelected = c.id === activeCircle.id;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            className={`circle-switcher-item ${isSelected ? "active" : ""}`}
                            onClick={() => {
                              setActiveCircleId(c.id);
                              setCircleMenuOpen(false);
                            }}
                          >
                            <div className="circle-switcher-item-info">
                              <span className="circle-switcher-item-name">{c.name}</span>
                              <span className="circle-switcher-item-meta tabular">
                                {c.memberIds.length}{" "}
                                {c.memberIds.length === 1
                                  ? t("header.memberSingular")
                                  : t("header.memberPlural")}
                              </span>
                            </div>
                            {isSelected && (
                              <Check size={15} className="circle-switcher-check" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                    <div className="circle-switcher-foot">
                      <Link
                        href="/circle/manage"
                        className="section-link"
                        onClick={() => setCircleMenuOpen(false)}
                      >
                        {t("header.manageCircles")}
                      </Link>
                    </div>
                  </div>
                )}
              </div>
            )}

            {!authLoading && profile && (
              <div className="notif-wrapper" ref={bellRef}>
                <button
                  type="button"
                  id="notif-bell-btn"
                  className="icon-btn notif-bell-btn"
                  onClick={() => {
                    setCircleMenuOpen(false);
                    setLangMenuOpen(false);
                    setUserMenuOpen(false);
                    setBellOpen((o) => !o);
                  }}
                  aria-label={t("header.notifications")}
                  aria-expanded={bellOpen}
                >
                  <Bell size={17} />
                  {unreadCount > 0 && (
                    <span className="notif-badge tabular">
                      {unreadCount > 99 ? "99+" : unreadCount}
                    </span>
                  )}
                </button>

                {bellOpen && (
                  <div className="notif-popover" role="region" aria-label={t("header.notifications")}>
                    <div className="notif-popover-head">
                      <strong>{t("header.notifications")}</strong>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          className="section-link"
                          style={{ background: "none", border: "none", cursor: "pointer", padding: 0, display: "inline-flex", alignItems: "center", gap: 4 }}
                          onClick={() => void handleMarkAllRead()}
                        >
                          <CheckCheck size={14} /> {t("header.markAllRead")}
                        </button>
                      )}
                    </div>

                    {notifications.length === 0 ? (
                      <div className="notif-empty muted">
                        {t("header.noNotifications")}
                      </div>
                    ) : (
                      <div className="notif-popover-list">
                        {notifications.slice(0, 6).map((n) => {
                          const thumb = tmdbImageUrl(n.posterPath, "w185");
                          const localized = localizeNotification(n, t);
                          return (
                            <Link
                              key={n.id}
                              href={n.url || "/notifications"}
                              className={`notif-popover-item ${n.read ? "" : "unread"}`}
                              onClick={() => {
                                if (!n.read) void markNotificationRead(n.id);
                                setBellOpen(false);
                              }}
                            >
                              {thumb ? (
                                <img src={thumb} alt="" className="notif-mini-thumb" />
                              ) : (
                                <span className="notif-mini-icon">
                                  <Bell size={14} />
                                </span>
                              )}
                              <div className="notif-mini-body">
                                <div className="notif-mini-title">{localized.title}</div>
                                <div className="notif-mini-text">{localized.body}</div>
                                <div className="notif-mini-time">
                                  {formatRelativeTime(n.createdAt, locale)}
                                </div>
                              </div>
                              {!n.read && <span className="unread-dot" aria-label={t("notif.unread")} />}
                            </Link>
                          );
                        })}
                      </div>
                    )}

                    <div className="notif-popover-foot">
                      <Link
                        href="/notifications"
                        className="section-link"
                        onClick={() => setBellOpen(false)}
                      >
                        {t("header.openNotifCenter")}
                      </Link>
                      <Link
                        href="/preferences?tab=notifications"
                        className="muted"
                        style={{ fontSize: "0.8rem" }}
                        onClick={() => setBellOpen(false)}
                      >
                        {t("header.preferences")}
                      </Link>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Icon-only Language Switcher */}
            <div className="circle-switcher-wrap" ref={langRef}>
              <button
                type="button"
                id="header-lang-switcher"
                className={`icon-btn lang-switcher-btn ${langMenuOpen ? "open" : ""}`}
                onClick={() => {
                  setBellOpen(false);
                  setCircleMenuOpen(false);
                  setUserMenuOpen(false);
                  setLangMenuOpen((o) => !o);
                }}
                aria-haspopup="listbox"
                aria-expanded={langMenuOpen}
                aria-label={`${t("header.language")}: ${locale}`}
                title={`${t("header.language")} (${locale})`}
              >
                <Globe size={17} />
              </button>

              {langMenuOpen && (
                <div
                  className="circle-switcher-menu lang-switcher-menu"
                  role="listbox"
                  aria-label={t("header.language")}
                >
                  <div className="circle-switcher-head">{t("header.language")}</div>
                  <div className="circle-switcher-list">
                    {SUPPORTED_LOCALES.map((loc) => {
                      const isSelected = loc.code === locale;
                      return (
                        <button
                          key={loc.code}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          className={`circle-switcher-item ${isSelected ? "active" : ""}`}
                          onClick={() => {
                            setLocale(loc.code);
                            setLangMenuOpen(false);
                          }}
                        >
                          <div className="circle-switcher-item-info">
                            <span className="circle-switcher-item-name">{loc.nativeLabel}</span>
                            <span className="circle-switcher-item-meta tabular">{loc.code}</span>
                          </div>
                          {isSelected && (
                            <Check size={15} className="circle-switcher-check" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {!authLoading && firebaseUser ? (
              <div className="circle-switcher-wrap" ref={userRef}>
                <button
                  type="button"
                  id="user-menu-btn"
                  className={`user-avatar-btn ${userMenuOpen ? "open" : ""}`}
                  onClick={() => {
                    setBellOpen(false);
                    setCircleMenuOpen(false);
                    setLangMenuOpen(false);
                    setUserMenuOpen((o) => !o);
                  }}
                  aria-haspopup="menu"
                  aria-expanded={userMenuOpen}
                  aria-label={effectiveNickname}
                  title={effectiveNickname}
                >
                  {profile?.photoURL || firebaseUser.photoURL ? (
                    <img
                      src={profile?.photoURL || firebaseUser.photoURL || ""}
                      alt={effectiveNickname}
                      className="avatar-img"
                    />
                  ) : (
                    <span className="avatar-fallback">
                      {effectiveNickname[0]?.toUpperCase() || "U"}
                    </span>
                  )}
                </button>

                {userMenuOpen && (
                  <div className="circle-switcher-menu user-menu" role="menu">
                    <div className="user-menu-profile">
                      <span className="user-menu-name">{effectiveNickname}</span>
                      {firebaseUser.email && (
                        <span className="user-menu-email">{firebaseUser.email}</span>
                      )}
                    </div>

                    {editingNickname && profile ? (
                      <form onSubmit={handleSaveMenuNickname} className="user-menu-nick-form">
                        <label htmlFor="header-nickname-input" className="user-menu-nick-label">
                          {t("nickname.label")}
                        </label>
                        <input
                          id="header-nickname-input"
                          type="text"
                          className="input"
                          style={{ height: 34, fontSize: "0.86rem" }}
                          value={nicknameDraft}
                          minLength={NICKNAME_MIN_LENGTH}
                          maxLength={NICKNAME_MAX_LENGTH}
                          placeholder={t("nickname.placeholder")}
                          autoFocus
                          onChange={(e) => {
                            setNicknameDraft(e.target.value);
                            setNicknameErr(null);
                          }}
                          required
                        />
                        {nicknameErr && (
                          <span className="form-error" style={{ fontSize: "0.74rem", margin: 0 }}>
                            {nicknameErr}
                          </span>
                        )}
                        <div className="row-wrap" style={{ gap: 6, justifyContent: "flex-end" }}>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            style={{ height: 30, padding: "0 10px" }}
                            onClick={() => {
                              setEditingNickname(false);
                              setNicknameErr(null);
                            }}
                          >
                            {t("common.cancel")}
                          </button>
                          <button
                            type="submit"
                            id="header-save-nickname-btn"
                            className="btn btn-primary btn-sm"
                            style={{ height: 30, padding: "0 10px" }}
                            disabled={savingNickname}
                          >
                            {savingNickname ? t("common.saving") : t("common.save")}
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div className="circle-switcher-list">
                        {profile && (
                          <button
                            type="button"
                            id="user-menu-edit-nickname-btn"
                            role="menuitem"
                            className="circle-switcher-item user-menu-item"
                            onClick={() => {
                              setNicknameDraft(effectiveNickname);
                              setNicknameErr(null);
                              setEditingNickname(true);
                            }}
                          >
                            <Pencil size={15} />
                            <span>{t("nickname.edit")}</span>
                          </button>
                        )}

                        <Link
                          href="/circle/manage"
                          role="menuitem"
                          className="circle-switcher-item user-menu-item"
                          onClick={() => setUserMenuOpen(false)}
                        >
                          <Users size={15} />
                          <span>{t("header.myCircles")}</span>
                        </Link>

                        <Link
                          href="/preferences"
                          role="menuitem"
                          className="circle-switcher-item user-menu-item"
                          onClick={() => setUserMenuOpen(false)}
                        >
                          <Settings size={15} />
                          <span>{t("header.preferences")}</span>
                        </Link>

                        {profile?.role === "admin" && (
                          <Link
                            href="/admin/analytics"
                            id="user-menu-owner-analytics"
                            role="menuitem"
                            className="circle-switcher-item user-menu-item"
                            onClick={() => setUserMenuOpen(false)}
                          >
                            <BarChart3 size={15} style={{ color: "var(--accent)" }} />
                            <span>{t("header.analytics")}</span>
                          </Link>
                        )}

                        <button
                          type="button"
                          id="theme-toggle-btn"
                          role="menuitem"
                          className="circle-switcher-item user-menu-item"
                          onClick={toggleTheme}
                        >
                          {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
                          <span>
                            {theme === "dark" ? t("header.themeLight") : t("header.themeDark")}
                          </span>
                        </button>

                        <div className="user-menu-divider" role="separator" />

                        <button
                          type="button"
                          id="sign-out-btn"
                          role="menuitem"
                          className="circle-switcher-item user-menu-item danger"
                          onClick={() => {
                            setUserMenuOpen(false);
                            void signOut();
                          }}
                        >
                          <LogOut size={15} />
                          <span>{t("header.signOut")}</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : !authLoading ? (
              <>
                <button
                  type="button"
                  id="theme-toggle-btn"
                  className="icon-btn"
                  onClick={toggleTheme}
                  title={theme === "dark" ? t("header.themeLight") : t("header.themeDark")}
                  aria-label="Toggle color theme"
                >
                  {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
                </button>
                <button
                  type="button"
                  id="header-signin-btn"
                  className="btn btn-primary btn-sm"
                  onClick={openSignInModal}
                >
                  {t("header.signIn")}
                </button>
              </>
            ) : null}
          </div>
        </div>
      </header>

      {!isOnline && (
        <div className="offline-banner" role="status" aria-live="polite">
          <WifiOff size={15} />
          <span>{t("header.offlineBanner")}</span>
        </div>
      )}

      {(signInError || (isEmbeddedPreview && !firebaseUser && !authLoading)) && (
        <div className="notice-bar" role="alert">
          <span>
            {signInError ||
              "Viewing inside an embedded preview? Open in a standalone browser tab to sign in."}
          </span>
          {standaloneUrl && (
            <a
              href={standaloneUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="notice-link"
            >
              Open in Browser to Sign In <ExternalLink size={14} />
            </a>
          )}
        </div>
      )}

      <main className="main-content">
        {!authLoading && firebaseUser && needsInvite && !isJoinRoute ? (
          <section className="invite-gate">
            <div className="invite-gate-card">
              <div className="invite-gate-icon">
                <KeyRound size={24} />
              </div>
              <h1>{t("invite.title")}</h1>
              <p className="muted">
                {t("invite.signedInAs")} <strong>{firebaseUser.email}</strong>. {t("invite.description")}
              </p>
              <form onSubmit={handleRedeem} className="invite-form">
                <input
                  id="invite-code-input"
                  type="text"
                  placeholder={t("invite.placeholder")}
                  value={inviteInput}
                  onChange={(e) => setInviteInput(e.target.value)}
                  required
                />
                <button
                  type="submit"
                  id="redeem-invite-btn"
                  className="btn btn-primary"
                  disabled={joining}
                >
                  {joining ? t("invite.joining") : t("invite.joinBtn")}
                </button>
              </form>
              {inviteError && (
                <p className="form-error" role="alert">
                  {inviteError}
                </p>
              )}
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => void signOut()}
              >
                {t("invite.differentAccount")}
              </button>
            </div>
          </section>
        ) : (
          children
        )}
      </main>

      <footer className="site-footer">
        <div className="footer-inner">
          <span>{t("header.footerTagline")}</span>
          <span className="muted">{t("header.footerAttribution")}</span>
        </div>
      </footer>

      <nav className="mobile-nav" aria-label="Mobile navigation">
        {MOBILE_NAV_ITEMS.map((item) => {
          const active =
            item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`mobile-nav-item ${active ? "active" : ""}`}
            >
              <Icon size={20} />
              <span>{t(item.labelKey)}</span>
            </Link>
          );
        })}
      </nav>

      <SignInModal />
      <OnboardingWizard />
    </div>
  );
}
