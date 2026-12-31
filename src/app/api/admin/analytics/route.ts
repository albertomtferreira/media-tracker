import { NextResponse } from "next/server";
import { AuthError, getAdminDb } from "@/lib/firebase-admin";
import { getUtcDateKey, recordApiError, verifyOwnerAuth } from "@/lib/analytics-server";
import { getEffectiveNickname, isRegularSeasonEpisodeKey } from "@/lib/tracking";
import type {
  ActivityEvent,
  AnalyticsCircleRow,
  AnalyticsCronRun,
  AnalyticsDailyPoint,
  AnalyticsRange,
  AnalyticsUserRow,
  AppNotification,
  Circle,
  CircleInvite,
  CirclePoll,
  FollowedPerson,
  MediaEntry,
  NotificationCategory,
  OwnerAnalyticsPayload,
  SharedList,
  UserProfile,
  WatchStatus,
} from "@/lib/types";

interface DailyRollupDoc {
  date?: string;
  activeUids?: string[];
  nonOwnerActiveUids?: string[];
  pageViews?: number;
  nonOwnerPageViews?: number;
  routeViews?: Record<string, number>;
  nonOwnerRouteViews?: Record<string, number>;
  featureEvents?: number;
  nonOwnerFeatureEvents?: number;
  features?: Record<string, number>;
  nonOwnerFeatures?: Record<string, number>;
  searches?: number;
  nonOwnerSearches?: number;
  searchTerms?: Record<string, number>;
  nonOwnerSearchTerms?: Record<string, number>;
  apiErrors?: number;
  apiErrorsByRoute?: Record<string, number>;
}

function parseRange(raw: string | null): AnalyticsRange {
  if (raw === "7d" || raw === "30d" || raw === "90d" || raw === "all") return raw;
  return "30d";
}

function buildDateKeys(days: number): string[] {
  const keys: string[] = [];
  const now = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
    keys.push(getUtcDateKey(d));
  }
  return keys;
}

