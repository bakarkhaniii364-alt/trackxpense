import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Table as KumoTable } from '@cloudflare/kumo/components/table';

/**
 * TrackXpense Table Component
 * Powered by Cloudflare Kumo Design System.
 *
 * Strict Skill & Design Guidelines:
 * - Content text: 14px (text-sm)
 * - Font weights: font-medium (500) for headers/inline, semibold (600) max for headings, NEVER font-bold (700)
 * - Heading case: Sentence case only
 * - Crisp 1px hairlines: Separators use var(--color-kumo-hairline)
 */
export const Table = KumoTable;

export interface ScrollableTableProps {
  children: React.ReactNode;
  className?: string;
  /** Set true when the table uses `.table-pin-left` / `.table-pin-right-edge` so shadows attach to pinned columns instead of outer edges. */
  hasPinnedColumns?: boolean;
}

/**
 * Horizontally scrollable table container with hidden scrollbar and dynamic gradient shadows.
 * Keeps the main page non-scrollable horizontally on smaller viewports while signaling scrollability.
 */
export const ScrollableTable: React.FC<ScrollableTableProps> = ({
  children,
  className = '',
  hasPinnedColumns = false
}) => {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScroll = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const { scrollLeft, scrollWidth, clientWidth } = el;
    setCanScrollLeft(scrollLeft > 4);
    setCanScrollRight(scrollLeft + clientWidth < scrollWidth - 4);
  }, []);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    updateScroll();

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateScroll) : null;
    ro?.observe(el);
    if (el.firstElementChild) {
      ro?.observe(el.firstElementChild);
    }
    window.addEventListener('resize', updateScroll);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateScroll);
    };
  }, [updateScroll, children]);

  return (
    <div
      className={`relative w-full min-w-0 ${className}`}
      data-scroll-left={canScrollLeft ? 'true' : 'false'}
      data-scroll-right={canScrollRight ? 'true' : 'false'}
    >
      <div
        ref={scrollerRef}
        onScroll={updateScroll}
        className="w-full overflow-x-auto no-scrollbar"
      >
        {children}
      </div>

      {/* Edge gradient shadows for tables without pinned columns */}
      {!hasPinnedColumns && (
        <>
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-y-0 left-0 w-8 z-20 transition-opacity duration-200 ${
              canScrollLeft ? 'opacity-100' : 'opacity-0'
            }`}
            style={{
              background: 'linear-gradient(to right, var(--bg-surface) 15%, transparent 100%)'
            }}
          />
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-y-0 right-0 w-8 z-20 transition-opacity duration-200 ${
              canScrollRight ? 'opacity-100' : 'opacity-0'
            }`}
            style={{
              background: 'linear-gradient(to left, var(--bg-surface) 15%, transparent 100%)'
            }}
          />
        </>
      )}
    </div>
  );
};

export type { KumoTableLayout, KumoTableRowVariant } from '@cloudflare/kumo/components/table';
export default Table;
