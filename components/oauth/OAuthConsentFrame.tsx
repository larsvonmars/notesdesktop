import Link from 'next/link'
import type { ReactNode } from 'react'
import { ShieldCheck } from 'lucide-react'

import ThemeToggle from '@/components/ThemeToggle'

/**
 * Focused frame for the OAuth consent screen. It deliberately drops the
 * marketing copy used on sign-in/sign-up: this page is a security decision,
 * not a sales page.
 */
export default function OAuthConsentFrame({ children }: { children: ReactNode }) {
  return (
    <main id="main-content" className="flex min-h-screen flex-col text-foreground">
      <ThemeToggle />

      <header className="mx-auto w-full max-w-5xl px-5 py-5 pr-16 sm:px-8 sm:pr-20">
        <Link
          href="/"
          aria-label="MindViz Notes home"
          className="focus-ring inline-flex items-center gap-2.5 rounded-md"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/icon-192.png"
            alt=""
            className="h-8 w-8 rounded-md object-contain ring-1 ring-border"
          />
          <span className="text-[15px] font-semibold tracking-[-0.01em]">MindViz Notes</span>
        </Link>
      </header>

      <div className="mx-auto flex w-full max-w-5xl flex-1 items-start justify-center px-5 pb-12 pt-2 sm:px-8 sm:pt-6">
        <div className="w-full max-w-[460px]">
          {children}

          <p className="mt-5 flex items-center justify-center gap-1.5 text-xs text-muted">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
            Secured by Supabase Auth
          </p>
        </div>
      </div>
    </main>
  )
}
