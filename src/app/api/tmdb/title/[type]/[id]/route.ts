import { NextResponse } from "next/server";
import { normalizeLocale } from "@/lib/i18n";
import { getTmdbTitleDetail, TmdbConfigError } from "@/lib/tmdb";

export async function GET(
  request: Request,
  context: { params: Promise<{ type: string; id: string }> }
) {
  try {
    const { type, id } = await context.params;
    if (type !== "movie" && type !== "tv") {
      return NextResponse.json({ error: "Invalid media type" }, { status: 400 });
    }
    const numericId = parseInt(id, 10);
    if (!Number.isFinite(numericId) || numericId <= 0) {
      return NextResponse.json({ error: "Invalid TMDB ID" }, { status: 400 });
    }
    const { searchParams } = new URL(request.url);
    const language = normalizeLocale(searchParams.get("lang"));

    const detail = await getTmdbTitleDetail(type, numericId, language);
    return NextResponse.json(detail);
  } catch (err) {
    if (err instanceof TmdbConfigError) {
      return NextResponse.json(
        { code: err.code, error: err.message },
        { status: 503 }
      );
    }
    console.error("TMDB title detail error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load title details" },
      { status: 500 }
    );
  }
}
