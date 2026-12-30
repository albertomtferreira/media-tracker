import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { AuthError, getAdminDb, verifyRequestAuth } from "@/lib/firebase-admin";
import type { CircleInvite, UserProfile } from "@/lib/types";

async function requireAdmin(uid: string) {
  const db = getAdminDb();
  const snap = await db.collection("users").doc(uid).get();
  if (!snap.exists) {
    throw new AuthError("Not a circle member", 403);
  }
  const profile = snap.data() as UserProfile;
  if (profile.role !== "admin") {
    throw new AuthError("Only circle admins can manage invites", 403);
  }
  return { db, profile };
}

export async function GET(request: Request) {
  try {
    const decoded = await verifyRequestAuth(request);
    const { db } = await requireAdmin(decoded.uid);

    const snaps = await db
      .collection("invites")
      .orderBy("createdAt", "desc")
      .limit(50)
      .get();

    const invites = snaps.docs.map((d) => d.data() as CircleInvite);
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
    const { db } = await requireAdmin(decoded.uid);

    const body = (await request.json().catch(() => ({}))) as {
      label?: string;
      maxUses?: number;
      expiresInDays?: number | null;
    };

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
      createdBy: decoded.uid,
      label: label || "Friends & Family",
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
    const { db } = await requireAdmin(decoded.uid);
    const { searchParams } = new URL(request.url);
    const code = (searchParams.get("code") || "").trim();

    if (!code) {
      return NextResponse.json({ error: "Missing invite code" }, { status: 400 });
    }

    const ref = db.collection("invites").doc(code);
    const snap = await ref.get();
    if (!snap.exists) {
      return NextResponse.json({ error: "Invite not found" }, { status: 404 });
    }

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
