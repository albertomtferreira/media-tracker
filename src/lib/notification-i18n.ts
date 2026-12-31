import type { I18nKey } from "./i18n";
import type { AppNotification } from "./types";

type TranslateFn = (key: I18nKey, params?: Record<string, string | number>) => string;

function localizeLegacyTitle(raw: string, t: TranslateFn): string {
  const s = raw.trim();
  if (!s) return raw;

  if (s === "ReelCircle Test Notification") {
    return t("notif.msg.test.title");
  }

  let m = s.match(/^(.+?) reacted (.+)$/);
  if (m) return t("notif.msg.react.title", { actor: m[1], emoji: m[2] });

  m = s.match(/^(.+?) replied on (.+)$/);
  if (m) return t("notif.msg.reply.title", { actor: m[1], title: m[2] });

  m = s.match(/^(.+?) recommended (.+)$/);
  if (m) return t("notif.msg.postRecommend.title", { actor: m[1], title: m[2] });

  m = s.match(/^(.+?) posted in (.+)$/);
  if (m) return t("notif.msg.post.title", { actor: m[1], circle: m[2] });

  m = s.match(/^(.+?) joined (.+)$/);
  if (m) return t("notif.msg.joined.title", { actor: m[1], circle: m[2] });

  m = s.match(/^Added to (.+)$/);
  if (m) return t("notif.msg.listAdded.title", { list: m[1] });

  m = s.match(/^New shared list: (.+)$/);
  if (m) return t("notif.msg.listCreated.title", { list: m[1] });

  m = s.match(/^Watched together: (.+)$/);
  if (m) return t("notif.msg.watchedTogether.title", { title: m[1] });

  m = s.match(/^Vote now: (.+)$/);
  if (m) return t("notif.msg.poll.title", { title: m[1] });

  m = s.match(/^New episode: (.+)$/);
  if (m) return t("notif.msg.epSingle.title", { title: m[1] });

  m = s.match(/^(.+?): (\d+) new episodes out$/);
  if (m) return t("notif.msg.epBatch.title", { title: m[1], n: m[2] });

  m = s.match(/^Premieres tomorrow: (.+)$/);
  if (m) return t("notif.msg.premiereTv.title", { title: m[1] });

  m = s.match(/^Releases tomorrow: (.+)$/);
  if (m) return t("notif.msg.premiereMovie.title", { title: m[1] });

  m = s.match(/^Now streaming: (.+?) \(([^()]+)\)$/);
  if (m) return t("notif.msg.personStreaming.title", { title: m[1], person: m[2] });

  m = s.match(/^Now streaming: (.+)$/);
  if (m) return t("notif.msg.streaming.title", { title: m[1] });

  m = s.match(/^Out today: (.+?) \(([^()]+)\)$/);
  if (m) return t("notif.msg.personToday.title", { title: m[1], person: m[2] });

  m = s.match(/^Out tomorrow: (.+?) \(([^()]+)\)$/);
  if (m) return t("notif.msg.personTomorrow.title", { title: m[1], person: m[2] });

  m = s.match(/^New project: (.+?) in (.+)$/);
  if (m) return t("notif.msg.personProjectOne.title", { person: m[1], title: m[2] });

  m = s.match(/^(.+?): (\d+) new upcoming projects$/);
  if (m) return t("notif.msg.personProjectMany.title", { person: m[1], n: m[2] });

  m = s.match(/^(.+?) on (.+)$/);
  if (m) return t("notif.msg.friendReview.title", { actor: m[1], title: m[2] });

  return raw;
}

