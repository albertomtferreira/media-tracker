import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { AuthError, getAdminDb, verifyRequestAuth } from "@/lib/firebase-admin";
import type { Circle, CircleMemberSummary, UserProfile } from "@/lib/types";

export async function GET(request: Request) {
  try {
    const decoded = await verifyRequestAuth(request);
    const db = getAdminDb();
    const snaps = await db
      .collection("circles")
      .where("memberIds", "array-contains", decoded.uid)
      .get();

    const circles = snaps.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Circle, "id">) }))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    return NextResponse.json({ circles });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("circles GET error:", err);
    return NextResponse.json({ error: "Failed to load circles" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const decoded = await verifyRequestAuth(request);
    const db = getAdminDb();

    const userRef = db.collection("users").doc(decoded.uid);
    const userSnap = await userRef.get();
    if (!userSnap.exists) {
      return NextResponse.json(
        { error: "You must join with an invite before creating a circle." },
        { status: 403 }
      );
    }
    const profile = userSnap.data() as UserProfile;
    const existingCircles = profile.circleIds || [];
    if (existingCircles.length >= 20) {
      return NextResponse.json(
        { error: "Maximum of 20 circles per user reached." },
        { status: 400 }
      );
    }

    const body = (await request.json().catch(() => ({}))) as {
      name?: string;
      description?: string;
      maxMembers?: number;
    };

    const name = (body.name || "").trim().slice(0, 60);
    if (!name) {
      return NextResponse.json({ error: "Circle name is required." }, { status: 400 });
    }
    const description = (body.description || "").trim().slice(0, 240);
    const maxMembers = Math.min(100, Math.max(2, Math.round(Number(body.maxMembers) || 15)));

    const now = new Date().toISOString();
    const circleRef = db.collection("circles").doc();
    const memberSummary: CircleMemberSummary = {
      uid: profile.uid,
      displayName: profile.nickname || profile.displayName,
      ...(profile.nickname ? { nickname: profile.nickname } : {}),
      photoURL: profile.photoURL || "",
      role: "admin",
      region: profile.region || "GB",
      joinedAt: now,
    };

    const circleData: Omit<Circle, "id"> = {
      name,
      description,
      ownerId: profile.uid,
      adminIds: [profile.uid],
      memberIds: [profile.uid],
      memberProfiles: { [profile.uid]: memberSummary },
      maxMembers,
      createdAt: now,
      updatedAt: now,
    };

    const batch = db.batch();
    batch.set(circleRef, circleData);
    batch.update(userRef, {
      circleIds: FieldValue.arrayUnion(circleRef.id),
      updatedAt: now,
    });
    await batch.commit();

    return NextResponse.json(
      { circle: { id: circleRef.id, ...circleData } },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("circles POST error:", err);
    return NextResponse.json({ error: "Failed to create circle" }, { status: 500 });
  }
}
