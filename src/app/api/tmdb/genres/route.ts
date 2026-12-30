import { NextResponse } from "next/server";
import { normalizeLocale } from "@/lib/i18n";
import { getTmdbGenres, TmdbConfigError } from "@/lib/tmdb";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const language = normalizeLocale(searchParams.get("lang"));
    const genres = await getTmdbGenres(language);
    return NextResponse.json(genres);
  } catch (err) {
    if (err instanceof TmdbConfigError) {
      return NextResponse.json(
        { code: err.code, error: err.message },
        { status: 503 }
      );
    }
    console.error("TMDB genres error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load genres" },
      { status: 500 }
    );
  }
}
