import { NextResponse } from "next/server";
import { normalizeLocale } from "@/lib/i18n";
import { searchTmdb, TmdbConfigError } from "@/lib/tmdb";
import type { MediaType } from "@/lib/types";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const q = (searchParams.get("q") || "").trim();
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1);
    const rawType = searchParams.get("type") || "all";
    const type: "all" | MediaType =
      rawType === "movie" || rawType === "tv" ? rawType : "all";
    const language = normalizeLocale(searchParams.get("lang"));

    if (!q) {
      return NextResponse.json({ results: [], page: 1, totalPages: 1, totalResults: 0 });
    }

    const data = await searchTmdb(q, page, type, language);
    return NextResponse.json(data);
  } catch (err) {
    if (err instanceof TmdbConfigError) {
      return NextResponse.json(
        { code: err.code, error: err.message },
        { status: 503 }
      );
    }
    console.error("TMDB search error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to search TMDB" },
      { status: 500 }
    );
  }
}
