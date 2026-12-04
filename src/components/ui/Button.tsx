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
    'bg-[var(--indigo)] text-white border border-[var(--indigo)] hover:brightness-110',
  secondary:
    'bg-[var(--surface-2)] text-[var(--text)] border border-[var(--border)] hover:bg-[var(--border)]/60',
  outline:
    'bg-transparent text-[var(--muted-text)] border border-[var(--border)] hover:text-[var(--text)] hover:bg-[var(--surface-2)]',
  ghost:
    'bg-transparent text-[var(--muted-text)] border border-transparent hover:text-[var(--text)] hover:bg-[var(--surface-2)]',
  danger:
    'bg-[var(--rose)]/10 text-[var(--rose)] border border-[var(--rose)]/30 hover:bg-[var(--rose)]/20',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-7 px-2.5 text-xs rounded-md gap-1.5',
  md: 'h-9 px-3.5 text-xs font-medium rounded-lg gap-2',
  icon: 'h-8 w-8 p-0 rounded-lg justify-center',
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
        'inline-flex items-center justify-center whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-[var(--indigo)] focus-visible:outline-offset-2 disabled:opacity-50 disabled:pointer-events-none',
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        className,
      )}
      {...props}
    />
  );
}
