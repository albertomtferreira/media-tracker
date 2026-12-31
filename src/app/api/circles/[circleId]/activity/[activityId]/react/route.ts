import { NextResponse } from "next/server";
import { AuthError, getAdminDb, verifyRequestAuth } from "@/lib/firebase-admin";
import { dispatchNotification } from "@/lib/notifications-server";
import { ACTIVITY_REACTIONS } from "@/lib/tracking";
import type { ActivityEvent, Circle } from "@/lib/types";

const ALLOWED_EMOJIS = new Set<string>(ACTIVITY_REACTIONS);
const DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export async function POST(
  request: Request,
  context: { params: Promise<{ circleId: string; activityId: string }> }
) {
  try {
    const decoded = await verifyRequestAuth(request);
    const { circleId, activityId } = await context.params;

    if (!DOC_ID_RE.test(circleId) || !DOC_ID_RE.test(activityId)) {
      return NextResponse.json({ error: "Invalid parameters." }, { status: 400 });
    }

    const body = (await request.json().catch(() => ({}))) as { emoji?: string };
    const emoji = typeof body.emoji === "string" ? body.emoji.trim() : "";
    if (!ALLOWED_EMOJIS.has(emoji)) {
      return NextResponse.json({ error: "Unsupported reaction emoji." }, { status: 400 });
    }

    const db = getAdminDb();
    const circleRef = db.collection("circles").doc(circleId);
    const activityRef = circleRef.collection("activity").doc(activityId);

    const outcome = await db.runTransaction(async (tx) => {
      const [circleSnap, actSnap] = await Promise.all([
        tx.get(circleRef),
        tx.get(activityRef),
      ]);

      if (!circleSnap.exists) {
        return { ok: false as const, status: 404, error: "Circle not found." };
      }
      const circle = circleSnap.data() as Omit<Circle, "id">;
      if (!circle.memberIds.includes(decoded.uid)) {
        return { ok: false as const, status: 403, error: "Not a member of this circle." };
      }

      if (!actSnap.exists) {
        return { ok: false as const, status: 404, error: "Activity item not found." };
      }

      const activity = actSnap.data() as Omit<ActivityEvent, "id">;
      const reactions: Record<string, string[]> = { ...(activity.reactions || {}) };
      const reactionNames: Record<string, string> = { ...(activity.reactionNames || {}) };
      const callerName =
        circle.memberProfiles?.[decoded.uid]?.displayName ||
        decoded.name ||
        "Circle member";

      const currentUids = Array.isArray(reactions[emoji]) ? [...reactions[emoji]] : [];
      const alreadyReacted = currentUids.includes(decoded.uid);
      const nextUids = alreadyReacted
        ? currentUids.filter((u) => u !== decoded.uid)
        : [...currentUids, decoded.uid];

      if (nextUids.length === 0) {
        delete reactions[emoji];
      } else {
        reactions[emoji] = nextUids;
      }

      const stillHasAnyReaction = Object.values(reactions).some((uids) =>
        uids.includes(decoded.uid)
      );
      if (stillHasAnyReaction) {
        reactionNames[decoded.uid] = callerName;
      } else {
        delete reactionNames[decoded.uid];
      }

      tx.update(activityRef, { reactions, reactionNames });

      return {
        ok: true as const,
        added: !alreadyReacted,
        authorStillInCircle: circle.memberIds.includes(activity.actorId),
        reactions,
        circleName: circle.name,
        callerName,
        activity,
      };
    });

    if (!outcome.ok) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.status });
    }

    // Notify the activity author ONLY if they are still a member of this circle
    if (
      outcome.added &&
      outcome.authorStillInCircle &&
      outcome.activity.actorId !== decoded.uid
    ) {
      await dispatchNotification({
        recipientId: outcome.activity.actorId,
        category: "activity_interaction",
        title: `${outcome.callerName} reacted ${emoji}`,
        body: `${outcome.callerName} reacted ${emoji} to your activity on "${outcome.activity.title}" in ${outcome.circleName}.`,
        titleKey: "notif.msg.react.title",
        titleParams: { actor: outcome.callerName, emoji },
        bodyKey: "notif.msg.react.body",
        bodyParams: {
          actor: outcome.callerName,
          emoji,
          title: outcome.activity.title,
          circle: outcome.circleName,
        },
        url: "/circle",
        posterPath: outcome.activity.posterPath || "",
        actorName: outcome.callerName,
        tmdbId: outcome.activity.tmdbId,
        mediaType: outcome.activity.mediaType,
      });
    }

    return NextResponse.json({
      ok: true,
      added: outcome.added,
      reactions: outcome.reactions,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST activity react error:", err);
    return NextResponse.json(
      { error: "Failed to toggle reaction." },
      { status: 500 }
    );
  }
}
