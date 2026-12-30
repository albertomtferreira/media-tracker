import { notFound } from "next/navigation";
import { TitleDetailClient } from "@/components/TitleDetailClient";
import type { MediaType } from "@/lib/types";

export default async function TitleDetailPage(props: {
  params: Promise<{ type: string; id: string }>;
}) {
  const { type, id } = await props.params;
  if (type !== "movie" && type !== "tv") {
    notFound();
  }
  const tmdbId = parseInt(id, 10);
  if (!Number.isFinite(tmdbId) || tmdbId <= 0) {
    notFound();
  }

  return <TitleDetailClient mediaType={type as MediaType} tmdbId={tmdbId} />;
}
