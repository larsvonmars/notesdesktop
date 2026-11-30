'use client'

import { type ReactNode } from 'react'
import { type LucideIcon, FileText } from 'lucide-react'

interface EmptyStateProps {
  icon?: LucideIcon
  title: string
  description?: string
  action?: ReactNode
  className?: string
}

function EmptyState({
  icon: Icon = FileText,
  title,
  description,
  action,
  className = '',
}: EmptyStateProps) {
  return (
    <div className={['flex flex-col items-center justify-center px-6 py-14 text-center', className].join(' ')}>
      <span className="mb-4 flex h-11 w-11 items-center justify-center rounded-md bg-surface-sunken text-muted">
        <Icon className="h-5 w-5" strokeWidth={1.7} aria-hidden />
      </span>
      <h3 className="text-base font-semibold text-foreground">{title}</h3>
      {description && <p className="mt-1.5 max-w-sm text-sm leading-6 text-muted">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export { EmptyState }
export type { EmptyStateProps }
