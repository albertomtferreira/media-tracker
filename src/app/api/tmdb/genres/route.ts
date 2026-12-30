import { NextResponse } from "next/server";
import { getTmdbGenres, TmdbConfigError } from "@/lib/tmdb";

export async function GET() {
  try {
    const genres = await getTmdbGenres();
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
