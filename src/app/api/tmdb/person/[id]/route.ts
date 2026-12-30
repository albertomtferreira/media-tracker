import { NextResponse } from "next/server";
import { getTmdbPersonDetail, TmdbConfigError } from "@/lib/tmdb";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const personId = parseInt(id, 10);
    if (!Number.isFinite(personId) || personId <= 0) {
      return NextResponse.json({ error: "Invalid person ID" }, { status: 400 });
    }

    const detail = await getTmdbPersonDetail(personId);
    return NextResponse.json(detail);
  } catch (err) {
    if (err instanceof TmdbConfigError) {
      return NextResponse.json(
        { code: err.code, error: err.message },
        { status: 503 }
      );
    }
    console.error("TMDB person detail error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load person details" },
      { status: 500 }
    );
  }
}
