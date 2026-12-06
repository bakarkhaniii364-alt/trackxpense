import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Haptics } from '../../services/haptics';

interface BottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  children: React.ReactNode;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  /** Max width class for desktop/tablet (default: max-w-[460px]) */
  maxWidthClass?: string;
  /** Additional classes for the sheet panel */
  panelClassName?: string;
  /** If true, renders as a centered dialog on sm:+ viewports and a drag-to-dismiss sheet on <640px */
  desktopCentered?: boolean;
  /** Z-index utility class (default: z-[var(--z-modal,600)]) */
  zIndexClass?: string;
}

/** Apple rubber-band resistance past boundary */
function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

/** Apple exponential-decay momentum projection (WWDC Designing Fluid Interfaces) */
function project(initialVelocityPxPerSec: number, decelerationRate = 0.998): number {
  return ((initialVelocityPxPerSec / 1000) * decelerationRate) / (1 - decelerationRate);
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function isMobileViewport(): boolean {
  if (typeof window === 'undefined') return true;
  return window.innerWidth < 640;
}

export const BottomSheet: React.FC<BottomSheetProps> = ({
  isOpen,
  onClose,
  children,
  ariaLabel,
  ariaLabelledBy,
  maxWidthClass = 'max-w-[460px]',
  panelClassName = '',
  desktopCentered = true,
  zIndexClass = 'z-[var(--z-modal,600)]',
}) => {
  const [rendered, setRendered] = useState(isOpen);
  const sheetRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);

  // Live presentation state (never jumps on interrupt)
  const yRef = useRef(0);
  const velocityRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const isDraggingRef = useRef(false);
  const pointerIdRef = useRef<number | null>(null);
  const startPointerYRef = useRef(0);
  const startSheetYRef = useRef(0);
  const samplesRef = useRef<Array<{ y: number; t: number }>>([]);
  const closingRef = useRef(false);

  const stopSpring = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const applyTransform = useCallback((y: number) => {
    yRef.current = y;
    const sheet = sheetRef.current;
    const backdrop = backdropRef.current;
    if (!sheet) return;

    const h = Math.max(sheet.offsetHeight, 320);
    if (prefersReducedMotion()) {
      const progress = Math.max(0, Math.min(1, 1 - y / h));
      sheet.style.transform = 'none';
      sheet.style.opacity = String(progress);
      if (backdrop) backdrop.style.opacity = String(progress);
      return;
    }

    const useSheetMotion = !desktopCentered || isMobileViewport();
    if (useSheetMotion) {
      sheet.style.transform = `translate3d(0, ${y}px, 0)`;
      sheet.style.opacity = '1';
      if (backdrop) {
        const progress = Math.max(0, Math.min(1, 1 - Math.max(0, y) / h));
        backdrop.style.opacity = String(progress);
      }
    } else {
      const progress = Math.max(0, Math.min(1, 1 - y / h));
      const scale = 0.96 + 0.04 * progress;
      sheet.style.transform = `scale(${scale})`;
      sheet.style.opacity = String(progress);
      if (backdrop) backdrop.style.opacity = String(progress);
    }
  }, [desktopCentered]);

  /**
   * Interruptible damped harmonic spring starting from current yRef & velocityRef.
   * dampingRatio: 1.0 = critically damped (default UI); ~0.82 = slight momentum bounce
   * responseSec: ~0.30–0.36s
   */
  const animateTo = useCallback(
    (
      targetY: number,
      options: {
        initialVelocity?: number;
        dampingRatio?: number;
        responseSec?: number;
        onComplete?: () => void;
      } = {}
    ) => {
      stopSpring();

      if (prefersReducedMotion()) {
        applyTransform(targetY);
        if (options.onComplete) {
          setTimeout(options.onComplete, 160);
        }
        return;
      }

      const dampingRatio = options.dampingRatio ?? 1.0;
      const responseSec = options.responseSec ?? 0.34;
      const omega = (2 * Math.PI) / responseSec;
      const stiffness = omega * omega;
      const damping = 2 * dampingRatio * omega;

      if (options.initialVelocity !== undefined) {
        velocityRef.current = options.initialVelocity;
      }

      let lastTime = performance.now();

      const step = (now: number) => {
        const dt = Math.min((now - lastTime) / 1000, 0.032);
        lastTime = now;

        const displacement = yRef.current - targetY;
        const springForce = -stiffness * displacement;
        const dampingForce = -damping * velocityRef.current;
        const acceleration = springForce + dampingForce;

        velocityRef.current += acceleration * dt;
        const nextY = yRef.current + velocityRef.current * dt;

        applyTransform(nextY);

        if (Math.abs(nextY - targetY) < 0.6 && Math.abs(velocityRef.current) < 8) {
          applyTransform(targetY);
          velocityRef.current = 0;
          rafRef.current = null;
          options.onComplete?.();
          return;
        }

        rafRef.current = requestAnimationFrame(step);
      };

      rafRef.current = requestAnimationFrame(step);
    },
    [applyTransform, stopSpring]
  );

  // Open / close lifecycle with symmetric enter & exit trajectories
  useEffect(() => {
    if (isOpen) {
      closingRef.current = false;
      setRendered(true);
    } else if (rendered && !closingRef.current) {
      closingRef.current = true;
      const h = Math.max(sheetRef.current?.offsetHeight || 420, 320);
      animateTo(h, {
        dampingRatio: 1.0,
        responseSec: 0.28,
        onComplete: () => {
          setRendered(false);
          closingRef.current = false;
        },
      });
    }
  }, [isOpen, rendered, animateTo]);

  // Animate in immediately once mounted
  useEffect(() => {
    if (!rendered || !isOpen) return;
    const h = Math.max(sheetRef.current?.offsetHeight || 420, 320);
    // Start offscreen along the bottom path
    applyTransform(h);
    velocityRef.current = 0;
    requestAnimationFrame(() => {
      animateTo(0, { dampingRatio: 1.0, responseSec: 0.34 });
    });
    return () => stopSpring();
  }, [rendered, isOpen, applyTransform, animateTo, stopSpring]);

  // Escape key closes sheet
  useEffect(() => {
    if (!rendered) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [rendered, onClose]);

  const handleDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (desktopCentered && !isMobileViewport()) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    stopSpring();
    closingRef.current = false;
    isDraggingRef.current = true;
    pointerIdRef.current = e.pointerId;
    startPointerYRef.current = e.clientY;
    startSheetYRef.current = yRef.current;
    samplesRef.current = [{ y: e.clientY, t: performance.now() }];

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unavailable
    }
  };

  const handleDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current || pointerIdRef.current !== e.pointerId) return;

    const now = performance.now();
    const rawY = startSheetYRef.current + (e.clientY - startPointerYRef.current);
    const h = Math.max(sheetRef.current?.offsetHeight || 400, 300);

    // Rubber-band when pulling upward past y = 0; 1:1 tracking downward
    const nextY = rawY < 0 ? rubberband(rawY, h, 0.45) : rawY;
    applyTransform(nextY);

    samplesRef.current.push({ y: e.clientY, t: now });
    if (samplesRef.current.length > 6) {
      samplesRef.current.shift();
    }
  };

  const handleDragEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current || pointerIdRef.current !== e.pointerId) return;
    isDraggingRef.current = false;
    pointerIdRef.current = null;

    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }

    // Compute release velocity (px/s) from recent pointer samples
    const samples = samplesRef.current;
    let velocityPxPerSec = 0;
    if (samples.length >= 2) {
      const oldest = samples[0];
      const newest = samples[samples.length - 1];
      const dt = (newest.t - oldest.t) / 1000;
      if (dt > 0.004) {
        velocityPxPerSec = (newest.y - oldest.y) / dt;
      }
    }

    const h = Math.max(sheetRef.current?.offsetHeight || 400, 300);
    const projectedY = yRef.current + project(velocityPxPerSec, 0.992);
    const shouldDismiss =
      (yRef.current > h * 0.34 && velocityPxPerSec >= -150) ||
      (projectedY > h * 0.48 && velocityPxPerSec > 260);

    if (shouldDismiss) {
      closingRef.current = true;
      Haptics.light();
      animateTo(h, {
        initialVelocity: Math.max(velocityPxPerSec, 320),
        dampingRatio: 1.0,
        responseSec: 0.26,
        onComplete: () => {
          setRendered(false);
          closingRef.current = false;
          onClose();
        },
      });
    } else {
      // Momentum-driven snap-back with subtle Apple drawer bounce
      animateTo(0, {
        initialVelocity: velocityPxPerSec,
        dampingRatio: Math.abs(velocityPxPerSec) > 300 ? 0.84 : 1.0,
        responseSec: 0.32,
      });
    }
  };

  if (!rendered) return null;

  return createPortal(
    <div
      className={`fixed inset-0 ${zIndexClass} flex items-end ${
        desktopCentered ? 'sm:items-center sm:p-4' : ''
      } justify-center p-0`}
    >
      {/* Dimmed Scrim */}
      <div
        ref={backdropRef}
        className="fixed inset-0 bg-black/75 will-change-[opacity]"
        style={{ opacity: 0 }}
        onClick={onClose}
      />

      {/* Sheet / Dialog Surface */}
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        onClick={(e) => e.stopPropagation()}
        className={`relative z-10 w-full ${maxWidthClass} bg-[var(--bg-surface)] border border-[var(--border-default)] ring-1 ring-white/5 rounded-t-[16px] rounded-b-none ${
          desktopCentered ? 'sm:rounded-[10px]' : ''
        } text-[var(--text-primary)] will-change-transform flex flex-col max-h-[92dvh] overflow-hidden ${panelClassName}`}
      >
        {/* Real Interactive Drag Handle Zone (Mobile) */}
        <div
          onPointerDown={handleDragStart}
          onPointerMove={handleDragMove}
          onPointerUp={handleDragEnd}
          onPointerCancel={handleDragEnd}
          style={{ touchAction: 'pan-x' }}
          className={`${
            desktopCentered ? 'sm:hidden' : ''
          } drag-handle flex-none w-full pt-2.5 pb-2 flex items-center justify-center cursor-grab active:cursor-grabbing`}
          aria-hidden="true"
        >
          <div className="w-10 h-1 rounded-full bg-[var(--border-active)]" />
        </div>

        {children}
      </div>
    </div>,
    document.body
  );
};
