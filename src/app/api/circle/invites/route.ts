import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { AuthError, getAdminDb, verifyRequestAuth } from "@/lib/firebase-admin";
import type { Circle, CircleInvite } from "@/lib/types";

async function requireCircleAdmin(uid: string, circleId: string) {
  const db = getAdminDb();
  const snap = await db.collection("circles").doc(circleId).get();
  if (!snap.exists) {
    throw new AuthError("Circle not found", 404);
  }
  const circle = { id: snap.id, ...(snap.data() as Omit<Circle, "id">) };
  if (!circle.adminIds.includes(uid)) {
    throw new AuthError("Only admins of this circle can manage its invites", 403);
  }
  return { db, circle };
}

export async function GET(request: Request) {
  try {
    const decoded = await verifyRequestAuth(request);
    const { searchParams } = new URL(request.url);
    const circleId = (searchParams.get("circleId") || "").trim();
    if (!circleId) {
      return NextResponse.json({ error: "Missing circleId" }, { status: 400 });
    }

    const { db } = await requireCircleAdmin(decoded.uid, circleId);
    const snaps = await db
      .collection("invites")
      .where("circleId", "==", circleId)
      .limit(50)
      .get();

    const invites = snaps.docs
      .map((d) => d.data() as CircleInvite)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    return NextResponse.json({ invites });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("circle/invites GET error:", err);
    return NextResponse.json({ error: "Failed to load invites" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const decoded = await verifyRequestAuth(request);
    const body = (await request.json().catch(() => ({}))) as {
      circleId?: string;
      label?: string;
      maxUses?: number;
      expiresInDays?: number | null;
    };

    const circleId = (body.circleId || "").trim();
    if (!circleId) {
      return NextResponse.json({ error: "Missing circleId" }, { status: 400 });
    }

    const { db, circle } = await requireCircleAdmin(decoded.uid, circleId);

    const label = (body.label || "").trim().slice(0, 80);
    const maxUses = Math.min(100, Math.max(1, Number(body.maxUses) || 5));
    const now = new Date();
    const expiresAt =
      body.expiresInDays && Number(body.expiresInDays) > 0
        ? new Date(
            now.getTime() + Math.min(365, Number(body.expiresInDays)) * 86400000
          ).toISOString()
        : undefined;

    const code = randomBytes(9).toString("base64url");
    const invite: CircleInvite = {
      code,
      circleId: circle.id,
      circleName: circle.name,
      createdBy: decoded.uid,
      label: label || circle.name,
      maxUses,
      usedCount: 0,
      revoked: false,
      createdAt: now.toISOString(),
      ...(expiresAt ? { expiresAt } : {}),
    };

    await db.collection("invites").doc(code).set(invite);
    return NextResponse.json({ invite }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("circle/invites POST error:", err);
    return NextResponse.json({ error: "Failed to create invite" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const decoded = await verifyRequestAuth(request);
    const { searchParams } = new URL(request.url);
    const code = (searchParams.get("code") || "").trim();

    if (!code) {
      return NextResponse.json({ error: "Missing invite code" }, { status: 400 });
    }

    const db = getAdminDb();
    const ref = db.collection("invites").doc(code);
    const snap = await ref.get();
    if (!snap.exists) {
      return NextResponse.json({ error: "Invite not found" }, { status: 404 });
    }
    const invite = snap.data() as CircleInvite;
    if (!invite.circleId || !invite.circleId.trim()) {
      return NextResponse.json({ error: "Invite is not linked to a circle" }, { status: 400 });
    }
    await requireCircleAdmin(decoded.uid, invite.circleId);

    await ref.update({ revoked: true });
    return NextResponse.json({ revoked: true, code });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("circle/invites DELETE error:", err);
    return NextResponse.json({ error: "Failed to revoke invite" }, { status: 500 });
  }
}