function localizeLegacyBody(raw: string, t: TranslateFn): string {
  const s = raw.trim();
  if (!s) return raw;

  if (
    s ===
    "Notifications are working! You'll see new episodes, streaming drops, and circle updates here."
  ) {
    return t("notif.msg.test.body");
  }

  let m = s.match(/^(.+?) reacted (.+?) to your activity on "(.+?)" in (.+?)\.$/);
  if (m) {
    return t("notif.msg.react.body", {
      actor: m[1],
      emoji: m[2],
      title: m[3],
      circle: m[4],
    });
  }

  m = s.match(/^"([\s\S]+)" — in (.+)$/);
  if (m) return t("notif.msg.reply.body", { text: m[1], circle: m[2] });

  m = s.match(/^Contains spoilers — open (.+?) to reveal\.$/);
  if (m) return t("notif.msg.postSpoiler.body", { circle: m[1] });

  m = s.match(/^Recommended (.+?) in (.+?)\.$/);
  if (m) return t("notif.msg.postRecommend.body", { title: m[1], circle: m[2] });

  m = s.match(/^(.+?) rated it ([0-9.]+)\/10 and posted a review for (.+?)\.$/);
  if (m) {
    return t("notif.msg.friendReview.ratedAndReviewed", {
      actor: m[1],
      rating: m[2],
      title: m[3],
    });
  }

  m = s.match(/^(.+?) rated it ([0-9.]+)\/10 for (.+?)\.$/);
  if (m) return t("notif.msg.friendReview.rated", { actor: m[1], rating: m[2], title: m[3] });

  m = s.match(/^(.+?) posted a review for (.+?)\.$/);
  if (m) return t("notif.msg.friendReview.reviewed", { actor: m[1], title: m[2] });

  m = s.match(/^(.+?) updated their log for (.+?)\.$/);
  if (m) return t("notif.msg.friendReview.updated", { actor: m[1], title: m[2] });

  m = s.match(/^(.+?) added "(.+?)" to (.+?)\.$/);
  if (m) return t("notif.msg.listAdded.body", { actor: m[1], title: m[2], list: m[3] });

  m = s.match(/^(.+?) invited you to the collaborative list "(.+?)"\.$/);
  if (m) return t("notif.msg.listCreated.body", { actor: m[1], list: m[2] });

  m = s.match(/^(.+?) marked "(.+?)" as watched for you from "(.+?)"\.$/);
  if (m) return t("notif.msg.watchedTogether.body", { actor: m[1], title: m[2], list: m[3] });

  m = s.match(/^(.+?) redeemed invite code (.+?) to join "(.+?)"\.$/);
  if (m) return t("notif.msg.joined.body", { actor: m[1], code: m[2], circle: m[3] });

  m = s.match(/^(.+?) started a Watch Tonight poll in (.+?) \((.+)\)\.$/);
  if (m) return t("notif.msg.poll.body", { actor: m[1], circle: m[2], options: m[3] });

  m = s.match(/^(S\d+E\d+) "(.+?)" is out now\.$/);
  if (m) return t("notif.msg.epSingle.body", { ep: m[1], name: m[2] });

  m = s.match(/^Season (\d+) dropped (\d+) episodes — ready in your Up Next queue\.$/);
  if (m) return t("notif.msg.epBatch.body", { season: m[1], n: m[2] });

  m = s.match(/^Season (\d+) begins tomorrow \((.+?)\)\.$/);
  if (m) return t("notif.msg.premiereTv.body", { season: m[1], date: m[2] });

  m = s.match(/^"(.+?)" from your Want to Watch list releases tomorrow\.$/);
  if (m) return t("notif.msg.premiereMovie.body", { title: m[1] });

  m = s.match(/^Available to stream in (.+?) on (.+?)\.$/);
  if (m) return t("notif.msg.streaming.body", { region: m[1], providers: m[2] });

  m = s.match(/^(.+?) \(([^()]+)\) — (?:TV series|movie) releases today\.$/);
  if (m) return t("notif.msg.personReleaseToday.body", { person: m[1], role: m[2] });

  m = s.match(/^(.+?) \(([^()]+)\) — (?:TV series|movie) releases tomorrow \((.+?)\)\.$/);
  if (m) {
    return t("notif.msg.personReleaseTomorrow.body", {
      person: m[1],
      role: m[2],
      date: m[3],
    });
  }

  m = s.match(/^Added to TMDB credits: (.+?)\.$/);
  if (m) return t("notif.msg.personProjectMany.body", { titles: m[1] });

  m = s.match(/^(.+?)'s (?:series|film) is now on (.+?) in (.+?)\.$/);
  if (m) return t("notif.msg.personStreaming.body", { person: m[1], providers: m[2], region: m[3] });

  return raw;
}

/**
 * Renders a notification's title and body in the user's currently active UI locale.
 * Uses structured i18n keys (`titleKey`/`bodyKey`) when present, and gracefully
 * translates previously stored English notifications so existing inbox items localize too.
 */
export function localizeNotification(
  n: Pick<AppNotification, "title" | "body" | "titleKey" | "titleParams" | "bodyKey" | "bodyParams">,
  t: TranslateFn
): { title: string; body: string } {
  const title = n.titleKey
    ? t(n.titleKey as I18nKey, n.titleParams)
    : localizeLegacyTitle(n.title || "", t);
  const body = n.bodyKey
    ? t(n.bodyKey as I18nKey, n.bodyParams)
    : localizeLegacyBody(n.body || "", t);
  return { title, body };
}
