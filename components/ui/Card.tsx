'use client'

import { type ReactNode } from 'react'

interface CardProps {
  children: ReactNode
  className?: string
  /** Kept for API compatibility. Cards are flat; elevation is reserved for overlays. */
  glass?: boolean
  /** Remove default padding */
  noPadding?: boolean
}

function Card({ children, className = '', noPadding = false }: CardProps) {
  return (
    <div
      className={[
        'rounded-lg border border-border bg-surface-solid',
        noPadding ? '' : 'p-5',
        className,
      ].join(' ')}
    >
      {children}
    </div>
  )
}

function CardHeader({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={['flex flex-col gap-1.5 pb-4', className].join(' ')}>{children}</div>
}

function CardTitle({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <h3 className={['text-base font-semibold leading-tight tracking-[-0.01em] text-foreground', className].join(' ')}>
      {children}
    </h3>
  )
}

function CardDescription({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <p className={['text-sm leading-6 text-muted', className].join(' ')}>{children}</p>
}

function CardBody({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={className}>{children}</div>
}

function CardFooter({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={['mt-4 flex items-center gap-2 border-t border-border pt-4', className].join(' ')}>
      {children}
    </div>
  )
}

Card.Header = CardHeader
Card.Title = CardTitle
Card.Description = CardDescription
Card.Body = CardBody
Card.Footer = CardFooter

export { Card }
export type { CardProps }
