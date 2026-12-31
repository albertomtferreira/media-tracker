import { NextResponse } from "next/server";
import { AuthError, getAdminDb, verifyRequestAuth } from "@/lib/firebase-admin";
import { dispatchNotification } from "@/lib/notifications-server";
import type { Circle, CirclePoll, CirclePollOption, MediaType } from "@/lib/types";

const DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export async function GET(
  request: Request,
  context: { params: Promise<{ circleId: string }> }
) {
  try {
    const decoded = await verifyRequestAuth(request);
    const { circleId } = await context.params;
    if (!DOC_ID_RE.test(circleId)) {
      return NextResponse.json({ error: "Invalid circleId." }, { status: 400 });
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

    const pollsSnap = await db
      .collection("circles")
      .doc(circleId)
      .collection("polls")
      .orderBy("createdAt", "desc")
      .limit(10)
      .get();

    const polls: CirclePoll[] = pollsSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<CirclePoll, "id">),
    }));

    return NextResponse.json({ polls });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("GET circle polls error:", err);
    return NextResponse.json({ error: "Failed to load polls." }, { status: 500 });
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ circleId: string }> }
) {
  try {
    const decoded = await verifyRequestAuth(request);
    const { circleId } = await context.params;
    if (!DOC_ID_RE.test(circleId)) {
      return NextResponse.json({ error: "Invalid circleId." }, { status: 400 });
    }

    const body = (await request.json().catch(() => ({}))) as {
      title?: string;
      options?: {
        tmdbId?: number;
        mediaType?: MediaType;
        title?: string;
        posterPath?: string | null;
        releaseYear?: string;
        tmdbRating?: number;
      }[];
    };

    const pollTitle = (
      typeof body.title === "string" ? body.title.trim() : ""
    ).slice(0, 80) || "Movie Night Poll";
    const rawOptions = Array.isArray(body.options) ? body.options : [];
    const seenOptionIds = new Set<string>();
    const options: CirclePollOption[] = [];

    for (const opt of rawOptions) {
      if (!opt || typeof opt !== "object") continue;
      const tmdbId = Number(opt.tmdbId);
      const mediaType = opt.mediaType;
      const title = (typeof opt.title === "string" ? opt.title.trim() : "").slice(0, 200);
      if (
        !Number.isInteger(tmdbId) ||
        tmdbId <= 0 ||
        tmdbId > 999999999 ||
        (mediaType !== "movie" && mediaType !== "tv") ||
        !title
      ) {
        continue;
      }
      const optId = `${mediaType}_${tmdbId}`;
      if (seenOptionIds.has(optId)) continue;
      seenOptionIds.add(optId);
      const rawRating = Number(opt.tmdbRating);
      options.push({
        id: optId,
        tmdbId,
        mediaType,
        title,
        posterPath: typeof opt.posterPath === "string" ? opt.posterPath.slice(0, 300) : "",
        releaseYear: typeof opt.releaseYear === "string" ? opt.releaseYear.slice(0, 10) : "",
        tmdbRating:
          Number.isFinite(rawRating) && rawRating >= 0 && rawRating <= 10 ? rawRating : 0,
        voterIds: [],
      });
      if (options.length >= 5) break;
    }

    if (options.length < 2) {
      return NextResponse.json(
        { error: "Pick at least 2 titles to create a Movie Night poll." },
        { status: 400 }
      );
    }

    const db = getAdminDb();
    const circleRef = db.collection("circles").doc(circleId);
    const circleSnap = await circleRef.get();
    if (!circleSnap.exists) {
      return NextResponse.json({ error: "Circle not found." }, { status: 404 });
    }
    const circle = circleSnap.data() as Omit<Circle, "id">;
    if (!circle.memberIds.includes(decoded.uid)) {
      return NextResponse.json({ error: "Not a member of this circle." }, { status: 403 });
    }

    const now = new Date().toISOString();
    const creatorName = (
      circle.memberProfiles?.[decoded.uid]?.displayName ||
      decoded.name ||
      "Circle member"
    ).slice(0, 80);

    const pollRef = circleRef.collection("polls").doc();
    const pollData: Omit<CirclePoll, "id"> = {
      circleId,
      title: pollTitle,
      createdBy: decoded.uid,
      createdByName: creatorName,
      status: "open",
      options,
      createdAt: now,
      updatedAt: now,
    };

    await pollRef.set(pollData);

    // Notify other circle members about the new Movie Night poll
    await Promise.all(
      circle.memberIds
        .filter((uid) => uid !== decoded.uid)
        .map((uid) =>
          dispatchNotification({
            recipientId: uid,
            category: "shared_list",
            title: `Vote now: ${pollTitle}`,
            body: `${creatorName} started a Watch Tonight poll in ${circle.name} (${options.map((o) => o.title).slice(0, 3).join(", ")}).`,
            titleKey: "notif.msg.poll.title",
            titleParams: { title: pollTitle },
            bodyKey: "notif.msg.poll.body",
            bodyParams: {
              actor: creatorName,
              circle: circle.name,
              options: options.map((o) => o.title).slice(0, 3).join(", "),
            },
            url: "/tonight",
            posterPath: options[0]?.posterPath || "",
            actorName: creatorName,
          })
        )
    );

    return NextResponse.json({ poll: { id: pollRef.id, ...pollData } }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST circle polls error:", err);
    return NextResponse.json({ error: "Failed to create poll." }, { status: 500 });
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ circleId: string }> }
) {
  try {
    const decoded = await verifyRequestAuth(request);
    const { circleId } = await context.params;
    if (!DOC_ID_RE.test(circleId)) {
      return NextResponse.json({ error: "Invalid circleId." }, { status: 400 });
    }

    const body = (await request.json().catch(() => ({}))) as {
      pollId?: string;
      optionId?: string;
      status?: "open" | "closed";
    };

    const pollId = typeof body.pollId === "string" ? body.pollId.trim() : "";
    if (!DOC_ID_RE.test(pollId)) {
      return NextResponse.json({ error: "Invalid pollId." }, { status: 400 });
    }

    const db = getAdminDb();
    const circleRef = db.collection("circles").doc(circleId);
    const pollRef = circleRef.collection("polls").doc(pollId);

    const outcome = await db.runTransaction(async (tx) => {
      const [circleSnap, pollSnap] = await Promise.all([
        tx.get(circleRef),
        tx.get(pollRef),
      ]);

      if (!circleSnap.exists) {
        return { ok: false as const, status: 404, error: "Circle not found." };
      }
      const circle = circleSnap.data() as Omit<Circle, "id">;
      if (!circle.memberIds.includes(decoded.uid)) {
        return { ok: false as const, status: 403, error: "Not a member of this circle." };
      }
      if (!pollSnap.exists) {
        return { ok: false as const, status: 404, error: "Poll not found." };
      }

      const poll = pollSnap.data() as Omit<CirclePoll, "id">;
      const now = new Date().toISOString();

      if (body.status === "open" || body.status === "closed") {
        const isAdmin =
          circle.ownerId === decoded.uid ||
          (Array.isArray(circle.adminIds) && circle.adminIds.includes(decoded.uid));
        if (poll.createdBy !== decoded.uid && !isAdmin) {
          return {
            ok: false as const,
            status: 403,
            error: "Only the poll creator or a circle admin can close or reopen this poll.",
          };
        }
        tx.update(pollRef, { status: body.status, updatedAt: now });
        return { ok: true as const, status: body.status };
      }

      const optionId = typeof body.optionId === "string" ? body.optionId.trim() : "";
      if (!optionId) {
        return { ok: false as const, status: 400, error: "optionId is required to vote." };
      }
      if (poll.status !== "open") {
        return { ok: false as const, status: 400, error: "This poll is closed." };
      }

      let found = false;
      const nextOptions = poll.options.map((opt) => {
        if (opt.id !== optionId) return opt;
        found = true;
        const alreadyVoted = opt.voterIds.includes(decoded.uid);
        return {
          ...opt,
          voterIds: alreadyVoted
            ? opt.voterIds.filter((u) => u !== decoded.uid)
            : [...opt.voterIds, decoded.uid],
        };
      });

      if (!found) {
        return { ok: false as const, status: 404, error: "Poll option not found." };
      }

      tx.update(pollRef, { options: nextOptions, updatedAt: now });
      return { ok: true as const, options: nextOptions };
    });

    if (!outcome.ok) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.status });
    }
    return NextResponse.json(outcome);
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("PATCH circle polls error:", err);
    return NextResponse.json({ error: "Failed to update poll." }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ circleId: string }> }
) {
  try {
    const decoded = await verifyRequestAuth(request);
    const { circleId } = await context.params;
    const { searchParams } = new URL(request.url);
    const pollId = (searchParams.get("pollId") || "").trim();

    if (!DOC_ID_RE.test(circleId) || !DOC_ID_RE.test(pollId)) {
      return NextResponse.json({ error: "Invalid parameters." }, { status: 400 });
    }

    const db = getAdminDb();
    const circleRef = db.collection("circles").doc(circleId);
    const pollRef = circleRef.collection("polls").doc(pollId);

    const [circleSnap, pollSnap] = await Promise.all([circleRef.get(), pollRef.get()]);
    if (!circleSnap.exists) {
      return NextResponse.json({ error: "Circle not found." }, { status: 404 });
    }
    const circle = circleSnap.data() as Omit<Circle, "id">;
    if (!circle.memberIds.includes(decoded.uid)) {
      return NextResponse.json({ error: "Not a member of this circle." }, { status: 403 });
    }
    if (!pollSnap.exists) {
      return NextResponse.json({ error: "Poll not found." }, { status: 404 });
    }

    const poll = pollSnap.data() as Omit<CirclePoll, "id">;
    const isAdmin =
      circle.ownerId === decoded.uid ||
      (Array.isArray(circle.adminIds) && circle.adminIds.includes(decoded.uid));
    if (poll.createdBy !== decoded.uid && !isAdmin) {
      return NextResponse.json(
        { error: "Only the poll creator or a circle admin can delete this poll." },
        { status: 403 }
      );
    }

    await pollRef.delete();
    return NextResponse.json({ deleted: true, pollId });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("DELETE circle polls error:", err);
    return NextResponse.json({ error: "Failed to delete poll." }, { status: 500 });
  }
}
