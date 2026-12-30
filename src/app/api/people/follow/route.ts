import { NextResponse } from "next/server";
import { AuthError, getAdminDb, verifyRequestAuth } from "@/lib/firebase-admin";
import {
  creditKey,
  defaultRoleFilterForDepartment,
  extractUpcomingTitles,
  filterPersonCreditsForRole,
  followPersonDocId,
} from "@/lib/person-tracking";
import { getTmdbPersonDetail, TmdbConfigError } from "@/lib/tmdb";
import type { FollowedPerson, PersonRoleFilter, UserProfile } from "@/lib/types";

export async function POST(request: Request) {
  try {
    const decoded = await verifyRequestAuth(request);
    const db = getAdminDb();
    const userSnap = await db.collection("users").doc(decoded.uid).get();
    if (!userSnap.exists) {
      return NextResponse.json({ error: "Not a circle member" }, { status: 403 });
    }
    const profile = userSnap.data() as UserProfile;

    const body = (await request.json().catch(() => ({}))) as {
      personId?: number;
      roleFilter?: PersonRoleFilter;
    };

    const personId = Number(body.personId);
    if (!Number.isInteger(personId) || personId <= 0) {
      return NextResponse.json({ error: "Invalid personId" }, { status: 400 });
    }

    const person = await getTmdbPersonDetail(personId);
    const roleFilter: PersonRoleFilter =
      body.roleFilter === "all" || body.roleFilter === "acting" || body.roleFilter === "crew"
        ? body.roleFilter
        : defaultRoleFilterForDepartment(person.knownForDepartment);

    const filteredCredits = filterPersonCreditsForRole(person, roleFilter);
    const upcomingTitles = extractUpcomingTitles(filteredCredits);
    const baselineKeys = filteredCredits.map(creditKey).slice(0, 400);

    const docId = followPersonDocId(profile.uid, person.id);
    const ref = db.collection("followedPeople").doc(docId);
    const existingSnap = await ref.get();
    const now = new Date().toISOString();

    if (existingSnap.exists) {
      const existing = existingSnap.data() as FollowedPerson;
      const mergedKnown = Array.from(
        new Set([...(existing.knownCreditKeys || []), ...baselineKeys])
      ).slice(-400);

      const updated = {
        ownerName: profile.displayName,
        ownerPhotoURL: profile.photoURL || "",
        name: person.name.slice(0, 120),
        profilePath: (person.profilePath || "").slice(0, 300),
        knownForDepartment: (person.knownForDepartment || "Film & TV").slice(0, 60),
        roleFilter,
        upcomingTitles,
        knownCreditKeys: mergedKnown,
        updatedAt: now,
      };
      await ref.update(updated);
      return NextResponse.json({
        follow: { ...existing, ...updated, id: docId },
      });
    }

    const newFollow: Omit<FollowedPerson, "id"> = {
      ownerId: profile.uid,
      ownerName: profile.displayName,
      ownerPhotoURL: profile.photoURL || "",
      personId: person.id,
      name: person.name.slice(0, 120),
      profilePath: (person.profilePath || "").slice(0, 300),
      knownForDepartment: (person.knownForDepartment || "Film & TV").slice(0, 60),
      roleFilter,
      muted: false,
      upcomingTitles,
      knownCreditKeys: baselineKeys,
      notifiedKeys: [],
      createdAt: now,
      updatedAt: now,
    };

    await ref.set(newFollow);
    return NextResponse.json({ follow: { id: docId, ...newFollow } }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err instanceof TmdbConfigError) {
      return NextResponse.json({ code: err.code, error: err.message }, { status: 503 });
    }
    console.error("people/follow POST error:", err);
    return NextResponse.json(
      { error: "Failed to follow person" },
      { status: 500 }
    );
  }
}
