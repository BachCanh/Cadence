import { LazyMotion, MotionConfig, domAnimation, m } from 'motion/react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export const CADENCE_EASE = {
  snap: [0.2, 0.9, 0.3, 1] as const,
  outExpo: [0.16, 1, 0.3, 1] as const,
  exit: [0.4, 0, 1, 1] as const,
  crisp: [0.4, 0, 0.2, 1] as const,
};

export const CADENCE_SPRING = {
  pill: { type: 'spring' as const, stiffness: 520, damping: 38, mass: 0.7 },
  sheet: { type: 'spring' as const, stiffness: 420, damping: 38, mass: 0.8 },
  check: { type: 'spring' as const, stiffness: 580, damping: 32 },
};

export function CadenceMotionProvider({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  );
}

export function AnimatedCheckIcon({
  checked,
  size = 13,
}: {
  checked: boolean;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 14 14"
      fill="none"
      aria-hidden="true"
      className="overflow-visible"
    >
      <m.path
        d="M2.5 7.4L5.6 10.4L11.5 3.8"
        stroke="currentColor"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={false}
        animate={{
          pathLength: checked ? 1 : 0,
          opacity: checked ? 1 : 0,
        }}
        transition={{
          pathLength: { duration: checked ? 0.18 : 0.1, ease: CADENCE_EASE.outExpo },
          opacity: { duration: 0.1 },
        }}
      />
    </svg>
  );
}

export function VoiceWaveform({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn('inline-flex items-end gap-[2.5px] h-3.5 shrink-0', className)}
    >
      {[0, 140, 280, 90].map((delay, idx) => (
        <span
          key={idx}
          className="w-[2.5px] h-full rounded-full bg-[var(--rose)] cadence-eq-bar"
          style={{ animationDelay: `${delay}ms` }}
        />
      ))}
    </span>
  );
}

export function AudioEqualizer({
  active,
  className,
}: {
  active: boolean;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn('inline-flex items-end gap-[2px] h-3 shrink-0', className)}
    >
      {[0, 180, 90].map((delay, idx) => (
        <span
          key={idx}
          className={cn(
            'w-[2px] rounded-full transition-all duration-200',
            active
              ? 'h-full bg-[var(--primary)] cadence-eq-bar'
              : 'h-1 bg-[var(--faint)]/60',
          )}
          style={active ? { animationDelay: `${delay}ms` } : undefined}
        />
      ))}
    </span>
  );
}
