import { todayIsoDate } from "./tracking";
import type {
  PersonRoleFilter,
  TmdbPersonCredit,
  TmdbPersonDetail,
  UpcomingPersonTitle,
} from "./types";

// TMDB TV genre IDs for talk shows, news, and reality shows that create guest-spot noise
const NOISE_GENRE_IDS = new Set([10767, 10763, 10764]);

const SELF_CHARACTER_REGEX =
  /^(self|himself|herself|guest|host|presenter|panelist|judge|contestant|archive footage|narrator \(archive)/i;

export function followPersonDocId(uid: string, personId: number): string {
  return `${uid}_${personId}`;
}

export function defaultRoleFilterForDepartment(dept?: string): PersonRoleFilter {
  const normalized = (dept || "").toLowerCase();
  if (normalized === "directing" || normalized === "production") return "crew";
  if (normalized === "acting") return "acting";
  return "all";
}

export function isNoiseCredit(credit: TmdbPersonCredit): boolean {
  if (credit.genreIds?.some((id) => NOISE_GENRE_IDS.has(id))) {
    return true;
  }
  if (credit.creditKind === "cast" && credit.character) {
    if (SELF_CHARACTER_REGEX.test(credit.character.trim())) {
      return true;
    }
  }
  return false;
}

export function filterPersonCreditsForRole(
  person: TmdbPersonDetail,
  roleFilter: PersonRoleFilter
): TmdbPersonCredit[] {
  const castFiltered = person.castCredits.filter((c) => !isNoiseCredit(c));
  const crewFiltered = person.crewCredits.filter((c) => !isNoiseCredit(c));

  if (roleFilter === "acting") return castFiltered;
  if (roleFilter === "crew") return crewFiltered;

  const merged = new Map<string, TmdbPersonCredit>();
  for (const c of crewFiltered) {
    merged.set(`${c.mediaType}_${c.tmdbId}`, { ...c });
  }
  for (const c of castFiltered) {
    const key = `${c.mediaType}_${c.tmdbId}`;
    const existing = merged.get(key);
    if (existing) {
      existing.roleLabel = `${existing.roleLabel} · ${c.roleLabel}`;
    } else {
      merged.set(key, { ...c });
    }
  }
  return Array.from(merged.values());
}

export function creditKey(credit: Pick<TmdbPersonCredit, "mediaType" | "tmdbId">): string {
  return `${credit.mediaType}_${credit.tmdbId}`;
}

export function extractUpcomingTitles(
  credits: TmdbPersonCredit[],
  today = todayIsoDate(),
  max = 8
): UpcomingPersonTitle[] {
  // Include titles releasing today or in the future, plus brand-new releases from the last 14 days
  const recentCutoffDate = new Date(`${today}T00:00:00Z`);
  recentCutoffDate.setUTCDate(recentCutoffDate.getUTCDate() - 14);
  const recentCutoff = recentCutoffDate.toISOString().slice(0, 10);

  return credits
    .filter((c) => Boolean(c.releaseDate) && c.releaseDate >= recentCutoff)
    .sort((a, b) => a.releaseDate.localeCompare(b.releaseDate))
    .slice(0, max)
    .map((c) => ({
      tmdbId: c.tmdbId,
      mediaType: c.mediaType,
      title: c.title.slice(0, 200),
      posterPath: (c.posterPath || "").slice(0, 300),
      releaseDate: c.releaseDate.slice(0, 20),
      roleLabel: (c.roleLabel || "").slice(0, 100),
    }));
}

export const ROLE_FILTER_LABELS: Record<PersonRoleFilter, string> = {
  all: "All Credits",
  acting: "Acting Only",
  crew: "Directing & Producing",
};
