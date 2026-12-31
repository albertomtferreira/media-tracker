"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

interface HorizontalCarouselProps {
  children: React.ReactNode;
  trackClassName: string;
  align?: "poster" | "center";
  resetKey?: string | number;
  itemCount?: number;
  prevLabel: string;
  nextLabel: string;
}

export function HorizontalCarousel({
  children,
  trackClassName,
  align = "center",
  resetKey,
  itemCount,
  prevLabel,
  nextLabel,
}: HorizontalCarouselProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const updateScrollState = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    const nextLeft = el.scrollLeft > 4;
    const nextRight = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setCanLeft(nextLeft);
    setCanRight(nextRight);
  }, []);

  // Reset scroll position when switching tabs or circles
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    el.scrollLeft = 0;
    const raf = window.requestAnimationFrame(updateScrollState);
    return () => window.cancelAnimationFrame(raf);
  }, [resetKey, updateScrollState]);

  // Keep chevron visibility synced with scroll, container resize, and item changes
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;

    updateScrollState();
    const raf = window.requestAnimationFrame(updateScrollState);

    const onScroll = () => updateScrollState();
    el.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", updateScrollState);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => updateScrollState());
      ro.observe(el);
    }

    return () => {
      window.cancelAnimationFrame(raf);
      el.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", updateScrollState);
      ro?.disconnect();
    };
  }, [itemCount, resetKey, updateScrollState]);

  const scrollByPage = (direction: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    const step = Math.max(220, Math.round(el.clientWidth * 0.78));
    el.scrollBy({ left: direction * step, behavior: "smooth" });
  };

  return (
    <div
      className={`hub-carousel ${
        align === "poster" ? "hub-carousel-poster" : "hub-carousel-center"
      }`}
    >
      {canLeft && (
        <>
          <div className="hub-carousel-fade hub-carousel-fade-left" aria-hidden="true" />
          <button
            type="button"
            className="hub-carousel-btn hub-carousel-btn-left"
            aria-label={prevLabel}
            onClick={() => scrollByPage(-1)}
          >
            <ChevronLeft size={18} />
          </button>
        </>
      )}

      <div ref={trackRef} className={trackClassName}>
        {children}
      </div>

      {canRight && (
        <>
          <div className="hub-carousel-fade hub-carousel-fade-right" aria-hidden="true" />
          <button
            type="button"
            className="hub-carousel-btn hub-carousel-btn-right"
            aria-label={nextLabel}
            onClick={() => scrollByPage(1)}
          >
            <ChevronRight size={18} />
          </button>
        </>
      )}
    </div>
  );
}
