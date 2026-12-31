"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowUpDown,
  BarChart3,
  Bell,
  CheckCircle2,
  Clock,
  Download,
  EyeOff,
  Film,
  Globe,
  Layers,
  Lock,
  Monitor,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Star,
  TrendingUp,
  Tv,
  UserCheck,
  Users,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useApp } from "@/components/AppProvider";
import {
  getLocalizedDepartment,
  getLocalizedGenreName,
  getLocalizedStatusLabel,
  type I18nKey,
} from "@/lib/i18n";
import { formatRelativeTime, tmdbImageUrl } from "@/lib/tracking";
import type {
  AnalyticsRange,
  NotificationCategory,
  OwnerAnalyticsPayload,
} from "@/lib/types";

type AdminTab = "growth" | "traffic" | "content" | "social" | "audience" | "system";
type UserSortKey = "lastSeenAt" | "trackedEntries" | "watchedCount" | "episodesLogged" | "name";

const CHART_PALETTE = [
  "#e5a93c",
  "#34c77b",
  "#4aa8e8",
  "#e05d5d",
  "#a78bfa",
  "#f472b6",
  "#2dd4bf",
  "#fb923c",
];

const PROVIDER_NAMES: Record<number, string> = {
  8: "Netflix",
  9: "Prime Video",
  119: "Prime Video",
  337: "Disney+",
  350: "Apple TV+",
  2: "Apple TV",
  1899: "Max",
  384: "HBO Max",
  531: "Paramount+",
  1773: "SkyShowtime",
  283: "Crunchyroll",
  38: "BBC iPlayer",
  103: "All 4",
  39: "NOW",
  15: "Hulu",
  386: "Peacock",
  538: "Plex",
  11: "MUBI",
  35: "Rakuten TV",
  29: "Sky Go",
};

const ROUTE_LABELS: Record<string, string> = {
  home: "/",
  circle: "/circle",
  circle_manage: "/circle/manage",
  discover: "/discover",
  library: "/library",
  title: "/title/[id]",
  person: "/person/[id]",
  tonight: "/tonight",
  calendar: "/calendar",
  stats: "/stats",
  lists: "/lists",
  list_detail: "/lists/[id]",
  notifications: "/notifications",
  preferences: "/preferences",
  join: "/join/[code]",
  admin_analytics: "/admin/analytics",
  other: "Other",
};

const FEATURE_LABELS: Record<string, string> = {
  entry_save: "Save / Update Title",
  hover_quick_mark: "Hover Quick-Mark",
  circle_post: "Circle Post",
  circle_recommend: "Circle Recommend",
  spoiler_post: "Spoiler Post",
  reaction: "Feed Reaction",
  comment: "Feed Reply",
  poll_create: "Create Poll",
  poll_vote: "Poll Vote",
  shared_list_create: "Create Shared List",
  shared_list_add: "Add to Shared List",
  watched_together: "Watched Together",
  person_follow: "Follow Talent",
  taste_filter: "Taste Filter",
  watch_tonight_spin: "Watch Tonight Spin",
  push_enable: "Enable Push",
};

