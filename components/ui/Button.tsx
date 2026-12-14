'use client'

import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { Loader2, type LucideIcon } from 'lucide-react'

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'glass' | 'glassPrimary'
type ButtonSize = 'sm' | 'md' | 'lg'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  loading?: boolean
  icon?: LucideIcon
  children?: ReactNode
}

/**
 * Shared buttons.
 *
 * - `primary` / `glassPrimary` — solid accent, the one main action
 * - `secondary` / `glass`      — outlined neutral action
 * - `ghost`                    — quiet icon or inline action
 * - `danger`                   — destructive, solid danger colour
 *
 * Every variant shares the same radius, focus ring and disabled treatment.
 */
const variantClasses: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-accent-foreground hover:bg-accent-strong',
  glassPrimary: 'bg-accent text-accent-foreground hover:bg-accent-strong',
  secondary: 'border border-border-strong bg-surface-solid text-foreground hover:bg-surface-hover',
  glass: 'border border-border-strong bg-surface-solid text-foreground hover:bg-surface-hover',
  ghost: 'bg-transparent text-muted hover:bg-surface-hover hover:text-foreground',
  danger: 'bg-danger-solid text-danger-solid-foreground hover:brightness-95',
}

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'h-8 gap-1.5 rounded-md px-2.5 text-[13px]',
  md: 'h-9 gap-2 rounded-md px-3.5 text-[13px]',
  lg: 'h-11 gap-2 rounded-md px-5 text-sm',
}

const iconOnlySizeClasses: Record<ButtonSize, string> = {
  sm: 'h-8 w-8 rounded-md',
  md: 'h-9 w-9 rounded-md',
  lg: 'h-11 w-11 rounded-md',
}

const iconSizeClasses: Record<ButtonSize, string> = {
  sm: 'h-3.5 w-3.5',
  md: 'h-4 w-4',
  lg: 'h-[18px] w-[18px]',
}

const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = 'secondary',
      size = 'md',
      loading = false,
      icon: Icon,
      children,
      className = '',
      disabled,
      ...props
    },
    ref,
  ) => {
    const isIconOnly = Boolean(Icon) && !children
    const isDisabled = disabled || loading

    return (
      <button
        ref={ref}
        disabled={isDisabled}
        aria-busy={loading || undefined}
        className={[
          'inline-flex select-none items-center justify-center whitespace-nowrap font-medium',
          'transition-colors duration-150 ease-out',
          'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
          'disabled:cursor-not-allowed disabled:opacity-50',
          'max-sm:min-h-[44px] max-sm:min-w-[44px]',
          '[@media(pointer:coarse)]:min-h-[44px]',
          isIconOnly ? '[@media(pointer:coarse)]:min-w-[44px]' : '',
          variantClasses[variant],
          isIconOnly ? iconOnlySizeClasses[size] : sizeClasses[size],
          variant === 'ghost' && !isIconOnly ? 'w-auto' : '',
          className,
        ].join(' ')}
        {...props}
      >
        {loading ? (
          <Loader2 className={`${iconSizeClasses[size]} shrink-0 animate-spin`} aria-hidden />
        ) : Icon ? (
          <Icon className={`${iconSizeClasses[size]} shrink-0`} strokeWidth={1.9} aria-hidden />
        ) : null}
        {children}
      </button>
    )
  },
)

Button.displayName = 'Button'

export { Button }
export type { ButtonProps, ButtonVariant, ButtonSize }
