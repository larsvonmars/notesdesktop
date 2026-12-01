import { Loader2 } from 'lucide-react'

import OAuthConsentFrame from './OAuthConsentFrame'

/**
 * Shared pending state. Rendered during static prerendering (inside the
 * Suspense boundary) and while the browser fetches the authorization details.
 */
export default function OAuthConsentLoading() {
  return (
    <OAuthConsentFrame>
      <div
        className="animate-rise-in rounded-xl border border-border bg-surface-solid p-6 shadow-sm sm:p-8"
        role="status"
        aria-live="polite"
      >
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
          Authorization request
        </p>

        <div className="mt-5 flex items-start gap-3.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent-light text-accent">
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
          </span>
          <div className="min-w-0">
            <h1 className="text-xl font-semibold tracking-[-0.02em] text-foreground">
              Checking this request…
            </h1>
            <p className="mt-1 text-sm leading-6 text-muted">
              Confirming the application and your account.
            </p>
          </div>
        </div>

        <div className="mt-6 h-1 overflow-hidden rounded-full bg-surface-sunken" aria-hidden>
          <div className="h-full w-1/2 animate-pulse rounded-full bg-accent opacity-70" />
        </div>
      </div>
    </OAuthConsentFrame>
  )
}