function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function toCsv(headers: string[], rows: (string | number | boolean | null | undefined)[][]): string {
  const escape = (val: string | number | boolean | null | undefined) => {
    const s = val === null || val === undefined ? "" : String(val);
    if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  return [headers.map(escape).join(","), ...rows.map((r) => r.map(escape).join(","))].join("\n");
}

function shortDateLabel(isoDate: string): string {
  return isoDate.slice(5); // MM-DD
}

export default function OwnerAnalyticsPage() {
  const {
    firebaseUser,
    authLoading,
    profile,
    openSignInModal,
    getIdToken,
    locale,
    t,
  } = useApp();

  const [tab, setTab] = useState<AdminTab>("growth");
  const [range, setRange] = useState<AnalyticsRange>("30d");
  const [excludeOwner, setExcludeOwner] = useState(false);
  const [data, setData] = useState<OwnerAnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);

  // Users roster filters
  const [userSearch, setUserSearch] = useState("");
  const [userSort, setUserSort] = useState<UserSortKey>("lastSeenAt");
  const [userSortAsc, setUserSortAsc] = useState(false);

  const loadAnalytics = useCallback(async () => {
    if (!firebaseUser || !profile) {
      setLoading(false);
      return;
    }
    if (profile.role !== "admin") {
      setForbidden(true);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    setForbidden(false);
    try {
      const token = await getIdToken();
      if (!token) return;
      const params = new URLSearchParams({
        range,
        excludeOwner: excludeOwner ? "1" : "0",
      });
      const res = await fetch(`/api/admin/analytics?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 403) {
        setForbidden(true);
        setData(null);
        return;
      }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load analytics");
      setData(json as OwnerAnalyticsPayload);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load analytics");
    } finally {
      setLoading(false);
    }
  }, [firebaseUser, profile, range, excludeOwner, getIdToken]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  // Localize & merge cross-locale genre names
  const localizedGenres = useMemo(() => {
    if (!data?.content.topGenres) return [];
    const merged = new Map<string, number>();
    for (const g of data.content.topGenres) {
      const name = getLocalizedGenreName(locale, g.name);
      merged.set(name, (merged.get(name) || 0) + g.count);
    }
    return Array.from(merged.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);
  }, [data?.content.topGenres, locale]);

  // Sorted & filtered users roster
  const filteredUsers = useMemo(() => {
    if (!data?.system.users) return [];
    const q = userSearch.trim().toLowerCase();
    const list = q
      ? data.system.users.filter(
          (u) =>
            u.name.toLowerCase().includes(q) ||
            u.locale.toLowerCase().includes(q) ||
            u.region.toLowerCase().includes(q) ||
            u.role.toLowerCase().includes(q)
        )
      : [...data.system.users];

    list.sort((a, b) => {
      let cmp = 0;
      if (userSort === "name") cmp = a.name.localeCompare(b.name);
      else if (userSort === "trackedEntries") cmp = a.trackedEntries - b.trackedEntries;
      else if (userSort === "watchedCount") cmp = a.watchedCount - b.watchedCount;
      else if (userSort === "episodesLogged") cmp = a.episodesLogged - b.episodesLogged;
      else cmp = (a.lastSeenAt || a.createdAt).localeCompare(b.lastSeenAt || b.createdAt);
      return userSortAsc ? cmp : -cmp;
    });
    return list;
  }, [data?.system.users, userSearch, userSort, userSortAsc]);

  const handleSortUsers = (key: UserSortKey) => {
    if (userSort === key) setUserSortAsc((v) => !v);
    else {
      setUserSort(key);
      setUserSortAsc(key === "name");
    }
  };

  const handleExportJson = () => {
    if (!data) return;
    const stamp = new Date().toISOString().slice(0, 10);
    downloadFile(
      `reelcircle-analytics-${range}-${stamp}.json`,
      JSON.stringify(data, null, 2),
      "application/json"
    );
  };

  const handleExportCsv = () => {
    if (!data) return;
    const stamp = new Date().toISOString().slice(0, 10);
    if (tab === "system") {
      const csv = toCsv(
        [
          "UID",
          "Name",
          "Role",
          "Circles",
          "Tracked",
          "Watched",
          "Episodes",
          "Rated",
          "FollowedPeople",
          "PushEnabled",
          "PushDevices",
          "OnboardingDone",
          "Locale",
          "Region",
          "Device",
          "PWA",
          "Theme",
          "AuthProvider",
          "CreatedAt",
          "LastSeenAt",
        ],
        filteredUsers.map((u) => [
          u.uid,
          u.name,
          u.role,
          u.circlesCount,
          u.trackedEntries,
          u.watchedCount,
          u.episodesLogged,
          u.ratedCount,
          u.followedPeople,
          u.pushEnabled,
          u.pushDevices,
          u.onboardingCompleted,
          u.locale,
          u.region,
          u.device,
          u.isPwa,
          u.theme,
          u.authProvider,
          u.createdAt,
          u.lastSeenAt,
        ])
      );
      downloadFile(`reelcircle-users-${stamp}.csv`, csv, "text/csv;charset=utf-8");
      return;
    }
    if (tab === "social") {
      const csv = toCsv(
        [
          "CircleID",
          "Name",
          "Members",
          "MaxMembers",
          "CapacityPct",
          "Activity",
          "Posts",
          "SpoilerPosts",
          "Reactions",
          "Comments",
          "Polls",
          "Votes",
          "SharedLists",
          "LastActivityAt",
        ],
        data.social.circles.map((c) => [
          c.id,
          c.name,
          c.memberCount,
          c.maxMembers,
          c.capacityPct,
          c.activityCount,
          c.postsCount,
          c.spoilerPostsCount,
          c.reactionsCount,
          c.commentsCount,
          c.pollsCount,
          c.votesCount,
          c.sharedListsCount,
          c.lastActivityAt,
        ])
      );
      downloadFile(`reelcircle-circles-${stamp}.csv`, csv, "text/csv;charset=utf-8");
      return;
    }
    if (tab === "content") {
      const csv = toCsv(
        ["TMDB_ID", "MediaType", "Title", "Trackers", "Watched", "AvgRating"],
        data.content.topTitles.map((item) => [
          item.tmdbId,
          item.mediaType,
          item.title,
          item.trackerCount,
          item.watchedCount,
          item.avgRating,
        ])
      );
      downloadFile(`reelcircle-top-titles-${stamp}.csv`, csv, "text/csv;charset=utf-8");
      return;
    }
    // Default: daily series CSV
    const csv = toCsv(
      ["Date", "ActiveUsers", "PageViews", "Signups", "Searches", "ApiErrors"],
      data.growth.dailySeries.map((d) => [
        d.date,
        d.activeUsers,
        d.pageViews,
        d.signups,
        d.searches,
        d.apiErrors,
      ])
    );
    downloadFile(`reelcircle-daily-${range}-${stamp}.csv`, csv, "text/csv;charset=utf-8");
  };

  if (!authLoading && !firebaseUser) {
    return (
      <div className="empty-state">
        <Lock size={32} className="muted" />
        <h1>{t("admin.accessDeniedTitle")}</h1>
        <p>{t("admin.accessDeniedBody")}</p>
        <button type="button" className="btn btn-primary" onClick={openSignInModal}>
          {t("header.signIn")}
        </button>
      </div>
    );
  }

  if (forbidden || (!authLoading && profile && profile.role !== "admin")) {
    return (
      <div className="empty-state">
        <ShieldAlert size={34} style={{ color: "var(--crimson)" }} />
        <h1>{t("admin.accessDeniedTitle")}</h1>
        <p>{t("admin.accessDeniedBody")}</p>
        <Link href="/" className="btn btn-secondary">
          {t("admin.backHome")}
        </Link>
      </div>
    );
  }

  const tooltipStyle = {
    backgroundColor: "var(--bg-elevated)",
    border: "1px solid var(--border-strong)",
    borderRadius: 10,
    color: "var(--ink)",
    fontSize: "0.82rem",
  };

  return (
    <div className="stack-md">
      {/* Header & Top Action Bar */}
      <div className="page-header" style={{ marginBottom: 4 }}>
        <div>
          <h1 style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
            <BarChart3 size={25} style={{ color: "var(--accent)" }} /> {t("admin.title")}
          </h1>
          <p className="page-subtitle">{t("admin.subtitle")}</p>
        </div>

        <div className="row-wrap" style={{ gap: 8 }}>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={loading}
            onClick={() => void loadAnalytics()}
          >
            <RefreshCw size={14} className={loading ? "spin" : ""} /> {t("admin.refresh")}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={!data}
            onClick={handleExportCsv}
          >
            <Download size={14} /> {t("admin.exportCsv")}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={!data}
            onClick={handleExportJson}
          >
            <Download size={14} /> {t("admin.exportJson")}
          </button>
        </div>
      </div>

      {/* Controls Bar: Time Range + Hide Owner Traffic + Privacy Note */}
      <div className="surface-card admin-controls-bar">
        <div className="row-wrap" style={{ gap: 12 }}>
          <div className="pill-group" role="group" aria-label={t("stats.timeRange")}>
            {(
              [
                ["7d", t("admin.range7d")],
                ["30d", t("admin.range30d")],
                ["90d", t("admin.range90d")],
                ["all", t("admin.rangeAll")],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`pill-btn ${range === key ? "active" : ""}`}
                onClick={() => setRange(key)}
              >
                {label}
              </button>
            ))}
          </div>

          <label className="checkbox-row" style={{ fontSize: "0.84rem", fontWeight: 500 }}>
            <input
              id="admin-exclude-owner-toggle"
              type="checkbox"
              checked={excludeOwner}
              onChange={(e) => setExcludeOwner(e.target.checked)}
            />
            <EyeOff size={14} /> {t("admin.excludeOwner")}
          </label>
        </div>

        <div className="muted" style={{ fontSize: "0.76rem", display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <Lock size={12} /> {t("admin.privacyNote")}
          {data && (
            <span className="tabular">
              · {t("admin.updatedAt")} {formatRelativeTime(data.generatedAt, locale)}
            </span>
          )}
        </div>
      </div>

      {/* 6 Dashboard Section Tabs */}
      <div className="pill-group" role="tablist" aria-label={t("admin.title")}>
        {(
          [
            ["growth", t("admin.tabGrowth"), TrendingUp],
            ["traffic", t("admin.tabTraffic"), Activity],
            ["content", t("admin.tabContent"), Film],
            ["social", t("admin.tabSocial"), Users],
            ["audience", t("admin.tabAudience"), Globe],
            ["system", t("admin.tabSystem"), Server],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={`pill-btn ${tab === key ? "active" : ""}`}
            onClick={() => setTab(key)}
          >
            <Icon size={14} /> {label}
          </button>
        ))}
      </div>

      {error && (
        <div className="alert-banner" role="alert">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="stack-md">
          <div className="admin-kpi-grid">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="skeleton" style={{ height: 102 }} />
            ))}
          </div>
          <div className="skeleton" style={{ height: 280 }} />
        </div>
      ) : data ? (
        <>
          {/* ===================== TAB 1: GROWTH & RETENTION ===================== */}
          {tab === "growth" && (
            <div className="stack-md">
              <div className="admin-kpi-grid">
                <div className="surface-card stats-kpi-card">
                  <div className="stats-kpi-icon"><Users size={18} /></div>
                  <div className="stats-kpi-value tabular">{data.growth.totalUsers}</div>
                  <div className="muted" style={{ fontSize: "0.78rem" }}>
                    {t("admin.kpiTotalUsers")} (+{data.growth.newUsersInRange} {t("admin.kpiNewUsers")})
                  </div>
                </div>

                <div className="surface-card stats-kpi-card">
                  <div className="stats-kpi-icon"><Activity size={18} /></div>
                  <div className="stats-kpi-value tabular">{data.growth.dau}</div>
                  <div className="muted" style={{ fontSize: "0.78rem" }}>
                    {t("admin.kpiDau")}
                  </div>
                </div>

                <div className="surface-card stats-kpi-card">
                  <div className="stats-kpi-icon"><TrendingUp size={18} /></div>
                  <div className="stats-kpi-value tabular">
                    {data.growth.wau} / {data.growth.mau}
                  </div>
                  <div className="muted" style={{ fontSize: "0.78rem" }}>
                    {t("admin.kpiWau")} · {t("admin.kpiMau")}
                  </div>
                </div>

                <div className="surface-card stats-kpi-card">
                  <div className="stats-kpi-icon"><Sparkles size={18} /></div>
                  <div className="stats-kpi-value tabular">{data.growth.stickinessPct}%</div>
                  <div className="muted" style={{ fontSize: "0.78rem" }}>
                    {t("admin.kpiStickiness")}
                  </div>
                </div>

                <div className="surface-card stats-kpi-card">
                  <div className="stats-kpi-icon"><CheckCircle2 size={18} /></div>
                  <div className="stats-kpi-value tabular">{data.growth.onboardingRatePct}%</div>
                  <div className="muted" style={{ fontSize: "0.78rem" }}>
                    {t("admin.kpiOnboarding")} ({data.growth.onboardingCompletedCount}/{data.growth.totalUsers})
                  </div>
                </div>

                <div className="surface-card stats-kpi-card">
                  <div className="stats-kpi-icon"><UserCheck size={18} /></div>
                  <div className="stats-kpi-value tabular">{data.growth.invitesRedeemed}</div>
                  <div className="muted" style={{ fontSize: "0.78rem" }}>
                    {t("admin.kpiInvites")} ({data.growth.invitesCreated} {t("admin.created")} · {data.growth.inviteConversionPct}%)
                  </div>
                </div>
              </div>

              <section className="surface-card stack-md">
                <h2 style={{ fontSize: "1.08rem" }}>{t("admin.chartActiveSignups")}</h2>
                <div className="admin-chart-box">
                  <ResponsiveContainer width="100%" height={270}>
                    <AreaChart data={data.growth.dailySeries}>
                      <defs>
                        <linearGradient id="gradPv" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#e5a93c" stopOpacity={0.35} />
                          <stop offset="95%" stopColor="#e5a93c" stopOpacity={0.02} />
                        </linearGradient>
                        <linearGradient id="gradDau" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#34c77b" stopOpacity={0.4} />
                          <stop offset="95%" stopColor="#34c77b" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                      <XAxis
                        dataKey="date"
                        tickFormatter={shortDateLabel}
                        stroke="var(--ink-muted)"
                        fontSize={11}
                      />
                      <YAxis stroke="var(--ink-muted)" fontSize={11} allowDecimals={false} />
                      <Tooltip contentStyle={tooltipStyle} />
                      <Legend />
                      <Area
                        type="monotone"
                        dataKey="pageViews"
                        name={t("admin.pageViewsLabel")}
                        stroke="#e5a93c"
                        strokeWidth={2}
                        fill="url(#gradPv)"
                      />
                      <Area
                        type="monotone"
                        dataKey="activeUsers"
                        name={t("admin.activeUsersLabel")}
                        stroke="#34c77b"
                        strokeWidth={2}
                        fill="url(#gradDau)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </section>

              <div className="admin-two-col">
                <section className="surface-card stack-md">
                  <h2 style={{ fontSize: "1.08rem" }}>{t("admin.chartSignups")}</h2>
                  <div className="admin-chart-box">
                    <ResponsiveContainer width="100%" height={230}>
                      <BarChart data={data.growth.dailySeries}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                        <XAxis
                          dataKey="date"
                          tickFormatter={shortDateLabel}
                          stroke="var(--ink-muted)"
                          fontSize={11}
                        />
                        <YAxis stroke="var(--ink-muted)" fontSize={11} allowDecimals={false} />
                        <Tooltip contentStyle={tooltipStyle} />
                        <Legend />
                        <Bar
                          dataKey="signups"
                          name={t("admin.signupsLabel")}
                          fill="#4aa8e8"
                          radius={[4, 4, 0, 0]}
                        />
                        <Bar
                          dataKey="searches"
                          name={t("admin.searchesLabel")}
                          fill="#a78bfa"
                          radius={[4, 4, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </section>

                <section className="surface-card stack-md">
                  <h2 style={{ fontSize: "1.08rem" }}>{t("admin.chartInviteFunnel")}</h2>
                  <div className="stack-md">
                    {[
                      {
                        label: `${t("admin.created")} (${t("admin.kpiInvites")})`,
                        value: data.growth.invitesCreated,
                        pct: 100,
                      },
                      {
                        label: `${t("admin.redeemed")} (${data.growth.inviteConversionPct}%)`,
                        value: data.growth.invitesRedeemed,
                        pct:
                          data.growth.invitesCreated > 0
                            ? Math.min(
                                100,
                                Math.round(
                                  (data.growth.invitesRedeemed /
                                    Math.max(1, data.growth.invitesCreated)) *
                                    100
                                )
                              )
                            : 0,
                      },
                      {
                        label: t("admin.kpiTotalUsers"),
                        value: data.growth.totalUsers,
                        pct: 100,
                      },
                      {
                        label: `${t("admin.kpiOnboarding")} (${data.growth.onboardingRatePct}%)`,
                        value: data.growth.onboardingCompletedCount,
                        pct: data.growth.onboardingRatePct,
                      },
                    ].map((step) => (
                      <div key={step.label} className="stats-bar-row">
                        <div className="row-between" style={{ fontSize: "0.85rem" }}>
                          <span style={{ fontWeight: 600 }}>{step.label}</span>
                          <span className="muted tabular">{step.value}</span>
                        </div>
                        <div className="capacity-track">
                          <div className="capacity-fill" style={{ width: `${step.pct}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            </div>
          )}

          {/* ===================== TAB 2: TRAFFIC & FEATURES ===================== */}
          {tab === "traffic" && (
            <div className="stack-md">
              <div className="admin-kpi-grid">
                <div className="surface-card stats-kpi-card">
                  <div className="stats-kpi-icon"><Activity size={18} /></div>
                  <div className="stats-kpi-value tabular">{data.traffic.totalPageViews}</div>
                  <div className="muted" style={{ fontSize: "0.78rem" }}>
                    {t("admin.kpiPageViews")}
                  </div>
                </div>
                <div className="surface-card stats-kpi-card">
                  <div className="stats-kpi-icon"><Search size={18} /></div>
                  <div className="stats-kpi-value tabular">{data.traffic.totalSearches}</div>
                  <div className="muted" style={{ fontSize: "0.78rem" }}>
                    {t("admin.kpiSearches")}
                  </div>
                </div>
                <div className="surface-card stats-kpi-card">
                  <div className="stats-kpi-icon"><Sparkles size={18} /></div>
                  <div className="stats-kpi-value tabular">{data.traffic.totalFeatureEvents}</div>
                  <div className="muted" style={{ fontSize: "0.78rem" }}>
                    {t("admin.kpiFeatureEvents")}
                  </div>
                </div>
              </div>

              <div className="admin-two-col">
                <section className="surface-card stack-md">
                  <h2 style={{ fontSize: "1.08rem" }}>{t("admin.chartTopRoutes")}</h2>
                  {data.traffic.topRoutes.length === 0 ? (
                    <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                      {t("admin.noDataYet")}
                    </p>
                  ) : (
                    <div className="admin-chart-box">
                      <ResponsiveContainer width="100%" height={Math.max(220, data.traffic.topRoutes.length * 32)}>
                        <BarChart
                          layout="vertical"
                          data={data.traffic.topRoutes.map((r) => ({
                            ...r,
                            label: ROUTE_LABELS[r.route] || r.route,
                          }))}
                          margin={{ left: 20, right: 16 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                          <XAxis type="number" stroke="var(--ink-muted)" fontSize={11} allowDecimals={false} />
                          <YAxis
                            type="category"
                            dataKey="label"
                            stroke="var(--ink-secondary)"
                            fontSize={11}
                            width={105}
                          />
                          <Tooltip contentStyle={tooltipStyle} />
                          <Bar
                            dataKey="views"
                            name={t("admin.pageViewsLabel")}
                            fill="#e5a93c"
                            radius={[0, 4, 4, 0]}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </section>

                <section className="surface-card stack-md">
                  <h2 style={{ fontSize: "1.08rem" }}>{t("admin.chartFeatureAdoption")}</h2>
                  {data.traffic.featureAdoption.length === 0 ? (
                    <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                      {t("admin.noDataYet")}
                    </p>
                  ) : (
                    <div className="admin-chart-box">
                      <ResponsiveContainer width="100%" height={Math.max(220, data.traffic.featureAdoption.length * 32)}>
                        <BarChart
                          layout="vertical"
                          data={data.traffic.featureAdoption.map((f) => ({
                            ...f,
                            label: FEATURE_LABELS[f.feature] || f.feature,
                          }))}
                          margin={{ left: 20, right: 16 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                          <XAxis type="number" stroke="var(--ink-muted)" fontSize={11} allowDecimals={false} />
                          <YAxis
                            type="category"
                            dataKey="label"
                            stroke="var(--ink-secondary)"
                            fontSize={11}
                            width={130}
                          />
                          <Tooltip contentStyle={tooltipStyle} />
                          <Bar
                            dataKey="count"
                            name={t("admin.colCount")}
                            fill="#34c77b"
                            radius={[0, 4, 4, 0]}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </section>
              </div>

              <section className="surface-card stack-md">
                <h2 style={{ fontSize: "1.08rem" }}>{t("admin.chartTopSearches")}</h2>
                {data.traffic.topSearches.length === 0 ? (
                  <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                    {t("admin.noDataYet")}
                  </p>
                ) : (
                  <div className="admin-table-wrap">
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>{t("admin.colQuery")}</th>
                          <th style={{ textAlign: "right" }}>{t("admin.colCount")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.traffic.topSearches.map((s) => (
                          <tr key={s.query}>
                            <td style={{ fontWeight: 600 }}>{s.query}</td>
                            <td className="tabular" style={{ textAlign: "right" }}>
                              {s.count}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* ===================== TAB 3: CONTENT & LIBRARY ===================== */}
          {tab === "content" && (
            <div className="stack-md">
              <div className="admin-kpi-grid">
                <div className="surface-card stats-kpi-card">
                  <div className="stats-kpi-icon"><Film size={18} /></div>
                  <div className="stats-kpi-value tabular">{data.content.totalEntries}</div>
                  <div className="muted" style={{ fontSize: "0.78rem" }}>
                    {data.content.moviesCount} {t("admin.movies")} · {data.content.seriesCount} {t("admin.series")}
                  </div>
                </div>
                <div className="surface-card stats-kpi-card">
                  <div className="stats-kpi-icon"><Clock size={18} /></div>
                  <div className="stats-kpi-value tabular">{data.content.totalWatchHours}h</div>
                  <div className="muted" style={{ fontSize: "0.78rem" }}>
                    {t("admin.kpiWatchHours")}
                  </div>
                </div>
                <div className="surface-card stats-kpi-card">
                  <div className="stats-kpi-icon"><Tv size={18} /></div>
                  <div className="stats-kpi-value tabular">{data.content.totalEpisodesLogged}</div>
                  <div className="muted" style={{ fontSize: "0.78rem" }}>
                    {t("admin.kpiEpisodes")}
                  </div>
                </div>
                <div className="surface-card stats-kpi-card">
                  <div className="stats-kpi-icon"><Star size={18} /></div>
                  <div className="stats-kpi-value tabular">
                    {data.content.avgGlobalRating !== null ? `${data.content.avgGlobalRating}/10` : "—"}
                  </div>
                  <div className="muted" style={{ fontSize: "0.78rem" }}>
                    {t("admin.kpiAvgRating")} ({data.content.totalRated})
                  </div>
                </div>
              </div>

              <div className="admin-two-col">
                <section className="surface-card stack-md">
                  <h2 style={{ fontSize: "1.08rem" }}>{t("admin.chartStatusSplit")}</h2>
                  <div className="admin-chart-box">
                    <ResponsiveContainer width="100%" height={240}>
                      <PieChart>
                        <Pie
                          data={data.content.statusBreakdown
                            .filter((s) => s.count > 0)
                            .map((s) => ({
                              name: getLocalizedStatusLabel(locale, s.status),
                              value: s.count,
                            }))}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={52}
                          outerRadius={84}
                          paddingAngle={3}
                        >
                          {data.content.statusBreakdown.map((s, idx) => (
                            <Cell key={s.status} fill={CHART_PALETTE[idx % CHART_PALETTE.length]} />
                          ))}
                        </Pie>
                        <Tooltip contentStyle={tooltipStyle} />
                        <Legend />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </section>

                <section className="surface-card stack-md">
                  <h2 style={{ fontSize: "1.08rem" }}>{t("admin.chartRatingDist")}</h2>
                  <div className="admin-chart-box">
                    <ResponsiveContainer width="100%" height={240}>
                      <BarChart data={data.content.ratingHistogram}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                        <XAxis dataKey="bucket" stroke="var(--ink-muted)" fontSize={11} />
                        <YAxis stroke="var(--ink-muted)" fontSize={11} allowDecimals={false} />
                        <Tooltip contentStyle={tooltipStyle} />
                        <Bar
                          dataKey="count"
                          name={t("admin.colCount")}
                          fill="#e5a93c"
                          radius={[4, 4, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </section>
              </div>

              <section className="surface-card stack-md">
                <h2 style={{ fontSize: "1.08rem" }}>{t("admin.chartTopGenres")}</h2>
                <div className="admin-chart-box">
                  <ResponsiveContainer width="100%" height={260}>
                    <BarChart data={localizedGenres} layout="vertical" margin={{ left: 20, right: 16 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                      <XAxis type="number" stroke="var(--ink-muted)" fontSize={11} allowDecimals={false} />
                      <YAxis
                        type="category"
                        dataKey="name"
                        stroke="var(--ink-secondary)"
                        fontSize={11}
                        width={130}
                      />
                      <Tooltip contentStyle={tooltipStyle} />
                      <Bar dataKey="count" name={t("admin.colCount")} fill="#4aa8e8" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>

              <div className="admin-two-col">
                <section className="surface-card stack-md">
                  <h2 style={{ fontSize: "1.08rem" }}>{t("admin.chartTopTitles")}</h2>
                  <div className="admin-table-wrap">
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>{t("admin.colTitle")}</th>
                          <th style={{ textAlign: "right" }}>{t("admin.colTrackers")}</th>
                          <th style={{ textAlign: "right" }}>{t("admin.colWatched")}</th>
                          <th style={{ textAlign: "right" }}>{t("admin.colAvgRating")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.content.topTitles.map((item) => (
                          <tr key={`${item.mediaType}_${item.tmdbId}`}>
                            <td>
                              <Link
                                href={`/title/${item.mediaType}/${item.tmdbId}`}
                                className="admin-title-cell"
                              >
                                {item.posterPath ? (
                                  <img
                                    src={tmdbImageUrl(item.posterPath, "w185") || ""}
                                    alt=""
                                    className="hub-tagged-thumb"
                                  />
                                ) : (
                                  <Film size={15} />
                                )}
                                <span>{item.title}</span>
                              </Link>
                            </td>
                            <td className="tabular" style={{ textAlign: "right" }}>
                              {item.trackerCount}
                            </td>
                            <td className="tabular" style={{ textAlign: "right" }}>
                              {item.watchedCount}
                            </td>
                            <td className="tabular" style={{ textAlign: "right" }}>
                              {item.avgRating !== null ? `★ ${item.avgRating}` : "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>

                <section className="surface-card stack-md">
                  <h2 style={{ fontSize: "1.08rem" }}>{t("admin.chartTopPeople")}</h2>
                  {data.content.topFollowedPeople.length === 0 ? (
                    <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                      {t("admin.noDataYet")}
                    </p>
                  ) : (
                    <div className="stack-sm">
                      {data.content.topFollowedPeople.map((p) => (
                        <Link
                          key={p.personId}
                          href={`/person/${p.personId}`}
                          className="friend-card row-between"
                        >
                          <div className="friend-identity">
                            {p.profilePath ? (
                              <img
                                src={tmdbImageUrl(p.profilePath, "w185") || ""}
                                alt={p.name}
                                className="avatar-img avatar-sm"
                              />
                            ) : (
                              <span className="avatar-fallback avatar-sm">
                                {p.name[0]?.toUpperCase() || "P"}
                              </span>
                            )}
                            <div>
                              <div style={{ fontWeight: 600, fontSize: "0.88rem" }}>{p.name}</div>
                              <div className="muted" style={{ fontSize: "0.74rem" }}>
                                {getLocalizedDepartment(locale, p.department)}
                              </div>
                            </div>
                          </div>
                          <span className="status-badge tone-amber tabular">
                            {p.followers}
                          </span>
                        </Link>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </div>
          )}

          {/* ===================== TAB 4: SOCIAL & CIRCLES ===================== */}
          {tab === "social" && (
            <div className="stack-md">
              <div className="admin-kpi-grid">
                <div className="surface-card stats-kpi-card">
                  <div className="stats-kpi-icon"><Users size={18} /></div>
                  <div className="stats-kpi-value tabular">{data.social.totalCircles}</div>
                  <div className="muted" style={{ fontSize: "0.78rem" }}>
                    {t("admin.kpiCircles")} (avg {data.social.avgMembersPerCircle} · {data.social.avgCapacityPct}%)
                  </div>
                </div>
                <div className="surface-card stats-kpi-card">
                  <div className="stats-kpi-icon"><Activity size={18} /></div>
                  <div className="stats-kpi-value tabular">{data.social.totalActivityEvents}</div>
                  <div className="muted" style={{ fontSize: "0.78rem" }}>
                    {t("admin.kpiActivity")} ({data.social.spoilerPostsCount} {t("admin.spoilerPosts")})
                  </div>
                </div>
                <div className="surface-card stats-kpi-card">
                  <div className="stats-kpi-icon"><Sparkles size={18} /></div>
                  <div className="stats-kpi-value tabular">
                    {data.social.totalReactions} / {data.social.totalComments}
                  </div>
                  <div className="muted" style={{ fontSize: "0.78rem" }}>
                    {t("admin.kpiReactions")}
                  </div>
                </div>
                <div className="surface-card stats-kpi-card">
                  <div className="stats-kpi-icon"><Layers size={18} /></div>
                  <div className="stats-kpi-value tabular">
                    {data.social.totalPolls} / {data.social.totalSharedLists}
                  </div>
                  <div className="muted" style={{ fontSize: "0.78rem" }}>
                    {t("admin.kpiPollsLists")} ({data.social.totalPollVotes} votes · {data.social.totalSharedListItems} items)
                  </div>
                </div>
              </div>

              <section className="surface-card stack-md">
                <h2 style={{ fontSize: "1.08rem" }}>{t("admin.chartActivitySplit")}</h2>
                <div className="admin-chart-box">
                  <ResponsiveContainer width="100%" height={240}>
                    <BarChart data={data.social.activityByAction}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                      <XAxis dataKey="action" stroke="var(--ink-muted)" fontSize={11} />
                      <YAxis stroke="var(--ink-muted)" fontSize={11} allowDecimals={false} />
                      <Tooltip contentStyle={tooltipStyle} />
                      <Bar dataKey="count" name={t("admin.colCount")} fill="#34c77b" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>

              <section className="surface-card stack-md">
                <h2 style={{ fontSize: "1.08rem" }}>{t("admin.chartCircleHealth")}</h2>
                <div className="admin-table-wrap">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>{t("admin.colCircle")}</th>
                        <th>{t("admin.colMembers")}</th>
                        <th style={{ textAlign: "right" }}>{t("admin.colActivity")}</th>
                        <th style={{ textAlign: "right" }}>{t("admin.colPosts")}</th>
                        <th style={{ textAlign: "right" }}>{t("admin.colEngagement")}</th>
                        <th style={{ textAlign: "right" }}>{t("admin.colPolls")}</th>
                        <th style={{ textAlign: "right" }}>{t("admin.colLists")}</th>
                        <th style={{ textAlign: "right" }}>{t("admin.colLastSeen")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.social.circles.map((c) => (
                        <tr key={c.id}>
                          <td style={{ fontWeight: 600 }}>{c.name}</td>
                          <td className="tabular">
                            {c.memberCount}/{c.maxMembers} ({c.capacityPct}%)
                          </td>
                          <td className="tabular" style={{ textAlign: "right" }}>
                            {c.activityCount}
                          </td>
                          <td className="tabular" style={{ textAlign: "right" }}>
                            {c.postsCount} ({c.spoilerPostsCount})
                          </td>
                          <td className="tabular" style={{ textAlign: "right" }}>
                            {c.reactionsCount} / {c.commentsCount}
                          </td>
                          <td className="tabular" style={{ textAlign: "right" }}>
                            {c.pollsCount} ({c.votesCount})
                          </td>
                          <td className="tabular" style={{ textAlign: "right" }}>
                            {c.sharedListsCount}
                          </td>
                          <td className="muted" style={{ textAlign: "right", fontSize: "0.78rem" }}>
                            {c.lastActivityAt ? formatRelativeTime(c.lastActivityAt, locale) : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* ===================== TAB 5: AUDIENCE & ALERTS ===================== */}
          {tab === "audience" && (
            <div className="stack-md">
              <div className="admin-kpi-grid">
                <div className="surface-card stats-kpi-card">
                  <div className="stats-kpi-icon"><Bell size={18} /></div>
                  <div className="stats-kpi-value tabular">{data.audience.pushOptInPct}%</div>
                  <div className="muted" style={{ fontSize: "0.78rem" }}>
                    {t("admin.kpiPushOptIn")} ({data.audience.pushOptInUsers} · {data.audience.totalPushDevices} {t("admin.devices")})
                  </div>
                </div>
                <div className="surface-card stats-kpi-card">
                  <div className="stats-kpi-icon"><Smartphone size={18} /></div>
                  <div className="stats-kpi-value tabular">{data.audience.pwaRatePct}%</div>
                  <div className="muted" style={{ fontSize: "0.78rem" }}>
                    {t("admin.kpiPwa")} ({data.audience.pwaInstalledCount})
                  </div>
                </div>
                <div className="surface-card stats-kpi-card">
                  <div className="stats-kpi-icon"><CheckCircle2 size={18} /></div>
                  <div className="stats-kpi-value tabular">
                    {data.audience.notificationReadRatePct}%
                  </div>
                  <div className="muted" style={{ fontSize: "0.78rem" }}>
                    {t("admin.kpiNotifRead")} ({data.audience.totalNotifications - data.audience.unreadNotifications} {t("admin.read")} / {data.audience.unreadNotifications} {t("admin.unread")})
                  </div>
                </div>
              </div>

              <div className="admin-two-col">
                <section className="surface-card stack-md">
                  <h2 style={{ fontSize: "1.08rem" }}>{t("admin.chartLocales")}</h2>
                  <div className="admin-chart-box">
                    <ResponsiveContainer width="100%" height={230}>
                      <PieChart>
                        <Pie
                          data={data.audience.locales.map((l) => ({
                            name: l.name,
                            value: l.count,
                          }))}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={50}
                          outerRadius={82}
                          paddingAngle={3}
                        >
                          {data.audience.locales.map((l, idx) => (
                            <Cell key={l.name} fill={CHART_PALETTE[idx % CHART_PALETTE.length]} />
                          ))}
                        </Pie>
                        <Tooltip contentStyle={tooltipStyle} />
                        <Legend />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </section>

                <section className="surface-card stack-md">
                  <h2 style={{ fontSize: "1.08rem" }}>{t("admin.chartRegions")}</h2>
                  <div className="admin-chart-box">
                    <ResponsiveContainer width="100%" height={230}>
                      <BarChart data={data.audience.regions}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                        <XAxis dataKey="name" stroke="var(--ink-muted)" fontSize={11} />
                        <YAxis stroke="var(--ink-muted)" fontSize={11} allowDecimals={false} />
                        <Tooltip contentStyle={tooltipStyle} />
                        <Bar dataKey="count" name={t("admin.colCount")} fill="#4aa8e8" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </section>
              </div>

              <div className="admin-two-col">
                <section className="surface-card stack-md">
                  <h2 style={{ fontSize: "1.08rem" }}>{t("admin.chartStreaming")}</h2>
                  {data.audience.streamingServices.length === 0 ? (
                    <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                      {t("admin.noDataYet")}
                    </p>
                  ) : (
                    <div className="admin-chart-box">
                      <ResponsiveContainer width="100%" height={230}>
                        <BarChart
                          layout="vertical"
                          data={data.audience.streamingServices.map((s) => ({
                            name: PROVIDER_NAMES[s.id] || `Provider #${s.id}`,
                            count: s.count,
                          }))}
                          margin={{ left: 16, right: 16 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                          <XAxis type="number" stroke="var(--ink-muted)" fontSize={11} allowDecimals={false} />
                          <YAxis type="category" dataKey="name" stroke="var(--ink-secondary)" fontSize={11} width={110} />
                          <Tooltip contentStyle={tooltipStyle} />
                          <Bar dataKey="count" name={t("admin.colCount")} fill="#e5a93c" radius={[0, 4, 4, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </section>

                <section className="surface-card stack-md">
                  <h2 style={{ fontSize: "1.08rem" }}>{t("admin.chartTech")}</h2>
                  <div className="stack-md">
                    <div>
                      <div className="muted" style={{ fontSize: "0.75rem", fontWeight: 700, marginBottom: 6 }}>
                        DEVICES
                      </div>
                      <div className="row-wrap">
                        {data.audience.devices.map((d) => (
                          <span key={d.name} className="status-badge tone-sky tabular">
                            {d.name === "mobile" ? <Smartphone size={11} /> : <Monitor size={11} />}{" "}
                            {d.name}: {d.count}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div>
                      <div className="muted" style={{ fontSize: "0.75rem", fontWeight: 700, marginBottom: 6 }}>
                        THEME
                      </div>
                      <div className="row-wrap">
                        {data.audience.themes.map((th) => (
                          <span key={th.name} className="status-badge tone-amber tabular">
                            {th.name}: {th.count}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div>
                      <div className="muted" style={{ fontSize: "0.75rem", fontWeight: 700, marginBottom: 6 }}>
                        AUTH PROVIDERS
                      </div>
                      <div className="row-wrap">
                        {data.audience.authProviders.map((ap) => (
                          <span key={ap.name} className="status-badge tone-emerald tabular">
                            {ap.name}: {ap.count}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                </section>
              </div>

              <section className="surface-card stack-md">
                <h2 style={{ fontSize: "1.08rem" }}>{t("admin.chartNotifCategories")}</h2>
                {data.audience.notificationsByCategory.length === 0 ? (
                  <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                    {t("admin.noDataYet")}
                  </p>
                ) : (
                  <div className="admin-chart-box">
                    <ResponsiveContainer width="100%" height={240}>
                      <BarChart
                        data={data.audience.notificationsByCategory.map((c) => ({
                          name: t(`notif.cat.${c.category as NotificationCategory}` as I18nKey),
                          read: c.read,
                          unread: c.total - c.read,
                        }))}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                        <XAxis dataKey="name" stroke="var(--ink-muted)" fontSize={11} />
                        <YAxis stroke="var(--ink-muted)" fontSize={11} allowDecimals={false} />
                        <Tooltip contentStyle={tooltipStyle} />
                        <Legend />
                        <Bar dataKey="read" stackId="a" name={t("admin.read")} fill="#34c77b" />
                        <Bar
                          dataKey="unread"
                          stackId="a"
                          name={t("admin.unread")}
                          fill="#e5a93c"
                          radius={[4, 4, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* ===================== TAB 6: USERS ROSTER & SYSTEM HEALTH ===================== */}
          {tab === "system" && (
            <div className="stack-md">
              {/* Users Activity Roster */}
              <section className="surface-card stack-md">
                <div className="row-between" style={{ gap: 10 }}>
                  <h2 style={{ fontSize: "1.08rem" }}>
                    {t("admin.chartUsersRoster")} ({filteredUsers.length})
                  </h2>
                  <div style={{ position: "relative", minWidth: 220, flex: "0 1 280px" }}>
                    <Search
                      size={14}
                      style={{
                        position: "absolute",
                        left: 10,
                        top: "50%",
                        transform: "translateY(-50%)",
                        color: "var(--ink-muted)",
                      }}
                    />
                    <input
                      type="search"
                      className="input"
                      style={{ width: "100%", height: 34, paddingLeft: 32, fontSize: "0.84rem" }}
                      placeholder={t("admin.searchUsers")}
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                    />
                  </div>
                </div>

                <div className="admin-table-wrap">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>
                          <button type="button" className="admin-sort-btn" onClick={() => handleSortUsers("name")}>
                            {t("admin.colUser")} <ArrowUpDown size={12} />
                          </button>
                        </th>
                        <th>{t("admin.colRole")}</th>
                        <th style={{ textAlign: "right" }}>{t("admin.colCircles")}</th>
                        <th style={{ textAlign: "right" }}>
                          <button
                            type="button"
                            className="admin-sort-btn"
                            onClick={() => handleSortUsers("trackedEntries")}
                          >
                            {t("admin.colTracked")} <ArrowUpDown size={12} />
                          </button>
                        </th>
                        <th style={{ textAlign: "right" }}>
                          <button
                            type="button"
                            className="admin-sort-btn"
                            onClick={() => handleSortUsers("watchedCount")}
                          >
                            {t("admin.colWatched")} <ArrowUpDown size={12} />
                          </button>
                        </th>
                        <th style={{ textAlign: "right" }}>
                          <button
                            type="button"
                            className="admin-sort-btn"
                            onClick={() => handleSortUsers("episodesLogged")}
                          >
                            {t("admin.colEpisodes")} <ArrowUpDown size={12} />
                          </button>
                        </th>
                        <th>{t("admin.colPush")}</th>
                        <th>{t("admin.colDevice")}</th>
                        <th>{t("admin.colLocale")}</th>
                        <th style={{ textAlign: "right" }}>
                          <button
                            type="button"
                            className="admin-sort-btn"
                            onClick={() => handleSortUsers("lastSeenAt")}
                          >
                            {t("admin.colLastSeen")} <ArrowUpDown size={12} />
                          </button>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredUsers.map((u) => (
                        <tr key={u.uid}>
                          <td style={{ fontWeight: 600 }}>{u.name}</td>
                          <td>
                            <span
                              className={`status-badge ${
                                u.role === "admin" ? "tone-gold" : "tone-slate"
                              }`}
                            >
                              {u.role}
                            </span>
                          </td>
                          <td className="tabular" style={{ textAlign: "right" }}>
                            {u.circlesCount}
                          </td>
                          <td className="tabular" style={{ textAlign: "right" }}>
                            {u.trackedEntries}
                          </td>
                          <td className="tabular" style={{ textAlign: "right" }}>
                            {u.watchedCount}
                          </td>
                          <td className="tabular" style={{ textAlign: "right" }}>
                            {u.episodesLogged}
                          </td>
                          <td>
                            <span
                              className={`status-badge ${
                                u.pushEnabled ? "tone-emerald" : "tone-slate"
                              }`}
                            >
                              {u.pushEnabled ? `On (${u.pushDevices})` : "Off"}
                            </span>
                          </td>
                          <td style={{ fontSize: "0.78rem" }}>
                            {u.device}
                            {u.isPwa ? " · PWA" : ""}
                          </td>
                          <td style={{ fontSize: "0.78rem" }}>
                            {u.locale} / {u.region}
                          </td>
                          <td className="muted" style={{ textAlign: "right", fontSize: "0.78rem" }}>
                            {u.lastSeenAt ? formatRelativeTime(u.lastSeenAt, locale) : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Cron Release-Checker Run History */}
              <section className="surface-card stack-md">
                <h2 style={{ fontSize: "1.08rem" }}>{t("admin.chartCronHistory")}</h2>
                {data.system.cronRuns.length === 0 ? (
                  <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                    {t("admin.noCronRuns")}
                  </p>
                ) : (
                  <div className="admin-table-wrap">
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>{t("admin.colStarted")}</th>
                          <th>{t("admin.colStatus")}</th>
                          <th style={{ textAlign: "right" }}>{t("admin.colDuration")}</th>
                          <th style={{ textAlign: "right" }}>{t("admin.colChecked")}</th>
                          <th style={{ textAlign: "right" }}>{t("admin.colSent")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.system.cronRuns.map((run) => (
                          <tr key={run.id}>
                            <td style={{ fontSize: "0.8rem" }}>
                              {formatRelativeTime(run.startedAt, locale)}
                            </td>
                            <td>
                              <span
                                className={`status-badge ${
                                  run.ok ? "tone-emerald" : "tone-crimson"
                                }`}
                              >
                                {run.ok ? "OK" : "Error"}
                              </span>
                            </td>
                            <td className="tabular" style={{ textAlign: "right" }}>
                              {(run.durationMs / 1000).toFixed(1)}s
                            </td>
                            <td className="tabular" style={{ textAlign: "right", fontSize: "0.8rem" }}>
                              {run.usersChecked}u · {run.entriesRefreshed}e · {run.peopleChecked}p
                            </td>
                            <td className="tabular" style={{ textAlign: "right" }}>
                              {run.notificationsSent}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* API Errors & Firestore Collection Counts */}
              <section className="surface-card stack-md">
                <div className="row-between">
                  <h2 style={{ fontSize: "1.08rem" }}>{t("admin.chartApiErrors")}</h2>
                  <span
                    className={`status-badge tabular ${
                      data.system.totalApiErrorsInRange === 0 ? "tone-emerald" : "tone-crimson"
                    }`}
                  >
                    {data.system.totalApiErrorsInRange === 0 ? (
                      <CheckCircle2 size={12} />
                    ) : (
                      <AlertTriangle size={12} />
                    )}{" "}
                    {t("admin.kpiApiErrors")}: {data.system.totalApiErrorsInRange}
                  </span>
                </div>

                {data.system.totalApiErrorsInRange === 0 ? (
                  <p className="muted" style={{ margin: 0, fontSize: "0.84rem" }}>
                    {t("admin.noApiErrors")}
                  </p>
                ) : (
                  <div className="admin-chart-box">
                    <ResponsiveContainer width="100%" height={190}>
                      <BarChart data={data.growth.dailySeries}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                        <XAxis
                          dataKey="date"
                          tickFormatter={shortDateLabel}
                          stroke="var(--ink-muted)"
                          fontSize={11}
                        />
                        <YAxis stroke="var(--ink-muted)" fontSize={11} allowDecimals={false} />
                        <Tooltip contentStyle={tooltipStyle} />
                        <Bar
                          dataKey="apiErrors"
                          name={t("admin.errorsLabel")}
                          fill="#e05d5d"
                          radius={[4, 4, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}

                <div className="admin-collections-grid">
                  {Object.entries(data.system.collectionCounts).map(([col, cnt]) => (
                    <div key={col} className="admin-collection-pill">
                      <span className="muted" style={{ fontSize: "0.75rem" }}>
                        {col}
                      </span>
                      <strong className="tabular" style={{ fontSize: "1.05rem" }}>
                        {cnt}
                      </strong>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
