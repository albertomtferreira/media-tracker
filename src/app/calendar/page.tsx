"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Film,
  Grid,
  List,
  Tv,
  UserCheck,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import {
  formatEpisodeLabel,
  tmdbImageUrl,
  todayIsoDate,
} from "@/lib/tracking";
import type { CalendarEventItem, CalendarEventKind } from "@/lib/types";

function googleCalendarUrl(ev: CalendarEventItem): string {
  const start = ev.date.replace(/-/g, "");
  const d = new Date(`${ev.date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  const end = d.toISOString().slice(0, 10).replace(/-/g, "");
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: `${ev.title} — ${ev.subtitle}`,
    dates: `${start}/${end}`,
    details: `Tracked on ReelCircle`,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function formatDateHeading(
  iso: string,
  today: string,
  locale: string,
  todayLabel: string,
  tomorrowLabel: string
): string {
  if (iso === today) return todayLabel;
  const t = new Date(`${today}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  if (iso === t.toISOString().slice(0, 10)) return tomorrowLabel;
  const d = new Date(`${iso}T00:00:00Z`);
  return d.toLocaleDateString(locale, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export default function CalendarPage() {
  const {
    firebaseUser,
    authLoading,
    profile,
    myEntries,
    followedPeople,
    openSignInModal,
    getIdToken,
    locale,
    t,
  } = useApp();

  const [events, setEvents] = useState<CalendarEventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<"agenda" | "month">("agenda");
  const [kindFilter, setKindFilter] = useState<"all" | CalendarEventKind>("all");
  const [exporting, setExporting] = useState(false);

  const now = new Date();
  const [monthCursor, setMonthCursor] = useState({
    year: now.getUTCFullYear(),
    month: now.getUTCMonth(), // 0-indexed
  });

  const today = todayIsoDate();

  // Offline fallback derived from cached library + followed people
  const offlineFallbackEvents = useMemo<CalendarEventItem[]>(() => {
    const list: CalendarEventItem[] = [];
    for (const e of myEntries) {
      if (e.mediaType === "tv" && e.nextEpisode?.airDate) {
        list.push({
          id: `ep_${e.tmdbId}_S${e.nextEpisode.seasonNumber}E${e.nextEpisode.episodeNumber}`,
          date: e.nextEpisode.airDate,
          kind: "episode",
          tmdbId: e.tmdbId,
          mediaType: "tv",
          title: e.title,
          subtitle: `${formatEpisodeLabel(
            e.nextEpisode.seasonNumber,
            e.nextEpisode.episodeNumber
          )}${e.nextEpisode.name ? ` · ${e.nextEpisode.name}` : ""}`,
          posterPath: e.posterPath || "",
        });
      }
    }
    for (const f of followedPeople) {
      for (const up of f.upcomingTitles || []) {
        if (!up.releaseDate) continue;
        list.push({
          id: `person_${f.personId}_${up.mediaType}_${up.tmdbId}_${up.releaseDate}`,
          date: up.releaseDate,
          kind: "followed_person",
          tmdbId: up.tmdbId,
          mediaType: up.mediaType,
          title: up.title,
          subtitle: `${f.name} (${up.roleLabel || f.knownForDepartment})`,
          posterPath: up.posterPath || f.profilePath || "",
          personName: f.name,
          personId: f.personId,
        });
      }
    }
    return list.sort((a, b) => a.date.localeCompare(b.date));
  }, [myEntries, followedPeople]);

  useEffect(() => {
    if (!firebaseUser || !profile) {
      setEvents([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    getIdToken()
      .then(async (token) => {
        if (!token || cancelled) return;
        const res = await fetch("/api/calendar", {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) throw new Error("Calendar fetch failed");
        const data = (await res.json()) as { events?: CalendarEventItem[] };
        if (!cancelled) setEvents(data.events || []);
      })
      .catch(() => {
        if (!cancelled) setEvents(offlineFallbackEvents);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [firebaseUser, profile?.uid, getIdToken, offlineFallbackEvents]);

  const filteredEvents = useMemo(() => {
    if (kindFilter === "all") return events;
    return events.filter((e) => e.kind === kindFilter);
  }, [events, kindFilter]);

  const categoryCounts = useMemo(() => {
    let episode = 0;
    let movie_release = 0;
    let followed_person = 0;
    for (const ev of events) {
      if (ev.kind === "episode") episode++;
      else if (ev.kind === "movie_release") movie_release++;
      else if (ev.kind === "followed_person") followed_person++;
    }
    return { all: events.length, episode, movie_release, followed_person };
  }, [events]);

  const groupedAgenda = useMemo(() => {
    const groups = new Map<string, CalendarEventItem[]>();
    for (const ev of filteredEvents) {
      const existing = groups.get(ev.date);
      if (existing) existing.push(ev);
      else groups.set(ev.date, [ev]);
    }
    return Array.from(groups.entries());
  }, [filteredEvents]);

  // Month grid cells
  const monthGrid = useMemo(() => {
    const firstOfMonth = new Date(Date.UTC(monthCursor.year, monthCursor.month, 1));
    const startWeekday = (firstOfMonth.getUTCDay() + 6) % 7; // Monday = 0
    const daysInMonth = new Date(
      Date.UTC(monthCursor.year, monthCursor.month + 1, 0)
    ).getUTCDate();

    const byDate = new Map<string, CalendarEventItem[]>();
    for (const ev of filteredEvents) {
      const arr = byDate.get(ev.date);
      if (arr) arr.push(ev);
      else byDate.set(ev.date, [ev]);
    }

    const cells: { iso: string | null; dayNum: number | null; items: CalendarEventItem[] }[] = [];
    for (let i = 0; i < startWeekday; i++) {
      cells.push({ iso: null, dayNum: null, items: [] });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${monthCursor.year}-${String(monthCursor.month + 1).padStart(2, "0")}-${String(
        d
      ).padStart(2, "0")}`;
      cells.push({ iso, dayNum: d, items: byDate.get(iso) || [] });
    }
    return cells;
  }, [monthCursor, filteredEvents]);

  const monthLabel = new Date(
    Date.UTC(monthCursor.year, monthCursor.month, 1)
  ).toLocaleDateString(locale, { month: "long", year: "numeric", timeZone: "UTC" });

  const weekdayLabels = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
    return [1, 2, 3, 4, 5, 6, 7].map((day) => fmt.format(new Date(Date.UTC(2024, 0, day))));
  }, [locale]);

  const handleExportIcs = async () => {
    setExporting(true);
    try {
      const token = await getIdToken();
      if (!token) return;
      const res = await fetch("/api/calendar?format=ics", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "reelcircle-releases.ics";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  };

  const shiftMonth = (delta: number) => {
    setMonthCursor((prev) => {
      const d = new Date(Date.UTC(prev.year, prev.month + delta, 1));
      return { year: d.getUTCFullYear(), month: d.getUTCMonth() };
    });
  };

  if (!authLoading && !firebaseUser) {
    return (
      <div className="empty-state">
        <CalendarIcon size={32} className="muted" />
        <h1>{t("calendar.signInTitle")}</h1>
        <p>{t("calendar.signInBody")}</p>
        <button type="button" className="btn btn-primary" onClick={openSignInModal}>
          {t("header.signIn")}
        </button>
      </div>
    );
  }

  return (
    <div className="stack-md">
      <div className="page-header">
        <div>
          <h1 style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
            <CalendarIcon size={25} style={{ color: "var(--accent)" }} /> {t("calendar.title")}
          </h1>
          <p className="page-subtitle">{t("calendar.subtitle")}</p>
        </div>

        <div className="row-wrap" style={{ gap: 8 }}>
          <div className="pill-group" role="group" aria-label={t("calendar.title")}>
            <button
              type="button"
              className={`pill-btn ${viewMode === "agenda" ? "active" : ""}`}
              onClick={() => setViewMode("agenda")}
            >
              <List size={14} />
              <span>{t("calendar.agenda")}</span>
            </button>
            <button
              type="button"
              className={`pill-btn ${viewMode === "month" ? "active" : ""}`}
              onClick={() => setViewMode("month")}
            >
              <Grid size={14} />
              <span>{t("calendar.month")}</span>
            </button>
          </div>

          <button
            type="button"
            id="export-ics-btn"
            className="btn btn-secondary btn-sm"
            disabled={exporting || filteredEvents.length === 0}
            onClick={() => void handleExportIcs()}
          >
            <Download size={14} /> {exporting ? t("calendar.exporting") : t("calendar.exportIcs")}
          </button>
        </div>
      </div>

      {/* Category Filter Tabs */}
      <div className="filter-bar" style={{ marginBottom: 4 }}>
        <div className="pill-group" role="tablist" aria-label={t("calendar.title")}>
          {(
            [
              ["all", t("calendar.filterAll"), categoryCounts.all, null],
              ["episode", t("calendar.filterEpisodes"), categoryCounts.episode, "kind-episode"],
              [
                "movie_release",
                t("calendar.filterMovies"),
                categoryCounts.movie_release,
                "kind-movie_release",
              ],
              [
                "followed_person",
                t("calendar.filterTalent"),
                categoryCounts.followed_person,
                "kind-followed_person",
              ],
            ] as const
          ).map(([key, label, count, dotClass]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={kindFilter === key}
              className={`pill-btn ${kindFilter === key ? "active" : ""}`}
              onClick={() => setKindFilter(key)}
            >
              {dotClass && <span className={`filter-dot ${dotClass}`} aria-hidden="true" />}
              <span>{label}</span>
              <span className="pill-count tabular">{count}</span>
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="stack-sm">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="skeleton" style={{ height: 84 }} />
          ))}
        </div>
      ) : viewMode === "month" ? (
        <section className="surface-card stack-md">
          <div className="row-between">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => shiftMonth(-1)}
              aria-label={t("common.prev")}
            >
              <ChevronLeft size={16} /> {t("common.prev")}
            </button>
            <h2 style={{ fontSize: "1.12rem", margin: 0 }}>{monthLabel}</h2>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => shiftMonth(1)}
              aria-label={t("common.next")}
            >
              {t("common.next")} <ChevronRight size={16} />
            </button>
          </div>

          <div className="calendar-month-grid">
            {weekdayLabels.map((d) => (
              <div key={d} className="calendar-weekday">
                {d}
              </div>
            ))}
            {monthGrid.map((cell, idx) => (
              <div
                key={cell.iso || `empty-${idx}`}
                className={`calendar-cell ${cell.iso === today ? "today" : ""} ${
                  !cell.iso ? "empty" : ""
                }`}
              >
                {cell.dayNum !== null && (
                  <>
                    <div className="calendar-day-num tabular">{cell.dayNum}</div>
                    <div className="calendar-cell-events">
                      {cell.items.slice(0, 3).map((ev) => (
                        <Link
                          key={ev.id}
                          href={`/title/${ev.mediaType}/${ev.tmdbId}`}
                          className={`calendar-pill kind-${ev.kind}`}
                          title={`${ev.title} — ${ev.subtitle}`}
                        >
                          {ev.title}
                        </Link>
                      ))}
                      {cell.items.length > 3 && (
                        <span className="muted" style={{ fontSize: "0.68rem" }}>
                          +{cell.items.length - 3}
                        </span>
                      )}
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        </section>
      ) : groupedAgenda.length === 0 ? (
        <div className="empty-state">
          <CalendarIcon size={30} className="muted" />
          <h3>{t("calendar.emptyTitle")}</h3>
          <p>{t("calendar.emptyBody")}</p>
          <Link href="/discover" className="btn btn-primary btn-sm">
            {t("nav.discover")}
          </Link>
        </div>
      ) : (
        <div className="stack-md">
          {groupedAgenda.map(([dateStr, dayEvents]) => (
            <section key={dateStr} className="stack-sm">
              <div className="row-between">
                <h2
                  style={{
                    fontSize: "0.96rem",
                    color: dateStr === today ? "var(--accent)" : "var(--ink)",
                  }}
                >
                  {formatDateHeading(
                    dateStr,
                    today,
                    locale,
                    t("calendar.today"),
                    t("calendar.tomorrow")
                  )}
                </h2>
                <span className="muted tabular" style={{ fontSize: "0.78rem" }}>
                  {dateStr}
                </span>
              </div>

              <div className="stack-sm">
                {dayEvents.map((ev) => {
                  const thumb = tmdbImageUrl(ev.posterPath, "w185");
                  return (
                    <div key={ev.id} className="surface-card row-between" style={{ padding: 12, gap: 12 }}>
                      <Link
                        href={`/title/${ev.mediaType}/${ev.tmdbId}`}
                        className="row-wrap"
                        style={{ flex: 1, minWidth: 200, gap: 12 }}
                      >
                        {thumb ? (
                          <img
                            src={thumb}
                            alt={ev.title}
                            style={{
                              width: 44,
                              height: 66,
                              borderRadius: 8,
                              objectFit: "cover",
                              flexShrink: 0,
                            }}
                          />
                        ) : (
                          <div
                            className="poster-placeholder"
                            style={{
                              width: 44,
                              height: 66,
                              borderRadius: 8,
                              background: "var(--bg-elevated)",
                              flexShrink: 0,
                            }}
                          >
                            {ev.mediaType === "tv" ? <Tv size={16} /> : <Film size={16} />}
                          </div>
                        )}
                        <div className="stack-sm" style={{ gap: 4 }}>
                          <div style={{ fontWeight: 700 }}>{ev.title}</div>
                          <div className="muted" style={{ fontSize: "0.84rem" }}>
                            {ev.subtitle}
                          </div>
                          <div>
                            {ev.kind === "episode" ? (
                              <span className="status-badge tone-emerald">
                                <Tv size={11} /> {t("calendar.filterEpisodes")}
                              </span>
                            ) : ev.kind === "movie_release" ? (
                              <span className="status-badge tone-gold">
                                <Film size={11} /> {t("calendar.filterMovies")}
                              </span>
                            ) : (
                              <span className="status-badge tone-amber">
                                <UserCheck size={11} /> {t("calendar.filterTalent")}
                              </span>
                            )}
                          </div>
                        </div>
                      </Link>

                      <a
                        href={googleCalendarUrl(ev)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-ghost btn-sm"
                        title={t("calendar.addToGoogle")}
                      >
                        <ExternalLink size={13} /> {t("calendar.addToGoogle")}
                      </a>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
