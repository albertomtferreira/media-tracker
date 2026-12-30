import { NextResponse } from "next/server";
import { AuthError, getAdminDb, verifyRequestAuth } from "@/lib/firebase-admin";
import type { UserProfile } from "@/lib/types";

export async function GET(request: Request) {
  try {
    const decoded = await verifyRequestAuth(request);
    const db = getAdminDb();

    const userRef = db.collection("users").doc(decoded.uid);
    const configRef = db.collection("circleConfig").doc("singleton");

    const result = await db.runTransaction(async (tx) => {
      const [userSnap, configSnap] = await Promise.all([
        tx.get(userRef),
        tx.get(configRef),
      ]);

      if (userSnap.exists) {
        return {
          member: true,
          profile: userSnap.data() as UserProfile,
          bootstrapped: false,
        };
      }

      // First user ever to sign in becomes the private circle admin
      if (!configSnap.exists) {
        const now = new Date().toISOString();
        const profile: UserProfile = {
          uid: decoded.uid,
          displayName: (decoded.name || decoded.email?.split("@")[0] || "Admin").slice(0, 80),
          photoURL: decoded.picture ? decoded.picture.slice(0, 500) : "",
          role: "admin",
          region: "GB",
          createdAt: now,
          updatedAt: now,
        };
        const privateRef = db.collection("users_private").doc(decoded.uid);
        tx.set(configRef, { adminUid: decoded.uid, createdAt: now });
        tx.set(userRef, profile);
        tx.set(privateRef, {
          uid: decoded.uid,
          email: (decoded.email || "").slice(0, 200),
          inviteCodeUsed: "bootstrap",
          updatedAt: now,
        });
        return { member: true, profile, bootstrapped: true };
      }

      return { member: false, profile: null, bootstrapped: false };
    });

    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("circle/me error:", err);
    return NextResponse.json(
      { error: "Failed to verify circle membership" },
      { status: 500 }
    );
  }
}
