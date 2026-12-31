"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Film, Search, Star, Tv, User } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { trackSearch } from "@/lib/analytics-client";
import { getLocalizedStatusLabel } from "@/lib/i18n";
import { entryDocId, tmdbImageUrl, WATCH_STATUS_META } from "@/lib/tracking";
import type { TmdbMediaSummary, TmdbPersonSummary } from "@/lib/types";

interface SuggestionItem {
  key: string;
  kind: "media" | "person";
  mediaType?: "movie" | "tv";
  href: string;
  title: string;
  meta: string;
  imagePath: string | null;
  badge: string;
  rating?: number;
  trackedLabel?: string;
  trackedTone?: string;
}

interface SearchAutocompleteProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  onSubmitQuery?: (query: string) => void;
  placeholder?: string;
  className?: string;
  inputClassName?: string;
  inputStyle?: React.CSSProperties;
  ariaLabel?: string;
}

export function SearchAutocomplete({
  id,
  value,
  onChange,
  onSubmitQuery,
  placeholder,
  className = "",
  inputClassName = "",
  inputStyle,
  ariaLabel = "Search movies, series, and people",
}: SearchAutocompleteProps) {
  const router = useRouter();
  const { profile, myEntries, locale, t } = useApp();
  const effectivePlaceholder = placeholder || t("nav.searchPlaceholder");

  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [mediaResults, setMediaResults] = useState<TmdbMediaSummary[]>([]);
  const [peopleResults, setPeopleResults] = useState<TmdbPersonSummary[]>([]);
  const [activeIndex, setActiveIndex] = useState(-1);

  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, []);

  useEffect(() => {
    const q = value.trim();
    if (q.length < 2) {
      setMediaResults([]);
      setPeopleResults([]);
      setLoading(false);
      setActiveIndex(-1);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(
          `/api/tmdb/search?q=${encodeURIComponent(q)}&type=all&page=1&lang=${encodeURIComponent(locale)}`
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          results?: TmdbMediaSummary[];
          people?: TmdbPersonSummary[];
        };
        if (cancelled) return;
        setMediaResults((data.results || []).slice(0, 6));
        setPeopleResults((data.people || []).slice(0, 3));
        setActiveIndex(-1);
      } catch {
        // Ignore transient search errors
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [value, locale]);

  const entryLookup = useMemo(() => {
    const map = new Map<string, (typeof myEntries)[number]>();
    for (const e of myEntries) map.set(e.id, e);
    return map;
  }, [myEntries]);

  const suggestions = useMemo<SuggestionItem[]>(() => {
    const items: SuggestionItem[] = [];
    for (const m of mediaResults) {
      const tracked = profile
        ? entryLookup.get(entryDocId(profile.uid, m.mediaType, m.tmdbId))
        : undefined;
      const meta = tracked ? WATCH_STATUS_META[tracked.status] : null;
      items.push({
        key: `${m.mediaType}-${m.tmdbId}`,
        kind: "media",
        mediaType: m.mediaType,
        href: `/title/${m.mediaType}/${m.tmdbId}`,
        title: m.title,
        meta: m.releaseYear || "TBA",
        imagePath: m.posterPath,
        badge: m.mediaType === "tv" ? t("common.tv") : t("common.movie"),
        rating: m.tmdbRating,
        trackedLabel: tracked ? getLocalizedStatusLabel(locale, tracked.status, true) : undefined,
        trackedTone: meta?.tone,
      });
    }
    for (const p of peopleResults) {
      items.push({
        key: `person-${p.id}`,
        kind: "person",
        href: `/person/${p.id}`,
        title: p.name,
        meta:
          p.knownForTitles.length > 0
            ? `${p.knownForDepartment} · ${p.knownForTitles.join(", ")}`
            : p.knownForDepartment,
        imagePath: p.profilePath,
        badge: t("common.people"),
      });
    }
    return items;
  }, [mediaResults, peopleResults, entryLookup, profile, locale, t]);

  const showDropdown = open && value.trim().length >= 2;

  const navigateToItem = (item: SuggestionItem) => {
    if (value.trim().length >= 2) trackSearch(value.trim());
    setOpen(false);
    router.push(item.href);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (showDropdown && activeIndex >= 0 && activeIndex < suggestions.length) {
      navigateToItem(suggestions[activeIndex]);
      return;
    }
    setOpen(false);
    const q = value.trim();
    if (q.length >= 2) trackSearch(q);
    if (onSubmitQuery) {
      onSubmitQuery(q);
    } else if (q) {
      router.push(`/discover?q=${encodeURIComponent(q)}`);
    } else {
      router.push("/discover");
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showDropdown || suggestions.length === 0) {
      if (e.key === "Escape") setOpen(false);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  return (
    <div className={`search-autocomplete ${className}`} ref={containerRef}>
      <form onSubmit={handleSubmit} role="search" style={{ position: "relative" }}>
        <Search size={15} className="search-icon" />
        <input
          id={id}
          type="search"
          className={inputClassName}
          style={inputStyle}
          placeholder={effectivePlaceholder}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={handleKeyDown}
          autoComplete="off"
          aria-label={ariaLabel}
          aria-autocomplete="list"
          aria-expanded={showDropdown}
        />
      </form>

      {showDropdown && (
        <div className="search-dropdown" role="listbox" aria-label="Search suggestions">
          {loading && suggestions.length === 0 ? (
            <div className="search-dropdown-empty muted">{t("common.loading")}</div>
          ) : suggestions.length === 0 ? (
            <div className="search-dropdown-empty muted">
              {t("discover.noResults")}
            </div>
          ) : (
            <>
              {suggestions.map((item, idx) => {
                const imgUrl = tmdbImageUrl(item.imagePath, "w185");
                const isSelected = idx === activeIndex;
                return (
                  <button
                    key={item.key}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`search-suggestion-row ${isSelected ? "selected" : ""}`}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => navigateToItem(item)}
                  >
                    {imgUrl ? (
                      <img
                        src={imgUrl}
                        alt=""
                        className={
                          item.kind === "person"
                            ? "search-thumb search-thumb-person"
                            : "search-thumb"
                        }
                      />
                    ) : (
                      <span
                        className={
                          item.kind === "person"
                            ? "search-thumb search-thumb-person search-thumb-fallback"
                            : "search-thumb search-thumb-fallback"
                        }
                      >
                        {item.kind === "person" ? (
                          <User size={15} />
                        ) : item.mediaType === "tv" ? (
                          <Tv size={15} />
                        ) : (
                          <Film size={15} />
                        )}
                      </span>
                    )}

                    <div className="search-suggestion-body">
                      <div className="search-suggestion-title">{item.title}</div>
                      <div className="search-suggestion-meta">
                        <span className="search-type-pill">{item.badge}</span>
                        <span className="muted">{item.meta}</span>
                        {typeof item.rating === "number" && item.rating > 0 && (
                          <span className="search-rating tabular">
                            <Star size={11} fill="currentColor" /> {item.rating.toFixed(1)}
                          </span>
                        )}
                        {item.trackedLabel && item.trackedTone && (
                          <span className={`status-badge tone-${item.trackedTone}`}>
                            {item.trackedLabel}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}

              <button
                type="button"
                className="search-dropdown-foot"
                onClick={() => {
                  setOpen(false);
                  const q = value.trim();
                  if (onSubmitQuery) onSubmitQuery(q);
                  else router.push(`/discover?q=${encodeURIComponent(q)}`);
                }}
              >
                {t("discover.searchResults", { q: value.trim() })}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
