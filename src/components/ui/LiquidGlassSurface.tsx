import {
  forwardRef,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactNode,
} from 'react';
import {
  getLiquidGlassDisplacementMap,
  supportsSvgBackdropFilter,
} from '@/lib/liquidGlassMap';
import { cn } from '@/lib/utils';

export type LiquidGlassVariant = 'pill' | 'dock' | 'card' | 'circle' | 'sheet' | 'sidebar';

export interface LiquidGlassSurfaceProps extends HTMLAttributes<HTMLDivElement> {
  variant?: LiquidGlassVariant;
  /** Corner radius in px for SDF bevel map calculation (use 999 for pills/circles) */
  radius?: number;
  /** Bevel rim thickness in px where optical bending occurs */
  bevelWidth?: number;
  /** Displacement strength in px (tuned for authentic subtle Apple refraction) */
  refractionScale?: number;
  /** Index of refraction (glass ~1.48) */
  ior?: number;
  /** Enable subtle tactile swell on pointer press */
  interactive?: boolean;
  /** Disable SVG displacement filter (use optical blur + specular rim only) */
  disableRefraction?: boolean;
  children?: ReactNode;
}

const VARIANT_DEFAULTS: Record<
  LiquidGlassVariant,
  { radius: number; bevelWidth: number; refractionScale: number; className: string }
> = {
  pill: {
    radius: 999,
    bevelWidth: 14,
    refractionScale: 14,
    className: 'rounded-full',
  },
  circle: {
    radius: 999,
    bevelWidth: 12,
    refractionScale: 12,
    className: 'rounded-full',
  },
  dock: {
    radius: 28,
    bevelWidth: 15,
    refractionScale: 15,
    className: 'rounded-[28px]',
  },
  card: {
    radius: 22,
    bevelWidth: 14,
    refractionScale: 11,
    className: 'rounded-[22px]',
  },
  sheet: {
    radius: 28,
    bevelWidth: 14,
    refractionScale: 10,
    className: 'rounded-t-[28px]',
  },
  sidebar: {
    radius: 24,
    bevelWidth: 16,
    refractionScale: 12,
    className: 'rounded-[24px]',
  },
};

export const LiquidGlassSurface = forwardRef<HTMLDivElement, LiquidGlassSurfaceProps>(
  function LiquidGlassSurface(
    {
      variant = 'pill',
      radius,
      bevelWidth,
      refractionScale,
      ior = 1.48,
      interactive = false,
      disableRefraction = false,
      className,
      style,
      children,
      ...props
    },
    forwardedRef,
  ) {
    const rawId = useId();
    const filterId = `lg-opt-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
    const internalRef = useRef<HTMLDivElement | null>(null);
    const [size, setSize] = useState<{ w: number; h: number }>({ w: 240, h: 56 });

    const defaults = VARIANT_DEFAULTS[variant];
    const effectiveRadius = radius ?? defaults.radius;
    const effectiveBevel = bevelWidth ?? defaults.bevelWidth;
    const effectiveScale = refractionScale ?? defaults.refractionScale;

    const canUseSvgBackdrop = useMemo(
      () => !disableRefraction && supportsSvgBackdropFilter(),
      [disableRefraction],
    );

    const setMergedRef = (node: HTMLDivElement | null) => {
      internalRef.current = node;
      if (typeof forwardedRef === 'function') {
        forwardedRef(node);
      } else if (forwardedRef) {
        forwardedRef.current = node;
      }
    };

    useEffect(() => {
      if (!canUseSvgBackdrop) return;
      const el = internalRef.current;
      if (!el || typeof ResizeObserver === 'undefined') return;

      const update = () => {
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          setSize((prev) =>
            Math.abs(prev.w - rect.width) > 4 || Math.abs(prev.h - rect.height) > 4
              ? { w: Math.round(rect.width), h: Math.round(rect.height) }
              : prev,
          );
        }
      };

      const observer = new ResizeObserver(update);
      observer.observe(el);
      update();
      return () => observer.disconnect();
    }, [canUseSvgBackdrop]);

    const displacementUrl = useMemo(() => {
      if (!canUseSvgBackdrop) return null;
      return getLiquidGlassDisplacementMap({
        width: size.w,
        height: size.h,
        radius: effectiveRadius,
        bevelWidth: effectiveBevel,
        ior,
      });
    }, [canUseSvgBackdrop, size.w, size.h, effectiveRadius, effectiveBevel, ior]);

    const opticalStyle = useMemo(() => {
      if (!displacementUrl) return undefined;
      return {
        backdropFilter: `url(#${filterId}) blur(2.5px) saturate(190%) brightness(1.04)`,
        WebkitBackdropFilter: `url(#${filterId}) blur(2.5px) saturate(190%) brightness(1.04)`,
      };
    }, [displacementUrl, filterId]);

    return (
      <div
        ref={setMergedRef}
        data-lg-variant={variant}
        className={cn(
          'lg-surface relative isolate flex items-center justify-center',
          defaults.className,
          interactive && 'lg-interactive',
          className,
        )}
        style={style}
        {...props}
      >
        {displacementUrl && (
          <svg
            aria-hidden="true"
            width="0"
            height="0"
            className="pointer-events-none absolute w-0 h-0 overflow-hidden"
          >
            <defs>
              <filter
                id={filterId}
                x="0%"
                y="0%"
                width="100%"
                height="100%"
                colorInterpolationFilters="sRGB"
              >
                <feImage
                  href={displacementUrl}
                  x="0"
                  y="0"
                  width="100%"
                  height="100%"
                  preserveAspectRatio="none"
                  result="dispMap"
                />
                <feDisplacementMap
                  in="SourceGraphic"
                  in2="dispMap"
                  scale={effectiveScale}
                  xChannelSelector="R"
                  yChannelSelector="G"
                  result="refracted"
                />
              </filter>
            </defs>
          </svg>
        )}

        {/* Dedicated optical backdrop layer so SVG refraction stays sharp & bounded */}
        <span
          aria-hidden="true"
          className="lg-optical-layer pointer-events-none absolute inset-0 rounded-[inherit]"
          style={opticalStyle}
        />

        {/* Content stays crisp above the optical layer */}
        <div className="relative z-10 w-full h-full flex items-center justify-center">
          {children}
        </div>
      </div>
    );
  },
);
