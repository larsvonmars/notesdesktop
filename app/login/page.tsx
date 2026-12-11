'use client'

import { Suspense, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import { getSafeRedirectPath } from '@/lib/oauth/consent'
import { beginAuthTransition } from '@/lib/auth-transition'
import AuthShell from '@/components/auth/AuthShell'
import GoogleButton from '@/components/auth/GoogleButton'
import PasswordField from '@/components/auth/PasswordField'
import { AlertCircle, ArrowRight, CheckCircle2, Loader2, Mail } from 'lucide-react'

const LOGIN_SHELL_PROPS = {
  kicker: 'Welcome back',
  title: 'Sign in to your workspace',
  description: 'Continue where you left off. Your notes, maps, and projects are waiting.',
  asideTitle: 'Pick up the thread where you left it.',
  asideText:
    'Everything you wrote, mapped, and planned is still in one place — with the same structure you left behind.',
  asidePoints: [
    'Notes and mind maps together',
    'Projects, folders, and linked notes',
    'Private unless you publish',
  ],
}

function LoginForm() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const router = useRouter()
  const searchParams = useSearchParams()

  // Signing out lands here with ?signedOut=1: confirm the hand-off once, then
  // drop the parameter so a reload shows a clean URL.
  const [signedOut] = useState(() => searchParams.get('signedOut') === '1')

  useEffect(() => {
    if (!signedOut) return
    const url = new URL(window.location.href)
    url.searchParams.delete('signedOut')
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`)
  }, [signedOut])

  // The OAuth consent screen sends unauthenticated users here with the full
  // authorization path. Only same-origin paths are accepted.
  const redirectPath = getSafeRedirectPath(searchParams.get('redirect'))
  const signUpHref =
    redirectPath === '/dashboard'
      ? '/signup'
      : `/signup?redirect=${encodeURIComponent(redirectPath)}`

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    if (loading) return
    setError(null)
    setLoading(true)

    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) throw error
      // Cover the swap, navigate behind it, and let the card lift over the
      // workspace instead of hard-cutting to the dashboard.
      await beginAuthTransition('sign-in', {
        onCovered: () => router.replace(redirectPath),
      })
    } catch (error: any) {
      setError(error.message)
    } finally {
      setLoading(false)
    }
  }

  const handleGoogleLogin = async () => {
    if (loading) return
    setError(null)
    setLoading(true)

    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${window.location.origin}${redirectPath}` },
      })
      if (error) throw error
    } catch (error: any) {
      setError(error.message)
      setLoading(false)
    }
  }

  return (
    <AuthShell {...LOGIN_SHELL_PROPS}>
      {signedOut && (
        <div role="status" className="auth-notice">
          <CheckCircle2 className="auth-notice__icon" aria-hidden />
          <span>You&rsquo;re signed out. Your notes stay safe.</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mt-5 flex items-start gap-2.5 rounded-md border border-danger/40 bg-danger-light px-3.5 py-3 text-[13px] leading-5 text-danger"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleLogin} className="mt-6 space-y-4">
        <div>
          <label htmlFor="email" className="mb-1.5 block text-[13px] font-medium text-foreground">
            Email
          </label>
          <div className="relative">
            <Mail
              aria-hidden
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
            />
            <input
              id="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="glass-input h-11 pl-10 pr-3.5 text-sm"
              placeholder="you@example.com"
            />
          </div>
        </div>

        <PasswordField
          id="password"
          label="Password"
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
        />

        <button
          type="submit"
          aria-busy={loading || undefined}
          className="focus-ring inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-accent text-sm font-semibold text-accent-foreground transition-colors hover:bg-accent-strong"
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              Signing in…
            </>
          ) : (
            <>
              Sign in
              <ArrowRight className="h-4 w-4" aria-hidden />
            </>
          )}
        </button>
      </form>

      <div className="my-6 flex items-center gap-3" aria-hidden>
        <div className="h-px flex-1 bg-border" />
        <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted">
          or continue with
        </span>
        <div className="h-px flex-1 bg-border" />
      </div>

      <GoogleButton label="Sign in with Google" onClick={handleGoogleLogin} loading={loading} />

      <p className="mt-6 text-center text-sm text-muted">
        Don&lsquo;t have an account?{' '}
        <Link
          href={signUpHref}
          className="focus-ring rounded-sm font-medium text-accent underline-offset-4 hover:underline"
        >
          Create one
        </Link>
      </p>
    </AuthShell>
  )
}

function LoginFallback() {
  return (
    <AuthShell {...LOGIN_SHELL_PROPS}>
      <div
        className="mt-6 flex items-center justify-center gap-2 py-10 text-sm text-muted"
        role="status"
        aria-live="polite"
      >
        <Loader2 className="h-4 w-4 animate-spin text-accent" aria-hidden />
        Loading sign-in…
      </div>
    </AuthShell>
  )
}

export default function Login() {
  return (
    <Suspense fallback={<LoginFallback />}>
      <LoginForm />
    </Suspense>
  )
}
