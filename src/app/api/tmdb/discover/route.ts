import { NextResponse } from "next/server";
import { normalizeLocale } from "@/lib/i18n";
import { discoverTmdb, TmdbConfigError } from "@/lib/tmdb";
import type { MediaType } from "@/lib/types";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const rawMode = searchParams.get("mode") || "trending";
    const mode =
      rawMode === "popular" || rawMode === "discover" ? rawMode : "trending";
    const rawType = searchParams.get("type") || "all";
    const type: "all" | MediaType =
      rawType === "movie" || rawType === "tv" ? rawType : "all";
    const genre = searchParams.get("genre") || undefined;
    const year = searchParams.get("year") || undefined;
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1);
    const language = normalizeLocale(searchParams.get("lang"));

    const data = await discoverTmdb({ mode, type, genre, year, page, language });
    return NextResponse.json(data);
  } catch (err) {
    if (err instanceof TmdbConfigError) {
      return NextResponse.json(
        { code: err.code, error: err.message },
        { status: 503 }
      );
    }
    console.error("TMDB discover error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load TMDB catalog" },
      { status: 500 }
    );
  }
}
