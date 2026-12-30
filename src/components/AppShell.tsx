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
  Home,
  KeyRound,
  ListChecks,
  LogOut,
  Moon,
  Search,
  Sun,
  Users,
  WifiOff,
} from "lucide-react";
import { useApp } from "./AppProvider";
import { OnboardingWizard } from "./OnboardingWizard";
import { SearchAutocomplete } from "./SearchAutocomplete";
import { SignInModal } from "./SignInModal";
import { markAllNotificationsRead, markNotificationRead } from "@/lib/firestore-actions";
import { formatRelativeTime, tmdbImageUrl } from "@/lib/tracking";

const DESKTOP_NAV_ITEMS = [
  { href: "/", label: "Home", icon: Home },
  { href: "/discover", label: "Discover", icon: Compass },
  { href: "/library", label: "Library", icon: Bookmark },
  { href: "/tonight", label: "Tonight", icon: Dice5 },
  { href: "/calendar", label: "Calendar", icon: Calendar },
  { href: "/stats", label: "Stats", icon: BarChart3 },
  { href: "/lists", label: "Shared", icon: ListChecks },
  { href: "/circle", label: "Circle", icon: Users },
];

const MOBILE_NAV_ITEMS = [
  { href: "/", label: "Home", icon: Home },
  { href: "/discover", label: "Discover", icon: Compass },
  { href: "/library", label: "Library", icon: Bookmark },
  { href: "/lists", label: "Shared", icon: ListChecks },
  { href: "/circle", label: "Circle", icon: Users },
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
    isOnline,
    openSignInModal,
    signOut,
    signInError,
    isEmbeddedPreview,
    standaloneUrl,
    redeemInviteCode,
  } = useApp();

  const [quickQuery, setQuickQuery] = useState("");
  const [inviteInput, setInviteInput] = useState("");
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [circleMenuOpen, setCircleMenuOpen] = useState(false);
  const bellRef = useRef<HTMLDivElement | null>(null);
  const circleRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setBellOpen(false);
    setCircleMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!bellOpen && !circleMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (bellOpen && bellRef.current && !bellRef.current.contains(e.target as Node)) {
        setBellOpen(false);
      }
      if (circleMenuOpen && circleRef.current && !circleRef.current.contains(e.target as Node)) {
        setCircleMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setBellOpen(false);
        setCircleMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [bellOpen, circleMenuOpen]);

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
                  <span>{item.label}</span>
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
            placeholder="Search movies, series & people..."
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
                    setCircleMenuOpen((o) => !o);
                  }}
                  aria-haspopup="listbox"
                  aria-expanded={circleMenuOpen}
                  aria-label={`Active circle: ${activeCircle.name}. Click to switch circle`}
                  title="Switch active circle"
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
                    aria-label="Select active circle"
                  >
                    <div className="circle-switcher-head">Switch Circle</div>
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
                                {c.memberIds.length === 1 ? "member" : "members"}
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
                        href="/circle"
                        className="section-link"
                        onClick={() => setCircleMenuOpen(false)}
                      >
                        Manage Circles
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
                  onClick={() => setBellOpen((o) => !o)}
                  aria-label="Notifications"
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
                  <div className="notif-popover" role="region" aria-label="Recent notifications">
                    <div className="notif-popover-head">
                      <strong>Notifications</strong>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          className="section-link"
                          style={{ background: "none", border: "none", cursor: "pointer", padding: 0, display: "inline-flex", alignItems: "center", gap: 4 }}
                          onClick={() => void handleMarkAllRead()}
                        >
                          <CheckCheck size={14} /> Mark all read
                        </button>
                      )}
                    </div>

                    {notifications.length === 0 ? (
                      <div className="notif-empty muted">
                        You&apos;re all caught up — no notifications yet.
                      </div>
                    ) : (
                      <div className="notif-popover-list">
                        {notifications.slice(0, 6).map((n) => {
                          const thumb = tmdbImageUrl(n.posterPath, "w185");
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
                                <div className="notif-mini-title">{n.title}</div>
                                <div className="notif-mini-text">{n.body}</div>
                                <div className="notif-mini-time">
                                  {formatRelativeTime(n.createdAt)}
                                </div>
                              </div>
                              {!n.read && <span className="unread-dot" aria-label="Unread" />}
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
                        Open Notification Center
                      </Link>
                      <Link
                        href="/circle#notifications"
                        className="muted"
                        style={{ fontSize: "0.8rem" }}
                        onClick={() => setBellOpen(false)}
                      >
                        Preferences
                      </Link>
                    </div>
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              id="theme-toggle-btn"
              className="icon-btn"
              onClick={toggleTheme}
              title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              aria-label="Toggle color theme"
            >
              {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
            </button>

            {!authLoading && firebaseUser ? (
              <div className="user-pill">
                <Link
                  href="/circle"
                  className="user-avatar-link"
                  title={profile?.displayName || firebaseUser.email || "Account"}
                >
                  {profile?.photoURL || firebaseUser.photoURL ? (
                    <img
                      src={profile?.photoURL || firebaseUser.photoURL || ""}
                      alt={profile?.displayName || "Profile"}
                      className="avatar-img"
                    />
                  ) : (
                    <span className="avatar-fallback">
                      {(profile?.displayName || firebaseUser.email || "U")[0].toUpperCase()}
                    </span>
                  )}
                </Link>
                <button
                  type="button"
                  id="sign-out-btn"
                  className="icon-btn"
                  onClick={() => void signOut()}
                  title="Sign out"
                  aria-label="Sign out"
                >
                  <LogOut size={16} />
                </button>
              </div>
            ) : !authLoading ? (
              <button
                type="button"
                id="header-signin-btn"
                className="btn btn-primary btn-sm"
                onClick={openSignInModal}
              >
                Sign in
              </button>
            ) : null}
          </div>
        </div>
      </header>

      {!isOnline && (
        <div className="offline-banner" role="status" aria-live="polite">
          <WifiOff size={15} />
          <span>
            You&apos;re offline — browsing your cached library and upcoming releases.
          </span>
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
              <h1>Private Circle Invite Required</h1>
              <p className="muted">
                Signed in as <strong>{firebaseUser.email}</strong>. Enter an invite code from your
                circle admin to unlock your watchlist, episode checklists, and shared lists.
              </p>
              <form onSubmit={handleRedeem} className="invite-form">
                <input
                  id="invite-code-input"
                  type="text"
                  placeholder="Paste invite code (e.g. X9k2Lm8pQ1aB)"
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
                  {joining ? "Joining..." : "Join Circle"}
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
                Use a different account
              </button>
            </div>
          </section>
        ) : (
          children
        )}
      </main>

      <footer className="site-footer">
        <div className="footer-inner">
          <span>ReelCircle — Private Movie &amp; Series Tracker</span>
          <span className="muted">
            Film and TV metadata &amp; streaming availability powered by TMDB.
          </span>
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
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <SignInModal />
      <OnboardingWizard />
    </div>
  );
}
