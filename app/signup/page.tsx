'use client'

import { Suspense, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import { getSafeRedirectPath } from '@/lib/oauth/consent'
import AuthShell from '@/components/auth/AuthShell'
import GoogleButton from '@/components/auth/GoogleButton'
import PasswordField from '@/components/auth/PasswordField'
import { AlertCircle, ArrowRight, CheckCircle2, Loader2, Mail } from 'lucide-react'

const SIGNUP_SHELL_PROPS = {
  kicker: 'Get started',
  title: 'Create your workspace',
  description: 'One home for notes, mind maps, and projects. Free to start.',
  asideTitle: 'A place for the idea and the plan.',
  asideText:
    'Capture a thought, grow it into a map, and turn it into tasks without changing tools.',
  asidePoints: [
    'Six note types in one library',
    'Search and chat across your notes',
    'Your workspace stays private',
  ],
}

function SignUpForm() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [confirmError, setConfirmError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const router = useRouter()
  const searchParams = useSearchParams()

  // Preserve an OAuth consent request across sign-up and email confirmation.
  const redirectPath = getSafeRedirectPath(searchParams.get('redirect'))
  const loginHref =
    redirectPath === '/dashboard'
      ? '/login'
      : `/login?redirect=${encodeURIComponent(redirectPath)}`

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault()
    if (loading) return
    setError(null)
    setConfirmError(null)
    setMessage(null)

    if (password !== confirmPassword) {
      setConfirmError('The two passwords do not match. Re-enter the confirmation.')
      return
    }

    setLoading(true)
    try {
      // For an OAuth consent flow, send the confirmation link straight back to
      // the pending authorization request when the project's redirect URLs
      // allow it. Normal sign-ups keep the Site URL default.
      const emailRedirectTo =
        redirectPath === '/dashboard'
          ? undefined
          : `${window.location.origin}${redirectPath}`

      const { error } = await supabase.auth.signUp({
        email,
        password,
        ...(emailRedirectTo ? { options: { emailRedirectTo } } : {}),
      })
      if (error) throw error

      setMessage(email)
      setTimeout(() => router.push(loginHref), 4000)
    } catch (error: any) {
      setError(error.message)
    } finally {
      setLoading(false)
    }
  }

  const handleGoogleSignUp = async () => {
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
    <AuthShell {...SIGNUP_SHELL_PROPS}>
      {message ? (
        <div className="mt-6">
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-md border border-success/30 bg-success-light px-3.5 py-3 text-[13px] leading-5 text-success"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>
              Confirmation link sent to <span className="font-medium">{message}</span>. Open it to
              finish setting up your workspace.
            </span>
          </div>
          <p className="mt-4 text-sm text-muted">
            Taking you to the sign-in page in a moment.
          </p>
          <Link
            href={loginHref}
            className="focus-ring mt-4 inline-flex h-10 items-center justify-center rounded-md border border-border-strong bg-surface-solid px-4 text-sm font-medium transition-colors hover:bg-surface-hover"
          >
            Back to sign in
          </Link>
        </div>
      ) : (
        <>
          {error && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2.5 rounded-md border border-danger/40 bg-danger-light px-3.5 py-3 text-[13px] leading-5 text-danger"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSignUp} className="mt-6 space-y-4">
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
              onChange={(value) => {
                setPassword(value)
                if (confirmError) setConfirmError(null)
              }}
              autoComplete="new-password"
              hint="Use at least 6 characters."
              minLength={6}
            />

            <PasswordField
              id="confirm-password"
              label="Confirm password"
              value={confirmPassword}
              onChange={(value) => {
                setConfirmPassword(value)
                if (confirmError) setConfirmError(null)
              }}
              autoComplete="new-password"
              error={confirmError ?? undefined}
              minLength={6}
            />

            <button
              type="submit"
              aria-busy={loading || undefined}
              className="focus-ring inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-accent text-sm font-semibold text-accent-foreground transition-colors hover:bg-accent-strong"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  Creating account…
                </>
              ) : (
                <>
                  Create account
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

          <GoogleButton label="Sign up with Google" onClick={handleGoogleSignUp} loading={loading} />

          <p className="mt-6 text-center text-sm text-muted">
            Already have an account?{' '}
            <Link
              href={loginHref}
              className="focus-ring rounded-sm font-medium text-accent underline-offset-4 hover:underline"
            >
              Sign in
            </Link>
          </p>
        </>
      )}
    </AuthShell>
  )
}

function SignUpFallback() {
  return (
    <AuthShell {...SIGNUP_SHELL_PROPS}>
      <div
        className="mt-6 flex items-center justify-center gap-2 py-10 text-sm text-muted"
        role="status"
        aria-live="polite"
      >
        <Loader2 className="h-4 w-4 animate-spin text-accent" aria-hidden />
        Loading sign-up…
      </div>
    </AuthShell>
  )
}

export default function SignUp() {
  return (
    <Suspense fallback={<SignUpFallback />}>
      <SignUpForm />
    </Suspense>
  )
}
