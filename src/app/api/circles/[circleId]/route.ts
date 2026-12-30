import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { AuthError, getAdminDb, verifyRequestAuth } from "@/lib/firebase-admin";
import type { Circle } from "@/lib/types";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ circleId: string }> }
) {
  try {
    const decoded = await verifyRequestAuth(request);
    const { circleId } = await context.params;
    const db = getAdminDb();

    const circleRef = db.collection("circles").doc(circleId);
    const snap = await circleRef.get();
    if (!snap.exists) {
      return NextResponse.json({ error: "Circle not found" }, { status: 404 });
    }
    const circle = snap.data() as Omit<Circle, "id">;
    if (!circle.adminIds.includes(decoded.uid)) {
      return NextResponse.json(
        { error: "Only circle admins can update circle settings." },
        { status: 403 }
      );
    }

    const body = (await request.json().catch(() => ({}))) as {
      name?: string;
      description?: string;
      maxMembers?: number;
    };

    const updates: Record<string, unknown> = {
      updatedAt: new Date().toISOString(),
    };

    if (typeof body.name === "string") {
      const trimmed = body.name.trim().slice(0, 60);
      if (!trimmed) {
        return NextResponse.json({ error: "Circle name cannot be empty." }, { status: 400 });
      }
      updates.name = trimmed;
    }

    if (typeof body.description === "string") {
      updates.description = body.description.trim().slice(0, 240);
    }

    if (body.maxMembers !== undefined) {
      const requested = Math.round(Number(body.maxMembers));
      const minAllowed = Math.max(2, circle.memberIds.length);
      if (!Number.isFinite(requested) || requested < minAllowed || requested > 100) {
        return NextResponse.json(
          {
            error: `Circle capacity must be between ${minAllowed} (current size) and 100.`,
          },
          { status: 400 }
        );
      }
      updates.maxMembers = requested;
    }

    await circleRef.update(updates);
    return NextResponse.json({ circle: { id: circleId, ...circle, ...updates } });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("circles/[circleId] PATCH error:", err);
    return NextResponse.json({ error: "Failed to update circle" }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ circleId: string }> }
) {
  try {
    const decoded = await verifyRequestAuth(request);
    const { circleId } = await context.params;
    const db = getAdminDb();

    const circleRef = db.collection("circles").doc(circleId);
    const snap = await circleRef.get();
    if (!snap.exists) {
      return NextResponse.json({ error: "Circle not found" }, { status: 404 });
    }
    const circle = snap.data() as Omit<Circle, "id">;
    if (circle.ownerId !== decoded.uid) {
      return NextResponse.json(
        { error: "Only the circle creator can delete this circle." },
        { status: 403 }
      );
    }

    const now = new Date().toISOString();
    const [invitesSnap, listsSnap] = await Promise.all([
      db.collection("invites").where("circleId", "==", circleId).get(),
      db.collection("sharedLists").where("circleId", "==", circleId).get(),
    ]);

    const ops: Array<(b: FirebaseFirestore.WriteBatch) => void> = [];
    for (const memberUid of circle.memberIds) {
      ops.push((b) =>
        b.update(db.collection("users").doc(memberUid), {
          circleIds: FieldValue.arrayRemove(circleId),
          updatedAt: now,
        })
      );
    }
    for (const invDoc of invitesSnap.docs) {
      ops.push((b) => b.update(invDoc.ref, { revoked: true }));
    }

    for (let i = 0; i < ops.length; i += 400) {
      const batch = db.batch();
      for (const apply of ops.slice(i, i + 400)) {
        apply(batch);
      }
      await batch.commit();
    }

    for (const listDoc of listsSnap.docs) {
      await db.recursiveDelete(listDoc.ref);
    }
    await db.recursiveDelete(circleRef);

    return NextResponse.json({ deleted: true, circleId });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("circles/[circleId] DELETE error:", err);
    return NextResponse.json({ error: "Failed to delete circle" }, { status: 500 });
  }
}
