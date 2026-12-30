"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Bell,
  Bookmark,
  CheckCheck,
  Compass,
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
} from "lucide-react";
import { useApp } from "./AppProvider";
import { markAllNotificationsRead, markNotificationRead } from "@/lib/firestore-actions";
import { formatRelativeTime, tmdbImageUrl } from "@/lib/tracking";

const NAV_ITEMS = [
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
    notifications,
    unreadCount,
    theme,
    toggleTheme,
    signInWithGoogle,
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
  const bellRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setBellOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!bellOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (bellRef.current && !bellRef.current.contains(e.target as Node)) {
        setBellOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, [bellOpen]);

  const handleQuickSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = quickQuery.trim();
    if (!q) {
      router.push("/discover");
      return;
    }
    router.push(`/discover?q=${encodeURIComponent(q)}`);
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
            {NAV_ITEMS.map((item) => {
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
                  <Icon size={16} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <form onSubmit={handleQuickSearch} className="topbar-search" role="search">
            <Search size={15} className="search-icon" />
            <input
              id="topbar-search-input"
              type="search"
              placeholder="Search movies & series..."
              value={quickQuery}
              onChange={(e) => setQuickQuery(e.target.value)}
              aria-label="Search movies and series"
            />
          </form>

          <div className="topbar-actions">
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
                onClick={() => void signInWithGoogle()}
              >
                Sign in with Google
              </button>
            ) : null}
          </div>
        </div>
      </header>

      {(signInError || (isEmbeddedPreview && !firebaseUser && !authLoading)) && (
        <div className="notice-bar" role="alert">
          <span>
            {signInError ||
              "Viewing inside an embedded preview? Open in a standalone browser tab to sign in with Google."}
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
                Use a different Google account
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
        {NAV_ITEMS.map((item) => {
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
    </div>
  );
}
