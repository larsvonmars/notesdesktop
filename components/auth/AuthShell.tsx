'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'
import { Check, ShieldCheck } from 'lucide-react'
import ThemeToggle from '@/components/ThemeToggle'

interface AuthShellProps {
  kicker: string
  title: string
  description: string
  asideTitle: string
  asideText: string
  asidePoints: string[]
  children: ReactNode
}

/**
 * Shared frame for sign-in and sign-up: brand, a short statement of what the
 * workspace is for, and the form card. One action per page.
 */
export default function AuthShell({
  kicker,
  title,
  description,
  asideTitle,
  asideText,
  asidePoints,
  children,
}: AuthShellProps) {
  return (
    <main id="main-content" className="auth-page flex min-h-screen flex-col text-foreground">
      <ThemeToggle />

      <header className="auth-page__header mx-auto w-full max-w-5xl px-5 py-5 pr-16 sm:px-8 sm:pr-20">
        <Link
          href="/"
          aria-label="MindViz Notes home"
          className="focus-ring inline-flex items-center gap-2.5 rounded-md"
        >
          <img
            src="/icon-192.png"
            alt=""
            className="h-8 w-8 rounded-md object-contain ring-1 ring-border"
          />
          <span className="text-[15px] font-semibold tracking-[-0.01em]">MindViz Notes</span>
        </Link>
      </header>

      <div className="mx-auto flex w-full max-w-5xl flex-1 items-center px-5 pb-12 pt-2 sm:px-8">
        <div className="grid w-full gap-14 lg:grid-cols-[minmax(0,1fr)_420px] lg:items-center">
          <aside className="auth-page__aside hidden lg:block">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
              MindViz Notes
            </p>
            <h2 className="mt-3 max-w-md text-[2rem] font-semibold leading-[1.12] tracking-[-0.025em] text-foreground">
              {asideTitle}
            </h2>
            <p className="mt-3 max-w-md text-base leading-7 text-muted">{asideText}</p>
            <ul className="mt-6 space-y-2.5">
              {asidePoints.map((point) => (
                <li key={point} className="flex items-center gap-2 text-sm text-muted">
                  <Check className="h-4 w-4 shrink-0 text-accent" aria-hidden />
                  {point}
                </li>
              ))}
            </ul>
          </aside>

          <div className="auth-page__card w-full max-w-[420px] justify-self-center lg:justify-self-end">
            <div className="rounded-xl border border-border bg-surface-solid p-6 shadow-sm sm:p-8">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
                {kicker}
              </p>
              <h1 className="mt-2 text-2xl font-semibold tracking-[-0.02em] text-foreground">
                {title}
              </h1>
              <p className="mt-2 text-sm leading-6 text-muted">{description}</p>

              {children}
            </div>

            <p className="mt-5 inline-flex items-center gap-1.5 text-xs text-muted">
              <ShieldCheck className="h-3.5 w-3.5 text-muted" aria-hidden />
              Protected by Supabase Auth
            </p>
          </div>
        </div>
      </div>
    </main>
  )
}
