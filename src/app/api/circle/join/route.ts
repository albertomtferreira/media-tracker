import { NextResponse } from "next/server";
import { AuthError, getAdminDb, verifyRequestAuth } from "@/lib/firebase-admin";
import { dispatchNotification } from "@/lib/notifications-server";
import type { CircleInvite, UserProfile } from "@/lib/types";

export async function POST(request: Request) {
  try {
    const decoded = await verifyRequestAuth(request);
    const body = (await request.json().catch(() => ({}))) as { inviteCode?: string };
    const code = (body.inviteCode || "").trim();

    if (!/^[a-zA-Z0-9_-]{8,32}$/.test(code)) {
      return NextResponse.json(
        { error: "Invalid invite code format." },
        { status: 400 }
      );
    }

    const db = getAdminDb();
    const userRef = db.collection("users").doc(decoded.uid);
    const inviteRef = db.collection("invites").doc(code);

    const outcome = await db.runTransaction(async (tx) => {
      const [userSnap, inviteSnap] = await Promise.all([
        tx.get(userRef),
        tx.get(inviteRef),
      ]);

      if (userSnap.exists) {
        return {
          ok: true as const,
          profile: userSnap.data() as UserProfile,
          isNewMember: false,
        };
      }

      if (!inviteSnap.exists) {
        return { ok: false as const, status: 404, error: "Invite link not found." };
      }

      const invite = inviteSnap.data() as CircleInvite;
      if (invite.revoked) {
        return { ok: false as const, status: 403, error: "This invite link has been revoked." };
      }
      if (invite.expiresAt && invite.expiresAt < new Date().toISOString()) {
        return { ok: false as const, status: 403, error: "This invite link has expired." };
      }
      if (invite.usedCount >= invite.maxUses) {
        return {
          ok: false as const,
          status: 403,
          error: "This invite link has reached its maximum uses.",
        };
      }

      const now = new Date().toISOString();
      const profile: UserProfile = {
        uid: decoded.uid,
        displayName: (decoded.name || decoded.email?.split("@")[0] || "Member").slice(0, 80),
        photoURL: decoded.picture ? decoded.picture.slice(0, 500) : "",
        role: "member",
        region: "GB",
        createdAt: now,
        updatedAt: now,
      };
      const privateRef = db.collection("users_private").doc(decoded.uid);

      tx.update(inviteRef, { usedCount: invite.usedCount + 1 });
      tx.set(userRef, profile);
      tx.set(privateRef, {
        uid: decoded.uid,
        email: (decoded.email || "").slice(0, 200),
        inviteCodeUsed: code,
        updatedAt: now,
      });

      return { ok: true as const, profile, isNewMember: true };
    });

    if (!outcome.ok) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.status });
    }

    if (outcome.isNewMember) {
      const adminsSnap = await db.collection("users").where("role", "==", "admin").get();
      await Promise.all(
        adminsSnap.docs.map((adminDoc) =>
          dispatchNotification({
            recipientId: adminDoc.id,
            category: "invite",
            title: `${outcome.profile.displayName} joined your circle`,
            body: `${outcome.profile.displayName} redeemed invite code ${code}.`,
            url: "/circle",
            actorName: outcome.profile.displayName,
          })
        )
      );
    }

    return NextResponse.json({ member: true, profile: outcome.profile });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("circle/join error:", err);
    return NextResponse.json(
      { error: "Failed to redeem invite code" },
      { status: 500 }
    );
  }
}
