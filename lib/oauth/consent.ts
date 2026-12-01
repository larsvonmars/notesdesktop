/**
 * Pure helpers for the OAuth 2.1 consent screen.
 *
 * Supabase redirects third-party OAuth clients to `/oauth/consent` with an
 * `authorization_id`. The screen uses the Supabase JS OAuth server methods to
 * fetch the request, then approves or denies it. Everything in this module is
 * framework-free so the consent UI and the sign-in redirect can share the same
 * validation rules.
 */

export const OAUTH_CONSENT_PATH = '/oauth/consent'
export const DEFAULT_POST_LOGIN_PATH = '/dashboard'

export type OAuthScopeDescription = {
  /** Raw scope identifier as returned by Supabase. */
  scope: string
  /** Short, user-facing permission name. */
  title: string
  /** One sentence explaining what the application can read. */
  description: string
}

const KNOWN_SCOPES: Record<string, Omit<OAuthScopeDescription, 'scope'>> = {
  openid: {
    title: 'Confirm your identity',
    description: 'Verify that you are signed in to MindViz Notes.',
  },
  email: {
    title: 'Your email address',
    description: 'Read the email address on your account.',
  },
  profile: {
    title: 'Your basic profile',
    description: 'Read your name and profile picture.',
  },
  phone: {
    title: 'Your phone number',
    description: 'Read the phone number on your account, if one is set.',
  },
}

/** Supabase returns scopes as a single space-separated string. */
export function parseOAuthScopes(scope: string | null | undefined): string[] {
  if (!scope) return []

  const seen = new Set<string>()
  const scopes: string[] = []

  for (const part of scope.split(/\s+/)) {
    const value = part.trim()
    if (!value || seen.has(value)) continue

    seen.add(value)
    scopes.push(value)
  }

  return scopes
}

export function describeOAuthScope(scope: string): OAuthScopeDescription {
  const known = KNOWN_SCOPES[scope]

  if (known) {
    return { scope, ...known }
  }

  return {
    scope,
    title: `Additional permission: ${scope}`,
    description: 'This application requested a permission MindViz Notes does not recognize.',
  }
}

/**
 * Keeps a query-string authorization id usable without accepting unbounded
 * input from the URL. Supabase currently issues UUIDs, but this intentionally
 * does not hard-code that format.
 */
export function normalizeAuthorizationId(value: string | null | undefined): string | null {
  const candidate = value?.trim() ?? ''

  if (!candidate || candidate.length > 2048) return null
  if (/[\u0000-\u001f\u007f]/.test(candidate)) return null

  return candidate
}

/** Path Supabase redirects to after it has validated an authorization request. */
export function buildOAuthConsentPath(authorizationId: string): string {
  return `${OAUTH_CONSENT_PATH}?authorization_id=${encodeURIComponent(authorizationId)}`
}

/** Sign-in path that returns the user to the same authorization request. */
export function buildOAuthLoginPath(authorizationId: string): string {
  return `/login?redirect=${encodeURIComponent(buildOAuthConsentPath(authorizationId))}`
}

const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/

/**
 * Returns a same-origin path that is safe to hand to `router.push`. Anything
 * absolute, protocol-relative, backslash-based or malformed falls back to the
 * dashboard, so a crafted `?redirect=` cannot turn sign-in into an open
 * redirect.
 */
export function getSafeRedirectPath(
  value: string | null | undefined,
  fallback: string = DEFAULT_POST_LOGIN_PATH,
): string {
  if (!value) return fallback

  const candidate = value.trim()

  if (!candidate.startsWith('/')) return fallback
  if (candidate.startsWith('//')) return fallback
  if (candidate.includes('\\')) return fallback
  if (CONTROL_CHARACTERS.test(candidate)) return fallback

  try {
    // A reserved, non-routable origin lets us resolve relative paths without
    // depending on `window`.
    const base = 'https://mindviz.invalid'
    const url = new URL(candidate, base)

    if (url.origin !== base) return fallback
    if (url.pathname.startsWith('//')) return fallback

    const decodedPath = decodeURIComponent(url.pathname)
    if (decodedPath.includes('\\')) return fallback

    return `${url.pathname}${url.search}${url.hash}`
  } catch {
    return fallback
  }
}

/** Only absolute http(s) URLs are safe to render as links or images. */
export function isSafeWebUrl(value: string | null | undefined): boolean {
  if (!value) return false

  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}

const BLOCKED_REDIRECT_PROTOCOLS = new Set([
  'about:',
  'blob:',
  'data:',
  'file:',
  'javascript:',
  'mailto:',
  'tel:',
  'vbscript:',
])

/**
 * Supabase only returns a redirect URL for a URI registered on the client, but
 * native clients may legitimately use a custom scheme. Block schemes that can
 * execute script or read local files and allow everything else the platform
 * can navigate to.
 */
export function isSafeOAuthRedirectUrl(value: string | null | undefined): boolean {
  if (!value) return false

  try {
    const url = new URL(value)
    return Boolean(url.protocol) && !BLOCKED_REDIRECT_PROTOCOLS.has(url.protocol.toLowerCase())
  } catch {
    return false
  }
}

/**
 * Defence in depth for the approve/deny response: the URL Supabase hands back
 * must point at the same protocol and host as the client's registered
 * redirect URI.
 */
export function isSameRedirectTarget(
  redirectUrl: string | null | undefined,
  registeredRedirectUri: string | null | undefined,
): boolean {
  if (!isSafeOAuthRedirectUrl(redirectUrl) || !registeredRedirectUri) return false

  try {
    const target = new URL(redirectUrl!)
    const registered = new URL(registeredRedirectUri)

    return target.protocol === registered.protocol && target.host === registered.host
  } catch {
    return false
  }
}

/** Short, readable destination for the consent UI ("app.example.com"). */
export function describeRedirectTarget(redirectUri: string | null | undefined): string {
  if (!redirectUri) return 'the application'

  try {
    const url = new URL(redirectUri)

    if ((url.protocol === 'https:' || url.protocol === 'http:') && url.host) {
      return url.host
    }

    return redirectUri
  } catch {
    return redirectUri
  }
}

/** Initials for the fallback avatar shown when a client has no usable logo. */
export function getInitials(name: string | null | undefined): string {
  const words = name?.trim().split(/\s+/).filter(Boolean) ?? []

  if (words.length === 0) return '?'

  const first = Array.from(words[0])[0] ?? ''
  const last =
    words.length > 1 ? (Array.from(words[words.length - 1])[0] ?? '') : ''

  return `${first}${last}`.toUpperCase() || '?'
}

type AuthErrorLike = {
  name?: string
  message?: string
  code?: string
  status?: number
}

/**
 * A missing or expired Supabase session should send the user back to sign-in
 * instead of showing a generic consent error.
 */
export function isMissingSessionError(error: AuthErrorLike | null | undefined): boolean {
  if (!error) return false

  if (error.name === 'AuthSessionMissingError') return true
  if (error.status === 401) return true
  if (error.code === 'session_not_found' || error.code === 'refresh_token_not_found') {
    return true
  }

  return Boolean(error.message?.toLowerCase().includes('session missing'))
}
