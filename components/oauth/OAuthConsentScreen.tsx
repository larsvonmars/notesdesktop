'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import type { OAuthAuthorizationDetails } from '@supabase/supabase-js'
import {
  AlertCircle,
  ArrowRight,
  BadgeCheck,
  ExternalLink,
  KeyRound,
  Loader2,
  Mail,
  Phone,
  RefreshCw,
  ShieldCheck,
  UserRound,
} from 'lucide-react'

import { supabase } from '@/lib/supabase'
import {
  buildOAuthLoginPath,
  describeOAuthScope,
  describeRedirectTarget,
  getInitials,
  isMissingSessionError,
  isSafeOAuthRedirectUrl,
  isSafeWebUrl,
  isSameRedirectTarget,
  normalizeAuthorizationId,
  parseOAuthScopes,
} from '@/lib/oauth/consent'

import OAuthConsentFrame from './OAuthConsentFrame'
import OAuthConsentLoading from './OAuthConsentLoading'

type ConsentState =
  | { status: 'loading' }
  | { status: 'consent'; details: OAuthAuthorizationDetails }
  | { status: 'redirecting'; destination: string }
  | { status: 'error'; title: string; message: string; retryable?: boolean }

type Decision = 'approve' | 'deny'
type BusyAction = Decision | 'switch'

/**
 * Consent screen for the Supabase OAuth 2.1 server.
 *
 * Supabase validates the client's authorize request and redirects here with an
 * `authorization_id`. The page reads that id, makes sure the user is signed in,
 * shows exactly what the client is asking for, and then calls the Supabase JS
 * approve/deny methods.
 */
