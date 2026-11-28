'use client'

import { type ReactNode } from 'react'

type BadgeVariant = 'default' | 'success' | 'warning' | 'danger' | 'info'

interface BadgeProps {
  children: ReactNode
  variant?: BadgeVariant
  className?: string
}

const variantClasses: Record<BadgeVariant, string> = {
  default: 'border-border bg-surface-sunken text-muted',
  success: 'border-transparent bg-success-light text-success',
  warning: 'border-transparent bg-warning-light text-warning',
  danger: 'border-transparent bg-danger-light text-danger',
  info: 'border-transparent bg-accent-light text-accent',
}

function Badge({ children, variant = 'default', className = '' }: BadgeProps) {
  return (
    <span
      className={[
        'inline-flex items-center gap-1 rounded-sm border px-2 py-0.5',
        'text-[11px] font-medium leading-4 tracking-[0.01em]',
        variantClasses[variant],
        className,
      ].join(' ')}
    >
      {children}
    </span>
  )
}

export { Badge }
export type { BadgeProps, BadgeVariant }
