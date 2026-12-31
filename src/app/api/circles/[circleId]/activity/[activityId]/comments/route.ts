import { NextResponse } from "next/server";
import { AuthError, getAdminDb, verifyRequestAuth } from "@/lib/firebase-admin";
import { dispatchNotification } from "@/lib/notifications-server";
import type { ActivityComment, ActivityEvent, Circle } from "@/lib/types";

const DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export async function GET(
  request: Request,
  context: { params: Promise<{ circleId: string; activityId: string }> }
) {
  try {
    const decoded = await verifyRequestAuth(request);
    const { circleId, activityId } = await context.params;
    if (!DOC_ID_RE.test(circleId) || !DOC_ID_RE.test(activityId)) {
      return NextResponse.json({ error: "Invalid parameters." }, { status: 400 });
    }

    const db = getAdminDb();
    const circleSnap = await db.collection("circles").doc(circleId).get();
    if (!circleSnap.exists) {
      return NextResponse.json({ error: "Circle not found." }, { status: 404 });
    }
    const circle = circleSnap.data() as Omit<Circle, "id">;
    if (!circle.memberIds.includes(decoded.uid)) {
      return NextResponse.json({ error: "Not a member of this circle." }, { status: 403 });
    }

    const commentsSnap = await db
      .collection("circles")
      .doc(circleId)
      .collection("activity")
      .doc(activityId)
      .collection("comments")
      .orderBy("createdAt", "asc")
      .limit(50)
      .get();

    const comments: ActivityComment[] = commentsSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<ActivityComment, "id">),
    }));

    return NextResponse.json({ comments });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("GET activity comments error:", err);
    return NextResponse.json({ error: "Failed to load replies." }, { status: 500 });
  }
}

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

    const body = (await request.json().catch(() => ({}))) as { text?: string };
    const text = typeof body.text === "string" ? body.text.trim().slice(0, 280) : "";
    if (!text) {
      return NextResponse.json({ error: "Reply message cannot be empty." }, { status: 400 });
    }

    const db = getAdminDb();
    const circleRef = db.collection("circles").doc(circleId);
    const activityRef = circleRef.collection("activity").doc(activityId);
    const commentRef = activityRef.collection("comments").doc();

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
      const currentCount = typeof activity.commentsCount === "number" ? activity.commentsCount : 0;
      if (currentCount >= 50) {
        return {
          ok: false as const,
          status: 400,
          error: "Maximum of 50 replies per activity item reached.",
        };
      }

      const memberProfile = circle.memberProfiles?.[decoded.uid];
      const authorName = (
        memberProfile?.displayName ||
        decoded.name ||
        "Circle member"
      ).slice(0, 80);
      const authorPhotoURL = (memberProfile?.photoURL || "").slice(0, 500);
      const now = new Date().toISOString();

      const commentData: Omit<ActivityComment, "id"> = {
        authorId: decoded.uid,
        authorName,
        authorPhotoURL,
        text,
        createdAt: now,
      };

      const nextCount = currentCount + 1;
      tx.set(commentRef, commentData);
      tx.update(activityRef, { commentsCount: nextCount });

      return {
        ok: true as const,
        comment: { id: commentRef.id, ...commentData },
        authorStillInCircle: circle.memberIds.includes(activity.actorId),
        circleName: circle.name,
        authorName,
        activity,
      };
    });

    if (!outcome.ok) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.status });
    }

    // Notify the activity author ONLY if they are still a member of this circle
    if (outcome.authorStillInCircle && outcome.activity.actorId !== decoded.uid) {
      await dispatchNotification({
        recipientId: outcome.activity.actorId,
        category: "activity_interaction",
        title: `${outcome.authorName} replied on ${outcome.activity.title}`,
        body: `"${text.slice(0, 140)}" — in ${outcome.circleName}`,
        titleKey: "notif.msg.reply.title",
        titleParams: { actor: outcome.authorName, title: outcome.activity.title },
        bodyKey: "notif.msg.reply.body",
        bodyParams: { text: text.slice(0, 140), circle: outcome.circleName },
        url: "/circle",
        posterPath: outcome.activity.posterPath || "",
        actorName: outcome.authorName,
        tmdbId: outcome.activity.tmdbId,
        mediaType: outcome.activity.mediaType,
      });
    }

    return NextResponse.json({ comment: outcome.comment }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST activity comment error:", err);
    return NextResponse.json({ error: "Failed to post reply." }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ circleId: string; activityId: string }> }
) {
  try {
    const decoded = await verifyRequestAuth(request);
    const { circleId, activityId } = await context.params;
    const { searchParams } = new URL(request.url);
    const commentId = (searchParams.get("commentId") || "").trim();

    if (
      !DOC_ID_RE.test(circleId) ||
      !DOC_ID_RE.test(activityId) ||
      !DOC_ID_RE.test(commentId)
    ) {
      return NextResponse.json({ error: "Invalid parameters." }, { status: 400 });
    }

    const db = getAdminDb();
    const circleRef = db.collection("circles").doc(circleId);
    const activityRef = circleRef.collection("activity").doc(activityId);
    const commentRef = activityRef.collection("comments").doc(commentId);

    const outcome = await db.runTransaction(async (tx) => {
      const [circleSnap, actSnap, commentSnap] = await Promise.all([
        tx.get(circleRef),
        tx.get(activityRef),
        tx.get(commentRef),
      ]);

      if (!circleSnap.exists) {
        return { ok: false as const, status: 404, error: "Circle not found." };
      }
      const circle = circleSnap.data() as Omit<Circle, "id">;
      if (!circle.memberIds.includes(decoded.uid)) {
        return { ok: false as const, status: 403, error: "Not a member of this circle." };
      }
      if (!commentSnap.exists) {
        return { ok: false as const, status: 404, error: "Reply not found." };
      }

      const comment = commentSnap.data() as Omit<ActivityComment, "id">;
      const isAdmin =
        circle.ownerId === decoded.uid ||
        (Array.isArray(circle.adminIds) && circle.adminIds.includes(decoded.uid));
      const isActivityAuthor =
        actSnap.exists && (actSnap.data() as { actorId?: string }).actorId === decoded.uid;

      if (comment.authorId !== decoded.uid && !isAdmin && !isActivityAuthor) {
        return {
          ok: false as const,
          status: 403,
          error: "Only the reply author or a circle admin can delete this reply.",
        };
      }

      tx.delete(commentRef);
      if (actSnap.exists) {
        const currentCount = Number(
          (actSnap.data() as { commentsCount?: number }).commentsCount || 0
        );
        tx.update(activityRef, { commentsCount: Math.max(0, currentCount - 1) });
      }

      return { ok: true as const };
    });

    if (!outcome.ok) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.status });
    }

    return NextResponse.json({ deleted: true, commentId });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("DELETE activity comment error:", err);
    return NextResponse.json({ error: "Failed to delete reply." }, { status: 500 });
  }
}
