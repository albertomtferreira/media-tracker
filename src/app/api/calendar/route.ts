import { NextResponse } from "next/server";
import { AuthError, getAdminDb, verifyRequestAuth } from "@/lib/firebase-admin";
import {
  getTmdbSeasonEpisodes,
  getTmdbTitleDetail,
  isTmdbConfigured,
} from "@/lib/tmdb";
import { formatEpisodeLabel, todayIsoDate } from "@/lib/tracking";
import type {
  CalendarEventItem,
  FollowedPerson,
  MediaEntry,
} from "@/lib/types";

function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function escapeIcsText(val: string): string {
  return val
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function buildIcsCalendar(events: CalendarEventItem[]): string {
  const nowStamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//ReelCircle//Release Calendar//EN",
    "CALSCALE:GREGORIAN",
    "X-WR-CALNAME:ReelCircle Releases",
  ];

  for (const ev of events) {
    const startDate = ev.date.replace(/-/g, "");
    const endDate = addDaysIso(ev.date, 1).replace(/-/g, "");
    const uid = `${ev.id.replace(/[^a-zA-Z0-9_-]/g, "")}@reelcircle.app`;
    const summary = escapeIcsText(`${ev.title} — ${ev.subtitle}`);
    const description = escapeIcsText(
      `ReelCircle ${ev.kind === "episode" ? "TV Episode" : ev.kind === "movie_release" ? "Movie Release" : "Followed Talent Release"}: ${ev.title} (${ev.subtitle})`
    );
    lines.push(
      "BEGIN:VEVENT",
      `UID:${uid}`,
      `DTSTAMP:${nowStamp}`,
      `DTSTART;VALUE=DATE:${startDate}`,
      `DTEND;VALUE=DATE:${endDate}`,
      `SUMMARY:${summary}`,
      `DESCRIPTION:${description}`,
      "END:VEVENT"
    );
  }

  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}

export async function GET(request: Request) {
  try {
    const decoded = await verifyRequestAuth(request);
    const { searchParams } = new URL(request.url);
    const format = searchParams.get("format");

    const db = getAdminDb();
    const [entriesSnap, followsSnap] = await Promise.all([
      db.collection("entries").where("ownerId", "==", decoded.uid).get(),
      db.collection("followedPeople").where("ownerId", "==", decoded.uid).get(),
    ]);

    const entries = entriesSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<MediaEntry, "id">),
    }));
    const follows = followsSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<FollowedPerson, "id">),
    }));

    const today = todayIsoDate();
    const minDate = addDaysIso(today, -7);
    const maxDate = addDaysIso(today, 180);

    const events: CalendarEventItem[] = [];
    const seenEventIds = new Set<string>();

    const pushEvent = (ev: CalendarEventItem) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(ev.date)) return;
      if (ev.date < minDate || ev.date > maxDate) return;
      if (seenEventIds.has(ev.id)) return;
      seenEventIds.add(ev.id);
      events.push(ev);
    };

    const tmdbReady = isTmdbConfigured();

    // 1. Active TV series upcoming episodes (watching / caught_up)
    const activeTv = entries
      .filter(
        (e) =>
          e.mediaType === "tv" &&
          (e.status === "watching" || e.status === "caught_up")
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 18);

    await Promise.all(
      activeTv.map(async (entry) => {
        if (entry.nextEpisode?.airDate) {
          pushEvent({
            id: `ep_${entry.tmdbId}_S${entry.nextEpisode.seasonNumber}E${entry.nextEpisode.episodeNumber}`,
            date: entry.nextEpisode.airDate,
            kind: "episode",
            tmdbId: entry.tmdbId,
            mediaType: "tv",
            title: entry.title,
            subtitle: `${formatEpisodeLabel(
              entry.nextEpisode.seasonNumber,
              entry.nextEpisode.episodeNumber
            )}${entry.nextEpisode.name ? ` · ${entry.nextEpisode.name}` : ""}`,
            posterPath: entry.posterPath || "",
          });
        }

        if (!tmdbReady) return;
        try {
          const detail = await getTmdbTitleDetail("tv", entry.tmdbId);
          const regularSeasons = detail.seasons.filter((s) => s.seasonNumber > 0);
          const latestSeason = regularSeasons[regularSeasons.length - 1];
          if (!latestSeason) return;
          const episodes = await getTmdbSeasonEpisodes(
            entry.tmdbId,
            latestSeason.seasonNumber
          );
          for (const ep of episodes) {
            if (!ep.airDate) continue;
            pushEvent({
              id: `ep_${entry.tmdbId}_S${ep.seasonNumber}E${ep.episodeNumber}`,
              date: ep.airDate,
              kind: "episode",
              tmdbId: entry.tmdbId,
              mediaType: "tv",
              title: entry.title,
              subtitle: `${formatEpisodeLabel(ep.seasonNumber, ep.episodeNumber)}${
                ep.name ? ` · ${ep.name}` : ""
              }`,
              posterPath: entry.posterPath || detail.posterPath || "",
            });
          }
        } catch {
          // Ignore individual TMDB errors
        }
      })
    );

    // 2. Want-to-Watch upcoming movies
    const wantMovies = entries
      .filter((e) => e.mediaType === "movie" && e.status === "want_to_watch")
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 18);

    if (tmdbReady) {
      await Promise.all(
        wantMovies.map(async (entry) => {
          try {
            const detail = await getTmdbTitleDetail("movie", entry.tmdbId);
            if (!detail.releaseDate) return;
            pushEvent({
              id: `movie_${entry.tmdbId}_${detail.releaseDate}`,
              date: detail.releaseDate,
              kind: "movie_release",
              tmdbId: entry.tmdbId,
              mediaType: "movie",
              title: entry.title,
              subtitle: "Movie release (Want to Watch)",
              posterPath: entry.posterPath || detail.posterPath || "",
            });
          } catch {
            // Ignore individual TMDB errors
          }
        })
      );
    }

    // 3. Followed cast, directors & producers upcoming titles
    for (const follow of follows) {
      for (const up of follow.upcomingTitles || []) {
        if (!up.releaseDate) continue;
        pushEvent({
          id: `person_${follow.personId}_${up.mediaType}_${up.tmdbId}_${up.releaseDate}`,
          date: up.releaseDate,
          kind: "followed_person",
          tmdbId: up.tmdbId,
          mediaType: up.mediaType,
          title: up.title,
          subtitle: `${follow.name} (${up.roleLabel || follow.knownForDepartment})`,
          posterPath: up.posterPath || follow.profilePath || "",
          personName: follow.name,
          personId: follow.personId,
        });
      }
    }

    events.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));

    if (format === "ics") {
      const icsBody = buildIcsCalendar(events);
      return new NextResponse(icsBody, {
        status: 200,
        headers: {
          "Content-Type": "text/calendar; charset=utf-8",
          "Content-Disposition": 'attachment; filename="reelcircle-releases.ics"',
        },
      });
    }

    return NextResponse.json({ events, today });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("GET /api/calendar error:", err);
    return NextResponse.json(
      { error: "Failed to build release calendar." },
      { status: 500 }
    );
  }
}
