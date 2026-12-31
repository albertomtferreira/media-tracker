import { NextResponse } from "next/server";
import { AuthError, getAdminDb, verifyRequestAuth } from "@/lib/firebase-admin";
import { dispatchNotification } from "@/lib/notifications-server";
import type {
  Circle,
  CircleInvite,
  CircleMemberSummary,
  UserProfile,
} from "@/lib/types";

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
      if (!invite.circleId) {
        return {
          ok: false as const,
          status: 400,
          error: "This invite is not linked to a circle.",
        };
      }

      const circleRef = db.collection("circles").doc(invite.circleId);
      const circleSnap = await tx.get(circleRef);
      if (!circleSnap.exists) {
        return { ok: false as const, status: 404, error: "Target circle no longer exists." };
      }

      const circle = { id: circleSnap.id, ...(circleSnap.data() as Omit<Circle, "id">) };
      const existingProfile = userSnap.exists ? (userSnap.data() as UserProfile) : null;

      // Already a member of this specific circle
      if (existingProfile && circle.memberIds.includes(decoded.uid)) {
        return {
          ok: true as const,
          profile: existingProfile,
          circle,
          joinedNewly: false,
        };
      }

      if (existingProfile && (existingProfile.circleIds || []).length >= 20) {
        return {
          ok: false as const,
          status: 400,
          error: "You have reached the maximum of 20 circles.",
        };
      }

      if (circle.memberIds.length >= (circle.maxMembers || 15)) {
        return {
          ok: false as const,
          status: 403,
          error: `"${circle.name}" is currently full (${circle.memberIds.length}/${circle.maxMembers} members). Ask a circle admin to increase the circle size.`,
        };
      }

      const now = new Date().toISOString();
      const displayName =
        existingProfile?.displayName ||
        (decoded.name || decoded.email?.split("@")[0] || "Member").slice(0, 80);
      const photoURL =
        existingProfile?.photoURL ?? (decoded.picture ? decoded.picture.slice(0, 500) : "");
      const region = existingProfile?.region || "GB";

      const memberSummary: CircleMemberSummary = {
        uid: decoded.uid,
        displayName: existingProfile?.nickname || displayName,
        ...(existingProfile?.nickname ? { nickname: existingProfile.nickname } : {}),
        photoURL,
        role: "member",
        region,
        joinedAt: now,
      };

      const nextCircleIds = Array.from(
        new Set([...(existingProfile?.circleIds || []), circle.id])
      );
      const nextMemberIds = Array.from(new Set([...circle.memberIds, decoded.uid]));

      let finalProfile: UserProfile;
      if (existingProfile) {
        finalProfile = {
          ...existingProfile,
          circleIds: nextCircleIds,
          updatedAt: now,
        };
        tx.update(userRef, { circleIds: nextCircleIds, updatedAt: now });
      } else {
        finalProfile = {
          uid: decoded.uid,
          displayName,
          photoURL,
          role: "member",
          region,
          circleIds: nextCircleIds,
          createdAt: now,
          updatedAt: now,
        };
        const privateRef = db.collection("users_private").doc(decoded.uid);
        tx.set(userRef, finalProfile);
        tx.set(privateRef, {
          uid: decoded.uid,
          email: (decoded.email || "").slice(0, 200),
          inviteCodeUsed: code,
          updatedAt: now,
        });
      }

      tx.update(inviteRef, { usedCount: invite.usedCount + 1 });
      tx.update(circleRef, {
        memberIds: nextMemberIds,
        [`memberProfiles.${decoded.uid}`]: memberSummary,
        updatedAt: now,
      });

      return {
        ok: true as const,
        profile: finalProfile,
        circle: { ...circle, memberIds: nextMemberIds },
        joinedNewly: true,
      };
    });

    if (!outcome.ok) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.status });
    }

    if (outcome.joinedNewly) {
      await Promise.all(
        outcome.circle.adminIds
          .filter((adminUid) => adminUid !== decoded.uid)
          .map((adminUid) =>
            dispatchNotification({
              recipientId: adminUid,
              category: "invite",
              title: `${outcome.profile.displayName} joined ${outcome.circle.name}`,
              body: `${outcome.profile.displayName} redeemed invite code ${code} to join "${outcome.circle.name}".`,
              titleKey: "notif.msg.joined.title",
              titleParams: { actor: outcome.profile.displayName, circle: outcome.circle.name },
              bodyKey: "notif.msg.joined.body",
              bodyParams: { actor: outcome.profile.displayName, code, circle: outcome.circle.name },
              url: "/circle",
              actorName: outcome.profile.displayName,
            })
          )
      );
    }

    return NextResponse.json({
      member: true,
      profile: outcome.profile,
      circleId: outcome.circle.id,
      circleName: outcome.circle.name,
    });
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
