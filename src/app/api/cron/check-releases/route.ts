import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { OAuth2Client } from "google-auth-library";
import { getAdminAuth, getAdminDb } from "@/lib/firebase-admin";
import { recordApiError, recordCronRun } from "@/lib/analytics-server";
import { dispatchNotification } from "@/lib/notifications-server";
import {
  creditKey,
  extractUpcomingTitles,
  filterPersonCreditsForRole,
} from "@/lib/person-tracking";
import {
  getTmdbPersonDetail,
  getTmdbSeasonEpisodes,
  getTmdbTitleDetail,
  isTmdbConfigured,
} from "@/lib/tmdb";
import {
  computeTvProgressFromEpisodes,
  formatEpisodeLabel,
  todayIsoDate,
} from "@/lib/tracking";
import type {
  FollowedPerson,
  MediaEntry,
  TmdbEpisode,
  TmdbPersonDetail,
  TmdbTitleDetail,
  UserProfile,
} from "@/lib/types";

const EXPECTED_SCHEDULER_SA = "986163991708-compute@developer.gserviceaccount.com";
const oidcClient = new OAuth2Client();

function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function safeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

async function authorizeCronRequest(request: Request): Promise<{ ok: boolean; mode?: string }> {
  // 1. Check shared cron secret header (fallback / manual curl)
  const configuredSecret = process.env.CRON_SHARED_SECRET?.trim();
  const headerSecret = request.headers.get("x-cron-secret")?.trim();
  if (configuredSecret && headerSecret && safeCompare(configuredSecret, headerSecret)) {
    return { ok: true, mode: "cron_secret" };
  }

  const authHeader = request.headers.get("authorization") || "";
  if (!authHeader.startsWith("Bearer ")) {
    return { ok: false };
  }
  const token = authHeader.slice(7).trim();
  if (!token) return { ok: false };

  if (configuredSecret && safeCompare(configuredSecret, token)) {
    return { ok: true, mode: "bearer_secret" };
  }

  // 2. Verify Google OIDC ID token sent by Cloud Scheduler
  try {
    const ticket = await oidcClient.verifyIdToken({ idToken: token });
    const payload = ticket.getPayload();
    if (
      payload &&
      payload.email === EXPECTED_SCHEDULER_SA &&
      payload.email_verified === true
    ) {
      return { ok: true, mode: "cloud_scheduler_oidc" };
    }
  } catch {
    // Not a Google OIDC token; fall through to Firebase Admin user token check
  }

  // 3. Allow authenticated circle admin to trigger manual check from Circle Settings
  try {
    const decoded = await getAdminAuth().verifyIdToken(token);
    const db = getAdminDb();
    const [userSnap, adminCirclesSnap] = await Promise.all([
      db.collection("users").doc(decoded.uid).get(),
      db
        .collection("circles")
        .where("adminIds", "array-contains", decoded.uid)
        .limit(1)
        .get(),
    ]);
    if (
      !adminCirclesSnap.empty ||
      (userSnap.exists && (userSnap.data() as UserProfile).role === "admin")
    ) {
      return { ok: true, mode: "admin_manual" };
    }
  } catch {
    // Invalid token
  }

  return { ok: false };
}

