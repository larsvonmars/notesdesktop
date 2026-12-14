'use client'

import { useEffect, useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { isTauriApp } from '@/lib/runtime'

const CONSENT_KEY = 'cookie-consent'

export default function CookieConsentBanner() {
  // null = still checking storage, so nothing flashes on first paint.
  const [visible, setVisible] = useState<boolean | null>(null)

  useEffect(() => {
    // The packaged app has no browser cookies to warn about; authentication is
    // kept in the WebView's own storage.
    if (isTauriApp()) {
      setVisible(false)
      return
    }
    try {
      setVisible(localStorage.getItem(CONSENT_KEY) !== 'true')
    } catch {
      setVisible(false)
    }
  }, [])

  useEffect(() => {
    if (!visible) {
      document.documentElement.removeAttribute('data-cookie-banner')
      return
    }
    document.documentElement.setAttribute('data-cookie-banner', 'true')
    return () => document.documentElement.removeAttribute('data-cookie-banner')
  }, [visible])

  if (!visible) return null

  const dismiss = () => {
    try {
      localStorage.setItem(CONSENT_KEY, 'true')
    } catch {
      /* storage unavailable — the notice will simply reappear next launch */
    }
    setVisible(false)
  }

  return (
    <div
      className="cookie-banner fixed inset-x-0 bottom-0 z-50 border-t border-border bg-surface-solid px-4 py-3 sm:inset-x-auto sm:bottom-4 sm:right-4 sm:w-[21rem] sm:rounded-lg sm:border sm:shadow-md"
      style={{ paddingBottom: 'calc(0.75rem + var(--sab))' }}
      role="region"
      aria-label="Privacy notice"
    >
      <div className="flex items-center gap-3">
        <span
          className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-sm bg-surface-sunken text-muted sm:flex"
          aria-hidden
        >
          <ShieldCheck size={14} strokeWidth={1.8} />
        </span>
        <p className="min-w-0 flex-1 text-[12px] leading-5 text-muted">
          MindViz stores your session on this device to keep you signed in. No tracking, no ads.
        </p>
        <button
          onClick={dismiss}
          className="h-11 shrink-0 rounded-md bg-accent px-4 text-[13px] font-medium text-accent-foreground transition-colors duration-150 hover:bg-accent-strong focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:h-8 sm:px-3 sm:text-xs"
          type="button"
        >
          Got it
        </button>
      </div>
    </div>
  )
}
