import { NextResponse } from "next/server";
import { AuthError, getAdminDb, verifyRequestAuth } from "@/lib/firebase-admin";
import { normalizeLocale } from "@/lib/i18n";
import { getTmdbTitleDetail, isTmdbConfigured } from "@/lib/tmdb";
import type { MediaEntry, UserProfile } from "@/lib/types";

export async function POST(request: Request) {
  try {
    if (!isTmdbConfigured()) {
      return NextResponse.json({ error: "TMDB API not configured" }, { status: 503 });
    }

    const decoded = await verifyRequestAuth(request);
    const body = (await request.json().catch(() => ({}))) as { lang?: string };

    const db = getAdminDb();
    const [userSnap, entriesSnap] = await Promise.all([
      db.collection("users").doc(decoded.uid).get(),
      db.collection("entries").where("ownerId", "==", decoded.uid).get(),
    ]);

    if (!userSnap.exists) {
      return NextResponse.json({ error: "User profile not found" }, { status: 404 });
    }

    const profile = userSnap.data() as UserProfile;
    const language = normalizeLocale(
      typeof body.lang === "string" ? body.lang : profile.language
    );

    const docs = entriesSnap.docs.slice(0, 80); // bounded per-request sync
    const now = new Date().toISOString();
    const updates: { ref: FirebaseFirestore.DocumentReference; data: Record<string, unknown> }[] = [];

    // Fetch in gentle batches of 6 to avoid overwhelming TMDB rate limits
    for (let i = 0; i < docs.length; i += 6) {
      const slice = docs.slice(i, i + 6);
      const results = await Promise.all(
        slice.map(async (docSnap) => {
          const entry = docSnap.data() as MediaEntry;
          if (entry.mediaType !== "movie" && entry.mediaType !== "tv") return null;
          try {
            const detail = await getTmdbTitleDetail(entry.mediaType, entry.tmdbId, language);
            const nextGenres = detail.genres.map((g) => g.name).slice(0, 8);
            const nextTitle = detail.title.slice(0, 200);
            const nextPoster = detail.posterPath || entry.posterPath || "";
            if (
              nextTitle === entry.title &&
              nextPoster === (entry.posterPath || "") &&
              JSON.stringify(nextGenres) === JSON.stringify(entry.genres || [])
            ) {
              return null;
            }
            return {
              ref: docSnap.ref,
              data: {
                title: nextTitle,
                genres: nextGenres,
                posterPath: nextPoster,
                updatedAt: now,
              },
            };
          } catch {
            return null;
          }
        })
      );
      for (const r of results) {
        if (r) updates.push(r);
      }
    }

    for (let i = 0; i < updates.length; i += 400) {
      const batch = db.batch();
      for (const u of updates.slice(i, i + 400)) {
        batch.update(u.ref, u.data);
      }
      await batch.commit();
    }

    return NextResponse.json({
      ok: true,
      language,
      updatedCount: updates.length,
      totalChecked: docs.length,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST /api/entries/sync-language error:", err);
    return NextResponse.json(
      { error: "Failed to sync library titles." },
      { status: 500 }
    );
  }
}