function decodeSearchTerm(encoded: string): string {
  try {
    const decoded = Buffer.from(encoded, "base64url").toString("utf8").trim();
    if (decoded && /^[\p{L}\p{N}\s:'\-&!?]+$/u.test(decoded)) {
      return decoded;
    }
  } catch {
    // ignore decode error
  }
  return encoded;
}

function countMapToSorted(map: Map<string, number>, limit = 20): { name: string; count: number }[] {
  return Array.from(map.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, limit);
}

export async function GET(request: Request) {
  try {
    const owner = await verifyOwnerAuth(request);
    const { searchParams } = new URL(request.url);
    const range = parseRange(searchParams.get("range"));
    const excludeOwner =
      searchParams.get("excludeOwner") === "1" || searchParams.get("excludeOwner") === "true";

    const db = getAdminDb();

    // Parallel load of core collections (NEVER queries privateNotes or users_private)
    const [
      usersSnap,
      circlesSnap,
      entriesSnap,
      listsSnap,
      followsSnap,
      notifsSnap,
      pushSnap,
      invitesSnap,
      dailySnap,
      cronSnap,
    ] = await Promise.all([
      db.collection("users").get(),
      db.collection("circles").get(),
      db.collection("entries").get(),
      db.collection("sharedLists").get(),
      db.collection("followedPeople").get(),
      db.collection("notifications").get(),
      db.collection("pushSubscriptions").get(),
      db.collection("invites").get(),
      db.collection("analyticsDaily").orderBy("date", "desc").limit(365).get(),
      db.collection("analyticsCronRuns").orderBy("startedAt", "desc").limit(30).get(),
    ]);

    const allUsers = usersSnap.docs.map((d) => ({
      ...(d.data() as UserProfile),
      uid: d.id,
    }));
    const ownerUids = new Set<string>([owner.uid]);
    if (owner.adminUid) ownerUids.add(owner.adminUid);
    for (const u of allUsers) {
      if (u.role === "admin") ownerUids.add(u.uid);
    }

    const filteredUsers = excludeOwner
      ? allUsers.filter((u) => !ownerUids.has(u.uid))
      : allUsers;
    const allowedUids = new Set(filteredUsers.map((u) => u.uid));

    const circles = circlesSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<Circle, "id">),
    }));

    const allEntries = entriesSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<MediaEntry, "id">),
    }));
    const entries = excludeOwner
      ? allEntries.filter((e) => allowedUids.has(e.ownerId))
      : allEntries;

    const sharedLists = listsSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<SharedList, "id">),
    }));

    const allFollows = followsSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<FollowedPerson, "id">),
    }));
    const follows = excludeOwner
      ? allFollows.filter((f) => allowedUids.has(f.ownerId))
      : allFollows;

    const allNotifs = notifsSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<AppNotification, "id">),
    }));
    const notifs = excludeOwner
      ? allNotifs.filter((n) => allowedUids.has(n.recipientId))
      : allNotifs;

    const pushSubs = pushSnap.docs
      .map((d) => d.data() as { ownerId: string })
      .filter((p) => !excludeOwner || allowedUids.has(p.ownerId));

    const invites = invitesSnap.docs.map((d) => d.data() as CircleInvite);

    // Fetch per-circle activity & polls (counts/actions only — never exposing text messages) + shared list item counts
    const [circleStatsList, listItemCounts] = await Promise.all([
      Promise.all(
        circles.map(async (c) => {
          const [actSnap, pollSnap] = await Promise.all([
            db.collection("circles").doc(c.id).collection("activity").get(),
            db.collection("circles").doc(c.id).collection("polls").get(),
          ]);
          return {
            circle: c,
            activities: actSnap.docs.map((d) => d.data() as Omit<ActivityEvent, "id">),
            polls: pollSnap.docs.map((d) => d.data() as Omit<CirclePoll, "id">),
          };
        })
      ),
      Promise.all(
        sharedLists.map(async (l) => {
          try {
            const agg = await db.collection("sharedLists").doc(l.id).collection("items").count().get();
            return agg.data().count;
          } catch {
            return 0;
          }
        })
      ),
    ]);

    // Determine date window
    const nowMs = Date.now();
    const daysCount =
      range === "7d" ? 7 : range === "30d" ? 30 : range === "90d" ? 90 : 90;
    const cutoffIso =
      range === "all"
        ? ""
        : new Date(nowMs - daysCount * 86400000).toISOString();
    const dateKeys = buildDateKeys(daysCount);
    const dateKeySet = new Set(dateKeys);

    // Index daily rollups
    const dailyByDate = new Map<string, DailyRollupDoc>();
    for (const d of dailySnap.docs) {
      const data = d.data() as DailyRollupDoc;
      const key = data.date || d.id;
      dailyByDate.set(key, data);
    }

    // Track retroactive daily active UIDs from entries.updatedAt + users.lastSeenAt + analyticsDaily
    const activeUidsByDay = new Map<string, Set<string>>();
    const ensureDaySet = (day: string) => {
      let s = activeUidsByDay.get(day);
      if (!s) {
        s = new Set<string>();
        activeUidsByDay.set(day, s);
      }
      return s;
    };

    for (const [day, doc] of dailyByDate.entries()) {
      const list = excludeOwner ? doc.nonOwnerActiveUids || [] : doc.activeUids || [];
      const set = ensureDaySet(day);
      for (const uid of list) {
        if (!excludeOwner || !ownerUids.has(uid)) set.add(uid);
      }
    }

    for (const u of filteredUsers) {
      const last = (u.lastSeenAt || u.updatedAt || u.createdAt || "").slice(0, 10);
      if (last) ensureDaySet(last).add(u.uid);
    }
    for (const e of entries) {
      const day = (e.updatedAt || e.createdAt || "").slice(0, 10);
      if (day) ensureDaySet(day).add(e.ownerId);
    }

    // DAU (today or last 24h), WAU (last 7d), MAU (last 30d)
    const last1Keys = buildDateKeys(1);
    const last7Keys = buildDateKeys(7);
    const last30Keys = buildDateKeys(30);
    const unionUids = (keys: string[]) => {
      const out = new Set<string>();
      for (const k of keys) {
        const s = activeUidsByDay.get(k);
        if (s) s.forEach((u) => out.add(u));
      }
      return out;
    };
    const dauSet = unionUids(last1Keys);
    // Also include anyone whose lastSeenAt was within the past 24 hours across midnight UTC
    const cutoff24h = nowMs - 86400000;
    for (const u of filteredUsers) {
      if (u.lastSeenAt && Date.parse(u.lastSeenAt) >= cutoff24h) {
        dauSet.add(u.uid);
      }
    }
    const wauSet = unionUids(last7Keys);
    const mauSet = unionUids(last30Keys);
    const dau = dauSet.size;
    const wau = Math.max(dau, wauSet.size);
    const mau = Math.max(wau, mauSet.size);
    const stickinessPct = mau > 0 ? Math.round((dau / mau) * 100) : 0;

    // Signups per day
    const signupsByDay = new Map<string, number>();
    let newUsersInRange = 0;
    let onboardingCompletedCount = 0;
    for (const u of filteredUsers) {
      if (u.onboardingCompleted) onboardingCompletedCount += 1;
      const day = (u.createdAt || "").slice(0, 10);
      if (day) signupsByDay.set(day, (signupsByDay.get(day) || 0) + 1);
      if (!cutoffIso || (u.createdAt || "") >= cutoffIso) {
        newUsersInRange += 1;
      }
    }

    // Invites funnel
    const invitesCreated = invites.length;
    const invitesRedeemed = invites.reduce((acc, inv) => acc + (inv.usedCount || 0), 0);
    const invitesWithRedemption = invites.filter((inv) => (inv.usedCount || 0) > 0).length;
    const inviteConversionPct =
      invitesCreated > 0 ? Math.round((invitesWithRedemption / invitesCreated) * 100) : 0;

    // Traffic, searches, features & API errors across selected range
    let totalPageViews = 0;
    let totalSearches = 0;
    let totalFeatureEvents = 0;
    let totalApiErrorsInRange = 0;
    const routeMap = new Map<string, number>();
    const featureMap = new Map<string, number>();
    const searchMap = new Map<string, number>();
    const apiErrRouteMap = new Map<string, number>();

    const relevantDailyDocs: [string, DailyRollupDoc][] =
      range === "all"
        ? Array.from(dailyByDate.entries())
        : Array.from(dailyByDate.entries()).filter(([day]) => dateKeySet.has(day));

    for (const [, doc] of relevantDailyDocs) {
      totalPageViews += excludeOwner ? doc.nonOwnerPageViews || 0 : doc.pageViews || 0;
      totalSearches += excludeOwner ? doc.nonOwnerSearches || 0 : doc.searches || 0;
      totalFeatureEvents += excludeOwner
        ? doc.nonOwnerFeatureEvents || 0
        : doc.featureEvents || 0;
      totalApiErrorsInRange += doc.apiErrors || 0;

      const rViews = excludeOwner ? doc.nonOwnerRouteViews || {} : doc.routeViews || {};
      for (const [k, v] of Object.entries(rViews)) {
        if (typeof v === "number" && v > 0) routeMap.set(k, (routeMap.get(k) || 0) + v);
      }

      const feats = excludeOwner ? doc.nonOwnerFeatures || {} : doc.features || {};
      for (const [k, v] of Object.entries(feats)) {
        if (typeof v === "number" && v > 0) featureMap.set(k, (featureMap.get(k) || 0) + v);
      }

      const sTerms = excludeOwner ? doc.nonOwnerSearchTerms || {} : doc.searchTerms || {};
      for (const [k, v] of Object.entries(sTerms)) {
        if (typeof v === "number" && v > 0) {
          const term = decodeSearchTerm(k);
          searchMap.set(term, (searchMap.get(term) || 0) + v);
        }
      }

      for (const [k, v] of Object.entries(doc.apiErrorsByRoute || {})) {
        if (typeof v === "number" && v > 0) {
          apiErrRouteMap.set(k, (apiErrRouteMap.get(k) || 0) + v);
        }
      }
    }

    const dailySeries: AnalyticsDailyPoint[] = dateKeys.map((day) => {
      const doc = dailyByDate.get(day);
      return {
        date: day,
        activeUsers: activeUidsByDay.get(day)?.size || 0,
        pageViews: doc ? (excludeOwner ? doc.nonOwnerPageViews || 0 : doc.pageViews || 0) : 0,
        signups: signupsByDay.get(day) || 0,
        searches: doc ? (excludeOwner ? doc.nonOwnerSearches || 0 : doc.searches || 0) : 0,
        apiErrors: doc?.apiErrors || 0,
      };
    });

    // Content & Library Intelligence + Per-User counters
    let moviesCount = 0;
    let seriesCount = 0;
    let totalEpisodesLogged = 0;
    let totalMinutes = 0;
    let totalRated = 0;
    let ratingSum = 0;

    const statusCounts: Record<WatchStatus, number> = {
      watching: 0,
      caught_up: 0,
      on_hold: 0,
      want_to_watch: 0,
      watched: 0,
      dropped: 0,
    };
    const ratingBuckets = new Map<number, number>();
    for (let r = 1; r <= 10; r++) ratingBuckets.set(r, 0);

    const genreCounts = new Map<string, number>();
    const titleAgg = new Map<
      string,
      {
        tmdbId: number;
        mediaType: "movie" | "tv";
        title: string;
        posterPath?: string;
        trackerCount: number;
        watchedCount: number;
        ratingSum: number;
        ratingCount: number;
      }
    >();

    const userEntryStats = new Map<
      string,
      { tracked: number; watched: number; episodes: number; rated: number }
    >();

    for (const e of entries) {
      if (e.mediaType === "movie") moviesCount += 1;
      else seriesCount += 1;

      if (e.status in statusCounts) {
        statusCounts[e.status] += 1;
      }

      const uStat = userEntryStats.get(e.ownerId) || {
        tracked: 0,
        watched: 0,
        episodes: 0,
        rated: 0,
      };
      uStat.tracked += 1;

      let epCount = 0;
      if (e.mediaType === "movie" && e.status === "watched") {
        uStat.watched += 1;
        totalMinutes += e.runtimeMinutes && e.runtimeMinutes > 0 ? e.runtimeMinutes : 110;
      } else if (e.mediaType === "tv") {
        if (e.status === "watched" || e.status === "caught_up") uStat.watched += 1;
        const regEps = (e.watchedEpisodes || []).filter(isRegularSeasonEpisodeKey).length;
        epCount =
          regEps > 0
            ? regEps
            : e.status === "watched" && e.airedEpisodesCount
              ? e.airedEpisodesCount
              : 0;
        uStat.episodes += epCount;
        totalEpisodesLogged += epCount;
        if (epCount > 0) {
          totalMinutes += epCount * (e.runtimeMinutes && e.runtimeMinutes > 0 ? e.runtimeMinutes : 45);
        }
      }

      if (typeof e.rating === "number" && e.rating > 0) {
        totalRated += 1;
        ratingSum += e.rating;
        uStat.rated += 1;
        const bucket = Math.min(10, Math.max(1, Math.round(e.rating)));
        ratingBuckets.set(bucket, (ratingBuckets.get(bucket) || 0) + 1);
      }

      userEntryStats.set(e.ownerId, uStat);

      for (const g of e.genres || []) {
        if (g) genreCounts.set(g, (genreCounts.get(g) || 0) + 1);
      }

      const tKey = `${e.mediaType}_${e.tmdbId}`;
      const cur = titleAgg.get(tKey) || {
        tmdbId: e.tmdbId,
        mediaType: e.mediaType,
        title: e.title,
        posterPath: e.posterPath,
        trackerCount: 0,
        watchedCount: 0,
        ratingSum: 0,
        ratingCount: 0,
      };
      cur.trackerCount += 1;
      if (e.status === "watched" || e.status === "caught_up") cur.watchedCount += 1;
      if (typeof e.rating === "number" && e.rating > 0) {
        cur.ratingSum += e.rating;
        cur.ratingCount += 1;
      }
      if (!cur.posterPath && e.posterPath) cur.posterPath = e.posterPath;
      titleAgg.set(tKey, cur);
    }

    const topTitles = Array.from(titleAgg.values())
      .map((t) => ({
        tmdbId: t.tmdbId,
        mediaType: t.mediaType,
        title: t.title,
        posterPath: t.posterPath || "",
        trackerCount: t.trackerCount,
        watchedCount: t.watchedCount,
        avgRating: t.ratingCount > 0 ? Number((t.ratingSum / t.ratingCount).toFixed(1)) : null,
      }))
      .sort(
        (a, b) =>
          b.trackerCount - a.trackerCount ||
          (b.avgRating ?? 0) - (a.avgRating ?? 0) ||
          a.title.localeCompare(b.title)
      )
      .slice(0, 15);

    // Followed people aggregation
    const peopleAgg = new Map<
      number,
      { personId: number; name: string; profilePath?: string; department: string; followers: number }
    >();
    const userFollowCount = new Map<string, number>();
    for (const f of follows) {
      userFollowCount.set(f.ownerId, (userFollowCount.get(f.ownerId) || 0) + 1);
      const cur = peopleAgg.get(f.personId) || {
        personId: f.personId,
        name: f.name,
        profilePath: f.profilePath,
        department: f.knownForDepartment || "Acting",
        followers: 0,
      };
      cur.followers += 1;
      peopleAgg.set(f.personId, cur);
    }

    const topFollowedPeople = Array.from(peopleAgg.values())
      .sort((a, b) => b.followers - a.followers || a.name.localeCompare(b.name))
      .slice(0, 12);

    // Social & Circle Health
    let totalActivityEvents = 0;
    let postsCount = 0;
    let recommendationsCount = 0;
    let spoilerPostsCount = 0;
    let reviewsCount = 0;
    let totalReactions = 0;
    let totalComments = 0;
    let totalPolls = 0;
    let totalPollVotes = 0;
    const actionMap = new Map<string, number>();

    const listsByCircle = new Map<string, number>();
    for (const l of sharedLists) {
      if (l.circleId) listsByCircle.set(l.circleId, (listsByCircle.get(l.circleId) || 0) + 1);
    }

    const circleRows: AnalyticsCircleRow[] = circleStatsList.map(
      ({ circle, activities, polls }) => {
        const scopedActs = excludeOwner
          ? activities.filter((a) => !ownerUids.has(a.actorId))
          : activities;

        let cPosts = 0;
        let cSpoilers = 0;
        let cReactions = 0;
        let cComments = 0;
        let lastAct: string | null = null;

        for (const a of scopedActs) {
          totalActivityEvents += 1;
          actionMap.set(a.action, (actionMap.get(a.action) || 0) + 1);
          if (a.action === "post") {
            postsCount += 1;
            cPosts += 1;
          } else if (a.action === "recommend") {
            recommendationsCount += 1;
            cPosts += 1;
          } else if (a.action === "reviewed" || a.action === "rated") {
            reviewsCount += 1;
          }
          if (a.isSpoiler) {
            spoilerPostsCount += 1;
            cSpoilers += 1;
          }
          let rCount = 0;
          if (a.reactions) {
            for (const uids of Object.values(a.reactions)) {
              if (Array.isArray(uids)) {
                rCount += excludeOwner
                  ? uids.filter((u) => !ownerUids.has(u)).length
                  : uids.length;
              }
            }
          }
          cReactions += rCount;
          totalReactions += rCount;
          const comm = a.commentsCount || 0;
          cComments += comm;
          totalComments += comm;
          if (a.createdAt && (!lastAct || a.createdAt > lastAct)) {
            lastAct = a.createdAt;
          }
        }

        let cVotes = 0;
        for (const p of polls) {
          totalPolls += 1;
          for (const opt of p.options || []) {
            const v = Array.isArray(opt.voterIds)
              ? excludeOwner
                ? opt.voterIds.filter((u) => !ownerUids.has(u)).length
                : opt.voterIds.length
              : 0;
            cVotes += v;
            totalPollVotes += v;
          }
          if (p.createdAt && (!lastAct || p.createdAt > lastAct)) {
            lastAct = p.createdAt;
          }
        }

        const memberCount = circle.memberIds?.length || 0;
        const maxMembers = circle.maxMembers || 15;
        return {
          id: circle.id,
          name: circle.name,
          memberCount,
          maxMembers,
          capacityPct: maxMembers > 0 ? Math.round((memberCount / maxMembers) * 100) : 0,
          activityCount: scopedActs.length,
          postsCount: cPosts,
          spoilerPostsCount: cSpoilers,
          reactionsCount: cReactions,
          commentsCount: cComments,
          pollsCount: polls.length,
          votesCount: cVotes,
          sharedListsCount: listsByCircle.get(circle.id) || 0,
          lastActivityAt: lastAct,
          createdAt: circle.createdAt,
        };
      }
    );

    circleRows.sort(
      (a, b) =>
        b.activityCount - a.activityCount ||
        b.memberCount - a.memberCount ||
        a.name.localeCompare(b.name)
    );

    const avgMembersPerCircle =
      circles.length > 0
        ? Number(
            (
              circles.reduce((acc, c) => acc + (c.memberIds?.length || 0), 0) / circles.length
            ).toFixed(1)
          )
        : 0;
    const avgCapacityPct =
      circleRows.length > 0
        ? Math.round(circleRows.reduce((acc, c) => acc + c.capacityPct, 0) / circleRows.length)
        : 0;
    const totalSharedListItems = listItemCounts.reduce((a, b) => a + b, 0);

    // Audience, Tech & Notifications
    const localeMap = new Map<string, number>();
    const regionMap = new Map<string, number>();
    const providerMap = new Map<number, number>();
    const authMap = new Map<string, number>();
    const themeMap = new Map<string, number>();
    const deviceMap = new Map<string, number>();

    const pushDevicesByUser = new Map<string, number>();
    for (const p of pushSubs) {
      pushDevicesByUser.set(p.ownerId, (pushDevicesByUser.get(p.ownerId) || 0) + 1);
    }

    let pwaInstalledCount = 0;
    let pushOptInUsers = 0;

    for (const u of filteredUsers) {
      const loc = u.language || "en-GB";
      localeMap.set(loc, (localeMap.get(loc) || 0) + 1);
      const reg = u.region || "GB";
      regionMap.set(reg, (regionMap.get(reg) || 0) + 1);
      for (const sid of u.streamingServiceIds || []) {
        if (typeof sid === "number" && sid > 0) {
          providerMap.set(sid, (providerMap.get(sid) || 0) + 1);
        }
      }
      const auth = u.authProvider || "google.com";
      authMap.set(auth, (authMap.get(auth) || 0) + 1);
      const theme = u.lastTheme || "unknown";
      themeMap.set(theme, (themeMap.get(theme) || 0) + 1);
      const dev = u.lastDevice || "unknown";
      deviceMap.set(dev, (deviceMap.get(dev) || 0) + 1);
      if (u.isPwa) pwaInstalledCount += 1;
      if (u.notificationPrefs?.pushEnabled || (pushDevicesByUser.get(u.uid) || 0) > 0) {
        pushOptInUsers += 1;
      }
    }

    const totalNotifs = notifs.length;
    const readNotifs = notifs.filter((n) => n.read).length;
    const notifCatMap = new Map<NotificationCategory, { total: number; read: number }>();
    for (const n of notifs) {
      const cur = notifCatMap.get(n.category) || { total: 0, read: 0 };
      cur.total += 1;
      if (n.read) cur.read += 1;
      notifCatMap.set(n.category, cur);
    }

    const notificationsByCategory = Array.from(notifCatMap.entries())
      .map(([category, v]) => ({
        category,
        total: v.total,
        read: v.read,
        readPct: v.total > 0 ? Math.round((v.read / v.total) * 100) : 0,
      }))
      .sort((a, b) => b.total - a.total);

    // Users Roster
    const userRows: AnalyticsUserRow[] = filteredUsers
      .map((u) => {
        const es = userEntryStats.get(u.uid) || {
          tracked: 0,
          watched: 0,
          episodes: 0,
          rated: 0,
        };
        const pDevs = pushDevicesByUser.get(u.uid) || 0;
        return {
          uid: u.uid,
          name: getEffectiveNickname(u, u.displayName || "Member"),
          role: u.role,
          circlesCount: u.circleIds?.length || 0,
          trackedEntries: es.tracked,
          watchedCount: es.watched,
          episodesLogged: es.episodes,
          ratedCount: es.rated,
          followedPeople: userFollowCount.get(u.uid) || 0,
          pushEnabled: Boolean(u.notificationPrefs?.pushEnabled || pDevs > 0),
          pushDevices: pDevs,
          onboardingCompleted: Boolean(u.onboardingCompleted),
          locale: u.language || "en-GB",
          region: u.region || "GB",
          device: (u.lastDevice === "mobile" || u.lastDevice === "desktop"
            ? u.lastDevice
            : "unknown") as AnalyticsUserRow["device"],
          isPwa: Boolean(u.isPwa),
          theme: (u.lastTheme === "dark" || u.lastTheme === "light"
            ? u.lastTheme
            : "unknown") as AnalyticsUserRow["theme"],
          authProvider: u.authProvider || "google.com",
          createdAt: u.createdAt,
          lastSeenAt: u.lastSeenAt || u.updatedAt || null,
        };
      })
      .sort((a, b) => (b.lastSeenAt || b.createdAt).localeCompare(a.lastSeenAt || a.createdAt));

    const cronRuns: AnalyticsCronRun[] = cronSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<AnalyticsCronRun, "id">),
    }));

    const totalUsersCount = filteredUsers.length;

    const payload: OwnerAnalyticsPayload = {
      generatedAt: new Date().toISOString(),
      range,
      excludeOwner,
      ownerUid: owner.uid,
      growth: {
        totalUsers: totalUsersCount,
        newUsersInRange,
        dau,
        wau,
        mau,
        stickinessPct,
        onboardingCompletedCount,
        onboardingRatePct:
          totalUsersCount > 0
            ? Math.round((onboardingCompletedCount / totalUsersCount) * 100)
            : 0,
        invitesCreated,
        invitesRedeemed,
        inviteConversionPct,
        dailySeries,
      },
      traffic: {
        totalPageViews,
        totalSearches,
        totalFeatureEvents,
        topRoutes: Array.from(routeMap.entries())
          .map(([route, views]) => ({ route, views }))
          .sort((a, b) => b.views - a.views)
          .slice(0, 14),
        featureAdoption: Array.from(featureMap.entries())
          .map(([feature, count]) => ({ feature, count }))
          .sort((a, b) => b.count - a.count)
          .slice(0, 16),
        topSearches: Array.from(searchMap.entries())
          .map(([query, count]) => ({ query, count }))
          .sort((a, b) => b.count - a.count)
          .slice(0, 20),
      },
      content: {
        totalEntries: entries.length,
        moviesCount,
        seriesCount,
        totalEpisodesLogged,
        totalWatchHours: Math.round(totalMinutes / 60),
        totalRated,
        avgGlobalRating: totalRated > 0 ? Number((ratingSum / totalRated).toFixed(2)) : null,
        statusBreakdown: (
          ["watching", "caught_up", "on_hold", "want_to_watch", "watched", "dropped"] as WatchStatus[]
        ).map((status) => ({ status, count: statusCounts[status] })),
        ratingHistogram: Array.from(ratingBuckets.entries()).map(([bucket, count]) => ({
          bucket: String(bucket),
          count,
        })),
        topTitles,
        topGenres: countMapToSorted(genreCounts, 12),
        topFollowedPeople,
      },
      social: {
        totalCircles: circles.length,
        avgMembersPerCircle,
        avgCapacityPct,
        totalActivityEvents,
        postsCount,
        recommendationsCount,
        spoilerPostsCount,
        reviewsCount,
        totalReactions,
        totalComments,
        totalPolls,
        totalPollVotes,
        totalSharedLists: sharedLists.length,
        totalSharedListItems,
        activityByAction: Array.from(actionMap.entries())
          .map(([action, count]) => ({ action, count }))
          .sort((a, b) => b.count - a.count),
        circles: circleRows,
      },
      audience: {
        locales: countMapToSorted(localeMap, 10),
        regions: countMapToSorted(regionMap, 12),
        streamingServices: Array.from(providerMap.entries())
          .map(([id, count]) => ({ id, count }))
          .sort((a, b) => b.count - a.count)
          .slice(0, 12),
        authProviders: countMapToSorted(authMap, 8),
        themes: countMapToSorted(themeMap, 4),
        devices: countMapToSorted(deviceMap, 4),
        pwaInstalledCount,
        pwaRatePct:
          totalUsersCount > 0 ? Math.round((pwaInstalledCount / totalUsersCount) * 100) : 0,
        pushOptInUsers,
        pushOptInPct:
          totalUsersCount > 0 ? Math.round((pushOptInUsers / totalUsersCount) * 100) : 0,
        totalPushDevices: pushSubs.length,
        totalNotifications: totalNotifs,
        unreadNotifications: totalNotifs - readNotifs,
        notificationReadRatePct:
          totalNotifs > 0 ? Math.round((readNotifs / totalNotifs) * 100) : 0,
        notificationsByCategory,
      },
      system: {
        users: userRows,
        cronRuns,
        totalApiErrorsInRange,
        apiErrorsByRoute: Array.from(apiErrRouteMap.entries())
          .map(([route, count]) => ({ route, count }))
          .sort((a, b) => b.count - a.count)
          .slice(0, 12),
        collectionCounts: {
          users: allUsers.length,
          circles: circles.length,
          entries: allEntries.length,
          sharedLists: sharedLists.length,
          followedPeople: allFollows.length,
          notifications: allNotifs.length,
          pushSubscriptions: pushSnap.size,
          invites: invites.length,
          analyticsDailyDocs: dailySnap.size,
        },
      },
    };

    return NextResponse.json(payload);
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("GET /api/admin/analytics error:", err);
    void recordApiError("admin_analytics");
    return NextResponse.json({ error: "Failed to load owner analytics." }, { status: 500 });
  }
}
