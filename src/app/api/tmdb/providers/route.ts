import { NextResponse } from "next/server";
import { getTmdbWatchProviders, TmdbConfigError } from "@/lib/tmdb";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const region = (searchParams.get("region") || "GB").toUpperCase();
    const providers = await getTmdbWatchProviders(region);
    return NextResponse.json({ region, providers });
  } catch (err) {
    if (err instanceof TmdbConfigError) {
      return NextResponse.json(
        { code: err.code, error: err.message },
        { status: 503 }
      );
    }
    console.error("TMDB providers error:", err);
    return NextResponse.json(
      { error: "Failed to load regional streaming providers" },
      { status: 500 }
    );
  }
}
