import type { ButtonHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'icon';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--primary)] text-[var(--primary-ink)] border border-[var(--primary)] hover:brightness-110 font-semibold',
  secondary:
    'bg-[var(--surface-2)] text-[var(--text)] border border-[var(--border)] hover:bg-[var(--border)]/60',
  outline:
    'bg-transparent text-[var(--muted-text)] border border-[var(--border)] hover:text-[var(--text)] hover:bg-[var(--surface-2)]',
  ghost:
    'bg-transparent text-[var(--muted-text)] border border-transparent hover:text-[var(--text)] hover:bg-[var(--surface-2)]',
  danger:
    'bg-[var(--rose)]/12 text-[var(--rose)] border border-[var(--rose)]/35 hover:bg-[var(--rose)]/20',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-9 lg:min-h-7 px-3 lg:px-2.5 text-xs rounded-xl lg:rounded-md gap-1.5',
  md: 'min-h-11 lg:min-h-9 px-4 lg:px-3.5 text-sm lg:text-xs font-medium rounded-xl lg:rounded-lg gap-2',
  icon: 'min-h-11 min-w-11 lg:min-h-8 lg:min-w-8 p-0 rounded-xl lg:rounded-lg justify-center',
};

export function Button({
  className,
  variant = 'secondary',
  size = 'md',
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex items-center justify-center whitespace-nowrap transition-[transform,colors] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-[var(--primary)] focus-visible:outline-offset-2 disabled:opacity-50 disabled:pointer-events-none',
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        className,
      )}
      {...props}
    />
  );
}