export default function OAuthConsentScreen() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const authorizationId = normalizeAuthorizationId(searchParams.get('authorization_id'))

  const [state, setState] = useState<ConsentState>({ status: 'loading' })
  const [busyAction, setBusyAction] = useState<BusyAction | null>(null)
  const [decisionError, setDecisionError] = useState<string | null>(null)
  const decisionInFlight = useRef(false)

  const goToLogin = useCallback(() => {
    if (!authorizationId) return
    router.replace(buildOAuthLoginPath(authorizationId))
  }, [authorizationId, router])

  const redirectToClient = useCallback((url: string) => {
    setState({ status: 'redirecting', destination: describeRedirectTarget(url) })
    window.location.assign(url)
  }, [])

  useEffect(() => {
    let cancelled = false

    if (!authorizationId) {
      setState({
        status: 'error',
        title: 'This authorization link is incomplete',
        message:
          'The request is missing its authorization id. Return to the application and start the connection again.',
      })
      return
    }

    const requestedAuthorizationId = authorizationId

    async function loadAuthorization() {
      setState({ status: 'loading' })
      setDecisionError(null)

      try {
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession()

        if (cancelled) return

        if (sessionError || !sessionData.session) {
          goToLogin()
          return
        }

        const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(requestedAuthorizationId)

        if (cancelled) return

        if (error) {
          if (isMissingSessionError(error)) {
            goToLogin()
            return
          }

          setState({
            status: 'error',
            title: 'This request cannot be completed',
            message:
              error.message ||
              'The authorization request is invalid or has expired. Return to the application and try again.',
            retryable: true,
          })
          return
        }

        if (!data) {
          setState({
            status: 'error',
            title: 'This request cannot be completed',
            message:
              'The authorization request is invalid or has expired. Return to the application and try again.',
            retryable: true,
          })
          return
        }

        if ('authorization_id' in data) {
          setState({ status: 'consent', details: data })
          return
        }

        // The user already consented to these scopes. Supabase hands back a
        // completed redirect URL instead of asking again.
        if (!isSafeOAuthRedirectUrl(data.redirect_url)) {
          setState({
            status: 'error',
            title: 'This request cannot be completed',
            message:
              'The application returned an unexpected redirect address, so MindViz Notes stopped the redirect for your safety.',
          })
          return
        }

        redirectToClient(data.redirect_url)
      } catch (error) {
        if (cancelled) return

        console.error('Failed to load OAuth authorization request:', error)
        setState({
          status: 'error',
          title: 'Something went wrong',
          message:
            'We could not load this authorization request. Check your connection and try again.',
          retryable: true,
        })
      }
    }

    void loadAuthorization()

    return () => {
      cancelled = true
    }
  }, [authorizationId, goToLogin, redirectToClient])

  const details = state.status === 'consent' ? state.details : null

  const scopes = useMemo(() => parseOAuthScopes(details?.scope), [details])
  const scopeDescriptions = useMemo(() => scopes.map(describeOAuthScope), [scopes])

  const handleDecision = async (decision: Decision) => {
    if (!details || decisionInFlight.current) return

    decisionInFlight.current = true
    setBusyAction(decision)
    setDecisionError(null)

    try {
      const consent =
        decision === 'approve'
          ? await supabase.auth.oauth.approveAuthorization(details.authorization_id, {
              skipBrowserRedirect: true,
            })
          : await supabase.auth.oauth.denyAuthorization(details.authorization_id, {
              skipBrowserRedirect: true,
            })

      if (consent.error) {
        if (isMissingSessionError(consent.error)) {
          goToLogin()
          return
        }

        setDecisionError(
          consent.error.message ||
            `We could not ${decision === 'approve' ? 'approve' : 'deny'} this request. Try again.`,
        )
        return
      }

      const redirectUrl = consent.data?.redirect_url

      if (!redirectUrl) {
        setDecisionError(
          'The application did not return a redirect address. Try again, or deny the request.',
        )
        return
      }

      if (
        !isSafeOAuthRedirectUrl(redirectUrl) ||
        !isSameRedirectTarget(redirectUrl, details.redirect_uri)
      ) {
        setDecisionError(
          'The application returned an unexpected redirect address, so MindViz Notes stopped the redirect for your safety.',
        )
        return
      }

      redirectToClient(redirectUrl)
    } catch (error) {
      console.error('Failed to submit OAuth consent decision:', error)
      setDecisionError('We could not send your decision. Check your connection and try again.')
    } finally {
      decisionInFlight.current = false
      setBusyAction(null)
    }
  }

  const handleSwitchAccount = async () => {
    if (!authorizationId || busyAction) return

    setBusyAction('switch')
    setDecisionError(null)

    try {
      // `local` removes this browser's session without signing the user out of
      // every other device.
      await supabase.auth.signOut({ scope: 'local' })
    } catch (error) {
      console.error('Failed to sign out before switching OAuth accounts:', error)
    }

    router.replace(buildOAuthLoginPath(authorizationId))
  }

  if (state.status === 'loading') {
    return <OAuthConsentLoading />
  }

  if (state.status === 'error') {
    return (
      <OAuthConsentFrame>
        <div
          className="animate-rise-in overflow-hidden rounded-xl border border-border bg-surface-solid shadow-sm"
          role="alert"
        >
          <div aria-hidden className="h-1 w-full bg-danger" />
          <div className="p-6 sm:p-8">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
              Authorization request
            </p>

            <div className="mt-5 flex items-start gap-3.5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-danger-light text-danger">
                <AlertCircle className="h-5 w-5" aria-hidden />
              </span>
              <div className="min-w-0">
                <h1 className="text-xl font-semibold tracking-[-0.02em] text-foreground">
                  {state.title}
                </h1>
                <p className="mt-1.5 text-sm leading-6 text-muted">{state.message}</p>
              </div>
            </div>

            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
              {state.retryable && (
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="focus-ring inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-md border border-border-strong bg-surface-solid px-4 text-sm font-medium text-foreground transition-colors hover:bg-surface-hover"
                >
                  <RefreshCw className="h-4 w-4" aria-hidden />
                  Try again
                </button>
              )}
              <Link
                href="/"
                className="focus-ring inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-md bg-accent px-4 text-sm font-semibold text-accent-foreground transition-colors hover:bg-accent-strong"
              >
                Back to MindViz Notes
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </div>
          </div>
        </div>
      </OAuthConsentFrame>
    )
  }

  if (state.status === 'redirecting') {
    return (
      <OAuthConsentFrame>
        <div
          className="animate-rise-in overflow-hidden rounded-xl border border-border bg-surface-solid shadow-sm"
          role="status"
          aria-live="polite"
        >
          <div aria-hidden className="h-1 w-full bg-accent" />
          <div className="p-6 text-center sm:p-8">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-accent-light text-accent">
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
            </span>
            <p className="mt-5 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
              Authorization request
            </p>
            <h1 className="mt-2 text-xl font-semibold tracking-[-0.02em] text-foreground">
              Returning you to {state.destination}…
            </h1>
            <p className="mt-2 text-sm leading-6 text-muted">
              Your decision has been recorded. You can close this window if nothing happens.
            </p>
          </div>
        </div>
      </OAuthConsentFrame>
    )
  }

  const clientName = details?.client.name?.trim() || 'This application'
  const clientLogo = details?.client.logo_uri
  const clientUri = details?.client.uri
  const clientWebsiteHost =
    clientUri && isSafeWebUrl(clientUri) ? describeRedirectTarget(clientUri) : null
  const accountEmail = details?.user.email || 'your account'
  const redirectDestination = describeRedirectTarget(details?.redirect_uri)

  return (
    <OAuthConsentFrame>
      <div className="animate-rise-in overflow-hidden rounded-xl border border-border bg-surface-solid shadow-sm">
        <div aria-hidden className="h-1 w-full bg-accent" />

        <div className="p-6 sm:p-7">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
              Authorization request
            </p>
            <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-sunken px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.08em] text-muted">
              <ShieldCheck className="h-3 w-3" aria-hidden />
              OAuth
            </span>
          </div>

          <div className="mt-4 flex items-center gap-3.5">
            <ClientMark name={clientName} logoUri={clientLogo} />

            <div className="min-w-0">
              <h1 className="truncate text-2xl font-semibold tracking-[-0.02em] text-foreground">
                {clientName}
              </h1>
              {clientUri && clientWebsiteHost ? (
                <a
                  href={clientUri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="focus-ring mt-1 inline-flex max-w-full items-center gap-1 rounded-sm text-xs text-muted underline-offset-4 hover:text-foreground hover:underline"
                >
                  <span className="truncate">{clientWebsiteHost}</span>
                  <ExternalLink className="h-3 w-3 shrink-0" aria-hidden />
                </a>
              ) : (
                <p className="mt-1 text-xs text-muted">An application</p>
              )}
            </div>
          </div>

          <p className="mt-3 text-sm leading-6 text-muted">
            <span className="font-medium text-foreground">{clientName}</span> wants to access your
            MindViz Notes account.
          </p>

          <div className="mt-4 flex items-center gap-3 rounded-lg border border-border bg-surface-sunken px-3.5 py-3">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-light text-xs font-semibold text-accent"
              aria-hidden
            >
              {getInitials(accountEmail)}
            </span>

            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-medium uppercase tracking-[0.08em] text-muted">
                Signed in as
              </p>
              <p className="truncate text-sm font-medium text-foreground">{accountEmail}</p>
            </div>

            <button
              type="button"
              onClick={handleSwitchAccount}
              disabled={busyAction !== null}
              className="focus-ring shrink-0 rounded-md px-2 py-1 text-xs font-medium text-accent transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busyAction === 'switch' ? 'Switching…' : 'Switch'}
            </button>
          </div>

          <section aria-labelledby="oauth-permissions-heading" className="mt-5">
            <h2
              id="oauth-permissions-heading"
              className="text-[13px] font-semibold text-foreground"
            >
              This app will be able to:
            </h2>

            <ul className="mt-2.5 space-y-2.5">
              {scopeDescriptions.map((scope) => (
                <li key={scope.scope} className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-accent-light text-accent">
                    <ScopeIcon scope={scope.scope} />
                  </span>
                  <div className="min-w-0">
                    <p className="break-words text-sm font-medium leading-5 text-foreground">
                      {scope.title}
                    </p>
                    <p className="mt-0.5 break-words text-xs leading-5 text-muted">
                      {scope.description}
                    </p>
                  </div>
                </li>
              ))}

              {scopeDescriptions.length === 0 && (
                <li className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-accent-light text-accent">
                    <ShieldCheck className="h-4 w-4" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium leading-5 text-foreground">
                      Your basic account information
                    </p>
                    <p className="mt-0.5 text-xs leading-5 text-muted">
                      Read the basic details associated with your account.
                    </p>
                  </div>
                </li>
              )}
            </ul>
          </section>

          <p className="mt-4 flex items-start gap-2 rounded-md bg-surface-sunken px-3 py-2.5 text-xs leading-5 text-muted">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            <span>
              You will return to{' '}
              <span className="font-medium text-foreground">{redirectDestination}</span> after you
              decide. Only allow access if you recognize and trust this application.
            </span>
          </p>

          {decisionError && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2.5 rounded-md border border-danger/40 bg-danger-light px-3.5 py-3 text-[13px] leading-5 text-danger"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span>{decisionError}</span>
            </div>
          )}

          <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => void handleDecision('deny')}
              disabled={busyAction !== null}
              aria-busy={busyAction === 'deny' || undefined}
              className="focus-ring inline-flex h-11 items-center justify-center gap-2 rounded-md border border-border-strong bg-surface-solid px-4 text-sm font-medium text-foreground transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busyAction === 'deny' ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  Denying…
                </>
              ) : (
                'Deny'
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleDecision('approve')}
              disabled={busyAction !== null}
              aria-busy={busyAction === 'approve' || undefined}
              className="focus-ring inline-flex h-11 items-center justify-center gap-2 rounded-md bg-accent px-4 text-sm font-semibold text-accent-foreground transition-colors hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busyAction === 'approve' ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  Allowing…
                </>
              ) : (
                <>
                  Allow access
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </>
              )}
            </button>
          </div>

          <p className="mt-3 text-center text-[11px] leading-5 text-muted">
            Nothing is shared until you allow access.
          </p>
        </div>
      </div>
    </OAuthConsentFrame>
  )
}

function ClientMark({ name, logoUri }: { name: string; logoUri?: string | null }) {
  const [logoFailed, setLogoFailed] = useState(false)
  const showLogo = !logoFailed && isSafeWebUrl(logoUri)

  return (
    <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-surface-sunken text-base font-semibold text-accent">
      {showLogo && logoUri ? (
        // The logo comes from the registered OAuth client. Only http(s) URLs
        // are rendered, and a broken image falls back to initials.
        // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/no-noninteractive-element-interactions
        <img
          src={logoUri}
          alt=""
          className="h-full w-full object-cover"
          referrerPolicy="no-referrer"
          onError={() => setLogoFailed(true)}
        />
      ) : (
        <span aria-hidden>{getInitials(name)}</span>
      )}
    </div>
  )
}

function ScopeIcon({ scope }: { scope: string }) {
  const className = 'h-4 w-4'

  switch (scope) {
    case 'openid':
      return <BadgeCheck className={className} aria-hidden />
    case 'email':
      return <Mail className={className} aria-hidden />
    case 'profile':
      return <UserRound className={className} aria-hidden />
    case 'phone':
      return <Phone className={className} aria-hidden />
    default:
      return <KeyRound className={className} aria-hidden />
  }
}
