import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { AuthError, getAdminDb, verifyRequestAuth } from "@/lib/firebase-admin";
import type { Circle, SharedList } from "@/lib/types";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ circleId: string }> }
) {
  try {
    const decoded = await verifyRequestAuth(request);
    const { circleId } = await context.params;
    const body = (await request.json().catch(() => ({}))) as {
      targetUid?: string;
      action?: "promote" | "demote";
    };

    const targetUid = (body.targetUid || "").trim();
    const action = body.action;
    if (!targetUid || (action !== "promote" && action !== "demote")) {
      return NextResponse.json({ error: "Invalid member action" }, { status: 400 });
    }

    const db = getAdminDb();
    const circleRef = db.collection("circles").doc(circleId);

    const outcome = await db.runTransaction(async (tx) => {
      const snap = await tx.get(circleRef);
      if (!snap.exists) {
        return { ok: false as const, status: 404, error: "Circle not found" };
      }
      const circle = snap.data() as Omit<Circle, "id">;
      if (!circle.adminIds.includes(decoded.uid)) {
        return {
          ok: false as const,
          status: 403,
          error: "Only circle admins can change roles.",
        };
      }
      if (!circle.memberIds.includes(targetUid)) {
        return { ok: false as const, status: 404, error: "User is not in this circle." };
      }
      if (targetUid === circle.ownerId && action === "demote") {
        return {
          ok: false as const,
          status: 400,
          error: "The circle creator cannot be demoted.",
        };
      }

      const now = new Date().toISOString();
      const nextAdminIds =
        action === "promote"
          ? Array.from(new Set([...circle.adminIds, targetUid]))
          : circle.adminIds.filter((id) => id !== targetUid);

      const updates: Record<string, unknown> = {
        adminIds:
          action === "promote"
            ? FieldValue.arrayUnion(targetUid)
            : FieldValue.arrayRemove(targetUid),
        updatedAt: now,
      };
      if (circle.memberProfiles?.[targetUid]) {
        updates[`memberProfiles.${targetUid}.role`] =
          action === "promote" ? "admin" : "member";
      }

      tx.update(circleRef, updates);
      return { ok: true as const, adminIds: nextAdminIds };
    });

    if (!outcome.ok) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.status });
    }
    return NextResponse.json({ ok: true, adminIds: outcome.adminIds });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("circles/[circleId]/members PATCH error:", err);
    return NextResponse.json({ error: "Failed to update member role" }, { status: 500 });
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
    const body = (await request.json().catch(() => ({}))) as { targetUid?: string };
    const targetUid = (
      searchParams.get("uid") ||
      (typeof body.targetUid === "string" ? body.targetUid : "")
    ).trim();

    if (!targetUid) {
      return NextResponse.json(
        { error: "targetUid is required." },
        { status: 400 }
      );
    }

    const db = getAdminDb();
    const circleRef = db.collection("circles").doc(circleId);
    const userRef = db.collection("users").doc(targetUid);
    const now = new Date().toISOString();

    // Atomically remove member from circle and user's circleIds using a transaction
    const outcome = await db.runTransaction(async (tx) => {
      const snap = await tx.get(circleRef);
      if (!snap.exists) {
        return { ok: false as const, status: 404, error: "Circle not found" };
      }
      const circle = snap.data() as Omit<Circle, "id">;

      const isSelfLeave = targetUid === decoded.uid;
      const isAdmin = circle.adminIds.includes(decoded.uid);
      if (!isSelfLeave && !isAdmin) {
        return {
          ok: false as const,
          status: 403,
          error: "Only circle admins can remove other members.",
        };
      }
      if (!circle.memberIds.includes(targetUid)) {
        return {
          ok: false as const,
          status: 404,
          error: "User is not a member of this circle.",
        };
      }
      if (targetUid === circle.ownerId) {
        return {
          ok: false as const,
          status: 400,
          error: "The circle creator cannot be removed (delete the circle instead).",
        };
      }

      tx.update(circleRef, {
        memberIds: FieldValue.arrayRemove(targetUid),
        adminIds: FieldValue.arrayRemove(targetUid),
        [`memberProfiles.${targetUid}`]: FieldValue.delete(),
        updatedAt: now,
      });
      tx.update(userRef, {
        circleIds: FieldValue.arrayRemove(circleId),
        updatedAt: now,
      });

      return { ok: true as const };
    });

    if (!outcome.ok) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.status });
    }

    // Clean up membership in shared lists belonging to this circle (single-field index, no composite index needed)
    const listsSnap = await db
      .collection("sharedLists")
      .where("circleId", "==", circleId)
      .get();

    const updateOps: Array<(b: FirebaseFirestore.WriteBatch) => void> = [];
    const listsToDelete: FirebaseFirestore.DocumentReference[] = [];

    for (const listDoc of listsSnap.docs) {
      const list = listDoc.data() as Omit<SharedList, "id">;
      if (!list.memberIds.includes(targetUid)) continue;
      const remaining = list.memberIds.filter((id) => id !== targetUid);
      if (remaining.length === 0 || list.ownerId === targetUid) {
        listsToDelete.push(listDoc.ref);
      } else {
        updateOps.push((b) =>
          b.update(listDoc.ref, {
            memberIds: FieldValue.arrayRemove(targetUid),
            updatedAt: now,
          })
        );
      }
    }

    for (let i = 0; i < updateOps.length; i += 400) {
      const batch = db.batch();
      for (const apply of updateOps.slice(i, i + 400)) {
        apply(batch);
      }
      await batch.commit();
    }

    for (const listRef of listsToDelete) {
      await db.recursiveDelete(listRef);
    }

    return NextResponse.json({ removed: true, uid: targetUid, circleId });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("circles/[circleId]/members DELETE error:", err);
    return NextResponse.json({ error: "Failed to remove member" }, { status: 500 });
  }
}
