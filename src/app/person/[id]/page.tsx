import { notFound } from "next/navigation";
import { PersonDetailClient } from "@/components/PersonDetailClient";

export default async function PersonDetailPage(props: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await props.params;
  const personId = parseInt(id, 10);
  if (!Number.isFinite(personId) || personId <= 0) {
    notFound();
  }

  return <PersonDetailClient personId={personId} />;
}
