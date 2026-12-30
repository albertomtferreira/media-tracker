import { NextResponse } from "next/server";
import { AuthError, getAdminDb, verifyRequestAuth } from "@/lib/firebase-admin";
import { followPersonDocId } from "@/lib/person-tracking";
import { getEffectiveNickname } from "@/lib/tracking";
import type { Circle, FollowedPerson } from "@/lib/types";

export async function GET(
  request: Request,
  context: { params: Promise<{ circleId: string; id: string }> }
) {
  try {
    const decoded = await verifyRequestAuth(request);
    const { circleId, id } = await context.params;

    const personId = Number(id);
    if (
      !circleId ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(circleId) ||
      !Number.isInteger(personId) ||
      personId <= 0 ||
      personId > 999999999
    ) {
      return NextResponse.json({ error: "Invalid parameters." }, { status: 400 });
    }

    const db = getAdminDb();
    const circleSnap = await db.collection("circles").doc(circleId).get();
    if (!circleSnap.exists) {
      return NextResponse.json({ error: "Circle not found." }, { status: 404 });
    }

    const circle = circleSnap.data() as Omit<Circle, "id">;
    if (!circle.memberIds.includes(decoded.uid)) {
      return NextResponse.json(
        { error: "You are not a member of this circle." },
        { status: 403 }
      );
    }

    const otherMemberIds = circle.memberIds.filter((uid) => uid !== decoded.uid);
    if (otherMemberIds.length === 0) {
      return NextResponse.json({
        circleId,
        circleName: circle.name,
        followers: [],
      });
    }

    // Direct point lookups on deterministic follow IDs (zero composite index dependency)
    const refs = otherMemberIds.map((uid) =>
      db.collection("followedPeople").doc(followPersonDocId(uid, personId))
    );
    const snaps = await db.getAll(...refs);

    const followers: FollowedPerson[] = [];
    for (const docSnap of snaps) {
      if (!docSnap.exists) continue;
      const data = docSnap.data() as Omit<FollowedPerson, "id">;
      const memberProfile = circle.memberProfiles?.[data.ownerId];
      followers.push({
        id: docSnap.id,
        ownerId: data.ownerId,
        ownerName: getEffectiveNickname(memberProfile, data.ownerName),
        ownerPhotoURL: memberProfile?.photoURL || "",
        personId: data.personId,
        name: data.name,
        profilePath: data.profilePath || "",
        knownForDepartment: data.knownForDepartment,
        roleFilter: data.roleFilter,
        muted: false,
        upcomingTitles: [],
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
      });
    }

    followers.sort((a, b) => a.ownerName.localeCompare(b.ownerName));

    return NextResponse.json({
      circleId,
      circleName: circle.name,
      followers,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("GET /api/circles/[circleId]/person error:", err);
    return NextResponse.json(
      { error: "Failed to load circle followers for person." },
      { status: 500 }
    );
  }
}
