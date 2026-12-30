import { NextResponse } from "next/server";
import { normalizeLocale } from "@/lib/i18n";
import { getTmdbSeasonEpisodes, TmdbConfigError } from "@/lib/tmdb";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string; season: string }> }
) {
  try {
    const { id, season } = await context.params;
    const tvId = parseInt(id, 10);
    const seasonNumber = parseInt(season, 10);
    if (!Number.isFinite(tvId) || tvId <= 0 || !Number.isFinite(seasonNumber) || seasonNumber < 0) {
      return NextResponse.json({ error: "Invalid TV ID or season number" }, { status: 400 });
    }
    const { searchParams } = new URL(request.url);
    const language = normalizeLocale(searchParams.get("lang"));

    const episodes = await getTmdbSeasonEpisodes(tvId, seasonNumber, language);
    return NextResponse.json({ episodes });
  } catch (err) {
    if (err instanceof TmdbConfigError) {
      return NextResponse.json(
        { code: err.code, error: err.message },
        { status: 503 }
      );
    }
    console.error("TMDB season episodes error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load season episodes" },
      { status: 500 }
    );
  }
}
