import { NextResponse } from "next/server";
import { AuthError, getAdminDb, verifyRequestAuth } from "@/lib/firebase-admin";
import type { Circle, CircleMemberSummary, UserProfile } from "@/lib/types";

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
          needsMigration: !Array.isArray((userSnap.data() as UserProfile).circleIds),
        };
      }

      // First user ever to sign in bootstraps the initial private circle as owner/admin
      if (!configSnap.exists) {
        const now = new Date().toISOString();
        const defaultCircleRef = db.collection("circles").doc();
        const circleId = defaultCircleRef.id;
        const displayName = (decoded.name || decoded.email?.split("@")[0] || "Admin").slice(0, 80);
        const photoURL = decoded.picture ? decoded.picture.slice(0, 500) : "";

        const profile: UserProfile = {
          uid: decoded.uid,
          displayName,
          photoURL,
          role: "admin",
          region: "GB",
          circleIds: [circleId],
          createdAt: now,
          updatedAt: now,
        };

        const memberSummary: CircleMemberSummary = {
          uid: decoded.uid,
          displayName,
          photoURL,
          role: "admin",
          region: "GB",
          joinedAt: now,
        };

        const initialCircle: Omit<Circle, "id"> = {
          name: "My Circle",
          description: "Private movie & series circle",
          ownerId: decoded.uid,
          adminIds: [decoded.uid],
          memberIds: [decoded.uid],
          memberProfiles: { [decoded.uid]: memberSummary },
          maxMembers: 15,
          createdAt: now,
          updatedAt: now,
        };

        const privateRef = db.collection("users_private").doc(decoded.uid);
        tx.set(configRef, {
          adminUid: decoded.uid,
          defaultCircleId: circleId,
          createdAt: now,
        });
        tx.set(defaultCircleRef, initialCircle);
        tx.set(userRef, profile);
        tx.set(privateRef, {
          uid: decoded.uid,
          email: (decoded.email || "").slice(0, 200),
          inviteCodeUsed: "bootstrap",
          updatedAt: now,
        });
        return {
          member: true,
          profile,
          bootstrapped: true,
          needsMigration: false,
        };
      }

      return {
        member: false,
        profile: null,
        bootstrapped: false,
        needsMigration: false,
      };
    });

    // Seamless one-time migration for accounts created before multi-circle support
    if (result.member && result.profile && result.needsMigration) {
      const now = new Date().toISOString();

      // Atomically claim or read defaultCircleId in a transaction to avoid duplicate circles under concurrent logins
      const migrationClaim = await db.runTransaction(async (tx) => {
        const cfgSnap = await tx.get(configRef);
        const existingDefaultId = cfgSnap.exists
          ? (cfgSnap.data()?.defaultCircleId as string | undefined)
          : undefined;
        if (existingDefaultId) {
          return { shouldCreate: false as const, defaultCircleId: existingDefaultId };
        }
        const reservedRef = db.collection("circles").doc();
        tx.set(configRef, { defaultCircleId: reservedRef.id }, { merge: true });
        return { shouldCreate: true as const, defaultCircleId: reservedRef.id };
      });

      const defaultCircleId = migrationClaim.defaultCircleId;

      if (migrationClaim.shouldCreate) {
        const allUsersSnap = await db.collection("users").get();
        const memberIds: string[] = [];
        const adminIds: string[] = [];
        const memberProfiles: Record<string, CircleMemberSummary> = {};
        let ownerId = result.profile.uid;

        for (const uDoc of allUsersSnap.docs) {
          const u = uDoc.data() as UserProfile;
          memberIds.push(u.uid);
          if (u.role === "admin") {
            adminIds.push(u.uid);
            ownerId = u.uid;
          }
          memberProfiles[u.uid] = {
            uid: u.uid,
            displayName: u.displayName,
            photoURL: u.photoURL || "",
            role: u.role,
            region: u.region || "GB",
            joinedAt: u.createdAt || now,
          };
        }
        if (adminIds.length === 0) adminIds.push(ownerId);

        await db.collection("circles").doc(defaultCircleId).set({
          name: "My Circle",
          description: "Private movie & series circle",
          ownerId,
          adminIds,
          memberIds,
          memberProfiles,
          maxMembers: Math.max(15, memberIds.length + 5),
          createdAt: now,
          updatedAt: now,
        });

        const ops: Array<(b: FirebaseFirestore.WriteBatch) => void> = [];
        for (const uDoc of allUsersSnap.docs) {
          ops.push((b) => b.update(uDoc.ref, { circleIds: [defaultCircleId], updatedAt: now }));
        }
        const [legacyInvites, legacyLists, legacyActivity] = await Promise.all([
          db.collection("invites").get(),
          db.collection("sharedLists").get(),
          db.collection("activity").orderBy("createdAt", "desc").limit(30).get(),
        ]);
        for (const invDoc of legacyInvites.docs) {
          if (!invDoc.data().circleId) {
            ops.push((b) =>
              b.update(invDoc.ref, { circleId: defaultCircleId, circleName: "My Circle" })
            );
          }
        }
        for (const listDoc of legacyLists.docs) {
          if (!listDoc.data().circleId) {
            ops.push((b) => b.update(listDoc.ref, { circleId: defaultCircleId }));
          }
        }
        for (const actDoc of legacyActivity.docs) {
          const targetRef = db
            .collection("circles")
            .doc(defaultCircleId)
            .collection("activity")
            .doc(actDoc.id);
          ops.push((b) =>
            b.set(targetRef, {
              ...actDoc.data(),
              circleId: defaultCircleId,
            })
          );
        }
        for (let i = 0; i < ops.length; i += 400) {
          const batch = db.batch();
          for (const apply of ops.slice(i, i + 400)) {
            apply(batch);
          }
          await batch.commit();
        }
        result.profile = { ...result.profile, circleIds: [defaultCircleId] };
      } else {
        // User doc missing circleIds array; derive from actual circle memberships
        const memberCirclesSnap = await db
          .collection("circles")
          .where("memberIds", "array-contains", result.profile.uid)
          .get();
        const ids = memberCirclesSnap.docs.map((d) => d.id);
        await userRef.update({ circleIds: ids, updatedAt: now });
        result.profile = { ...result.profile, circleIds: ids };
      }
    }

    return NextResponse.json({
      member: result.member,
      profile: result.profile,
      bootstrapped: result.bootstrapped,
    });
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