export async function POST(request: Request) {
  const authResult = await authorizeCronRequest(request);
  if (!authResult.ok) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!isTmdbConfigured()) {
    return NextResponse.json(
      { error: "TMDB API token not configured" },
      { status: 503 }
    );
  }

  const cronStartMs = Date.now();
  const cronStartedAt = new Date(cronStartMs).toISOString();

  try {
  const db = getAdminDb();
  const today = todayIsoDate();
  const yesterday = addDaysIso(today, -1);
  const tomorrow = addDaysIso(today, 1);

  const [usersSnap, entriesSnap] = await Promise.all([
    db.collection("users").get(),
    db
      .collection("entries")
      .where("status", "in", ["watching", "caught_up", "want_to_watch"])
      .get(),
  ]);

  const usersById = new Map<string, UserProfile>();
  for (const docSnap of usersSnap.docs) {
    usersById.set(docSnap.id, docSnap.data() as UserProfile);
  }

  const entries = entriesSnap.docs.map((d) => ({
    id: d.id,
    ...(d.data() as Omit<MediaEntry, "id">),
  }));

  // Deduplicate unique TMDB titles across the whole circle
  const tvIdsToCheck = new Set<number>();
  const movieIdsToCheck = new Set<number>();
  for (const entry of entries) {
    if (entry.mediaType === "tv") tvIdsToCheck.add(entry.tmdbId);
    else if (entry.mediaType === "movie" && entry.status === "want_to_watch") {
      movieIdsToCheck.add(entry.tmdbId);
    }
  }

  const detailsCache = new Map<string, TmdbTitleDetail>();
  const tvEpisodesCache = new Map<number, TmdbEpisode[]>();

  for (const tvId of tvIdsToCheck) {
    try {
      const detail = await getTmdbTitleDetail("tv", tvId);
      detailsCache.set(`tv:${tvId}`, detail);

      const regularSeasons = detail.seasons.filter((s) => s.seasonNumber > 0);
      const seasonLists = await Promise.all(
        regularSeasons.map(async (s) => {
          try {
            return await getTmdbSeasonEpisodes(tvId, s.seasonNumber);
          } catch {
            return [] as TmdbEpisode[];
          }
        })
      );
      tvEpisodesCache.set(tvId, seasonLists.flat());
    } catch (err) {
      console.error(`Cron TMDB TV fetch failed for ${tvId}:`, err);
    }
  }

  for (const movieId of movieIdsToCheck) {
    try {
      const detail = await getTmdbTitleDetail("movie", movieId);
      detailsCache.set(`movie:${movieId}`, detail);
    } catch (err) {
      console.error(`Cron TMDB movie fetch failed for ${movieId}:`, err);
    }
  }

  let notificationsSent = 0;
  let entriesRefreshed = 0;

  for (const entry of entries) {
    const user = usersById.get(entry.ownerId);
    if (!user) continue;

    const detail = detailsCache.get(`${entry.mediaType}:${entry.tmdbId}`);
    if (!detail) continue;

    const notifiedKeys = new Set<string>(entry.notifiedKeys || []);
    let entryDirty = false;
    const entryUpdates: Record<string, unknown> = {};

    // 1. TV episode checks + automatic Up Next refresh
    if (entry.mediaType === "tv" && (entry.status === "watching" || entry.status === "caught_up")) {
      const allRegularEpisodes = tvEpisodesCache.get(entry.tmdbId) || [];
      const progress = computeTvProgressFromEpisodes({
        allRegularEpisodes,
        watchedEpisodes: entry.watchedEpisodes || [],
        seriesStatus: detail.seriesStatus,
        previousStatus: entry.status,
        trigger: "sync",
      });

      const nextEpChanged =
        JSON.stringify(progress.nextEpisode) !== JSON.stringify(entry.nextEpisode ?? null);
      if (
        progress.airedEpisodesCount !== (entry.airedEpisodesCount || 0) ||
        progress.status !== entry.status ||
        nextEpChanged
      ) {
        entryUpdates.airedEpisodesCount = progress.airedEpisodesCount;
        entryUpdates.nextEpisode = progress.nextEpisode;
        entryUpdates.status = progress.status;
        entryUpdates.seriesStatus = detail.seriesStatus;
        entryUpdates.updatedAt = new Date().toISOString();
        entryDirty = true;
        entriesRefreshed += 1;
      }

      if (!entry.muted) {
        const watchedSet = new Set(entry.watchedEpisodes || []);
        // Newly aired episodes today (or yesterday if missed) that are still unwatched
        const newlyAired = allRegularEpisodes.filter(
          (ep) =>
            ep.seasonNumber > 0 &&
            (ep.airDate === today || ep.airDate === yesterday) &&
            !watchedSet.has(`S${ep.seasonNumber}E${ep.episodeNumber}`)
        );

        if (newlyAired.length > 0) {
          const latestDate = newlyAired.reduce(
            (max, ep) => (ep.airDate && ep.airDate > max ? ep.airDate : max),
            yesterday
          );
          const seasonNum = newlyAired[0].seasonNumber;
          const dedupKey = `ep:S${seasonNum}:${latestDate}`;
          if (!notifiedKeys.has(dedupKey)) {
            const isBatch = newlyAired.length > 1;
            const firstEp = newlyAired[0];
            const epLabel = formatEpisodeLabel(firstEp.seasonNumber, firstEp.episodeNumber);
            const notifTitle = isBatch
              ? `${detail.title}: ${newlyAired.length} new episodes out`
              : `New episode: ${detail.title}`;
            const notifBody = isBatch
              ? `Season ${seasonNum} dropped ${newlyAired.length} episodes — ready in your Up Next queue.`
              : `${epLabel} "${firstEp.name}" is out now.`;

            const res = await dispatchNotification({
              recipientId: user.uid,
              recipientProfile: user,
              category: "episode",
              title: notifTitle,
              body: notifBody,
              titleKey: isBatch ? "notif.msg.epBatch.title" : "notif.msg.epSingle.title",
              titleParams: isBatch
                ? { title: detail.title, n: newlyAired.length }
                : { title: detail.title },
              bodyKey: isBatch ? "notif.msg.epBatch.body" : "notif.msg.epSingle.body",
              bodyParams: isBatch
                ? { season: seasonNum, n: newlyAired.length }
                : { ep: epLabel, name: firstEp.name },
              url: `/title/tv/${entry.tmdbId}`,
              posterPath: detail.posterPath || entry.posterPath || "",
              tmdbId: entry.tmdbId,
              mediaType: "tv",
            });
            if (res.created) notificationsSent += 1;
            notifiedKeys.add(dedupKey);
            entryDirty = true;
          }
        }

        // Day-before season premiere reminder
        const premiereTomorrow = allRegularEpisodes.find(
          (ep) =>
            ep.seasonNumber > 0 &&
            ep.episodeNumber === 1 &&
            ep.airDate === tomorrow
        );
        if (premiereTomorrow) {
          const premKey = `prem:S${premiereTomorrow.seasonNumber}:${tomorrow}`;
          if (!notifiedKeys.has(premKey)) {
            const res = await dispatchNotification({
              recipientId: user.uid,
              recipientProfile: user,
              category: "premiere",
              title: `Premieres tomorrow: ${detail.title}`,
              body: `Season ${premiereTomorrow.seasonNumber} begins tomorrow (${tomorrow}).`,
              titleKey: "notif.msg.premiereTv.title",
              titleParams: { title: detail.title },
              bodyKey: "notif.msg.premiereTv.body",
              bodyParams: { season: premiereTomorrow.seasonNumber, date: tomorrow },
              url: `/title/tv/${entry.tmdbId}`,
              posterPath: detail.posterPath || entry.posterPath || "",
              tmdbId: entry.tmdbId,
              mediaType: "tv",
            });
            if (res.created) notificationsSent += 1;
            notifiedKeys.add(premKey);
            entryDirty = true;
          }
        }
      }
    }

    // 2. Want to Watch: upcoming movie release tomorrow + streaming availability drops
    if (entry.status === "want_to_watch" && !entry.muted) {
      if (entry.mediaType === "movie" && detail.releaseDate === tomorrow) {
        const premKey = `prem:movie:${tomorrow}`;
        if (!notifiedKeys.has(premKey)) {
          const res = await dispatchNotification({
            recipientId: user.uid,
            recipientProfile: user,
            category: "premiere",
            title: `Releases tomorrow: ${detail.title}`,
            body: `"${detail.title}" from your Want to Watch list releases tomorrow.`,
            titleKey: "notif.msg.premiereMovie.title",
            titleParams: { title: detail.title },
            bodyKey: "notif.msg.premiereMovie.body",
            bodyParams: { title: detail.title },
            url: `/title/movie/${entry.tmdbId}`,
            posterPath: detail.posterPath || entry.posterPath || "",
            tmdbId: entry.tmdbId,
            mediaType: "movie",
          });
          if (res.created) notificationsSent += 1;
          notifiedKeys.add(premKey);
          entryDirty = true;
        }
      }

      const region = user.region || "GB";
      const regionBlock = detail.providersByRegion[region];
      if (regionBlock) {
        const availableStreamers = [...regionBlock.flatrate, ...regionBlock.free];
        const userServices = Array.isArray(user.streamingServiceIds)
          ? user.streamingServiceIds.filter(
              (id): id is number => typeof id === "number" && Number.isInteger(id) && id > 0
            )
          : [];
        const matched =
          userServices.length > 0
            ? availableStreamers.filter((p) => userServices.includes(p.providerId))
            : availableStreamers;

        const newlyAvailable = matched.filter(
          (p) => !notifiedKeys.has(`stream:${region}:${p.providerId}`)
        );

        if (newlyAvailable.length > 0) {
          const uniqueNames = Array.from(
            new Set(newlyAvailable.map((p) => p.providerName))
          ).slice(0, 3);
          const res = await dispatchNotification({
            recipientId: user.uid,
            recipientProfile: user,
            category: "streaming",
            title: `Now streaming: ${detail.title}`,
            body: `Available to stream in ${region} on ${uniqueNames.join(", ")}.`,
            titleKey: "notif.msg.streaming.title",
            titleParams: { title: detail.title },
            bodyKey: "notif.msg.streaming.body",
            bodyParams: { region, providers: uniqueNames.join(", ") },
            url: `/title/${entry.mediaType}/${entry.tmdbId}`,
            posterPath: detail.posterPath || entry.posterPath || "",
            tmdbId: entry.tmdbId,
            mediaType: entry.mediaType,
          });
          if (res.created) notificationsSent += 1;
          for (const p of newlyAvailable) {
            notifiedKeys.add(`stream:${region}:${p.providerId}`);
          }
          entryDirty = true;
        }
      }
    }

    if (entryDirty) {
      // Cap notifiedKeys at last 50 entries so document stays compact
      entryUpdates.notifiedKeys = Array.from(notifiedKeys).slice(-50);
      await db.collection("entries").doc(entry.id).update(entryUpdates);
    }
  }

  // 3. Check followed cast, directors & producers across the circle
  const [followedSnap, allEntriesSnap] = await Promise.all([
    db.collection("followedPeople").get(),
    db.collection("entries").select("ownerId", "mediaType", "tmdbId").get(),
  ]);

  const userTrackedTitleKeys = new Set<string>();
  for (const eDoc of allEntriesSnap.docs) {
    const d = eDoc.data() as { ownerId?: string; mediaType?: string; tmdbId?: number };
    if (d.ownerId && d.mediaType && d.tmdbId) {
      userTrackedTitleKeys.add(`${d.ownerId}:${d.mediaType}_${d.tmdbId}`);
    }
  }

  const followedDocs = followedSnap.docs.map((d) => ({
    id: d.id,
    ...(d.data() as Omit<FollowedPerson, "id">),
  }));

  const uniquePersonIds = Array.from(new Set(followedDocs.map((f) => f.personId)));
  const personDetailCache = new Map<number, TmdbPersonDetail>();
  for (const personId of uniquePersonIds) {
    try {
      const pDetail = await getTmdbPersonDetail(personId);
      personDetailCache.set(personId, pDetail);
    } catch (err) {
      console.error(`Cron TMDB person fetch failed for ${personId}:`, err);
    }
  }

  const eighteenMonthsAgo = addDaysIso(today, -540);
  let checkedPeople = 0;

  for (const follow of followedDocs) {
    const user = usersById.get(follow.ownerId);
    const person = personDetailCache.get(follow.personId);
    if (!user || !person) continue;
    checkedPeople += 1;

    const filteredCredits = filterPersonCreditsForRole(person, follow.roleFilter || "all");
    const freshUpcoming = extractUpcomingTitles(filteredCredits, today, 8);
    const knownKeys = new Set<string>(follow.knownCreditKeys || []);
    const notifiedKeys = new Set<string>(follow.notifiedKeys || []);
    const hadBaseline = knownKeys.size > 0;

    let followDirty =
      JSON.stringify(freshUpcoming) !== JSON.stringify(follow.upcomingTitles || []);

    if (!follow.muted) {
      // 3a. Release day or day-before premiere alert
      for (const credit of filteredCredits) {
        if (credit.releaseDate !== today && credit.releaseDate !== tomorrow) continue;
        const cKey = creditKey(credit);
        if (userTrackedTitleKeys.has(`${user.uid}:${cKey}`)) continue;

        const relKey = `rel:${cKey}:${credit.releaseDate}`;
        if (!notifiedKeys.has(relKey)) {
          const isToday = credit.releaseDate === today;
          const res = await dispatchNotification({
            recipientId: user.uid,
            recipientProfile: user,
            category: "person_release",
            title: isToday
              ? `Out today: ${credit.title} (${person.name})`
              : `Out tomorrow: ${credit.title} (${person.name})`,
            body: `${person.name} (${credit.roleLabel}) — ${
              credit.mediaType === "tv" ? "TV series" : "movie"
            } ${isToday ? "releases today" : `releases tomorrow (${credit.releaseDate})`}.`,
            titleKey: isToday ? "notif.msg.personToday.title" : "notif.msg.personTomorrow.title",
            titleParams: { title: credit.title, person: person.name },
            bodyKey: isToday
              ? "notif.msg.personReleaseToday.body"
              : "notif.msg.personReleaseTomorrow.body",
            bodyParams: isToday
              ? { person: person.name, role: credit.roleLabel }
              : { person: person.name, role: credit.roleLabel, date: credit.releaseDate },
            url: `/title/${credit.mediaType}/${credit.tmdbId}`,
            posterPath: credit.posterPath || person.profilePath || "",
            tmdbId: credit.tmdbId,
            mediaType: credit.mediaType,
          });
          if (res.created) notificationsSent += 1;
          notifiedKeys.add(relKey);
          followDirty = true;
        }
      }

      // 3b. Brand-new upcoming project announced (only after baseline snapshot exists)
      if (hadBaseline) {
        const newlyAnnounced = filteredCredits.filter((c) => {
          const cKey = creditKey(c);
          const isFutureOrTba = !c.releaseDate || c.releaseDate > tomorrow;
          return isFutureOrTba && !knownKeys.has(cKey) && !notifiedKeys.has(`ann:${cKey}`);
        });

        if (newlyAnnounced.length > 0) {
          const first = newlyAnnounced[0];
          const isMulti = newlyAnnounced.length > 1;
          const multiTitles = newlyAnnounced
            .slice(0, 3)
            .map((c) => c.title)
            .join(", ");
          const res = await dispatchNotification({
            recipientId: user.uid,
            recipientProfile: user,
            category: "person_release",
            title: isMulti
              ? `${person.name}: ${newlyAnnounced.length} new upcoming projects`
              : `New project: ${person.name} in ${first.title}`,
            body: isMulti
              ? `Added to TMDB credits: ${multiTitles}.`
              : `${person.name} (${first.roleLabel}) was added to "${first.title}"${
                  first.releaseYear ? ` (${first.releaseYear})` : ""
                }.`,
            titleKey: isMulti
              ? "notif.msg.personProjectMany.title"
              : "notif.msg.personProjectOne.title",
            titleParams: isMulti
              ? { person: person.name, n: newlyAnnounced.length }
              : { person: person.name, title: first.title },
            bodyKey: isMulti
              ? "notif.msg.personProjectMany.body"
              : "notif.msg.personProjectOne.body",
            bodyParams: isMulti
              ? { titles: multiTitles }
              : {
                  person: person.name,
                  role: first.roleLabel,
                  datePart: first.releaseYear ? ` (${first.releaseYear})` : "",
                },
            url: isMulti
              ? `/person/${person.id}`
              : `/title/${first.mediaType}/${first.tmdbId}`,
            posterPath: first.posterPath || person.profilePath || "",
            tmdbId: isMulti ? undefined : first.tmdbId,
            mediaType: isMulti ? undefined : first.mediaType,
          });
          if (res.created) notificationsSent += 1;
          for (const c of newlyAnnounced) {
            notifiedKeys.add(`ann:${creditKey(c)}`);
          }
          followDirty = true;
        }
      }

      // 3c. Streaming drops for recent releases (last 18 months, top 6 per person)
      const recentCredits = filteredCredits
        .filter(
          (c) =>
            Boolean(c.releaseDate) &&
            c.releaseDate >= eighteenMonthsAgo &&
            c.releaseDate <= today
        )
        .sort((a, b) => b.popularity - a.popularity)
        .slice(0, 6);

      const region = user.region || "GB";
      const userServices = Array.isArray(user.streamingServiceIds)
        ? user.streamingServiceIds.filter(
            (id): id is number => typeof id === "number" && Number.isInteger(id) && id > 0
          )
        : [];

      for (const credit of recentCredits) {
        const cKey = creditKey(credit);
        if (userTrackedTitleKeys.has(`${user.uid}:${cKey}`)) continue;

        const cacheKey = `${credit.mediaType}:${credit.tmdbId}`;
        let detail = detailsCache.get(cacheKey);
        if (!detail) {
          try {
            detail = await getTmdbTitleDetail(credit.mediaType, credit.tmdbId);
            detailsCache.set(cacheKey, detail);
          } catch {
            continue;
          }
        }

        const regionBlock = detail.providersByRegion[region];
        if (!regionBlock) continue;
        const availableStreamers = [...regionBlock.flatrate, ...regionBlock.free];
        const matched =
          userServices.length > 0
            ? availableStreamers.filter((p) => userServices.includes(p.providerId))
            : availableStreamers;

        const newlyAvailable = matched.filter(
          (p) => !notifiedKeys.has(`stream:${cKey}:${region}:${p.providerId}`)
        );

        if (newlyAvailable.length > 0) {
          const uniqueNames = Array.from(
            new Set(newlyAvailable.map((p) => p.providerName))
          ).slice(0, 3);
          const res = await dispatchNotification({
            recipientId: user.uid,
            recipientProfile: user,
            category: "person_release",
            title: `Now streaming: ${detail.title} (${person.name})`,
            body: `${person.name}'s ${
              credit.mediaType === "tv" ? "series" : "film"
            } is now on ${uniqueNames.join(", ")} in ${region}.`,
            titleKey: "notif.msg.personStreaming.title",
            titleParams: { title: detail.title, person: person.name },
            bodyKey: "notif.msg.personStreaming.body",
            bodyParams: {
              person: person.name,
              providers: uniqueNames.join(", "),
              region,
            },
            url: `/title/${credit.mediaType}/${credit.tmdbId}`,
            posterPath: detail.posterPath || credit.posterPath || "",
            tmdbId: credit.tmdbId,
            mediaType: credit.mediaType,
          });
          if (res.created) notificationsSent += 1;
          for (const p of newlyAvailable) {
            notifiedKeys.add(`stream:${cKey}:${region}:${p.providerId}`);
          }
          followDirty = true;
        }
      }
    }

    for (const c of filteredCredits) {
      knownKeys.add(creditKey(c));
    }

    if (followDirty || !hadBaseline) {
      await db.collection("followedPeople").doc(follow.id).update({
        upcomingTitles: freshUpcoming,
        knownCreditKeys: Array.from(knownKeys).slice(-400),
        notifiedKeys: Array.from(notifiedKeys).slice(-80),
        updatedAt: new Date().toISOString(),
      });
    }
  }

  // 4. Auto-prune notifications older than 30 days
  const cutoffIso = new Date(Date.now() - 30 * 86400000).toISOString();
  const staleSnap = await db
    .collection("notifications")
    .where("createdAt", "<", cutoffIso)
    .limit(400)
    .get();

  let pruned = 0;
  if (!staleSnap.empty) {
    const batch = db.batch();
    for (const docSnap of staleSnap.docs) {
      batch.delete(docSnap.ref);
      pruned += 1;
    }
    await batch.commit();
  }

  await recordCronRun({
    startedAt: cronStartedAt,
    durationMs: Date.now() - cronStartMs,
    ok: true,
    usersChecked: usersById.size,
    entriesRefreshed,
    peopleChecked: checkedPeople,
    notificationsSent,
    expiredCleaned: pruned,
  });

  return NextResponse.json({
    ok: true,
    mode: authResult.mode,
    checkedTv: tvIdsToCheck.size,
    checkedMovies: movieIdsToCheck.size,
    checkedPeople,
    entriesRefreshed,
    notificationsSent,
    prunedOldNotifications: pruned,
  });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Cron execution failed";
    console.error("POST /api/cron/check-releases error:", err);
    await Promise.all([
      recordCronRun({
        startedAt: cronStartedAt,
        durationMs: Date.now() - cronStartMs,
        ok: false,
        usersChecked: 0,
        entriesRefreshed: 0,
        peopleChecked: 0,
        notificationsSent: 0,
        expiredCleaned: 0,
        errorMessage: msg,
      }),
      recordApiError("cron_check_releases"),
    ]);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
